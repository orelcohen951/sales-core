/* ---- live: ניתוח כדאיות לפרויקט (Orel 2026-11-18) ----
   A project's basic data in -> a 0-100 score out, with the reason for every point.
   7 axes, each made of yes / no / unknown criteria worth fixed points (score = points of "yes", confidence = share of points
   that are known). Yield criteria are calculated, never typed: every one of our units is run through the deal model
   (our price vs the real value = דוח 0), both investor profiles, the chosen payment track. Kept in S.fz (app_state). */
// weights sum to 100. 2026-11-24 (Orel): city plans + urban renewal, developer finances from numbers, market value from real deals,
// the developer's own value (דוח 0) no longer counted twice. A 4th item in a criterion = calculated ("auto"); 'g' = calculated when
// its data exists, otherwise the manager's own yes/no is used.
var FZ_AXES = [
  { id: 'p', name: 'מחיר מול השוק', w: 25, c: [['p_comps', 'הנחה של 10% ומעלה מול עסקאות אמת בסביבה', 10, 'g'], ['p_sold', 'מתחת למכירות בפועל בפרויקט', 6], ['p_zero', 'הנחה של 10% ומעלה מהשווי של היזם (דוח 0)', 3, 1], ['p_newcomps', 'יש עסקאות של דירות חדשות באותה שכונה', 3], ['p_appr', 'שומת שמאי בלתי תלוי', 3]] },
  { id: 'd', name: 'חוסן היזם', w: 20, c: [['d_cap', 'שווי שוק 250 מיליון ₪ ומעלה', 2, 'g'], ['d_liq', 'נזילות: יחס שוטף 1.2 ומעלה', 3, 'g'], ['d_rev', 'הכנסות יציבות או עולות ב-3 השנים האחרונות', 2, 'g'], ['d_profit', 'רווחי בכל אחת מ-3 השנים האחרונות', 3, 'g'], ['d_de', 'יחס חוב להון עצמי עד 1.5 (מעולה)', 3, 'g'], ['d_fin', 'ליווי פיננסי חתום', 3], ['d_exp', '10 פרויקטים מאוכלסים ומעלה', 2], ['d_delay', 'בלי עיכובי מסירה ותביעות מהותיות', 2]] },
  { id: 'l', name: 'תכנון ומשפט', w: 15, c: [['l_permit', 'היתר בנייה בתוקף', 7], ['l_plan', 'תב"ע מאושרת לפרויקט', 3], ['l_owners', 'כל הבעלים חתמו או קרקע בבעלות היזם', 2], ['l_tabu', 'נסח טאבו נקי', 3]] },
  { id: 'y', name: 'תשואה ותזרים', w: 13, c: [['y_irr1', 'IRR של 10% ומעלה בדירה יחידה', 4, 1], ['y_irr2', 'IRR של 8% ומעלה בדירה נוספת', 4, 1], ['y_rent', 'תשואת שכירות ברוטו 3% ומעלה', 2, 1], ['y_cf', 'תזרים חודשי חיובי אחרי אכלוס', 3, 1]] },
  { id: 'm', name: 'העיר, הסביבה והביקוש', w: 15, c: [['m_umb', 'הסכם גג עם הממשלה (מענקים ומה ייבנה בעיר)', 2], ['m_mtr', 'תוכנית מתאר כוללנית שמחזקת את האזור', 2], ['m_taba', 'תב"עות בסביבה: מה ייבנה ואיפה, בלי הצפת היצע', 2], ['m_ur', 'התחדשות עירונית בפועל בעיר', 3, 'g'], ['m_rail', 'תחבורה ותשתיות: תחבורה ציבורית כבדה עד 1 ק"מ, קיימת או מאושרת', 3], ['m_trend', 'מגמת מחירים חיובית בשנה האחרונה', 2], ['m_prest', 'שכונה מבוססת (ציון יוקר 6 ומעלה)', 1]] },
  { id: 't', name: 'תנאי העסקה', w: 8, c: [['t_pay', '15% או פחות בחתימה', 3], ['t_loan', 'הלוואת קבלן או מימון ביניים', 2], ['t_spec', 'מפרט כולל מיזוג', 1], ['t_index', 'בלי הצמדה למדד', 1], ['t_park', 'חניה לכל דירה', 1]] },
  { id: 'tl', name: 'לוחות זמנים', w: 4, c: [['tl_date', 'מועד סיום מדווח או בחוזה', 1], ['tl_3y', 'עד 3 שנים לאכלוס', 1], ['tl_works', 'העבודות התחילו', 1], ['tl_comp', 'פיצוי על איחור מעבר לחוק', 1]] },
];
// Orel's 12 project stages (24.11.2026)
var FZ_STAGES = ['קבלת פרטים ראשוניים (בריף) מאור', 'בדיקת היתכנות: סקר שוק ותוכניות עתידיות לסביבה',
  'חומרים שיווקיים מהיזם בתיקיית הדרייב', 'חימום בקבוצה וקמפיין לוובינר עם סרטונים', 'בחירת עו"ד מטעמנו ופתיחת קבוצת וואטסאפ משותפת',
  'פרטי עו"ד הקבלן, כדי שהעו"ד שלנו יעבור על הסכם המאסטר ויעיר', 'תאריך לוובינר ומצגת קנבה עם כל נתוני הבדיקה', 'הוובינר',
  'יום למחרת: חזרה לכל מי שהשאיר פרטים, הקלטה למי שלא צפה, ואז תיאום פגישת סגירה', 'בקשת רכישה (ת"ז וצ\'ק 15,000 ₪ ליזם) בקבוצה עם העו"ד, לקחת מקדמה ולחזק את הלקוח עד החתימה',
  'מעקב מול העו"ד שהכל מתקדם עד החתימה הסופית', 'יום החתימה: מתנה ללקוח, סרטון ותמונה'];
// materials from the developer (stage 3)
var FZ_MAT = [['req', 'בקשת רכישה'], ['deck', 'מצגת היזם'], ['plist', 'מחירון'], ['aplans', 'תוכניות דירות (מה הלקוח קונה)'], ['fplans', 'תוכניות קומה'], ['amap', 'מפת סביבה'], ['photos', 'תמונות הבניין'], ['renders', 'הדמיות'], ['master', 'הסכם מאסטר של היזם']];
// project ID card (Orel's template). [key, label, kind] kind: '' short text, 'l' long text, 'h' group title
var FZ_IDC = [['', 'פרטי הפרויקט', 'h'], ['name', 'שם הפרויקט'], ['struct', 'מבנה הפרויקט'], ['types', 'סוגי דירות למכירה'], ['models', 'דגמים'], ['floorDiff', 'הבדל מחיר בין קומות'],
  ['park', 'חניות (יש? מוצמדות?)'], ['store', 'מחסנים (יש/אין וכמה עולה)'], ['hood', 'שכונה'], ['street', 'רחוב'], ['gush', 'גוש/חלקה'], ['committee', 'התקבלה החלטת ועדה?'],
  ['', 'מי בונה', 'h'], ['dev', 'יזם'], ['contractor', 'קבלן מבצע'], ['architect', 'אדריכל'], ['devLawyer', 'עו"ד היזם'], ['bank', 'בנק מלווה'],
  ['', 'כסף ולוחות זמנים', 'h'], ['payPlan', 'פריסת תשלומים'], ['permitEta', 'זמן משוער להיתר בנייה'], ['commit', 'התחייבות לביצוע'], ['occDate', 'מועד אכלוס צפוי'], ['index', 'הצמדה למדד'],
  ['loanBank', 'בנק להלוואת קבלן'], ['loanAmt', 'גובה הלוואת הקבלן (סכום או אחוז)'], ['loanTime', 'מתי נלקחת ומתי מסתיימת'], ['loanContact', 'איש קשר בבנק להלוואת הקבלן'],
  ['', 'פטורים והוצאות נלוות', 'h'], ['ac', 'מיזוג אוויר'], ['conn', 'חיבורי דירה (מוני מים, חשמל)'], ['devFee', 'שכר טרחת עו"ד היזם'],
  ['', 'סקירה', 'h'], ['aboutDev', 'על היזם', 'l'], ['urban', 'ניתוח עירוני: דמוגרפיה, סוציו-אקונומי ותעסוקה', 'l'], ['hoods', 'מיפוי שכונות העיר: מאפיינים, מחירים ואיכות חיים', 'l'],
  ['newProj', 'פרויקטים חדשים והתחדשות עירונית', 'l'], ['transport', 'תחבורה ונגישות עתידית', 'l'], ['regional', 'פיתוח אזורי והשפעה על הביקוש', 'l'],
  ['rentMkt', 'שוק השכירות', 'l'], ['prices', 'מחירי דירות באזור, יד 1 ויד 2', 'l'], ['rivals', 'חקר מתחרים: פרויקטים דומים באזור', 'l']];
// the 5 city plans (Orel): each is the evidence for one criterion (renewal has its own numbers)
var FZ_PLANS = [['m_umb', 'הסכם גג של העיר', 'ההסכם עם הממשלה: מה המענקים ומה צפוי לקום בעיר'], ['m_taba', 'תב"ע', 'מה ייבנה ואיפה, ברמת השטחים'], ['m_mtr', 'תוכנית מתאר כוללנית', 'התוכנית האסטרטגית של העיר'], ['m_ur', 'התחדשות עירונית', 'כמה העיר מקדמת בפועל: בביצוע, היתרים, נמסרו, צפויים'], ['m_rail', 'תחבורה ותשתיות', 'כל התוכניות לתחבורה ותשתיות שקשורות לאזור']];
var FZ_SRC = [['maya', 'מאי"ה (דוחות היזם בבורסה)', 'https://maya.tase.co.il'], ['nadlan', 'רשות המסים: עסקאות אמת (נדל"ן ממשלתי)', 'https://www.nadlan.gov.il'], ['iplan', 'מינהל התכנון (מבא"ת)', 'https://mavat.iplan.gov.il'], ['govmap', 'govmap', 'https://www.govmap.gov.il'],
  ['cbs', 'הלמ"ס', 'https://www.cbs.gov.il'], ['boi', 'בנק ישראל', 'https://www.boi.org.il'], ['muni', 'אתר העירייה', ''], ['ura', 'הרשות להתחדשות עירונית', 'https://www.gov.il/he/departments/urban_renewal_authority'], ['madlan', 'מדל"ן', 'https://www.madlan.co.il'], ['yad2', 'יד2 (שכירות בלבד)', 'https://www.yad2.co.il']];
// deal-model defaults: anything a manager types into the analysis wins
var FZ_PCT = ['appr', 'rate', 'rg', 'vac', 'opex', 'idxShare', 'idxRate', 'cpi'];
var FZ_DEF = { appr: 0.03, rate: 0.05, years: 30, occ: 2, hold: 5, vac: 0.05, delay: 6, idxShare: 0.4, idxRate: 0.03, rg: 0.02, opex: 0.05, cpi: 0.025, law: 5000, occX: 25720, shev: 1, vmode: 'mkt', mktSqm: 0 };
var FZ_FLAG = { ok: ['ok', 'תקין'], u: ['warm', 'לבדוק'], bad: ['late', 'דגל אדום'], na: ['', 'לא רלוונטי'] };
var FZ_UI = { edit: false, nw: null, newUnits: null, newHdr: null, open: {} };
function fzState() {
  if (!S.fz || !Array.isArray(S.fz.list)) { S.fz = { v: 1, list: [], sel: null }; }
  // each built-in analysis is added once (S.fz.seededIds), so a manager's later edits or a delete are never undone
  const seeds = typeof FZ_SEEDS !== 'undefined' ? FZ_SEEDS : [], done = S.fz.seededIds || (S.fz.seeded ? [seeds[0] && seeds[0].id] : []), add = seeds.filter((x) => !done.includes(x.id));
  if (add.length) { add.forEach((x) => { if (!S.fz.list.some((a) => a.id === x.id)) S.fz.list.push(JSON.parse(JSON.stringify(x))); }); S.fz.seededIds = done.concat(add.map((x) => x.id)); save(); }
  return S.fz;
}
function fzCur() { const F = fzState(); return F.list.find((a) => a.id === F.sel) || F.list[0] || null; }
function fzCan() { return typeof isMgr === 'function' ? isMgr() : (ME && ME.role === 'manager'); }
function fzM(n) { return n == null || !isFinite(n) ? '—' : '₪' + Math.round(n).toLocaleString('he-IL'); }
function fzP(n, d) { return n == null || !isFinite(n) ? '—' : '⁦' + (n * 100).toFixed(d == null ? 1 : d) + '%⁩'; }
function fzMed(a) { const s = a.filter((x) => isFinite(x)).sort((x, y) => x - y); if (!s.length) return NaN; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

// ---- the deal model (same math as the Excel deal plan in the project's folder)
function fzTax(p, extra) {
  if (extra) return 0.08 * Math.min(p, 6055070) + 0.10 * Math.max(0, p - 6055070);
  const B = [[1978745, 0], [2347040, 0.035], [6055070, 0.05], [20183565, 0.08], [Infinity, 0.10]]; let t = 0, lo = 0;
  for (const [hi, r] of B) { if (p > lo) t += (Math.min(p, hi) - lo) * r; lo = hi; } return t;
}
function fzIrr(cf) {
  const f = (r) => cf.reduce((s, c, i) => s + c / Math.pow(1 + r, i), 0); let lo = -0.99, hi = 1;
  if (f(lo) * f(hi) > 0) return NaN;
  for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } return Math.pow(1 + (lo + hi) / 2, 12) - 1;
}
function fzD(A) { return Object.assign({}, FZ_DEF, A.deal || {}); }
// index linkage: none when the analysis says "no linkage" (t_index = yes), else the share of the balance linked to the construction index
function fzIdx(A, D) { return (A.crit || {}).t_index === 'y' ? 0 : D.idxShare; }
// market value per sqm from real deals: typed by the manager, else the median of the comparison deals
function fzMktSqm(A) { const D = fzD(A); if (D.mktSqm > 0) return [D.mktSqm, 'הוזן ידנית']; const c = (A.comps || []).filter((x) => x[1] > 0 && x[2] > 0);
  if (!c.length) return [NaN, '']; const o = fzOut(c), k = c.filter((x, i) => !o[i]);
  return [fzMed(k.map((x) => x[2] / x[1])), `חציון ${k.length} עסקאות להשוואה${k.length < c.length ? `, ${c.length - k.length} חריגות לא נספרו` : ''}`]; }
// a deal more than 30% off the median price per sqm is an outlier (wrong area, partial deal, old building) and is left out, from 4 deals up
function fzOut(c) { const v = c.map((x) => x[2] / x[1]); if (v.length < 4) return v.map(() => false); const m = fzMed(v); return v.map((x) => Math.abs(x / m - 1) > 0.30); }
// the value a unit is sold at: real deals (capped by the developer's דוח 0), or דוח 0 when chosen or when there are no deals
function fzVal(A, u, D, ms) { const z = u[8], m = isFinite(ms) ? ms * u[6] : NaN;
  if (D.vmode === 'zero' || !isFinite(m)) return z || m; return z ? Math.min(z, m) : m; }
function fzModel(price, value, extra, D, sign, rent, idx) {
  const VAT = 1.18, ltv = extra ? 0.5 : 0.75, tax = fzTax(price, extra), law = D.law * VAT, fee = 29770 * VAT;
  const buy = fee + law + 7000 + tax + 354, occC = D.occX;
  const mo = Math.round(D.occ * 12 + D.delay), H = Math.max(mo + 1, Math.round(D.hold * 12 + D.delay)), loan = price * ltv, r = D.rate / 12, n = D.years * 12;
  const bal0 = price * (1 - sign), idxC = bal0 * idx * (Math.pow(1 + D.idxRate, mo / 12) - 1);
  const pay = loan * r / (1 - Math.pow(1 + r, -n)), cf = new Array(H + 1).fill(0);
  cf[0] = -(price * sign + buy); cf[mo] += -(bal0 + idxC - loan) - occC;
  let bal = loan, rent1 = 0;
  for (let m = mo + 1; m <= H; m++) { bal -= pay - bal * r; const rm = rent * Math.pow(1 + D.rg, m / 12) * (1 - D.vac) * (1 - D.opex); if (!rent1) rent1 = rm; cf[m] += rm - pay; }
  const sale = value * Math.pow(1 + D.appr, H / 12), saleC = sale * 0.02 * VAT;
  // מס שבח: only for an additional apartment (a single one is assumed exempt). 25% of the real gain (cost indexed by inflation)
  const gain = sale - saleC - (price + idxC + buy) * Math.pow(1 + D.cpi, H / 12), shev = extra && D.shev ? Math.max(0, gain) * 0.25 : 0;
  cf[H] += sale - saleC - bal - shev;
  return { tax, buy, occC, idxC, loan, pay, cfm: rent1 - pay, signEq: price * sign + buy, occEq: bal0 + idxC - loan + occC, sale, shev, mo, H,
    profit: cf.reduce((a, b) => a + b, 0), irr: fzIrr(cf), gross: rent * 12 / price, entry: value / price - 1 };
}
// rent: the average of Yad2 listings when entered (Orel), else the analysis' estimate per room count
function fzRentK(A, k) { const R = (A.rent || {})[k] || {}; if (+R.y2 > 0) return +R.y2; if (+R.gv > 0) return +R.gv; const B = (A.deal && A.deal.rentBy) || {}; return +B[k] || 0; }
function fzRent(A, u) { const k = String(parseInt(u[4], 10)); return fzRentK(A, k) || fzRentK(A, '4') || 6000; }
function fzSign(A) { const t = (A.tracks || []).find((x) => x[0] === (A.deal || {}).track) || (A.tracks || [])[0]; return t ? t[2] : 0.2; }
function fzUnitKey(u) { return u[0] + '-' + u[2]; }
function fzStats(A) {
  const D = fzD(A), sign = fzSign(A), idx = fzIdx(A, D), [ms, msSrc] = fzMktSqm(A), U = (A.units || []).filter((u) => u[10] && (u[8] || isFinite(ms)));
  const rows = U.map((u) => { const r = fzRent(A, u), v = fzVal(A, u, D, ms); return { u, v, mkt: isFinite(ms) ? ms * u[6] : NaN, one: fzModel(u[10], v, false, D, sign, r, idx), two: fzModel(u[10], v, true, D, sign, r, idx) }; });
  const med = (f) => fzMed(rows.map(f));
  return { rows, n: rows.length, D, ms, msSrc, irr1: med((x) => x.one.irr), irr2: med((x) => x.two.irr), gross: med((x) => x.one.gross),
    cf: med((x) => x.one.cfm), cf2: med((x) => x.two.cfm), shev: med((x) => x.two.shev),
    sqm: rows.length ? rows.reduce((s, x) => s + x.u[10], 0) / rows.reduce((s, x) => s + x.u[6], 0) : NaN,
    disc: med((x) => (x.u[8] ? 1 - x.u[10] / x.u[8] : NaN)), discM: med((x) => 1 - x.u[10] / x.mkt) };
}
// share of a criterion's points between a floor (0) and a target (all points)
function fzLin(v, lo, hi) { return !isFinite(v) ? NaN : Math.max(0, Math.min(1, (v - lo) / (hi - lo))); }
// calculated criteria: [share 0..1, evidence]. NaN share = no data yet
function fzAuto(A, st) {
  const o = {}, F = A.fin || {}, U = A.ur || {}, num = (v) => (v === '' || v == null ? NaN : +v);
  if (st.n) {
    o.p_zero = [fzLin(st.disc, 0, 0.10), isFinite(st.disc) ? `הנחה חציונית ${fzP(st.disc)} מהשווי של היזם (דוח 0), ${st.n} דירות שלנו` : 'אין דוח 0'];
    o.y_irr1 = [fzLin(st.irr1, 0.05, 0.10), `IRR חציוני ${fzP(st.irr1)} בדירה יחידה (ניקוד מלא מ-10%, אפס ב-5%)`];
    o.y_irr2 = [fzLin(st.irr2, 0.03, 0.08), `IRR חציוני ${fzP(st.irr2)} בדירה נוספת, אחרי מס שבח של כ-${fzM(st.shev)} (ניקוד מלא מ-8%, אפס ב-3%)`];
    o.y_rent = [fzLin(st.gross, 0.02, 0.03), `תשואת שכירות חציונית ${fzP(st.gross, 2)} (ניקוד מלא מ-3%, אפס ב-2%)`];
    o.y_cf = [fzLin(st.cf, -1500, 0), `תזרים חודשי חציוני ${fzM(st.cf)} בדירה יחידה, ${fzM(st.cf2)} בדירה נוספת (אפס נקודות מ-1,500- ₪)`];
    if (isFinite(st.discM)) o.p_comps = [fzLin(st.discM, 0, 0.10), `המחיר שלנו ${fzM(st.sqm)} למ"ר מול ${fzM(st.ms)} למ"ר בעסקאות אמת (${st.msSrc}): הנחה חציונית ${fzP(st.discM)}`];
  }
  const cap = num(F.cap); if (isFinite(cap)) o.d_cap = [fzLin(cap, 0, 250), `שווי שוק ${cap.toLocaleString('he-IL')} מיליון ₪`];
  const cr = num(F.cr); if (isFinite(cr)) o.d_liq = [fzLin(cr, 0.9, 1.2), `יחס שוטף ${cr}${num(F.cash) >= 0 ? `, מזומנים ${(+F.cash).toLocaleString('he-IL')} מיליון ₪` : ''}`];
  const rev = [F.rev1, F.rev2, F.rev3].map(num), np = [F.np1, F.np2, F.np3].map(num);
  if (rev.every(isFinite)) { const drop = Math.min(rev[1] / rev[0], rev[2] / rev[1]); o.d_rev = [rev[2] >= rev[0] * 0.95 && drop >= 0.8 ? 1 : drop >= 0.8 ? 0.5 : 0, `הכנסות (מיליון ₪): ${rev.join(' ← ')}`]; }
  if (np.every(isFinite)) o.d_profit = [np.filter((x) => x > 0).length / 3, `רווח נקי (מיליון ₪): ${np.join(' ← ')}`];
  // Orel 24.11.2026: up to 1.5 excellent, 1.6-2.1 fine, 2.2-2.5 fair, 2.6+ high
  const de = num(F.de); if (isFinite(de)) { const t = de <= 1.5 ? [1, 'מעולה'] : de <= 2.1 ? [2 / 3, 'תקין'] : de <= 2.5 ? [1 / 3, 'סביר'] : [0, 'גבוה']; o.d_de = [t[0], `יחס חוב להון עצמי ${de}: ${t[1]} (עד 1.5 מעולה, 1.6 עד 2.1 תקין, 2.2 עד 2.5 סביר, 2.6 ומעלה גבוה)`]; }
  const pop = num(U.pop), act = num(U.exec) + num(U.permits);
  if (isFinite(pop) && pop > 0 && isFinite(act)) { const per = act / pop * 1000;
    o.m_ur = [fzLin(per, 0, 20), `${act.toLocaleString('he-IL')} יח"ד בביצוע ובהיתר, ${per.toFixed(1)} לכל 1,000 תושבים (ניקוד מלא מ-20)${isFinite(num(U.done)) ? `. נמסרו: ${(+U.done).toLocaleString('he-IL')}` : ''}${isFinite(num(U.planned)) ? `. צפויות: ${(+U.planned).toLocaleString('he-IL')}` : ''}`]; }
  return o;
}
var FZ_LEGACY = { m_ur: 'm_renew' };   // an analysis made before 24.11.2026 keeps its old answer
function fzScore(A) {
  const st = fzStats(A), au = fzAuto(A, st); let got = 0, unk = 0;
  const axes = FZ_AXES.map((ax) => { let g = 0, u = 0;
    const c = ax.c.map(([id, t, pts, auto]) => {
      const calc = au[id] && isFinite(au[id][0]), man = (A.crit || {})[id] || (A.crit || {})[FZ_LEGACY[id]] || 'u';
      let s, sh;   // s: y / n / p(artial) / u
      if (calc) { sh = au[id][0]; s = sh >= 0.999 ? 'y' : sh <= 0.001 ? 'n' : 'p'; }
      else if (auto === 1) { s = 'u'; sh = 0; }
      else { s = man; sh = man === 'y' ? 1 : 0; }
      const p = Math.round(pts * sh * 10) / 10; g += p; if (s === 'u') u += pts;
      return { id, t, pts, got: p, auto: calc, canMan: !calc && auto !== 1, s, ev: calc ? au[id][1] : auto === 1 ? 'אין דירות עם מחיר ושווי' : ((A.ev || {})[id] || '') }; });
    g = Math.round(g * 10) / 10; got += g; unk += u; return { ...ax, got: g, unk: u, c }; });
  got = Math.round(got);
  const bad = (A.flags || []).some((f) => f[1] === 'bad');
  const verdict = bad ? ['late', 'לא להיכנס · דגל אדום'] : got >= 80 ? ['ok', 'להיכנס'] : got >= 65 ? ['warm', 'להיכנס בתנאים'] : ['late', 'לא להיכנס'];
  return { st, axes, score: got, hi: Math.min(100, got + unk), conf: (100 - unk) / 100, verdict };
}


// ---- the method before 24.11.2026, kept so every analysis also shows its old score (Orel: "ושתמור את הישן")
var FZ_AXES_OLD = [
  { id: 'p', name: 'מחיר מול השוק', w: 25, c: [['p_comps', 'מתחת לעסקאות אמת בסביבה ב-10% ומעלה', 8], ['p_sold', 'מתחת למכירות בפועל בפרויקט', 6], ['p_zero', 'הנחה של 10% ומעלה מהשווי (דוח 0)', 5, 1], ['p_newcomps', 'יש עסקאות של דירות חדשות באותה שכונה', 3], ['p_appr', 'שומת שמאי בלתי תלוי', 3]] },
  { id: 'd', name: 'חוסן היזם', w: 20, c: [['d_public', 'חברה ציבורית עם דוחות', 4], ['d_self', 'מבצע בעצמו או קבלן מסווג', 3], ['d_exp', '10 פרויקטים מאוכלסים ומעלה', 4], ['d_fin', 'ליווי פיננסי חתום', 3], ['d_profit', 'רווחי ב-3 השנים האחרונות', 3], ['d_delay', 'בלי עיכובי מסירה ותביעות מהותיות', 3]] },
  { id: 'l', name: 'תכנון ומשפט', w: 15, c: [['l_permit', 'היתר בנייה בתוקף', 7], ['l_plan', 'תב"ע מאושרת', 3], ['l_owners', 'כל הבעלים חתמו או קרקע בבעלות היזם', 2], ['l_tabu', 'נסח טאבו נקי', 3]] },
  { id: 'y', name: 'תשואה ותזרים', w: 15, c: [['y_irr1', 'IRR של 10% ומעלה בדירה יחידה', 4, 1], ['y_irr2', 'IRR של 8% ומעלה בדירה נוספת', 4, 1], ['y_rent', 'תשואת שכירות ברוטו 3% ומעלה', 2, 1], ['y_entry', 'רווח בכניסה של 5% ומעלה מול השווי', 2, 1], ['y_cf', 'תזרים חודשי חיובי אחרי אכלוס', 3, 1]] },
  { id: 'm', name: 'ביקוש ומיקום', w: 10, c: [['m_rail', 'תחבורה ציבורית כבדה עד 1 ק"מ', 3], ['m_trend', 'מגמת מחירים חיובית בשנה האחרונה', 2], ['m_renew', 'התחדשות או השבחה מתוכננת בסביבה', 2], ['m_prest', 'שכונה מבוססת (ציון יוקר 6 ומעלה)', 2], ['m_supply', 'היצע מתחרה מוגבל', 1]] },
  { id: 't', name: 'תנאי העסקה', w: 10, c: [['t_pay', '15% או פחות בחתימה', 4], ['t_loan', 'הלוואת קבלן או מימון ביניים', 2], ['t_spec', 'מפרט כולל מיזוג', 2], ['t_index', 'בלי הצמדה למדד', 1], ['t_park', 'חניה לכל דירה', 1]] },
  { id: 'tl', name: 'לוחות זמנים', w: 5, c: [['tl_date', 'מועד סיום מדווח או בחוזה', 2], ['tl_3y', 'עד 3 שנים לאכלוס', 1], ['tl_works', 'העבודות התחילו', 1], ['tl_comp', 'פיצוי על איחור מעבר לחוק', 1]] },
];
function fzModelOld(price, value, extra, D, sign, rent) {
  const VAT = 1.18, ltv = extra ? 0.5 : 0.75, tax = fzTax(price, extra);
  const buy = 29770 * VAT + 5000 * VAT + 7000 + tax + 354, occC = 4000 * VAT + 15000 + 3000;
  const mo = Math.round(D.occ * 12), H = Math.round(D.hold * 12), loan = price * ltv, r = D.rate / 12, n = D.years * 12;
  const pay = loan * r / (1 - Math.pow(1 + r, -n)), cf = new Array(H + 1).fill(0);
  cf[0] = -(price * sign + buy); cf[mo] += -(price * (1 - sign) - loan) - occC;
  let bal = loan; for (let m = mo + 1; m <= H; m++) { bal -= pay - bal * r; cf[m] += rent * (1 - D.vac) - pay; }
  const sale = value * Math.pow(1 + D.appr, D.hold); cf[H] += sale - sale * 0.02 * VAT - bal;
  return { tax, buy, occC, loan, pay, cfm: rent * (1 - D.vac) - pay, signEq: price * sign + buy, occEq: price * (1 - sign) - loan + occC, sale,
    profit: cf.reduce((a, b) => a + b, 0), irr: fzIrr(cf), gross: rent * 12 / price, entry: value / price - 1 };
}
function fzRentOld(A, u) { const R = (A.deal && A.deal.rentBy) || {}; return +R[String(parseInt(u[4], 10))] || +R['4'] || 6000; }
function fzStatsOld(A) {
  const D = Object.assign({ appr: 0.03, rate: 0.05, years: 30, occ: 2, hold: 5, vac: 0.05 }, A.deal), sign = fzSign(A), U = (A.units || []).filter((u) => u[10] && u[8]);
  const rows = U.map((u) => { const r = fzRentOld(A, u); return { u, one: fzModelOld(u[10], u[8], false, D, sign, r), two: fzModelOld(u[10], u[8], true, D, sign, r) }; });
  return { rows, n: rows.length, irr1: fzMed(rows.map((x) => x.one.irr)), irr2: fzMed(rows.map((x) => x.two.irr)), gross: fzMed(rows.map((x) => x.one.gross)),
    entry: fzMed(rows.map((x) => x.one.entry)), cf: fzMed(rows.map((x) => x.one.cfm)), cf2: fzMed(rows.map((x) => x.two.cfm)),
    sqm: rows.length ? rows.reduce((s, x) => s + x.u[10], 0) / rows.reduce((s, x) => s + x.u[6], 0) : NaN, disc: fzMed(rows.map((x) => 1 - x.u[10] / x.u[8])) };
}
// calculated criteria: status + the evidence line, both from the units
function fzAutoOld(A, st) {
  if (!st.n) return {};
  const y = (b) => (b ? 'y' : 'n');
  return {
    p_zero: [y(st.disc >= 0.10), `הנחה חציונית ${fzP(st.disc)} מהשווי בדוח 0, ${st.n} דירות שלנו`],
    y_irr1: [y(st.irr1 >= 0.10), `IRR חציוני ${fzP(st.irr1)} בדירה יחידה`],
    y_irr2: [y(st.irr2 >= 0.08), `IRR חציוני ${fzP(st.irr2)} בדירה נוספת (מס רכישה 8%, מימון עד 50%)`],
    y_rent: [y(st.gross >= 0.03), `תשואת שכירות חציונית ${fzP(st.gross, 2)}`],
    y_entry: [y(st.entry >= 0.05), `השווי (דוח 0) גבוה מהמחיר שלנו ב-${fzP(st.entry)} בחציון`],
    y_cf: [y(st.cf > 0), `תזרים חודשי חציוני ${fzM(st.cf)} בדירה יחידה, ${fzM(st.cf2)} בדירה נוספת`],
  };
}
function fzScoreOld(A) {
  const st = fzStatsOld(A), au = fzAutoOld(A, st); let got = 0, unk = 0;
  const axes = FZ_AXES_OLD.map((ax) => { let g = 0, u = 0;
    const c = ax.c.map(([id, t, pts, auto]) => { const s = auto ? (au[id] ? au[id][0] : 'u') : ((A.crit || {})[id] || 'u'); if (s === 'y') g += pts; if (s === 'u') u += pts;
      return { id, t, pts, auto: !!auto, s, ev: auto ? (au[id] ? au[id][1] : 'אין דירות עם מחיר ושווי') : ((A.ev || {})[id] || '') }; });
    got += g; unk += u; return { ...ax, got: g, unk: u, c }; });
  const bad = (A.flags || []).some((f) => f[1] === 'bad');
  const verdict = bad ? ['late', 'לא להיכנס · דגל אדום'] : got >= 80 ? ['ok', 'להיכנס'] : got >= 65 ? ['warm', 'להיכנס בתנאים'] : ['late', 'לא להיכנס'];
  return { st, axes, score: got, conf: (100 - unk) / 100, verdict };
}


// ---- screen
function fzRing(v, tone) {
  const R = 54, C = 2 * Math.PI * R, col = tone === 'ok' ? '#1f9d6b' : tone === 'warm' ? '#d08a12' : '#c2412d';
  return `<svg class="fz-ring" viewBox="0 0 132 132" role="img" aria-label="ציון ${v} מתוך 100"><circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(10,36,48,.09)" stroke-width="12"/><circle cx="66" cy="66" r="${R}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * v / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 66 66)"/><text x="66" y="66" text-anchor="middle" dominant-baseline="central" class="fz-rv">${v}</text><text x="66" y="94" text-anchor="middle" class="fz-rs">מתוך 100</text></svg>`;
}
function fzHero(A, R) {
  return `<div class="card fz-hero fade-in">${fzRing(R.score, R.verdict[0])}
   <div class="fz-hi"><div class="fz-ht"><h2>${esc(A.name)}</h2><span class="chip ${R.verdict[0]} fz-vd">${R.verdict[1]}</span></div>
    <div class="fz-sub">${esc(A.addr || '')}${A.dev ? ' · ' + esc(A.dev) : ''}</div>
    ${A.summary ? `<p class="fz-sum">${esc(A.summary)}</p>` : ''}
    <div class="fz-conf"><span>רמת ביטחון בציון</span><div class="fz-cbar"><i style="width:${Math.round(R.conf * 100)}%"></i></div><b>${Math.round(R.conf * 100)}%</b><small>החלק מהנקודות שכבר נבדק</small></div>
    ${(() => { const O = fzScoreOld(A); return `<div class="fz-rng">בשיטה הקודמת (עד 24.11): <b>${O.score}</b>, ${O.verdict[1]}, ביטחון ${Math.round(O.conf * 100)}%, IRR ${fzP(O.st.irr1)} / ${fzP(O.st.irr2)}</div>`; })()}
    ${R.hi > R.score ? `<div class="fz-rng">כשכל הבדיקות הפתוחות ייסגרו, הציון יהיה בין <b>${R.score}</b> ל-<b>${R.hi}</b></div>` : ''}
    ${(A.facts || []).length ? `<div class="fz-facts">${A.facts.map((f) => `<span class="fz-fact">${esc(f)}</span>`).join('')}</div>` : ''}
    <small class="fz-when">נבדק ${esc((A.checked || '').split('-').reverse().join('.'))}${A.by ? ' · ' + esc(A.by) : ''}</small></div></div>`;
}
function fzAxes(A, R) {
  const can = fzCan(), sym = { y: '✓', n: '✗', p: '◐', u: '?' };
  return `<div class="card fz-axes fade-in"><div class="fz-ch"><h3>הציון לפי 7 צירים</h3>${can ? `<button type="button" class="btn ${FZ_UI.edit ? 'dark' : 'glass'}" data-fz="edit">${FZ_UI.edit ? 'סיום עריכה' : 'עריכת בדיקות'}</button>` : ''}</div>
   ${R.axes.map((ax) => `<details class="fz-ax" ${FZ_UI.edit ? 'open' : ''}><summary><span class="fz-an">${ax.name}</span><span class="fz-ab"><i style="width:${(ax.got / ax.w * 100).toFixed(0)}%"></i>${ax.unk ? `<u style="width:${(ax.unk / ax.w * 100).toFixed(0)}%"></u>` : ''}</span><b class="fz-as">${ax.got}<small>/${ax.w}</small></b></summary>
     <div class="fz-cl">${ax.c.map((c) => `<div class="fz-c fz-${c.s}"><button type="button" class="fz-st" ${can && c.canMan ? `data-fz="cyc" data-id="${c.id}"` : 'disabled'} title="${c.auto ? 'מחושב אוטומטית מהנתונים' : can ? 'לחיצה מחליפה: כן / לא / לא ידוע' : ''}">${sym[c.s] || '?'}</button>
       <div class="fz-ct"><b>${esc(c.t)}</b>${fzAiTag(A, 'crit.' + c.id)} <small>${c.s === 'p' ? c.got + ' מתוך ' : ''}${c.pts} נק'${c.auto ? ' · מחושב' : ''}</small>${FZ_UI.edit && can && c.canMan ? `<input type="text" maxlength="300" data-fz-ev="${c.id}" value="${esc(c.ev)}" placeholder="מה בדקת ומאיפה">` : c.ev ? `<div class="fz-ev">${esc(c.ev)}</div>` : ''}</div></div>`).join('')}</div></details>`).join('')}
   <div class="fz-leg"><span><i class="fz-k y"></i>כן</span><span><i class="fz-k p"></i>חלקי (מחושב)</span><span><i class="fz-k n"></i>לא</span><span><i class="fz-k u"></i>לא ידוע עדיין (מוריד את רמת הביטחון)</span><span>80 ומעלה: להיכנס · 65 עד 79: בתנאים · מתחת ל-65: לא</span></div></div>`;
}
function fzFlags(A) {
  const can = fzCan();
  return `<div class="card fade-in"><h3>דגלים אדומים</h3><p class="fz-note">דגל אדום אחד פוסל את הפרויקט, גם אם הציון גבוה.</p><div class="fz-fl">${(A.flags || []).map((f, i) => { const t = FZ_FLAG[f[1]] || FZ_FLAG.u;
     return `<div class="fz-f"><span class="chip ${t[0]}">${t[1]}</span><div><b>${esc(f[0])}</b>${f[2] ? `<small>${esc(f[2])}</small>` : ''}</div>${can && FZ_UI.edit ? `<select data-fz-fl="${i}">${Object.entries(FZ_FLAG).map(([k, v]) => `<option value="${k}" ${k === f[1] ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>` : ''}</div>`; }).join('')}</div></div>`;
}
function fzDeal(A, R) {
  const D = R.st.D, rows = R.st.rows, pick = rows.find((x) => fzUnitKey(x.u) === D.unit) || rows[0];
  if (!pick) return `<div class="card fade-in"><h3>מחשבון עסקה</h3><p class="fz-note">אין עדיין דירות עם מחיר שלנו ושווי. טענו מחירון, והוסיפו עסקאות להשוואה או דוח 0.</p></div>`;
  const u = pick.u, one = pick.one, two = pick.two, inp = (k, l, v, suf, step) => `<label class="fz-in"><span>${l}</span><span class="fz-iw"><input type="number" step="${step || 'any'}" data-fz-d="${k}" value="${v}"><i>${suf}</i></span></label>`;
  const pc = (k) => +(D[k] * 100).toFixed(2), line = (l, a, b, cls) => `<div class="fz-r ${cls || ''}"><span>${l}</span><b>${a}</b><b>${b}</b></div>`, idx = fzIdx(A, D);
  return `<div class="card fz-deal fade-in"><div class="fz-ch"><h3>מחשבון עסקה</h3><div class="pills">${(A.tracks || []).map((t) => `<button type="button" data-fz="track" data-v="${t[0]}" class="${D.track === t[0] ? 'on' : ''}">${esc(t[1])}</button>`).join('')}</div></div>
   <div class="fz-dg"><div class="fz-dl">
    <label class="fz-in"><span>דירה</span><select data-fz-d="unit">${rows.map((x) => `<option value="${fzUnitKey(x.u)}" ${x === pick ? 'selected' : ''}>בניין ${x.u[0]} · דירה ${x.u[2]} · קומה ${esc(x.u[1])} · ${esc(x.u[4])} חד' ${x.u[6]} מ"ר</option>`).join('')}</select></label>
    <div class="fz-ch"><span class="fz-note" style="margin:0">השווי שלפיו מוכרים:</span><div class="pills"><button type="button" data-fz="vmode" data-v="mkt" class="${D.vmode !== 'zero' ? 'on' : ''}">עסקאות אמת</button><button type="button" data-fz="vmode" data-v="zero" class="${D.vmode === 'zero' ? 'on' : ''}">דוח 0 של היזם</button></div></div>
    <div class="fz-pv"><div><small>המחיר שלנו</small><b>${fzM(u[10])}</b></div><div><small>שווי בעסקאות אמת</small><b>${fzM(pick.mkt)}</b></div><div><small>דוח 0 של היזם</small><b>${fzM(u[8])}</b></div></div>
    <small class="fz-note">שווי בעסקאות אמת: ${isFinite(R.st.ms) ? `${fzM(R.st.ms)} למ"ר (${esc(R.st.msSrc)})` : 'אין עדיין עסקאות להשוואה'}${D.vmode !== 'zero' ? '. דוח 0 משמש כתקרה.' : ''} החישוב משתמש ב-${fzM(pick.v)}.</small>
    <div class="fz-ins">${inp('mktSqm', 'שווי למ"ר בשוק (ריק = מהעסקאות)', D.mktSqm || '', '₪', '100')}${inp('appr', 'עליית ערך שנתית', pc('appr'), '%', '0.1')}${inp('rate', 'ריבית משכנתא', pc('rate'), '%', '0.1')}${inp('occ', 'שנים עד אכלוס (לפי היזם)', D.occ, 'שנים', '0.5')}${inp('delay', 'עיכוב צפוי במסירה', D.delay, 'חודשים', '1')}${inp('hold', 'שנים עד מכירה', D.hold, 'שנים', '0.5')}${+((A.rent || {})[String(parseInt(u[4], 10))] || {}).y2 > 0 ? `<label class="fz-in"><span>שכירות לדירה זו (ממוצע יד2)</span><span class="fz-iw"><input type="number" value="${fzRent(A, u)}" readonly><i>₪</i></span></label>` : inp('rent', 'שכירות לדירה זו', fzRent(A, u), '₪', '100')}${inp('rg', 'עליית שכירות שנתית', pc('rg'), '%', '0.1')}${inp('vac', 'זמן ריק', pc('vac'), '%', '0.5')}${inp('opex', 'ביטוח ותחזוקה מהשכירות', pc('opex'), '%', '0.5')}${inp('idxShare', 'חלק מהיתרה שצמוד למדד', pc('idxShare'), '%', '5')}${inp('idxRate', 'מדד תשומות הבנייה בשנה', pc('idxRate'), '%', '0.1')}${inp('cpi', 'אינפלציה (למס שבח)', pc('cpi'), '%', '0.1')}${inp('law', 'עו"ד מטעמנו (לפני מע"מ)', D.law, '₪', '500')}${inp('occX', 'הוצאות באכלוס', D.occX, '₪', '500')}</div>
    <label class="fz-chk"><input type="checkbox" data-fz-d="shev" ${D.shev ? 'checked' : ''}> מס שבח בדירה נוספת (25% מהרווח הריאלי)</label>
    <small class="fz-note">משכנתא: 75% בדירה יחידה, עד 50% בדירה נוספת. ליווי My Side 29,770 + מע"מ ועמלת מכירה 2% + מע"מ כלולים. ${idx ? `${fzP(idx, 0)} מהיתרה צמודה למדד` : 'בלי הצמדה למדד (לפי הבדיקה "בלי הצמדה")'}. בדירה יחידה מניחים פטור ממס שבח.</small></div>
   <div class="fz-res">${line('', 'דירה יחידה', 'דירה נוספת', 'fz-rh')}${line('מס רכישה', fzM(one.tax), fzM(two.tax))}${line('הון עצמי בחתימה', fzM(one.signEq), fzM(two.signEq))}${line('הצמדה למדד עד האכלוס', fzM(one.idxC), fzM(two.idxC))}${line('הון עצמי באכלוס', fzM(one.occEq), fzM(two.occEq))}${line('החזר משכנתא חודשי', fzM(one.pay), fzM(two.pay))}${line('תזרים חודשי בשנה הראשונה', fzM(one.cfm), fzM(two.cfm))}${line('מחיר מכירה צפוי', fzM(one.sale), fzM(two.sale))}${line('מס שבח', fzM(one.shev), fzM(two.shev))}${line('רווח נקי בעסקה', fzM(one.profit), fzM(two.profit), 'fz-rb')}${line('תשואה שנתית (IRR)', fzP(one.irr), fzP(two.irr), 'fz-rb fz-irr')}</div></div></div>`;
}
function fzUnits(A, R) {
  const rows = R.st.rows.slice().sort((a, b) => b.two.irr - a.two.irr), D = R.st.D;
  return `<div class="card fade-in"><div class="fz-ch"><h3>הדירות שלנו (${rows.length})</h3><small class="fz-note">ממוין לפי IRR בדירה נוספת · מחיר חציוני ${fzM(R.st.sqm)} למ"ר</small></div>
   <div class="fz-tw"><table class="fz-t"><thead><tr><th>בניין</th><th>קומה</th><th>דירה</th><th>חדרים</th><th>מ"ר</th><th>המחיר שלנו</th><th>למ"ר</th><th>שווי בעסקאות</th><th>הנחה מהשוק</th><th>דוח 0</th><th>IRR יחידה</th><th>IRR נוספת</th></tr></thead><tbody>
   ${rows.map((x) => `<tr class="${fzUnitKey(x.u) === D.unit ? 'on' : ''}" data-fz="unit" data-v="${fzUnitKey(x.u)}"><td>${x.u[0]}</td><td>${esc(x.u[1])}</td><td>${x.u[2]}</td><td>${esc(x.u[4])}</td><td>${x.u[6]}</td><td>${fzM(x.u[10])}</td><td>${fzM(x.u[10] / x.u[6])}</td><td>${fzM(x.mkt)}</td><td>${fzP(1 - x.u[10] / x.mkt)}</td><td>${fzM(x.u[8])}</td><td>${fzP(x.one.irr)}</td><td class="${x.two.irr >= 0.08 ? 'fz-g' : ''}">${fzP(x.two.irr)}</td></tr>`).join('')}</tbody></table></div>
   ${(A.sold || []).length ? `<details class="fz-more"><summary>נמכרו בפרויקט (${A.sold.length})</summary><div class="fz-sold">${A.sold.map((s) => `<span class="fz-fact">בניין ${s[0]} · קומה ${esc(s[1])} · ${esc(s[4])} חד' ${s[5]} מ"ר · ${fzM(s[6])}${s[7] ? ' · ' + esc(s[7]) : ''}</span>`).join('')}</div></details>` : ''}</div>`;
}
// ---- 24.11.2026 (Orel): stages, ID card, developer materials, the 5 city plans, developer finances, rent sources, source checklist
function fzX(path, v, kind, ph, cls) { // a stored field: data-fz-x = dotted path inside the analysis
  const t = kind === 'n' ? 'number' : 'text';
  return kind === 'l' ? `<textarea rows="3" maxlength="2000" data-fz-x="${path}" placeholder="${esc(ph || '')}" class="${cls || ''}">${esc(v == null ? '' : v)}</textarea>` : `<input type="${t}" ${t === 'number' ? 'step="any" data-t="n"' : 'maxlength="300"'} data-fz-x="${path}" value="${esc(v == null ? '' : v)}" placeholder="${esc(ph || '')}" class="${cls || ''}">`;
}
function fzGet(o, path) { return path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o); }
function fzStages(A) {
  const G = A.stg || {}, done = FZ_STAGES.filter((_, i) => G[i]).length, can = fzCan(), nx = FZ_STAGES.findIndex((_, i) => !G[i]);
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.stg ? 'open' : ''} data-fz-sec="stg"><summary><h3>שלבי הפרויקט</h3><span class="fz-prog"><i style="width:${Math.round(done / FZ_STAGES.length * 100)}%"></i></span><b>${done}/${FZ_STAGES.length}</b>${nx >= 0 ? `<small>הבא: ${esc(FZ_STAGES[nx])}</small>` : '<small>כל השלבים הושלמו</small>'}</summary>
   <div class="fz-stl">${FZ_STAGES.map((t, i) => `<div class="fz-sti ${G[i] ? 'on' : ''}"><button type="button" class="fz-stb" ${can ? `data-fz="stg" data-i="${i}"` : 'disabled'} aria-label="סימון שלב ${i + 1}">${G[i] ? '✓' : i + 1}</button><span>${esc(t)}${G[i] ? `<small>${esc((G[i].d || '').split('-').reverse().join('.'))}${G[i].by ? ' · ' + esc(G[i].by) : ''}</small>` : ''}</span></div>`).join('')}</div></details>`;
}
function fzIdCard(A) {
  const I = A.idc || {}, filled = FZ_IDC.filter((f) => f[2] !== 'h' && String(I[f[0]] || '').trim()).length, total = FZ_IDC.filter((f) => f[2] !== 'h').length;
  let html = '', grp = '';
  FZ_IDC.forEach(([k, l, kind]) => { if (kind === 'h') { if (grp) html += '</div>'; html += `<h4 class="fz-h4">${l}</h4><div class="fz-idg">`; grp = l; return; }
    html += `<label class="fz-in ${kind === 'l' ? 'fz-wide' : ''}"><span>${l}${fzAiTag(A, 'idc.' + k)}</span>${fzX('idc.' + k, I[k], kind)}</label>`; });
  html += '</div>';
  const rent = ['3', '4', '5'].map((k) => `<label class="fz-in"><span>שכירות ${k} חדרים</span><span class="fz-iw"><input type="number" step="100" data-fz-rb="${k}" value="${(A.deal && A.deal.rentBy || {})[k] || ''}"><i>₪</i></span></label>`).join('');
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.idc ? 'open' : ''} data-fz-sec="idc"><summary><h3>תעודת זהות לפרויקט</h3><span class="fz-prog"><i style="width:${Math.round(filled / total * 100)}%"></i></span><b>${filled}/${total}</b><small>שדות מלאים</small></summary>
   ${html}<h4 class="fz-h4">הערכת שכירות (נכנסת לחישוב כשאין נתוני יד2)</h4><div class="fz-idg">${rent}</div></details>`;
}
function fzMats(A) {
  const M = A.mat || {}, L = M.l || {}, done = FZ_MAT.filter(([k]) => L[k]).length;
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.mat ? 'open' : ''} data-fz-sec="mat"><summary><h3>חומרים מהיזם</h3><span class="fz-prog"><i style="width:${Math.round(done / FZ_MAT.length * 100)}%"></i></span><b>${done}/${FZ_MAT.length}</b><small>יש בתיקייה</small></summary>
   <label class="fz-in"><span>קישור לתיקיית הדרייב של הפרויקט</span>${fzX('mat.folder', M.folder, '', 'https://drive.google.com/...')}</label>${M.folder && /^https:\/\//.test(M.folder) ? `<a class="fz-lnk" href="${esc(M.folder)}" target="_blank" rel="noopener noreferrer">פתיחת התיקייה</a>` : ''}
   <div class="fz-mt">${FZ_MAT.map(([k, l]) => `<div class="fz-mi ${L[k] ? 'on' : ''}"><button type="button" class="fz-stb" data-fz="mat" data-id="${k}" aria-label="${esc(l)}">${L[k] ? '✓' : ''}</button><span>${esc(l)}</span>${fzX('mat.u.' + k, (M.u || {})[k], '', 'קישור לקובץ (לא חובה)', 'fz-mu')}</div>`).join('')}</div>
   <small class="fz-note">את המחירון טוענים ב"ניתוח חדש", והוא הופך לדירות שבחישוב.</small></details>`;
}
function fzPlans(A, R) {
  const by = {}, U = A.ur || {}, can = fzCan(), sym = { y: '✓', n: '✗', p: '◐', u: '?' }; R.axes.forEach((ax) => ax.c.forEach((c) => { by[c.id] = c; }));
  const known = FZ_PLANS.filter(([id]) => by[id] && by[id].s !== 'u').length;
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.pl ? 'open' : ''} data-fz-sec="pl"><summary><h3>5 התוכניות של העיר</h3><span class="fz-prog"><i style="width:${known * 20}%"></i></span><b>${known}/5</b><small>נבדקו</small></summary>
   <div class="fz-cl">${FZ_PLANS.map(([id, t, d]) => { const c = by[id] || { s: 'u', pts: 0, got: 0 }, ur = id === 'm_ur';
     return `<div class="fz-c fz-${c.s}"><button type="button" class="fz-st" ${can && c.canMan ? `data-fz="cyc" data-id="${id}"` : 'disabled'} title="${c.auto ? 'מחושב מהמספרים' : 'לחיצה מחליפה: טוב לפרויקט / לא / לא ידוע'}">${sym[c.s]}</button>
      <div class="fz-ct"><b>${t}</b> <small>${c.got} מתוך ${c.pts} נק'</small><div class="fz-ev">${d}</div>
      ${ur ? `<div class="fz-urg">${[['pop', 'תושבים בעיר'], ['exec', 'יח"ד בביצוע'], ['permits', 'יח"ד עם היתר'], ['done', 'נמסרו ב-5 שנים'], ['planned', 'צפויות (בתכנון)']].map(([k, l]) => `<label class="fz-in"><span>${l}${fzAiTag(A, 'ur.' + k)}</span>${fzX('ur.' + k, U[k], 'n')}</label>`).join('')}</div>${c.auto ? `<div class="fz-ev"><b>${esc(c.ev)}</b></div>` : ''}` : ''}
      ${c.canMan || !ur ? `<input type="text" maxlength="300" data-fz-ev="${id}" value="${esc((A.ev || {})[id] || '')}" placeholder="מה מצאת">` : ''}${fzX('pl.' + id, (A.pl || {})[id], '', 'קישור למקור')}</div></div>`; }).join('')}</div>
   <small class="fz-note">ציון ההתחדשות: יחידות בביצוע ועם היתר לכל 1,000 תושבים. ניקוד מלא מ-20 (סף ראשוני, לכייל מול ערים שאנחנו מכירים).</small></details>`;
}
function fzFin(A, R) {
  const F = A.fin || {}, y = new Date().getFullYear(), by = {}; R.axes.forEach((ax) => ax.c.forEach((c) => { by[c.id] = c; }));
  const f = (k, l, suf) => `<label class="fz-in"><span>${l}${fzAiTag(A, 'fin.' + k)}</span><span class="fz-iw">${fzX('fin.' + k, F[k], 'n')}<i>${suf}</i></span></label>`;
  const calc = ['d_cap', 'd_liq', 'd_rev', 'd_profit', 'd_de'].map((id) => by[id]).filter((c) => c && c.auto);
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.fin ? 'open' : ''} data-fz-sec="fin"><summary><h3>חוסן פיננסי של היזם</h3><span class="fz-prog"><i style="width:${calc.length * 20}%"></i></span><b>${calc.length}/5</b><small>מחושבים מהדוחות</small></summary>
   <div class="fz-idg">${f('cap', 'שווי שוק', 'מיליון ₪')}${f('cash', 'מזומנים ושווי מזומנים', 'מיליון ₪')}${f('cr', 'יחס שוטף (נכסים שוטפים חלקי התחייבויות שוטפות)', '')}${f('de', 'יחס חוב להון עצמי', '')}</div>
   <h4 class="fz-h4">הכנסות ורווח נקי, 3 השנים האחרונות</h4>
   <div class="fz-idg">${[1, 2, 3].map((i) => f('rev' + i, 'הכנסות ' + (y - 4 + i), 'מיליון ₪')).join('')}${[1, 2, 3].map((i) => f('np' + i, 'רווח נקי ' + (y - 4 + i), 'מיליון ₪')).join('')}</div>
   <label class="fz-in"><span>מקור (דוח ותאריך)</span>${fzX('fin.src', F.src, '', 'למשל: דוח שנתי 2025, מאי"ה')}</label>
   ${calc.length ? `<ul class="fz-ul fz-h3b">${calc.map((c) => `<li>${esc(c.t)}: <b>${c.got} מתוך ${c.pts}</b> · ${esc(c.ev)}</li>`).join('')}</ul>` : ''}
   <small class="fz-note">חוב להון לפי אוראל: עד 1.5 מעולה, 1.6 עד 2.1 תקין, 2.2 עד 2.5 סביר, 2.6 ומעלה גבוה. ספים ראשוניים לאישורך: שווי שוק 250 מיליון, יחס שוטף 1.2. לחברה פרטית בלי דוחות, הבדיקות נשארות ידניות.</small></details>`;
}
function fzRents(A) {
  const Rn = A.rent || {}, row = (k) => { const r = Rn[k] || {}, y2 = +r.y2, ref = +r.gv > 0 ? +r.gv : +r.md, gap = y2 > 0 && ref > 0 ? y2 / ref - 1 : NaN;
    return `<div class="fz-rr"><b>${k} חדרים</b><label class="fz-in"><span>ממוצע יד2${fzAiTag(A, 'rent.' + k + '.y2')}</span>${fzX('rent.' + k + '.y2', r.y2, 'n')}</label><label class="fz-in"><span>כמה מודעות</span>${fzX('rent.' + k + '.n', r.n, 'n')}</label><label class="fz-in"><span>מדל"ן${fzAiTag(A, 'rent.' + k + '.md')}</span>${fzX('rent.' + k + '.md', r.md, 'n')}</label><label class="fz-in"><span>נדל"ן ממשלתי (נסגר בפועל)</span>${fzX('rent.' + k + '.gv', r.gv, 'n')}</label>
     <span class="fz-gap ${isFinite(gap) && Math.abs(gap) > 0.10 ? 'bad' : ''}">${isFinite(gap) ? `פער ${fzP(gap)}${Math.abs(gap) > 0.10 ? ' · לבדוק' : ''}` : ''}</span></div>`; };
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.rent ? 'open' : ''} data-fz-sec="rent"><summary><h3>שכירות: יד2 מול מדל"ן ונדל"ן ממשלתי</h3><small>ממוצע כל המודעות ביד2 נכנס לחישוב. בלי יד2 נכנסת השכירות מהאתר הממשלתי. מדל"ן להצלבה.</small></summary>
   ${['3', '4', '5'].map(row).join('')}<small class="fz-note">ביד2 אלה מחירים מבוקשים, ובדרך כלל הם גבוהים מהשכירות שנסגרת בפועל. הפער מחושב מול האתר הממשלתי (או מדל"ן כשאין), ופער של יותר מ-10% מסומן לבדיקה.</small></details>`;
}
function fzSrcs(A) {
  const C = A.srcd || {}, done = FZ_SRC.filter(([k]) => C[k]).length;
  return `<details class="card fz-sec fade-in" ${FZ_UI.open.src ? 'open' : ''} data-fz-sec="src"><summary><h3>מקורות שנבדקו</h3><span class="fz-prog"><i style="width:${Math.round(done / FZ_SRC.length * 100)}%"></i></span><b>${done}/${FZ_SRC.length}</b></summary>
   <div class="fz-mt">${FZ_SRC.map(([k, l, u]) => `<div class="fz-mi ${C[k] ? 'on' : ''}"><button type="button" class="fz-stb" data-fz="src" data-id="${k}" aria-label="${esc(l)}">${C[k] ? '✓' : ''}</button><span>${u ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>` : esc(l)}${C[k] ? `<small>${esc(C[k].split('-').reverse().join('.'))}</small>` : ''}</span></div>`).join('')}</div></details>`;
}
// ---- nadlan.gov.il paste (Orel 26.11.2026): the site is behind reCAPTCHA, so a person copies the page (Ctrl+A, Ctrl+C) and the system reads it.
// deals: "n<TAB>address<TAB>sqm<TAB>dd/mm/yyyy<TAB>[~ ]price ₪[ עסקה בחלקים]<TAB>block-parcel-sub<TAB>type<TAB>rooms<TAB>floor"
// rent: "3 חדרים: 4,250 ₪" under "מחיר השכרה חציוני" = median closed rent per room count in the neighborhood
function fzNadlanParse(txt) {
  const t = String(txt || '').replace(/\r/g, '').replace(/ /g, ' '), deals = [], skip = { part: 0, approx: 0, other: 0 };
  const re = /(?:^|\n)\s*\d+\t([^\t\n]+)\t(\d+(?:\.\d+)?)\t(\d{2})\/(\d{2})\/(\d{4})\s*\t?\s*(~\s*)?₪?\s*([\d,]{5,})\s*₪?\s*(עסקה בחלקים)?\s*\t\s*([\d-]+)?\t([^\t\n]*)\t([\d.]*)\t([^\t\n]*)/g;
  let m; while ((m = re.exec(t))) {
    const sqm = +m[2], price = +m[7].replace(/,/g, ''), type = m[10].trim();
    if (m[8]) { skip.part++; continue; } if (m[6]) { skip.approx++; continue; }
    if (!(sqm >= 25) || !(price >= 2e5) || (type && !/דירה|דירת|פנטהאוז|דופלקס|קוטג|דו משפחתי/.test(type))) { skip.other++; continue; }
    deals.push({ addr: m[1].trim(), sqm, date: `${m[3]}.${m[4]}.${m[5]}`, price, gush: (m[9] || '').trim(), type, rooms: m[11], floor: m[12].trim() });
  }
  const rent = {}, ri = t.indexOf('מחיר השכרה חציוני');
  if (ri >= 0) { const seg = t.slice(ri, ri + 400); ['3', '4', '5'].forEach((k) => { const r = seg.match(new RegExp(k + '\\s*חדרים:\\s*([\\d,]+)\\s*₪')); if (r) rent[k] = +r[1].replace(/,/g, ''); }); }
  return { deals, skip, rent };
}
function fzNadlanAdd(A, txt) {
  const P = fzNadlanParse(txt); let add = 0, dup = 0;
  A.comps = A.comps || [];
  P.deals.forEach((d) => { if (A.comps.some((x) => x[2] === d.price && Math.abs(x[1] - d.sqm) < 1)) { dup++; return; }
    A.comps.push([`${d.addr}${d.rooms ? ` · ${d.rooms} חד'` : ''}${d.floor ? ` · קומה ${d.floor}` : ''} · נדל"ן ממשלתי${d.gush ? ' ' + d.gush : ''}`, d.sqm, d.price, d.date, 'https://www.nadlan.gov.il']); add++; });
  const rk = Object.keys(P.rent); A.rent = A.rent || {}; rk.forEach((k) => { A.rent[k] = A.rent[k] || {}; A.rent[k].gv = P.rent[k]; });
  if (!add && !dup && !rk.length) return '';
  if (add || rk.length) { A.srcd = A.srcd || {}; A.srcd.nadlan = TODAY_ISO; }
  const sk = P.skip.part + P.skip.approx + P.skip.other;
  return [add ? `נקלטו ${add} עסקאות` : (dup ? 'כל העסקאות כבר היו ברשימה' : ''), dup && add ? `${dup} כבר היו` : '', sk ? `דילגתי על ${sk} (${[P.skip.part && P.skip.part + ' בחלקים', P.skip.approx && P.skip.approx + ' במחיר משוער', P.skip.other && P.skip.other + ' לא דירה או חסר נתון'].filter(Boolean).join(', ')})` : '',
    rk.length ? `שכירות בפועל: ${rk.map((k) => `${k} חד' ${fzM(P.rent[k])}`).join(', ')}` : ''].filter(Boolean).join(' · ');
}
function fzRest(A) {
  const c = A.comps || [], src = A.sources || [], mis = A.missing || [], notes = A.notes || [];
  return `<div class="grid g-2 fz-two">
   <div class="card fade-in"><div class="fz-ch"><h3>עסקאות אמת להשוואה</h3>${fzCan() ? `<button type="button" class="btn glass" data-fz="cedit">${FZ_UI.cedit ? 'סיום' : 'עריכה'}</button>` : ''}</div>
    <p class="fz-note">מהן נגזר השווי למ"ר שלפיו מוכרים בחישוב. כדאי לבחור דירות חדשות או חדשות יחסית, באותה שכונה, מהשנה האחרונה.</p>
    ${fzCan() ? (FZ_UI.paste ? `<div class="fz-pst"><p class="fz-note">1. פותחים את השכונה ב<a href="https://www.nadlan.gov.il" target="_blank" rel="noopener noreferrer">אתר הנדל"ן הממשלתי</a> (אפשר לסנן קודם לפי מספר חדרים). 2. Ctrl+A ואז Ctrl+C. 3. מדביקים כאן. אפשר להדביק כמה עמודים, וגם את לשונית השכירות.</p><textarea data-fz-paste rows="5" placeholder="הדביקו כאן את הדף"></textarea><div class="fz-pstb"><button type="button" class="btn primary" data-fz="pastego">קליטה</button><button type="button" class="btn glass" data-fz="paste">ביטול</button></div></div>`
      : `<button type="button" class="btn glass fz-pstk" data-fz="paste">${ic('plus', 14)} הדבקה מאתר הנדל"ן הממשלתי</button>`) : ''}
    ${FZ_UI.cedit && fzCan() ? `<div class="fz-ced">${c.map((x, i) => `<div class="fz-cer">${fzX('comps.' + i + '.0', x[0], '', 'כתובת, חדרים, קומה')}${fzX('comps.' + i + '.1', x[1], 'n', 'מ"ר')}${fzX('comps.' + i + '.2', x[2], 'n', 'מחיר ₪')}${fzX('comps.' + i + '.3', x[3], '', 'תאריך')}<button type="button" class="btn" data-fz="cdel" data-i="${i}" aria-label="מחיקה">✕</button></div>`).join('')}<button type="button" class="btn glass" data-fz="cadd">${ic('plus', 14)} עסקה</button></div>`
    : c.length ? (() => { const ok = c.filter((x) => x[1] > 0 && x[2] > 0), o = fzOut(ok); return `<div class="fz-comps">${c.map((x) => { const j = ok.indexOf(x), out = j >= 0 && o[j]; return `<div class="fz-cp${out ? ' fz-cpo' : ''}"><span>${esc(x[0])}<small>${esc(x[3])} · ${x[1]} מ"ר${out ? ' · חריגה, לא נספרת' : ''}</small></span><b>${fzM(x[2])}<small>${fzM(x[2] / x[1])} למ"ר</small></b></div>`; }).join('')}</div>`; })() : '<p class="fz-note">אין עדיין עסקאות. בלי עסקאות, החישוב חוזר לדוח 0 של היזם.</p>'}</div>
   <div class="card fade-in"><h3>מה חסר כדי להעלות את הציון</h3>${mis.length ? `<ul class="fz-ul">${mis.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : '<p class="fz-note">לא חסר כלום.</p>'}
    ${notes.length ? `<h3 class="fz-h3b">הנחות שאושרו</h3><ul class="fz-ul">${notes.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
    ${src.length ? `<h3 class="fz-h3b">מקורות</h3><ul class="fz-ul fz-src">${src.map((s) => `<li>${s[1] ? `<a href="${esc(s[1])}" target="_blank" rel="noopener noreferrer">${esc(s[0])}</a>` : esc(s[0])} <small>${esc(s[2] || '')}</small></li>`).join('')}</ul>` : ''}</div></div>`;
}
function fzNewForm() {
  const N = FZ_UI.nw, H = FZ_UI.newHdr || [], opt = (sel) => `<option value="">—</option>${H.map((h, i) => `<option value="${i}" ${String(sel) === String(i) ? 'selected' : ''}>${esc(h)}</option>`).join('')}`;
  return `<div class="card fz-new fade-in"><h3>ניתוח חדש</h3><div class="fz-ng">
   <label class="fz-in"><span>שם הפרויקט</span><input type="text" maxlength="80" data-fz-n="name" value="${esc(N.name || '')}"></label>
   <label class="fz-in"><span>כתובת ושכונה</span><input type="text" maxlength="120" data-fz-n="addr" value="${esc(N.addr || '')}"></label>
   <label class="fz-in"><span>יזם</span><input type="text" maxlength="80" data-fz-n="dev" value="${esc(N.dev || '')}"></label>
   <label class="fz-in"><span>מחירון (Excel)</span><input type="file" accept=".xlsx,.xls,.csv" data-fz-file></label></div>
   ${H.length ? `<div class="fz-ng"><label class="fz-in"><span>עמודת המחיר שלנו</span><select data-fz-n="cOur">${opt(N.cOur)}</select></label><label class="fz-in"><span>עמודת השווי (דוח 0)</span><select data-fz-n="cVal">${opt(N.cVal)}</select></label><label class="fz-in"><span>עמודת השטח</span><select data-fz-n="cArea">${opt(N.cArea)}</select></label><label class="fz-in"><span>עמודת החדרים</span><select data-fz-n="cRooms">${opt(N.cRooms)}</select></label></div>
    <small class="fz-note">נמצאו ${FZ_UI.newUnits.length} שורות. רק שורות שיש בהן מחיר שלנו נכנסות לניתוח.</small>` : '<small class="fz-note">המערכת מזהה לבד את העמודות. אחרי הטעינה בוחרים מה המחיר שלנו ומה השווי.</small>'}
   <div class="fz-aibox"><b>✨ אוטומטי: שם הפרויקט + קבצים, וה-AI עושה את השאר</b><label class="fz-in"><span>קבצי הפרויקט (מחירון, מצגת, בקשת רכישה, מפרט, תוכניות)</span><input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.png,.jpg,.jpeg,.webp" data-fz-ainew></label>${(FZ_UI.aiFiles || []).length ? `<small class="fz-note">${FZ_UI.aiFiles.length} קבצים: ${esc(FZ_UI.aiFiles.map((f) => f.name).join(', '))}</small>` : ''}
    <div class="fz-acts"><button type="button" class="btn primary" data-fz="aicreate">יצירה אוטומטית עם AI</button></div></div>
   <div class="fz-acts"><button type="button" class="btn" data-fz="create">יצירה ידנית מהמחירון</button><button type="button" class="btn" data-fz="newx">ביטול</button></div></div>`;
}
function vFeas() {
  const F = fzState(), A = fzCur(), can = fzCan();
  const head = `<div class="head fade-in"><div><h1>ניתוח כדאיות <em>לפרויקט</em></h1><p>מכניסים את נתוני הפרויקט, והמערכת בודקת ונותנת ציון מ-0 עד 100, עם הסבר לכל נקודה</p></div>${can && !FZ_UI.nw ? `<div class="acts"><button type="button" class="btn dark" data-fz="new">${ic('plus', 15)} ניתוח חדש</button></div>` : ''}</div>`;
  // two or more analyses: the final scores side by side; a click opens that project
  const tabs = F.list.length > 1 ? `<div class="fz-cmp fade-in">${F.list.map((a) => { const r = fzScore(a); return `<button type="button" data-fz="sel" data-v="${esc(a.id)}" class="card fz-cmpc ${A && a.id === A.id ? 'on' : ''}">${fzRing(r.score, r.verdict[0])}<span><b>${esc(a.name)}</b><span class="chip ${r.verdict[0]}">${r.verdict[1]}</span><small>ביטחון ${Math.round(r.conf * 100)}% · IRR דירה יחידה ${fzP(r.st.irr1)} · דירה נוספת ${fzP(r.st.irr2)}</small><small>בשיטה הקודמת: ${fzScoreOld(a).score}</small></span></button>`; }).join('')}</div>` : '';
  if (!A) return head + (FZ_UI.nw ? fzNewForm() : `<div class="card"><p>אין עדיין ניתוחים.</p></div>`);
  const R = fzScore(A);
  return head + (FZ_UI.nw ? fzNewForm() : '') + tabs + fzHero(A, R) + fzAiCard(A) + fzStages(A) + fzIdCard(A) + fzMats(A) + `<div class="fz-grid">${fzAxes(A, R)}${fzFlags(A)}</div>` + fzPlans(A, R) + fzFin(A, R) + fzRents(A) + fzDeal(A, R) + fzUnits(A, R) + fzRest(A) + fzSrcs(A)
    + (can && !(typeof FZ_SEEDS !== 'undefined' ? FZ_SEEDS : []).some((x) => x.id === A.id) ? `<div class="fz-acts"><button type="button" class="btn" data-fz="del">מחיקת הניתוח</button></div>` : '');
}
// ---- price-list upload: find the header row (has "שטח"), guess the columns, keep every row with a number in "our price"
function fzSheet(file) {
  const rd = new FileReader();
  rd.onload = () => { try {
    const wb = XLSX.read(new Uint8Array(rd.result), { type: 'array' }), ws = wb.Sheets[wb.SheetNames[0]], rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
    const hi = rows.findIndex((r) => r && r.some((c) => /שטח/.test(String(c || ''))));
    if (hi < 0) { toast('לא נמצאה שורת כותרות עם "שטח"'); return; }
    const H = rows[hi].map((c, i) => String(c == null ? 'עמודה ' + (i + 1) : c).trim()), f = (re) => { const i = H.findIndex((h) => re.test(h)); return i < 0 ? '' : i; };
    let last = [];   // merged cells (building, floor) are empty below their first row: carry them down
    FZ_UI.newUnits = rows.slice(hi + 1).filter((r) => r && r.some((c) => c != null)).map((r) => { const o = r.map((c, i) => (c == null && i < 2 ? last[i] : c)); last = o; return o; });
    FZ_UI.newHdr = H;
    Object.assign(FZ_UI.nw, { cOur: f(/קבוצה|שלנו|1%/), cVal: f(/דוח ?0|אפס/), cArea: f(/שטח מכר|שטח/), cRooms: f(/חדרים/), cB: f(/בניין/), cF: f(/קומה/), cA: f(/דירה/), cT: f(/טיפוס/), cD: f(/כיוון/), cBal: f(/מרפסת|גינה/), cMk: f(/שיווק/) });
    render();
  } catch (e) { toast('הקובץ לא נקרא: ' + (e && e.message || e)); } };
  rd.readAsArrayBuffer(file);
}
function fzUnitsFrom(rows, N) {
  const num = (v) => { const n = +String(v == null ? '' : v).replace(/[^\d.\-]/g, ''); return isFinite(n) && n > 0 ? n : null; }, at = (r, k) => (N[k] === '' || N[k] == null ? null : r[+N[k]]);
  return (rows || []).map((r) => [at(r, 'cB') ?? '', at(r, 'cF') ?? '', at(r, 'cA') ?? '', at(r, 'cT') ?? '', at(r, 'cRooms') ?? '', at(r, 'cD') ?? '', num(at(r, 'cArea')), num(at(r, 'cBal')), num(at(r, 'cVal')), num(at(r, 'cMk')), num(at(r, 'cOur'))]).filter((u) => u[10] && u[6]);
}
function fzBuild(N, rows) {
  const units = fzUnitsFrom(rows, N);
  return { id: 'fz' + Date.now().toString(36), name: N.name.trim(), addr: (N.addr || '').trim(), dev: (N.dev || '').trim(), checked: TODAY_ISO, by: ME && ME.name || '', idc: { name: N.name.trim(), dev: (N.dev || '').trim(), street: (N.addr || '').trim() }, summary: '', facts: [], crit: {}, ev: {},
    flags: FZ_SEED.flags.map((f) => [f[0], 'u', '']), units, sold: [], comps: [], sources: [], missing: ['למלא את הבדיקות בכל ציר (עריכת בדיקות)'], notes: [],
    deal: { unit: units[0] ? fzUnitKey(units[0]) : '', appr: 0.03, rentBy: { 3: 5200, 4: 6000, 5: 7000 }, rate: 0.05, years: 30, occ: 2, hold: 5, vac: 0.05, track: '10' }, tracks: [['10', '10% בחתימה', 0.10], ['20', '20% בחתימה', 0.20]] };
}
function fzCreate() {
  const N = FZ_UI.nw; if (!N.name || !N.name.trim()) { toast('צריך שם פרויקט'); return; }
  const A = fzBuild(N, FZ_UI.newUnits || []), units = A.units;
  const F = fzState(); F.list.unshift(A); F.sel = A.id; FZ_UI.nw = null; FZ_UI.newUnits = FZ_UI.newHdr = null; FZ_UI.edit = true; save(); render(); toast(`נוצר ניתוח עם ${units.length} דירות`);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-fz]'); if (!b || cur() !== 'feas') return;
  const k = b.dataset.fz, A = fzCur(), F = fzState();
  if (k === 'edit') { FZ_UI.edit = !FZ_UI.edit; render(); return; }
  if (k === 'new') { FZ_UI.nw = {}; render(); return; }
  if (k === 'newx') { FZ_UI.nw = null; FZ_UI.newUnits = FZ_UI.newHdr = null; render(); return; }
  if (k === 'create') { fzCreate(); return; }
  if (k === 'aicreate') { fzAiCreate(); return; }
  if (k === 'sel') { F.sel = b.dataset.v; save(); render(); return; }
  if (!A || !fzCan() && k !== 'track' && k !== 'unit') return;
  if (k === 'cyc') { const o = { u: 'y', y: 'n', n: 'u' }; A.crit = A.crit || {}; A.crit[b.dataset.id] = o[A.crit[b.dataset.id] || 'u']; fzAiResolve(A, 'crit.' + b.dataset.id); save(); render(); return; }
  if (k === 'track') { A.deal.track = b.dataset.v; save(); render(); return; }
  if (k === 'aiweb') { fzAiRun(A, null, false); return; }
  if (k === 'aiok') { Object.entries(A.aiq || {}).forEach(([p, q]) => { if (!(A.aic || {})[p]) q.ok = TODAY_ISO; }); save(); render(); toast(A.aic ? 'נתוני ה-AI אושרו. הסתירות נשארו להחלטה שלך.' : 'נתוני ה-AI אושרו'); return; }
  if (k === 'cedit') { FZ_UI.cedit = !FZ_UI.cedit; render(); return; }
  if (k === 'paste') { FZ_UI.paste = !FZ_UI.paste; render(); if (FZ_UI.paste) { const x = document.querySelector('[data-fz-paste]'); if (x) x.focus(); } return; }
  if (k === 'pastego') { const x = document.querySelector('[data-fz-paste]'); const m = fzNadlanAdd(A, x ? x.value : ''); if (!m) { toast('לא נמצאו עסקאות או שכירות בטקסט. צריך להעתיק את כל הדף (Ctrl+A).'); return; } FZ_UI.paste = false; save(); render(); toast(m); return; }
  if (k === 'cadd') { A.comps = A.comps || []; A.comps.push(['', null, null, '']); save(); render(); return; }
  if (k === 'cdel') { A.comps.splice(+b.dataset.i, 1); save(); render(); return; }
  if (k === 'vmode') { A.deal.vmode = b.dataset.v; save(); render(); return; }
  if (k === 'stg') { const i = +b.dataset.i; A.stg = A.stg || {}; if (A.stg[i]) delete A.stg[i]; else A.stg[i] = { d: TODAY_ISO, by: ME && ME.name || '' }; save(); render(); return; }
  if (k === 'mat') { A.mat = A.mat || {}; A.mat.l = A.mat.l || {}; const id = b.dataset.id; if (A.mat.l[id]) delete A.mat.l[id]; else A.mat.l[id] = TODAY_ISO; save(); render(); return; }
  if (k === 'src') { A.srcd = A.srcd || {}; const id = b.dataset.id; if (A.srcd[id]) delete A.srcd[id]; else A.srcd[id] = TODAY_ISO; save(); render(); return; }
  if (k === 'unit') { A.deal.unit = b.dataset.v; save(); render(); const d = document.querySelector('.fz-deal'); if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (k === 'del') { F.list = F.list.filter((a) => a.id !== A.id); F.sel = null; save(); render(); toast('הניתוח נמחק'); }
});
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.matches || cur() !== 'feas') return; const A = fzCur();
  if (t.matches('[data-fz-file]') && t.files && t.files[0]) { fzSheet(t.files[0]); return; }
  if (t.matches('[data-fz-ainew]') && FZ_UI.nw) { FZ_UI.aiFiles = [...(t.files || [])]; const x = FZ_UI.aiFiles.find((f) => /\.(xlsx|xls|csv)$/i.test(f.name)); if (x) fzSheet(x); else render(); return; }
  if (t.matches('[data-fz-aif]') && A && t.files && t.files.length) { fzAiRun(A, [...t.files], false); return; }
  if (t.matches('[data-fz-n]') && FZ_UI.nw) { FZ_UI.nw[t.dataset.fzN] = t.value; if (/^c/.test(t.dataset.fzN)) render(); return; }
  if (!A) return;
  if (t.matches('[data-fz-d]')) { const k = t.dataset.fzD, D = A.deal;
    if (k === 'unit') D.unit = t.value;
    else if (k === 'rent') { const u = (A.units || []).find((x) => fzUnitKey(x) === D.unit); const v = +t.value; if (u && v > 0) { D.rentBy = { ...(D.rentBy || {}) }; D.rentBy[String(parseInt(u[4], 10))] = v; } }
    else if (k === 'shev') D.shev = t.checked ? 1 : 0;
    else if (k === 'mktSqm') { const v = +t.value; D.mktSqm = isFinite(v) && v > 0 ? v : 0; }
    else { const v = +t.value; if (t.value !== '' && isFinite(v) && v >= 0) D[k] = FZ_PCT.includes(k) ? v / 100 : v; }
    save(); render(); return; }
  if (t.matches('[data-fz-rb]') && fzCan()) { const v = +t.value; A.deal.rentBy = { ...(A.deal.rentBy || {}) }; if (v > 0) A.deal.rentBy[t.dataset.fzRb] = v; else delete A.deal.rentBy[t.dataset.fzRb]; save(); render(); return; }
  if (t.matches('[data-fz-x]') && fzCan()) { // dotted path inside the analysis; numbers re-score the page
    const ks = t.dataset.fzX.split('.'), n = t.dataset.t === 'n'; let o = A; ks.slice(0, -1).forEach((k) => { o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o = o[k]; });
    const v = t.value.trim(), last = ks[ks.length - 1]; if (v === '') delete o[last]; else o[last] = n ? +v : v; fzAiResolve(A, t.dataset.fzX); save(); if (n) render(); return; }
  if (t.matches('[data-fz-ev]') && fzCan()) { A.ev = A.ev || {}; A.ev[t.dataset.fzEv] = t.value.trim(); save(); return; }
  if (t.matches('[data-fz-fl]') && fzCan()) { A.flags[+t.dataset.fzFl][1] = t.value; save(); render(); }
});
document.addEventListener('toggle', (e) => { const t = e.target; if (t && t.dataset && t.dataset.fzSec) FZ_UI.open[t.dataset.fzSec] = t.open; }, true);
document.addEventListener('input', (e) => { const t = e.target; if (t.matches && t.matches('[data-fz-n]') && FZ_UI.nw && !/^c/.test(t.dataset.fzN)) FZ_UI.nw[t.dataset.fzN] = t.value; });
(function () {
  // managers edit; sellers get it read-only (fzCan), shown only where their menu lists it (Snir, Orel 2026-11-24)
  ['manager', 'seller'].forEach((r) => { const v = VIEWS[r]; if (v && !v.some((x) => x.id === 'feas')) { const i = v.findIndex((x) => x.id === 'projects'); v.splice(i >= 0 ? i + 1 : v.length, 0, { id: 'feas', name: 'ניתוח כדאיות לפרויקט', ic: 'target', grp: 'ראשי' }); } });
  R.feas = vFeas;
})();

// ---- AI auto-fill (Orel 24.11.2026: "type as little as possible, the AI does everything").
// Files -> ID card, payment terms, price-list columns, checks the files answer. Web -> developer finances, city plans + renewal,
// real deals + rents. AI only fills what is still empty / unknown, never touches what a manager set, never marks a red flag OK.
// Every AI value is listed in A.aiq (path -> source) and tagged "AI" until approved.
var FZ_AI = { run: null };
var FZ_AI_TASKS = [['files', 'קריאת הקבצים'], ['fin', 'דוחות היזם'], ['city', 'העיר והתוכניות'], ['market', 'עסקאות ושכירות']];
var FZ_AI_FILE_MAX = 17e6, FZ_AI_BATCH = 12e6;   // one file up to 17MB (fits the 24MB request), files sent in groups of up to 12MB
// split the parts into requests: text first (price list, Word), then PDFs / images by size
function fzAiBatches(parts) {
  const sz = (p) => (p.data ? p.data.length * 0.75 : (p.text || '').length * 2), out = [];
  parts.slice().sort((a, b) => (a.type === 'text' ? 0 : 1) - (b.type === 'text' ? 0 : 1)).forEach((p) => {
    const last = out[out.length - 1];
    if (last && last.sz + sz(p) <= FZ_AI_BATCH && last.parts.length < 12) { last.parts.push(p); last.sz += sz(p); } else out.push({ parts: [p], sz: sz(p) }); });
  return out.map((b) => b.parts);
}
function fzB64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); }
// files -> parts for the server: PDF and images as they are, spreadsheets and Word as text
async function fzAiParts(files) {
  const parts = [], skipped = []; let total = 0, sheet = null;
  for (const f of [...files].slice(0, 12)) {
    const n = f.name || 'קובץ', buf = await f.arrayBuffer(), ext = (n.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    try {
      if (/^(xlsx|xls|csv)$/i.test(ext)) { const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
        if (!sheet) sheet = wb;   // the first spreadsheet is the price list
        parts.push({ type: 'text', name: n, text: wb.SheetNames.slice(0, 4).map((s) => `גיליון ${s}:\n` + XLSX.utils.sheet_to_csv(wb.Sheets[s])).join('\n').slice(0, 120000) }); continue; }
      if (/^docx$/i.test(ext)) { const z = XLSX.CFB.read(new Uint8Array(buf), { type: 'array' }), d = XLSX.CFB.find(z, 'word/document.xml');
        const xml = new TextDecoder().decode(d.content); parts.push({ type: 'text', name: n, text: xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').slice(0, 120000) }); continue; }
      if (buf.byteLength > FZ_AI_FILE_MAX) { skipped.push(n + ' (גדול מ-17MB)'); continue; }
      if (/^pdf$/i.test(ext)) { parts.push({ type: 'pdf', name: n, data: fzB64(buf) }); total += buf.byteLength; continue; }
      if (/^(png|jpe?g|webp|gif)$/i.test(ext)) { parts.push({ type: 'image', name: n, media: f.type || 'image/' + ext.toLowerCase().replace('jpg', 'jpeg'), data: fzB64(buf) }); total += buf.byteLength; continue; }
      skipped.push(n);
    } catch (e) { skipped.push(n); }
  }
  return { parts, skipped, sheet };
}
function fzAiMark(A, path, src) { A.aiq = A.aiq || {}; A.aiq[path] = { src: String(src || '').slice(0, 300), at: TODAY_ISO }; }
function fzAiPending(A) { return [...new Set(Object.keys(A.aiq || {}).filter((k) => !A.aiq[k].ok).concat(Object.keys(A.aic || {})))]; }
var FZ_YN = { y: 'כן', n: 'לא', u: 'לא ידוע' };
function fzAicText(list) { return (list || []).map((x) => `${FZ_YN[x.s] || x.s}: ${x.ev || ''}${x.src ? ' (מקור: ' + x.src + ')' : ''}`).join('\n'); }
function fzAiTag(A, path) { const c = (A.aic || {})[path]; if (c) return `<span class="fz-ai fz-aix" title="${esc('המקורות סותרים. צריך להחליט:\n' + fzAicText(c))}">⚠ סתירה</span>`;
  const q = (A.aiq || {})[path]; return q && !q.ok ? `<span class="fz-ai" title="${esc(q.src ? 'מקור: ' + q.src : 'מולא על ידי AI')}">AI</span>` : ''; }
function fzAiResolve(A, path) { if (A.aic && A.aic[path]) { delete A.aic[path]; if (!Object.keys(A.aic).length) delete A.aic; } if (A.aiq && A.aiq[path]) A.aiq[path].ok = TODAY_ISO; }
function fzNum(v) { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : null; }
// merge one AI answer into the analysis (only empty / unknown places)
function fzAiApply(A, out, isNew) {
  if (!out) return 0; let n = 0;
  (out.idc || []).forEach((x) => { const k = x && x.key, v = x && String(x.value || '').trim(); if (!k || !v || !FZ_IDC.some((f) => f[0] === k && f[2] !== 'h')) return;
    A.idc = A.idc || {}; if (String(A.idc[k] || '').trim()) return; A.idc[k] = v.slice(0, 2000); fzAiMark(A, 'idc.' + k, x.src); n++; });
  (out.crit || []).forEach((x) => { const id = x && x.id; if (!id || !/^(y|n)$/.test(x.s) || !FZ_AXES.some((a) => a.c.some((c) => c[0] === id))) return;
    A.crit = A.crit || {}; A.ev = A.ev || {}; const path = 'crit.' + id, cur = A.crit[id], q = (A.aiq || {})[path], nx = { s: x.s, ev: String(x.ev || '').slice(0, 200), src: String(x.src || '').slice(0, 160) };
    if (A.aic && A.aic[path]) { if (!A.aic[path].some((c) => c.s === nx.s && c.src === nx.src)) A.aic[path] = A.aic[path].concat([nx]).slice(0, 4); return; }
    if (cur && cur !== 'u') { if (cur === x.s) return;
      // sources disagree: show both. Two AI answers -> unknown until a manager decides; a manager's answer stays as it is
      A.aic = A.aic || {}; A.aic[path] = [{ s: cur, ev: String(A.ev[id] || '').slice(0, 200), src: q && !q.ok ? q.src : 'הוזן ידנית' }, nx];
      if (q && !q.ok) A.crit[id] = 'u'; n++; return; }
    A.crit[id] = x.s;
    A.ev[id] = String(x.ev || '').slice(0, 260) + (x.src ? ` · מקור: ${String(x.src).slice(0, 120)}` : ''); fzAiMark(A, 'crit.' + id, x.src); n++; });
  if (out.fin) { A.fin = A.fin || {}; ['cap', 'cash', 'cr', 'de', 'rev1', 'rev2', 'rev3', 'np1', 'np2', 'np3'].forEach((k) => { const v = fzNum(out.fin[k]);
    if (v == null || (A.fin[k] !== undefined && A.fin[k] !== '')) return; A.fin[k] = v; fzAiMark(A, 'fin.' + k, out.finSrc); n++; });
    if (out.finSrc && !A.fin.src) A.fin.src = String(out.finSrc).slice(0, 300); }
  if (out.ur) { A.ur = A.ur || {}; ['pop', 'exec', 'permits', 'done', 'planned'].forEach((k) => { const v = fzNum(out.ur[k]);
    if (v == null || (A.ur[k] !== undefined && A.ur[k] !== '')) return; A.ur[k] = v; fzAiMark(A, 'ur.' + k, out.urSrc); n++; }); }
  if (out.plinks) Object.entries(out.plinks).forEach(([id, u]) => { if (/^https:\/\//.test(String(u)) && FZ_PLANS.some((p) => p[0] === id)) { A.pl = A.pl || {}; if (!A.pl[id]) A.pl[id] = String(u).slice(0, 300); } });
  if (out.rent) { A.rent = A.rent || {}; ['3', '4', '5'].forEach((k) => { const r = out.rent[k] || {}; A.rent[k] = A.rent[k] || {};
    ['y2', 'n', 'md'].forEach((f) => { const v = fzNum(r[f]); if (v == null || v <= 0 || A.rent[k][f]) return; A.rent[k][f] = v; fzAiMark(A, `rent.${k}.${f}`, out.rentSrc); n++; }); }); }
  if (Array.isArray(out.comps)) { A.comps = A.comps || []; out.comps.forEach((c) => { const sqm = fzNum(c && c.sqm), pr = fzNum(c && c.price); if (!sqm || !pr || sqm < 25 || pr < 2e5) return;
    const d = String(c.desc || '').slice(0, 120); if (A.comps.some((x) => x[2] === pr && Math.abs(x[1] - sqm) < 1)) return;
    A.comps.push([d + ' · AI', sqm, pr, String(c.date || '').slice(0, 20), /^https:\/\//.test(String(c.url)) ? String(c.url).slice(0, 300) : '']); fzAiMark(A, 'comps.' + (A.comps.length - 1), c.url); n++; }); }
  if (out.deal && isNew) { const D = A.deal; if (out.deal.occYears > 0 && out.deal.occYears < 12) { D.occ = Math.round(out.deal.occYears * 2) / 2; D.hold = D.occ + 3; fzAiMark(A, 'deal.occ', 'קבצי הפרויקט'); n++; }
    if (out.deal.indexShare != null && out.deal.indexShare >= 0 && out.deal.indexShare <= 1) { D.idxShare = out.deal.indexShare; fzAiMark(A, 'deal.idxShare', 'קבצי הפרויקט'); n++; }
    const tr = (out.deal.tracks || []).filter((t) => t && t.sign > 0 && t.sign < 1).slice(0, 4);
    if (tr.length) { A.tracks = tr.map((t, i) => [String(i + 1), String(t.label || Math.round(t.sign * 100) + '% בחתימה').slice(0, 40), t.sign]); D.track = '1'; fzAiMark(A, 'tracks', 'קבצי הפרויקט'); n++; } }
  if (out.summary && !A.summary) { A.summary = String(out.summary).slice(0, 600); n++; }
  if (Array.isArray(out.facts) && !(A.facts || []).length) A.facts = out.facts.slice(0, 6).map((x) => String(x).slice(0, 80));
  if (Array.isArray(out.missing) && out.missing.length) A.missing = [...new Set((A.missing || []).filter((m) => !/עריכת בדיקות/.test(m)).concat(out.missing.map((x) => String(x).slice(0, 160))))].slice(0, 12);
  if (Array.isArray(out.sources)) { A.sources = A.sources || []; out.sources.slice(0, 12).forEach((s) => { if (s && /^https:\/\//.test(String(s.url)) && !A.sources.some((x) => x[1] === s.url)) A.sources.push([String(s.label || s.url).slice(0, 100) + ' (AI)', String(s.url).slice(0, 300), String(s.date || TODAY_ISO).slice(0, 20)]); }); }
  return n;
}
function fzAiErr(e) { const m = String(e && e.message || e); return /rate_limited/.test(m) ? 'הגעת למכסת ה-AI לשעה. נסו שוב בעוד שעה.' : /unauthorized|419/.test(m) ? 'אין הרשאה (רק מנהלים, אחרי קוד אימות)' : /not_configured/.test(m) ? 'מפתח ה-AI לא מוגדר בשרת' : /VIEWAS|צפייה/.test(m) ? 'מצב צפייה: לא מריצים AI' : 'לא הצליח (' + m.slice(0, 60) + ')'; }
// run: files (optional) then the 3 web searches in parallel; the screen shows each step
async function fzAiRun(A, files, isNew) {
  if (typeof __LIVE === 'undefined' || !__LIVE.fzAi) { toast('ה-AI זמין רק במערכת החיה'); return; }
  if (FZ_AI.run) { toast('ה-AI כבר עובד על ניתוח'); return; }
  const id = A.id, st = {}, get = () => fzState().list.find((a) => a.id === id);
  FZ_AI.run = { id, st }; render();
  const base = { name: A.name, addr: A.addr, city: (A.idc && A.idc.city) || '', dev: A.dev || (A.idc && A.idc.dev) || '' };
  const tot = {};
  const step = async (k, body, part) => { st[k] = ['run', 'עובד...' + (part || '')]; render();
    try { const out = await __LIVE.fzAi({ ...base, ...body }), X = get(); if (!X) return; const n = fzAiApply(X, out, isNew && k === 'files'); tot[k] = (tot[k] || 0) + n; st[k] = ['ok', tot[k] ? `מולאו ${tot[k]} נתונים` : 'לא נמצא מידע חדש']; save(); }
    catch (e) { st[k] = ['bad', fzAiErr(e)]; }
    render(); };
  if (files && files.length) { const { parts, skipped } = await fzAiParts(files); if (skipped.length) toast('לא נקראו: ' + skipped.join(', '));
    const bs = fzAiBatches(parts); for (let i = 0; i < bs.length; i++) await step('files', { mode: 'files', parts: bs[i] }, bs.length > 1 ? ` (${i + 1}/${bs.length})` : ''); }
  const X = get(); if (X) Object.assign(base, { dev: X.dev || (X.idc && X.idc.dev) || base.dev, addr: [X.addr, X.idc && X.idc.street, X.idc && X.idc.hood].filter(Boolean).join(', ') || base.addr,
    hint: [].concat(X.facts || [], X.idc && X.idc.transport ? ['תחבורה: ' + X.idc.transport] : []).join(' | ').slice(0, 1500) });
  await Promise.all(['fin', 'city', 'market'].map((k) => step(k, { mode: 'web', task: k })));
  FZ_AI.run = null; const Y = get(); if (Y) { Y.aiAt = TODAY_ISO; save(); } render(); toast('ה-AI סיים. כל נתון מסומן AI עם המקור שלו.');
}
function fzAiCard(A) {
  const R = FZ_AI.run && FZ_AI.run.id === A.id ? FZ_AI.run : null, pend = fzAiPending(A).length, can = fzCan();
  return `<div class="card fz-aic fade-in"><div class="fz-ch"><h3>✨ מילוי אוטומטי עם AI</h3>${pend ? `<span class="chip warm">${pend} נתונים של AI מחכים לאישור</span>` : ''}</div>
   <p class="fz-note">מעלים את קבצי הפרויקט (מחירון, מצגת, בקשת רכישה, מפרט, תוכניות). ה-AI קורא אותם, מחפש ברשת את דוחות היזם, תוכניות העיר, עסקאות ושכירות, וממלא רק מה שעוד ריק. ליד כל נתון: תגית AI ומקור.</p>
   ${R ? `<div class="fz-ais">${FZ_AI_TASKS.filter(([k]) => R.st[k]).map(([k, l]) => `<span class="fz-aist ${R.st[k][0]}">${R.st[k][0] === 'run' ? '⏳' : R.st[k][0] === 'ok' ? '✓' : '⚠️'} ${l}: ${esc(R.st[k][1])}</span>`).join('')}</div>`
    : can ? `<div class="fz-acts"><label class="btn primary fz-file">קבצים + חיפוש ברשת<input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.png,.jpg,.jpeg,.webp" data-fz-aif hidden></label><button type="button" class="btn glass" data-fz="aiweb">רק חיפוש ברשת</button>${pend ? `<button type="button" class="btn dark" data-fz="aiok">אישור כל נתוני ה-AI</button>` : ''}</div>` : ''}
   ${A.aic ? `<div class="fz-aibox fz-aicf"><b>⚠ סתירות בין מקורות (${Object.keys(A.aic).length}). ה-AI לא בחר, ההחלטה שלך:</b>${Object.entries(A.aic).map(([p, l]) => { const id = p.replace(/^crit\./, ''), c = FZ_AXES.flatMap((a) => a.c).find((x) => x[0] === id);
      return `<div class="fz-aicr"><b>${esc(c ? c[1] : p)}</b>${l.map((x) => `<div>• <b>${FZ_YN[x.s] || esc(x.s)}</b>: ${esc(x.ev || '')}${x.src ? ` <small>(${esc(x.src)})</small>` : ''}</div>`).join('')}</div>`; }).join('')}<small class="fz-note">סמנו כן / לא בבדיקה עצמה, והסתירה תיסגר.</small></div>` : ''}
   ${A.aiAt ? `<small class="fz-note">הרצה אחרונה: ${esc(A.aiAt.split('-').reverse().join('.'))}</small>` : ''}</div>`;
}
// automatic creation from the new-analysis form: name + files only
async function fzAiCreate() {
  const N = FZ_UI.nw; if (!N.name || !N.name.trim()) { toast('צריך שם פרויקט'); return; }
  const files = FZ_UI.aiFiles || []; if (!files.length) { toast('צריך להעלות לפחות קובץ אחד'); return; }
  const { parts, skipped, sheet } = await fzAiParts(files); if (skipped.length) toast('לא נקראו: ' + skipped.join(', '));
  let units = [], hdr = [];
  if (sheet) { const ws = sheet.Sheets[sheet.SheetNames[0]], rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }), hi = rows.findIndex((r) => r && r.some((c) => /שטח/.test(String(c || ''))));
    if (hi >= 0) { hdr = rows[hi].map((c, i) => String(c == null ? 'עמודה ' + (i + 1) : c).trim()); let last = [];
      units = rows.slice(hi + 1).filter((r) => r && r.some((c) => c != null)).map((r) => { const o = r.map((c, i) => (c == null && i < 2 ? last[i] : c)); last = o; return o; }); } }
  FZ_UI.newUnits = units; FZ_UI.newHdr = hdr;
  const A = fzBuild(N, units);   // created now with the regex guess; the AI's column choice replaces it below
  const F = fzState(); F.list.unshift(A); F.sel = A.id; FZ_UI.nw = null; FZ_UI.aiFiles = null; save(); render();
  if (typeof __LIVE === 'undefined' || !__LIVE.fzAi) { toast('ה-AI זמין רק במערכת החיה'); return; }
  FZ_AI.run = { id: A.id, st: { files: ['run', 'עובד...'] } }; render();
  const outs = [], bs = fzAiBatches(parts);
  for (let i = 0; i < bs.length; i++) { if (bs.length > 1) FZ_AI.run.st.files = ['run', `עובד... (${i + 1}/${bs.length})`]; render();
    try { outs.push(await __LIVE.fzAi({ mode: 'files', name: A.name, addr: A.addr, dev: A.dev, parts: bs[i] })); } catch (e) { FZ_AI.run.st.files = ['bad', fzAiErr(e)]; } }
  const out = outs.find((o) => o && o.cols && o.cols.our) || outs[0] || null;
  const X = fzState().list.find((a) => a.id === A.id);
  if (out && X) { const c = out.cols || {}, ix = (h) => (h ? hdr.findIndex((x) => x === String(h).trim()) : -1), M = {};
    [['cOur', 'our'], ['cVal', 'val'], ['cArea', 'area'], ['cRooms', 'rooms'], ['cB', 'building'], ['cF', 'floor'], ['cA', 'apt'], ['cT', 'type'], ['cD', 'dir'], ['cBal', 'balcony']].forEach(([k, a]) => { const i = ix(c[a]); if (i >= 0) M[k] = i; });
    if (M.cOur != null && hdr.length) { X.units = fzUnitsFrom(units, Object.assign({}, N, M)); X.deal.unit = X.units[0] ? fzUnitKey(X.units[0]) : ''; X.notes = (X.notes || []).concat([`עמודת המחיר שלנו נבחרה על ידי AI: "${hdr[M.cOur]}". ${String(c.note || '').slice(0, 200)}`]); }
    let n = fzAiApply(X, out, true); outs.forEach((o) => { if (o && o !== out) n += fzAiApply(X, o, true); }); FZ_AI.run.st.files = ['ok', `מולאו ${n} נתונים, ${X.units.length} דירות`]; save(); }
  FZ_AI.run = null; render();
  if (X) fzAiRun(X, null, false);
}
