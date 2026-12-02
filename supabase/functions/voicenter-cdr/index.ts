// Voice Center "CDR Notification" receiver (Supabase Edge Function, Deno). Voice Center -> us only.
//
// Hard rules:
//   1. This function never calls Voice Center. It only receives what Voice Center sends after each call.
//   2. Voice Center sends no signature, so the URL carries a secret key: ?k=<key>. The key is generated inside the
//      database (vault 'vc_hook_key', migration 0017) and checked there (vc_check_hook). Wrong key -> 403, nothing stored.
//   3. Calls are stored through vc_ingest only (dedupe on call id + type, so Voice Center's retries are harmless).
//   4. Deploy with "Verify JWT" OFF (Voice Center has no Supabase token); the key check above replaces it.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ok = () => new Response(JSON.stringify({ Err: 0, Errdesc: "OK" }), { status: 200, headers: { "content-type": "application/json" } });
const fail = (status: number, err: number, desc: string) =>
  new Response(JSON.stringify({ Err: err, Errdesc: desc }), { status, headers: { "content-type": "application/json" } });
const str = (v: unknown, max = 200) => (v == null ? "" : String(v).slice(0, max));
const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

// Voice Center's push "time" is epoch seconds of ISRAEL WALL-CLOCK time (checked 2026-11-17 against the CPanel export),
// so it is sent as at_local ("YYYY-MM-DD HH:MM:SS") and the database reads it as Asia/Jerusalem.
function toRow(c: Record<string, unknown>) {
  const t = int(c.time);
  return {
    call_id: str(c.ivruniqueid ?? c.IvrUniqueID ?? c.CallID, 80),
    type_name: str(c.type, 60),
    at_local: t > 0 ? new Date(t * 1000).toISOString().slice(0, 19).replace("T", " ") : null,
    dial_status: str(c.status ?? c.DialStatus, 20).toUpperCase(),
    caller: str(c.caller ?? c.callerPhone, 40),
    target: str(c.target, 40),
    did: str(c.did, 40),
    duration: int(c.actualCallDuration ?? c.duration),
    ring_time: int(c.actualCallDialtime ?? c.dialtime),
    rep_name: str(c.representative_name, 120),
    rep_code: str(c.representative_code, 40),
    extension: str(c.extenUser ?? c.targetextension ?? c.callerextension, 60),
    queue: str(c.queuename, 120),
    department: str(c.DepartmentName, 120),
    record_url: /^https:\/\/[A-Za-z0-9.-]+\.voicenter\.co(\.il)?\//.test(str(c.record, 500)) ? str(c.record, 500) : "",
    price: c.price == null ? "" : int(c.price),
    original_id: str(c.OriginalIvrUniqueID, 80),
    ai: c.aiData && typeof c.aiData === "object" ? c.aiData : null,
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") return fail(405, 2, "method");
  const url = new URL(req.url);
  const k = url.searchParams.get("k") ?? "";
  if (!/^[0-9a-f]{48}$/.test(k)) return fail(403, 2, "forbidden");
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: good } = await db.rpc("vc_check_hook", { k });
  if (good !== true) return fail(403, 2, "forbidden");

  let body: any = null;
  const ct = req.headers.get("content-type") ?? "";
  // Voice Center may send the call as GET query parameters (or ping the URL with a bare GET to check it)
  const qp = Object.fromEntries([...url.searchParams.entries()].filter(([n]) => n !== "k"));
  const text = req.method === "GET" ? "" : (await req.text()).slice(0, 2_000_000);
  console.log(JSON.stringify({ in: req.method, ct: ct.slice(0, 60), len: text.length, qkeys: Object.keys(qp).slice(0, 40) }));
  if (req.method === "GET" && !Object.keys(qp).length) return ok();
  try {
    if (req.method === "GET") body = qp;
    else if (ct.includes("application/x-www-form-urlencoded") || (!text.trim().startsWith("{") && !text.trim().startsWith("[") && text.includes("="))) {
      const f = new URLSearchParams(text);
      body = Object.fromEntries(f.entries());
      for (const k of ["aiData", "IVR"]) if (typeof body[k] === "string") { try { body[k] = JSON.parse(body[k]); } catch { /* keep text */ } }
    } else body = JSON.parse(text);
  } catch { return fail(200, 1, "parse error"); }

  const list = (Array.isArray(body) ? body : [body]).filter((x) => x && typeof x === "object").slice(0, 100);
  const rows = list.map(toRow).filter((r) => r.call_id && r.at_local);
  if (!rows.length) return fail(200, 1, "no call");

  const { data, error } = await db.rpc("vc_ingest", { p_rows: rows, p_via: "push" });
  if (error) { console.log(JSON.stringify({ ingest_error: error.code, msg: error.message })); return fail(500, 2, "store failed"); } // Voice Center retries
  console.log(JSON.stringify({ push: data }));
  return ok();
});
