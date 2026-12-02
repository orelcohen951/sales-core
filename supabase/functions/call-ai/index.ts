// AI call review (Supabase Edge Function, Deno). Voice Center transcript -> our Claude -> summary note + review.
//
// Hard rules:
//   1. Voice Center only supplies the transcript text (aiData.transcript, pushed with every recorded call). Everything
//      else is ours: the summary, the facts, the outcome and the score (criteria 'v1', approved by Orel 2026-11-17).
//   2. Nothing is written to Fireberry or Voice Center. Results go to vc_call_ai (managers only) and ONE "סיכום AI" note
//      on the client's card in our system (ca_save, deduped per call), saved automatically (Orel 2026-11-19): a detailed
//      point-form brief of everything the client said, plus the red flags, so the seller knows him before the meeting.
//   3. Who may run it: the 5-minute schedule (x-sync-secret = vault 'ca_cron_secret', checked in the database) only.
//      Deploy with "Verify JWT" OFF; the secret check replaces it. Secret needed: ANTHROPIC_API_KEY (set by Orel).
//   4. The AI writes only what was said. Anything unclear is written as unclear; nothing is guessed.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const SINCE = "2026-11-17T00:00:00+02:00";   // calls pushed by Voice Center with a transcript start here
const PER_RUN = 4;                           // calls per run, in parallel (the schedule runs every 5 minutes)
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// app personas -> who they are on the phone (Shon has one Voice Center line, stored as 'omer')
const TEAM: Record<string, { name: string; role: string }> = {
  shiran: { name: "תמרה", role: "מתאמת פגישות (שיחת תיאום וסינון)" },
  omer: { name: "שון", role: "מתאם פגישות / יועץ פיננסי בהכשרה" },
  michal: { name: "שון", role: "מתאם פגישות / יועץ פיננסי בהכשרה" },
  dana: { name: "מור", role: "פגישות מכירה וייעוץ" },
  yossi: { name: "שניר", role: "תכנון פיננסי וסגירה" },
  orel: { name: "אוראל", role: "מנהל מערך המכירות" },
  or: { name: "אור", role: "בעלים" },
};

const SYSTEM = `אתה מנתח שיחות טלפון של מיי סייד, חברה לליווי משקיעי נדל"ן בישראל (משרד: דוד סחרוב 3, ראשון לציון; אין פגישות זום).
תהליך המכירה: ליד נכנס ← שיחת תיאום וסינון אצל מתאם/ת ← שאלון לפני פגישה ← פגישת ייעוץ במשרד ← תכנון פיננסי וחתימה על הסכם ליווי.
בשיחת תיאום ממשיכים (קובעים פגישה), מחממים (שולחים תוכן וקובעים שיחה חוזרת בתאריך מדויק) או מסמנים לא רלוונטי (עם סיבה).
הפגישה הראשונה ללא עלות.

המטרה: הסיכום נשמר אוטומטית כהערה בכרטיס הלקוח, ומי שנפגש איתו צריך לדעת עליו הכל בלי לשמוע את השיחה.
מה שהכי חשוב לתפוס (לפי סדר החשיבות):
1. כל מה שיכול לתקוע את העסקה: מי עוד מחליט (בן/בת זוג, הורים, שותף) ומה העמדה שלו, התנגדויות, חששות, דברים שמרתיעים אותו או את בן/בת הזוג.
   דוגמה למה שאסור לפספס: "אשתו מוכנה לשמוע רק על בית למגורים, רק דרך מחיר למשתכן, ודירות ישנות מרתיעות אותה".
2. פרופיל אישי: גיל (שלו ושל בן/בת הזוג), עיסוק ומקום עבודה, מקום מגורים, מצב משפחתי, ילדים, שם בן/בת הזוג.
3. מה הוא מחפש: להשקעה או למגורים, אזור, חדש או יד שנייה, מחיר למשתכן / הגרלות, תקציב, לוח זמנים.
4. מצב כלכלי, מטרות, ומה סוכם.

כללים מחייבים:
- כתוב רק מה שנאמר בשיחה. אסור להשלים, לנחש או להסיק פרטים שלא נאמרו. אם משהו לא ברור, כתוב "לא ברור מההקלטה".
- התמלול אוטומטי ומשובש (בעיקר שמות, מספרים ומילים בעברית מדוברת). קרא לפי ההקשר: "עשרים ושמונה" שנכתב משובש הוא עדיין גיל, "התחזרתי לפני שנה" בהקשר של "התחתנתם?" הוא התחתנתי.
  פרט שנשמע משובש אבל המשמעות ברורה מההקשר: כתוב אותו עם "(לבדיקה)". לא להשמיט אותו.
- שיקוף שאיש הצוות אמר והלקוח אישר או לא תיקן (למשל "היא מכוונת לבית למגורים בעצם?" "כן") נחשב כמו שנאמר. כתוב אותו כעובדה, ואם הלקוח לא ענה בבירור הוסף "(לפי שיקוף של איש הצוות)".
- פרט שנאמר פעם אחת, באמצע משפט או בדרך אגב, חשוב בדיוק כמו פרט שנאמר בהרחבה.
- מספרים וסכומים: בדיוק כפי שנאמרו.
- עברית פשוטה ואנושית, כמו שאיש צוות מנוסה כותב לחבר שלו שנפגש מחר עם הלקוח. בלי מקפים ארוכים, בלי סימני הדגשה. נקודתי ופרקטי, בלי משפטי מילוי.
- אל תכתוב שורות מסוג "X לא עלה בשיחה". חלק שלא עלה: לא לכתוב אותו בכלל. רק אם השיחה נותקה לפני שהספיקו לדבר, כתוב שורה אחת שהשיחה נותקה.
- מבנה הסיכום (כל שורה מתחילה ב"- ", שורה קצרה לכל פרט; כותרת קצרה עם נקודתיים לפני כל חלק):
  מי הלקוח: גיל, עיסוק ומקום עבודה (למשל "חייל בן 21 בקבע"), מגורים, מצב משפחתי וילדים, בן/בת זוג: שם, גיל, עיסוק.
  מי מחליט ומה יכול לתקוע: מי עוד מעורב בהחלטה ומה העמדה שלו, התנגדויות, חששות ומה מרתיע (שלו ושל בן/בת הזוג), מה מנע ממנו עד היום.
  מה הוא מחפש: מגורים או השקעה, אזור, חדש או ישן, מחיר למשתכן / הגרלה (מתי), תקציב, מתי.
  מצב כלכלי: הכנסה (שלו ושל בן/בת הזוג), הוצאות וחיסכון חודשי, הון עצמי נוכחי ואיפה הוא יושב (עו"ש, פיקדון, קרן השתלמות, קופת גמל, מניות),
    נדל"ן קיים, משכנתא והלוואות, עזרה מהמשפחה, ניסיון קודם בהשקעות.
  מטרות: מה הוא רוצה להשיג, כמה הון הוא רוצה להגיע, תוך כמה זמן, ולמה עכשיו (מה השתנה).
  מה סוכם: החלטה, פגישה (מתי ומי מגיע), מה הובטח לו ומה הצעד הבא (תאריך ושעה).
  טיפ למוכר: שורה או שתיים על איך לגשת אליו בפגישה, רק אם זה עולה בבירור מהשיחה.
- לפני שאתה מחזיר תשובה: עבור שוב על כל התמלול מההתחלה ועד הסוף, וודא שכל פרט מהרשימה למעלה שהופיע בו (גם משובש, גם בשיקוף) נמצא בסיכום ובשדה facts.
- דגלים אדומים: כל מה שמנהל או מי שממשיך לטפל בלקוח חייב לדעת: התחייבויות שאיש הצוות נתן ללקוח (commitment), ציפיות לא
  ריאליות של הלקוח (unrealistic, למשל תשואה גבוהה מאוד, לוח זמנים לא אפשרי, הון לא מספיק למה שהוא רוצה), טעויות או הפרות
  של איש הצוות (compliance: הבטחת תשואה, ייעוץ השקעות, הצעת זום, מחיר שגוי), ונקודות שדורשות תשומת לב (attention),
  למשל בן/בת זוג שמתנגדים להשקעה.`;



// ---- score by the approved criteria (v1). The AI marks each criterion; the score is computed here, not by the AI:
// points earned / points that apply to this call's path, 0..100. done = full, partial = half, not_done = 0;
// na (not relevant to this call) is left out of both. v2: there is no "manager" mark; a criterion the AI skipped (after
// one retry) counts as not done.
// Talk share (F1) is measured from the transcript timing, never judged by the AI.
const RUBRIC = "v2";   // v2 (2026-11-19, Orel): the AI decides every criterion itself, no "manager" mark
type Crit = { id: string; sec: string; pts: number; path: "all" | "continue" | "warm" | "not_relevant"; text: string };
const CRIT: Crit[] = [
  { id: "A1", sec: "א", pts: 3, path: "all", text: "ביקש רשות לדבר וקבע מסגרת זמן (בערך 10 עד 15 דקות)" },
  { id: "A2", sec: "א", pts: 4, path: "all", text: "הכיר את הלקוח: גיל, עיסוק, מגורים, משפחה. done רק אם שאל על רובם" },
  { id: "A3", sec: "א", pts: 3, path: "all", text: "שאל 'איך הגעת אלינו' והציג את מיי סייד בקצרה" },
  { id: "B1", sec: "ב", pts: 3, path: "all", text: "שאל כמה זמן הלקוח מתעניין בנדל\"ן" },
  { id: "B2", sec: "ב", pts: 3, path: "all", text: "שאל מה מנע ממנו עד היום להיכנס לתחום" },
  { id: "B3", sec: "ב", pts: 3, path: "all", text: "שאל מה השתנה עכשיו" },
  { id: "B4", sec: "ב", pts: 3, path: "all", text: "שאל אם קיבל החלטה שהוא רוצה להיכנס להשקעות נדל\"ן" },
  { id: "B5", sec: "ב", pts: 5, path: "all", text: "שאל את שאלת החובה: כמה חשובות לו השקעות נדל\"ן / כמה הוא רואה את זה כחלק מהחיים שלו" },
  { id: "B6", sec: "ב", pts: 8, path: "all", text: "החלטה ברורה (ממשיכים / חימום / לא רלוונטי) שעקבית עם מה שהלקוח אמר, בלי לדחוף פגישה מלאכותית. רף הון מינימלי עוד לא נקבע: בודקים רק עקביות. אין מספיק ראיות: manager" },
  { id: "C1", sec: "ג", pts: 14, path: "continue", text: "מילא את טמפלט ההיתכנות: הכנסות, הוצאות וחיסכון, כסף נזיל ואיפה הוא, נדל\"ן קיים, התחייבויות, הון להשקעה ומקורו. partial אם חסרים חלק" },
  { id: "C2", sec: "ג", pts: 3, path: "continue", text: "כשהלקוח לא ידע איפה הכסף, שיקף לו אפשרויות (קרן השתלמות, קופת גמל, פיקדון). הלקוח ידע: na" },
  { id: "C3", sec: "ג", pts: 3, path: "continue", text: "בירר אם יש בן/בת זוג, ואם יש, סימן שמגיעים יחד לפגישה" },
  { id: "D1", sec: "ד", pts: 5, path: "continue", text: "הוציא מהלקוח את המטרה שלו (מה חשוב לו לקבל מהפגישה) במילים שלו" },
  { id: "D2", sec: "ד", pts: 5, path: "continue", text: "הסביר את שני חלקי הפגישה (איך מתנהל היום ואיפה לייעל; מטרות ותוכנית עבודה)" },
  { id: "D3", sec: "ד", pts: 5, path: "continue", text: "יצר יוקרה: המקום שמור למי שמתאים, השאלון הוא תנאי לפגישה" },
  { id: "E1", sec: "ה", pts: 4, path: "continue", text: "הציע שני מועדים פנויים מהיומן" },
  { id: "E2", sec: "ה", pts: 5, path: "continue", text: "הקריא גילוי נאות וקיבל 'מאשר' מפורש מהלקוח" },
  { id: "E4", sec: "ה", pts: 3, path: "continue", text: "שאלון לפני הפגישה, והבהיר שבלי שאלון אין פגישה" },
  { id: "W1", sec: "חימום", pts: 3, path: "warm", text: "הבין מה חסר ללקוח כדי להחליט" },
  { id: "W2", sec: "חימום", pts: 5, path: "warm", text: "שלח או הבטיח לשלוח תוכן: פרק פודקאסט או הקהילה בווטסאפ" },
  { id: "W3", sec: "חימום", pts: 7, path: "warm", text: "קבע שיחה חוזרת בתאריך ובשעה מדויקים (לא 'נדבר בהמשך')" },
  { id: "N1", sec: "לא רלוונטי", pts: 5, path: "not_relevant", text: "סיים בכבוד ובלי לקבוע פגישה מלאכותית" },
  { id: "N2", sec: "לא רלוונטי", pts: 5, path: "not_relevant", text: "הסיבה ללא רלוונטי נאמרה בבירור בשיחה" },
  { id: "F1", sec: "ו", pts: 5, path: "all", text: "הקשבה: איש הצוות מדבר עד 50% מזמן השיחה (נמדד מהתמלול)" },
  { id: "F2", sec: "ו", pts: 4, path: "all", text: "שאלות פתוחות, דיבור טבעי, בלי הקראה של טופס ובלי חיטוט" },
  { id: "F3", sec: "ו", pts: 4, path: "all", text: "טיפל בהתנגדויות ('צריך לחשוב', 'יקר', 'לא עכשיו'). לא עלו התנגדויות: na" },
  { id: "F4", sec: "ו", pts: 2, path: "all", text: "השתמש בתיעוד או בקשר מהעבר ('איך הולך לך עד כה?'). אין סימן לקשר קודם: na" },
];
const AI_CRIT = CRIT.filter((c) => c.id !== "F1");
const RUBRIC_TEXT = `קריטריונים לציון שיחת תיאום. סמן את כל ${AI_CRIT.length} הסעיפים, כל סעיף פעם אחת, אף סעיף לא חסר:
done = בוצע, partial = בוצע חלקית, not_done = לא בוצע, na = לא רלוונטי לשיחה הזו.
אתה מחליט לבד על כל סעיף לפי הכתוב בו. אין אפשרות להעביר החלטה למנהל.
סעיף של מסלול אחר מזה שבחרת ב-path: na. לכל done או partial: ציטוט קצר מהתמלול (quote) והזמן (at). ל-not_done: quote ריק.
תמלול חלקי או משובש: החלט לפי מה שכן נשמע. אם התוכן נשמע אבל המילים משובשות, done או partial לפי המשמעות. רק אם אין שום סימן שזה נאמר: not_done.
${AI_CRIT.map((c) => `- ${c.id} (${c.path === "all" ? "כל המסלולים" : c.path}): ${c.text}`).join("\n")}`;

function scoreOf(v: any, share: number | null) {
  const path = v.path;
  if (v.call_type !== "screening" || !["continue", "warm", "not_relevant"].includes(path)) return { score: null, detail: { rubric: RUBRIC, scorable: false, path: path ?? "none" } };
  const marks: any = Object.fromEntries((Array.isArray(v.criteria) ? v.criteria : []).filter((x: any) => x && x.id).map((x: any) => [x.id, x]));
  const f1 = share == null ? "na" : share <= 0.5 ? "done" : share <= 0.6 ? "partial" : "not_done";
  const items = CRIT.filter((c) => c.path === "all" || c.path === path).map((c) => {
    const m = c.id === "F1" ? { status: f1, quote: share == null ? "" : `${Math.round(share * 100)}% מזמן הדיבור`, at: "" } : (marks[c.id] ?? { status: "not_done", quote: "", at: "" });
    const st = ["done", "partial", "not_done", "na"].includes(m.status) ? m.status : "not_done";
    const got = st === "done" ? c.pts : st === "partial" ? c.pts / 2 : 0;
    return { id: c.id, st, pts: st === "na" || st === "manager" ? null : got, max: c.pts, q: String(m.quote ?? "").slice(0, 300), at: String(m.at ?? "").slice(0, 20) };
  });
  const counted = items.filter((x) => x.pts !== null), max = counted.reduce((t, x) => t + x.max, 0), got = counted.reduce((t, x) => t + (x.pts as number), 0);
  return { score: max > 0 ? Math.round((got / max) * 100) : null, detail: { rubric: RUBRIC, scorable: true, path, got, max, items } };
}

const TOOL = {   // the JSON shape the model must return (structured output)
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["rep_speaker", "conversation", "call_type", "path", "criteria", "summary", "outcome", "outcome_reason", "facts", "next_step", "objections", "red_flags", "transcript_quality"],
    properties: {
      rep_speaker: { type: "string", description: "תווית הדובר שהוא איש הצוות של מיי סייד (למשל Speaker0)" },
      conversation: { type: "boolean", description: "האם התקיימה שיחה של ממש עם הלקוח (לא תא קולי / ניתוק / מספר שגוי)" },
      call_type: { type: "string", enum: ["screening", "other"],
        description: "screening = שיחת תיאום וסינון עם ליד (היכרות, סינון, קביעת פגישה / חימום / לא רלוונטי). other = כל שיחה אחרת: תפעול, אישור פגישה שכבר נקבעה, שאלון, לקוח קיים, ספק, שיחה בלי שיחה של ממש" },
      path: { type: "string", enum: ["continue", "warm", "not_relevant", "none"],
        description: "החלטת איש הצוות בשיחת התיאום: continue = ממשיכים (החליט להשקיע ונשמע מתאים, גם אם המועד עוד לא נסגר); warm = חימום; not_relevant = לא רלוונטי; none = לא שיחת תיאום או שלא הגיעו להחלטה" },
      criteria: { type: "array", description: "סימון לכל אחד מסעיפי הקריטריונים, פעם אחת לכל סעיף, לפי הסדר",
        items: { type: "object", additionalProperties: false, required: ["id", "status", "quote", "at"],
          properties: { id: { type: "string", enum: AI_CRIT.map((c) => c.id) }, status: { type: "string", enum: ["done", "partial", "not_done", "na"] },
                        quote: { type: "string" }, at: { type: "string" } } } },
      summary: { type: "string", description: "ההערה לכרטיס הלקוח לפי המבנה שבהנחיות: כל פרט שנאמר, שורה קצרה לכל פרט שמתחילה ב'- ', עם כותרות קצרות לחלקים. בלי הדגלים האדומים (הם בשדה נפרד). לשיחה בלי שיחה של ממש: שורה אחת שמתארת מה קרה." },
      outcome: { type: "string", enum: ["booked", "continue", "warm", "not_relevant", "callback", "no_conversation", "other"],
        description: "booked=נקבעה פגישה; continue=הוחלט להמשיך אך מועד עוד לא נסגר; warm=חימום; not_relevant=לא רלוונטי; callback=ביקש לחזור אליו בלי החלטה; no_conversation=לא התקיימה שיחה; other=שיחה אחרת (שירות, תפעול, לקוח קיים)" },
      outcome_reason: { type: "string", description: "בלא רלוונטי / חימום: הסיבה כפי שעלתה בשיחה. אחרת ריק." },
      facts: {
        type: "object", additionalProperties: false,
        description: "רק פרטים שנאמרו במפורש. מה שלא נאמר: מחרוזת ריקה.",
        required: ["age", "occupation", "residence", "family", "spouse", "decision_makers", "blockers", "looking_for", "income", "expenses_savings", "liquid_money", "existing_property", "liabilities", "equity_to_invest", "equity_source", "source_of_lead", "client_goal"],
        properties: {
          age: { type: "string" }, occupation: { type: "string" }, residence: { type: "string" }, family: { type: "string", description: "מצב משפחתי וילדים" },
          spouse: { type: "string", description: "בן/בת הזוג: שם, גיל, עיסוק, ומה העמדה שלו/ה לגבי השקעה" },
          decision_makers: { type: "string", description: "מי עוד מעורב בהחלטה (בן/בת זוג, הורים, שותף) ומה הוא רוצה" },
          blockers: { type: "string", description: "מה יכול לתקוע את העסקה: התנגדויות, חששות, מה מרתיע אותו או את בן/בת הזוג" },
          looking_for: { type: "string", description: "מגורים או השקעה, אזור, חדש או ישן, מחיר למשתכן, תקציב, מתי" },
          income: { type: "string" }, expenses_savings: { type: "string" }, liquid_money: { type: "string" },
          existing_property: { type: "string" }, liabilities: { type: "string" }, equity_to_invest: { type: "string" },
          equity_source: { type: "string" }, source_of_lead: { type: "string" }, client_goal: { type: "string" },
        },
      },
      next_step: { type: "object", additionalProperties: false, required: ["text", "when"],
        properties: { text: { type: "string" }, when: { type: "string", description: "תאריך/שעה כפי שנאמרו, או ריק" } } },
      objections: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "handled", "quote"],
        properties: { text: { type: "string" }, handled: { type: "string", enum: ["yes", "partly", "no"] }, quote: { type: "string" } } } },
      red_flags: { type: "array", description: "דגלים אדומים ונקודות לתשומת לב, רק עם ציטוט. commitment = התחייבות או הבטחה שאיש הצוות נתן ללקוח (מה, עד מתי); unrealistic = ציפייה לא ריאלית של הלקוח; compliance = הבטחת תשואה / ייעוץ השקעות / הצעת זום / מחיר או פיקדון שגויים / פגישה ללקוח שאמר שאין לו רצון או יכולת; attention = כל דבר אחר שחייבים לשים לב אליו. אין: מערך ריק.",
        items: { type: "object", additionalProperties: false, required: ["kind", "text", "quote", "at"], properties: { kind: { type: "string", enum: ["commitment", "unrealistic", "compliance", "attention"] }, text: { type: "string" }, quote: { type: "string" }, at: { type: "string", description: "זמן בשיחה, או ריק" } } } },
      transcript_quality: { type: "string", enum: ["good", "partial", "poor"] },
    },
  },
};

const KIND: Record<string, string> = { commitment: "התחייבות שניתנה ללקוח", unrealistic: "ציפייה לא ריאלית", compliance: "דגל אדום", attention: "לתשומת לב" };
// the note = the brief + the red flags (each with its kind), so whoever picks up the client sees them at once
function noteText(v: any) {
  const sum = String(v.summary ?? "").trim();
  const f = (Array.isArray(v.red_flags) ? v.red_flags : []).filter((x: any) => x && x.text).map((x: any) => `- ${KIND[x.kind] ?? "דגל אדום"}: ${String(x.text).trim()}`);
  return f.length && sum ? `${sum}\nדגלים ונקודות לתשומת לב:\n${f.join("\n")}` : sum;
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
type Line = { text?: string; speaker?: string; startTime?: number; endTime?: number };

function transcriptText(t: Line[]) {
  return linesText(t).slice(0, 120_000);
}
function linesText(t: Line[]) {
  return t.filter((x) => x && typeof x.text === "string" && x.text.trim())
    .map((x) => `[${mmss(Number(x.startTime) || 0)}] ${String(x.speaker ?? "?").slice(0, 20)}: ${x.text!.trim()}`).join("\n");
}
// a conversation cut off and called back (same client, same rep, within 45 minutes; ca_next sends the earlier legs as
// c.prev): all legs go to the AI together, as one conversation (Orel 2026-11-29)
const legs = (c: any): any[] => (Array.isArray(c.prev) ? c.prev : []).filter((p: any) => p && Array.isArray(p.transcript) && p.transcript.length);
const ilTime = (at: string) => new Date(at).toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" });
function conversationText(c: any, lines: Line[]) {
  const prev = legs(c);
  if (!prev.length) return transcriptText(lines);
  const all = [...prev, { at: c.at, duration: c.duration, transcript: lines }];
  return all.map((p, i) => `--- חלק ${i + 1} מתוך ${all.length} (${p.at ? ilTime(p.at) : ""}, ${mmss(p.duration || 0)} דקות) ---\n${linesText(p.transcript)}`)
    .join("\n\n").slice(0, 120_000);
}
function repShare(t: Line[], rep: string) {
  let me = 0, all = 0;
  for (const x of t) { const d = Math.max(0, (Number(x.endTime) || 0) - (Number(x.startTime) || 0)); all += d; if (x.speaker === rep) me += d; }
  return all > 0 ? Math.round((me / all) * 1000) / 1000 : null;
}

async function review(key: string, c: any) {
  const first = await reviewOnce(key, c, "");
  if (first.v.call_type !== "screening") return first;
  const got = new Set((Array.isArray(first.v.criteria) ? first.v.criteria : []).map((x: any) => x?.id));
  const miss = AI_CRIT.filter((x) => !got.has(x.id)).map((x) => x.id);
  if (!miss.length) return first;
  // one retry: the answer must mark every criterion (a skipped one would count as not done)
  const again = await reviewOnce(key, c, `\n\nחשוב: בתשובה הקודמת חסרו הסעיפים ${miss.join(", ")}. סמן את כל הסעיפים.`).catch(() => null);
  if (!again) return first;
  return { ...again, usage: { in: first.usage.in + again.usage.in, out: first.usage.out + again.usage.out, calls: 2 } };
}

async function reviewOnce(key: string, c: any, extra: string) {
  const team = TEAM[c.persona] ?? { name: c.rep_name ?? "איש צוות", role: "" };
  const lines: Line[] = Array.isArray(c.transcript) ? c.transcript : [];
  const user = `פרטי השיחה:
- איש הצוות: ${team.name}${team.role ? `, ${team.role}` : ""}
- כיוון: ${c.direction === "in" ? "שיחה נכנסת" : c.direction === "out" ? "שיחה יוצאת" : "לא ידוע"}
- משך: ${mmss(c.duration || 0)} דקות
- הלקוח במערכת: ${c.lead_name ? c.lead_name : "לא זוהה לקוח לפי מספר הטלפון"}${legs(c).length ? `
- השיחה נותקה וחודשה: זה תמלול של כל ${legs(c).length + 1} החלקים. סכם, נתח וציין אותם כשיחה אחת (הסיכום מחליף את הסיכומים של החלקים הקודמים). תוויות הדוברים יכולות להתחלף בין החלקים: זהה את איש הצוות לפי התוכן. rep_speaker = התווית שלו בחלק האחרון.` : ""}

התמלול (זמן, דובר, טקסט):
${conversationText(c, lines)}

${RUBRIC_TEXT}

נתח את השיחה והחזר את התוצאה לפי המבנה המבוקש. שיחה שאינה שיחת תיאום (call_type other): כל הסעיפים na.${extra}`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 16000, fallbacks: "default", system: SYSTEM,
      output_config: { effort: "high", format: { type: "json_schema", schema: TOOL.input_schema } },
      messages: [{ role: "user", content: user }],
    }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`anthropic ${r.status} ${out?.error?.type ?? ""} ${String(out?.error?.message ?? "").slice(0, 160)}`.trim());
  if (out?.stop_reason === "refusal" || out?.stop_reason === "max_tokens") throw new Error("stop " + out.stop_reason);
  const txt = (out?.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  let v: any; try { v = JSON.parse(txt); } catch { throw new Error("bad json output"); }
  // talk share from the last leg only (speaker labels are per leg); token usage kept so the real cost per call is known
  const u = out?.usage ?? {};
  return { v, share: typeof v.rep_speaker === "string" ? repShare(lines, v.rep_speaker) : null, model: String(out?.model ?? MODEL),
           usage: { in: Number(u.input_tokens) || 0, out: Number(u.output_tokens) || 0 } };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("ca_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  if (!key) return json(503, { error: "not_configured" });

  let body: any = {};
  try { body = await req.json(); } catch { /* empty body = scheduled run */ }
  const n = Math.min(Math.max(Number(body?.n) || PER_RUN, 1), 10);
  const dry = body?.dry === true;   // pilot: analyze and return the result, store nothing and write no note
  const since = typeof body?.since === "string" && /^\d{4}-\d\d-\d\d/.test(body.since) ? body.since : SINCE;

  const rescore = body?.rescore === true;   // score calls analyzed before the criteria existed (no new note, summary kept)
  const { data: calls0, error } = rescore ? await db.rpc("ca_rescore_next", { p_n: n, p_rubric: RUBRIC }) : await db.rpc("ca_next", { p_since: since, p_n: n });
  if (error) return json(500, { error: "queue", msg: error.message });
  let calls: any[] = (calls0 ?? []).map((c: any) => ({ ...c, _re: rescore }));
  // a quiet scheduled run also re-scores up to 2 older calls by the current criteria (v2), until none are left
  if (!rescore && !dry && calls.length < 2) {
    const { data: re } = await db.rpc("ca_rescore_next", { p_n: 2 - calls.length, p_rubric: RUBRIC });
    calls = calls.concat((re ?? []).map((c: any) => ({ ...c, _re: true })));
  }
  const done = await Promise.all(calls.map(async (c: any) => {
    const rescore = c._re === true;
    const id = { call_id: c.call_id, cdr_type: c.cdr_type };
    try {
      const { v, share, model, usage } = await review(key, c);
      // what this call cost (claude-opus-5-5: $4 / 1M input, $20 / 1M output tokens, thinking billed as output)
      const cost = { ...usage, usd: Math.round(((usage.in * 4 + usage.out * 20) / 1e6) * 10000) / 10000 };
      const merged = legs(c).map((p: any) => ({ call_id: p.call_id, cdr_type: p.cdr_type }));
      const talk = v.conversation !== false && v.outcome !== "no_conversation";
      const sc = talk ? scoreOf(v, share) : { score: null, detail: { rubric: RUBRIC, scorable: false, path: "none" } };
      if (dry) return { ...id, ok: true, dry: true, lead: c.lead_name ?? null, persona: c.persona, duration: c.duration, share, score: sc.score, review: v, score_detail: sc.detail, cost, merged };
      const p = rescore
        ? { ...id, status: "done", rubric: RUBRIC, score: sc.score ?? "-", model,
            result: { ...(c.result ?? {}), score_detail: sc.detail, path: v.path, call_type: v.call_type, red_flags: v.red_flags } }
        : { ...id, status: talk ? "done" : "skipped", summary: noteText(v), outcome: v.outcome, merged,
            rep_share: share, model, rubric: RUBRIC, score: sc.score ?? "",
            result: { facts: v.facts, next_step: v.next_step, objections: v.objections, red_flags: v.red_flags,
                      outcome_reason: v.outcome_reason ?? "", rep_speaker: v.rep_speaker, quality: v.transcript_quality,
                      path: v.path, call_type: v.call_type, score_detail: sc.detail, cost, merged } };
      const { data, error: e2 } = await db.rpc("ca_save", { p });
      if (e2) throw new Error("save " + e2.message);
      return { ...id, ok: true, outcome: v.outcome, score: sc.score, note: data?.note ?? false };
    } catch (err) {
      if (dry) return { ...id, ok: false, error: String(err).slice(0, 200) };
      if (!rescore) await db.rpc("ca_save", { p: { ...id, status: "error", error: String(err).slice(0, 300) } });
      else await db.rpc("ca_save", { p: { ...id, status: "done", rubric: RUBRIC } });   // keep the old score, never loop on one call
      return { ...id, ok: false, error: String(err).slice(0, 120) };
    }
  }));
  console.log(JSON.stringify({ run: done.length, ok: done.filter((x) => x.ok).length }));
  return json(200, { done });
});
