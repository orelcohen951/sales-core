// Client questionnaire page backend (Supabase Edge Function, Deno). 0076.
// The client opens https://myside-live.pages.dev/q?l=<lead>&s=<signature> from WhatsApp, with no login.
// Rules (same as "book"):
//   1. Deploy with "Verify JWT" OFF (the client has no account). Safety comes from the signature:
//      q_info / q_take check it against the vault secret, so a link opens only its own client.
//   2. Only two actions: read the questions (GET) and send the answers (POST). Nothing else is reachable.
//   3. Links expire 30 days from when the message was filled.
//   4. The page never sees phone numbers or other client data: only the first name and the questions.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGIN = "https://myside-live.pages.dev";
const cors = {
  "access-control-allow-origin": ORIGIN,
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "vary": "origin",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
const okLead = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const okSig = (v: unknown) => typeof v === "string" && /^[0-9a-f]{40}$/.test(v);
const code = (e?: string) => e === "expired" ? 410 : e === "bad_link" ? 404 : e === "too_many" ? 429 : 400;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    if (req.method === "GET") {
      const u = new URL(req.url);
      const l = u.searchParams.get("l"), s = u.searchParams.get("s");
      if (!okLead(l) || !okSig(s)) return json(400, { ok: false, error: "bad_link" });
      const { data, error } = await db.rpc("q_info", { p_lead: l, p_sig: s });
      if (error) throw error;
      return json(data?.ok ? 200 : code(data?.error), data);
    }
    if (req.method === "POST") {
      const raw = await req.text();
      if (raw.length > 60000) return json(413, { ok: false, error: "too_big" });
      let b: any;
      try { b = JSON.parse(raw); } catch { return json(400, { ok: false, error: "bad_json" }); }
      if (!okLead(b?.l) || !okSig(b?.s) || !b?.a || typeof b.a !== "object" || Array.isArray(b.a)) return json(400, { ok: false, error: "bad_request" });
      const { data, error } = await db.rpc("q_take", { p_lead: b.l, p_sig: b.s, p_ans: b.a });
      if (error) throw error;
      console.log(JSON.stringify({ at: new Date().toISOString(), ok: !!data?.ok, err: data?.error ?? "" }));
      return json(data?.ok ? 200 : code(data?.error), data);
    }
    return json(405, { ok: false, error: "method" });
  } catch (e) {
    console.log(JSON.stringify({ at: new Date().toISOString(), fail: String((e as Error)?.message ?? e).slice(0, 120) }));
    return json(500, { ok: false, error: "server" });
  }
});
