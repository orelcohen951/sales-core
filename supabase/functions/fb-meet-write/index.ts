// fb-meet-write: the ONLY place that writes to Fireberry (Orel 2026-11-30, "כן, לבטל בפיירברי").
// For a meeting that came from Fireberry (0143) and was moved or cancelled in the app (queue private.fb_write_q, 0176):
//   move   -> PUT the same Fireberry meeting with the new scheduledstart / scheduledend (Israel local time)
//   cancel -> PUT statuscode 2 ("בוטלה")
// Hard rules in code: exact allowlist (read query + PUT on a meeting by id), only these 3 fields, only when the
// Fireberry meeting is still status 3 "נקבעה", read back after the write. Called only by the 1-minute schedule
// (x-sync-secret checked by fb_check_cron). FIREBERRY_TOKEN stays in Supabase secrets.
import { createClient } from "jsr:@supabase/supabase-js@2";

const FB = "https://api.fireberry.com";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const FIELDS = new Set(["statuscode", "scheduledstart", "scheduledend"]);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function fireberry(method: "GET" | "POST" | "PUT", path: string, body?: Record<string, unknown>) {
  const okPath = (method === "POST" && path === "/api/v3/query") ||
    (method === "GET" && /^\/api\/record\/6\/[0-9a-f-]{36}$/.test(path) && GUID.test(path.slice(14))) ||
    (method === "PUT" && /^\/api\/record\/6\/[0-9a-f-]{36}$/.test(path) && GUID.test(path.slice(14)));
  if (!okPath) throw new Error(`blocked: ${method} ${path}`);
  if (method === "PUT" && !Object.keys(body ?? {}).every((k) => FIELDS.has(k))) throw new Error("blocked_field");
  const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim();
  if (!token) throw new Error("no_token");
  const res = await fetch(FB + path, { method, headers: { tokenid: token, "content-type": "application/json", accept: "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text();
  if (!res.ok) throw new Error(`fireberry_${res.status}: ${t.slice(0, 200)}`);
  try { return JSON.parse(t); } catch { return {}; }
}

async function readMeet(id: string) {
  // by id (read); the v3 query filter is not reliable for this
  try {
    const g = await fireberry("GET", `/api/record/6/${id}`);
    const rec = g?.data?.Record ?? g?.data?.record ?? g?.data ?? g?.record ?? null;
    if (rec && String(rec.activityid ?? "").toLowerCase() === id) return rec;
    console.log(JSON.stringify({ getShape: Object.keys(g ?? {}), dataKeys: Object.keys(g?.data ?? {}).slice(0, 12) }));
  } catch (e) { console.log(JSON.stringify({ getErr: String(e).slice(0, 200) })); }
  const r = await fireberry("POST", "/api/v3/query", { objectType: 6,
    fields: [{ name: "activityid" }, { name: "statuscode" }, { name: "scheduledstart" }, { name: "scheduledend" }],
    query: `(activityid = ${id})`, pageNumber: 1, pageSize: 5 });
  const rows: any[] = Array.isArray(r?.data) ? r.data : (r?.data?.Data ?? []);
  console.log(JSON.stringify({ queryRows: rows.length, ids: rows.slice(0, 5).map((x) => x.activityid) }));
  return rows.find((x) => String(x.activityid ?? "").toLowerCase() === id) ?? null;
}
const st = (x: any) => String(x?.statuscode ?? "");
const t19 = (v: unknown) => String(v ?? "").replace(" ", "T").slice(0, 19);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: ok } = await db.rpc("fb_check_cron", { s: req.headers.get("x-sync-secret") ?? "" });
  if (ok !== true) return json(403, { error: "forbidden" });

  const { data: rows, error } = await db.rpc("fb_wq_next");
  if (error) return json(500, { error: error.message });
  const out: unknown[] = [];
  for (const q of (rows ?? []) as any[]) {
    const id = String(q.fb_id ?? "").toLowerCase();
    let done = false, good = false, res = "";
    try {
      if (!GUID.test(id)) { done = true; res = "bad_id"; throw 0; }
      const cur = await readMeet(id);
      if (!cur) { done = true; res = "not_in_fireberry"; throw 0; }
      if (st(cur) !== "3") { done = true; res = `skip: fireberry status ${st(cur)}`; throw 0; }
      let body: Record<string, unknown>;
      if (q.op === "cancel") body = { statuscode: 2 };
      else if (q.op === "move" && LOCAL.test(q.start) && LOCAL.test(q.end)) body = { scheduledstart: q.start, scheduledend: q.end };
      else { done = true; res = "bad_row"; throw 0; }
      await fireberry("PUT", `/api/record/6/${id}`, body);
      const after = await readMeet(id);
      good = q.op === "cancel" ? st(after) === "2" : t19(after?.scheduledstart) === q.start && t19(after?.scheduledend) === q.end;
      done = good;
      res = good ? `ok ${q.op}` : `not_applied: status ${st(after)} start ${t19(after?.scheduledstart)} end ${t19(after?.scheduledend)}`;
    } catch (e) {
      if (e !== 0) res = String((e as Error)?.message ?? e).slice(0, 300);
    }
    await db.rpc("fb_wq_done", { p_id: q.id, p_ok: good, p_res: res, p_final: done });
    out.push({ id: q.id, op: q.op, ok: good, res });
  }
  return json(200, { n: out.length, out });
});
