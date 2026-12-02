// Fireberry -> My Side live app, one-way and READ-ONLY (Supabase Edge Function, Deno).
//
// Hard rules enforced in code:
//   1. Only read calls ever leave this function (exact allowlist below). Nothing is ever written to Fireberry.
//   2. The Fireberry token lives only in Supabase secrets (FIREBERRY_TOKEN), never in the browser, repo or chat.
//      Use a dedicated Fireberry user with the read-only role, so even the token itself cannot write.
//   3. Who may run it: an admin with 2FA (button in the admin page), or the 5-minute schedule (pg_cron), whose
//      secret is generated inside the database (vault) and checked there. Nobody types or sees it.
//   4. "discover" reads only the structure (fields, status values, user names). No client records.
//   5. "sync" runs only when an admin switched it on in fb_sync_config (after checklist section ג).
//      The first run takes first_run_max records (10) so they can be checked by hand.
import { createClient } from "jsr:@supabase/supabase-js@2";

const FB = "https://api.fireberry.com";
const ACCOUNT = 1; // "לקוחות" (leads and clients share this object in My Side's Fireberry)
// exact read-only allowlist. Fireberry also has POST/PUT/DELETE endpoints that write; none of them can be reached.
const ALLOWED: { method: string; path: RegExp }[] = [
  { method: "POST", path: /^\/api\/v3\/query$/ },                               // read-only search
  { method: "GET", path: /^\/metadata\/records$/ },                             // list of object types (structure only)
  { method: "GET", path: /^\/metadata\/records\/\d{1,5}\/fields$/ },            // field list of an object (structure only)
  { method: "GET", path: /^\/metadata\/records\/\d{1,5}\/fields\/[A-Za-z0-9_]{1,64}\/values$/ }, // picklist values
  { method: "GET", path: /^\/api\/record\/crmuser$/ },                          // user names (for owner mapping)
];
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-region, x-sync-secret",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

async function fireberry(method: "GET" | "POST", path: string, body?: unknown) {
  if (!ALLOWED.some((a) => a.method === method && a.path.test(path))) throw new Error(`blocked: ${method} ${path}`);
  const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim();
  if (!token) throw new Error("no_token");
  const res = await fetch(FB + path, {
    method,
    headers: { tokenid: token, "content-type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 || res.status === 403) throw new Error(`fireberry_auth_${res.status}`);
  if (res.status === 429) throw new Error("fireberry_rate_limited");
  if (!res.ok) throw new Error(`fireberry_${res.status}`);
  return res.json();
}

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const OPEN_STAGES = new Set(["new", "noanswer", "follow"]);
const STAGES = new Set(["new", "noanswer", "follow", "contact", "qualify", "meeting", "proposal", "won", "lost", "invalid", "lostmeet"]);
const SOURCES = new Set(["fb", "google", "ig", "ref", "web", "webinar"]);
const daysAgo = (d?: string) => (d ? Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 864e5)) : 0);
const hoursAgo = (d?: string) => (d ? Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 36e5)) : 0);
const str = (v: unknown, max = 200) => (v == null ? "" : String(v).slice(0, max));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // ---- who is calling
  let mode = "sync", by = "schedule", body: any = {};
  try { body = (await req.json()) ?? {}; } catch { body = {}; }
  const MODES = ["sync", "discover", "objects", "fields", "values", "backfill", "probe", "recount", "verify"];
  const cronSecret = req.headers.get("x-sync-secret");
  if (cronSecret) {
    const { data: ok } = await db.rpc("fb_check_cron", { s: cronSecret });
    if (ok !== true) return json(403, { error: "forbidden" });
  } else {
    const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
      global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
    });
    const { data: ok } = await user.rpc("fb_can_run");
    if (ok !== true) return json(419, { error: "unauthorized" });
    by = "admin";
  }
  mode = MODES.includes(body?.mode) ? body.mode : "sync";
  if (!Deno.env.get("FIREBERRY_TOKEN")) return json(503, { error: "no_token" });

  const { data: cfg, error: cfgErr } = await db.from("fb_sync_config").select("*").eq("id", 1).single();
  if (!cfg) { console.log(JSON.stringify({ no_config: cfgErr?.code, msg: cfgErr?.message })); return json(500, { error: "no_config" }); }

  // ---- structure only (no client records): object list, fields of an object, picklist values
  const num = (v: unknown) => (/^\d{1,5}$/.test(String(v)) ? String(v) : "1");
  const fname = (v: unknown) => (/^[A-Za-z0-9_]{1,64}$/.test(String(v)) ? String(v) : "");
  try {
    if (mode === "objects") {
      const o = await fireberry("GET", "/metadata/records");
      return json(200, (o?.data ?? []).map((x: any) => ({ type: str(x.objectType ?? x.objecttype ?? x.id, 10), name: str(x.name ?? x.displayName ?? x.systemName, 80), sys: str(x.systemName ?? x.collectionName ?? "", 60) })));
    }
    if (mode === "fields") {
      const f = await fireberry("GET", `/metadata/records/${num(body.object)}/fields`);
      return json(200, (f?.data ?? []).map((x: any) => ({ name: str(x.fieldName ?? x.name, 64), label: str(x.label ?? x.displayName, 80), type: str(x.systemFieldTypeId ?? x.type, 40) })));
    }
    if (mode === "probe") {
      // diagnostics for the notes query: same read-only query endpoint, 5 rows, returns only status / error text / row count
      const base = ["noteid", "objectid", "objecttypecode", "notetext", "ownerid", "createdby", "createdon", "modifiedon"];
      const tries: Record<string, unknown> = {};
      for (const f of ["objecttypecode", "notetext", "ownerid", "createdby", "createdon", "modifiedon", "subject", "notetype", "recordid", "modifiedby"])
        tries[f] = { objectType: 7, fields: [{ name: "noteid" }, { name: "objectid" }, { name: f }], pageNumber: 1, pageSize: 5 };
      tries.sortMod = { objectType: 7, fields: [{ name: "noteid" }, { name: "objectid" }], orderBy: [{ name: "modifiedon", order: "desc" }], pageNumber: 1, pageSize: 5 };
      tries.big = { objectType: 7, fields: [{ name: "noteid" }, { name: "objectid" }], pageNumber: 1, pageSize: 500 };
      const token = (Deno.env.get("FIREBERRY_TOKEN") ?? "").trim(), out: Record<string, unknown> = {};
      for (const [k, b] of Object.entries(tries)) {
        const r = await fetch(FB + "/api/v3/query", { method: "POST", headers: { tokenid: token, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(b) });
        const t = await r.text(); let rows = -1; try { rows = (JSON.parse(t)?.data?.Data ?? JSON.parse(t)?.data ?? []).length; } catch { /* not json */ }
        out[k] = { status: r.status, rows, err: r.ok ? "" : t.slice(0, 300) };
      }
      return json(200, out);
    }
    if (mode === "recount") {
      // independent check for the reconciliation report: count straight from Fireberry (not through the sync code),
      // per month (Fireberry's own local date) and status, from body.since (default 2026-09-01). Counts only, no client data.
      const since = /^\d{4}-\d{2}-\d{2}$/.test(String(body.since ?? "")) ? String(body.since) : "2026-09-01";
      const spec: Record<string, { type: number; id: string; date: string; extra: string[] }> = {
        accounts: { type: 1, id: "accountid", date: "createdon", extra: ["statuscode", "originatingleadcode"] },
        meetings: { type: 6, id: "activityid", date: "scheduledstart", extra: ["statuscode", "objecttypecode", "objectid"] },
      };
      const out: Record<string, unknown> = {};
      for (const [k, o] of Object.entries(spec)) {
        const c: Record<string, Record<string, number>> = {}; let n = 1, seen = 0, total = 0;
        for (; n <= 60; n++) {
          const r = await fireberry("POST", "/api/v3/query", { objectType: o.type, fields: [o.id, o.date, ...o.extra].map((name) => ({ name })),
            orderBy: [{ name: o.date, order: "desc" }], pageNumber: n, pageSize: 500 });
          const rows = (r?.data ?? []) as any[]; total += rows.length;
          let older = 0;
          for (const x of rows) {
            const d = str(x[o.date], 40); if (!d || d.slice(0, 10) < since) { older++; continue; }
            const mon = d.slice(0, 7), st = str(x.statuscode, 10) || "-";
            (c[mon] ??= {}); c[mon][st] = (c[mon][st] ?? 0) + 1; c[mon]._all = (c[mon]._all ?? 0) + 1; seen++;
            if (k === "accounts") { const s2 = "src:" + (str(x.originatingleadcode, 20) || "-"); c[mon][s2] = (c[mon][s2] ?? 0) + 1; }
            if (k === "meetings") { const t = "otc:" + (x.objecttypecode == null ? "null" : JSON.stringify(x.objecttypecode).slice(0, 12)); c[mon][t] = (c[mon][t] ?? 0) + 1;
              const oid = str(x.objectid, 64); c[mon][oid ? "hasObj" : "noObj"] = (c[mon][oid ? "hasObj" : "noObj"] ?? 0) + 1; }
          }
          if (r?.isLastPage || !rows.length || older === rows.length) break;
        }
        out[k] = { since, pages: n, scanned: total, counted: seen, byMonth: c };
      }
      return json(200, out);
    }
    if (mode === "values") {
      const n = fname(body.field); if (!n) return json(400, { error: "field" });
      const v = await fireberry("GET", `/metadata/records/${num(body.object)}/fields/${n}/values`);
      return json(200, (v?.data?.values ?? v?.data ?? []).map((x: any) => ({ value: str(x.value ?? x.id, 40), name: str(x.name ?? x.text, 80) })));
    }
  } catch (e) { return json(502, { error: String(e).replace(/[^a-z_0-9 :]/gi, "").slice(0, 80) }); }

  // ---- discover: structure only
  if (mode === "discover") {
    try {
      const f = await fireberry("GET", `/metadata/records/${ACCOUNT}/fields`);
      const fields = (f?.data ?? []).map((x: any) => ({ name: str(x.fieldName ?? x.name, 64), label: str(x.label ?? x.displayName, 80), type: str(x.systemFieldTypeId ?? x.type, 40) }));
      const picks: Record<string, { value: string; name: string }[]> = {};
      for (const key of ["status", "source"]) {
        const fname = cfg.fields?.[key];
        if (!fname || !/^[A-Za-z0-9_]{1,64}$/.test(fname)) continue;
        try {
          const v = await fireberry("GET", `/metadata/records/${ACCOUNT}/fields/${fname}/values`);
          picks[key] = (v?.data?.values ?? v?.data ?? []).map((x: any) => ({ value: str(x.value ?? x.id, 40), name: str(x.name ?? x.text, 80) }));
        } catch (e) { picks[key] = []; console.log(JSON.stringify({ discover_values: key, err: String(e) })); }
      }
      const u = await fireberry("GET", "/api/record/crmuser");
      const users = (u?.data?.Records ?? u?.data ?? []).map((x: any) => ({ id: str(x.crmuserid ?? x.userid ?? x.id, 64), name: str(x.fullname ?? x.username ?? x.name, 80) }));
      const discovered = { at: new Date().toISOString(), fieldCount: fields.length, fields, picks, users };
      await db.rpc("fb_save_run_state", { p_cursor: null, p_discovered: discovered });
      console.log(JSON.stringify({ mode, by, fields: fields.length, users: users.length }));
      return json(200, discovered);
    } catch (e) {
      console.log(JSON.stringify({ mode, by, err: String(e) }));
      return json(502, { error: String(e).replace(/[^a-z_0-9 :]/gi, "").slice(0, 80) });
    }
  }

  // ---- sync / backfill: leads (object 1), meetings (object 6), notes (object 7). Only POST /api/v3/query (read-only search).
  // sync     = every 5 minutes: whatever changed since the last run, newest first, stop at the first unchanged record
  // backfill = the full first pull, a few pages per call, state kept in fb_sync_config.backfill
  if (!cfg.enabled) return json(200, { skipped: "disabled" });
  const F = { ...cfg.fields, noans: cfg.fields?.noans ?? "pcfsystemfield569" };
  // history fields on the account (read only): סטטוס קודם, תאריך שינוי סטטוס, פגישה קרובה, הגיע לפגישה, תאריך מכירה, סטטוס תהליך
  const H = { prev: "pcfsystemfield223", changedAt: "pcfsystemfield219", nextMeetAt: "pcfsystemfield351", arrivedAt: "pcfsystemfield589",
              saleAt: "pcfsystemfield429", process: "pcfsystemfield567", signedAt: "pcfsystemfield590", startAt: "pcfsystemfield217",
              // manager KPIs (0016): why in follow-up / not relevant / invalid, campaign
              reasonFirst: "pcfsystemfield480", reasonNotrel: "pcfsystemfield565", reasonNotrel2: "pcfsystemfield478", reasonInvalid: "pcfsystemfield566",
              campaign: "campaignid", waCampaign: "pcfsystemfield507" };
  const mapped = new Set(Object.keys(cfg.stage_map ?? {}));
  const who = (id: unknown) => { const k = str(id, 64); return k ? cfg.user_map?.[k.toLowerCase()] ?? cfg.user_map?.[k] ?? null : null; };
  const COORD_AS: Record<string, string> = { michal: "omer" }; // Shon sells as "michal" and coordinates as "omer"
  const MST: Record<string, string> = { "3": "set", "1": "held", "9": "signed", "10": "nosign", "8": "follow", "11": "follow", "2": "cancel" };
  const CONF: Record<string, string> = { "1": "yes", "2": "no", "3": "maybe" };
  const day = (v: unknown) => str(v, 40).slice(0, 10);                 // Fireberry times are Israel time
  const hm = (v: unknown) => str(v, 40).slice(11, 16);
  const when = (v: unknown) => { const s = str(v, 40); return s.length >= 16 ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}` : s; };
  const clean = (t: unknown) => str(t, 20000).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
  const lidOf = (v: unknown) => { const s = str(v, 64).toUpperCase(); return /^[A-Z0-9-]{1,64}$/.test(s) ? "FB-" + s : null; };
  const userName = new Map<string, string>(((cfg.discovered?.users ?? []) as any[]).map((u) => [String(u.id).toLowerCase(), String(u.name)]));
  // a Fireberry user who has no login here keeps their real name ("x:<name>"), so the card shows who it really is; Admin Admin = nobody
  const whoX = (id: unknown) => { const w = who(id); if (w) return w; const k = str(id, 64).toLowerCase(); const nm = k ? userName.get(k) : "";
    return nm && nm !== "Admin Admin" ? "x:" + nm.trim().slice(0, 60) : null; };
  const srcName = new Map<string, string>(((cfg.discovered?.picks?.source ?? []) as any[]).map((x) => [String(x.value), String(x.name)]));

  function leadRow(x: any) {
    const fid = str(x._id ?? x.accountid, 64);
    if (!/^[A-Za-z0-9-]{1,64}$/.test(fid)) return null;
    const status = str(x[F.status], 40), source = str(x[F.source], 40), owner = str(x[F.owner], 64), noans = str(x[F.noans], 10);
    const created = x[F.created], modified = x[F.modified];
    const repP = whoX(x[F.rep]), c0 = whoX(x[F.coord]), coordP = c0 ? COORD_AS[c0] ?? c0 : null, ownerP = whoX(owner);
    // conversion facts: every account (also the ones not imported), dates as Fireberry has them
    const facts = { status, prev: str(x[H.prev], 40), changedAt: str(x[H.changedAt], 40), createdAt: str(created, 40), modifiedAt: str(modified, 40),
      nextMeetAt: str(x[H.nextMeetAt], 40), arrivedAt: str(x[H.arrivedAt], 40), saleAt: str(x[H.saleAt], 40), process: str(x[H.process], 10),
      source, rep: repP ?? "", coord: coordP ?? "", noans, signedAt: str(x[H.signedAt], 40), startAt: str(x[H.startAt], 40),
      reasonFirst: str(x[H.reasonFirst], 10), reasonNotrel: str(x[H.reasonNotrel], 10), reasonNotrel2: str(x[H.reasonNotrel2], 10),
      reasonInvalid: str(x[H.reasonInvalid], 10), campaign: str(x[H.campaign], 64).toLowerCase(), waCampaign: str(x[H.waCampaign], 10) };
    // Orel 2026-11-15: every account comes in (all of them matter for learning and future mailing). Nothing is dropped.
    // rep/coord always sent (null = nobody in Fireberry), so a change or removal there reaches the app too
    const people: Record<string, string | null> = { rep: repP, coord: coordP };
    if (!repP && !coordP && ownerP) people[["shiran", "omer"].includes(ownerP) ? "coord" : "rep"] = ownerP;
    let stage = cfg.stage_map?.[status]; if (!STAGES.has(stage)) stage = "new";
    const noN = /^\d+$/.test(noans) ? Number(noans) : 0;
    if (stage === "new" && noN > 0) stage = "noanswer";                 // "אין מענה מס׳" filled on a new lead
    if (stage === "lost" && facts.arrivedAt) stage = "lostmeet";          // לא רלוונטי after the client came to a meeting
    const src = cfg.source_map?.[source];
    const fb = {
      name: str(x[F.name]) || "ליד מ-Fireberry", phone: str(x[F.phone], 40), email: str(x[F.email], 120), ...people,
      fb: { id: fid, status, noans, source, srcName: srcName.get(source) ?? "", owner, signedAt: facts.signedAt, startAt: facts.startAt, createdAt: str(created, 40), modifiedAt: str(modified, 40), prevStatus: facts.prev, statusChangedAt: facts.changedAt,
            nextMeetAt: facts.nextMeetAt, arrivedAt: facts.arrivedAt, saleAt: facts.saleAt, process: facts.process, syncedAt: new Date().toISOString() },
    };
    const init = {
      source: SOURCES.has(src) ? src : "web", budget: 0, goal: "", rep: null, coord: null, created: daysAgo(created), touch: hoursAgo(modified),
      // next step: only leads still waiting for a call get an open task, dated when Fireberry got them (so an old lead shows as late, not "today").
      // Everything else has no invented task. _ts = when these relative day/hour counters were true (the app ages them from here).
      next: OPEN_STAGES.has(stage)
        ? { d: -daysAgo(created), type: "call", text: stage === "new" ? "שיחה ראשונה לליד שנכנס מ-Fireberry" : "ניסיון נוסף + וואטסאפ" }
        : { d: -daysAgo(modified), type: "call", text: "אין צעד הבא בפיירברי" },
      done: !OPEN_STAGES.has(stage), notes: [], tasks: [], attended: null, status: "none", _ts: Date.now(),
    };
    return { id: "FB-" + fid, init, fb, stage, facts, ...(noN ? { noN } : {}) };
  }
  function meetRow(x: any) {
    if (String(x.objecttypecode ?? "1") !== "1") return null;
    const lid = lidOf(x.objectid); if (!lid) return null;
    const start = str(x.scheduledstart, 40), end = str(x.scheduledend, 40);
    const dur = start && end ? Math.max(15, Math.round((Date.parse(end) - Date.parse(start)) / 6e4)) : 60;
    const st = str(x.statuscode, 10), seller = whoX(x.ownerid), c0 = whoX(x.pcfsystemfield111);
    return { lid, mst: MST[st] ?? "set", meet: {
      date: day(start), time: hm(start) || "10:00", dur, type: /זום|zoom/i.test(str(x.location) + str(x.subject)) ? "zoom" : "office",
      title: "", conf: CONF[str(x.pcfsystemfield107, 4)] ?? "sent", fbId: str(x.activityid ?? x._id, 64), fbStart: start, fbStatus: st,
      with: seller, withName: userName.get(str(x.ownerid, 64).toLowerCase()) ?? "", coord: c0 ? COORD_AS[c0] ?? c0 : null,
      coordName: userName.get(str(x.pcfsystemfield111, 64).toLowerCase()) ?? "", subject: str(x.subject, 120), location: str(x.location, 120),
      // manager KPIs (0016): when and by whom it was booked, why not bought / cancelled, follow-up date
      fbCreated: str(x.createdon, 40), fbCreatedBy: whoX(x.createdby) ?? "", fbModified: str(x.modifiedon, 40),
      fbNoBuy: str(x.pcfsystemfield112, 10), fbCancel: str(x.pcfsystemfield109, 10), fbFollowAt: str(x.pcfsystemfield120, 40) } };
  }
  // call length in seconds: "משך שיחה" as seconds, "h:mm:ss" / "mm:ss" or a decimal; else "משך שיחה (דק')" in minutes; else empty (unknown)
  function callSec(d: unknown, mins: unknown) {
    const t = str(d, 20).trim();
    if (/^\d{1,7}(\.\d+)?$/.test(t)) return String(Math.round(Number(t)));
    const m = t.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/); if (m) return String((Number(m[1] ?? 0) * 3600) + Number(m[2]) * 60 + Number(m[3]));
    const n = str(mins, 20).trim(); if (/^\d{1,5}(\.\d+)?$/.test(n)) return String(Math.round(Number(n) * 60));
    return "";
  }
  // Fireberry "שיחת טלפון" (object 100): Voice Center call stamps. Who, when, how long, answered or not.
  function callRow(x: any) {
    const id = str(x.calllogid ?? x._id, 64); if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
    return { id, lead: lidOf(x.accountid), at: str(x.createdon, 40), dur: callSec(x.duration, x.pcfsystemfield101),
      owner: whoX(x.ownerid) ?? "", performer: str(x.pcfsystemfield100, 80), status: str(x.status, 10), kind: str(x.type, 10) };
  }
  // company dashboard (0017): every meeting with its activity type (all meetings, also ones not on a client), and the
  // "עסקאות" object (1016). Only the fields the dashboard counts by; no ID numbers, addresses or phones of the deal.
  function mdashRow(x: any) {
    const id = str(x.activityid ?? x._id, 64); if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
    return { id, type: str(x.activitytypecode, 10), status: str(x.statuscode, 10), start: str(x.scheduledstart, 40), created: str(x.createdon, 40),
      modified: str(x.modifiedon, 40), lead: String(x.objecttypecode ?? "1") === "1" ? lidOf(x.objectid) : null, otc: str(x.objecttypecode ?? "", 10),
      // team calendar (0060): who holds it, who booked it, when it ends, its subject; every appointment, so the calendar matches Fireberry
      owner: whoX(x.ownerid) ?? "", coord: (() => { const c0 = whoX(x.pcfsystemfield111); return c0 ? COORD_AS[c0] ?? c0 : ""; })(),
      end: str(x.scheduledend, 40), subject: str(x.subject, 160) };
  }
  function dealRow(x: any) {
    const id = str(x.customobject1016id ?? x._id, 64); if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
    return { id, lead: lidOf(x.pcfsystemfield100), meet: str(x.pcfsystemfield101, 64).toLowerCase(), process: str(x.pcfsystemfield102, 10),
      dtype: str(x.pcfsystemfield104, 10), amount: str(x.pcfsystemfield105, 20), project: str(x.pcfsystemfield116, 10), owner: whoX(x.ownerid) ?? "",
      created: str(x.createdon, 40), modified: str(x.modifiedon, 40), bought: str(x.pcfsystemfield149, 40), left: str(x.pcfsystemfield119, 40),
      changed: str(x.pcfsystemfield121, 40) };
  }
  function noteRow(x: any) {
    if (String(x.objecttypecode ?? "1") !== "1") return null;
    const lid = lidOf(x.objectid); if (!lid) return null;
    const text = clean(x.notetext); if (!text) return null;
    const by = userName.get(str(x.ownerid ?? x.createdby, 64).toLowerCase()) ?? "";
    return { lid, note: { t: when(x.createdon), x: by ? `${by}: ${text}` : text, ch: "fb", fbId: str(x.noteid ?? x._id, 64), at: str(x.createdon, 40) } };
  }
  const OBJ: Record<string, { type: number; fields: string[]; row: (x: any) => any; key: "leads" | "meets" | "notes" | "calls" | "mdash" | "deals"; size?: number }> = {
    accounts: { type: ACCOUNT, key: "leads", row: leadRow,
      fields: ["name", "phone", "email", "status", "source", "owner", "rep", "coord", "created", "modified", "noans"].map((k) => F[k]).concat(Object.values(H)).filter((x) => /^[A-Za-z0-9_]{1,64}$/.test(x ?? "")) },
    meetings: { type: 6, key: "meets", row: meetRow,
      fields: ["activityid", "objectid", "objecttypecode", "scheduledstart", "scheduledend", "statuscode", "ownerid", "pcfsystemfield111", "pcfsystemfield107", "subject", "location", "modifiedon",
               "createdon", "createdby", "pcfsystemfield112", "pcfsystemfield109", "pcfsystemfield120"] },
    notes: { type: 7, key: "notes", row: noteRow,   // no objecttypecode here: Fireberry answers 500 for it on notes (probe 2026-11-15); notes on non-accounts are skipped by id
      fields: ["noteid", "objectid", "notetext", "ownerid", "createdby", "createdon", "modifiedon"] },
    calls: { type: 100, key: "calls", row: callRow,
      fields: ["calllogid", "accountid", "createdon", "modifiedon", "duration", "pcfsystemfield101", "ownerid", "pcfsystemfield100", "status", "type"] },
    mdash: { type: 6, key: "mdash", row: mdashRow,
      fields: ["activityid", "activitytypecode", "statuscode", "scheduledstart", "createdon", "modifiedon", "objectid", "objecttypecode",
               "scheduledend", "ownerid", "pcfsystemfield111", "subject"] },
    deals: { type: 1016, key: "deals", row: dealRow,
      fields: ["customobject1016id", "pcfsystemfield100", "pcfsystemfield101", "pcfsystemfield102", "pcfsystemfield104", "pcfsystemfield105", "pcfsystemfield116",
               "ownerid", "createdon", "modifiedon", "pcfsystemfield149", "pcfsystemfield119", "pcfsystemfield121"] },
  };
  async function page(kind: string, n: number, by = "modifiedon") {
    const o = OBJ[kind];
    const r = await fireberry("POST", "/api/v3/query", { objectType: o.type, fields: o.fields.map((name) => ({ name })), orderBy: [{ name: by, order: "desc" }], pageNumber: n, pageSize: o.size ?? 500 });
    return { rows: (r?.data ?? []) as any[], last: !!r?.isLastPage || !(r?.data ?? []).length };
  }
  async function apply(kind: string, rows: any[]) {
    const out = rows.map(OBJ[kind].row).filter(Boolean);
    if (kind === "mdash" || kind === "deals") {
      const { data, error } = await db.rpc(kind === "mdash" ? "fb_apply_mdash" : "fb_apply_deals", kind === "mdash" ? { p: out } : { p: out, p_full: false });
      if (error) throw new Error("db_" + (error.code ?? "error"));
      return { [kind]: Number(data) || 0 };
    }
    if (kind === "calls") {
      console.log(JSON.stringify({ callDurSample: rows.slice(0, 8).map((x) => [str(x.duration, 20), str(x.pcfsystemfield101, 20), str(x.status, 4)]) }));
      const { data, error } = await db.rpc("fb_apply_calls", { p: out });
      if (error) throw new Error("db_" + (error.code ?? "error"));
      return { calls: Number(data) || 0 };
    }
    const p = { p_leads: kind === "accounts" ? out : [], p_meets: kind === "meetings" ? out : [], p_notes: kind === "notes" ? out : [] };
    const { data, error } = await db.rpc("fb_apply", p);
    if (error) throw new Error("db_" + (error.code ?? "error"));
    return data as Record<string, number>;
  }
  const add = (a: Record<string, number>, b: Record<string, number>) => { for (const k in b) a[k] = (a[k] ?? 0) + (b[k] ?? 0); };
  const total: Record<string, number> = { fetched: 0 };
  if (mode === "verify") try {
    // field-by-field check, Fireberry now vs the app now. Read-only on both sides. Returns counts and up to 5 lead ids per field.
    const app = new Map<string, any>();
    for (let from = 0; ; from += 2000) {
      const { data, error } = await db.rpc("fb_verify_snapshot", { p_from: from, p_n: 2000 });
      if (error) return json(500, { error: "db_" + (error.code ?? "read") });
      const rows = (data ?? []) as any[]; rows.forEach((r) => app.set(r.id, r)); if (rows.length < 2000) break;
    }
    const bad: Record<string, { n: number; ids: string[] }> = {}, miss = (k: string, id: string) => { const b = (bad[k] ??= { n: 0, ids: [] }); b.n++; if (b.ids.length < 5) b.ids.push(id); };
    const unmapped: Record<string, number> = {}; let seen = 0, changedSince = 0;
    const o = OBJ.accounts;
    for (let n = 1; n <= 60; n++) {
      const { rows, last } = await page("accounts", n);
      for (const x of rows) {
        const e = leadRow(x); if (!e) continue; seen++;
        const a = app.get(e.id); if (!a) { miss("missing_in_app", e.id); continue; }
        if (a.modifiedAt !== e.fb.fb.modifiedAt) { changedSince++; continue; }   // changed in Fireberry after our last copy: the next sync takes it
        const want = e.fb as any, eq = (k: string, v1: unknown, v2: unknown) => { if (String(v1 ?? "") !== String(v2 ?? "")) miss(k, e.id); };
        eq("name", a.name, want.name); eq("phone", a.phone, want.phone); eq("email", a.email, want.email);
        eq("rep", a.rep, want.rep); eq("coord", a.coord, want.coord);
        eq("status", a.status, want.fb.status); eq("source", a.source, want.fb.source); eq("noans", a.noans, want.fb.noans);
        eq("createdAt", a.createdAt, want.fb.createdAt); eq("arrivedAt", a.arrivedAt, want.fb.arrivedAt);
        eq("stage", a.stage, e.stage);
        for (const [k, f] of [["rep", F.rep], ["coord", F.coord], ["owner", F.owner]] as const) {
          const id = str(x[f], 64); if (id && !whoX(id) && !who(id)) { const nm = userName.get(id.toLowerCase()) ?? id; unmapped[k + ":" + nm] = (unmapped[k + ":" + nm] ?? 0) + 1; }
        }
      }
      if (last) break;
    }
    // notes: for 25 leads with the most notes, count Fireberry's notes on that record (filtered query) vs the card
    const notes: Record<string, unknown>[] = [];
    const top = [...app.values()].map((a: any) => ({ id: a.id, n: Number(a.fbNotes) || 0 })).sort((p, q) => q.n - p.n);
    const sample = [...top.slice(0, 15), ...top.filter((t) => t.n > 0).slice(-10)];
    for (const t of sample) {
      const guid = t.id.slice(3);
      try {
        const r = await fireberry("POST", "/api/v3/query", { objectType: 7, fields: [{ name: "noteid" }, { name: "objectid" }], query: `(objectid = ${guid})`, pageNumber: 1, pageSize: 500 });
        const rows = (r?.data ?? []) as any[], own = rows.filter((z) => str(z.objectid, 64).toUpperCase() === guid.toUpperCase());
        notes.push({ id: t.id, app: t.n, fireberry: own.length, filtered: own.length === rows.length });
      } catch (err) { notes.push({ id: t.id, app: t.n, err: String(err).slice(0, 60) }); }
    }
    return json(200, { seen, inApp: app.size, changedSince, mismatches: bad, unmappedUsers: unmapped, notes, fieldsChecked: o.fields.length });
  } catch (e) { return json(502, { error: String(e).replace(/[^a-z_0-9 :]/gi, "").slice(0, 120) }); }
  const { data: run } = await db.from("sync_runs").insert({ object: mode === "backfill" ? "backfill" : "app_leads" }).select("id").single();
  try {
    if (mode === "backfill") {
      // a few pages per call; a temporary 1-minute schedule calls again until phase = done
      let bf = { phase: "accounts", page: 1, ...(cfg.backfill ?? {}) } as any;
      // default full order; a re-pass can name its own phases, e.g. ["accounts","meetings","calls"] (calls only back to bf.callsSince)
      const order: string[] = Array.isArray(bf.order) && bf.order.every((k: unknown) => typeof k === "string" && OBJ[k as string]) ? bf.order : ["accounts", "meetings", "notes"];
      if (bf.phase === "done") return json(200, { backfill: "done" });
      if (bf.busyUntil && Date.parse(bf.busyUntil) > Date.now()) return json(200, { backfill: "busy" });
      await db.rpc("fb_save_state", { p: { backfill: { ...bf, busyUntil: new Date(Date.now() + 150e3).toISOString() } } });
      const t0 = Date.now(); let pages = 0;
      const marks: Record<string, string> = {};
      while (bf.phase !== "done" && pages < 8 && Date.now() - t0 < 90e3) {
        // team calendar re-pass (0060, Orel 2026-11-22 "רק מה-15/11 והלאה"): appointments by start time, newest first, down to bf.mdashSince
        const mSince = bf.phase === "mdash" && /^\d{4}-\d{2}-\d{2}$/.test(String(bf.mdashSince ?? "")) ? String(bf.mdashSince) : "";
        const { rows, last } = await page(bf.phase, bf.page, mSince ? "scheduledstart" : "modifiedon");
        if (bf.page === 1 && rows[0]?.modifiedon && !mSince) marks[bf.phase] = str(rows[0].modifiedon, 40);   // newest = where the 5-minute sync continues
        total.fetched += rows.length; add(total, await apply(bf.phase, rows)); pages++;
        const oldest = (bf.phase === "calls" && /^\d{4}-\d{2}-\d{2}$/.test(String(bf.callsSince ?? "")) && rows.length > 0 &&
          rows.every((x) => str(x.modifiedon, 10) < String(bf.callsSince))) ||
          (!!mSince && rows.length > 0 && rows.every((x) => str(x.scheduledstart, 10) < mSince));
        if (last || oldest) { bf = { ...bf, phase: order[order.indexOf(bf.phase) + 1] ?? "done", page: 1 }; } else bf = { ...bf, page: bf.page + 1 };
      }
      bf.busyUntil = null; bf.updatedAt = new Date().toISOString();
      bf.totals = { ...(bf.totals ?? {}) }; add(bf.totals, total);
      await db.rpc("fb_save_state", { p: { backfill: bf, ...(marks.accounts ? { cursor_at: marks.accounts } : {}),
        cursors: { ...(marks.meetings ? { meet: marks.meetings } : {}), ...(marks.notes ? { note: marks.notes } : {}), ...(marks.calls ? { call: marks.calls } : {}),
                 ...(marks.mdash ? { mdash: marks.mdash } : {}), ...(marks.deals ? { deal: marks.deals } : {}) } } });
      await db.from("sync_runs").update({ finished_at: new Date().toISOString(), fetched: total.fetched, upserted: (total.inserted ?? 0) + (total.updated ?? 0) }).eq("id", run!.id);
      console.log(JSON.stringify({ mode, by, phase: bf.phase, page: bf.page, ...total }));
      return json(200, { backfill: bf.phase, page: bf.page, ...total });
    }
    // incremental: per object, newest first, stop at the first record not changed since its cursor
    const since: Record<string, string | null> = { accounts: cfg.cursor_at, meetings: cfg.cursors?.meet ?? cfg.cursor_at, notes: cfg.cursors?.note ?? cfg.cursor_at,
                                                   calls: cfg.cursors?.call ?? null, mdash: cfg.cursors?.mdash ?? null, deals: cfg.cursors?.deal ?? null };
    const marks: Record<string, string> = {};
    // calls join the 5-minute sync only after their first pull (the backfill re-pass sets their cursor)
    // company dashboard objects too, after their first full pull (backfill order ["mdash","deals"] sets their cursors)
    for (const kind of ["accounts", "meetings", "notes", ...(since.calls ? ["calls"] : []), ...(since.mdash ? ["mdash"] : [])]) {
      const s = since[kind] ? Date.parse(String(since[kind])) : 0;
      for (let n = 1; n <= 6; n++) {
        const { rows, last } = await page(kind, n);
        if (n === 1 && rows[0]?.modifiedon) marks[kind] = str(rows[0].modifiedon, 40);
        const fresh = s ? rows.filter((x) => x.modifiedon && Date.parse(x.modifiedon) > s) : rows.slice(0, cfg.first_run_max);
        total.fetched += fresh.length; if (fresh.length) add(total, await apply(kind, fresh));
        if (last || fresh.length < rows.length || !s) break;
      }
    }
    // deals (about a hundred): the whole object every run, so a deal deleted in Fireberry also leaves the mirror
    if (since.deals) {
      const all: any[] = [];
      for (let n = 1; n <= 10; n++) { const { rows, last } = await page("deals", n); if (n === 1 && rows[0]?.modifiedon) marks.deals = str(rows[0].modifiedon, 40); all.push(...rows); if (last) break; }
      total.fetched += all.length;
      const out = all.map(dealRow).filter(Boolean);
      if (out.length) { const { data, error } = await db.rpc("fb_apply_deals", { p: out, p_full: true }); if (error) throw new Error("db_" + (error.code ?? "error")); total.deals = Number(data) || 0; }
    }
    await db.rpc("fb_save_state", { p: { ...(marks.accounts ? { cursor_at: marks.accounts } : {}),
      cursors: { ...(marks.meetings ? { meet: marks.meetings } : {}), ...(marks.notes ? { note: marks.notes } : {}), ...(marks.calls ? { call: marks.calls } : {}),
                 ...(marks.mdash ? { mdash: marks.mdash } : {}), ...(marks.deals ? { deal: marks.deals } : {}) } } });
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), fetched: total.fetched, upserted: (total.inserted ?? 0) + (total.updated ?? 0) }).eq("id", run!.id);
    console.log(JSON.stringify({ mode, by, ...total }));
    return json(200, total);
  } catch (e) {
    if (mode === "backfill") await db.rpc("fb_save_state", { p: { backfill: { ...(cfg.backfill ?? {}), busyUntil: null, lastError: String(e).slice(0, 120) } } });
    await db.from("sync_runs").update({ finished_at: new Date().toISOString(), fetched: total.fetched, error: String(e).slice(0, 200) }).eq("id", run!.id);
    console.log(JSON.stringify({ mode, by, err: String(e) }));
    return json(502, { error: String(e).replace(/[^a-z_0-9 :]/gi, "").slice(0, 80), ...total });
  }
});
