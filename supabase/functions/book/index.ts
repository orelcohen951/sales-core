// Self-booking page backend (Supabase Edge Function, Deno). 0049.
// The client opens https://myside-live.pages.dev/book?l=<lead>&s=<signature> from WhatsApp, with no login.
// Rules:
//   1. Deploy with "Verify JWT" OFF (the client has no account). Safety comes from the signature:
//      book_info / book_take check it against the vault secret, so a link opens only its own client.
//   2. Only two actions: read free times (GET) and take one time (POST). Nothing else is reachable.
//   3. Links expire (0051): 14 days from when the message was filled; links sent before 0051 work until 2026-12-04.
//   4. The page never sees phone numbers or other client data: only the first name and the team member's first name.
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
const okSig = (v: unknown) => typeof v === "string" && /^([0-9a-f]{8})?[0-9a-f]{32}$/.test(v);   // 0051: 8 hex expiry + 32 hex HMAC (old links: 32)

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    if (req.method === "GET") {
      const u = new URL(req.url);
      const l = u.searchParams.get("l"), s = u.searchParams.get("s");
      if (!okLead(l) || !okSig(s)) return json(400, { ok: false, error: "bad_link" });
      const { data, error } = await db.rpc("book_info", { p_lead: l, p_sig: s });
      if (error) throw error;
      return json(data?.ok ? 200 : (data?.error === "expired" ? 410 : 404), data);
    }
    if (req.method === "POST") {
      let b: any;
      try { b = JSON.parse((await req.text()).slice(0, 500)); } catch { return json(400, { ok: false, error: "bad_json" }); }
      const slot = typeof b?.slot === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)$/.test(b.slot) ? b.slot : null;
      if (!okLead(b?.l) || !okSig(b?.s) || !slot) return json(400, { ok: false, error: "bad_request" });
      const { data, error } = await db.rpc("book_take", { p_lead: b.l, p_sig: b.s, p_slot: slot });
      if (error) throw error;
      console.log(JSON.stringify({ at: new Date().toISOString(), ok: !!data?.ok, err: data?.error ?? "" }));
      return json(data?.ok ? 200 : (data?.error === "bad_link" ? 404 : data?.error === "expired" ? 410 : 409), data);
    }
    return json(405, { ok: false, error: "method" });
  } catch (e) {
    console.log(JSON.stringify({ at: new Date().toISOString(), fail: String((e as Error)?.message ?? e).slice(0, 120) }));
    return json(500, { ok: false, error: "server" });
  }
});
