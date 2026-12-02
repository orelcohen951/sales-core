// AI floor-plan reading for the Projects module ("פרויקטים ודירות").
// The browser never sees the Anthropic key: it sends the plan image + the demo's prompt here,
// this function checks the caller (logged in, 2FA verified, active user) and forwards a fixed, bounded request.
// Secret needed (set by Orel in Supabase, never in chat): ANTHROPIC_API_KEY
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
// publishable key: public by design (it is also in the web app); the user's own token decides access
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const MAX_BODY = 12 * 1024 * 1024;       // plan image as base64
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
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(ANTHROPIC_API_KEY=|x-api-key:)/i, ""); // tolerate copy-paste noise
  if (!key) return json(503, { error: "not_configured" });

  // who is calling: must be an active user with 2FA (my_profile reads the JWT's aal)
  const auth = req.headers.get("authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: me, error } = await sb.rpc("my_profile");
  if (error || !me || !me.active || !me.mfa) return json(419, { error: "unauthorized" });

  // 40 reads per user per hour, counted in the database (0051) so it holds across all function instances
  const { data: okHit, error: eHit } = await sb.rpc("ai_plan_hit");
  if (eHit) return json(419, { error: "unauthorized" });
  if (okHit !== true) return json(429, { error: "rate_limited" });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: "too_large" });
  let body: any;
  try { body = JSON.parse(raw); } catch { return json(400, { error: "bad_json" }); }

  // accept only one user message made of image/text parts; everything else is fixed here
  const msgs = body?.messages;
  if (!Array.isArray(msgs) || msgs.length !== 1 || msgs[0]?.role !== "user" || !Array.isArray(msgs[0]?.content)) return json(400, { error: "bad_request" });
  const content = msgs[0].content.filter((c: any) =>
    (c?.type === "text" && typeof c.text === "string" && c.text.length < 60_000) ||
    (c?.type === "image" && c.source?.type === "base64" && /^image\/(png|jpeg|webp|gif)$/.test(c.source.media_type) && typeof c.source.data === "string"));
  if (!content.length || content.length > 6) return json(400, { error: "bad_request" });

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 16000, fallbacks: "default", output_config: { effort: "high" }, messages: [{ role: "user", content }] }),
  });
  const out = await r.text();
  let errType = ""; if (!r.ok) { try { errType = JSON.parse(out)?.error?.type ?? ""; } catch { /* not json */ } }
  console.log(JSON.stringify({ user: me.id, status: r.status, err: errType, keyShape: { antPrefix: key.startsWith("sk-ant-"), apiPrefix: key.startsWith("sk-ant-api"), len: key.length, quoted: /^["']|["']$/.test(key) }, at: new Date().toISOString() }));
  // map auth problems with OUR key to a server error, so the app does not ask the user for a key
  const status = r.status === 401 || r.status === 403 ? 502 : r.status;
  return new Response(out, { status, headers: { ...cors, "content-type": "application/json" } });
});
