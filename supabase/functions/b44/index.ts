// Tohar's base44 marketing Gantt <-> the system (Orel 2026-11-26, "גאנט שיווק" upgrades 1, 3, 4, 6). Migration 0132.
// The base44 app itself is never changed (Orel: "אל תשנה את הגאנט"): this only reads its tasks, and adds ONE task per
// signed agreement (upgrade 1). Secrets: BASE44_API_KEY (Orel pasted it), BASE44_APP_ID (optional, default below).
//   POST {action:"list"}  from the screen, user JWT, managers + office (gantt_ai_ok): the tasks, 35 days back to 35 ahead
//   POST {action:"cron"}  every 15 min from pg_cron (x-sync-secret = vault 'b44_cron_secret'): signatures -> tasks,
//                         08:00 Sun-Fri digest to Tohar, late alerts to Tohar, Sunday 09:00 summary to Orel + Or
// Deploy with "Verify JWT" OFF: the cron call has no user; both paths check their own credential.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPA = Deno.env.get("SUPABASE_URL")!;
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const APP = (Deno.env.get("BASE44_APP_ID") ?? "6accb1049356e6f80e6cb86b").trim();
const KEY = (Deno.env.get("BASE44_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "");
const B44 = `https://app.base44.com/api/apps/${APP}/entities`;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const admin = () => createClient(SUPA, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// the key can be an app API key (header api_key) or a personal access token (Authorization: Bearer): try the bearer first
let AUTH: "bearer" | "api_key" = "bearer";
async function b44(path: string, init?: RequestInit) {
  const go = (m: string) => fetch(`${B44}/${path}`, { ...init, headers: { "content-type": "application/json", ...(m === "bearer" ? { authorization: "Bearer " + KEY } : { api_key: KEY }) } });
  let r = await go(AUTH);
  if (r.status === 401 || r.status === 403) { const alt = AUTH === "bearer" ? "api_key" : "bearer"; const r2 = await go(alt); if (r2.ok) { AUTH = alt; r = r2; } }
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* not json */ }
  if (!r.ok) throw new Error(`b44 ${r.status} ${String(j?.message || j?.detail || t).slice(0, 160)}`);
  return j;
}
const items = (j: any) => Array.isArray(j) ? j : (j?.items || j?.data || j?.results || []);
async function tasks() { return items(await b44("Task?limit=500")); }
async function employees() { return items(await b44("Employee?limit=100")); }

// Israel wall clock
function il(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, h: +p.hour % 24, m: +p.minute, dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}
const ilYmd = (iso: string) => il(new Date(iso)).ymd;
// 10:00 Israel on the day after `d` as an ISO string (Israel is UTC+2 / +3: find the UTC hour that reads 10 there)
function next10(d: Date) {
  const day = il(new Date(d.getTime() + 24 * 3600e3)).ymd;
  for (const off of [2, 3]) { const t = new Date(`${day}T${String(10 - off).padStart(2, "0")}:00:00.000Z`); if (il(t).h === 10) return t.toISOString(); }
  return new Date(`${day}T08:00:00.000Z`).toISOString();
}
const open = (t: any) => t && !t.is_idea && !t.is_sample && t.status !== "published" && !t.completed && t.publish_date;
const slim = (t: any, E: Record<string, string>) => ({ id: t.id, title: String(t.title || "").slice(0, 160), at: t.publish_date, status: t.status, done: !!t.completed,
  type: t.content_type, plat: t.platforms || (t.platform ? [t.platform] : []), who: E[t.employee_id] || "", idea: !!t.is_idea });

async function cron() {
  const db = admin();
  const { data: cfg } = await db.rpc("b44_cfg_get");
  if (!cfg?.on_) return { off: true };
  const st: any = cfg.state || {}; st.late = st.late || {}; const out: any = {};
  const now = new Date(), I = il(now);
  const E = await employees(), T = (await tasks()).filter((t: any) => !t.is_sample);
  const tohar = E.find((e: any) => /טוהר/.test(e.name || ""));
  // 1. signatures -> one task each
  if (cfg.sign_task) {
    const { data: sigs } = await db.rpc("b44_take_signings");
    out.signTasks = 0;
    for (const s of (sigs || [])) {
      // the mark already moved past this signature: if base44 refuses the task, Tohar still hears about it (nothing is lost)
      try { await b44("Task", { method: "POST", body: JSON.stringify({
        title: `העלאת חתימה | סטורי + קבוצות · ${s.prq ? "דירה" : "ליווי"} · ${s.name}`,
        description: `נוצר אוטומטית מהמערכת: ${s.prq ? "בקשת רכישה" : "הסכם ליווי"} נחתם (${String(s.title || "").slice(0, 80)}).\n[לוודא אישור לקוח] לפני שם, סכום או תמונה.`,
        content_type: "story", platforms: ["instagram", "whatsapp"], platform: "instagram", publish_date: next10(new Date(s.at)),
        status: "planned", completed: false, is_idea: false, ...(tohar ? { employee_id: tohar.id } : {}),
        checklist: [{ text: "אישור לקוח", done: false }, { text: "סטורי", done: false }, { text: "הכרזה בקבוצות", done: false }],
      }) }); out.signTasks++; } catch (e) {
        out.signFail = (out.signFail || 0) + 1; console.log(JSON.stringify({ signTaskErr: String(e).slice(0, 200) }));
        await db.rpc("b44_push", { p_to: cfg.tohar_to, p_title: `✍️ חתימה חדשה: ${s.name}`, p_body: `לא הצלחתי להוסיף לגאנט לבד. להוסיף משימה "העלאת חתימה | סטורי + קבוצות" (לוודא אישור לקוח).`, p_url: "/#gantt" });
      }
    }
  }
  const work = Sun_Fri(I.dow);
  // 3a. morning digest to Tohar, once a day at 08:00-08:59
  if (work && I.h === 8 && st.morning !== I.ymd) {
    const today = T.filter((t: any) => t.publish_date && ilYmd(t.publish_date) === I.ymd && !t.is_idea);
    const late = T.filter((t: any) => open(t) && new Date(t.publish_date) < now && ilYmd(t.publish_date) < I.ymd);
    if (today.length || late.length) {
      await db.rpc("b44_push", { p_to: cfg.tohar_to, p_title: `☀️ היום בגאנט: ${today.length} ${today.length === 1 ? "פרסום" : "פרסומים"}${late.length ? ` · ${late.length} באיחור` : ""}`,
        p_body: today.slice(0, 4).map((t: any) => `${hm(t.publish_date)} ${t.title}`).join(" · ").slice(0, 280), p_url: "/#gantt" });
    }
    st.morning = I.ymd; out.morning = today.length;
  }
  // 3b. late: 60 min past its time and still not published -> one push per task
  for (const t of T) {
    if (!open(t) || st.late[t.id]) continue;
    const at = new Date(t.publish_date).getTime();
    if (now.getTime() - at < 3600e3 || now.getTime() - at > 36 * 3600e3) continue;
    await db.rpc("b44_push", { p_to: cfg.tohar_to, p_title: `⏰ עוד לא עלה: ${String(t.title).slice(0, 70)}`, p_body: `היה מתוכנן ל-${hm(t.publish_date)}. לסמן "פורסם" בגאנט כשעולה.`, p_url: "/#gantt" });
    st.late[t.id] = I.ymd; out.late = (out.late || 0) + 1;
  }
  for (const k of Object.keys(st.late)) if (st.late[k] < il(new Date(now.getTime() - 7 * 864e5)).ymd) delete st.late[k];
  // 6. Sunday 09:00: last week + this week, to Orel + Or
  if (I.dow === 0 && I.h === 9 && st.weekly !== I.ymd) {
    const from = il(new Date(now.getTime() - 7 * 864e5)).ymd, to7 = il(new Date(now.getTime() + 6 * 864e5)).ymd;
    const last = T.filter((t: any) => t.publish_date && !t.is_idea && ilYmd(t.publish_date) >= from && ilYmd(t.publish_date) < I.ymd);
    const pub = last.filter((t: any) => t.status === "published" || t.completed).length;
    const next = T.filter((t: any) => t.publish_date && !t.is_idea && ilYmd(t.publish_date) >= I.ymd && ilYmd(t.publish_date) <= to7).length;
    await db.rpc("b44_push", { p_to: cfg.weekly_to, p_title: `📊 שיווק, שבוע שעבר: ${pub} מתוך ${last.length} עלו`,
      p_body: `${last.length - pub ? `${last.length - pub} לא סומנו כפורסם. ` : ""}השבוע מתוכננים ${next} פרסומים.`, p_url: "/#gantt" });
    st.weekly = I.ymd; out.weekly = true;
  }
  await db.rpc("b44_state_set", { p: st });
  return out;
}
function Sun_Fri(d: number) { return d >= 0 && d <= 5; }
function hm(iso: string) { const x = il(new Date(iso)); return `${String(x.h).padStart(2, "0")}:${String(x.m).padStart(2, "0")}`; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  if (!KEY) return json(503, { error: "not_configured" });
  let b: any = {}; try { b = JSON.parse((await req.text()) || "{}"); } catch { return json(400, { error: "bad_json" }); }
  try {
    if (b.action === "cron") {
      const s = req.headers.get("x-sync-secret") ?? "";
      const { data: good } = await admin().rpc("b44_check_cron", { s });
      if (good !== true) return json(401, { error: "unauthorized" });
      const out = await cron(); console.log(JSON.stringify({ cron: out, at: new Date().toISOString() })); return json(200, { ok: true, ...out });
    }
    if (b.action === "list") {
      const user = createClient(SUPA, PUBLISHABLE, { global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false } });
      const { data: ok, error } = await user.rpc("gantt_ai_ok");
      if (error || ok !== true) return json(419, { error: "unauthorized" });
      const E = Object.fromEntries((await employees()).map((e: any) => [e.id, e.name || ""]));
      const lo = Date.now() - 35 * 864e5, hi = Date.now() + 35 * 864e5;
      const list = (await tasks()).filter((t: any) => !t.is_sample && t.publish_date && +new Date(t.publish_date) >= lo && +new Date(t.publish_date) <= hi).map((t: any) => slim(t, E));
      return json(200, { ok: true, tasks: list });
    }
    return json(400, { error: "bad_request" });
  } catch (e) {
    console.log(JSON.stringify({ err: String(e).slice(0, 300) }));
    return json(502, { error: "b44_error", msg: String(e).slice(0, 200) });
  }
});
