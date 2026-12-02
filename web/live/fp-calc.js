// ---- live: Excel-exact calculations for "ליווי פיננסי" (Orel's files, 2026-11-17). Pure functions, no DOM.
// Every output names the Excel cell it reproduces. Appended inside the demo scope by build-live.mjs (function/var only)
// and loaded as-is by web/live/test/fp-excel.cjs, which checks each cell against LibreOffice's recalculation of the file.

// Excel financial functions (same sign rules as Excel)
function xPMT(rate, nper, pv, fv, type) {
  fv = fv || 0; type = type || 0;
  if (!nper) return NaN;
  if (rate === 0) return -(pv + fv) / nper;
  const p = Math.pow(1 + rate, nper);
  return -(rate * (pv * p + fv)) / ((1 + rate * type) * (p - 1));
}
function xFV(rate, nper, pmt, pv, type) {
  pv = pv || 0; type = type || 0;
  if (rate === 0) return -(pv + pmt * nper);
  const p = Math.pow(1 + rate, nper);
  return -(pv * p + pmt * (1 + rate * type) * (p - 1) / rate);
}
// Excel's power: a negative base gives a real root only for 1/odd (=(-8)^(1/3) is -2); otherwise #NUM! (NaN here)
function xPow(b, e) { if (b < 0) { const n = 1 / e, k = Math.round(n); if (Math.abs(n - k) < 1e-9 && Math.abs(k) % 2 === 1) return -Math.pow(-b, e); return NaN; } return Math.pow(b, e); }
function xNum(v) { if (typeof v === 'number') return isFinite(v) ? v : 0; const x = parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, '')); return isFinite(x) ? x : 0; }
function xSum(a) { return a.reduce((s, x) => s + xNum(x), 0); }

// ===================== אסטרטגיה פיננסית ("פורמט תכנון פיננסי.xlsx", first sheet) =====================
// rows 5..22 of the asset map, in order: [name, default liquidity, has "after" column]
var FPS_ASSETS = [
  ['עו"ש', 'נזיל', 1], ['פיקדון', 'נזיל', 1], ['קרן ביטחון', 'נזיל', 1], ['קרן כספית', 'נזיל', 1], ['עזרה מההורים', 'נזיל', 1],
  ['קופת גמל להשקעה', 'נזיל', 1], ['קרן השתלמות', 'נזיל', 1], ['חשבון מסחר עצמאי', 'נזיל', 1], ['הלוואות חברתיות', 'נזיל', 1],
  ['ביטקוין', 'נזיל', 1], ['קרקע', 'לא נזיל', 1], ['דירת מגורים', 'לא נזיל', 1], ['דירה 2', 'לא נזיל', 1], ['דירה 3', 'לא נזיל', 1],
  ['דירה 4', 'לא נזיל', 1], ['דירה 5', 'לא נזיל', 1], ['קופת גמל פנסיונית', 'לא נזיל', 0], ['פנסיה ', 'לא נזיל', 0]];
var FPS_LIAB = ['משכנתא 1', 'משכנתא 2', 'הלוואה 1', 'הלוואה 2', 'הלוואה 3'];          // rows 29..33
var FPS_XF = [['הלוואה כנגד קופה', 0.04, 7], ['הלוואה מסחרית (בנק)', 0.07, 10], ['הלוואה כנגד נכס (משכנתא)', 0.06, 30]];   // rows 38..40
var FPS_RISK = [['אפיק סולידי', 0.03], ['אפיק בינוני', 0.06], ['אפיק מנייתי', 0.09]];   // rows 50..52
function fpsDef() {
  return {
    startY: 2027, endY: 2037, passive: 0, home: 0, grow: 0,                        // C4 C5 C6 C7 C8
    assets: FPS_ASSETS.map(([, liq]) => ({ liq, g: 0, h: 0 })),                     // F5:H22
    net: 0, rentInc: 0, save: 0, invest: 0,                                         // J4 J5 J6 J7
    liab: FPS_LIAB.map(() => ({ amt: 0, rate: 0, yrs: 0, pay: 0, refi: 'לא' })),    // F29:J33
    homeG: 0.04, homeLtv: 0.5,                                                      // C32 C34
    xf: FPS_XF.map(([, rate, yrs]) => ({ amt: 0, rate, yrs })),                     // F38:H40
    risk: FPS_RISK.map(([, r]) => r),                                               // C50:C52
  };
}
function fpsFill(s) { const d = fpsDef(); s = s || {}; for (const k in d) if (s[k] === undefined) s[k] = d[k];
  ['assets', 'liab', 'xf'].forEach((k) => { d[k].forEach((x, i) => { if (!s[k][i]) s[k][i] = x; else for (const j in x) if (s[k][i][j] === undefined) s[k][i][j] = x[j]; }); });
  d.risk.forEach((r, i) => { if (s.risk[i] === undefined) s.risk[i] = r; });
  return s; }
function fpsCalc(s) {
  const n = xNum, A = s.assets, G = (r) => n(A[r - 5].g), H = (r) => n(A[r - 5].h);
  const Gs = (a, b) => { let t = 0; for (let r = a; r <= b; r++) t += G(r); return t; };
  const sumIf = (want, col) => A.reduce((t, x, i) => t + (x.liq === want && (col === 'g' || FPS_ASSETS[i][2]) ? n(x[col]) : 0), 0);
  const L = s.liab, X = s.xf;
  const xfPay = X.map((x) => xPMT(n(x.rate) / 12, n(x.yrs) * 12, -n(x.amt)));          // I38:I40
  const xfInt = X.map((x, i) => xfPay[i] * n(x.yrs) * 12 - n(x.amt));                   // J38:J40
  const refiPay = L.reduce((t, x) => t + (x.refi === 'כן' ? n(x.pay) : 0), 0), refiAmt = L.reduce((t, x) => t + (x.refi === 'כן' ? n(x.amt) : 0), 0);
  const J8 = xSum(L.map((x) => x.pay)), J9 = xSum(xfPay) - refiPay, J10 = (n(s.net) + n(s.rentInc) - (J8 + J9)) * 0.4;
  const I18 = sumIf('נזיל', 'g'), J18 = xSum(L.map((x) => x.amt)), I20 = sumIf('לא נזיל', 'g'), J20 = X.reduce((t, x) => t + n(x.amt), 0) - refiAmt;
  const I22 = I18 + I20, J22 = J18 + J20, J23 = I22 - J22, H23 = I18 - sumIf('נזיל', 'h');
  const C23 = Gs(8, 20) - G(16), C24 = n(s.passive), C25 = 12 * C24 / 0.04, C26 = n(s.endY) - n(s.startY);
  const C29 = Gs(8, 20), C30 = n(s.home), C31 = C26, C33 = Math.pow(1 + n(s.homeG), C31) * C30, C35 = C33 * (1 - n(s.homeLtv));
  const C38 = Gs(8, 20) - G(16), C39 = n(s.grow), C40 = C26;
  const B48 = Gs(8, 14), E48 = Gs(15, 20) - G(16) - J18, G48 = Gs(15, 20) - J18;
  const goal = C25 + C35 + C39;
  const rk = s.risk.map((r) => { const D = xFV(n(r) / 12, C26 * 12, -n(s.invest), -B48, 1), E = goal - D;
    return { r: n(r), D, E, F: xPow(E / E48, 1 / C26) - 1, G: E, H: xPow(E / G48, 1 / C26) - 1 }; });   // C50:H52
  return { J8, J9, J10, I18, J18, I20, J20, I22, J22, J23, H23, C23, C24, C25, C26, C29, C30, C31, C33, C35, C38, C39, C40, xfPay, xfInt, B48, E48, G48, rk };
}

// ===================== שאלון WANTED ("פורמט תכנון פיננסי.xlsx", third sheet): 11 free-text answers, B4:B14
var FPW_Q = ['מטרה', 'תקציב לעסקה', 'מחיר דירה מקסימלי', 'תזרים חודשי שלילי מקסימלי מהדירה', 'טווח השקעה (בשנים)', 'חדרים', 'קומה', 'סוג אוכלוסייה', 'שיפוץ', 'סוג דירה', 'הערות נוספות'];

// ===================== תוכנית עסקה יד 2 =====================
// Two Excel versions: 'tab' = sheet "תוכנית עסקה - יד 2" in "פורמט תכנון פיננסי.xlsx"; 'file' = "תוכנית עסקה.xlsx".
// Same math; 'file' has no margin / capital-extraction section but has "חילוץ הון" (I17), and its broker default reads
// MAX(22000, F4*2%) where F4 is the rent over all years (fixBroker:true uses the price, like 'tab').
// Fields left null use the Excel default formula (support, broker); a number overrides it, like typing over the cell.
var FP2_DEF = { tab: { price: 1100000, market: 1140000, ltv: 0.75, loans: 0, years: 6, rent: 2600, term: 30, per100: 530, extraLoan: 0,
    lawyer: 4720, tabu: 1000, courier: 250, appraiser: 3540, tabufile: 33, deposit: 6808.6, support: null, broker: null, margin: 0, extract: 0,
    mortAdvice: 0, appraisal2: 0, otherCost: 0, city: 53, mgmt: 'כלול בליווי', tenant: 2600, renGen: 20000, renX: 10000, ac: 0, boiler: 0, door: 0, windows: 0, ptax: 0, gP: 0.03, gR: 0.05, gO: 0.07 },
  file: { price: 1120000, market: 1200000, ltv: 0.7, loans: 0, years: 7, rent: 6500, term: 30, per100: 530, extraLoan: 0,
    lawyer: 4720, tabu: 1000, courier: 250, appraiser: 3540, tabufile: 33, deposit: 6808.6, support: null, broker: null, margin: 0, extract: 0,
    mortAdvice: 0, appraisal2: 0, otherCost: 0, city: 53, mgmt: 'כלול בליווי', tenant: 0, renGen: 20000, renX: 10000, ac: 0, boiler: 0, door: 0, windows: 0, ptax: 96000, gP: 0.02, gR: 0.04, gO: 0.06 } };
function fp2IntShare(term) { term = xNum(term); return term === 30 ? 0.8 : term === 25 ? 0.7 : term === 20 ? 0.6 : term === 15 ? 0.5 : 0; }   // IFS(...)
function fp2Calc(F, o) {
  o = o || {}; const n = xNum, v = o.v || 'tab';
  const rentT = 12 * n(F.rent) * n(F.years);                                                  // C18 / F4
  const support = F.support == null || F.support === '' ? 29770 * 1.18 - n(F.deposit) : n(F.support);   // F14 / I15
  const brokerBase = v === 'file' && !o.fixBroker ? rentT : n(F.price);
  const broker = F.broker == null || F.broker === '' ? Math.max(22000, brokerBase * 0.02) * 1.18 : n(F.broker);   // F15 / I16
  const g = { buy: n(F.lawyer) + n(F.tabu) + n(F.courier), appr: n(F.appraiser) + n(F.tabufile),
    brk: support + broker + n(F.margin) + n(F.extract), xtr: n(F.mortAdvice) + n(F.appraisal2) + n(F.otherCost), auth: n(F.city),
    mg: (typeof F.mgmt === 'number' ? F.mgmt : /^\s*-?[\d,]*\.?\d+\s*$/.test(String(F.mgmt == null ? '' : F.mgmt)) ? n(F.mgmt) : 0) + n(F.tenant), ren: n(F.renGen) + n(F.renX) + n(F.ac) + n(F.boiler) + n(F.door) + n(F.windows), tax: n(F.ptax) };
  const related = g.buy + g.appr + g.brk + g.xtr + g.auth + g.mg + g.ren + g.tax;           // C5
  const equity = n(F.price) * (1 - n(F.ltv)) + related, mort = n(F.price) * n(F.ltv);       // C7 C8
  const pay = mort / 100000 * n(F.per100), int = pay * fp2IntShare(F.term), prin = pay - int;   // C32 C33 C34
  const intT = int * 12 * n(F.years), prinT = prin * 12 * n(F.years), payT = prinT + intT, cfT = rentT - payT, cfM = n(F.rent) - pay, cfProfit = cfT + prinT;
  const total = n(F.price) + related;                                                          // I8
  const sc = [['pess', 'פסימי', n(F.gP)], ['real', 'ריאלי', n(F.gR)], ['opt', 'אופטימי', n(F.gO)]].map(([k, name, gr]) => {
    const sale = n(F.market) * Math.pow(gr + 1, n(F.years)), profit = sale - total + cfProfit, roe = profit / equity;
    return { k, n: name, gr, sale, profit, roe, roeY: roe / n(F.years) }; });                  // I10:K13
  return { support, broker, g, related, equity, mort, pay, int, prin, rentT, intT, prinT, payT, cfT, cfM, cfProfit, total, sc };
}

// ===================== תוכנית עסקה יד 1 ("פורמט תוכנית עסקה - יד 1.xlsx") =====================
// 'presale' sheet; the 'original' sheet is the same model without the extra financing (F5..F14 = 0).
// fix:true corrects 4 formula slips (asked Orel 2026-11-17): F8/F14 use the amount, F28 weighted rate, F29..F32 use F8.
var FP1_TYPES = ['יחידה', 'חליפית', 'להשקעה'];
var FP1_DEF = { price: 1750000, market: 1900000, growth: 0.03, type: 'יחידה', eqPermit: 0.07, yPermit: 1, eqAfter: 0.03, yOcc: 4,
  support: 40000 * 1.18, lawyer: 4200 * 1.18, devLawyer: 7000, notary: 270 * 1.18, mortAdv: 4000 * 1.18, installs: 10000, regs: 4000,
  xf1: 175000, xf1r: 0, xf2: 0, xf2r: 0, ltv: 0.75, rate: 0.05, rent: 5500, months: 24 };
function fp1Tax(price, type) {   // C19
  const p = xNum(price);
  if (type === 'יחידה' || type === 'חליפית') return Math.round(Math.max(0, Math.min(p, 2347040) - 1978745) * 0.035 + Math.max(0, Math.min(p, 6055070) - 2347040) * 0.05 + Math.max(0, Math.min(p, 20183565) - 6055070) * 0.08 + Math.max(0, p - 20183565) * 0.1);
  if (type === 'להשקעה') return Math.round(Math.min(p, 6055070) * 0.08 + Math.max(0, p - 6055070) * 0.1);
  return null;   // "בחר סוג דירה" (text: SUM skips it)
}
function xIRR(cf, guess) {   // Excel IRR: Newton from the guess, at most 20 tries to 0.00001%; no convergence = #NUM! (NaN)
  const npv = (r) => cf.reduce((s, c, t) => s + c / Math.pow(1 + r, t), 0), d = (r) => cf.reduce((s, c, t) => s - t * c / Math.pow(1 + r, t + 1), 0);
  let r = guess;
  for (let i = 0; i < 20; i++) { const f = npv(r), df = d(r); if (!isFinite(f) || !df) return NaN; const nr = r - f / df; if (nr <= -1 || !isFinite(nr)) return NaN; if (Math.abs(nr - r) < 1e-7) return nr; r = nr; }
  return NaN;
}
function fp1Calc(F, o) {
  o = o || {}; const n = xNum, fix = !!o.fix;
  const price = n(F.price), C13 = n(F.yPermit) + n(F.yOcc), tax = fp1Tax(price, F.type);
  const C21 = n(F.support) + n(F.lawyer) + n(F.devLawyer) + (tax == null ? 0 : tax) + n(F.notary), C27 = n(F.mortAdv) + n(F.installs) + n(F.regs);
  const F6 = n(F.xf1) / price, F12 = n(F.xf2) / price;
  const F8 = fix ? n(F.xf1) * n(F.xf1r) / 12 : (F6 * n(F.xf1r)) / 12, F14 = fix ? n(F.xf2) * n(F.xf2r) / 12 : (F12 * n(F.xf2r)) / 12;
  const F18 = n(F.ltv) * price, F20 = xPMT(n(F.rate) / 12, 360, -F18), F21 = F20 / 0.4, F23 = n(F.rent) - F20;
  const F26 = F6 + F12 + n(F.ltv), F27 = n(F.xf1) + n(F.xf2) + F18;
  const F28 = fix ? (F6 * n(F.xf1r) + F12 * n(F.xf2r) + n(F.ltv) * n(F.rate)) / (F6 + F12 + n(F.ltv)) : (F6 * F8 + n(F.xf2) * n(F.xf2r) + n(F.ltv) * n(F.rate)) / (F6 + n(F.xf2) + n(F.ltv));
  const F9 = fix ? F8 : 0, F29 = F14 + F9, F30 = n(F.rent) - (F14 + F9), F31 = F20 + F14 + F9, F32 = n(F.rent) - (F20 + F14 + F9);
  const I5 = price * n(F.eqPermit), I6 = C21, I7 = I5 + I6, I8 = n(F.market) * Math.pow(1 + n(F.growth), n(F.yPermit)), I9 = I8 - price, I10 = I9 / I7;
  const I13 = price * n(F.eqAfter), I14 = I8 * Math.pow(1 + n(F.growth), n(F.yOcc)), I15 = I14 - I8, I16 = I15 / (I13 + I7);
  const I19 = price * (1 - n(F.ltv) - n(F.eqPermit) - n(F.eqAfter)), I20 = C27, I21 = I19 + I20;
  const M = n(F.months), I23 = I14 * Math.pow(1 + n(F.growth), M / 12), I24 = I23 - I14, I25 = F23 * M, I26 = F18 - xFV(n(F.rate) / 12, M, F20, -F18);
  const I27 = I24 + I25 + I26, I28 = I27 / (I13 + I7 + I21), I31 = I13 + I7 + I21, I32 = C13 + M / 12, I33 = I23;
  const I36 = I9 + I15 + I27 - (I6 + I20), I34 = I36 / (I31 + Math.max(0, -I25));
  const T = Math.round(I32 * 12), tP = Math.round(n(F.yPermit) * 12), tO = Math.round(C13 * 12), cf = [];
  for (let t = 0; t <= T; t++) cf.push((t === 0 ? -I7 : 0) + (t === tP ? -I13 : 0) + (t === tO ? -I21 : 0) + (t > tO && t <= T ? F23 : 0) + (t === T ? I23 - F18 + I26 : 0));
  const irr = xIRR(cf, 0.01), I35 = Math.pow(1 + irr, 12) - 1;
  return { C13, tax, C21, C27, F6, F8, F12, F14, F18, F20, F21, F23, F26, F27, F28, F29, F30, F31, F32, I5, I6, I7, I8, I9, I10, I13, I14, I15, I16, I19, I20, I21, I23, I24, I25, I26, I27, I28, I31, I32, I33, I34, I35, I36,
    lblI8: 'מחיר דירה בעוד ' + n(F.yPermit) + ' שנים', lblI14: 'מחיר דירה בעוד ' + n(F.yOcc) + ' שנים מהיתר', lblI23: 'מחיר מכירה לאחר ' + (n(F.yOcc) + n(F.yPermit) + M / 12) + ' שנים' };
}
