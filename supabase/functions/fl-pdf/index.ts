// Send the client's personal "אופניים, רכב, מטוס" PDF (Supabase Edge Function, Deno). Migrations 0194 + 0195.
// Orel 2026-12-01: the agents (Mor, Snir, Mark, Tamara) send the client a personal PDF from the client card.
// Rules:
//   1. Deploy with "Verify JWT" ON. The caller's own token decides access: wa_send_prep (0032) checks login + 2FA + that the
//      user sees this lead, applies the rate limit and returns the lead's phone. The browser never picks a phone or an address.
//   2. POST {lead, act:"mode"} -> {mode}; POST {lead, pdf:<base64>, via:["wa","mail"]} -> {ok, mode, wa, mail}.
//   3. The PDF is stored in the PRIVATE bucket lead-files (0174) and listed in the client's files (lead_files row).
//   4. WhatsApp = free text from the official Bulldog line with a signed link (works only inside the 24h window; otherwise
//      the answer is window_closed and the agent sends "פתיחת שיחה" first). Email = Resend, the PDF attached.
//   5. fl_pdf_config.mode: 'test' = everything goes ONLY to test_phone / test_email (Orel); 'live' = to the client; 'off' = nothing.
//   Secrets (already set): BULLDOG_API_KEY, RESEND_API_KEY, MAIL_FROM, MAIL_REPLY_TO.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const BULLDOG = "https://api.bulldog-wp.co.il/v1/messages";
const MAX_PDF = 6 * 1024 * 1024;
const COMPANY = "MY SIDE ליווי משקיעי נדל״ן · דוד סחרוב 3, ראשון לציון, קומה 7";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const firstName = (n: string) => { const s = String(n || "").trim(); return /^משפחת /.test(s) ? s : s.split(/\s+/)[0] || ""; };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
function b64bytes(s: string) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
const bdKey = () => (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, "");

const waText = (client: string, agent: string, link: string) =>
  `היי ${client}, כאן ${agent} מ-My Side 👋\nמצורף הסיכום האישי שלך מהפגישה: ברגל, אופניים, רכב או מטוס, וכמה זמן לוקח לך להגיע ליעד בכל דרך.\n${link}\n\nאם יש שאלה, אני כאן.`;
const mailHtml = (client: string, agent: string, link: string) => `<!doctype html><html dir="rtl" lang="he"><body style="margin:0;background:#f4f7f8">
<div style="max-width:560px;margin:0 auto;padding:24px 18px;font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#04161d;direction:rtl;text-align:right">
<p>היי ${esc(client)},</p>
<p>מצורף הסיכום האישי שלך מהפגישה: ברגל, אופניים, רכב או מטוס, וכמה זמן לוקח לך להגיע ליעד הפיננסי בכל דרך.</p>
<p>הקובץ מצורף למייל. אפשר גם לפתוח אותו כאן: <a href="${esc(link)}" style="color:#0d6b62">לסיכום האישי</a></p>
<p>אם יש שאלה, אני כאן.<br>${esc(agent)}, My Side</p>
<p style="margin-top:28px;font-size:12px;color:#6b7c82">${esc(COMPANY)}</p>
</div></body></html>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });

  let body: any;
  try { body = JSON.parse(await req.text()); } catch { return json(400, { error: "bad_json" }); }
  const lead = typeof body?.lead === "string" ? body.lead.slice(0, 120) : "";
  if (!lead) return json(400, { error: "bad_request" });

  const user = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: prep, error } = await user.rpc("wa_send_prep", { p_id: lead });
  if (error) {
    const m = error.message ?? "";
    if (/rate_limited/.test(m)) return json(429, { error: "rate_limited" });
    if (/no_phone/.test(m) && body?.act !== "mode") return json(422, { error: "no_phone" });
    if (!/no_phone/.test(m)) return json(403, { error: "forbidden" });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // service_role reads/writes only through RPCs here (0195): no direct table grants in this project
  const { data: cfg, error: cfgErr } = await admin.rpc("fl_pdf_ctx", { p_lead: lead });
  if (cfgErr) console.log(JSON.stringify({ ctx_error: cfgErr.code }));
  const mode = String(cfg?.mode ?? "off");
  const leadEmail = String(cfg?.email ?? "").trim();
  if (body?.act === "mode") return json(200, { mode, hasEmail: EMAIL.test(leadEmail), hasPhone: !!prep?.phone });
  if (mode === "off") return json(423, { error: "off" });

  const via: string[] = Array.isArray(body?.via) ? body.via.filter((v: unknown) => v === "wa" || v === "mail") : [];
  if (!via.length || typeof body?.pdf !== "string") return json(400, { error: "bad_request" });
  let pdf: Uint8Array;
  try { pdf = b64bytes(body.pdf); } catch { return json(400, { error: "bad_pdf" }); }
  if (pdf.length < 200 || pdf.length > MAX_PDF || String.fromCharCode(...pdf.slice(0, 5)) !== "%PDF-") return json(400, { error: "bad_pdf" });

  const name = String(cfg?.name ?? "").trim(), client = firstName(name).slice(0, 60) || "שלום";
  const agent = firstName(String(prep.name ?? "")).slice(0, 60) || "הצוות";
  const test = mode === "test";
  const toPhone = test ? (cfg?.test_phone ? "+972" + String(cfg.test_phone).replace(/^0/, "") : "") : String(prep.phone ?? "");
  const toEmail = test ? String(cfg?.test_email ?? "") : leadEmail;

  // store: lead-files bucket + a row so it shows in the client's files
  const fid = crypto.randomUUID(), path = fid + ".pdf", fname = `אופניים רכב מטוס - ${name || "לקוח"}.pdf`.slice(0, 160);
  const up = await admin.storage.from("lead-files").upload(path, pdf, { contentType: "application/pdf", upsert: false });
  if (up.error) { console.log(JSON.stringify({ upload_error: up.error.message })); return json(502, { error: "store" }); }
  const ins = await admin.rpc("fl_pdf_file", { p_id: fid, p_lead: lead, p_path: path, p_name: fname, p_bytes: pdf.length, p_uid: prep.uid, p_by: String(prep.name ?? "") });
  if (ins.error) console.log(JSON.stringify({ lead_files_error: ins.error.code }));
  const sig = await admin.storage.from("lead-files").createSignedUrl(path, (cfg?.link_days ?? 60) * 86400);
  const link = sig.data?.signedUrl ?? "";
  if (!link) return json(502, { error: "link" });

  const log = (v: string, ok: boolean, err = "") =>
    admin.rpc("fl_pdf_log", { p_lead: lead, p_file: fid, p_uid: prep.uid, p_by: String(prep.name ?? ""), p_via: v, p_mode: mode, p_ok: ok, p_err: err.slice(0, 120) });
  const out: Record<string, string> = {};

  if (via.includes("wa")) {
    const key = bdKey();
    if (!key) out.wa = "not_configured";
    else if (!toPhone) out.wa = "no_phone";
    else {
      const text = (test ? `🧪 בדיקה: נשלח לך במקום ל${name || "לקוח"}\n\n` : "") + waText(client, agent, link);
      const r = await fetch(BULLDOG, { method: "POST", headers: { "content-type": "application/json", Token: key }, body: JSON.stringify({ phone: toPhone, message: text }) });
      const raw = await r.text(); let o: any = {}; try { o = JSON.parse(raw); } catch { /* not json */ }
      if (r.ok) {
        out.wa = "ok";
        if (!test) {
          const id = String(o?.id ?? o?.waId ?? o?.message?.id ?? crypto.randomUUID()).slice(0, 190);
          await admin.rpc("wa_record_sent", { p_lead: lead, p_msg_id: id, p_body: text, p_agent: prep.name, p_uid: prep.uid });
        }
      } else {
        const why = String(o?.errorCode ?? "") + " " + String(o?.message ?? "");
        out.wa = r.status === 401 || r.status === 403 ? "bulldog_auth" : /window_expired|template message required/i.test(why) ? "window_closed"
          : /not.*(exist|registered|whatsapp)/i.test(String(o?.message ?? "")) ? "not_on_whatsapp" : "bulldog";
      }
    }
    await log("wa", out.wa === "ok", out.wa === "ok" ? "" : out.wa);
  }

  if (via.includes("mail")) {
    const key = (Deno.env.get("RESEND_API_KEY") ?? "").trim(), from = (Deno.env.get("MAIL_FROM") ?? "").trim(), replyTo = (Deno.env.get("MAIL_REPLY_TO") ?? "").trim();
    if (!key || !from) out.mail = "not_configured";
    else if (!EMAIL.test(toEmail)) out.mail = "no_email";
    else {
      const addr = (from.match(/<([^>]+)>/) || [, from])[1];
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + key },
        body: JSON.stringify({
          from: `Or Damri | MY SIDE <${addr}>`, to: [toEmail], ...(replyTo ? { reply_to: replyTo } : {}),
          subject: (test ? `בדיקה (${name || "לקוח"}): ` : "") + `${client}, הסיכום האישי שלך: אופניים, רכב או מטוס`,
          html: mailHtml(client, String(prep.name ?? agent), link),
          attachments: [{ filename: "MySide-אופניים-רכב-מטוס.pdf", content: body.pdf }],
        }),
      });
      out.mail = r.ok ? "ok" : "resend_" + r.status;
      if (!r.ok) console.log(JSON.stringify({ resend: r.status, body: (await r.text()).slice(0, 200) }));
    }
    await log("mail", out.mail === "ok", out.mail === "ok" ? "" : out.mail);
  }

  console.log(JSON.stringify({ user: prep.uid, mode, ...out, at: new Date().toISOString() }));
  return json(200, { ok: Object.values(out).some((v) => v === "ok"), mode, file: fid, ...out });
});
