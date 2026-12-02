// Click2Call from the client card through Voice Center (Supabase Edge Function, Deno).
// Voice Center rings the user's own extension first; when they answer it dials the client.
// Rules:
//   1. The browser never sees the Voice Center code. Secret (set by Orel in Supabase, never in chat): VOICENTER_C2C_CODE
//      (the Click2Call "code" from Voice Center CPanel). Falls back to VOICENTER_CODE if that one is not set.
//   2. The caller's own token decides everything: c2c_prep (0065) checks login + 2FA + that the user sees this lead,
//      applies the rate limit, returns the lead's phone and the user's own extension. The browser cannot pick a number.
//   3. Only one Voice Center endpoint is called: click2call.aspx with action=call. Never terminate, never anything else.
//   4. Deploy with "Verify JWT" ON.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const API = "https://api.voicenter.com/ForwardDialer/click2call.aspx";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const clean = (s: string) => s.replace(/\s+/g, "").replace(/^["']+|["']+$/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const code = clean(Deno.env.get("VOICENTER_C2C_CODE") ?? "") || clean(Deno.env.get("VOICENTER_CODE") ?? "");
  if (!code) return json(503, { error: "not_configured" });

  let body: any;
  try { body = JSON.parse((await req.text()).slice(0, 4_000)); } catch { return json(400, { error: "bad_json" }); }
  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });

  // probe (admin only): does Voice Center accept our code from Supabase's IP? Both legs are made-up extension names,
  // so nothing can ring anywhere. Returns only Voice Center's error code and message.
  if (body?.probe === true) {
    const { data: me } = await user.rpc("my_profile");
    if (!me || me.role !== "admin" || me.mfa !== true) return json(403, { error: "forbidden" });
    const r = await fetch(API, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ code, action: "call", phone: "probeNoSuchExt1", target: "probeNoSuchExt2", format: "json" }),
      signal: AbortSignal.timeout(15_000),
    }).catch((e) => ({ status: 0, text: async () => String(e) } as any));
    const raw = String(await r.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300);
    return json(200, { http: r.status, raw });
  }

  const lead = typeof body?.lead === "string" ? body.lead.slice(0, 120) : "";
  if (!lead) return json(400, { error: "bad_request" });
  const { data: prep, error } = await user.rpc("c2c_prep", { p_id: lead });
  if (error) {
    const m = error.message ?? "";
    if (/rate_limited/.test(m)) return json(429, { error: "rate_limited" });
    if (/no_phone/.test(m)) return json(422, { error: "no_phone" });
    if (/no_extension/.test(m)) return json(422, { error: "no_extension" });
    return json(403, { error: "forbidden" });
  }

  let out: any = {}, status = 0;
  try {
    const r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ code, action: "call", phone: prep.ext, target: prep.target, format: "json", language: "he", var_lead: lead }),
      signal: AbortSignal.timeout(15_000),
    });
    status = r.status;
    const raw = await r.text();
    try { out = JSON.parse(raw); } catch { out = { ERRORCODE: -1, ERRORMESSAGE: raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 120) }; }
  } catch (e) {
    out = { ERRORCODE: -2, ERRORMESSAGE: String(e).slice(0, 120) };
  }
  const ec = Number(out?.ERRORCODE ?? out?.errorCode ?? -1);
  const msg = String(out?.ERRORMESSAGE ?? out?.errorMessage ?? "").slice(0, 120);
  const ok = ec === 0;
  console.log(JSON.stringify({ user: prep.uid, http: status, ec, msg: ok ? "" : msg, at: new Date().toISOString() }));

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  await admin.rpc("c2c_done", { p_log: prep.log, p_ok: ok, p_err: ok ? null : `${ec}:${msg}`, p_call: String(out?.CALLID ?? "") });

  if (ok) return json(200, { ok: true });
  if (ec === 3) return json(409, { error: "ext_offline" });
  if (ec === 4) return json(409, { error: "ext_blocked" });
  return json(502, { error: "voicenter", code: ec, message: msg });
});
