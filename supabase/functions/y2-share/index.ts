// Send a client his property page (Supabase Edge Function, Deno). Migration 0200.
// Orel 2026-12-02: "דף נכס ללקוח בלחיצה". Mark / Snir / managers make the page in the app (y2_share_make: a token + a snapshot of
// what the client may see), and this function sends the link to the client in WhatsApp from the official Bulldog line.
// Rules:
//   1. Deploy with "Verify JWT" ON. The caller's own token decides access: y2_share_wa_prep (0200) checks y2_can, the page's client,
//      the client's phone and a rate limit. The browser never picks a phone.
//   2. POST {token, act:"mode"} -> {mode}; POST {token} -> {ok, mode, wa}.
//   3. y2_share_cfg.mode: 'test' (default) = the message goes ONLY to test_phone (Orel); 'live' = to the client; 'off' = nothing.
//   4. Free text works only inside WhatsApp's 24h window; otherwise the answer is window_closed and the app offers a regular
//      WhatsApp link instead.
//   Secret (already set): BULLDOG_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const BULLDOG = "https://api.bulldog-wp.co.il/v1/messages";
const SITE = "https://myside-live.pages.dev/prop?t=";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const firstName = (n: string) => { const s = String(n || "").trim(); return /^משפחת /.test(s) ? s : s.split(/\s+/)[0] || ""; };
const bdKey = () => (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, "");
const waText = (client: string, agent: string, title: string, link: string) =>
  `היי ${client}, כאן ${agent} מ-My Side 👋\nמצאתי נכס שיכול להתאים לך: ${title}.\nכל הפרטים, הסרטון, התמונות והתשואה כאן:\n${link}\n\nמה דעתך? אם מעניין, נקבע סיור.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  let body: any;
  try { body = JSON.parse(await req.text()); } catch { return json(400, { error: "bad_json" }); }
  const token = typeof body?.token === "string" && /^[A-Za-z0-9_-]{20,40}$/.test(body.token) ? body.token : "";
  if (!token) return json(400, { error: "bad_request" });

  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: prep, error } = await user.rpc("y2_share_wa_prep", { p_token: token });
  if (error) {
    const m = error.message ?? "";
    return json(/rate_limited/.test(m) ? 429 : /no_phone/.test(m) ? 422 : /no_client/.test(m) ? 422 : /not_found/.test(m) ? 404 : 403,
      { error: /rate_limited|no_phone|no_client|not_found/.exec(m)?.[0] ?? "forbidden" });
  }
  const mode = String(prep?.mode ?? "off");
  if (body?.act === "mode") return json(200, { mode });
  if (mode === "off") return json(423, { error: "off" });

  const test = mode === "test";
  const toPhone = test ? String(prep?.test_phone ?? "") : String(prep?.phone ?? "");
  const name = String(prep?.name ?? "").trim(), client = firstName(name).slice(0, 60) || "שלום";
  const agent = firstName(String(prep?.agent ?? "")).slice(0, 60) || "הצוות";
  const text = (test ? `🧪 בדיקה: נשלח לך במקום ל${name || "לקוח"}\n\n` : "") + waText(client, agent, String(prep?.title ?? "נכס").slice(0, 120), SITE + token);

  let wa = "";
  const key = bdKey();
  if (!key) wa = "not_configured";
  else if (!toPhone) wa = "no_phone";
  else {
    const r = await fetch(BULLDOG, { method: "POST", headers: { "content-type": "application/json", Token: key }, body: JSON.stringify({ phone: toPhone, message: text }) });
    const raw = await r.text(); let o: any = {}; try { o = JSON.parse(raw); } catch { /* not json */ }
    if (r.ok) {
      wa = "ok";
      if (!test) {
        const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
        const id = String(o?.id ?? o?.waId ?? o?.message?.id ?? crypto.randomUUID()).slice(0, 190);
        await admin.rpc("wa_record_sent", { p_lead: prep.lead, p_msg_id: id, p_body: text, p_agent: prep.agent, p_uid: prep.uid });
      }
    } else {
      const why = String(o?.errorCode ?? "") + " " + String(o?.message ?? "");
      wa = r.status === 401 || r.status === 403 ? "bulldog_auth" : /window_expired|template message required/i.test(why) ? "window_closed"
        : /not.*(exist|registered|whatsapp)/i.test(String(o?.message ?? "")) ? "not_on_whatsapp" : "bulldog";
    }
  }
  await user.rpc("y2_share_wa_log", { p_token: token, p_mode: mode, p_ok: wa === "ok", p_err: wa === "ok" ? "" : wa });
  console.log(JSON.stringify({ user: prep?.uid, mode, wa, at: new Date().toISOString() }));
  return json(200, { ok: wa === "ok", mode, wa });
});
