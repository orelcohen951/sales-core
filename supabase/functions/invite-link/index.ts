// Personal join link for a team member, WITHOUT sending an email (Supabase Edge Function, Deno).
// Why: Supabase's built-in mailer allows 2 emails/hour and refuses some addresses. The admin copies
// the link and sends it to the person himself (WhatsApp). The person opens it, picks a password,
// sets up 2FA. Access still needs the admin to switch the profile to active.
// Rules:
//   1. Only an admin with 2FA (my_profile: role admin, active, mfa) may call it.
//   2. Email only; the link always returns to the live site. Nothing is sent by this function.
//   3. Never for an admin account (0051): no reset link for another admin.
//   4. Deploy with "Verify JWT" ON.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const SITE = "https://myside-live.pages.dev/";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  let body: any;
  try { body = JSON.parse((await req.text()).slice(0, 2000)); } catch { return json(400, { error: "bad_json" }); }
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) return json(400, { error: "bad_email" });

  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: me } = await user.rpc("my_profile");
  if (!me || me.role !== "admin" || !me.active || !me.mfa) return json(403, { error: "forbidden" });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // an admin account never gets a link from here (0051): its password is reset only by its owner, in Supabase
  const { data: t, error: te } = await admin.rpc("invite_target", { p_email: email });
  if (te) return json(500, { error: "check_failed" });
  if (t?.role === "admin") return json(403, { error: "admin_protected" });
  // new person -> invite link; already invited / registered -> password-reset link (same screens in the app)
  let r = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: SITE } });
  let kind = "invite";
  if (r.error) { r = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo: SITE } }); kind = "recovery"; }
  console.log(JSON.stringify({ by: me.id, kind, ok: !r.error, err: r.error ? String(r.error.message).slice(0, 80) : "", at: new Date().toISOString() }));
  const th = r.data?.properties?.hashed_token;
  if (r.error || !th) return json(502, { error: "link_failed" });
  // our own page with the token hash: the token is spent only when the person presses "יצירת החשבון שלי" (live.js joinStep),
  // so a WhatsApp link preview cannot use it up first (the plain action_link was burned by a preview, 2026-11-23)
  return json(200, { link: `${SITE}#th=${encodeURIComponent(th)}&tt=${kind}`, kind });
});
