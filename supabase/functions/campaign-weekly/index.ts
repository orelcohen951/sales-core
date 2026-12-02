// Weekly Meta campaign report (Supabase Edge Function, Deno). Orel 2026-11-27, agent 5.
//
// Hard rules:
//   1. READ ONLY. It never calls Meta at all: it reads the numbers meta-sync already copied into our database
//      (kwk_next -> private.kwk_data, 0150). Nothing in Meta, Fireberry or anywhere else is changed, nothing is sent.
//   2. The numbers and the recommendation for each campaign (להגדיל / להשאיר / להקטין) are computed in the database by
//      fixed rules (private.kwk_rec). Claude only writes the Hebrew summary from those numbers; it may not change a number
//      or a recommendation, and anything it can't back with a number it doesn't write.
//   3. Who may run it: x-sync-secret = vault 'kwk_cron_secret' (checked in the database). Deploy with "Verify JWT" OFF.
//      The schedule is OFF (kwk_config.enabled = false); a run by hand passes {"force": true}. {"dry": true} = return the
//      report without saving it. Secret needed: ANTHROPIC_API_KEY (already set for call-ai).
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const SYSTEM = `אתה כותב את הדוח השבועי על קמפייני מטא של מיי סייד, חברה לליווי משקיעי נדל"ן בישראל. הקורא: אוראל, מנהל מערך המכירות.
מקבלים ממך JSON עם המספרים של השבוע, 28 יום ו-90 יום לכל קמפיין, והמלצה שכבר חושבה לכל קמפיין לפי כללים קבועים (rec).

כללים מחייבים:
- רק מה שכתוב במספרים. אסור להמציא מספר, לעגל אחרת, להוסיף סיבה שלא עולה מהנתונים או לשנות המלצה (rec.k). אפשר רק להסביר אותה.
- עלות לחתימה = הוצאה ÷ חתימות. חתימה = לקוח שחתם על הסכם ליווי. חתימות מגיעות שבועות אחרי הליד, לכן שופטים עלות לחתימה על 90 יום.
- "אינסטגרם של אור" הוא ערוץ אחד (בוסטים, תנועה ומעורבות) מול כל הלידים מאינסטגרם. אי אפשר להפריד בו אורגני מממומן: אם אתה מזכיר אותו, תגיד את זה.
- עברית פשוטה, משפטים קצרים, בגובה העיניים. בלי מקפים ארוכים, בלי סימני הדגשה, בלי טבלאות.
- סכומים בשקלים לפני מע"מ, כמו ב-JSON (₪ ומספר עם פסיקים).
- אם אין מספיק נתונים להחלטה, כתוב את זה במפורש.`;

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "units", "watch"],
  properties: {
    summary: { type: "array", items: { type: "string" }, description: "3-6 שורות: השורה התחתונה של השבוע ומה לעשות עם התקציב" },
    units: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "line"],
      properties: { id: { type: "string" }, line: { type: "string", description: "שורה אחת לקמפיין: מה המספרים אומרים ולמה ההמלצה" } } } },
    watch: { type: "array", items: { type: "string" }, description: "0-3 דברים לבדוק (נתון חסר, קמפיין בלי שיוך, ערוץ שאי אפשר למדוד)" },
  },
};

async function write(key: string, data: unknown) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 16000, fallbacks: "default", system: SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: "הנתונים של הדוח (JSON):\n" + JSON.stringify(data) + "\n\nכתוב את הדוח לפי המבנה המבוקש." }],
    }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`anthropic ${r.status} ${out?.error?.type ?? ""}`.trim());
  if (out?.stop_reason === "refusal" || out?.stop_reason === "max_tokens") throw new Error("stop " + out.stop_reason);
  const txt = (out?.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  const v = JSON.parse(txt);
  // keep only lines for units that exist in the report (the AI never adds a campaign)
  const ids = new Set(((data as any)?.units ?? []).map((u: any) => String(u.id)));
  v.units = (v.units ?? []).filter((u: any) => ids.has(String(u.id)));
  return { v, model: String(out?.model ?? MODEL), usage: out?.usage ?? null };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty body = scheduled run */ }
  const to = typeof body?.to === "string" && /^\d{4}-\d\d-\d\d$/.test(body.to) ? body.to : null;
  const force = body?.force === true, dry = body?.dry === true;

  const { data: nx, error } = await db.rpc("kwk_next", { s, p_to: to, p_force: force });
  if (error) return json(/forbidden/.test(error.message) ? 403 : 500, { error: "next", msg: error.message });
  if (nx?.off || nx?.done) return json(200, nx);

  let ai: unknown = null, model = "", usage: unknown = null;
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  if (nx.ai && key) {
    try { const w = await write(key, nx.data); ai = w.v; model = w.model; usage = w.usage; }
    catch (e) { ai = { error: String((e as Error)?.message ?? e).slice(0, 200) }; }   // the numbers are saved anyway
  }
  if (dry) return json(200, { ok: true, dry: true, to: nx.to, data: nx.data, ai, model, usage });
  const { error: e2 } = await db.rpc("kwk_save", { s, p_to: nx.to, p_data: nx.data, p_ai: ai, p_model: model });
  if (e2) return json(500, { error: "save", msg: e2.message });
  return json(200, { ok: true, to: nx.to, units: (nx.data?.units ?? []).length, ai: !!ai && !(ai as any).error, model, usage });
});
