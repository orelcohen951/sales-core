// Voice Center Call Log -> My Side live app. One-way and READ-ONLY (Supabase Edge Function, Deno).
//
// Hard rules enforced in code:
//   1. Exactly one Voice Center endpoint can be called: POST https://api.voicenter.com/hub/cdr/ (Call Log, read-only).
//      Click2Call, Blacklist, Dialer, Login/Logout and every other Voice Center API are unreachable from here.
//   2. The Voice Center code lives only in Supabase secrets (VOICENTER_CODE), never in the browser, repo or chat.
//   3. Who may run it: an admin with 2FA (vc_can_run). A schedule is added only after the recount matched 100%.
//   4. Modes:
//      probe    : counts only (TOTAL_HITS) for one Israel day. No call details. Tells us if the code / IP work.
//      backfill : pulls whole Israel days from body.since forward, state kept in vc_sync_config.backfill.
//      sync     : catch-up from (cursor - 3h) to now. Runs only when vc_sync_config.enabled.
//      recount  : Voice Center's own count per Israel day next to ours (vc_recon). Counts only.
//   5. Voice Center allows ~1 request per 5 s; we wait 5.2 s between requests.
import { createClient } from "jsr:@supabase/supabase-js@2";

const VC = "https://api.voicenter.com/hub/cdr/";
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const FIELDS = ["CallID", "CdrType", "Type", "Date", "DateEpoch", "DialStatus", "CallerNumber", "TargetNumber", "DID", "Duration",
  "RingTime", "RepresentativeName", "RepresentativeCode", "Callerextension", "Targetextension", "QueueName", "DepartmentName",
  "RecordURL", "Price", "CustomData"];
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const str = (v: unknown, max = 200) => (v == null ? "" : String(v).slice(0, max));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Israel local midnight of a day, as a UTC ISO string without zone ("YYYY-MM-DDTHH:mm:ss"), as Voice Center wants (GMT 0)
function ilMidnightUtc(day: string): Date {
  const guess = new Date(day + "T00:00:00Z");
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" }).format(guess);
  return new Date(guess.getTime() - Number(p) * 36e5); // Israel is UTC+2 / +3, so midnight UTC = 02:00 or 03:00 local
}
const gmt = (d: Date) => d.toISOString().slice(0, 19);
const nextDay = (day: string) => new Date(Date.parse(day + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
const todayIL = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());

// Voice Center only accepts whitelisted IPs and Supabase has no fixed IP: when VOICENTER_PROXY_URL (static-IP proxy,
// e.g. QuotaGuard, "http://user:pass@host:port") is set, the Call Log request goes through it. Secret only, never in code.
const PROXY = (Deno.env.get("VOICENTER_PROXY_URL") ?? "").trim();
// deno-lint-ignore no-explicit-any
const client: any = PROXY ? (Deno as any).createHttpClient({ proxy: { url: PROXY } }) : undefined;

let lastCall = 0;
async function callLog(from: Date, to: Date, fields: string[]) {
  const code = (Deno.env.get("VOICENTER_CODE") ?? "").trim();
  if (!code) throw new Error("no_code");
  const wait = lastCall + 5200 - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const res = await fetch(VC, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    ...(client ? { client } : {}),
    body: JSON.stringify({ code, fields, search: { fromdate: gmt(from), todate: gmt(to), IdentityCriteria: "Account" }, sort: [{ field: "date", order: "asc" }] }),
  });
  const t = await res.text();
  let j: any = null;
  try { j = JSON.parse(t); } catch { throw new Error(`vc_http_${res.status}`); }
  const n = Number(j?.ERROR_NUMBER ?? -1);
  if (n !== 0) throw new Error(`vc_error_${n}: ${str(j?.ERROR_DESCRIPTION, 120)}`);
  return { total: Number(j.TOTAL_HITS ?? 0), returned: Number(j.RETURN_HITS ?? 0), list: (j.CDR_LIST ?? []) as any[] };
}

function toRow(c: any) {
  const ep = Number(c.DateEpoch);
  const at = Number.isFinite(ep) && ep > 0 ? new Date(ep * 1000).toISOString() : str(c.Date, 40);
  return {
    call_id: str(c.CallID, 80), cdr_type: c.CdrType == null ? "" : String(c.CdrType), type_name: str(c.Type, 60), at,
    dial_status: str(c.DialStatus, 20).toUpperCase(), caller: str(c.CallerNumber, 40), target: str(c.TargetNumber, 40),
    did: str(c.DID, 40), duration: Number(c.Duration ?? 0) | 0, ring_time: Number(c.RingTime ?? 0) | 0,
    rep_name: str(c.RepresentativeName, 120), rep_code: str(c.RepresentativeCode, 40),
    extension: str(c.Targetextension ?? c.TargetExtension ?? c.Callerextension ?? c.CallerExtension, 60),
    queue: str(c.QueueName, 120), department: str(c.DepartmentName, 120),
    record_url: /^https:\/\/[A-Za-z0-9.-]+\.voicenter\.co(\.il)?\//.test(str(c.RecordURL, 500)) ? str(c.RecordURL, 500) : "",
    price: c.Price == null ? "" : Number(c.Price) | 0, original_id: str(c?.CustomData?.OriginalIvrUniqueID, 80),
  };
}

// one Israel day; split into hours when Voice Center returns less than the total (10,000 cap)
async function pullDay(db: any, day: string) {
  const a = ilMidnightUtc(day), b = new Date(ilMidnightUtc(nextDay(day)).getTime() - 1000);
  const parts: [Date, Date][] = [];
  const first = await callLog(a, b, FIELDS);
  let rows = first.list, total = first.total;
  if (first.returned < first.total) {
    rows = []; total = 0;
    for (let t = a.getTime(); t <= b.getTime(); t += 36e5) parts.push([new Date(t), new Date(Math.min(t + 36e5 - 1000, b.getTime()))]);
    for (const [x, y] of parts) {
      const r = await callLog(x, y, FIELDS);
      if (r.returned < r.total) throw new Error(`hour_over_limit ${gmt(x)}`);
      rows.push(...r.list); total += r.total;
    }
  }
  const mapped = rows.map(toRow);
  const keys = new Set(mapped.map((r) => r.call_id + "|" + r.cdr_type));
  let ins = 0, upd = 0, bad = 0;
  for (let i = 0; i < mapped.length; i += 500) {
    const { data, error } = await db.rpc("vc_ingest", { p_rows: mapped.slice(i, i + 500), p_via: "pull" });
    if (error) throw new Error("ingest: " + error.message);
    ins += data.inserted; upd += data.updated; bad += data.bad;
  }
  const { data: dbCount } = await db.rpc("vc_save_recon", { p_day: day, p_vc_total: total });
  return { day, vc_total: total, received: rows.length, same_key_twice: rows.length - keys.size, inserted: ins, updated: upd, bad, db_total: dbCount };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: allowed } = await user.rpc("vc_can_run");
  if (allowed !== true) return json(419, { error: "unauthorized" });
  if (!Deno.env.get("VOICENTER_CODE")) return json(503, { error: "no_code" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: any = {};
  try { body = (await req.json()) ?? {}; } catch { body = {}; }
  const mode = ["probe", "backfill", "sync", "recount"].includes(body?.mode) ? body.mode : "probe";
  const started = Date.now(), budget = 110_000;
  try {
    if (mode === "probe") {
      const day = DAY.test(String(body.day ?? "")) ? String(body.day) : new Date(Date.parse(todayIL() + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
      const a = ilMidnightUtc(day), b = new Date(ilMidnightUtc(nextDay(day)).getTime() - 1000);
      const r = await callLog(a, b, ["CallID"]);
      return json(200, { ok: true, day, from: gmt(a), to: gmt(b), vc_total: r.total, returned: r.returned });
    }
    if (mode === "recount") {
      const from = DAY.test(String(body.from ?? "")) ? String(body.from) : todayIL();
      const to = DAY.test(String(body.to ?? "")) ? String(body.to) : from;
      const out: unknown[] = [];
      for (let d = from; d <= to && Date.now() - started < budget; d = nextDay(d)) {
        const a = ilMidnightUtc(d), b = new Date(ilMidnightUtc(nextDay(d)).getTime() - 1000);
        const r = await callLog(a, b, ["CallID"]);
        const { data: n } = await db.rpc("vc_save_recon", { p_day: d, p_vc_total: r.total });
        out.push({ day: d, vc_total: r.total, db_total: n, match: r.total === n });
      }
      return json(200, { ok: true, days: out });
    }
    const { data: cfg } = await db.from("vc_sync_config").select("*").eq("id", 1).single();
    if (mode === "backfill") {
      const st = { ...(cfg?.backfill ?? {}) } as any;
      if (DAY.test(String(body.since ?? ""))) { st.since = body.since; st.next = body.since; st.done = false; }
      if (!st.next) return json(400, { error: "since_required" });
      const end = DAY.test(String(body.until ?? "")) ? String(body.until) : todayIL();
      const days: unknown[] = [];
      while (!st.done && st.next <= end && Date.now() - started < budget - 15_000) {
        days.push(await pullDay(db, st.next));
        st.next = nextDay(st.next);
        if (st.next > end) st.done = true;
        await db.rpc("vc_save_state", { p_cursor: null, p_backfill: st, p_discovered: null });
      }
      return json(200, { ok: true, state: st, days });
    }
    // sync
    if (!cfg?.enabled) return json(200, { ok: true, skipped: "disabled" });
    const from = new Date((cfg.cursor_at ? Date.parse(cfg.cursor_at) : Date.now() - 864e5) - 3 * 36e5), to = new Date();
    const r = await callLog(from, to, FIELDS);
    if (r.returned < r.total) return json(200, { ok: false, error: "too_many_use_backfill", total: r.total });
    const mapped = r.list.map(toRow);
    const { data, error } = await db.rpc("vc_ingest", { p_rows: mapped, p_via: "pull" });
    if (error) throw new Error("ingest: " + error.message);
    const newest = mapped.reduce((m, x) => (x.at > m ? x.at : m), cfg.cursor_at ?? "");
    await db.rpc("vc_save_state", { p_cursor: newest || null, p_backfill: null, p_discovered: null });
    return json(200, { ok: true, total: r.total, ...data });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).replace(/code=[^&\s]+/g, "code=***");
    console.log(JSON.stringify({ mode, error: msg }));
    return json(502, { ok: false, mode, error: msg });
  }
});
