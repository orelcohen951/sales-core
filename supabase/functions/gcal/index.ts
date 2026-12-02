// Google Calendar for meetings booked in our system (migration 0120). Supabase Edge Function (Deno).
// Orel 2026-11-25: "כן אני רוצה שיכנס ישר למוכר" + "גם לשלי".
// Rules:
//   1. Secrets (set by Orel in Supabase, never in chat): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (an OAuth "Web" client
//      whose redirect URI is exactly REDIRECT below). Scope: calendar.events (+ openid email, to show which account).
//   2. Three entries, one function. Deploy with "Verify JWT" OFF (Google's redirect carries no Supabase token):
//      POST {action:"start"|"disconnect"} + the user's own token -> gcal_start / gcal_disconnect decide (login + 2FA + seller).
//      GET ?code&state                    -> Google's redirect after consent; state is one-time (gcal_take_state, 15 min).
//      POST + x-sync-secret               -> the worker (trigger on app_meets + every 2 minutes): gcal_claim -> Google -> gcal_done.
//   3. The database decides what to write. Here we only call Google Calendar events insert / patch / delete,
//      in the calendar of the person whose token it is. Never Fireberry. sendUpdates=all (0163): only an event with attendees
//      (the guest from meet_guest, on one copy) makes Google email anyone; our other events have none, so no email.
//   4. 0122 (Orel 2026-11-26 "כל מה שנקבע ביומן גוגל יקבע גם ביומן במערכת"): read() lists the events of the people in
//      gcal_cfg.read_from (now Orel), 7 days back to 160 ahead (5 months, for booking far ahead, 29/11), and hands them to gcal_read_put. Read only: we never change
//      what someone put in Google, and our own events ('ms' + meeting id) are skipped there.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPA = Deno.env.get("SUPABASE_URL")!;
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const REDIRECT = "https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/gcal";
const SITE = "https://myside-live.pages.dev/";
const SCOPE = "openid email https://www.googleapis.com/auth/calendar.events";
const CAL = "https://www.googleapis.com/calendar/v3/calendars/";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const back = (r: string) => new Response(null, { status: 302, headers: { location: SITE + "?gcal=" + r } });
const admin = () => createClient(SUPA, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cid = () => (Deno.env.get("GOOGLE_CLIENT_ID") ?? "").trim();
const csec = () => (Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "").trim();

async function token(form: Record<string, string>, f: typeof fetch = fetch) {
  const r = await f("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cid(), client_secret: csec(), ...form }), signal: AbortSignal.timeout(15_000),
  });
  let j: any = {}; try { j = await r.json(); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, j };
}
function emailOf(idToken: string): string {
  try {
    const p = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(atob(p + "===".slice((p.length + 3) % 4))).email ?? "").slice(0, 200);
  } catch { return ""; }
}

// ---------------------------------------------------------------- the worker
export async function work(db: any, f: typeof fetch = fetch) {
  const { data: claim, error } = await db.rpc("gcal_claim");
  if (error) { console.log(JSON.stringify({ claim_error: error.code })); return { error: "claim" }; }
  for (const t of (Array.isArray(claim?.revoke) ? claim.revoke : [])) {
    await f("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(String(t)), { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => {});
  }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  if (!items.length) return { done: 0 };
  const access: Record<string, string | null> = {}, dead = new Set<string>();
  const report: any[] = [];
  for (const it of items) {
    const u = String(it.user), acct = claim.accts?.[u];
    const out: any = { meet: it.meet, user: u, op: it.op, ev: it.ev, hash: it.hash };
    if (dead.has(u)) { report.push({ ...out, revoked: true }); continue; }
    if (!(u in access)) {
      const t = await token({ grant_type: "refresh_token", refresh_token: String(acct?.tok ?? "") }, f).catch(() => ({ ok: false, status: 0, j: {} } as any));
      if (t.ok && t.j.access_token) access[u] = t.j.access_token;
      else if (t.j?.error === "invalid_grant") { dead.add(u); report.push({ ...out, revoked: true }); continue; }
      else access[u] = null;
    }
    const at = access[u];
    if (!at) { report.push({ ...out, ok: false, err: "token" }); continue; }
    const base = CAL + encodeURIComponent(String(acct?.cal ?? "primary")) + "/events";
    const h = { authorization: "Bearer " + at, "content-type": "application/json" };
    const call = (method: string, url: string, body?: unknown) =>
      f(url + (url.includes("?") ? "&" : "?") + "sendUpdates=all", { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
    try {
      let r: Response;
      if (it.op === "del") {
        r = await call("DELETE", base + "/" + encodeURIComponent(it.ev));
        const ok = r.ok || r.status === 404 || r.status === 410;
        report.push(ok ? { ...out, ok: true } : { ...out, ok: false, err: String(r.status) });
      } else {
        // fixed id: insert; already there (a retry, or it was deleted once) -> patch it back to the current version
        r = await call("POST", base, { id: it.ev, ...it.body });
        if (r.status === 409) r = await call("PATCH", base + "/" + encodeURIComponent(it.ev), it.body);
        if (r.ok) report.push({ ...out, ok: true });
        else {
          const txt = (await r.text()).replace(/\s+/g, " ").slice(0, 160);
          console.log(JSON.stringify({ gcal_status: r.status, err: txt }));
          report.push({ ...out, ok: false, err: r.status + " " + txt });
        }
      }
      if (r.status === 401) delete access[u];
    } catch (e) {
      report.push({ ...out, ok: false, err: String((e as Error)?.name ?? e).slice(0, 60) });
    }
  }
  const d = await db.rpc("gcal_done", { p: report });
  return { done: d.data ?? 0, ok: report.filter((x) => x.ok).length, failed: report.filter((x) => !x.ok).length };
}

// ---------------------------------------------------------------- reading Google into our calendar (0122)
const SKIP_TYPES = new Set(["workingLocation", "birthday"]);   // not busy time
export function busyItems(evs: any[]): any[] {
  const out: any[] = [];
  for (const e of evs) {
    if (!e || !e.id || e.status === "cancelled" || e.transparency === "transparent") continue;
    if (SKIP_TYPES.has(String(e.eventType ?? ""))) continue;
    if (/^ms[0-9a-f]{32}$/.test(String(e.id))) continue;        // ours: already a meeting in the calendar
    if (e.extendedProperties?.private?.myside) continue;
    const s = e.start?.dateTime ?? e.start?.date, en = e.end?.dateTime ?? e.end?.date;
    if (!s || !en) continue;
    out.push({ id: String(e.id).slice(0, 200), s, e: en, ad: !e.start?.dateTime, t: String(e.summary ?? "").slice(0, 200) });
  }
  return out;
}
export async function read(db: any, f: typeof fetch = fetch) {
  const { data: accts, error } = await db.rpc("gcal_read_claim");
  if (error || !accts || typeof accts !== "object") return { read: 0 };
  const report: any[] = [];
  for (const [u, a] of Object.entries<any>(accts)) {
    const t = await token({ grant_type: "refresh_token", refresh_token: String(a?.tok ?? "") }, f).catch(() => ({ ok: false, status: 0, j: {} } as any));
    if (!t.ok || !t.j.access_token) { report.push(t.j?.error === "invalid_grant" ? { user: u, revoked: true } : { user: u, ok: false }); continue; }
    const now = Date.now(), items: any[] = [];
    let page = "", ok = true;
    for (let i = 0; i < 5; i++) {
      const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "2500", showDeleted: "false",
        timeMin: new Date(now - 7 * 864e5).toISOString(), timeMax: new Date(now + 160 * 864e5).toISOString(),
        fields: "nextPageToken,items(id,status,summary,start,end,transparency,eventType,extendedProperties)" });
      if (page) q.set("pageToken", page);
      const r = await f(CAL + encodeURIComponent(String(a?.cal ?? "primary")) + "/events?" + q,
        { headers: { authorization: "Bearer " + t.j.access_token }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
      if (!r || !r.ok) { ok = false; console.log(JSON.stringify({ gcal_read: r?.status ?? 0 })); break; }
      const j: any = await r.json().catch(() => ({}));
      items.push(...busyItems(Array.isArray(j.items) ? j.items : []));
      page = String(j.nextPageToken ?? "");
      if (!page) break;
    }
    report.push(ok ? { user: u, ok: true, items } : { user: u, ok: false });
  }
  if (!report.length) return { read: 0 };
  const d = await db.rpc("gcal_read_put", { p: report });
  return { read: d.data ?? 0 };
}

if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  // Google's redirect after the consent screen
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const state = q.get("state") ?? "", code = q.get("code") ?? "";
    if (!/^[0-9a-f]{48}$/.test(state)) return back("bad");
    const db = admin();
    const { data: user } = await db.rpc("gcal_take_state", { p_nonce: state });
    if (!user) return back("expired");
    if (q.get("error") || !code) return back("denied");
    if (!q.get("scope")?.includes("calendar.events")) return back("scope");
    const t = await token({ grant_type: "authorization_code", code, redirect_uri: REDIRECT }).catch(() => ({ ok: false, j: {} } as any));
    if (!t.ok || !t.j.refresh_token) { console.log(JSON.stringify({ exchange: t.status, err: t.j?.error })); return back("fail"); }
    const { data: saved } = await db.rpc("gcal_save", { p_user: user, p_email: emailOf(String(t.j.id_token ?? "")), p_token: t.j.refresh_token });
    if (saved !== true) return back("fail");
    await work(db).catch(() => {});   // the person's upcoming meetings, right away
    await read(db).catch(() => {});   // and their Google events into our calendar
    return back("ok");
  }

  if (req.method !== "POST") return json(405, { error: "method" });

  // the worker
  const s = req.headers.get("x-sync-secret");
  if (s !== null) {
    if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
    const db = admin();
    const { data: good } = await db.rpc("gcal_check_cron", { s });
    if (good !== true) return json(403, { error: "forbidden" });
    if (!cid() || !csec()) return json(503, { error: "not_configured" });
    const w = await work(db).catch(() => ({ error: "work" }));
    const r = await read(db).catch(() => ({ read: -1 }));
    return json(200, { ...w, ...r });
  }

  // the team member (own token)
  let body: any;
  try { body = JSON.parse((await req.text()).slice(0, 1_000)); } catch { return json(400, { error: "bad_json" }); }
  const user = createClient(SUPA, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  if (body?.action === "start") {
    if (!cid() || !csec()) return json(503, { error: "not_configured" });
    const { data: nonce, error } = await user.rpc("gcal_start");
    if (error || typeof nonce !== "string") return json(/rate_limited/.test(error?.message ?? "") ? 429 : 403, { error: /rate_limited/.test(error?.message ?? "") ? "rate_limited" : "forbidden" });
    const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: cid(), redirect_uri: REDIRECT, response_type: "code", scope: SCOPE,
      access_type: "offline", prompt: "consent", include_granted_scopes: "false", state: nonce,
    });
    return json(200, { url });
  }
  if (body?.action === "disconnect") {
    const { error } = await user.rpc("gcal_disconnect");
    if (error) return json(403, { error: "forbidden" });
    await work(admin()).catch(() => {});   // revokes the token at Google now
    return json(200, { ok: true });
  }
  return json(400, { error: "bad_request" });
});
