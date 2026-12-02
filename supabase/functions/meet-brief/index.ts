// Pre-meeting brief for Mor / Snir (Supabase Edge Function, Deno). 0148. Orel 2026-11-27, agent 1.
//
// Hard rules:
//   1. Reads ONE waiting brief at a time from the database (mb_next: the client's questionnaire, notes incl. the AI call
//      summaries, WhatsApp log and meetings) and writes the result back (mb_save). Nothing is sent to the client, nothing is
//      written to Fireberry or to the client's notes. The only message is the seller's "התדריך מוכן" notification (in mb_save,
//      only while mb_cfg.on_ is true).
//   2. The AI writes only from that data. Anything not in the data is listed as "לברר בפגישה", never guessed.
//   3. The business-plan numbers are computed HERE with the same math as the client card (web/live/q-fillout.js foPlan),
//      not by the AI. tests/meet-brief/plan-parity.cjs checks both give the same numbers.
//   4. Who may call it: pg_net from the database / the 5-minute schedule with x-sync-secret = vault 'mb_cron_secret'
//      (checked in the database). Deploy with "Verify JWT" OFF; the secret check replaces it.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ---------------------------------------------------------------- business plan (copy of foPlan, q-fillout.js, 2026-11-26)
const FOP = { rate: .05, years: 25, dti: .35, other: .035, yld: { cash: .038, equity: .028, home: .033 } as Record<string, number> };
const FO_EQ: Record<string, number[]> = { u100: [0, 70000, 100000], "100_250": [100000, 175000, 250000], "250_500": [250000, 375000, 500000], "500_1m": [500000, 750000, 1000000], "1mp": [1000000, 1200000, 1500000] };
const FO_HI: Record<string, number[]> = { u10: [7000, 8000, 10000], "10_15": [10000, 12500, 15000], "15_25": [15000, 20000, 25000], "25_40": [25000, 32000, 40000], "40p": [40000, 45000, 55000] };
const FO_LO: Record<string, number[]> = { none: [0, 0, 0], u2: [0, 1000, 2000], "2_5": [2000, 3500, 5000], "5p": [5000, 6000, 8000] };
export const fmt = (n: number) => "₪" + Math.round(n).toLocaleString("he-IL");
type Q = { k: string; q: string; t?: string; o?: [string, string][] };
export function foAns(q: Q, v: unknown): string {
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "—";
  if (q.t === "short" || q.t === "text" || q.t === "num") return String(v);
  return ([] as unknown[]).concat(v).map((x) => ((q.o || []).find((y) => y[0] === x) || [x, x])[1]).join(", ");
}
function foTax(P: number, add: boolean) {
  const B = add ? [[6055070, .08], [Infinity, .1]] : [[1978745, 0], [2347040, .035], [6055070, .05], [20183565, .08], [Infinity, .1]];
  let t = 0, lo = 0; for (const [hi, r] of B) { if (P > lo) t += (Math.min(P, hi) - lo) * r; lo = hi; } return Math.round(t);
}
function foCap(E: number, I: number, O: number, add: boolean) {
  const ltv = add ? .5 : .75, r = FOP.rate / 12, n = FOP.years * 12, ann = (1 - Math.pow(1 + r, -n)) / r;
  const need = (P: number) => P * (1 - ltv) + foTax(P, add) + P * FOP.other;
  let lo = 0, hi = 3e7; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (need(m) <= E) lo = m; else hi = m; } const capE = lo;
  const maxPay = Math.max(0, I * FOP.dti - O), capI = maxPay * ann / ltv;
  return { P: Math.max(0, Math.floor(Math.min(capE, capI) / 10000) * 10000), capE, capI, maxPay, ltv, ann };
}
// deno-lint-ignore no-explicit-any
export function foPlan(a: any, QS: Q[]) {
  const lbl = (k: string) => { const x = QS.find((y) => y.k === k); return x ? foAns(x, a[k]) : String(a[k] || ""); };
  const miss: string[] = [], eq = FO_EQ[a.equity_r], hi = FO_HI[a.hh_income], lo = FO_LO[a.loans];
  if (!eq) miss.push("הון עצמי"); if (!hi) miss.push("הכנסה חודשית"); if (!lo) miss.push("הלוואות קיימות"); if (a.apts_r == null || a.apts_r === "") miss.push("כמה דירות בבעלות");
  const apts = a.apts_r === "3p" ? 3 : +a.apts_r || 0, add = apts >= 1, ltv = add ? .5 : .75, goal = a.goal;
  const flags: string[] = [], src: string[] = [];
  if (!eq || !hi) {
    flags.push("חסרות תשובות ל: " + miss.join(", ") + ". אי אפשר לחשב כוח קנייה בלי הון והכנסה, לברר בפגישה");
    return { ok: false, miss, flags, src };
  }
  const O = lo || [0, 0, 0], c = foCap(eq[1], hi[1], O[1], add), cLo = foCap(eq[0], hi[0], O[2], add), cHi = foCap(eq[2], hi[2], O[0], add);
  const P = c.P, M = Math.round(P * ltv), r = FOP.rate / 12, pay = M ? Math.round(M * r / (1 - Math.pow(1 + r, -FOP.years * 12))) : 0;
  const y = FOP.yld[goal] || .033, rent = Math.round(P * y / 12), cf = rent - pay, tax = foTax(P, add), other = Math.round(P * FOP.other);
  const limit = c.capI < c.capE ? "יכולת ההחזר החודשי (הכנסה פחות הלוואות)" : "ההון העצמי";
  const strat = goal === "cash" ? "דירה מניבה (יד 2) עם תשואה גבוהה מהממוצע בעיר עם ביקוש לשכירות"
    : goal === "equity" ? "עסקה שמשביחה הון: פריסייל עם תשלומים מדורגים או התחדשות עירונית"
    : goal === "home" ? "השקעה שבונה הון לקראת בית מגורים בעתיד, בלי לנעול את כל ההון לטווח ארוך" : "שילוב: דירה מניבה עכשיו, ובהמשך פריסייל שמשביח";
  src.push(`הון עצמי: ענה "${lbl("equity_r")}", חושב לפי ${fmt(eq[1])}`);
  src.push(`הכנסה נטו: ענה "${lbl("hh_income")}", חושב לפי ${fmt(hi[1])}`);
  src.push(lo ? `הלוואות קיימות: ענה "${lbl("loans")}", חושב לפי ${fmt(O[1])} בחודש` : "הלוואות קיימות: לא ענה, חושב כאילו אין (לברר!)");
  src.push(`דירות בבעלות: ${a.apts_r == null || a.apts_r === "" ? "לא ענה, חושב כדירה יחידה" : lbl("apts_r") + (add ? ", לכן הקנייה היא דירה נוספת: מימון עד 50% ומס רכישה 8%" : ", לכן דירה יחידה: מימון עד 75% ופטור ממס רכישה עד 1,978,745 ₪")}`);
  src.push(`הנחות: ריבית ${(FOP.rate * 100).toFixed(1)}% ל-${FOP.years} שנה, החזר עד ${Math.round(FOP.dti * 100)}% מההכנסה נטו פחות הלוואות קיימות (עד ${fmt(c.maxPay)} בחודש), עלויות נלוות ${(FOP.other * 100).toFixed(1)}% (עו"ד, שמאי, תיווך, יועץ משכנתא), תשואה ברוטו ${(y * 100).toFixed(1)}% (ממוצע, לא נכס מסוים)`);
  if (miss.length) flags.push("חסרות תשובות ל: " + miss.join(", ") + ". החישוב משוער יותר, לברר בפגישה");
  if (a.checks3 === "yes") flags.push("ענה שחזרו לו צ'קים או הוראות קבע ב-3 השנים האחרונות: הבנק עלול לסרב או להקטין משכנתא. לבדוק עם שורש לפני שמציגים עסקה");
  if (a.checks3 === "unsure") flags.push("לא בטוח אם חזרו לו צ'קים: לבקש דוח נתוני אשראי לפני הפגישה עם שורש");
  if (add) flags.push(`דירה נוספת: מס רכישה 8% (${fmt(tax)} על ${fmt(P)}) ומימון עד 50%. אם ימכור את הדירה הקיימת תוך 18 חודשים (24 בדירה מקבלן), ייתכן שזו "דירה חלופית" עם מס נמוך בהרבה`);
  if (c.capI < c.capE) flags.push(`ההון מספיק לכ-${fmt(Math.floor(c.capE / 10000) * 10000)}, אבל יכולת ההחזר מגבילה ל-${fmt(P)}: לבדוק עם שורש הכנסה מדויקת והלוואות שאפשר לסגור`);
  if (a.loans === "5p") flags.push("מחזיר מעל 5,000 ₪ בחודש על הלוואות: לברר סכום מדויק, זה משנה את כוח הקנייה הכי הרבה");
  if (a.left === "0" || a.left === "u2") flags.push("נשאר לו מעט בסוף החודש: לבנות כרית ביטחון לפני שנכנסים לתזרים שלילי");
  if (a.work2 === "self" || a.work2 === "both") flags.push("עצמאי: הבנק בדרך כלל מבקש שומות ודוחות של השנתיים האחרונות, להכין מראש");
  if (goal === "home") flags.push('המטרה שלו "לקנות בעתיד בית מגורים": לברר מתי, כי זה משפיע על מס רכישה, מימון ואורך ההשקעה');
  if (cf < 0) flags.push(`תזרים שלילי של כ-${fmt(-cf)} בחודש לפי התשואה הממוצעת: להראות עסקה עם תשואה גבוהה יותר או להקטין משכנתא`);
  if (a.decide === "partner_out" || a.decide === "family") flags.push("ההחלטה משותפת והשותף לא מגיע: לנסות להביא גם אותו לפגישה");
  return { ok: true, P, M, ltv, pay, rent, cf, taxAmt: tax, otherAmt: other, limit, strat, flags, y, src, E: eq[1], eqLbl: lbl("equity_r"),
    range: [cLo.P, cHi.P], need: Math.round(P * (1 - ltv)) + tax + other, add, miss };
}
// deno-lint-ignore no-explicit-any
const isFo = (a: any) => a && typeof a === "object" && ("fo_name" in a || "proud" in a || "equity_r" in a || "hh_income" in a);

// ---------------------------------------------------------------- the AI
const MEET: Record<string, string> = {
  "301": `פגישה ראשונה במשרד (פגישת אפיון/ייעוץ) עם מור או שון. המטרה: להכיר את הלקוח לעומק (מצב כלכלי, מטרה, למה עכשיו, חששות),
לבנות איתו אופניים / רכב / מטוס עם המספרים שלו, ובסוף לסכם איתו מטרה, תוכנית וקריטריונים לעסקה. מסלול "מתקדמים": חתימה על הסכם הליווי
ותשלום המקדמה (5,770 ₪ + מע"מ) וקביעת פגישת תכנון פיננסי עם שניר. אחרת: פולואפ עם תאריך מדויק.`,
  "307": `פגישה שנייה: תכנון פיננסי עם שניר. הלקוח כבר שילם מקדמה על הסכם הליווי. המטרה: מיפוי פיננסי מדויק, הון עצמי זמין בפועל
ויכולת מימון, בחירת מסלול (יד 1 / יד 2) עם המספרים, וצעד הבא מעשי עם תאריך (סיור/מאץ' עם מארק, בקשת רכישה, שורש למשכנתא).`,
  "302": `פגישת המשך (פולואפ) עם לקוח שכבר היה בפגישה ראשונה. המטרה: לחזור למה שנשאר פתוח בפעם הקודמת (שאלות, התלבטויות, בן/בת זוג),
לענות על זה בכנות, ולסגור צעד הבא ברור: כניסה לליווי או תאריך מדויק להמשך.`,
  "305": `פגישה בזום עם הלקוח. אותן מטרות כמו בפגישה פנים מול פנים לפי השלב שלו (לפני ליווי: אפיון והיכרות; אחרי חתימה: תכנון והמשך),
עם תשומת לב לכך שקשה יותר לקרוא את הלקוח במסך: לשאול יותר ולוודא הבנה.`,
  gen: `פגישה עם הלקוח. סוג הפגישה לא מוגדר במערכת: היעזר בנושא הפגישה ובשלב של הלקוח (חתם על ליווי או לא, מה קרה עד עכשיו)
כדי להבין את מטרת הפגישה, וכתוב את התדריך בהתאם. אל תניח שזו פגישה ראשונה אם הנתונים מראים אחרת.`,
};
const SYSTEM = `אתה מכין תדריך קצר לפני פגישה לאנשי המכירות של מיי סייד, חברה לליווי משקיעי נדל"ן בישראל (משרד: דוד סחרוב 3, ראשון לציון).
תהליך: ליד ← שיחת תיאום עם תמרה ← פגישה ראשונה עם מור ← כניסה לליווי (מקדמה 5,770 ₪ + מע"מ) ← פגישת תכנון פיננסי עם שניר ← רכישת דירה.
מחירים: ליווי מלא 29,770 ₪ + מע"מ (כולל המקדמה), תיווך 2% או מינימום 22,000 ₪ + מע"מ. הפגישה הראשונה בחינם.
התדריך נקרא בדקה אחת לפני הפגישה, ומטרתו שאיש הצוות ייכנס לפגישה כשהוא כבר מכיר את הלקוח ולא שואל מחדש מה שכבר ידוע.

כללים מחייבים:
- כתוב רק מה שמופיע בנתונים שתקבל (שאלון, תוכנית עסקית, הערות וסיכומי שיחות, וואטסאפ, פגישות קודמות). אסור להמציא, להשלים או לנחש.
  פרט שלא מופיע: אל תכתוב אותו כעובדה, הוסף אותו ל-questions (מה לברר בפגישה).
- כשמשהו מגיע מסיכום AI של שיחה או מהשאלון, הוא מה שהלקוח אמר, לא עובדה מאומתת. מספרים: בדיוק כפי שהם בנתונים, עם המקור.
- המספרים של התוכנית העסקית מחושבים אוטומטית מהשאלון והם הערכה בלבד. אל תשנה אותם ואל תחשב מספרים חדשים.
- אסור להבטיח תשואה, רווח או אישור משכנתא, ואסור לייעץ השקעות. הפתיח וההתנגדויות בגובה העיניים, בלי לחץ ובלי מניפולציה.
- התנגדויות: רק כאלה שיש להן סימן בנתונים (משהו שהלקוח אמר, שאל או ענה). לכל אחת כתוב על מה היא מבוססת ותשובה קצרה, כנה ואנושית.
  אין סימנים להתנגדויות: רשימה ריקה.
- עברית פשוטה, משפטים קצרים, בלי מקפים ארוכים ובלי סימני הדגשה. פנה לאיש הצוות בשמו כשמתאים.
- אם יש מעט מאוד מידע, כתוב תדריך קצר ושים את מה שחסר ב-missing וב-questions. אל תמלא חלל.`;

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["headline", "who", "goal", "money", "so_far", "opening", "questions", "objections", "watch", "missing"],
  properties: {
    headline: { type: "string", description: "משפט אחד: מי הלקוח ומה הכי חשוב לדעת לפני הפגישה" },
    who: { type: "array", items: { type: "string" }, description: "2 עד 5 שורות: גיל, עיסוק, משפחה, מגורים, איך הגיע אלינו" },
    goal: { type: "string", description: "מה הלקוח רוצה להשיג, במילים שלו ככל שאפשר, ולמה עכשיו. לא ידוע: ריק" },
    money: { type: "array", items: { type: "string" }, description: "המספרים החשובים מהשאלון ומהשיחות, כל אחד עם המקור" },
    so_far: { type: "array", items: { type: "string" }, description: "מה קרה עד עכשיו לפי הסדר: שיחות, וואטסאפ, פגישות, מה סוכם ומה הובטח לו" },
    opening: { type: "string", description: "הצעה לפתיחת הפגישה: 2 עד 3 משפטים שמתחברים למשהו אישי שהלקוח אמר" },
    questions: { type: "array", items: { type: "string" }, description: "3 עד 6 שאלות לשאול בפגישה, קודם מה שחסר" },
    objections: { type: "array", items: { type: "object", additionalProperties: false, required: ["obj", "why", "answer"],
      properties: { obj: { type: "string" }, why: { type: "string", description: "על מה זה מבוסס בנתונים" }, answer: { type: "string" } } } },
    watch: { type: "array", items: { type: "string" }, description: "לשים לב: דגלים, התחייבויות שניתנו לו, בן/בת זוג שלא מגיע/ה, צ'קים חוזרים וכו'" },
    missing: { type: "array", items: { type: "string" }, description: "איזה מידע אין בכלל (למשל: לא מילא שאלון, אין סיכום שיחה)" },
  },
};

async function claude(key: string, user: string) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 16000, fallbacks: "default", system: SYSTEM,
      output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: user }],
    }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`anthropic ${r.status} ${out?.error?.type ?? ""} ${String(out?.error?.message ?? "").slice(0, 160)}`.trim());
  if (out?.stop_reason === "refusal" || out?.stop_reason === "max_tokens") throw new Error("stop " + out.stop_reason);
  const txt = (out?.content ?? []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
  try { return { v: JSON.parse(txt), model: String(out?.model ?? MODEL), usage: out?.usage ?? null }; } catch { throw new Error("bad json output"); }
}

const ST: Record<string, string> = { "3": "נקבעה", "9": "הגיע וחתם", "10": "הגיע, פולואפ", "8": "הגיע", "1": "התקיימה", "2": "בוטלה", "11": "לא הגיע / נדחתה" };
const TN: Record<string, string> = { "301": "פגישה ראשונה", "307": "פגישת תכנון פיננסי", "302": "פגישת המשך", "305": "פגישת זום", gen: "פגישה" };
const il = (t: string | null) => { if (!t) return ""; const d = new Date(t); return isNaN(+d) ? String(t) : d.toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "2-digit", hour: "2-digit", minute: "2-digit" }); };

const OLDQ: Q[] = [{ k: "decide", q: "מי מקבל/ת איתך את ההחלטה?", t: "one", o: [["me", "רק אני"], ["partner_in", "אני ובן/בת הזוג, והוא/היא יגיע/ו לפגישה"], ["partner_out", "אני ובן/בת הזוג, בלי להגיע לפגישה"], ["family", "אני והמשפחה"]] }];
// deno-lint-ignore no-explicit-any
export function buildPrompt(j: any) {
  const L = j.lead || {}, qs: Q[] = Array.isArray(j.qs) ? j.qs : [], a = j.q && j.q.a && typeof j.q.a === "object" ? j.q.a : null;
  const out: string[] = [];
  // a meeting of another / no type: the general text + its subject (an on-demand brief with no meeting: guess by stage, as before)
  const at = j.atype && MEET[j.atype] ? j.atype : j.meet_at ? "gen" : (L.signed ? "307" : "301");
  out.push(`הפגישה: ${TN[at] ?? "פגישה"}${j.meet_at ? " ב-" + il(j.meet_at) : " (אין פגישה קבועה במערכת, התדריך לפי בקשה)"}${j.owner_name ? `, עם ${j.owner_name}` : ""}.`);
  if (j.subj) out.push(`נושא הפגישה ביומן: ${String(j.subj).slice(0, 200)}`);
  out.push(MEET[at]);
  out.push(`\nהלקוח: ${L.name || "לא ידוע"}. סטטוס במערכת: ${L.stage || "—"}. מקור: ${L.source || "—"}. מוכר: ${L.rep || "—"}, מתאמת: ${L.coord || "—"}.${L.signed ? " חתם על הסכם ליווי." : ""}`);
  const det = [["מטרה בכרטיס", L.goal], ["מצב משפחתי", L.family], ["עיסוק", L.job], ["כתובת", L.address], ["תאריך לידה", L.birth]].filter(([, v]) => v);
  if (det.length) out.push("פרטים בכרטיס: " + det.map(([k, v]) => `${k}: ${v}`).join(" | "));
  let plan: any = null;
  if (a) {
    const lines: string[] = [], known = new Set<string>();
    for (const q of qs) { known.add(q.k); const s = foAns(q, a[q.k]); if (s !== "—") lines.push(`- ${q.q}: ${s}`); }
    // a question removed from the form since: its Hebrew text + answer from the earlier lists (as the card does, foOldQ)
    const more: Q[] = (Array.isArray(j.qs_more) ? j.qs_more : []).concat(OLDQ);
    for (const [k, v] of Object.entries(a)) {
      if (known.has(k) || v === "" || v == null || (Array.isArray(v) && !v.length)) continue;
      const oq = more.find((x) => x && x.k === k);
      lines.push(oq ? `- ${oq.q}: ${foAns(oq, v)}` : `- ${k}: ${([] as unknown[]).concat(v).join(", ")}`);
    }
    out.push(`\nתשובות הלקוח לשאלון (מולא ${j.q.at || ""}):\n${lines.join("\n") || "(ריק)"}`);
    if (isFo(a)) {
      plan = foPlan(a, qs);
      if (plan.ok) out.push(`\nתוכנית עסקית ראשונית (חושבה אוטומטית מהשאלון, הערכה בלבד):
- כוח קנייה משוער ${fmt(plan.P)} (טווח לפי התשובות ${fmt(plan.range[0])} עד ${fmt(plan.range[1])}), מוגבל בעיקר לפי ${plan.limit}
- משכנתא ${fmt(plan.M)} (${Math.round(plan.ltv * 100)}% מימון), החזר משוער ${fmt(plan.pay)} בחודש; שכירות משוערת ${fmt(plan.rent)}; תזרים ${plan.cf < 0 ? "-" : ""}${fmt(Math.abs(plan.cf))} בחודש
- הון נדרש לעסקה ${fmt(plan.need)} (מס רכישה ${fmt(plan.taxAmt)}, עלויות נלוות ${fmt(plan.otherAmt)})
- כיוון: ${plan.strat}
- על מה מבוסס: ${plan.src.join(" | ")}`);
      if (plan.flags.length) out.push(`לשים לב לפי השאלון:\n${plan.flags.map((f: string) => "- " + f).join("\n")}`);
    }
  } else out.push("\nשאלון: הלקוח לא מילא.");
  if (L.flight && typeof L.flight === "object") out.push(`\nאופניים/רכב/מטוס שכבר נבנו לו (נתונים גולמיים): ${JSON.stringify(L.flight).slice(0, 1500)}`);
  const notes = Array.isArray(j.notes) ? j.notes : [];
  out.push(`\nהערות בכרטיס, כולל סיכומי AI של שיחות ופגישות (מהישנה לחדשה):\n${notes.length ? notes.map((n: any) => `[${n.t || il(n.at) || ""}${n.who ? " · " + n.who : ""}] ${n.x}`).join("\n") : "(אין)"}`);
  const wa = Array.isArray(j.wa) ? j.wa : [];
  out.push(`\nוואטסאפ עם הלקוח (מהישנה לחדשה):\n${wa.length ? wa.map((w: any) => `[${il(w.at)}] ${w.who}: ${w.x}`).join("\n") : "(אין)"}`);
  const ms = Array.isArray(j.meets) ? j.meets : [];
  out.push(`\nפגישות במערכת:\n${ms.length ? ms.map((m: any) => `- ${il(m.at)} ${TN[m.atype] ?? "פגישה"}${m.with ? " עם " + m.with : ""}: ${ST[m.st] ?? m.st ?? ""}${m.coord ? " (תיאום: " + m.coord + ")" : ""}`).join("\n") : "(אין)"}`);
  out.push(`\nכתוב את התדריך ל${j.owner_name || "איש הצוות"} לפי המבנה המבוקש.`);
  const calls = notes.filter((n: any) => n.ch === "ai" || /^סיכום AI/.test(String(n.x || ""))).length;
  return { text: out.join("\n").slice(0, 120_000), plan, n: { q: a ? 1 : 0, notes: notes.length, calls, wa: wa.length, meets: ms.length } };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const s = req.headers.get("x-sync-secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(s)) return json(403, { error: "forbidden" });
  const { data: good } = await db.rpc("mb_check_cron", { s });
  if (good !== true) return json(403, { error: "forbidden" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  const body = await req.json().catch(() => ({}));
  // test only (same secret): build the prompt + plan for a bundle, call nothing, save nothing. body {prompt_test:{...bundle}}
  if (body?.prompt_test) return json(200, { ok: true, ...buildPrompt(body.prompt_test) });

  const t0 = Date.now(), log: any[] = [];
  while (Date.now() - t0 < 90_000) {
    const { data: j, error } = await db.rpc("mb_next");
    if (error) { log.push({ queue_error: error.message }); break; }
    if (!j || !j.id) break;
    try {
      if (!key) throw new Error("ANTHROPIC_API_KEY not set");
      const p = buildPrompt(j);
      const { v, model, usage } = await claude(key, p.text);
      await db.rpc("mb_save", { p: { id: j.id, status: "done", brief: v, plan: p.plan, n: { ...p.n, usage }, model } });
      log.push({ id: j.id, ok: true });
    } catch (e) {
      await db.rpc("mb_save", { p: { id: j.id, status: "error", error: String(e).slice(0, 300) } });
      log.push({ id: j.id, error: String(e).slice(0, 120) });
    }
  }
  console.log(JSON.stringify(log));
  return json(200, { ok: true, done: log });
});
