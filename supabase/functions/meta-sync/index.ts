// Meta (Facebook / Instagram) Marketing API -> My Side live app. One-way and READ-ONLY (Supabase Edge Function, Deno).
//
// Hard rules enforced in code:
//   1. Only GET requests, only to https://graph.facebook.com, only to the read paths in ALLOW below (ad accounts,
//      campaigns, ad sets, ads, insights, lead-form leads, forms). Nothing can create, change, pause or delete in Meta.
//   2. The token lives only in Supabase secrets (META_ACCESS_TOKEN, a system user with ads_read / read_insights /
//      leads_retrieval). Never in the browser, the repo, the logs or the chat. META_APP_SECRET (optional) adds appsecret_proof.
//   3. Who may run it: an admin with 2FA (meta_can_run), or the hourly schedule (x-sync-secret = vault meta_cron_secret).
//   4. Modes:
//      probe     : which ad accounts and permissions the token has (names only). Saves them in meta_sync_config.discovered.
//      structure : every campaign / ad set / ad (active, paused, archived) with budgets, targeting and creative.
//      insights  : daily numbers per ad for body.from..body.to + Meta's own account total per day (meta_recon).
//      backfill  : insights from meta_sync_config.since to today, 7 days per step, state kept in backfill.
//      leads     : lead-form leads since body.since (or the cursor), each with its ad / ad set / campaign; matched to Fireberry.
//      recount   : Meta's account totals only, for body.from..body.to, next to our rows.
//      sync      : structure + last 3 days of insights (last 28 once a night, Meta keeps attributing late) + new leads.
//                  Runs only when meta_sync_config.enabled.
import { createClient } from "jsr:@supabase/supabase-js@2";

const HOST = "graph.facebook.com";
const VER = /^v\d{1,2}\.\d$/.test(Deno.env.get("META_GRAPH_VERSION") ?? "") ? Deno.env.get("META_GRAPH_VERSION")! : "v23.0";
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const ALLOW = [
  /^\/v\d{1,2}\.\d\/me$/,
  /^\/v\d{1,2}\.\d\/me\/(adaccounts|permissions)$/,
  /^\/v\d{1,2}\.\d\/act_\d{1,30}$/,
  /^\/v\d{1,2}\.\d\/act_\d{1,30}\/(campaigns|adsets|ads|insights)$/,
  /^\/v\d{1,2}\.\d\/\d{1,30}\/leads$/,      // an ad's lead-form leads
  /^\/v\d{1,2}\.\d\/\d{1,30}$/,             // one lead form (name, questions) / the page / the Instagram account (counts)
  /^\/v\d{1,2}\.\d\/\d{1,30}\/(insights|conversations)$/,   // Instagram daily follows; the page's Instagram inbox (read only)
  /^\/v\d{1,2}\.\d\/aWdf[A-Za-z0-9_-]{10,200}$/,              // one Instagram conversation (its last messages)
];
const STATUSES = ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES", "PENDING_REVIEW",
  "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO"];
const INSIGHT_FIELDS = ["account_id", "campaign_id", "adset_id", "ad_id", "date_start", "spend", "impressions", "reach", "frequency", "clicks",
  "unique_clicks", "inline_link_clicks", "unique_inline_link_clicks", "ctr", "cpc", "cpm", "actions", "cost_per_action_type",
  "quality_ranking", "engagement_rate_ranking", "conversion_rate_ranking"];
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-sync-secret",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const str = (v: unknown, max = 400) => (v == null ? "" : String(v).slice(0, max));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const todayIL = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
const hourIL = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

class MetaError extends Error { constructor(public code: number, public sub: number, msg: string) { super(msg); } }
const RATE = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);

let proof = "";
async function appProof(token: string) {
  const secret = (Deno.env.get("META_APP_SECRET") ?? "").trim();
  if (!secret || proof) return proof;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token)));
  proof = Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  return proof;
}

async function proofFor(token: string) {
  const secret = (Deno.env.get("META_APP_SECRET") ?? "").trim();
  if (!secret) return "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

// the ONLY way out to Meta: GET, allowed host and path, our token added here (never taken from a URL Meta sends back)
async function graph(pathOrUrl: string, params: Record<string, string> = {}, tok = "") {
  const token = tok || (Deno.env.get("META_ACCESS_TOKEN") ?? "").trim();
  if (!token) throw new Error("no_token");
  const u = pathOrUrl.startsWith("https://") ? new URL(pathOrUrl) : new URL(`https://${HOST}/${VER}${pathOrUrl}`);
  if (u.protocol !== "https:" || u.host !== HOST || !ALLOW.some((re) => re.test(u.pathname))) throw new Error("blocked_path " + u.pathname);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.delete("access_token"); u.searchParams.delete("appsecret_proof");
  const p = tok ? await proofFor(tok) : await appProof(token);
  if (p) u.searchParams.set("appsecret_proof", p);
  const res = await fetch(u.toString(), { method: "GET", headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  const t = await res.text();
  let j: any = null;
  try { j = JSON.parse(t); } catch { throw new Error(`meta_http_${res.status}`); }
  if (j?.error) throw new MetaError(Number(j.error.code ?? 0), Number(j.error.error_subcode ?? 0), str(j.error.message, 200));
  if (!res.ok) throw new Error(`meta_http_${res.status}`);
  return j;
}
// every page of a list (Meta's "next" link is checked against ALLOW again)
async function all(path: string, params: Record<string, string>, cap = 200) {
  const out: any[] = [];
  let j = await graph(path, params), pages = 1;
  out.push(...(j.data ?? []));
  while (j?.paging?.next && pages < cap) { j = await graph(j.paging.next); out.push(...(j.data ?? [])); pages++; }
  if (j?.paging?.next) throw new Error("too_many_pages " + path);
  return out;
}

const act = (a: string) => `/act_${a}`;
const actionVal = (arr: any[] | undefined, types: string[]) => {
  let n = 0;
  for (const x of arr ?? []) if (types.includes(x.action_type)) n += Number(x.value ?? 0);
  return n;
};
const LEAD = ["lead"], LEAD_FORM = ["onsite_conversion.lead_grouped"], LEAD_PIXEL = ["offsite_conversion.fb_pixel_lead"];
const MSG = ["onsite_conversion.messaging_conversation_started_7d"], LPV = ["landing_page_view"], VIDEO = ["video_view"];

function insightRow(x: any) {
  return {
    ad_id: str(x.ad_id, 30), day: str(x.date_start, 10), campaign_id: str(x.campaign_id, 30), adset_id: str(x.adset_id, 30),
    spend: str(x.spend, 20), impressions: str(x.impressions, 20), reach: str(x.reach, 20), frequency: str(x.frequency, 20),
    clicks: str(x.clicks, 20), unique_clicks: str(x.unique_clicks, 20), link_clicks: str(x.inline_link_clicks ?? 0, 20),
    unique_link_clicks: str(x.unique_inline_link_clicks, 20), ctr: str(x.ctr, 20), cpc: str(x.cpc, 20), cpm: str(x.cpm, 20),
    landing_views: actionVal(x.actions, LPV), leads: actionVal(x.actions, LEAD), leads_form: actionVal(x.actions, LEAD_FORM),
    leads_pixel: actionVal(x.actions, LEAD_PIXEL), messages: actionVal(x.actions, MSG), video_views: actionVal(x.actions, VIDEO),
    quality_ranking: str(x.quality_ranking, 40), engagement_ranking: str(x.engagement_rate_ranking, 40),
    conversion_ranking: str(x.conversion_rate_ranking, 40), actions: x.actions ?? null, cost_per_action: x.cost_per_action_type ?? null,
  };
}

// lead form id / landing page / url tags of an ad, from its creative
function creativeInfo(c: any) {
  const s = c?.object_story_spec ?? {}, ld = s.link_data ?? {}, vd = s.video_data ?? {};
  const cta = ld.call_to_action?.value ?? vd.call_to_action?.value ?? {};
  const af = c?.asset_feed_spec ?? {};
  const form = cta.lead_gen_form_id ?? (af.call_to_actions ?? []).map((x: any) => x?.value?.lead_gen_form_id).find(Boolean) ?? "";
  const link = cta.link ?? ld.link ?? (af.link_urls ?? [])[0]?.website_url ?? "";
  return {
    form_id: str(form, 30), link: str(link, 1000), utm: str(c?.url_tags, 1000),
    creative: c ? { id: str(c.id, 30), name: str(c.name, 200), title: str(c.title ?? ld.name ?? vd.title, 300),
      body: str(c.body ?? ld.message ?? vd.message, 2000), thumbnail_url: str(c.thumbnail_url, 1000), cta: str(c.call_to_action_type, 60),
      story: str(c.effective_object_story_id, 80) } : null,
  };
}

// ---------------------------------------------------------------- Instagram / page: follower counts + the Instagram inbox (read only)
const PAGE = "105385932490240";
const MOBILE = /(?:\+?972[-\s]?|0)5\d(?:[-\s]?\d){7}/;
async function igAccount(db: any) {
  const { data } = await db.from("meta_hook_config").select("ig_account").eq("id", 1).single();
  return /^\d{1,30}$/.test(String(data?.ig_account ?? "")) ? String(data.ig_account) : "";
}
// one row per Israel day: followers now + Meta's daily new followers (last 30 days, when the token may read them)
async function follows(db: any) {
  const ig = await igAccount(db), out: any = { day: todayIL(), ig };
  if (ig) {
    const a = await graph(`/${ig}`, { fields: "username,followers_count,media_count" });
    out.ig_followers = Number(a.followers_count ?? 0); out.ig_media = Number(a.media_count ?? 0); out.username = str(a.username, 80);
    try {
      const until = Math.floor(Date.now() / 1000), since = until - 29 * 86400;
      const r = await graph(`/${ig}/insights`, { metric: "follower_count", period: "day", since: String(since), until: String(until) });
      out.daily = ((r.data ?? [])[0]?.values ?? []).map((v: any) => ({ day: str(v.end_time, 10), n: Number(v.value ?? 0) }));
    } catch (e) { out.daily_error = str((e as Error).message, 160); }
  }
  try {
    const pg = await graph(`/${PAGE}`, { fields: "followers_count,fan_count" });
    out.page_followers = Number(pg.followers_count ?? pg.fan_count ?? 0);
  } catch (e) { out.page_error = str((e as Error).message, 160); }
  const { data, error } = await db.rpc("meta_follow_save", { p: out });
  if (error) throw new Error("save " + error.message);
  return { ...out, saved: data };
}
// people who wrote to the page's Instagram since `since`: first message, username, phone if written. Nothing is stored here.
async function inbox(since: string, until: string) {
  const pt = str((await graph(`/${PAGE}`, { fields: "access_token" })).access_token, 1000);
  if (!pt) throw new Error("no_page_token");
  const cut = Date.parse(since), top = until ? Date.parse(until) : Infinity, rows: any[] = [], t0 = Date.now();
  const convs: any[] = [];
  let j = await graph(`/${PAGE}/conversations`, { platform: "instagram", limit: "20", fields: "id,updated_time" }, pt), pages = 1;
  for (;;) {
    let old = false;
    for (const c of j.data ?? []) {
      const u = Date.parse(c.updated_time);
      if (u < cut) { old = true; continue; }
      if (u <= top) convs.push(c);
    }
    if (old || !j?.paging?.next || pages >= 40) break;
    j = await graph(j.paging.next, {}, pt); pages++;
  }
  let partial = "";
  for (const c of convs) {
    if (Date.now() - t0 > 110_000) { partial = str(c.updated_time, 30); break; }
    let ms: any[] = [], them: any = null;
    try {
      const cv = await graph(`/${str(c.id, 220)}`, { fields: "participants,messages.limit(12){message,from,created_time}" }, pt);
      them = (cv.participants?.data ?? []).find((p: any) => !/^or__damri$/i.test(String(p.username ?? "")));
      ms = (cv.messages?.data ?? []).slice().reverse();
    } catch (e) { rows.push({ conv: str(c.id, 60), last_at: str(c.updated_time, 30), error: str((e as Error).message, 120) }); continue; }
    const inb = ms.filter((m: any) => them && String(m.from?.id) === String(them.id));
    const txt = inb.map((m: any) => str(m.message, 400)).join(" | ");
    rows.push({ igsid: str(them?.id, 30), username: str(them?.username, 80), first_at: str(inb[0]?.created_time ?? ms[0]?.created_time, 30),
      last_at: str(c.updated_time, 30), n_in: inb.length, n_all: ms.length, first: str(inb[0]?.message, 300),
      text: txt.slice(0, 1000), phone: (txt.match(MOBILE) ?? [""])[0] });
  }
  return { pages, convs: convs.length, partial, rows };
}

async function accountsOf(db: any, cfg: any): Promise<string[]> {
  if (cfg.accounts?.length) return cfg.accounts;
  const list = cfg.discovered?.accounts ?? [];
  if (list.length) return list.map((a: any) => a.id);
  const r = await probe(db);
  return r.accounts.map((a: any) => a.id);
}

async function probe(db: any) {
  const me = await graph("/me", { fields: "id,name" });
  const acc = await all("/me/adaccounts", { fields: "account_id,name,currency,timezone_name,account_status,business_name", limit: "100" });
  let perms: string[] = [];
  try { perms = (await graph("/me/permissions")).data?.filter((p: any) => p.status === "granted").map((p: any) => p.permission) ?? []; } catch { /* system users may not list */ }
  const disc = {
    me: { id: str(me.id, 30), name: str(me.name, 120) }, permissions: perms, at: new Date().toISOString(),
    accounts: acc.map((a: any) => ({ id: str(a.account_id, 30), name: str(a.name, 200), currency: str(a.currency, 5), tz: str(a.timezone_name, 60),
      status: Number(a.account_status ?? 0), business: str(a.business_name, 200) })),
  };
  await db.rpc("meta_save_state", { p_backfill: null, p_cursor: null, p_discovered: disc, p_last_run: null });
  return disc;
}

async function structure(db: any, accounts: string[]) {
  const out: any = {};
  const filt = JSON.stringify([{ field: "effective_status", operator: "IN", value: STATUSES }]);
  for (const a of accounts) {
    const camps = await all(act(a) + "/campaigns", { limit: "200", filtering: filt,
      fields: "id,account_id,name,objective,status,effective_status,buying_type,daily_budget,lifetime_budget,budget_remaining,special_ad_categories,start_time,stop_time,created_time,updated_time" });
    const sets = await all(act(a) + "/adsets", { limit: "200", filtering: filt,
      fields: "id,account_id,campaign_id,name,status,effective_status,optimization_goal,billing_event,bid_strategy,daily_budget,lifetime_budget,targeting,promoted_object,destination_type,start_time,end_time,created_time,updated_time" });
    const ads = await all(act(a) + "/ads", { limit: "200", filtering: filt,
      fields: "id,account_id,campaign_id,adset_id,name,status,effective_status,created_time,updated_time,creative{id,name,title,body,thumbnail_url,call_to_action_type,url_tags,effective_object_story_id,object_story_spec,asset_feed_spec}" });
    const adRows = ads.map((x: any) => {
      const ci = creativeInfo(x.creative);
      const { creative: _c, ...rest } = x;
      return { ...rest, creative_id: str(x.creative?.id, 30), ...ci };
    });
    const r1 = await db.rpc("meta_apply_struct", { p_kind: "campaigns", p: camps });
    const r2 = await db.rpc("meta_apply_struct", { p_kind: "adsets", p: sets });
    const r3 = await db.rpc("meta_apply_struct", { p_kind: "ads", p: adRows });
    for (const r of [r1, r2, r3]) if (r.error) throw new Error("save: " + r.error.message);
    // lead forms used by the ads (name + questions); a form the token can't read is skipped, the leads still come by ad
    const forms = [...new Set(adRows.map((x: any) => x.form_id).filter(Boolean))] as string[];
    const fRows: any[] = [];
    for (const f of forms) {
      try { const j = await graph("/" + f, { fields: "id,name,status,page,created_time,questions" }); fRows.push({ ...j, page_id: j.page?.id }); } catch { /* no page access */ }
    }
    if (fRows.length) await db.rpc("meta_apply_struct", { p_kind: "forms", p: fRows });
    out[a] = { campaigns: camps.length, adsets: sets.length, ads: ads.length, forms: forms.length, formsRead: fRows.length };
  }
  return out;
}

// whole days: ad rows replace what we had for those days, then Meta's own account total is saved next to our sum
async function insights(db: any, a: string, from: string, to: string) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const range = JSON.stringify({ since: from, until: to });
  const rows = await all(act(a) + "/insights", { level: "ad", time_increment: "1", time_range: range, fields: INSIGHT_FIELDS.join(","),
    use_unified_attribution_setting: "true", limit: "500" });
  const mapped = rows.map(insightRow);
  const keys = new Set(mapped.map((r) => r.ad_id + "|" + r.day));
  const { data: n, error } = await db.rpc("meta_apply_insights", { p_account: a, p_days: days, p: mapped });
  if (error) throw new Error("save: " + error.message);
  const recon = await recount(db, a, from, to);
  return { account: a, from, to, rows: rows.length, saved: n, same_ad_day_twice: rows.length - keys.size, recon };
}

async function recount(db: any, a: string, from: string, to: string) {
  const tot = await all(act(a) + "/insights", { level: "account", time_increment: "1", time_range: JSON.stringify({ since: from, until: to }),
    fields: "date_start,spend,impressions,clicks,actions", use_unified_attribution_setting: "true", limit: "500" });
  const byDay = new Map(tot.map((x: any) => [x.date_start, x]));
  const out: any[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const x: any = byDay.get(d) ?? {};
    const { data, error } = await db.rpc("meta_save_recon", { p_account: a, p_day: d, p_spend: Number(x.spend ?? 0), p_impr: Number(x.impressions ?? 0),
      p_leads: actionVal(x.actions, LEAD), p_clicks: Number(x.clicks ?? 0) });
    if (error) throw new Error("recon: " + error.message);
    out.push({ day: d, meta: data.meta_spend, ours: data.db_spend, match: data.match });
  }
  return { days: out.length, bad: out.filter((x) => !x.match) };
}

function leadRow(x: any, account: string) {
  const f: Record<string, string> = {};
  for (const q of x.field_data ?? []) f[str(q.name, 80)] = str((q.values ?? []).join(", "), 500);
  const pick = (re: RegExp) => Object.entries(f).find(([k]) => re.test(k.toLowerCase()))?.[1] ?? "";
  return {
    id: str(x.id, 30), created_time: str(x.created_time, 40), account_id: account, campaign_id: str(x.campaign_id, 30),
    adset_id: str(x.adset_id, 30), ad_id: str(x.ad_id, 30), form_id: str(x.form_id, 30), platform: str(x.platform, 20),
    is_organic: x.is_organic === true, phone: pick(/phone|טלפון|נייד/), email: pick(/email|מייל|אימייל/),
    full_name: pick(/full_name|^name$|שם/), fields: f,
  };
}

// every ad that ever pointed to a lead form (or any lead-objective ad): its leads created after `since`
async function leads(db: any, a: string, since: string) {
  const { data: ads } = await db.from("meta_ads").select("id, form_id, campaign_id").eq("account_id", a);
  const { data: camps } = await db.from("meta_campaigns").select("id, objective").eq("account_id", a);
  const leadCamp = new Set((camps ?? []).filter((c: any) => /LEAD/.test(c.objective ?? "")).map((c: any) => c.id));
  const targets = (ads ?? []).filter((x: any) => x.form_id || leadCamp.has(x.campaign_id));
  const ts = Math.floor(Date.parse(since) / 1000);
  let saved = 0, matched = 0, newest = since, denied = 0;
  for (const ad of targets) {
    let list: any[] = [];
    try {
      list = await all(`/${ad.id}/leads`, { limit: "500", fields: "id,created_time,ad_id,adset_id,campaign_id,form_id,field_data,is_organic,platform",
        filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: ts }]) });
    } catch (e) {
      if (e instanceof MetaError && (e.code === 200 || e.code === 10 || e.code === 190 || e.code === 100)) { denied++; continue; }
      throw e;
    }
    if (!list.length) continue;
    const rows = list.map((x) => leadRow(x, a));
    const { data, error } = await db.rpc("meta_apply_leads", { p: rows });
    if (error) throw new Error("leads: " + error.message);
    saved += data.saved; matched += data.matched;
    for (const r of rows) { const t = new Date(r.created_time.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).toISOString(); if (t > newest) newest = t; }
  }
  return { account: a, ads: targets.length, saved, matched, no_permission_ads: denied, newest };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = (await req.json()) ?? {}; } catch { body = {}; }
  const cron = req.headers.get("x-sync-secret");
  if (cron) {
    const { data: ok } = await db.rpc("meta_check_cron", { s: cron });
    if (ok !== true) return json(403, { error: "forbidden" });
    // the cron / server-side caller (secret kept in vault, called from pg_net) may ask for any read mode; default = hourly sync
    body = { ...body, mode: typeof body?.mode === "string" ? body.mode : "sync" };
  } else {
    const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
      global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
    });
    const { data: ok } = await user.rpc("meta_can_run");
    if (ok !== true) return json(419, { error: "unauthorized" });
  }
  if (!Deno.env.get("META_ACCESS_TOKEN")) return json(503, { error: "no_token" });
  const MODES = ["probe", "structure", "insights", "backfill", "leads", "recount", "sync", "follows", "inbox"];
  const mode = MODES.includes(body?.mode) ? body.mode : "probe";
  const started = Date.now(), budget = 120_000;
  const { data: cfg } = await db.from("meta_sync_config").select("*").eq("id", 1).single();
  if (!cfg) return json(500, { error: "no_config" });
  try {
    if (mode === "probe") return json(200, { ok: true, ...(await probe(db)) });
    if (mode === "follows") return json(200, { ok: true, ...(await follows(db)) });
    if (mode === "inbox") {   // server-side callers only (it returns message text)
      if (!cron) return json(403, { error: "forbidden" });
      return json(200, { ok: true, ...(await inbox(DAY.test(String(body.since ?? "")) ? String(body.since) : addDays(todayIL(), -10), /^\d{4}-\d{2}-\d{2}T[\d:.+Z-]{0,20}$/.test(String(body.until ?? "")) ? String(body.until) : "")) });
    }
    const accounts = /^\d{1,30}$/.test(String(body.account ?? "")) ? [String(body.account)] : await accountsOf(db, cfg);
    if (!accounts.length) return json(200, { ok: false, error: "no_accounts" });
    const today = todayIL();
    const from = DAY.test(String(body.from ?? "")) ? String(body.from) : addDays(today, -2);
    const to = DAY.test(String(body.to ?? "")) ? String(body.to) : today;
    if (to < from || Date.parse(to) - Date.parse(from) > 92 * 864e5) return json(400, { error: "bad_range" });
    if (mode === "structure") return json(200, { ok: true, structure: await structure(db, accounts) });
    if (mode === "recount") {
      const out: any = {};
      for (const a of accounts) out[a] = await recount(db, a, from, to);
      return json(200, { ok: true, recount: out });
    }
    if (mode === "insights") {
      const out: any[] = [];
      for (const a of accounts) for (let d = from; d <= to && Date.now() - started < budget; d = addDays(d, 7)) {
        const e = addDays(d, 6) > to ? to : addDays(d, 6);
        out.push(await insights(db, a, d, e));
      }
      return json(200, { ok: true, insights: out });
    }
    if (mode === "leads") {
      const since = String(body.since ?? cfg.cursor?.leads_at ?? cfg.since);
      const out: any[] = [];
      for (const a of accounts) out.push(await leads(db, a, since));
      const newest = out.reduce((m, x) => (x.newest > m ? x.newest : m), cfg.cursor?.leads_at ?? "");
      await db.rpc("meta_save_state", { p_backfill: null, p_cursor: { leads_at: newest }, p_discovered: null, p_last_run: null });
      const { data: re } = await db.rpc("meta_rematch");
      return json(200, { ok: true, leads: out, rematched: re });
    }
    if (mode === "backfill") {
      const st = { ...(cfg.backfill ?? {}) } as any;
      if (DAY.test(String(body.since ?? ""))) { st.next = body.since; st.done = false; }
      if (!st.next) st.next = cfg.since;
      const steps: any[] = [];
      if (!st.structure) { steps.push({ structure: await structure(db, accounts) }); st.structure = true; }
      while (!st.done && Date.now() - started < budget - 30_000) {
        const e = addDays(st.next, 6) > today ? today : addDays(st.next, 6);
        for (const a of accounts) steps.push(await insights(db, a, st.next, e));
        st.next = addDays(e, 1);
        if (st.next > today) st.done = true;
        await db.rpc("meta_save_state", { p_backfill: st, p_cursor: null, p_discovered: null, p_last_run: null });
      }
      return json(200, { ok: true, state: st, steps });
    }
    // sync (hourly)
    if (!cfg.enabled) return json(200, { ok: true, skipped: "disabled" });
    const night = hourIL() === 3;
    const run: any = { at: new Date().toISOString(), night };
    // every 10 minutes: numbers + leads; the heavy structure pull (campaigns / ad sets / ads / creatives) once an hour
    if (new Date().getUTCMinutes() < 10 || body.structure === true) run.structure = await structure(db, accounts);
    run.insights = [];
    const sFrom = addDays(today, night ? -27 : -2);
    for (const a of accounts) for (let d = sFrom; d <= today; d = addDays(d, 7)) {
      const e = addDays(d, 6) > today ? today : addDays(d, 6);
      const r = await insights(db, a, d, e);
      run.insights.push({ account: a, from: d, to: e, rows: r.rows, bad: r.recon.bad.length });
    }
    const since = new Date(Date.parse(cfg.cursor?.leads_at || cfg.since) - 36e5).toISOString();
    run.leads = [];
    // lead-form leads only when the token may read them (leads_retrieval); otherwise every ad is a wasted denied call
    const canLeads = (cfg.discovered?.permissions ?? []).includes("leads_retrieval");
    if (canLeads) for (const a of accounts) run.leads.push(await leads(db, a, since));
    const newest = run.leads.reduce((m: string, x: any) => (x.newest > m ? x.newest : m), cfg.cursor?.leads_at ?? "");
    const { data: re } = await db.rpc("meta_rematch");
    run.rematched = re;
    await db.rpc("meta_save_state", { p_backfill: null, p_cursor: { leads_at: newest }, p_discovered: null, p_last_run: run });
    return json(200, { ok: true, ...run });
  } catch (e) {
    const rate = e instanceof MetaError && RATE.has(e.code);
    const msg = (e instanceof MetaError ? `meta_${e.code}_${e.sub}: ` : "") + String((e as Error)?.message ?? e).replace(/access_token=[^&\s]+/g, "access_token=***");
    console.log(JSON.stringify({ mode, error: msg }));
    await db.rpc("meta_save_state", { p_backfill: null, p_cursor: null, p_discovered: null, p_last_run: { at: new Date().toISOString(), mode, error: msg } });
    return json(rate ? 429 : 502, { ok: false, mode, error: msg, rate_limited: rate });
  }
});
