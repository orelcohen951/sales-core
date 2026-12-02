// "טיוטה בשפה של אור" on the גאנט שיווק screen (Orel 2026-11-26, upgrade 2 + 5).
// Writes ONE draft in Or Damri's voice for a content item of the marketing Gantt (מוצ"ש podcast explainer, שישי פיננסי,
// webinar invite / reminders, Q&A in the groups), from what Tohar types (episode, topic, points). Returns the draft, a match
// score (0-100, by the kit's rubric) and what is missing for 100%. Nothing is posted or sent: Tohar copies it.
// Source of truth for the voice: private.or_voice (gantt_voice_kit(), seeded with kit v3 in 0130).
// Callers: managers + office (gantt_ai_ok, 2FA). Shares the AI hourly limit (ai_plan_hit). Secret: ANTHROPIC_API_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

const KINDS: Record<string, string> = {
  pod: 'פוסט ל"הסבר על הפרק החדש בפודקאסט" שעולה במוצאי שבת (קהילה, פייסבוק, רב מסר): מה יש בפרק, למה כדאי להקשיב, לינק.',
  fri: 'פוסט "שישי פיננסי" ליום שישי: טיפ פיננסי אחד, פרקטי, עם הסתייגות בסוף לפי הערכה.',
  story: "טקסט קצר לסטורי באינסטגרם (עד 3 שורות קצרות + קריאה לפעולה אחת).",
  web: "הזמנה לוובינר הזום החודשי של אור ושניר (לקבוצות ולאינסטגרם): על מה, מתי, למי זה מתאים, איך נרשמים.",
  web_rem: "תזכורת לוובינר (יום לפני / שעה לפני), קצרה, עם הלינק.",
  web_rec: "הודעה למי שלא הגיע לוובינר, עם ההקלטה.",
  qa: "הודעה לקבוצות הווטסאפ: פתיחת 'שאלות ותשובות' החודשי, לאסוף שאלות.",
  guide: "טקסט הכרזה למדריך / מצגת עם הסבר פרקטי מתוך הפודקאסטים.",
};
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["draft", "score", "missing"],
  properties: { draft: { type: "string" }, score: { type: "integer" }, missing: { type: "array", items: { type: "string" } } },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(ANTHROPIC_API_KEY=|x-api-key:)/i, "");
  if (!key) return json(503, { error: "not_configured" });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, { global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: ok, error } = await sb.rpc("gantt_ai_ok");
  if (error || ok !== true) return json(419, { error: "unauthorized" });
  const { data: okHit, error: eHit } = await sb.rpc("ai_plan_hit");
  if (eHit) return json(419, { error: "unauthorized" });
  if (okHit !== true) return json(429, { error: "rate_limited" });
  const { data: kit } = await sb.rpc("gantt_voice_kit");
  if (!kit || typeof kit !== "string") return json(503, { error: "no_voice_kit" });

  let b: any; try { b = JSON.parse((await req.text()).slice(0, 40_000)); } catch { return json(400, { error: "bad_json" }); }
  const kind = String(b?.kind ?? "");
  if (!KINDS[kind]) return json(400, { error: "bad_request" });
  const clip = (k: string, n: number) => String(b?.[k] ?? "").trim().slice(0, n);
  const ask = [
    `סוג התוכן: ${KINDS[kind]}`,
    clip("title", 200) && `שם המשימה בגאנט: ${clip("title", 200)}`,
    clip("date", 40) && `מתי עולה: ${clip("date", 40)}`,
    clip("topic", 6000) && `מה טוהר כתבה (נושא / פרק / נקודות / לינק):\n${clip("topic", 6000)}`,
  ].filter(Boolean).join("\n");
  const today = new Date().toISOString().slice(0, 10);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, fallbacks: "default", max_tokens: 4000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: [
        { type: "text", text: kit, cache_control: { type: "ephemeral" } },
        { type: "text", text: `היום ${today}. אתה כותב טיוטה אחת בשם אור דמרי לפי ערכת הקול שלמעלה (מקור האמת, כולל הכללים הקשיחים בחלק 0). אל תמציא עובדה, מספר, לקוח, תאריך או לינק: מה שחסר כתוב [להשלים: ...]. החזר draft (הטקסט המוכן להעתקה), score (0-100 לפי מחוון ההתאמה בערכה) ו-missing (מה חסר ל-100%, עד 3 שורות קצרות).` },
      ],
      messages: [{ role: "user", content: ask }],
    }),
  });
  const txt = await r.text();
  let j: any = null; try { j = JSON.parse(txt); } catch { /* not json */ }
  console.log(JSON.stringify({ kind, status: r.status, usage: j?.usage, at: new Date().toISOString() }));
  if (!r.ok) return json(r.status === 401 || r.status === 403 ? 502 : r.status, { error: j?.error?.type || "ai_error", msg: String(j?.error?.message || "").slice(0, 300) });
  const t = (j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
  let out: any = null; try { out = JSON.parse(t); } catch { /* bad */ }
  if (!out || typeof out.draft !== "string") return json(502, { error: "bad_answer" });
  return json(200, { ok: true, draft: out.draft, score: Math.max(0, Math.min(100, +out.score || 0)), missing: (out.missing || []).slice(0, 3) });
});
