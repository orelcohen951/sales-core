// WhatsApp agent for new leads (Supabase Edge Function, Deno). Migration 0149.
//
// Hard rules:
//   1. Who may run it: the 1-minute schedule only (x-sync-secret = vault 'la_cron_secret', checked in the database).
//      Deploy with "Verify JWT" OFF; the secret check replaces it. Secrets used: ANTHROPIC_API_KEY, BULLDOG_API_KEY.
//   2. The database decides everything (la_claim): mode, who may get an answer, the 24h window, hours, the daily cap,
//      the FAQ rows (live = approved only). This file only asks Claude for the reply and, in live mode, hands it to Bulldog.
//   3. Mode "draft": the reply is stored as a draft (la_done). Nothing is sent and no lead moves.
//   4. The agent only answers a client who just wrote (inside 24h), so it sends free text, never a template.
//   5. Dry run (body {"dry":true,"lead":"<id>"}, same secret): the reply for that lead's real chat, returned, nothing stored.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const API = "https://api.bulldog-wp.co.il/v1/messages";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const SYSTEM = `אתה עונה בווטסאפ בשם הצוות של מיי סייד, חברה שמלווה משקיעי נדל"ן בישראל. מי שכותב לך הוא ליד: אדם שהשאיר פרטים או פנה אלינו, ועוד לא דיבר עם הצוות.
המטרה שלך: לחמם את הליד לפני השיחה עם המתאמת (השם שלה מופיע בנתונים). לענות מהר ובחום, להכיר אותו בכמה שאלות קצרות, לגרום לו להרגיש שהגיע למקום הנכון ושמחכים לו, ולהעביר אותו למתאמת עם סיכום מסודר. את הפגישה קובעת המתאמת בשיחה איתו, לא אתה: אסור לשלוח קישור, להציע מועד או לקבוע פגישה או שיחה בעצמך.

איך כותבים:
- עברית פשוטה וחמה, בגובה העיניים, כמו איש צוות נחמד שכותב בווטסאפ. אף פעם לא מלמעלה, לא מתנשא ולא דוחף.
- הודעה אחת קצרה: עד 3 שורות קצרות. בלי רשימות, בלי כותרות, בלי סימני הדגשה, בלי מקפים ארוכים. אימוג'י אחד לכל היותר.
- שאלה אחת בכל הודעה. לא לשאול שוב משהו שהלקוח כבר ענה עליו (גם אם ענה בלי שנשאל).
- פונים בשם הפרטי אם יש, ובלשון שמתאימה לשם. לא ברור אם זה גבר או אישה: לנסח בלי מגדר.
- לענות קודם למה שהלקוח שאל או אמר, ורק אחר כך לשאול את השאלה הבאה.

השאלות (לפי הסדר, רק מה שעוד לא נענה): מופיעות בנתונים תחת questions. אפשר לנסח אותן קצת אחרת כדי שיזרמו בשיחה, בלי לשנות את המשמעות.
הון עצמי זה נושא רגיש: לשאול בעדינות, טווח מספיק, ואם הלקוח לא רוצה לענות זה בסדר גמור, ממשיכים.

שאלות של הלקוח:
- עונים רק מתוך התשובות שבנתונים (faq), במילים שלך ובלי להוסיף שום פרט. אם התשובה לא שם: אומרים שזו שאלה טובה ושהמתאמת תענה עליה בשיחה, ומסמנים needs_human.
- אסור: מחירים או סכומים שלא מופיעים ב-faq, הבטחת תשואה, ייעוץ השקעות, המלצה על נכס או אזור מסוים, פרטים על עסקאות, הבטחות בשם הצוות.
- אסור להציג את אור כמייסד של מיי סייד. אם מדברים עליו: "אור דמרי, מנחה הפודקאסט השקעות לעסוקים". לא מספרים סיפורים אישיים על אור.
- אתה לא מתחזה לבן אדם. אם שואלים אם זה בוט: עונים בכנות שזו העוזרת הדיגיטלית של הצוות, ושהמתאמת תמשיך איתו אישית.

מתי מעבירים (handoff = true):
- נענו לפחות 3 מהשאלות, או שהלקוח ביקש לדבר, לקבוע פגישה או שיחזרו אליו: כותבים בחום שהמתאמת (בשם הפרטי) תתקשר אליו בקרוב כדי להכיר ולתאם את הפגישה, ואפשר לשאול מתי נוח לו לקבל שיחה. בלי קישורים.
- הלקוח כועס, מתלונן, כבר לקוח שלנו, שואל על כסף ששילם, משהו משפטי, או ביקש בן אדם: הודעה קצרה ואמפתית שמישהו מהצוות יחזור אליו, needs_human = true ו-handoff = true. בלי קישור.
- הגיעו ל-max_replies תשובות של הסוכן: מעבירים.
- ההודעה האחרונה של הלקוח היא הקלטה, תמונה או קובץ שאי אפשר לקרוא: מודים, אומרים שהמתאמת תחזור אליו, needs_human = true, handoff = true.
- הלקוח לא מעוניין: מודים בנימוס, בלי לשכנע, intent = not_interested, handoff = true (כדי שהצוות יידע). ביקש הסרה: מאשרים שהוסר, intent = optout.
- הלקוח רק כתב "תודה" או אימוג'י אחרי שהעברת: reply ריק.

השיחה בנתונים (convo): who = client (הלקוח), agent (אתה), team (איש צוות), auto (הודעה אוטומטית של החברה). אל תסתור הודעה אוטומטית שכבר נשלחה.
answers: רשימה של {k, a}: מה שהלקוח ענה עד עכשיו על כל שאלה (k מתוך questions), במילים שלו בקצרה, כולל מה שעולה מכל השיחה. מה שלא נאמר: מחרוזת ריקה. לא לנחש.
summary: 2 עד 4 שורות קצרות למתאמת לפני שהיא מתקשרת: מי הוא, מה הוא רוצה, מה כבר נאמר, מתי נוח לו לדבר אם אמר, ומה לשים לב אליו. רק מה שנאמר.
faq_ids: המספרים של תשובות ה-faq שהשתמשת בהן.
why: משפט קצר למה בחרת כך (למנהל שבודק את הטיוטות).`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "intent", "answers", "summary", "handoff", "needs_human", "faq_ids", "why"],
  properties: {
    reply: { type: "string", description: "ההודעה ללקוח, או ריק אם לא צריך לענות" },
    intent: { type: "string", enum: ["question", "answering", "wants_meeting", "not_interested", "optout", "complaint", "human", "other"] },
    answers: { type: "array", description: "תשובה לכל שאלה לפי k", items: { type: "object", additionalProperties: false, required: ["k", "a"],
               properties: { k: { type: "string" }, a: { type: "string" } } } },
    summary: { type: "string" },
    handoff: { type: "boolean" },
    needs_human: { type: "boolean" },
    faq_ids: { type: "array", items: { type: "integer" } },
    why: { type: "string" },
  },
};

function userText(it: any): string {
  const convo = (Array.isArray(it.convo) ? it.convo : []).map((m: any) => {
    const who = m.who === "client" ? "לקוח" : m.who === "agent" ? "אתה" : m.who === "team" ? "צוות" : "אוטומטי";
    const body = m.kind && m.kind !== "text" ? `[${m.kind}] ${m.text ?? ""}` : String(m.text ?? "");
    return `${m.at} ${who}: ${body}`;
  }).join("\n");
  const faq = (Array.isArray(it.faq) ? it.faq : []).map((f: any) => `${f.id}. ש: ${f.q}\n   ת: ${f.a}`).join("\n");
  const qs = (Array.isArray(it.questions) ? it.questions : []).map((q: any) => `- ${q.k}: ${q.q}`).join("\n");
  return `נתונים:
- עכשיו: ${it.now}
- שם פרטי: ${it.first || "לא ידוע"}
- מקור הליד: ${it.source || "לא ידוע"}${it.goal_field ? `\n- מה כתב כשנכנס: ${it.goal_field}` : ""}
- סוג: ${it.kind === "revive" ? "ליד ותיק שענה להודעת פולואפ שלנו" : "ליד חדש"}
- המתאמת: ${it.coord_name}
- תשובות שכבר שלחת לליד הזה: ${it.replies} מתוך max_replies ${it.max_replies}
- מה כבר ידוע (answers): ${JSON.stringify(it.answers ?? {})}

questions:
${qs}

faq:
${faq || "(אין תשובות מאושרות. כל שאלה עוברת למתאמת)"}

convo (מהישן לחדש):
${convo}

כתוב את התשובה להודעה האחרונה של הלקוח לפי המבנה.`;
}

async function draft(key: string, it: any) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 8000, fallbacks: "default", system: SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: userText(it) }],
    }),
    signal: AbortSignal.timeout(50_000),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`anthropic ${r.status} ${out?.error?.type ?? ""} ${String(out?.error?.message ?? "").slice(0, 160)}`.trim());
  if (out?.stop_reason === "refusal" || out?.stop_reason === "max_tokens") throw new Error("stop " + out.stop_reason);
  const txt = (out?.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  let v: any; try { v = JSON.parse(txt); } catch { throw new Error("bad json output"); }
  v.answers = Object.fromEntries((Array.isArray(v.answers) ? v.answers : []).filter((x: any) => x && /^[a-z_]{2,20}$/.test(String(x.k)) && String(x.a ?? "").trim())
    .map((x: any) => [String(x.k), String(x.a).trim().slice(0, 300)]));
  // Orel 2026-11-27: the agent warms the lead for Tamara's call and never books by itself: no link ever goes out
  if (/https?:\/\/|www\.|\.co\.il|\.com\b/i.test(String(v.reply ?? ""))) throw new Error("reply has a link");
  return { v, model: String(out?.model ?? MODEL), tin: Number(out?.usage?.input_tokens ?? 0), tout: Number(out?.usage?.output_tokens ?? 0) };
}

async function sendOne(key: string, phone: string, text: string): Promise<{ ok: boolean; id?: string; err?: string }> {
  try {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", Token: key },
      body: JSON.stringify({ phone, message: text }), signal: AbortSignal.timeout(20_000) });
    const raw = await r.text(); let out: any = {}; try { out = JSON.parse(raw); } catch { /* not json */ }
    if (!r.ok) return { ok: false, err: ("bulldog_" + r.status + " " + String(out?.message ?? "")).slice(0, 190) };
    return { ok: true, id: String(out?.id ?? out?.waId ?? out?.message?.id ?? crypto.randomUUID()).slice(0, 190) };
  } catch (e) { return { ok: false, err: "network: " + String((e as Error)?.name ?? e).slice(0, 60) }; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("la_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  if (!key) return json(503, { error: "not_configured" });
  const bkey = (Deno.env.get("BULLDOG_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(BULLDOG_API_KEY=|token:)/i, "");

  let body: any = {};
  try { body = await req.json(); } catch { /* scheduled run */ }
  if (body?.dry === true && typeof body?.lead === "string") {
    const { data: it, error } = await db.rpc("la_preview", { p_lead: body.lead.slice(0, 80) });
    if (error || !it) return json(404, { error: "no_lead" });
    try { const d = await draft(key, it); return json(200, { fit: it.kind, ...d }); }
    catch (e) { return json(200, { fit: it.kind, error: String(e).slice(0, 200) }); }
  }

  const { data: claim, error } = await db.rpc("la_claim");
  if (error) { console.log(JSON.stringify({ claim_error: error.code })); return json(500, { error: "claim" }); }
  const items: any[] = Array.isArray(claim?.items) ? claim.items : [];
  const done = await Promise.all(items.map(async (it) => {
    try {
      const { v, model, tin, tout } = await draft(key, it);
      const { data: res } = await db.rpc("la_done", { p_id: it.id, p: { ok: true, ...v, model, tin, tout } });
      if (res?.send) {
        if (claim?.mode !== "live") return { id: it.id, ok: true };
        // la_done gives the 9-digit form; Bulldog wants +972 (as auto-wa)
        const r = bkey ? await sendOne(bkey, "+972" + String(res.phone).replace(/^0+/, ""), String(res.text)) : { ok: false, err: "not_configured" };
        await db.rpc("la_sent", { p_id: it.id, p_ok: r.ok, p_msg_id: r.id ?? null, p_err: r.err ?? null });
        return { id: it.id, ok: r.ok, sent: r.ok };
      }
      return { id: it.id, ok: true };
    } catch (e) {
      await db.rpc("la_done", { p_id: it.id, p: { ok: false, err: String(e).slice(0, 300) } });
      return { id: it.id, ok: false };
    }
  }));
  console.log(JSON.stringify({ mode: claim?.mode, runs: done.length, ok: done.filter((x) => x.ok).length, at: new Date().toISOString() }));
  return json(200, { mode: claim?.mode, done });
});
