// Digital signing of support agreements through PowerDoc (Supabase Edge Function, Deno). Orel chose PowerDoc 2026-11-17.
//
// Hard rules:
//   1. The PowerDoc keys live only here, as Supabase secrets POWERDOC_API_KEY and POWERDOC_ACCOUNT_TOKEN (set by Orel in
//      Supabase, never in chat, never in the browser). Every PowerDoc call is made from this function.
//   2. Who may do what is decided in the database (0034): es_prepare / es_open / es_file run AS THE USER (2FA, may
//      write / see the lead); template linking is managers only. This function never trusts the browser's lead data.
//   3. PowerDoc's callbacks (?hook=1) carry our secret in the "token" header (vault es_hook_secret, checked here).
//      The signed PDF is fetched with the one-time document token and stored in the PRIVATE storage bucket 'esign'.
//   4. Default channel is WhatsApp from the company's Bulldog number (Orel 2026-11-18): PowerDoc only prepares the
//      document (target "Link", it sends nothing), and this function sends the link through Bulldog (same API and checks
//      as wa-send / 0032: wa_send_prep as the user picks the phone, wa_record_sent logs it in the card's WhatsApp tab).
//      Email stays as a fallback and is sent by PowerDoc. Secrets: also BULLDOG_API_KEY (already set for wa-send).
//   5. Nothing is written to Fireberry.
// Deploy with "Verify JWT" OFF: PowerDoc's callbacks have no Supabase JWT; user calls are checked below (my_profile).
import { createClient } from "jsr:@supabase/supabase-js@2";

const PD = "https://extapi.powerdoc.co";
const BUCKET = "esign";
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const HOOK = `${URL_}/functions/v1/powerdoc?hook=1`;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "");
const admin = () => createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

function keys() {
  const k = clean(Deno.env.get("POWERDOC_API_KEY")), a = clean(Deno.env.get("POWERDOC_ACCOUNT_TOKEN"));
  return k && a ? `Bearer ${k};${a}` : "";
}
class PdError extends Error { constructor(public status: number, public code: unknown, msg: string) { super(msg); } }
async function pd(method: string, route: string, body?: unknown, raw = false) {
  const auth = keys();
  if (!auth) throw new PdError(503, "not_configured", "PowerDoc keys are not set");
  const r = await fetch(PD + route, {
    method, headers: { "content-type": "application/json", authorization: auth },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (raw) { if (!r.ok) throw new PdError(r.status, r.status, await r.text().catch(() => "")); return r; }
  const t = await r.text();
  let j: any = null; try { j = t ? JSON.parse(t) : {}; } catch { j = { text: t.slice(0, 300) }; }
  if (!r.ok || (j && j.error && j.error !== 0)) {
    console.log(JSON.stringify({ pd: route.replace(/[0-9a-f-]{36}/gi, "<id>"), status: r.status, code: j?.errorCode ?? j?.error, msg: (j?.errorMessage || j?.message || "").slice(0, 200) }));
    throw new PdError(r.status || 500, j?.errorCode ?? j?.error, j?.errorMessage || j?.message || "PowerDoc error");
  }
  return j;
}

// WhatsApp through Bulldog, exactly like wa-send (0032): phone from wa_send_prep (as the user), logged with wa_record_sent
const BULLDOG = "https://api.bulldog-wp.co.il/v1/messages";
function bdKey() { return (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, ""); }
async function waPrep(sb: any, lead: string) {
  const { data, error } = await sb.rpc("wa_send_prep", { p_id: lead });
  if (error) { const m = error.message ?? ""; return { err: /rate_limited/.test(m) ? "rate_limited" : /no_phone/.test(m) ? "bad_phone" : "not_allowed" }; }
  return { prep: data };
}
async function waSend(lead: string, prep: any, text: string) {
  const key = bdKey(); if (!key) return "wa_not_configured";
  // Bulldog answers 429 when it is busy: wait as it asks (max 8 s) and try again, up to 2 more times
  let r: Response, out: any = {};
  for (let i = 0; ; i++) {
    r = await fetch(BULLDOG, { method: "POST", headers: { "content-type": "application/json", Token: key }, body: JSON.stringify({ phone: prep.phone, message: text }) });
    const raw = await r.text(); out = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    const why = r.ok ? "" : String(out?.errorCode ?? out?.error ?? "").slice(0, 60) + " " + String(out?.message ?? raw).replace(/\d{7,}/g, "#").slice(0, 200);
    console.log(JSON.stringify({ wa: r.status, why, retryAfter: r.headers.get("retry-after"), try: i, user: prep.uid, at: new Date().toISOString() }));
    if (r.status !== 429 || i >= 2 || /window_expired|template/i.test(why)) break;
    const ra = Number(r.headers.get("retry-after")); await new Promise((ok) => setTimeout(ok, Math.min(8, ra > 0 ? ra : 3 * (i + 1)) * 1000));
  }
  if (!r.ok) return /window_expired|template message required/i.test(String(out?.errorCode ?? "") + String(out?.message ?? "")) ? "wa_window" : r.status === 429 ? "wa_busy" : /not.*(exist|registered|whatsapp)/i.test(String(out?.message ?? "")) ? "not_on_whatsapp" : "wa_failed";
  const id = String(out?.id ?? out?.waId ?? out?.message?.id ?? crypto.randomUUID()).slice(0, 190);
  const { error } = await admin().rpc("wa_record_sent", { p_lead: lead, p_msg_id: id, p_body: text, p_agent: prep.name, p_uid: prep.uid });
  if (error) console.log(JSON.stringify({ wa_record_error: error.code }));
  return "";
}
// has this client written to the Bulldog number in the last 24 hours (WhatsApp's free-reply window)?
async function waWindowOpen(phone: string) {
  const d = String(phone || "").replace(/\D/g, "").replace(/^(00)?972/, "").replace(/^0+/, "");
  if (!/^[0-9]{8,10}$/.test(d)) return false;
  const { data } = await admin().from("wa_messages").select("at").eq("client_phone", d).eq("direction", "in")
    .gte("at", new Date(Date.now() - 23.5 * 3600e3).toISOString()).limit(1);
  return !!(data && data.length);
}
const firstName = (n: string) => (/^משפחת /.test(n) ? n : String(n || "").trim().split(/\s+/)[0] || "");
const waText = (name: string, title: string, link: string, agent: string) =>
  `היי ${firstName(name)}, מצורף ${title} של מיי סייד לחתימה דיגיטלית:\n${link}\n\nהחתימה לוקחת דקה מהנייד. אם יש שאלה, אני כאן.${agent ? "\n" + agent + ", מיי סייד" : ""}`;

// Israeli phone for PowerDoc SMS: 05XXXXXXXX
function ilPhone(p: string) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("972")) d = "0" + d.slice(3);
  return /^05\d{8}$/.test(d) ? d : "";
}

// ------------------------------------------------------------------ PowerDoc callbacks
async function hook(req: Request) {
  const db = admin();
  const { data: secret } = await db.rpc("es_hook_secret");
  const got = req.headers.get("token") ?? "";
  if (!secret || got.length !== String(secret).length || got !== secret) return json(401, { error: "unauthorized" });
  const ct = req.headers.get("content-type") ?? "", rawBody = await req.text();
  let b: any = null; try { b = JSON.parse(rawBody); } catch { try { b = Object.fromEntries(new URLSearchParams(rawBody)); } catch { b = null; } }
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { /* keep */ } }
  const pick = (o: any, ...ks: string[]) => { for (const k of ks) { const hit = Object.keys(o ?? {}).find((x) => x.toLowerCase() === k.toLowerCase()); if (hit && o[hit] != null && o[hit] !== "") return o[hit]; } return undefined; };
  const inner = pick(b, "data", "submission", "payload") ?? {};
  const sid = String(pick(b, "submissionId", "submission_id", "signedSubmissionId") ?? pick(inner, "submissionId", "id") ?? ""),
    ev = String(pick(b, "event", "eventType", "type", "eventName") ?? pick(inner, "event", "eventType") ?? "");
  if (b && typeof b === "object" && !b.documentList && Array.isArray(inner.documentList)) b.documentList = inner.documentList;
  if (!/^[0-9a-f-]{36}$/i.test(sid)) {   // log the SHAPE only (names, never values) so a new format can be fixed
    console.log(JSON.stringify({ hook_bad: true, ct, len: rawBody.length, keys: Object.keys(b ?? {}).slice(0, 40), inner: Object.keys(inner ?? {}).slice(0, 40), ev }));
    return json(400, { error: "bad_submission" });
  }
  console.log(JSON.stringify({ hook: ev, sid, at: new Date().toISOString() }));

  const p: Record<string, unknown> = { sid, event: ev };
  if (/^signedwith(token|file)$/i.test(ev)) {
    const list = pick(b, "documentList", "documents") ?? pick(inner, "documentList", "documents");
    const doc = (Array.isArray(list) ? list : [])[0] ?? {};
    const b64 = pick(doc, "documentBase64Data", "base64", "data"), tok = pick(doc, "documentToken", "token") ?? pick(b, "documentToken");
    console.log(JSON.stringify({ hook_signed: ev, sid, keys: Object.keys(b ?? {}).slice(0, 40), docs: Array.isArray(list) ? list.length : typeof list, docKeys: Object.keys(doc).slice(0, 20) }));
    let bytes: Uint8Array | null = null;
    if (b64) bytes = Uint8Array.from(atob(String(b64)), (c) => c.charCodeAt(0));
    else if (tok) bytes = await signedFile(String(tok));
    if (bytes) {
      const pdf = bytes.length > 4 && String.fromCharCode(...bytes.slice(0, 4)) === "%PDF";
      if (!pdf) return json(502, { error: "not_a_pdf" });   // PowerDoc retries / can be re-POSTed for 72 hours
      // the lead of this submission (from our own record, never from the callback body)
      const { data: rq } = await db.rpc("es_event", { p: { sid, event: "noop" } });
      if (!rq) return json(200, { ok: true, unknown: true });
      await db.storage.createBucket(BUCKET, { public: false }).catch(() => {});
      const path = `${rq.lead_id}/${rq.cid}-${sid}.pdf`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: true });
      if (up.error) { console.log(JSON.stringify({ store: up.error.message })); return json(500, { error: "store" }); }
      p.file_path = path;
    }
    if (b.audit) p.audit = b.audit;
  }
  const { data, error } = await db.rpc("es_event", { p });
  if (error) { console.log(JSON.stringify({ event_error: error.message })); return json(500, { error: "db" }); }
  return json(200, { ok: true, known: !!data });
}

// the signed PDF behind a 30-minute document token
async function signedFile(token: string): Promise<Uint8Array> {
  const r = await pd("GET", `/api/v1/submission/post/document/${encodeURIComponent(token)}`, undefined, true);
  const ct = r.headers.get("content-type") ?? "";
  if (!/json/i.test(ct)) return new Uint8Array(await r.arrayBuffer());
  const j = await r.json();
  const s = typeof j === "string" ? j : Object.values(j ?? {}).find((v) => typeof v === "string" && (v as string).length > 100) as string;
  if (!s) throw new PdError(502, "no_file", "no file in response");
  if (s.startsWith("%PDF")) return Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

// ------------------------------------------------------------------ the app (logged in, 2FA)
// app field keys a template field can be linked to (es_templates.fmap)
function values(prep: any): Record<string, string> {
  const l = prep.lead ?? {}, c = prep.contract ?? {}, p = l.p ?? {}, f = c.fields ?? {};
  const v: Record<string, string> = {};
  for (const [k, x] of Object.entries(f)) if (typeof x === "string" || typeof x === "number") v[k] = String(x);
  v.name ||= l.name ?? ""; v.phone ||= l.phone ?? "";
  v.idn ||= p.idn ?? ""; v.email ||= p.email ?? ""; v.address ||= p.address ?? "";
  return v;
}

async function app(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const sb = createClient(URL_, PUBLISHABLE, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: me, error } = await sb.rpc("my_profile");
  if (error || !me || !me.active || !me.mfa) return json(419, { error: "unauthorized" });
  let b: any; try { b = await req.json(); } catch { return json(400, { error: "bad_json" }); }
  const act = String(b?.action ?? "");
  const lead = String(b?.lead ?? ""), cid = String(b?.cid ?? "");

  if (act === "status") return json(200, { configured: !!keys() });

  if (act === "send") {
    const { data: prep, error: e1 } = await sb.rpc("es_prepare", { p_lead: lead, p_cid: cid });
    if (e1 || !prep) return json(403, { error: (e1?.message ?? "").includes("no template") ? "no_template" : (e1?.message ?? "").includes("already") ? "already_signed" : "not_allowed" });
    const v = values(prep);
    let target = b?.target === "Email" ? "Email" : "WhatsApp";
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email) ? v.email : "";
    let wa: any = null;
    if (target === "WhatsApp") {   // check the phone and the Bulldog key BEFORE PowerDoc counts a send
      if (!bdKey()) return json(503, { error: "wa_not_configured" });
      const w = await waPrep(sb, lead); if (w.err) return json(w.err === "rate_limited" ? 429 : 400, { error: w.err });
      wa = w.prep;
      // The Bulldog number is the official WhatsApp Business API: free text only reaches a client who wrote to us in the
      // last 24 hours. Otherwise PowerDoc sends the signing link by SMS to the same phone, automatically.
      if (!(await waWindowOpen(wa.phone || v.phone))) { target = "Phone"; wa = null; if (!ilPhone(v.phone)) return json(400, { error: "bad_phone" }); }
    }
    if (target === "Email" && !email) return json(400, { error: "bad_email" });

    // the template's own structure, filled with the client's details by the manager's field links
    const form = await pd("GET", `/api/v1/submission/${prep.tpl.form_id}/short`);
    const sub = form.submission ?? form;
    const fmap: Record<string, string> = prep.tpl.fmap ?? {};
    const pages = (sub.pages ?? []).map((pg: any) => ({
      id: pg.id,
      areas: (pg.areas ?? []).map((a: any) => {
        const k = fmap[`${pg.id}:${a.id}`];
        return k && v[k] ? { ...a, value: v[k] } : a;
      }),
    }));
    const body = {
      submission: {
        ...sub, signedFormId: prep.tpl.form_id, pages,
        callbackId: cid, callbackAddId: lead, externalID: lead, clientName: v.name,
        phone: ilPhone(v.phone), email,
        // WhatsApp: PowerDoc only makes the link (sends nothing); Email: PowerDoc sends it
        target: target === "WhatsApp" ? "Link" : target, allowSend: target !== "WhatsApp",
        language: "he", isActive: true, isSaveDisplay: true, emailNotification: "WithSignedFile",
      },
    };
    const r = await pd("POST", "/api/v1/submission", body);
    const sid = String(r.submissionId ?? ""), link = String(r.result ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(sid) || !/^https:\/\//.test(link)) return json(502, { error: "pd_no_submission" });
    const { error: e2 } = await admin().rpc("es_record", { p: { sid, lead_id: lead, cid, tpl: prep.tpl.tpl, title: prep.contract.title ?? "", target, link, uid: prep.uid } });
    if (e2) { console.log(JSON.stringify({ record_error: e2.message })); return json(500, { error: "db" }); }
    if (wa) {
      const err = await waSend(lead, wa, waText(v.name, prep.contract.title ?? "ההסכם", link, wa.name));
      if (err) return json(200, { ok: true, sid, target, waError: err });   // the agreement exists: "שלח שוב" retries the WhatsApp
    }
    return json(200, { ok: true, sid, target });
  }

  if (act === "resend") {
    const { data: o, error: e1 } = await sb.rpc("es_open", { p_lead: lead, p_cid: cid });
    if (e1) return json(403, { error: "not_allowed" });
    if (!o) return json(404, { error: "nothing_to_resend" });
    if (o.target === "WhatsApp") {
      const w = await waPrep(sb, lead); if (w.err) return json(w.err === "rate_limited" ? 429 : 400, { error: w.err });
      const { data: nm } = await sb.from("app_leads").select("name:data->>name").eq("id", lead).maybeSingle();
      const err = await waSend(lead, w.prep, waText(String(nm?.name ?? ""), o.title || "ההסכם", o.link, w.prep.name));
      if (err) return json(502, { error: err });
      return json(200, { ok: true, target: "WhatsApp" });
    }
    const r = await pd("PUT", `/api/v1/submission/resend/${o.sid}`, {});
    return json(200, { ok: true, target: r.target ?? o.target });
  }

  if (act === "file") {
    const { data: path, error: e1 } = await sb.rpc("es_file", { p_lead: lead, p_cid: cid });
    if (e1 || !path) return json(403, { error: "not_allowed" });
    const { data: s, error: e2 } = await admin().storage.from(BUCKET).createSignedUrl(path, 300, b?.view ? undefined : { download: `${cid}.pdf` });
    if (e2 || !s) return json(500, { error: "store" });
    return json(200, { url: s.signedUrl });
  }

  // ---- managers: link the app's agreements to PowerDoc templates
  const { data: mgr } = await sb.rpc("es_is_manager");
  if (!mgr) return json(403, { error: "managers_only" });

  if (act === "forms") {
    const r = await pd("GET", "/api/v1/common/forms");
    const out: { id: string; name: string; folder: string }[] = [];
    for (const f of r.signedForms ?? []) for (const t of f.signedForms ?? []) if (!t.isApprovalChain && !/^(OT|VP|EOT)$/.test(f.name ?? "")) out.push({ id: t.id, name: t.name, folder: f.name });
    return json(200, { forms: out });
  }
  if (act === "fields") {   // the template's fillable fields (full version has the display names)
    const id = String(b?.form_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: "bad_form" });
    const r = await pd("GET", `/api/v1/submission/${id}`);
    const sub = r.submission ?? r;
    const fields = (sub.pages ?? []).flatMap((pg: any) => (pg.areas ?? [])
      .filter((a: any) => /textbox|date|dropdown/i.test(String(a.type ?? "")))
      .map((a: any) => ({ key: `${pg.id}:${a.id}`, name: String(a.displayName ?? ""), type: String(a.type ?? ""), page: pg.id })));
    return json(200, { fields });
  }
  if (act === "hook") {     // register PowerDoc's callbacks for one linked template (once)
    const tpl = String(b?.tpl ?? "");
    const { data: list } = await sb.rpc("es_templates_list");
    const t = (list ?? []).find((x: any) => x.tpl === tpl);
    if (!t) return json(404, { error: "no_template" });
    const db = admin();
    const { data: secret } = await db.rpc("es_hook_secret");
    const cb = { contact: HOOK, token: secret, returnDataType: "None", returnAuditType: "All" };
    await pd("POST", "/api/v1/event", { signedFormId: t.form_id, events: [
      { event: "Opened", provider: "API", callback: cb },
      { event: "SignedWithToken", provider: "API", callback: cb },
      { event: "Blocked", provider: "API", callback: cb },
    ] });
    await db.rpc("es_hooked", { p_tpl: tpl });
    return json(200, { ok: true });
  }
  return json(400, { error: "bad_action" });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  try {
    return new URL(req.url).searchParams.get("hook") ? await hook(req) : await app(req);
  } catch (e) {
    if (e instanceof PdError) return json(e.status === 503 ? 503 : 502, { error: e.status === 503 ? "not_configured" : "powerdoc", code: e.code, message: String(e.message).slice(0, 200) });
    console.log(JSON.stringify({ crash: String(e).slice(0, 300) }));
    return json(500, { error: "server" });
  }
});
