// Six-month follow-up, the email side (Supabase Edge Function, Deno). Migration 0094.
// Rules:
//   1. Deploy with "Verify JWT" OFF. Two callers only:
//      a. the 5-minute schedule (x-sync-secret = vault 'aw_cron_secret', checked in the database), which sends what is due;
//      b. an unsubscribe: POST {u: <token>} from the page https://myside-live.pages.dev/unsub?u=<token>, or the
//         one-click "List-Unsubscribe-Post" of the mail app (POST ?u=<token>). The token alone is the proof (fu_unsub).
//   2. The database decides everything (fu_mail_claim): mode, quiet hours, consent, email, caps, the text, and the address
//      (in test mode Orel's test address). Mode "off" or "shadow" = nothing is sent from here.
//   3. Transport: Resend (https://resend.com). Secrets: RESEND_API_KEY, MAIL_FROM ("Or Damari | MY SIDE <or@mysideinvest.com>", a domain
//      verified in Resend with SPF + DKIM), MAIL_REPLY_TO (where replies go). Missing secrets = nothing is sent.
//   4. Every email: subject starts with "פרסומת" (the database adds it), sender name, the company's details, and a working
//      unsubscribe link in the footer and in the List-Unsubscribe header (Israeli spam law, section 30A).
import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE = "https://myside-live.pages.dev";
const cors = {
  "access-control-allow-origin": SITE,
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "vary": "origin",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const COMPANY = "MY SIDE ליווי משקיעי נדל״ן · דוד סחרוב 3, ראשון לציון, קומה 7";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// plain text with *bold* and links -> simple RTL HTML (one column, no images: lands in the inbox, reads well on a phone)
function toHtml(text: string, unsub: string): string {
  const para = text.trim().split(/\n{2,}/).map((p) => {
    let h = esc(p).replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
      .replace(/(https:\/\/[^\s<>"]+)/g, (u) => `<a href="${u}" style="color:#12627d">${u.length > 60 ? "לחצו כאן" : u}</a>`)
      .replace(/\n/g, "<br>");
    return `<p style="margin:0 0 16px">${h}</p>`;
  }).join("");
  const foot = `${esc(COMPANY)}<br>קיבלתם את המייל כי ביקשתם לקבל מאיתנו תוכן והצעות. ` +
    (unsub ? `<a href="${unsub}" style="color:#5d6f78">להסרה מרשימת התפוצה לחצו כאן</a>` : "להסרה השיבו למייל הזה במילה הסר") +
    `<br>המידע כללי ואינו ייעוץ השקעות, משפטי או מס.`;
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body style="margin:0;background:#f4f7f8"><div style="max-width:600px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;` +
    `font-size:16px;line-height:1.7;color:#14232b;direction:rtl;text-align:right">` +
    `<div style="font-weight:700;color:#0a3d50;letter-spacing:.5px;margin-bottom:18px">MY SIDE</div>${para}` +
    `<hr style="border:0;border-top:1px solid #dde6ea;margin:24px 0 12px"><div style="font-size:12px;line-height:1.6;color:#5d6f78">${foot}</div>` +
    `</div></body></html>`;
}

async function sendOne(key: string, from: string, replyTo: string, base: string,
                       it: { to: string; subject: string; text: string; unsub: string | null }): Promise<{ ok: boolean; id?: string; err?: string }> {
  const unsubPage = it.unsub ? `${SITE}/unsub?u=${it.unsub}` : "";
  const oneClick = it.unsub ? `${base}/functions/v1/followup-mail?u=${it.unsub}` : "";
  const text = it.text + "\n\n---\n" + COMPANY + "\n" + (unsubPage ? "להסרה: " + unsubPage : "להסרה השיבו למייל הזה במילה הסר");
  const body: Record<string, unknown> = { from, to: [it.to], subject: it.subject, html: toHtml(it.text, unsubPage), text };
  if (replyTo) body.reply_to = replyTo;
  if (oneClick) body.headers = { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const raw = await r.text();
    let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    if (r.status === 401 || r.status === 403) return { ok: false, err: "mail_auth" };
    if (!r.ok) return { ok: false, err: ("mail_" + r.status + " " + String(out?.message ?? "")).trim().slice(0, 190) };
    return { ok: true, id: String(out?.id ?? crypto.randomUUID()).slice(0, 190) };
  } catch (e) {
    return { ok: false, err: "network: " + String((e as Error)?.name ?? e).slice(0, 60) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const base = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(base, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // b. unsubscribe (token in the query for one-click, or in the JSON body from our page)
  let u = new URL(req.url).searchParams.get("u") ?? "";
  if (!u && (req.headers.get("content-type") ?? "").includes("application/json")) {
    try { const b = await req.json(); u = typeof b?.u === "string" ? b.u : ""; } catch { /* empty */ }
  }
  if (u) {
    if (!UUID.test(u)) return json(400, { ok: false });
    const { data, error } = await db.rpc("fu_unsub", { p_token: u });
    if (error) return json(500, { ok: false });
    return json(200, { ok: data?.ok === true });
  }

  // a. the schedule
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("aw_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });

  const key = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("MAIL_FROM") ?? "").trim();
  const replyTo = (Deno.env.get("MAIL_REPLY_TO") ?? "").trim();
  if (!key || !from) return json(200, { sent: 0, error: "not_configured" });   // nothing claimed: the rows keep waiting

  const { data: claim, error } = await db.rpc("fu_mail_claim");
  if (error) { console.log(JSON.stringify({ claim_error: error.code })); return json(500, { error: "claim" }); }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  let sent = 0, failed = 0;
  for (const it of items) {
    const r = await sendOne(key, from, replyTo, base, { to: String(it.to), subject: String(it.subject), text: String(it.text),
                                                        unsub: it.unsub && UUID.test(String(it.unsub)) ? String(it.unsub) : null });
    await db.rpc("fu_mail_done", { p_id: it.id, p_ok: r.ok, p_msg_id: r.id ?? null, p_err: r.err ?? null });
    r.ok ? sent++ : failed++;
    if (r.err === "mail_auth") break;            // the rest stay 'sending' and are failed by the next claim
    await sleep(600);                            // Resend allows a few a second; keep well under it
  }
  console.log(JSON.stringify({ mode: claim?.mode, sent, failed, at: new Date().toISOString() }));
  return json(200, { mode: claim?.mode, sent, failed, closed: !!claim?.closed });
});
