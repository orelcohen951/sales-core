// AI for "נכסים יד 2" (Orel 2026-11-24: Mark uploads the property documents by hand, the system summarizes a CMA by itself).
// mode "cma":  reads the property's documents (PDF / images / text that the browser sends) and returns a short CMA:
//              estimated value range, price per sqm, comparable deals found IN the documents, pros, cons, risks, what is missing.
// mode "area": searches the web for the property's area (Haifa & Krayot): anchors, schools, roads and transport,
//              urban renewal (pinui-binui / TAMA) in the street, price level and trend, potential. A source for every item.
// mode "tabu": reads the land registry extract (נסח טאבו, PDF / photo) and returns its fields: block/parcel, rights, registered
//              area, owners + shares, mortgages, liens, warning notes, attachments (parking / storage / roof), other notes and red flags
//              for an investor (Orel 2026-12-02: "AI שקורא את נסח הטאבו וממלא לבד").
// Callers: Mark, Snir, managers, office (y2_ai_ok, 2FA). Shares the AI hourly limit (ai_plan_hit). Secret: ANTHROPIC_API_KEY.
// Nothing is invented: unknown = null / empty list. The checklist from Snir will extend the CMA prompt when it arrives.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";
const PUBLISHABLE = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0";
const MAX_BODY = 24 * 1024 * 1024;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

const RULES = `את/ה שמאי/ת ואנליסט/ית נדל"ן יד 2 בחברת My Side (ליווי משקיעים, חיפה והקריות). דיוק קיצוני: כל מספר ועובדה חייבים להגיע מהמקור.
אם משהו לא כתוב במקור, החזר null או רשימה ריקה. אסור לנחש או להשלים מהזיכרון. כתוב בעברית, קצר וברור, בלי מקפים ארוכים.
בכל "src" כתוב מאיפה זה נלקח (שם הקובץ ועמוד, או כתובת URL מלאה ותאריך).`;

const S = { type: "string" }, N = { type: ["number", "null"] }, SN = { type: ["string", "null"] };
const arr = (props: Record<string, unknown>) => ({ type: "array", items: { type: "object", additionalProperties: false, required: Object.keys(props), properties: props } });
const CMA_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["summary", "value_low", "value_high", "price_sqm", "rent_est", "comps", "pros", "cons", "risks", "facts", "missing", "offer_hint"],
  properties: {
    summary: S, value_low: N, value_high: N, price_sqm: N, rent_est: N, offer_hint: SN,
    comps: arr({ desc: S, price: N, sqm: N, date: SN, src: S }),
    pros: { type: "array", items: S }, cons: { type: "array", items: S }, risks: { type: "array", items: S },
    facts: arr({ k: S, v: S, src: S }), missing: { type: "array", items: S },
  },
};
const CMA_PROMPT = `${RULES}
מצורפים מסמכי נכס יד 2 שמארק (איש השטח) העלה: נסח טאבו, היתרים, תשריט, מודעה, עסקאות השוואה, דוח שמאי, צילומים וכו'.
החזר סיכום CMA (ניתוח שוק השוואתי) למשקיע:
1. summary: 3-4 משפטים: מה הנכס, האם המחיר המבוקש סביר מול מה שבמסמכים, ומה הדבר החשוב ביותר לבדוק.
2. value_low / value_high: טווח שווי ב-₪ רק אם יש במסמכים עסקאות השוואה או שומה. price_sqm: מחיר למ"ר לפי המבוקש או לפי ההשוואות. rent_est: שכירות חודשית אם כתובה.
3. comps: עסקאות השוואה שמופיעות במסמכים בלבד (כתובת/תיאור, מחיר, מ"ר, תאריך, מקור).
4. pros / cons: יתרונות וחסרונות של הנכס להשקעה (לפי המסמכים ופרטי הנכס). risks: סיכונים משפטיים/תכנוניים (שעבודים, הערות אזהרה, חריגות בנייה, צו הריסה, ירושה לא מוסדרת).
5. facts: עובדות מפתח (גוש/חלקה, שטח רשום, קומה, שנת בנייה, בעלים, שעבודים) עם מקור. missing: אילו מסמכים או בדיקות חסרים כדי לסגור.
6. offer_hint: אם יש בסיס במסמכים, משפט אחד על נקודת פתיחה למשא ומתן, אחרת null.`;

const AREA_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["summary", "anchors", "schools", "transport", "renewal", "prices", "potential", "minus", "sources"],
  properties: {
    summary: S,
    anchors: arr({ name: S, dist: SN, src: S }), schools: arr({ name: S, dist: SN, note: SN, src: S }),
    transport: arr({ name: S, dist: SN, src: S }), renewal: arr({ what: S, status: SN, src: S }),
    prices: { type: "object", additionalProperties: false, required: ["avg_sqm", "trend", "rent", "src"], properties: { avg_sqm: N, trend: SN, rent: SN, src: S } },
    potential: { type: "array", items: S }, minus: { type: "array", items: S },
    sources: arr({ label: S, url: S }),
  },
};
const AREA_PROMPT = `${RULES}
חקור את הסביבה של הנכס (יד 2, אזור חיפה והקריות) עבור משקיע:
anchors: עוגנים קרובים (קניונים, מרכזי תעסוקה, בתי חולים, אוניברסיטה/טכניון, נמל, פארקים) עם מרחק משוער מהכתובת.
schools: בתי ספר וגני ילדים קרובים (ואם יש נתון על רמת בית הספר).
transport: תחבורה ונגישות: מטרונית, רכבת, כרמלית, רכבל, כבישים ראשיים, תוכניות תחבורה מאושרות.
renewal: התחדשות עירונית ברחוב או בשכונה (פינוי בינוי, תמ"א 38): מה מתוכנן ובאיזה שלב.
prices: avg_sqm מחיר ממוצע למ"ר לדירות יד 2 בשכונה, trend מגמה בשנה האחרונה, rent שכירות טיפוסית (לפי מספר החדרים אם ידוע).
potential: נקודות פוטנציאל לעליית ערך. minus: חסרונות של האזור. summary: 2-3 משפטים.
החזר JSON בלבד לפי המבנה: {"summary":"..","anchors":[{"name":"..","dist":"..","src":".."}],"schools":[{"name":"..","dist":"..","note":"..","src":".."}],"transport":[..],"renewal":[{"what":"..","status":"..","src":".."}],"prices":{"avg_sqm":..,"trend":"..","rent":"..","src":".."},"potential":[".."],"minus":[".."],"sources":[{"label":"..","url":".."}]}`;

const TABU_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["summary", "extract_date", "gush", "helka", "sub_helka", "rights", "area_sqm", "owners", "mortgages", "liens", "warnings", "attachments", "other", "red_flags"],
  properties: {
    summary: S, extract_date: SN, gush: SN, helka: SN, sub_helka: SN, rights: SN, area_sqm: N,
    owners: arr({ name: S, share: SN, src: S }),
    mortgages: arr({ to: S, amount: N, date: SN, src: S }),
    liens: arr({ what: S, date: SN, src: S }),
    warnings: arr({ favor: S, date: SN, note: SN, src: S }),
    attachments: arr({ what: S, note: SN, src: S }),
    other: arr({ what: S, src: S }),
    red_flags: { type: "array", items: S },
  },
};
const TABU_PROMPT = `${RULES}
מצורף נסח טאבו (נסח רישום מקרקעין) של נכס יד 2. קרא אותו בדיוק מלא והחזר:
extract_date: תאריך הפקת הנסח בפורמט YYYY-MM-DD. gush / helka / sub_helka: גוש, חלקה, תת חלקה. rights: סוג הזכות (בעלות, חכירה, חכירה לדורות וכו').
area_sqm: שטח הדירה הרשום במ"ר (לא שטח החלקה). owners: הבעלים הרשומים וחלקם (למשל 1/2). אל תחזיר מספרי תעודת זהות.
mortgages: משכנתאות (לטובת מי, סכום אם כתוב, תאריך). liens: עיקולים. warnings: הערות אזהרה (לטובת מי, תאריך, מה).
attachments: הצמדות (חניה, מחסן, גג, חצר) כפי שרשומות. other: כל רישום נוסף (זיקת הנאה, צו ירושה, בית משותף, צו הריסה, הערה לפי סעיף).
red_flags: מה שמשקיע חייב לדעת לפני חתימה (עיקול, הערת אזהרה לטובת צד שלישי, ירושה לא רשומה, חכירה שמסתיימת, אי התאמה לשטח שהוזן).
summary: 2-3 משפטים: האם הנסח נקי, ומה צריך לסדר לפני עסקה. בכל src כתוב שם הקובץ ועמוד.`;

async function claude(key: string, body: Record<string, unknown>) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({ model: MODEL, fallbacks: "default", ...body }),
  });
  const txt = await r.text();
  let j: any = null; try { j = JSON.parse(txt); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, j, txt };
}
function lastJson(t: string) {
  const s = t.replace(/```(json)?/g, ""); let depth = 0, start = -1, best: any = null;
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (c === "{") { if (depth === 0) start = i; depth++; }
    else if (c === "}" && depth > 0) { depth--; if (depth === 0 && start >= 0) { try { best = JSON.parse(s.slice(start, i + 1)); } catch { /* skip */ } } } }
  return best;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").replace(/\s+/g, "").replace(/^["']+|["']+$/g, "").replace(/^(ANTHROPIC_API_KEY=|x-api-key:)/i, "");
  if (!key) return json(503, { error: "not_configured" });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE, { global: { headers: { Authorization: req.headers.get("authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: ok, error } = await sb.rpc("y2_ai_ok");
  if (error || ok !== true) return json(419, { error: "unauthorized" });
  const { data: okHit, error: eHit } = await sb.rpc("ai_plan_hit");
  if (eHit) return json(419, { error: "unauthorized" });
  if (okHit !== true) return json(429, { error: "rate_limited" });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: "too_large" });
  let b: any; try { b = JSON.parse(raw); } catch { return json(400, { error: "bad_json" }); }
  if (b?.mode !== "cma" && b?.mode !== "area" && b?.mode !== "tabu") return json(400, { error: "bad_request" });
  const today = new Date().toISOString().slice(0, 10);
  const P = b?.prop || {};
  const prop = ["title", "city", "hood", "street", "rooms", "sqm", "floor", "price", "rent", "kind"].map((k) => `${k}: ${String(P?.[k] ?? "").slice(0, 160)}`).join(" | ");

  const work = async (): Promise<[number, any]> => {
    if (b.mode === "cma" || b.mode === "tabu") {
      const parts = Array.isArray(b.parts) ? b.parts.slice(0, 12) : [];
      const content: any[] = [];
      for (const p of parts) {
        const nm = String(p?.name ?? "").slice(0, 120);
        if (p?.type === "pdf" && typeof p.data === "string") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: p.data }, title: nm });
        else if (p?.type === "image" && typeof p.data === "string" && /^image\/(png|jpeg|webp|gif)$/.test(p.media)) { content.push({ type: "text", text: "קובץ: " + nm }); content.push({ type: "image", source: { type: "base64", media_type: p.media, data: p.data } }); }
        else if (p?.type === "text" && typeof p.text === "string") content.push({ type: "text", text: `קובץ: ${nm}\n${p.text.slice(0, 120_000)}` });
      }
      if (!content.length) return [400, { error: "no_files" }];
      if (b.mode === "tabu") {
        content.push({ type: "text", text: TABU_PROMPT + `\nהיום ${today}. פרטי הנכס שהוזנו: ${prop}` });
        const r = await claude(key, { max_tokens: 8000, output_config: { effort: "high", format: { type: "json_schema", schema: TABU_SCHEMA } }, messages: [{ role: "user", content }] });
        console.log(JSON.stringify({ mode: "tabu", status: r.status, usage: r.j?.usage, at: new Date().toISOString() }));
        if (!r.ok) return [r.status === 401 || r.status === 403 ? 502 : r.status, { error: r.j?.error?.type || "ai_error", msg: String(r.j?.error?.message || "").slice(0, 300) }];
        const t = (r.j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
        let out: any = null; try { out = JSON.parse(t); } catch { out = lastJson(t); }
        return out ? [200, { ok: true, out }] : [502, { error: "bad_answer" }];
      }
      const extra = String(b?.checklist ?? "").slice(0, 3000);
      content.push({ type: "text", text: CMA_PROMPT + `\nהיום ${today}. פרטי הנכס שהוזנו: ${prop}` + (extra ? `\nרשימת הבדיקות של שניר (לבדוק כל סעיף):\n${extra}` : "") });
      const r = await claude(key, { max_tokens: 12000, output_config: { effort: "high", format: { type: "json_schema", schema: CMA_SCHEMA } }, messages: [{ role: "user", content }] });
      console.log(JSON.stringify({ mode: "cma", status: r.status, usage: r.j?.usage, at: new Date().toISOString() }));
      if (!r.ok) return [r.status === 401 || r.status === 403 ? 502 : r.status, { error: r.j?.error?.type || "ai_error", msg: String(r.j?.error?.message || "").slice(0, 300) }];
      const t = (r.j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
      let out: any = null; try { out = JSON.parse(t); } catch { out = lastJson(t); }
      return out ? [200, { ok: true, out }] : [502, { error: "bad_answer" }];
    }
    const messages: any[] = [{ role: "user", content: `${AREA_PROMPT}\nהיום ${today}. הנכס: ${prop}\nבסוף התשובה כתוב רק את ה-JSON.` }];
    const tools = [{ type: "web_search_20260209", name: "web_search", max_uses: 10 }, { type: "web_fetch_20260209", name: "web_fetch", max_uses: 6 }];
    let r: any = null;
    for (let i = 0; i < 4; i++) {
      r = await claude(key, { max_tokens: 12000, output_config: { effort: "medium" }, tools, messages });
      if (!r.ok || r.j?.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: r.j.content });
    }
    console.log(JSON.stringify({ mode: "area", status: r.status, stop: r.j?.stop_reason, at: new Date().toISOString() }));
    if (!r.ok) return [r.status === 401 || r.status === 403 ? 502 : r.status, { error: r.j?.error?.type || "ai_error", msg: String(r.j?.error?.message || "").slice(0, 300) }];
    const t = (r.j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
    const out = lastJson(t);
    return out ? [200, { ok: true, out }] : [502, { error: "bad_answer" }];
  };
  const enc = new TextEncoder();
  const stream = new ReadableStream({ async start(c) {
    const tick = setInterval(() => { try { c.enqueue(enc.encode(" ")); } catch { /* closed */ } }, 10_000);
    try { const [st, out] = await work(); c.enqueue(enc.encode(JSON.stringify(st === 200 ? out : { ...out, status: st }))); }
    catch (e) { console.log(JSON.stringify({ err: String(e).slice(0, 300) })); c.enqueue(enc.encode(JSON.stringify({ error: "server_error" }))); }
    finally { clearInterval(tick); c.close(); }
  } });
  return new Response(stream, { headers: { ...cors, "content-type": "application/json" } });
});
