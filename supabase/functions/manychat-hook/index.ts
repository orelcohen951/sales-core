// ManyChat -> live system (Supabase Edge Function, Deno). Migration 0075.
// A ManyChat rule ("new Instagram message") does an External Request POST here with JSON
//   {contact_id, username, name, text, phone}  and header  x-mc-secret: <vault mc_hook_secret>.
// Deploy with "Verify JWT" OFF (ManyChat cannot send a Supabase JWT). The secret is checked inside mc_take (vault).
// Nothing is sent back to Instagram. Always answers JSON quickly so ManyChat does not retry for long.
import { createClient } from "jsr:@supabase/supabase-js@2";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v).slice(0, max) : "");
const out = (s: number, b: Record<string, unknown>) =>
  new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return out(405, { ok: false });
  const secret = req.headers.get("x-mc-secret") || "";
  if (secret.length < 20 || secret.length > 200) return out(403, { ok: false });
  const raw = await req.text();
  if (raw.length > 20000) return out(413, { ok: false });
  let b: any;
  try { b = JSON.parse(raw); } catch { return out(400, { ok: false, error: "json" }); }
  const p = {
    contact_id: str(b?.contact_id ?? b?.id, 40), username: str(b?.username ?? b?.ig_username, 80),
    name: str(b?.name ?? b?.full_name, 80), text: str(b?.text ?? b?.last_input_text, 4000), phone: str(b?.phone, 30),
  };
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("mc_take", { p, p_secret: secret });
  if (error) {
    const forbidden = /forbidden/.test(error.message || "");
    if (!forbidden) await db.rpc("mh_log", { p_object: "manychat", p_kind: "dm", p_ref: p.contact_id, p_ok: false, p_err: String(error.message).slice(0, 300) });
    return out(forbidden ? 403 : 500, { ok: false });
  }
  await db.rpc("mh_log", { p_object: "manychat", p_kind: "dm", p_ref: p.contact_id, p_ok: true, p_err: null });
  return out(200, { ok: true, lead: data?.lead || null });
});
