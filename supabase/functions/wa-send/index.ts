// Send a WhatsApp message from the client card through Bulldog (Supabase Edge Function, Deno).
// Rules:
//   1. The browser never sees the Bulldog key. Secret (set by Orel in Supabase, never in chat): BULLDOG_API_KEY
//   2. The caller's own token decides everything: wa_send_prep (0032) checks login + 2FA + that the user sees this lead,
//      applies the rate limit, and returns the lead's phone. The browser cannot pick a phone number.
//   3. After Bulldog accepts the message it is recorded with the sender's name (wa_record_sent, service role).
//   4. Deploy with "Verify JWT" ON.
//   5. {lead, opener:true} (Orel 2026-11-23): when the client has not written in 24h, free text is refused by WhatsApp,
//      so the "פתיחת שיחה" button sends the Meta-approved template myside_open_chat ({{1}} client first name,
//      {{2}} sender first name). The server fills both; the browser sends no text.
//      {lead, opener:"hi"} (Orel 2026-11-23): the plain template myside_hi "היי, מה שלומך?" (no variables).
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const API = "https://api.bulldog-wp.co.il/v1/messages";
const MAX_TEXT = 4000;
const OPENER = "myside_open_chat";
const HI = "myside_hi", HI_TEXT = "היי, מה שלומך?";
const openerText = (client: string, agent: string) =>
  `היי ${client}, כאן ${agent} מ-My Side 👋\nרציתי לדבר איתך לגבי ההשקעה בנדל"ן.\nנוח לך עכשיו, או שעדיף בזמן אחר?`;
const firstName = (n: string) => { const s = String(n || "").trim(); return /^משפחת /.test(s) ? s : s.split(/\s+/)[0] || ""; };
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const key = (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, "");
  if (!key) return json(503, { error: "not_configured" });

  let body: any;
  try { body = JSON.parse((await req.text()).slice(0, 20_000)); } catch { return json(400, { error: "bad_json" }); }
  const lead = typeof body?.lead === "string" ? body.lead.slice(0, 120) : "";
  const opener = body?.opener === true || body?.opener === "hi";
  const hi = body?.opener === "hi";
  let text = opener ? "" : typeof body?.text === "string" ? body.text.replace(/\r\n/g, "\n").trim() : "";
  if (!lead || (!opener && !text)) return json(400, { error: "bad_request" });
  if (text.length > MAX_TEXT) return json(413, { error: "too_long" });

  // as the user: may they send to this lead, and to which phone
  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: prep, error } = await user.rpc("wa_send_prep", { p_id: lead });
  if (error) {
    const m = error.message ?? "";
    if (/rate_limited/.test(m)) return json(429, { error: "rate_limited" });
    if (/no_phone/.test(m)) return json(422, { error: "no_phone" });
    return json(403, { error: "forbidden" });
  }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let payload: unknown = { phone: prep.phone, message: text };
  if (hi) {
    text = HI_TEXT;
    payload = { phone: prep.phone, template: { name: HI, language: "he", body: [] } };
  } else if (opener) {
    // the user may see this lead (wa_send_prep passed), so reading its name here is safe
    const { data: row } = await admin.from("app_leads").select("data").eq("id", lead).maybeSingle();
    const client = firstName(String(row?.data?.name ?? "")).slice(0, 60) || "שלום";
    const agent = firstName(String(prep.name ?? "")).slice(0, 60) || "הצוות";
    text = openerText(client, agent);
    payload = { phone: prep.phone, template: { name: OPENER, language: "he", body: [{ name: "1", value: client }, { name: "2", value: agent }] } };
  }
  const r = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", Token: key },
    body: JSON.stringify(payload),
  });
  const raw = await r.text();
  let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
  console.log(JSON.stringify({ user: prep.uid, status: r.status, err: r.ok ? "" : String(out?.errorCode ?? out?.error ?? "").slice(0, 60), at: new Date().toISOString() }));
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) return json(502, { error: "bulldog_auth" });
    const why = String(out?.errorCode ?? "") + " " + String(out?.message ?? "");
    if (/window_expired|template message required/i.test(why)) return json(409, { error: "window_closed" });
    if (opener && /templat/i.test(why)) return json(409, { error: "tpl_pending" });
    if (/not.*(exist|registered|whatsapp)/i.test(String(out?.message ?? ""))) return json(422, { error: "not_on_whatsapp" });
    return json(502, { error: "bulldog", status: r.status });
  }

  const id = String(out?.id ?? out?.waId ?? out?.message?.id ?? crypto.randomUUID()).slice(0, 190);
  const { error: recErr } = await admin.rpc("wa_record_sent", { p_lead: lead, p_msg_id: id, p_body: text, p_agent: prep.name, p_uid: prep.uid });
  if (recErr) console.log(JSON.stringify({ record_error: recErr.code }));
  return json(200, { ok: true });
});
