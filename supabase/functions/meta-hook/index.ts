// Meta webhook receiver (Supabase Edge Function, Deno). Migration 0072.
// Orel 2026-11-23: every campaign lead comes in by itself, including Instagram. Decision: live system AND Fireberry.
//   page.leadgen        -> read the lead (GET graph.facebook.com/<leadgen_id>) -> mh_take_lead -> forward to Make / card
//   instagram messages  -> ig_take (DM)        -> card IG-<id>; a phone in the text is forwarded once
//   instagram comments  -> ig_take (comment)   -> same
// Rules:
//   1. Deploy with "Verify JWT" OFF (Meta cannot send a Supabase JWT). Safety: every POST must carry Meta's
//      X-Hub-Signature-256 = HMAC-SHA256(body, META_APP_SECRET); anything else gets 403 and is not read.
//      The subscribe check (GET) answers only with META_VERIFY_TOKEN.
//   2. GET-only to Meta (lead details, Instagram username). Nothing is ever sent, posted or replied on Meta.
//   3. Meta is always answered 200 for a signed event (otherwise it retries for hours); failures go to meta_hook_log.
//   4. Forward target = LEAD_FORWARD_URL (same Make route the agency landing pages use), kept only in secrets.
import { createClient } from "jsr:@supabase/supabase-js@2";

const GRAPH = "https://graph.facebook.com/v23.0";
const SECRET = Deno.env.get("META_APP_SECRET") || "";
const VERIFY = Deno.env.get("META_VERIFY_TOKEN") || "";
const TOKEN = (Deno.env.get("META_ACCESS_TOKEN") || "").trim();
const FORWARD = Deno.env.get("LEAD_FORWARD_URL") || "";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v).slice(0, max) : "");
const id = (v: unknown) => (/^[0-9_]{1,60}$/.test(str(v, 60)) ? str(v, 60) : "");

async function hmacHex(body: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, body));
  return Array.from(sig).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sameText(a: string, b: string) {     // constant-time compare
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function graphGet(path: string, fields: string) {
  const r = await fetch(`${GRAPH}/${path}?fields=${encodeURIComponent(fields)}`, {
    headers: { authorization: "Bearer " + TOKEN }, signal: AbortSignal.timeout(8000),
  });
  const t = await r.text();
  if (!r.ok) throw new Error("graph " + r.status + " " + t.slice(0, 160));
  return JSON.parse(t);
}
async function forward(payload: Record<string, unknown>) {
  if (!FORWARD) return { ok: false, err: "no LEAD_FORWARD_URL" };
  try {
    const r = await fetch(FORWARD, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    return { ok: r.ok, err: r.ok ? "" : "HTTP " + r.status };
  } catch (e) { return { ok: false, err: String(e).slice(0, 200) }; }
}

// lead form answers -> name / phone / email + the rest (Meta field names vary per form)
function readAnswers(fd: any[]) {
  const all: Record<string, string> = {}; let full = "", first = "", last = "", phone = "", email = "";
  for (const f of Array.isArray(fd) ? fd.slice(0, 40) : []) {
    const k = str(f?.name, 60).toLowerCase(), v = str(Array.isArray(f?.values) ? f.values.join(", ") : "", 300);
    if (!k) continue;
    all[k] = v;
    if (k === "full_name" || k === "שם_מלא" || k === "name") full ||= v;
    else if (k === "first_name") first ||= v;
    else if (k === "last_name") last ||= v;
    else if (k.includes("phone") || k.includes("טלפון")) phone ||= v;
    else if (k.includes("email") || k.includes("מייל")) email ||= v;
  }
  return { full: full || [first, last].filter(Boolean).join(" "), phone, email, all };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {                               // Meta's subscribe check
    const ok = VERIFY && url.searchParams.get("hub.mode") === "subscribe" && sameText(url.searchParams.get("hub.verify_token") || "", VERIFY);
    return ok ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("", { status: 405 });
  if (!SECRET) return new Response("not configured", { status: 503 });

  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.length > 200_000) return new Response("too big", { status: 413 });
  const sig = (req.headers.get("x-hub-signature-256") || "").replace(/^sha256=/, "");
  if (!sig || !sameText(sig, await hmacHex(raw))) return new Response("forbidden", { status: 403 });

  let b: any; try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("bad", { status: 400 }); }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const log = (object: string, kind: string, ref: string, ok: boolean, err?: string) =>
    db.rpc("mh_log", { p_object: object, p_kind: kind, p_ref: ref, p_ok: ok, p_err: err ?? null });
  const object = str(b?.object, 30);

  for (const e of Array.isArray(b?.entry) ? b.entry.slice(0, 50) : []) {
    // ---------------- A. lead forms
    if (object === "page") {
      for (const c of Array.isArray(e?.changes) ? e.changes : []) {
        if (c?.field !== "leadgen") continue;
        const lg = id(c?.value?.leadgen_id);
        if (!lg) continue;
        try {
          const L = await graphGet(lg, "id,created_time,ad_id,adset_id,campaign_id,form_id,platform,is_organic,field_data");
          const a = readAnswers(L.field_data);
          let formName = "";
          try { formName = str((await graphGet(id(L.form_id) || id(c.value.form_id), "name")).name, 120); } catch { /* name is optional */ }
          const p = { id: lg, created_time: str(L.created_time, 40), campaign_id: id(L.campaign_id), adset_id: id(L.adset_id),
            ad_id: id(L.ad_id || c.value.ad_id), form_id: id(L.form_id || c.value.form_id), form_name: formName,
            platform: str(L.platform, 20), is_organic: L.is_organic === true, full_name: a.full.slice(0, 120), phone: a.phone.slice(0, 30),
            email: a.email.slice(0, 120), fields: a.all };
          const { data, error } = await db.rpc("mh_take_lead", { p });
          if (error) throw error;
          if (data?.forward) {
            const f = await forward({ name: p.full_name, phone: data.phone, email: p.email, source: "פייסבוק טופס לידים",
              form: formName, form_id: p.form_id, campaign_id: p.campaign_id, adset_id: p.adset_id, ad_id: p.ad_id,
              utm_source: "facebook", utm_medium: "lead_form", utm_campaign: p.campaign_id, utm_content: p.ad_id, answers: a.all });
            await db.rpc("mh_forwarded", { p_id: lg, p_ok: f.ok, p_err: f.err || null });
          }
          await log("page", "leadgen", lg, true);
        } catch (err) { await log("page", "leadgen", lg, false, String(err)); }
      }
    }
    // ---------------- B. Instagram
    if (object === "instagram") {
      const own = id(e?.id);
      const take = async (p: Record<string, unknown>) => {
        const { data, error } = await db.rpc("ig_take", { p });
        if (error) throw error;
        if (data?.forward) {
          const f = await forward({ name: str(p.username, 80) ? "@" + p.username : "פנייה מאינסטגרם", phone: data.phone,
            source: "אינסטגרם", utm_source: "instagram", utm_medium: p.kind === "dm" ? "dm" : "comment", utm_content: str(p.media_id, 60),
            text: str(p.body, 500) });
          await db.rpc("ig_forwarded", { p_id: data.id, p_ok: f.ok, p_err: f.err || null });
        }
      };
      for (const m of Array.isArray(e?.messaging) ? e.messaging.slice(0, 50) : []) {
        const who = id(m?.sender?.id), mid = str(m?.message?.mid, 200);
        if (!who || !mid || m?.message?.is_echo || who === own) continue;
        try {
          let username = "";
          try { username = str((await graphGet(who, "username,name")).username, 80); } catch { /* needs instagram_manage_messages */ }
          const body = str(m.message.text, 4000) || (Array.isArray(m.message.attachments) ? "[" + str(m.message.attachments[0]?.type, 20) + "]" : "");
          await take({ ref: mid, igsid: who, username, kind: "dm", body, media_id: "", at: new Date(Number(m.timestamp) || Date.now()).toISOString() });
          await log("instagram", "dm", mid, true);
        } catch (err) { await log("instagram", "dm", mid, false, String(err)); }
      }
      for (const c of Array.isArray(e?.changes) ? e.changes : []) {
        if (c?.field !== "comments") continue;
        const v = c.value || {}, cid = id(v.id), who = id(v.from?.id);
        if (!cid || !who || who === own) continue;
        try {
          await take({ ref: "c" + cid, igsid: who, username: str(v.from?.username, 80), kind: "comment", body: str(v.text, 4000), media_id: id(v.media?.id) });
          await log("instagram", "comment", cid, true);
        } catch (err) { await log("instagram", "comment", cid, false, String(err)); }
      }
    }
  }
  return new Response("ok", { status: 200 });
});
