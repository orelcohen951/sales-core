// Meeting recordings -> transcript -> AI summary note, and Or's daily digest (Supabase Edge Function, Deno). 0094.
//
// Hard rules:
//   1. Audio comes only from recordings a team member started from the client card. It is read here with the service role
//      and deleted keep_days after the summary.
//   2. Speech -> text: ElevenLabs Scribe (secret ELEVENLABS_API_KEY; optional ELEVENLABS_STT_MODEL, default scribe_v2).
//      Summary: our Claude (secret ANTHROPIC_API_KEY, already set for call-ai).
//   3. Nothing is written to Fireberry and NOTHING is sent to the client or to anyone. The summary is ONE note on the
//      client card (mr_save); Or's digest is a row the system shows (mr_digest). Sending stays off until Orel approves.
//   4. Who may run it: the 2-minute schedule (x-sync-secret = vault 'mr_cron_secret', checked in the database) only.
//      Deploy with "Verify JWT" OFF; the secret check replaces it.
//   5. The AI writes only what was said. Anything unclear is written as unclear; nothing is guessed.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const BUCKET = "meet-rec";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const part = (id: string, n: number) => `${id}/${String(n).padStart(4, "0")}`;

const KIND: Record<string, string> = {
  first: "פגישה ראשונה (פגישת ייעוץ במשרד: היכרות, מצב כלכלי, מטרות, הצגת הליווי)",
  finplan: "פגישה שנייה: תכנון פיננסי (הלקוח כבר שילם מקדמה על הסכם הליווי; בונים תוכנית עסקה וסוגרים)",
  other: "פגישה אחרת עם לקוח",
};

const SYSTEM = `אתה מסכם פגישות של מיי סייד, חברה לליווי משקיעי נדל"ן בישראל (משרד: דוד סחרוב 3, ראשון לציון).
תהליך: שיחת תיאום ← פגישה ראשונה במשרד (ייעוץ) ← כניסה לליווי (מקדמה 5,770 ₪ + מע"מ) ← פגישת תכנון פיננסי ← רכישת דירה.

כללים מחייבים:
- כתוב רק מה שנאמר בפגישה. אסור להשלים, לנחש או להסיק פרטים שלא נאמרו. משהו לא ברור: "לא ברור מההקלטה".
- התמלול אוטומטי ויכולות להיות בו שגיאות (בעיקר בשמות ובמספרים). מספר שנשמע לא הגיוני: כתוב אותו עם "(לבדיקה)".
- הדוברים בתמלול מסומנים speaker_0, speaker_1 וכו'. זהה מהתוכן מי איש הצוות ומי הלקוח (ובן/בת הזוג אם יש).
- מספרים וסכומים בדיוק כפי שנאמרו.
- עברית פשוטה ואנושית, כמו איש צוות מנוסה שכותב לחבר שלו. בלי מקפים ארוכים, בלי סימני הדגשה.
- summary = ההערה שנשמרת בכרטיס הלקוח, כדי שכל מי שממשיך לטפל בלקוח יידע הכל בלי לשמוע את ההקלטה.
  כל שורה מתחילה ב"- ", שורה קצרה לכל פרט, כותרת קצרה עם נקודתיים לפני כל חלק. חלק שלא עלה: לא לכתוב אותו.
  מי הלקוח: גיל, עיסוק, מגורים, משפחה, בן/בת זוג.
  מצב כלכלי: הכנסות, הוצאות וחיסכון, הון עצמי ואיפה הוא, נדל"ן קיים, משכנתא והלוואות, עזרה מהמשפחה.
  מטרות: מה הוא רוצה להשיג, כמה, תוך כמה זמן, ולמה עכשיו.
  מה חשוב לו ומה מפחיד אותו: חששות, התנגדויות ואיך טופלו.
  מה הוצג לו: מסלול, פרויקטים, מספרים שהוצגו.
  מה סוכם: החלטה, מה שולם או ייחתם, מה הובטח לו, הצעד הבא ומתי.
- or_points = 3 עד 6 נקודות קצרות לאור דמרי (הבעלים), שישלח ללקוח הודעה אישית בסוף היום: מה הכי אישי וחשוב ללקוח,
  המטרה שלו במילים שלו, החשש העיקרי, ומה סוכם. כל נקודה משפט אחד.
- red_flags: התחייבויות שאיש הצוות נתן ללקוח, ציפיות לא ריאליות, הבטחת תשואה או ייעוץ השקעות, וכל מה שחייבים לשים לב אליו. רק עם ציטוט.`;

const SUM_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["real_meeting", "summary", "or_points", "agreed", "next_step", "red_flags", "quality"],
  properties: {
    real_meeting: { type: "boolean", description: "האם יש בהקלטה פגישה של ממש עם לקוח (לא שקט / רעש / בדיקת מיקרופון)" },
    summary: { type: "string" },
    or_points: { type: "array", items: { type: "string" } },
    agreed: { type: "string", description: "מה סוכם, במשפט או שניים" },
    next_step: { type: "object", additionalProperties: false, required: ["text", "when"], properties: { text: { type: "string" }, when: { type: "string" } } },
    red_flags: { type: "array", items: { type: "object", additionalProperties: false, required: ["kind", "text", "quote"],
      properties: { kind: { type: "string", enum: ["commitment", "unrealistic", "compliance", "attention"] }, text: { type: "string" }, quote: { type: "string" } } } },
    quality: { type: "string", enum: ["good", "partial", "poor"] },
  },
};
const FLAG: Record<string, string> = { commitment: "התחייבות שניתנה ללקוח", unrealistic: "ציפייה לא ריאלית", compliance: "דגל אדום", attention: "לתשומת לב" };

const DIG_SCHEMA = {
  type: "object", additionalProperties: false, required: ["bullets", "draft"],
  properties: {
    bullets: { type: "array", items: { type: "string" }, description: "3 עד 6 נקודות קצרות לאור על הלקוח" },
    draft: { type: "string", description: "הצעה להודעת וואטסאפ קצרה מאור ללקוח" },
  },
};
const DIG_SYSTEM = `אתה עוזר אישי של אור דמרי, הבעלים של מיי סייד (ליווי משקיעי נדל"ן). כל ערב אור שולח הודעה אישית לכל לקוח שנכנס היום לליווי.
מהסיכומים שתקבל (סיכומי פגישות מוקלטות וסיכומי שיחות טלפון) תכתוב:
- bullets: 3 עד 6 נקודות קצרות, משפט אחד כל אחת: מי הלקוח בכמה מילים, המטרה שלו במילים שלו, מה הכי חשוב לו או מה מדאיג אותו, ומה סוכם.
- draft: הצעה להודעת וואטסאפ מאור ללקוח: 3 עד 5 שורות, חמה, אישית ופשוטה, בגוף ראשון של אור, פונה בשם הפרטי,
  מברכת על ההצטרפות לליווי ומזכירה פרט אישי אחד או שניים שעלו (המטרה שלו), בלי מספרים כספיים, בלי הבטחות לתשואה ובלי הבטחות שלא נאמרו.
כתוב רק מה שעולה מהסיכומים. בלי מקפים ארוכים ובלי סימני הדגשה.`;

async function claude(key: string, system: string, user: string, schema: unknown, maxTokens = 12000) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: maxTokens, fallbacks: "default", system,
      output_config: { effort: "high", format: { type: "json_schema", schema } },
      messages: [{ role: "user", content: user }],
    }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`anthropic ${r.status} ${out?.error?.type ?? ""} ${String(out?.error?.message ?? "").slice(0, 160)}`.trim());
  if (out?.stop_reason === "refusal" || out?.stop_reason === "max_tokens") throw new Error("stop " + out.stop_reason);
  const txt = (out?.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  try { return { v: JSON.parse(txt), model: String(out?.model ?? MODEL) }; } catch { throw new Error("bad json output"); }
}

// ElevenLabs words -> segments [{s, e, sp, x}]: a new segment on a speaker change or a pause over 1.5 seconds
type Word = { text?: string; start?: number; end?: number; type?: string; speaker_id?: string };
function segments(words: Word[]) {
  const out: { s: number; e: number; sp: string; x: string }[] = [];
  for (const w of words) {
    if (!w || w.type === "audio_event" || typeof w.text !== "string") continue;
    const sp = String(w.speaker_id ?? "speaker_0"), s = Number(w.start) || 0, e = Number(w.end) || s;
    const last = out[out.length - 1];
    if (last && last.sp === sp && (w.type === "spacing" || s - last.e < 1.5)) { last.x += w.text; last.e = Math.max(last.e, e); }
    else if (w.type !== "spacing") out.push({ s, e, sp, x: w.text });
  }
  return out.map((x) => ({ ...x, s: Math.round(x.s * 10) / 10, e: Math.round(x.e * 10) / 10, x: x.x.trim() })).filter((x) => x.x);
}

// A part that starts a new audio file (webm EBML header / mp4 'ftyp' box). After a page refresh the browser continues the
// SAME recording with a new recorder (Orel 1/12), so the parts can hold more than one file: each run is transcribed on its
// own and its times are shifted to follow the run before it.
function isHead(b: Uint8Array) {
  return (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) ||
    (b.length > 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70);
}
// webm: the bytes before the first Cluster (EBML header + Segment info + Tracks). A later part of the SAME recorder has no
// header, so a piece cut from the middle of a long recording is made playable by putting this header in front of it.
function webmHeader(b: Uint8Array) {
  for (let i = 4; i + 4 <= Math.min(b.length, 65536); i++) if (b[i] === 0x1f && b[i + 1] === 0x43 && b[i + 2] === 0xb6 && b[i + 3] === 0x75) return b.slice(0, i);
  return null;
}
async function sttRaw(key: string, chunks: Uint8Array[], mime: string) {
  const fd = new FormData();
  fd.append("model_id", (Deno.env.get("ELEVENLABS_STT_MODEL") ?? "scribe_v2").trim() || "scribe_v2");
  fd.append("language_code", "heb");
  fd.append("diarize", "true");
  fd.append("tag_audio_events", "false");
  fd.append("timestamps_granularity", "word");
  fd.append("file", new Blob(chunks, { type: mime }), "meeting." + (mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm"));
  const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: fd });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`stt ${r.status} ${String(out?.detail?.message ?? out?.detail ?? "").slice(0, 160)}`);
  return { out, model: String(out?.model_id ?? fd.get("model_id")) };
}
async function sttOne(key: string, chunks: Uint8Array[], mime: string) {
  const { out, model } = await sttRaw(key, chunks, mime);
  const seg = segments(Array.isArray(out?.words) ? out.words : []);
  if (!seg.length && out?.text) seg.push({ s: 0, e: 0, sp: "speaker_0", x: String(out.text) });
  return { seg, model, words: Array.isArray(out?.words) ? out.words.length : -1, text: String(out?.text ?? "").length };
}

async function loadParts(db: any, job: any) {
  const parts: Uint8Array[] = [];
  for (let n = 0; n < job.parts; n++) {
    const { data, error } = await db.storage.from(BUCKET).download(part(job.id, n));
    if (error || !data) { if (n === job.parts - 1 && parts.length) break; throw new Error(`audio part ${n} missing`); }   // a last part lost with a closed tab
    parts.push(new Uint8Array(await data.arrayBuffer()));
  }
  return parts;
}
// Pieces to send to speech-to-text: a new piece at every new recorder (a resume after a refresh) and, for webm, every
// ~PIECE_BYTES (about 10 minutes) so a long meeting never goes up as one huge file (Orel 1/12: a 2-hour meeting came back
// empty). Each piece knows where it starts in the meeting (estimated from its bytes share of the total length).
const PIECE_BYTES = 2_500_000;
function pieces(parts: Uint8Array[], mime: string, secs: number) {
  const total = parts.reduce((t, b) => t + b.length, 0) || 1;
  const out: { chunks: Uint8Array[]; at: number }[] = [];
  let head: Uint8Array | null = null, size = 0, done = 0;
  for (const b of parts) {
    const isNew = !out.length || isHead(b);
    if (isNew) head = mime.includes("webm") ? webmHeader(b) : null;
    if (isNew || (head && size >= PIECE_BYTES)) { out.push({ chunks: isNew || !head ? [b] : [head, b], at: secs * (done / total) }); size = b.length; }
    else { out[out.length - 1].chunks.push(b); size += b.length; }
    done += b.length;
  }
  return out;
}

async function transcribe(db: any, job: any) {
  const key = (Deno.env.get("ELEVENLABS_API_KEY") ?? "").trim();
  if (!key) throw new Error("ELEVENLABS_API_KEY not set");
  const mime = String(job.mime || "audio/webm").split(";")[0];
  const P = pieces(await loadParts(db, job), mime, Number(job.secs) || 0);
  const seg: { s: number; e: number; sp: string; x: string }[] = [];
  let model = "", empty = 0;
  for (let i = 0; i < P.length; i++) {
    const o = await sttOne(key, P[i].chunks, mime);
    model = o.model;
    if (!o.seg.length) empty++;
    // each piece is diarized on its own: its speakers are kept apart (p2_speaker_0 ...) instead of guessed as the same people
    for (const x of o.seg) seg.push({ ...x, sp: i ? `p${i + 1}_${x.sp}` : x.sp, s: Math.round((x.s + P[i].at) * 10) / 10, e: Math.round((x.e + P[i].at) * 10) / 10 });
  }
  if (!seg.length) throw new Error(`stt empty: ${P.length} pieces, ${empty} empty`);
  return { seg, model };
}

async function summarize(key: string, job: any) {
  const t = (Array.isArray(job.transcript) ? job.transcript : []).map((x: any) => `[${mmss(x.s)}] ${x.sp}: ${x.x}`).join("\n").slice(0, 400_000);
  const user = `פרטי הפגישה:
- סוג: ${KIND[job.kind] ?? KIND.other}
- איש הצוות שהקליט: ${job.by_name || "לא ידוע"}
- הלקוח במערכת: ${job.lead_name || "לא ידוע"}
- משך ההקלטה: ${mmss(job.secs || 0)}

התמלול (זמן, דובר, טקסט):
${t || "(ריק)"}

סכם את הפגישה לפי המבנה המבוקש.`;
  return claude(key, SYSTEM, user, SUM_SCHEMA, 16000);
}
// ---------------------------------------------------------------- meeting score (rubrics approved by Orel 2026-11-26)
// The AI marks each criterion (done / partial / not_done / na) with a quote; the score is computed HERE:
// points earned / points that apply to the meeting's path, 0..100. partial = half; na is left out of both.
// Talk share (Q1) is measured from the transcript timing (rep up to 60% = done, up to 70% = partial), never judged by the AI.
// Rubric by meeting kind: first = rubric 1 (first meeting / entry to support), finplan = rubric 2. other = no score.
// Rubric 1 path rule (Orel): goal + plan + criteria all confirmed by the client (G1-G3 done) = "deal"; otherwise followup,
// unless the AI found the client not relevant.
const MS_RUBRIC = "m1";
type MCrit = { id: string; sec: string; pts: number; path: string; text: string };
const M_CRIT: Record<string, MCrit[]> = {
  first: [
    { id: "A1", sec: "פתיחה", pts: 3, path: "all", text: "קבלת פנים אישית" },
    { id: "A2", sec: "פתיחה", pts: 2, path: "all", text: "הציג את מטרת הפגישה ואת המבנה שלה: איך הלקוח מתנהל היום ואיפה אפשר לייעל, ואז מטרות ותוכנית עבודה" },
    { id: "A3", sec: "פתיחה", pts: 3, path: "all", text: "התחבר למה שכבר ידוע משיחת התיאום ומהשאלון, ולא שאל מחדש דברים שהלקוח כבר ענה עליהם" },
    { id: "B1", sec: "אבחון", pts: 6, path: "all", text: "הוציא מהלקוח את המטרה שלו במילים שלו: מה הוא רוצה להשיג, כמה, ותוך כמה זמן" },
    { id: "B2", sec: "אבחון", pts: 3, path: "all", text: "שאל למה עכשיו ומה השתנה" },
    { id: "B3", sec: "אבחון", pts: 7, path: "all", text: "תמונה פיננסית מלאה: הכנסות, הוצאות וחיסכון, כסף נזיל ואיפה הוא, נדל\"ן קיים, התחייבויות, הון להשקעה ומקורו. partial אם חסר חלק" },
    { id: "B4", sec: "אבחון", pts: 3, path: "all", text: "שאל מה מפחיד אותו ומה מנע ממנו עד היום להיכנס לתחום" },
    { id: "B5", sec: "אבחון", pts: 3, path: "all", text: "בירר מי מקבל את ההחלטה: אם בן/בת הזוג בפגישה, שיתף גם אותו/ה; אם לא, בירר איך הם מחליטים יחד" },
    { id: "C1", sec: "הצגת הערך", pts: 5, path: "all", text: "חיבר את הליווי למטרה ולחשש הספציפיים של הלקוח, ולא העביר מצגת כללית" },
    { id: "C2", sec: "הצגת הערך", pts: 4, path: "all", text: "הסביר את התהליך מכאן: תכנון פיננסי עם שניר, איתור עסקה, עורכי דין, משכנתא וניהול נכס" },
    { id: "C3", sec: "הצגת הערך", pts: 11, path: "all", text: "שקיפות: אמר גם מה לא מתאים ומה הסיכונים" },
    { id: "D1", sec: "אופניים, רכב, מטוס", pts: 5, path: "all", text: "עבר עם הלקוח על אופניים, רכב ומטוס עם המספרים שלו: הכנסה, הוצאה, חיסכון, הון והכנסת המטרה" },
    { id: "D2", sec: "אופניים, רכב, מטוס", pts: 5, path: "all", text: "הלקוח ראה באיזה גיל ובכמה שנים כל דרך מביאה אותו למטרה, והבין למה המטוס מתאים לו" },
    { id: "E1", sec: "מחיר והתנגדויות", pts: 4, path: "all", text: "הציג את המחיר בבירור ובביטחון: מה משלמים עכשיו (מקדמה 5,770 ₪ + מע\"מ) ומה משלמים בסגירה" },
    { id: "E2", sec: "מחיר והתנגדויות", pts: 4, path: "all", text: "טיפל בהתנגדויות: הקשיב, שאל מה עומד מאחוריהן, וענה לגופן. לא עלו התנגדויות: na" },
    { id: "E3", sec: "מחיר והתנגדויות", pts: 2, path: "all", text: "בדק שהכל ברור, למשל 'מה עוד צריך לדעת כדי להחליט?'" },
    { id: "G1", sec: "סיכום ואישור", pts: 5, path: "all", text: "בסוף הפגישה סיכם בקול את המטרה (מה הלקוח רוצה להשיג, כמה ועד מתי) והלקוח אישר במפורש. done רק עם אישור מפורש של הלקוח; סוכם בלי אישור: partial" },
    { id: "G2", sec: "סיכום ואישור", pts: 5, path: "all", text: "בסוף הפגישה סיכם בקול את התוכנית (הדרך, ההון והחיסכון החודשי שנדרשים) והלקוח אישר במפורש. done רק עם אישור מפורש; סוכם בלי אישור: partial" },
    { id: "G3", sec: "סיכום ואישור", pts: 5, path: "all", text: "בסוף הפגישה סיכם בקול את הקריטריונים לעסקה (תקציב, אזור, יד 1 או יד 2, מה חובה בעסקה) והלקוח אישר במפורש. done רק עם אישור מפורש; סוכם בלי אישור: partial" },
    { id: "P1", sec: "סיום: מתקדמים לעסקה", pts: 4, path: "deal", text: "סגר צעד מעשי: חתימה על הסכם הליווי ותשלום המקדמה" },
    { id: "P2", sec: "סיום: מתקדמים לעסקה", pts: 4, path: "deal", text: "קבע מועד לפגישת תכנון פיננסי עם שניר, ואמר מה להביא אליה" },
    { id: "W1", sec: "סיום: פולואפ", pts: 2, path: "followup", text: "הבין בדיוק איזה אישור חסר (מטרה, תוכנית או קריטריונים) ולמה" },
    { id: "W2", sec: "סיום: פולואפ", pts: 4, path: "followup", text: "קבע שיחת פולואפ בתאריך ובשעה מדויקים, לא 'נדבר בהמשך'" },
    { id: "W3", sec: "סיום: פולואפ", pts: 2, path: "followup", text: "השאיר ללקוח משהו לעשות עד אז, כמו פרק פודקאסט, הקהילה או שיחה עם בן/בת הזוג" },
    { id: "N1", sec: "סיום: לא רלוונטי", pts: 4, path: "not_relevant", text: "הסיבה נאמרה בבירור בפגישה" },
    { id: "N2", sec: "סיום: לא רלוונטי", pts: 4, path: "not_relevant", text: "סיים בכבוד והשאיר דלת פתוחה, למשל הקהילה או הפודקאסט" },
    { id: "Q1", sec: "איכות השיחה", pts: 4, path: "all", text: "הקשבה: איש הצוות מדבר עד 60% מהזמן (נמדד מהתמלול)" },
    { id: "Q2", sec: "איכות השיחה", pts: 3, path: "all", text: "שאלות פתוחות, בגובה העיניים ובלי לחץ" },
  ],
  finplan: [
    { id: "A1", sec: "פתיחה", pts: 3, path: "all", text: "התחבר לפגישה עם מור ולמטרה שהלקוח אמר שם, ולא התחיל מאפס" },
    { id: "A2", sec: "פתיחה", pts: 3, path: "all", text: "הציג את סדר היום: מיפוי, אסטרטגיה, תוכנית עסקה וצעד הבא" },
    { id: "A3", sec: "פתיחה", pts: 4, path: "all", text: "וידא שכל מי שמקבל את ההחלטה נמצא בפגישה, כולל בן/בת הזוג" },
    { id: "B1", sec: "מיפוי פיננסי", pts: 8, path: "all", text: "מיפוי מלא ומדויק: הכנסות, הוצאות, חיסכון, נזילות, נכסים והתחייבויות. שאל על כל פרט שחסר" },
    { id: "B2", sec: "מיפוי פיננסי", pts: 5, path: "all", text: "הון עצמי זמין בפועל ומקורו, כולל חילוץ הון מדירה קיימת ועזרה מהמשפחה" },
    { id: "B3", sec: "מיפוי פיננסי", pts: 6, path: "all", text: "יכולת מימון: כמה משכנתא הלקוח יכול לקחת, ואיזה החזר חודשי נוח לו" },
    { id: "B4", sec: "מיפוי פיננסי", pts: 6, path: "all", text: "תשואת המטרה, אופק הזמן ורמת הסיכון שהלקוח מוכן לה, במילים שלו" },
    { id: "C1", sec: "אסטרטגיה והתאמה", pts: 8, path: "all", text: "המליץ על מסלול (יד 1, יד 2 או אחר) והסביר למה הוא מתאים למטרות ולמספרים של הלקוח" },
    { id: "C2", sec: "אסטרטגיה והתאמה", pts: 7, path: "all", text: "עבר עם הלקוח על המספרים: תוכנית עסקה או תרחישים, עלויות נלוות (מס, עו\"ד, שמאות, משכנתא, ליווי) ותזרים" },
    { id: "C3", sec: "אסטרטגיה והתאמה", pts: 5, path: "all", text: "שקיפות: מה יכול להשתבש, ואמר 'לא' כשמשהו לא מתאים ללקוח" },
    { id: "C4", sec: "אסטרטגיה והתאמה", pts: 5, path: "all", text: "וידא שהלקוח ובן/בת הזוג מבינים ומסכימים עם המספרים המרכזיים" },
    { id: "D1", sec: "חששות", pts: 6, path: "all", text: "טיפל בחששות לגופם. לא עלו חששות: na" },
    { id: "D2", sec: "חששות", pts: 4, path: "all", text: "דיבר על תחזיות בזהירות, בלי להבטיח תשואה" },
    { id: "P1", sec: "סיום: מתקדמים", pts: 6, path: "progress", text: "הלקוח החליט בבירור על המסלול" },
    { id: "P2", sec: "סיום: מתקדמים", pts: 8, path: "progress", text: "נקבע צעד הבא מעשי עם תאריך: מאץ' או סיור עם מארק, בקשת רכישה, חילוץ הון מול שורש או חיבור לעורך דין" },
    { id: "P3", sec: "סיום: מתקדמים", pts: 6, path: "progress", text: "חילק משימות: מה הלקוח מביא או עושה ועד מתי, ומה שניר שולח לו, למשל ה-PDF של התוכנית" },
    { id: "H1", sec: "סיום: בהמתנה", pts: 6, path: "hold", text: "הבין בדיוק מה חסר כדי להתקדם" },
    { id: "H2", sec: "סיום: בהמתנה", pts: 8, path: "hold", text: "קבע מועד המשך בתאריך ובשעה מדויקים" },
    { id: "H3", sec: "סיום: בהמתנה", pts: 6, path: "hold", text: "נתן משימות ברורות עד אז" },
    { id: "Q1", sec: "איכות השיחה", pts: 4, path: "all", text: "הקשבה: איש הצוות מדבר עד 60% מהזמן (נמדד מהתמלול)" },
    { id: "Q2", sec: "איכות השיחה", pts: 3, path: "all", text: "הסביר בשפה פשוטה ובלי ז'רגון" },
    { id: "Q3", sec: "איכות השיחה", pts: 3, path: "all", text: "בסוף הפגישה סיכם מה סוכם ומה הצעד הבא" },
  ],
};
const M_PATHS: Record<string, Record<string, string>> = {
  first: { deal: "מתקדמים לעסקה (נכנס לליווי)", followup: "פולואפ", not_relevant: "לא רלוונטי" },
  finplan: { progress: "מתקדמים (נבחר מסלול ויש צעד הבא)", hold: "בהמתנה" },
};
const msAi = (kind: string) => M_CRIT[kind].filter((c) => c.id !== "Q1");
const MS_SYSTEM = `אתה בודק איכות של פגישות מכירה ותכנון בחברת מיי סייד (ליווי משקיעי נדל"ן בישראל) לפי מחוון שאישר מנהל המכירות.
תקבל תמלול אוטומטי של פגישה (עלולות להיות שגיאות בשמות ובמספרים; הדוברים speaker_0, speaker_1...). זהה מהתוכן מי איש הצוות של מיי סייד.
לכל סעיף במחוון סמן: done (בוצע), partial (בוצע חלקית), not_done (לא בוצע), na (לא רלוונטי לפגישה הזאת, רק כשהסעיף אומר זאת או כשהוא שייך למסלול אחר).
חובה: לכל done או partial ציטוט קצר ומדויק מהתמלול (quote) והזמן (at, כמו 12:34). ל-not_done ו-na: quote ריק.
היה מחמיר והוגן: אין ראיה בתמלול = not_done. אל תנחש.
path: המסלול שבו הפגישה נגמרה בפועל (ההגדרות למטה). סעיף של מסלול אחר: na.`;

function msPrompt(job: any) {
  const kind = job.kind;
  const t = (Array.isArray(job.transcript) ? job.transcript : []).map((x: any) => `[${mmss(x.s)}] ${x.sp}: ${x.x}`).join("\n").slice(0, 400_000);
  const paths = Object.entries(M_PATHS[kind]).map(([k, v]) => `- ${k}: ${v}`).join("\n");
  return `סוג הפגישה: ${KIND[kind]}
איש הצוות שהקליט: ${job.by_name || "לא ידוע"}

המסלולים:
${paths}

סעיפי המחוון:
${msAi(kind).map((c) => `- ${c.id} [${c.path === "all" ? "כל המסלולים" : c.path}] (${c.sec}): ${c.text}`).join("\n")}

התמלול (זמן, דובר, טקסט):
${t || "(ריק)"}`;
}
function msSchema(kind: string) {
  return {
    type: "object", additionalProperties: false, required: ["rep_speaker", "path", "criteria"],
    properties: {
      rep_speaker: { type: "string", description: "תווית הדובר של איש הצוות (למשל speaker_0)" },
      path: { type: "string", enum: Object.keys(M_PATHS[kind]) },
      criteria: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "status", "quote", "at"],
        properties: { id: { type: "string", enum: msAi(kind).map((c) => c.id) }, status: { type: "string", enum: ["done", "partial", "not_done", "na"] },
                      quote: { type: "string" }, at: { type: "string" } } } },
    },
  };
}
function msShare(seg: any[], sp: string) {
  let me = 0, all = 0;
  for (const x of seg ?? []) { const d = Math.max(0, (Number(x.e) || 0) - (Number(x.s) || 0)); all += d; if (x.sp === sp) me += d; }
  return all > 30 ? me / all : null;
}
function msScore(kind: string, v: any, share: number | null) {
  const marks: any = Object.fromEntries((Array.isArray(v.criteria) ? v.criteria : []).filter((x: any) => x && x.id).map((x: any) => [x.id, x]));
  let path = String(v.path ?? "");
  if (!M_PATHS[kind][path]) path = Object.keys(M_PATHS[kind])[0];
  const ai_path = path;
  if (kind === "first" && path !== "not_relevant") path = ["G1", "G2", "G3"].every((id) => marks[id]?.status === "done") ? "deal" : "followup";
  const q1 = share == null ? "na" : share <= 0.6 ? "done" : share <= 0.7 ? "partial" : "not_done";
  const items = M_CRIT[kind].filter((c) => c.path === "all" || c.path === path).map((c) => {
    const m = c.id === "Q1" ? { status: q1, quote: share == null ? "" : `איש הצוות דיבר ${Math.round(share * 100)}% מהזמן`, at: "" } : (marks[c.id] ?? { status: "not_done", quote: "", at: "" });
    const st = ["done", "partial", "not_done", "na"].includes(m.status) ? m.status : "not_done";
    const got = st === "done" ? c.pts : st === "partial" ? c.pts / 2 : 0;
    return { id: c.id, sec: c.sec, t: c.text, st, pts: st === "na" ? null : got, max: c.pts, q: String(m.quote ?? "").slice(0, 300), at: String(m.at ?? "").slice(0, 20) };
  });
  const counted = items.filter((x) => x.pts !== null), max = counted.reduce((t, x) => t + x.max, 0), got = counted.reduce((t, x) => t + (x.pts as number), 0);
  return { score: max > 0 ? Math.round((got / max) * 100) : null,
           detail: { rubric: MS_RUBRIC, kind, path, path_name: M_PATHS[kind][path], ai_path, share, got, max, items } };
}
async function scoreMeeting(key: string, job: any) {
  if (!M_CRIT[job.kind]) return null;
  const { v } = await claude(key, MS_SYSTEM, msPrompt(job), msSchema(job.kind), 12000);
  return msScore(job.kind, v, typeof v.rep_speaker === "string" ? msShare(job.transcript, v.rep_speaker) : null);
}

function noteText(v: any) {
  const sum = String(v.summary ?? "").trim();
  const f = (Array.isArray(v.red_flags) ? v.red_flags : []).filter((x: any) => x && x.text).map((x: any) => `- ${FLAG[x.kind] ?? "דגל אדום"}: ${String(x.text).trim()}`);
  return f.length && sum ? `${sum}\nדגלים ונקודות לתשומת לב:\n${f.join("\n")}` : sum;
}

async function digestOne(key: string, c: any) {
  const first = String(c.name || "").trim().split(/\s+/)[0] || "";
  const src: string[] = [];
  for (const m of c.meets ?? []) src.push(`סיכום ${m.kind === "finplan" ? "פגישת תכנון פיננסי" : m.kind === "first" ? "פגישה ראשונה" : "פגישה"} (${m.by || ""}):\n${m.sum}`);
  for (const x of c.calls ?? []) src.push(`סיכום שיחת טלפון:\n${x.sum}`);
  if (!src.length) return { bullets: "- אין הקלטה או סיכום שיחה ללקוח הזה במערכת", draft: `היי ${first}, כאן אור ממיי סייד. שמחתי לשמוע שהצטרפת אלינו לליווי. אנחנו כאן איתך לאורך כל הדרך, ואם יש משהו שחשוב לך, אני זמין.`, n: 0, model: null };
  const { v, model } = await claude(key, DIG_SYSTEM, `הלקוח: ${c.name}\nנכנס היום לליווי${c.rep ? ` (סגר: ${c.rep})` : ""}.\n\n${src.join("\n\n").slice(0, 60_000)}`, DIG_SCHEMA, 4000);
  const b = (Array.isArray(v.bullets) ? v.bullets : []).map((x: any) => "- " + String(x).replace(/^[-•\s]+/, "").trim()).filter((x: string) => x.length > 2);
  return { bullets: b.join("\n"), draft: String(v.draft ?? "").trim(), n: src.length, model };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("mr_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  const log: any = { reaped: 0, job: null, deleted: 0, digest: 0 };

  // test only (same secret): score a given transcript, save nothing. body {score_test:{kind, by_name, transcript:[{s,e,sp,x}]}}
  const body = await req.json().catch(() => ({}));
  // test only (same secret): speech-to-text check of a saved recording, saves nothing. body {stt_test:{id, from, to}}
  if (body?.stt_test) {
    try {
      const t = body.stt_test, { data: r } = await db.from("meet_rec").select("id, parts, secs, mime").eq("id", t.id).single();
      const mime = String(r.mime || "audio/webm").split(";")[0], all = await loadParts(db, r);
      const info = { parts: all.length, bytes: all.reduce((x, b) => x + b.length, 0), heads: all.map((b, i) => isHead(b) ? i : -1).filter((i) => i >= 0),
        hdr: webmHeader(all[0])?.length ?? null, pieces: pieces(all, mime, Number(r.secs) || 0).map((p) => Math.round(p.at)) };
      const from = Math.max(0, Number(t.from) || 0), to = Math.min(all.length, Number(t.to) || from + 1);
      const h = from > 0 && mime.includes("webm") ? webmHeader(all[0]) : null;
      const { out } = await sttRaw((Deno.env.get("ELEVENLABS_API_KEY") ?? "").trim(), [...(h ? [h] : []), ...all.slice(from, to)], mime);
      return json(200, { ok: true, info, words: Array.isArray(out?.words) ? out.words.length : -1, text: String(out?.text ?? "").slice(0, 400), lang: out?.language_code, prob: out?.language_probability, keys: Object.keys(out ?? {}) });
    } catch (e) { return json(200, { ok: false, error: String(e).slice(0, 300) }); }
  }
  if (body?.score_test) {
    if (!key) return json(500, { error: "no key" });
    try { return json(200, { ok: true, score: await scoreMeeting(key, body.score_test) }); } catch (e) { return json(200, { ok: false, error: String(e).slice(0, 300) }); }
  }

  const { data: reaped } = await db.rpc("mr_reap"); log.reaped = reaped ?? 0;

  // 1. one recording step per run (transcribe, or summarize)
  const { data: job, error: qe } = await db.rpc("mr_next");
  if (qe) log.queue_error = qe.message;
  if (job && job.id) {
    try {
      if (job.step === "stt") {
        const { seg, model } = await transcribe(db, job);
        await db.rpc("mr_save", { p: { id: job.id, status: "transcribed", transcript: seg, stt_model: model } });
        log.job = { id: job.id, step: "stt", segs: seg.length };
      } else {
        if (!key) throw new Error("ANTHROPIC_API_KEY not set");
        const { v, model } = await summarize(key, job);
        const real = v.real_meeting !== false;
        // not a real client meeting (a test, silence): still summarize what was said, marked as such, so nothing looks "ready but empty"
        const summary = real ? noteText(v) : (noteText(v) ? "לא נראה כמו פגישה עם לקוח (בדיקה או הקלטה קצרה). מה שנאמר:\n" + noteText(v) : "לא זוהה דיבור של פגישה בהקלטה.");
        await db.rpc("mr_save", { p: { id: job.id, status: "done", summary, model,
          result: { or_points: v.or_points ?? [], agreed: v.agreed ?? "", next_step: v.next_step ?? null, red_flags: v.red_flags ?? [], quality: v.quality, real } } });
        log.job = { id: job.id, step: "ai", real };
      }
    } catch (err) {
      await db.rpc("mr_save", { p: { id: job.id, status: "error", error: String(err).slice(0, 300) } });
      log.job = { id: job.id, step: job.step, error: String(err).slice(0, 120) };
    }
  }

  // 1b. score: when this run had no recording step, score ONE finished meeting that has no score yet (new ones and older ones).
  //     A separate step so a long summary + score never hit the function time limit. Two failed tries = left unscored.
  if (key && !log.job) {
    const { data: rows } = await db.from("meet_rec").select("id, kind, by_name, transcript, result")
      .eq("status", "done").in("kind", ["first", "finplan"]).not("transcript", "is", null).is("result->score_detail", null)
      .order("started_at", { ascending: false }).limit(5);
    const r = (rows ?? []).find((x: any) => x.result && x.result.real !== false && Number(x.result.score_tries ?? 0) < 2);
    if (r) {
      let upd: any;
      try { const sc = await scoreMeeting(key, r); upd = { ...r.result, score: sc?.score ?? null, score_detail: sc?.detail ?? null, score_at: new Date().toISOString() }; log.score = { id: r.id, score: sc?.score ?? null }; }
      catch (e) { upd = { ...r.result, score_tries: Number(r.result.score_tries ?? 0) + 1, score_error: String(e).slice(0, 200) }; log.score = { id: r.id, error: String(e).slice(0, 120) }; }
      await db.from("meet_rec").update({ result: upd }).eq("id", r.id);
    }
  }

  // 2. delete old / cancelled audio
  const { data: old } = await db.rpc("mr_audio_old");
  for (const o of old ?? []) {
    const names = Array.from({ length: o.parts }, (_, n) => part(o.id, n));
    const { error } = await db.storage.from(BUCKET).remove(names);
    if (!error) { await db.rpc("mr_audio_gone", { p_id: o.id }); log.deleted++; }
  }

  // 3. Or's digest (after the evening hour; up to 3 clients per run)
  if (key) {
    const { data: due } = await db.rpc("mr_digest_next");
    for (const c of (due ?? []).slice(0, 3)) {
      try {
        const d = await digestOne(key, c);
        await db.rpc("mr_digest_save", { p: { day: c.day, lead: c.lead, name: c.name, rep: c.rep, bullets: d.bullets, draft: d.draft, n: d.n, model: d.model } });
        log.digest++;
      } catch (err) {
        await db.rpc("mr_digest_save", { p: { day: c.day, lead: c.lead, name: c.name, rep: c.rep, bullets: "- לא הצלחנו לכתוב סיכום אוטומטי ללקוח הזה. הסיכומים המלאים בכרטיס הלקוח", draft: "", n: 0, error: String(err).slice(0, 200) } });
      }
    }
  }
  console.log(JSON.stringify(log));
  return json(200, log);
});
