// Edited revive-blast text -> new WhatsApp template at Meta, through Bulldog (Supabase Edge Function, Deno). 0055.
// Rules:
//   1. The browser never sees the Bulldog key. Secret: BULLDOG_API_KEY (already set for wa-send / auto-wa).
//   2. The caller's own token decides who may: revive_tpl_prep / revive_tpls raise "forbidden" for anyone who is not a
//      manager with 2FA. The browser sends only the group + the text; the template name and Meta text are built in SQL.
//   3. Nothing is sent to any client here. Only a template is submitted for Meta's review, and its status is read back.
//   4. Deploy with "Verify JWT" ON.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const API = "https://api.bulldog-wp.co.il/v1/waba/templates";
const WABA = Deno.env.get("BULLDOG_WABA_ID") ?? "1562849865461521";
const EXAMPLE: Record<string, string> = { first: "דנה", rep: "תמר" };
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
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
  const action = body?.action === "submit" ? "submit" : body?.action === "sync" ? "sync" : "";
  if (!action) return json(400, { error: "bad_request" });

  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  if (action === "submit") {
    const grp = typeof body?.grp === "string" ? body.grp.slice(0, 20) : "";
    const text = typeof body?.text === "string" ? body.text.slice(0, 2000) : "";
    const { data: prep, error } = await user.rpc("revive_tpl_prep", { p_grp: grp, p_body: text });
    if (error) {
      const m = error.message ?? "";
      const k = ["too_short", "too_long", "bad_spaces", "bad_var", "dup_var", "var_edge", "pending_exists", "bad_group"].find((x) => m.includes(x));
      return json(k ? 422 : 403, { error: k ?? "forbidden" });
    }
    const ex = (prep.vars as string[]).map((v) => EXAMPLE[v] ?? "דנה");
    const r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", Token: key },
      body: JSON.stringify({
        waba: WABA, name: prep.name, language: "he", category: "MARKETING", draft: false,
        components: [{ type: "BODY", text: prep.meta_text, ...(ex.length ? { example: { bodyText: [ex] } } : {}) }],
      }),
    });
    const raw = await r.text();
    let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    console.log(JSON.stringify({ action, name: prep.name, status: r.status, meta: String(out?.status ?? "").slice(0, 20), at: new Date().toISOString() }));
    if (!r.ok) {
      const reason = String(out?.message ?? out?.error ?? `bulldog ${r.status}`).slice(0, 300);
      await admin.rpc("revive_tpl_set_status", { p_id: prep.id, p_status: "FAILED", p_reason: reason });
      return json(502, { error: r.status === 401 || r.status === 403 ? "bulldog_auth" : "bulldog", reason });
    }
    const st = String(out?.status ?? "PENDING");
    const res = await admin.rpc("revive_tpl_set_status", { p_id: prep.id, p_status: st, p_reason: out?.rejectedReason ?? "" });
    return json(200, { ok: true, name: prep.name, status: res.data ?? st });
  }

  // sync: managers only (revive_tpls raises for anyone else), then read Meta's status of the open edits
  const { error: authErr } = await user.rpc("revive_tpls");
  if (authErr) return json(403, { error: "forbidden" });
  const { data: open } = await admin.rpc("revive_tpls_open");
  const rows = (open ?? []) as { id: number; name: string; status: string }[];
  if (!rows.length) return json(200, { ok: true, changed: 0 });
  const r = await fetch(`${API}?size=200`, { headers: { Token: key } });
  if (!r.ok) return json(502, { error: "bulldog", status: r.status });
  const out: any = await r.json().catch(() => ({}));
  const byName = new Map<string, any>(((out?.data ?? []) as any[]).map((t) => [t.name, t]));
  let changed = 0;
  for (const row of rows) {
    const t = byName.get(row.name);
    if (!t) continue;
    const st = String(t.status ?? "PENDING").toUpperCase();
    if (st === row.status && st !== "APPROVED") continue;
    await admin.rpc("revive_tpl_set_status", { p_id: row.id, p_status: st, p_reason: t.rejectedReason ?? "" });
    changed++;
  }
  return json(200, { ok: true, changed });
});
