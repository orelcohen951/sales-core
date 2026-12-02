// AI for "ניתוח כדאיות לפרויקט" (Orel 2026-11-24: "type as little as possible, the AI does everything").
// mode "files": reads the project's files (price list as text, PDFs, images, Word text) and returns the ID card, payment terms,
//   index linkage, price-list columns and the checks the files answer.
// mode "web" + task fin | city | market: searches the web (Maya reports, government plans, real deals, rents) and returns numbers
//   with a source link for every one. Nothing is invented: unknown = null.
// Only managers with 2FA. Shares the AI hourly limit (ai_plan_hit). Secret: ANTHROPIC_API_KEY (Supabase secrets, never in chat).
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

const IDC = ["name", "struct", "types", "models", "floorDiff", "park", "store", "hood", "street", "gush", "committee", "dev", "contractor", "architect",
  "devLawyer", "bank", "payPlan", "permitEta", "commit", "occDate", "index", "loanBank", "loanAmt", "loanTime", "loanContact", "ac", "conn", "devFee",
  "aboutDev", "urban", "hoods", "newProj", "transport", "regional", "rentMkt", "prices", "rivals"];
const FILE_CRIT = ["p_sold", "p_appr", "d_fin", "d_exp", "l_permit", "l_plan", "l_owners", "l_tabu", "t_pay", "t_loan", "t_spec", "t_index", "t_park",
  "tl_date", "tl_3y", "tl_works", "tl_comp", "m_rail"];

const RULES = `את/ה אנליסט/ית נדל"ן בחברת My Side (ליווי משקיעים בפרויקטים חדשים בישראל). דיוק קיצוני: כל מספר ועובדה חייבים להגיע מהמקור.
אם משהו לא כתוב במקור, החזר null או השאר ריק. אסור לנחש, להעריך או להשלים מהזיכרון. כתוב בעברית, קצר וברור, בלי מקפים ארוכים.
בכל שדה "src" כתוב מאיפה זה נלקח (שם הקובץ ועמוד, או כתובת URL מלאה ותאריך הפרסום).
בבדיקות (crit): s = "n" רק כשהמקור מראה במפורש שהתשובה שלילית. אם לא בטוח או לא נמצא, אל תכלול את הבדיקה בכלל.
אם שני מקורות סותרים, כתוב את שניהם ב-ev עם התאריכים, והעדף את המקור העדכני יותר.`;

const FILES_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["idc", "crit", "deal", "cols", "summary", "facts", "missing"],
  properties: {
    idc: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "value", "src"],
      properties: { key: { type: "string", enum: IDC }, value: { type: "string" }, src: { type: "string" } } } },
    crit: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "s", "ev", "src"],
      properties: { id: { type: "string", enum: FILE_CRIT }, s: { type: "string", enum: ["y", "n"] }, ev: { type: "string" }, src: { type: "string" } } } },
    deal: { type: "object", additionalProperties: false, required: ["occYears", "tracks", "indexShare"],
      properties: { occYears: { type: ["number", "null"] }, indexShare: { type: ["number", "null"] },
        tracks: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "sign"], properties: { label: { type: "string" }, sign: { type: "number" } } } } } },
    cols: { type: "object", additionalProperties: false, required: ["our", "val", "area", "rooms", "building", "floor", "apt", "type", "dir", "balcony", "note"],
      properties: { our: { type: ["string", "null"] }, val: { type: ["string", "null"] }, area: { type: ["string", "null"] }, rooms: { type: ["string", "null"] },
        building: { type: ["string", "null"] }, floor: { type: ["string", "null"] }, apt: { type: ["string", "null"] }, type: { type: ["string", "null"] },
        dir: { type: ["string", "null"] }, balcony: { type: ["string", "null"] }, note: { type: "string" } } },
    summary: { type: "string" }, facts: { type: "array", items: { type: "string" } }, missing: { type: "array", items: { type: "string" } },
  },
};

const FILES_PROMPT = `${RULES}
מצורפים קבצי פרויקט חדש (מחירון, מצגת יזם, בקשת רכישה, מפרט, תוכניות וכו').
1. מלא את תעודת הזהות (idc) רק בשדות שכתובים בקבצים. מפתחות: ${IDC.join(", ")}.
   occDate: מועד אכלוס כפי שכתוב. payPlan: פריסת התשלומים במילים. index: האם המחיר צמוד למדד ולאיזה.
2. crit: סמן רק בדיקות שהקבצים עונים עליהן במפורש (y = כן, n = לא), עם ציטוט קצר ב-ev:
   p_sold מחיר שלנו מתחת למכירות בפועל בפרויקט; p_appr יש שומת שמאי בלתי תלוי; d_fin ליווי פיננסי חתום; d_exp 10 פרויקטים מאוכלסים ומעלה;
   l_permit היתר בנייה בתוקף; l_plan תב"ע מאושרת; l_owners כל הבעלים חתמו או קרקע בבעלות היזם; l_tabu נסח טאבו נקי; t_pay 15% או פחות בחתימה;
   t_loan הלוואת קבלן או מימון ביניים; t_spec מפרט כולל מיזוג; t_index בלי הצמדה למדד (y = אין הצמדה); t_park חניה לכל דירה;
   tl_date מועד סיום בחוזה או מדווח; tl_3y עד 3 שנים לאכלוס מהיום; tl_works העבודות התחילו; tl_comp פיצוי על איחור מעבר לחוק; m_rail תחבורה ציבורית כבדה עד 1 ק"מ.
3. deal: occYears = שנים מהיום (__TODAY__) עד האכלוס לפי היזם; indexShare = חלק היתרה הצמוד למדד (0 עד 1), null אם לא כתוב;
   tracks = מסלולי התשלום, sign = החלק שמשלמים בחתימה (למשל 0.1).
4. cols: אם יש מחירון (טקסט CSV), כתוב את שם הכותרת המדויקת של כל עמודה: our = המחיר שלנו/לקבוצה/"1%"/"בפועל", val = שווי/דוח 0, area = שטח, rooms = חדרים,
   building, floor, apt, type (דגם), dir (כיוון), balcony (מרפסת/גינה). note = הסבר קצר איך זיהית את עמודת המחיר שלנו. null למה שאין.
5. summary: 2-3 משפטים על הפרויקט. facts: עד 6 עובדות קצרות. missing: מה חסר בקבצים כדי לבדוק עד הסוף.`;

const WEB_TASKS: Record<string, string> = {
  fin: `מצא את הדוחות הכספיים העדכניים ביותר של היזם (באתר מאי"ה maya.tase.co.il, באתר החברה, או בכתבות כלכליות) ומלא במיליוני ₪:
cap שווי שוק, cash מזומנים ושווי מזומנים, cr יחס שוטף (נכסים שוטפים חלקי התחייבויות שוטפות), de יחס חוב להון עצמי (התחייבויות חלקי הון עצמי),
rev1..rev3 הכנסות ב-3 השנים המלאות האחרונות מהישנה לחדשה, np1..np3 רווח נקי לאותן שנים, years = שלוש השנים. חברה פרטית בלי דוחות: null.
crit: d_fin (ליווי פיננסי חתום לפרויקט), d_exp (10 פרויקטים מאוכלסים ומעלה), d_delay (y = אין עיכובי מסירה ותביעות מהותיות ידועים).
החזר JSON בלבד: {"fin":{"cap":..,"cash":..,"cr":..,"de":..,"rev1":..,"rev2":..,"rev3":..,"np1":..,"np2":..,"np3":..,"years":[..]},"finSrc":"דוח ותאריך","crit":[{"id":"d_fin","s":"y|n","ev":"..","src":"url"}],"idc":[{"key":"aboutDev","value":"..","src":"url"}],"sources":[{"label":"..","url":"..","date":".."}]}`,
  city: `בדוק את העיר והשכונה של הפרויקט:
1. m_umb: האם לעיר יש הסכם גג עם הממשלה (מה כולל: מענקים, יחידות דיור, מה ייבנה). 2. m_mtr: תוכנית מתאר כוללנית מאושרת או בהכנה, ומה היא קובעת לאזור.
3. m_taba: תב"עות מאושרות בסביבה הקרובה (מה ייבנה ואיפה, כמה יחידות), והאם יש הצפת היצע. 4. m_rail: תחבורה ותשתיות. מדוד מרחק מכתובת הפרויקט עצמה (לא ממרכז העיר) לתחנה הקרובה של רכבת כבדה, רכבת קלה או מטרו, קיימת או מאושרת.
   y אם יש תחנה עד 1 ק"מ, n רק אם מצאת שהקרובה ביותר רחוקה יותר מ-1 ק"מ. כתוב ב-ev את שם התחנה והמרחק. ציין גם כבישים ותשתיות שמתוכננים לאזור.
5. m_trend: מגמת מחירי הדירות בעיר בשנה האחרונה (אחוז). 6. m_prest: ברמת השכונה בלבד, לא העיר: הדירוג החברתי-כלכלי של האזור הסטטיסטי או השכונה (למ"ס, 1 עד 10), או המחיר החציוני בשכונה מול החציון בעיר.
   y אם השכונה בדירוג 6 ומעלה או מעל חציון העיר, n אם מתחת. אם מצאת רק נתון לכל העיר, אל תכלול את m_prest.
7. ur: התחדשות עירונית בעיר: pop תושבים, exec יחידות דיור בביצוע, permits יחידות עם היתר, done נמסרו ב-5 השנים האחרונות, planned בתכנון (מהרשות להתחדשות עירונית או מהעירייה).
s = y אם זה טוב לפרויקט, n אם לא. החזר JSON בלבד: {"crit":[{"id":"m_umb","s":"y|n","ev":"..","src":"url"}],"ur":{"pop":..,"exec":..,"permits":..,"done":..,"planned":..},"urSrc":"..","idc":[{"key":"urban|newProj|transport|regional|hoods","value":"..","src":"url"}],"plinks":{"m_umb":"url"},"sources":[{"label":"..","url":"..","date":".."}]}`,
  market: `מצא עסקאות אמת ומחירי שכירות לאזור הפרויקט:
1. comps: עד 10 עסקאות אמת של דירות חדשות או חדשות יחסית (עד 10 שנים) בשכונה או בסביבה הקרובה, מ-12 החודשים האחרונים (אתר הנדל"ן הממשלתי nadlan.gov.il, מדל"ן, כתבות).
   לכל עסקה: desc (כתובת, חדרים, קומה), sqm, price ₪, date, url. רק עסקאות שמופיעות במקור עם מחיר ושטח.
2. rent: שכר דירה ממוצע ל-3, 4 ו-5 חדרים בשכונה: y2 ממוצע מודעות ביד2 (n = כמה מודעות), md לפי מדל"ן. null אם לא נמצא.
3. p_newcomps: y אם יש עסקאות של דירות חדשות באותה שכונה.
החזר JSON בלבד: {"comps":[{"desc":"..","sqm":..,"price":..,"date":"..","url":".."}],"rent":{"3":{"y2":..,"n":..,"md":..},"4":{..},"5":{..}},"rentSrc":"..","crit":[{"id":"p_newcomps","s":"y|n","ev":"..","src":"url"}],"idc":[{"key":"rentMkt|prices|rivals","value":"..","src":"url"}],"sources":[{"label":"..","url":"..","date":".."}]}`,
};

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
// the last JSON object in a text answer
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
  const { data: me, error } = await sb.rpc("my_profile");
  if (error || !me || !me.active || !me.mfa || !["admin", "manager"].includes(me.role)) return json(419, { error: "unauthorized" });
  const { data: okHit, error: eHit } = await sb.rpc("ai_plan_hit");
  if (eHit) return json(419, { error: "unauthorized" });
  if (okHit !== true) return json(429, { error: "rate_limited" });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: "too_large" });
  let b: any; try { b = JSON.parse(raw); } catch { return json(400, { error: "bad_json" }); }
  const today = new Date().toISOString().slice(0, 10);
  const proj = ["name", "addr", "city", "dev"].map((k) => String(b?.[k] ?? "").slice(0, 200)).join(" | ");

  if (!(b?.mode === "files" || (b?.mode === "web" && WEB_TASKS[b.task]))) return json(400, { error: "bad_request" });
  // the answer can take 2-4 minutes: stream a space every 10s so the gateway does not cut the request at 150s idle
  const work = async (): Promise<[number, any]> => {
    if (b?.mode === "files") {
      const parts = Array.isArray(b.parts) ? b.parts.slice(0, 12) : [];
      const content: any[] = [];
      for (const p of parts) {
        const nm = String(p?.name ?? "").slice(0, 120);
        if (p?.type === "pdf" && typeof p.data === "string") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: p.data }, title: nm });
        else if (p?.type === "image" && typeof p.data === "string" && /^image\/(png|jpeg|webp|gif)$/.test(p.media)) { content.push({ type: "text", text: "קובץ: " + nm }); content.push({ type: "image", source: { type: "base64", media_type: p.media, data: p.data } }); }
        else if (p?.type === "text" && typeof p.text === "string") content.push({ type: "text", text: `קובץ: ${nm}\n${p.text.slice(0, 120_000)}` });
      }
      if (!content.length) return [400, { error: "no_files" }];
      content.push({ type: "text", text: FILES_PROMPT.replace("__TODAY__", today) + `\nפרטי הפרויקט שהוזנו: ${proj}` });
      const r = await claude(key, { max_tokens: 16000, output_config: { effort: "high", format: { type: "json_schema", schema: FILES_SCHEMA } }, messages: [{ role: "user", content }] });
      console.log(JSON.stringify({ user: me.id, mode: "files", status: r.status, usage: r.j?.usage, at: new Date().toISOString() }));
      if (!r.ok) return [r.status === 401 || r.status === 403 ? 502 : r.status, { error: r.j?.error?.type || "ai_error", msg: String(r.j?.error?.message || "").slice(0, 300) }];
      const t = (r.j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
      let out: any = null; try { out = JSON.parse(t); } catch { out = lastJson(t); }
      return out ? [200, { ok: true, out, usage: r.j?.usage }] : [502, { error: "bad_answer" }];
    }

    if (b?.mode === "web" && WEB_TASKS[b.task]) {
      const hint = String(b?.hint ?? "").slice(0, 1500);
      const messages: any[] = [{ role: "user", content: `${RULES}\nהיום ${today}. הפרויקט: ${proj}.${hint ? `\nמה כתוב בקבצי היזם (לאמת מול מקור חיצוני, לא להעתיק): ${hint}` : ""}\n${WEB_TASKS[b.task]}\nבסוף התשובה כתוב רק את ה-JSON.` }];
      const tools = [{ type: "web_search_20260209", name: "web_search", max_uses: 10 }, { type: "web_fetch_20260209", name: "web_fetch", max_uses: 8 }];
      let r: any = null, usage: any[] = [];
      for (let i = 0; i < 4; i++) {   // server tools may pause a long turn: send it back to continue
        r = await claude(key, { max_tokens: 16000, output_config: { effort: "medium" }, tools, messages });
        usage.push(r.j?.usage);
        if (!r.ok || r.j?.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: r.j.content });
      }
      console.log(JSON.stringify({ user: me.id, mode: "web", task: b.task, status: r.status, stop: r.j?.stop_reason, usage, at: new Date().toISOString() }));
      if (!r.ok) return [r.status === 401 || r.status === 403 ? 502 : r.status, { error: r.j?.error?.type || "ai_error", msg: String(r.j?.error?.message || "").slice(0, 300) }];
      const t = (r.j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
      const out = lastJson(t);
      return out ? [200, { ok: true, out }] : [502, { error: "bad_answer" }];
    }
    return [400, { error: "bad_request" }];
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
