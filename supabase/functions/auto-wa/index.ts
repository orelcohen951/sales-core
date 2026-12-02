// Client automations: the sender (Supabase Edge Function, Deno). Migration 0036.
// Rules:
//   1. Who may run it: the 1-minute schedule only (x-sync-secret = vault 'aw_cron_secret', checked in the database).
//      Deploy with "Verify JWT" OFF; the secret check replaces it.
//   2. The database decides everything (auto_claim): mode, quiet hours, stop rules, opt-out, caps, text, and the phone
//      (in test mode Orel's number). This function only hands each message to Bulldog and reports back (auto_done).
//   3. Mode "off" or "shadow" = nothing is sent from here. Secret used: BULLDOG_API_KEY (already set for wa-send).
//   4. The transport is this file only: moving to the official WhatsApp API later replaces sendOne(), nothing else.
//   6. WhatsApp groups for clients entering support (0047): wg_claim hands over at most 1 group a minute; this file
//      creates each group in Bulldog (client + seller first, the team after, 10 at a time), sends the welcome message(s)
//      in it, and reports back (wg_done). Anyone WhatsApp refused to add directly gets the invite link in a private message.
//   8. Supplier hand-overs (0096): ho_claim hands over at most 1 a minute: Shoresh + Naomi joining the client's support group
//      (it.join), a separate Shoresh group (openGroup above) or private
//      messages (Shoresh / Tohar / insurance agent / client, sendOne above), then ho_done. All OFF until Orel switches it on.
//   7. Videos into the support group (0095): gv_claim hands over at most 3 due videos a minute (only when the admin turned
//      them on and the group engine is in test/live); each goes as text with the link into the group; reported by gv_done.
//   9. Groups number (0097): wg_config.grp_phone set = groups (open, add, videos, messages in them) go through that
//      second, regular Bulldog number; private messages name the official one. Empty = one number as before.
//   5. WhatsApp's 24h rule (0038): when the client has not written in the last 24h, auto_claim hands over a Meta-approved
//      template (it.tpl + it.params = {{1}},{{2}}..) instead of free text. Bulldog: POST /v1/messages {phone, template}.
import { createClient } from "jsr:@supabase/supabase-js@2";

const API = "https://api.bulldog-wp.co.il/v1/messages";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Item = { phone: string; text: string; tpl?: string; lang?: string; params?: string[] };
async function sendOne(key: string, it: Item): Promise<{ ok: boolean; id?: string; err?: string }> {
  const payload = it.tpl
    ? { phone: it.phone, template: { name: it.tpl, language: it.lang || "he",
        body: (it.params ?? []).map((v, i) => ({ name: String(i + 1), value: String(v).slice(0, 1024) })) } }
    : { phone: it.phone, message: it.text };
  const main = await mainDevice(key);
  if (main) (payload as any).device = main;
  try {
    const r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", Token: key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const raw = await r.text();
    let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) return { ok: false, err: "bulldog_auth" };
      const why = String(out?.errorCode ?? "") + " " + String(out?.message ?? "");
      if (/window_expired|template message required/i.test(why)) return { ok: false, err: "חלון 24 השעות נסגר (צריך תבנית)" };
      if (it.tpl && /templat/i.test(why)) return { ok: false, err: ("תבנית: " + why.trim()).slice(0, 190) };
      if (/not.*(exist|registered|whatsapp)/i.test(String(out?.message ?? ""))) return { ok: false, err: "לא בווטסאפ" };
      return { ok: false, err: "bulldog_" + r.status };
    }
    return { ok: true, id: String(out?.id ?? out?.waId ?? out?.message?.id ?? crypto.randomUUID()).slice(0, 190) };
  } catch (e) {
    return { ok: false, err: "network: " + String((e as Error)?.name ?? e).slice(0, 60) };
  }
}

// ---------------------------------------------------------------- groups (0047)
const BASE = "https://api.bulldog-wp.co.il/v1";
async function bd(key: string, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; out: any }> {
  try {
    const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", Token: key },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
    const raw = await r.text(); let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    return { ok: r.ok, status: r.status, out };
  } catch (e) { return { ok: false, status: 0, out: { message: "network " + String((e as Error)?.name ?? e) } }; }
}
const why = (r: { status: number; out: any }) => (String(r.status) + " " + String(r.out?.message ?? r.out?.error ?? "")).trim().slice(0, 160);
// 0097: two Bulldog numbers. The official (WABA) number cannot open or post in groups, so when wg_config.grp_phone is
// set, everything group related goes through the device whose phone matches it, and private messages name the other one.
// grp_phone empty = exactly the old behaviour (first operative device, no device field in /messages).
const digits = (x: unknown) => String(x ?? "").replace(/\D/g, "").slice(-9);
let devList: any[] | null = null, grpPhone = "";
async function devices(key: string): Promise<any[]> {
  if (devList) return devList;
  const r = await bd(key, "GET", "/devices");
  devList = Array.isArray(r.out) ? r.out : Array.isArray(r.out?.data) ? r.out.data : [];
  return devList;
}
const devId = (d: any) => String(d?.id ?? d?._id ?? "");
const devPh = (d: any) => digits(d?.phone ?? d?.number ?? d?.wid ?? d?.info?.phone ?? "");
const live = (d: any) => String(d?.status ?? "").toLowerCase() === "operative";
async function device(key: string): Promise<string> {     // the device groups go through
  const list = await devices(key);
  if (grpPhone) { const d = list.find((x) => devPh(x) === digits(grpPhone)); return d ? devId(d) : ""; }
  return devId(list.find(live) ?? list[0]);
}
async function mainDevice(key: string): Promise<string> {  // the official number, only named when a groups number is set
  if (!grpPhone) return "";
  const list = await devices(key);
  return devId(list.find((x) => devPh(x) !== digits(grpPhone) && live(x)) ?? list.find((x) => devPh(x) !== digits(grpPhone)));
}
const noDev = () => grpPhone ? "המספר לקבוצות (" + grpPhone + ") לא מחובר ב-Bulldog" : "לא נמצא מספר מחובר ב-Bulldog";
// a message into a group: through the groups number when there is one
async function groupMsg(key: string, gid: string, message: string) {
  const dev = grpPhone ? await device(key) : "";
  if (grpPhone && !dev) return { ok: false, status: 0, out: { message: noDev() } };
  return bd(key, "POST", "/messages", dev ? { group: gid, message, device: dev } : { group: gid, message });
}
type Grp = { lead: string; name: string; desc: string; phones: string[]; welcome: string[]; test: boolean };
async function openGroup(key: string, g: Grp): Promise<{ ok: boolean; gid?: string; invite?: string; failed: string[]; err?: string }> {
  const dev = await device(key);
  if (!dev) return { ok: false, failed: [], err: noDev() };
  const failed: string[] = [];
  const P = (ph: string) => ({ phone: ph });
  // the groups number opens the group, so it is in it already: never add it as a participant (e.g. Tohar's own number)
  if (grpPhone) g = { ...g, phones: g.phones.filter((ph) => digits(ph) !== digits(grpPhone)) };
  // 1. create with the first two (client + seller), as Bulldog recommends; if WhatsApp refuses, retry with one, then none of the client
  let first = g.phones.slice(0, 2), rest = g.phones.slice(2);
  let c = await bd(key, "POST", `/devices/${dev}/groups`, { name: g.name, description: g.desc, participants: first.map(P) });
  if (!c.ok && first.length > 1) {
    failed.push(first[0]); rest = g.phones.slice(2);
    c = await bd(key, "POST", `/devices/${dev}/groups`, { name: g.name, description: g.desc, participants: [P(first[1])] });
    first = [first[1]];
  }
  if (!c.ok) return { ok: false, failed: [], err: "יצירת קבוצה נכשלה: " + why(c) };
  const gid = String(c.out?.wid ?? c.out?.id ?? c.out?.group?.wid ?? c.out?.data?.wid ?? "");
  if (!gid) return { ok: false, failed: [], err: "Bulldog לא החזיר מזהה קבוצה" };
  await sleep(3000);
  // 2. the rest, 10 at a time; a refused batch is retried one by one to find who could not be added
  for (let i = 0; i < rest.length; i += 10) {
    const part = rest.slice(i, i + 10);
    const a = await bd(key, "POST", `/devices/${dev}/groups/${encodeURIComponent(gid)}/participants`, { participants: part.map(P) });
    if (!a.ok) for (const ph of part) {
      const one = await bd(key, "POST", `/devices/${dev}/groups/${encodeURIComponent(gid)}/participants`, { participants: [P(ph)] });
      if (!one.ok) failed.push(ph);
      await sleep(1500);
    }
    await sleep(2000);
  }
  // 3. invite link
  const inv = await bd(key, "GET", `/devices/${dev}/groups/${encodeURIComponent(gid)}/invite`);
  const invite = String(inv.out?.url ?? inv.out?.link ?? (inv.out?.code ? "https://chat.whatsapp.com/" + inv.out.code : ""));
  // 4. welcome message(s) in the group
  for (const w of g.welcome) {
    if (!w) continue;
    await groupMsg(key, gid, w);
    await sleep(2500);
  }
  // 5. whoever could not be added directly: the link in a private message
  for (const ph of failed) {
    if (!invite) break;
    await sendOne(key, { phone: ph, text: `היי, פתחנו עבורך קבוצת ווטסאפ עם צוות מיי סייד: "${g.name}". להצטרפות: ${invite}` });
    await sleep(2500);
  }
  return { ok: true, gid, invite, failed };
}
async function runGroups(db: any, key: string) {
  const { data: claim, error } = await db.rpc("wg_claim");
  if (error) { console.log(JSON.stringify({ wg_claim_error: error.code })); return { groups: 0 }; }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  let n = 0;
  for (const it of items) {
    const g: Grp = { lead: String(it.lead), name: String(it.name), desc: String(it.desc ?? ""), test: !!it.test,
                     phones: (Array.isArray(it.phones) ? it.phones : []).map(String), welcome: (Array.isArray(it.welcome) ? it.welcome : []).map(String) };
    const r = key ? await openGroup(key, g) : { ok: false, failed: [], err: "not_configured" };
    await db.rpc("wg_done", { p_lead: g.lead, p_ok: r.ok, p_group: (r as any).gid ?? null, p_invite: (r as any).invite ?? null,
                              p_failed: r.failed ?? [], p_err: r.err ?? null });
    if (r.ok) n++;
  }
  return { groups: n, groupMode: claim?.mode };
}
// ---------------------------------------------------------------- videos into the support group (0095)
async function runVids(db: any, key: string) {
  const { data: claim, error } = await db.rpc("gv_claim");
  if (error) { console.log(JSON.stringify({ gv_claim_error: error.code })); return { vids: 0 }; }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  let n = 0;
  for (const it of items) {
    const r = key ? await groupMsg(key, String(it.group), String(it.text))
                  : { ok: false, status: 0, out: { message: "not_configured" } };
    const id = r.ok ? String(r.out?.id ?? r.out?.waId ?? r.out?.message?.id ?? crypto.randomUUID()).slice(0, 190) : null;
    await db.rpc("gv_done", { p_id: it.id, p_ok: r.ok, p_msg_id: id, p_err: r.ok ? null : why(r) });
    if (r.ok) n++;
    await sleep(2500 + Math.floor(Math.random() * 2500));
  }
  return n ? { vids: n } : {};
}

async function runHandoffs(db: any, key: string) {
  const { data: claim, error } = await db.rpc("ho_claim");
  if (error) { console.log(JSON.stringify({ ho_claim_error: error.code })); return { handoffs: 0 }; }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  let n = 0;
  for (const it of items) {
    const sent: { to: string; ok: boolean; err?: string }[] = [];
    let ok = !!key, gid: string | null = null, invite: string | null = null, err: string | null = key ? null : "not_configured";
    if (key && it.group) {
      const g: Grp = { lead: String(it.id), name: String(it.group.name), desc: String(it.group.desc ?? ""), test: !!it.test,
                       phones: (it.group.phones ?? []).map(String), welcome: (it.group.welcome ?? []).map(String) };
      const r = await openGroup(key, g);
      ok = r.ok; gid = r.gid ?? null; invite = r.invite ?? null; err = r.err ?? (r.failed.length ? "לא נוספו ישירות: " + r.failed.length : null);
      sent.push({ to: "קבוצה", ok: r.ok, err: r.err });
    }
    if (key && it.join) {     // one group per client: add Shoresh + Naomi to the support group, then the message there
      const dev = await device(key), gidJ = String(it.join.gid);
      const phones: string[] = (it.join.phones ?? []).map(String).filter((ph: string) => !grpPhone || digits(ph) !== digits(grpPhone));
      if (!dev) { ok = false; err = noDev(); }
      else {
        if (phones.length) {
          const a = await bd(key, "POST", `/devices/${dev}/groups/${encodeURIComponent(gidJ)}/participants`, { participants: phones.map((ph) => ({ phone: ph })) });
          sent.push({ to: "צירוף לקבוצה", ok: a.ok, err: a.ok ? undefined : why(a) });
          if (!a.ok) { ok = false; err = "הצירוף לקבוצה נכשל: " + why(a); }
          await sleep(3000);
        }
        if (ok && it.join.text) {
          const m = await groupMsg(key, gidJ, String(it.join.text));
          sent.push({ to: "הודעה בקבוצה", ok: m.ok, err: m.ok ? undefined : why(m) });
          if (!m.ok) { ok = false; err = "ההודעה בקבוצה נכשלה: " + why(m); }
        }
        gid = gidJ;
      }
    }
    if (key) for (const m of (Array.isArray(it.msgs) ? it.msgs : [])) {
      const r = await sendOne(key, { phone: String(m.phone), text: String(m.text), tpl: m.tpl ? String(m.tpl) : undefined,
                                     params: Array.isArray(m.params) ? m.params.map(String) : [] });
      sent.push({ to: String(m.to ?? ""), ok: r.ok, err: r.err });
      if (!r.ok) { ok = false; err = (String(m.to ?? "") + ": " + (r.err ?? "")).slice(0, 290); }
      await sleep(2500);
    }
    await db.rpc("ho_done", { p_id: it.id, p_ok: ok, p_sent: sent, p_group: gid, p_invite: invite, p_err: err });
    if (ok) n++;
  }
  return { handoffs: n, hoMode: claim?.mode };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("aw_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });

  const key = (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, "");
  const { data: wc } = await db.from("wg_config").select("grp_phone").eq("id", 1).maybeSingle();
  grpPhone = String(wc?.grp_phone ?? "").trim();
  const grp = { ...(await runGroups(db, key)),  // groups first: at most 1 a minute, and only when 0047 mode is test/live
               ...(await runVids(db, key)),  // then the group videos (0095), off unless the admin turned them on
               ...(await runHandoffs(db, key)) };  // supplier hand-overs (0096), off until Orel

  const { data: claim, error } = await db.rpc("auto_claim");
  if (error) { console.log(JSON.stringify({ claim_error: error.code })); return json(500, { error: "claim", ...grp }); }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  if (!items.length) return json(200, { mode: claim?.mode, sent: 0, closed: !!claim?.closed, ...grp });

  let sent = 0, failed = 0;
  for (const it of items) {
    const r = key ? await sendOne(key, { phone: String(it.phone), text: String(it.text), tpl: it.tpl ? String(it.tpl) : undefined,
                                          lang: it.lang ? String(it.lang) : undefined, params: Array.isArray(it.params) ? it.params.map(String) : [] })
                  : { ok: false, err: "not_configured" };
    await db.rpc("auto_done", { p_id: it.id, p_ok: r.ok, p_msg_id: r.id ?? null, p_err: r.err ?? null });
    r.ok ? sent++ : failed++;
    if (r.err === "bulldog_auth" || r.err === "not_configured") break;   // the rest stay 'sending' and are failed by the next claim
    await sleep(2500 + Math.floor(Math.random() * 2500));               // human pace between messages
  }
  console.log(JSON.stringify({ mode: claim?.mode, sent, failed, at: new Date().toISOString() }));
  return json(200, { mode: claim?.mode, sent, failed, ...grp });
});
