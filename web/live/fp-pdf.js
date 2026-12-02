// ---- live: "תכנון פיננסי" phase 2 (Orel 2026-11-19): the client gets a PDF of everything built together, and the record
// fills itself from the client's questionnaire. Appended inside the demo scope by build-live.mjs (var/function only).
// PDF: a clean A4 sheet built from the same numbers as the screen (fp-calc.js), put under <body> as #fpPrint; only it is
// printed (CSS patch "fp pdf css"), the browser's print dialog saves it as PDF. Same method as the report for Or.

// ---------- questionnaire -> record, ONLY when someone clicks "מילוי מהשאלון" (Orel 2026-11-19: an option, otherwise fill by hand).
// Fills only fields that are still empty; nothing typed by hand is overwritten.
function fpqHas(l) { return !!(l && l.q && l.q.a); }
// The questions come from the live questionnaire (QS: the editable list, incl. the WANTED section). WANTED answers go to the
// matching WANTED field; net income goes to the strategy; every other answer is listed in "הערות נוספות".
var FPQ_W = { goal: 0, budget: 1, ratio: 3, horizon: 4, size: 5, cond: 8, cls: 9 };
function fpqFill(l, quiet) {
  if (!fpqHas(l) || !l.fp) return 0;
  const a = l.q.a, F = fprRec(l), s = F.st, w = F.w, Q = (typeof QS !== 'undefined' && Array.isArray(QS)) ? QS : [];
  const lab = (k) => { const q = Q.find((x) => x.k === k), v = a[k]; if (!q || v == null || v === '' || (Array.isArray(v) && !v.length)) return ''; try { const t = qLabel(k, v); return t === '—' ? '' : String(t || ''); } catch (_) { return ''; } };
  let n = 0;
  const empty = (v) => v === undefined || v === null || String(v).trim() === '' || v === 0;
  const put = (o, k, v) => { if (v === '' || v == null) return; if (empty(o[k])) { o[k] = v; n++; } };
  if (+a.income > 0 && Q.some((x) => x.k === 'income')) put(s, 'net', +a.income);
  for (const k in FPQ_W) put(w, FPQ_W[k], lab(k));
  if (empty(w[1]) && +a.equity > 0) put(w, 1, 'הון עצמי זמין: ' + lab('equity'));
  const used = new Set(Object.keys(FPQ_W).concat(['income']));
  const extra = Q.filter((q) => !used.has(q.k) && lab(q.k)).map((q) => `${q.sec === 'wanted' && /^WANTED:/.test(q.why || '') ? q.why.replace(/^WANTED:\s*/, '') : q.q.replace(/\?$/, '')}: ${lab(q.k)}`);
  if (extra.length) put(w, FPW_Q.length - 1, 'מהשאלון: ' + extra.join(' · '));
  if (n) { l.notes = l.notes || []; l.notes.push({ t: nowTxt(), at: new Date().toISOString(), x: `תכנון פיננסי: ${n} שדות מולאו מהשאלון (${ME ? ME.name : ''})` }); fpSave(l); }
  if (!quiet) toast(n ? `מולאו ${n} שדות מהשאלון. שדות שכבר מולאו לא השתנו` : 'אין שדות ריקים שאפשר למלא מהשאלון');
  return n;
}

// ---------- the PDF sheet
function fppRows(rows) { return rows.filter(Boolean).map(([k, v]) => `<tr><td>${k}</td><td class="v">${v}</td></tr>`).join(''); }
function fppSec(title, body) { return body ? `<section><h2>${title}</h2>${body}</section>` : ''; }
function fppKV(rows) { const r = fppRows(rows); return r ? `<table class="fpp-kv">${r}</table>` : ''; }
function fppSheet(l) {
  const F = fprRec(l), s = F.st, c = fpsCalc(s), M = fprMoney, P = fprPct, N = fprNum, nz = (v) => xNum(v) !== 0;
  const by = fpByName(F.rec && F.rec.by), today = FP_DATE.format(new Date());
  const goals = fppKV([['שנת התחלה', esc(String(s.startY))], ['שנת סיום', esc(String(s.endY))], nz(s.passive) && ['יעד הכנסה פסיבית חודשית', M(xNum(s.passive))], nz(s.home) && ['קניית דירת מגורים', M(xNum(s.home))], nz(s.grow) && ['הגדלת הון', M(xNum(s.grow))]]);
  const flow = fppKV([['הכנסה חודשית נטו', M(xNum(s.net))], nz(s.rentInc) && ['הכנסה משכירויות', M(xNum(s.rentInc))], ['חיסכון חודשי', M(xNum(s.save))], nz(s.invest) && ['השקעה חודשית בשוק ההון', M(xNum(s.invest))],
    ['החזר חודשי להתחייבויות קיימות', M(c.J8)], nz(c.J9) && ['החזר חודשי למימון נוסף', M(c.J9)], ['החזר מקסימלי למשכנתא', M(c.J10)]]);
  const worth = `<div class="fpp-big"><div><span>הון נזיל</span><b>${M(c.I18)}</b></div><div><span>הון לא נזיל</span><b>${M(c.I20)}</b></div><div><span>סה"כ חוב</span><b>${M(c.J22)}</b></div><div class="fpp-hi"><span>שווי נקי</span><b>${M(c.J23)}</b></div></div>`;
  const A = s.assets.map((x, i) => [FPS_ASSETS[i], x]).filter(([, x]) => nz(x.g) || nz(x.h));
  const assets = A.length ? `<table class="fpp-t"><tr><th>נכס</th><th>נזילות</th><th>לפני התכנון</th><th>אחרי התכנון</th></tr>${A.map(([d, x]) => `<tr><td>${esc(d[0].trim())}</td><td>${esc(x.liq)}</td><td>${M(xNum(x.g))}</td><td>${d[2] ? M(xNum(x.h)) : ''}</td></tr>`).join('')}<tr class="fpp-s"><td colspan="3">סכום נזיל שנותר</td><td>${M(c.H23)}</td></tr></table>` : '';
  const Lb = s.liab.map((x, i) => [FPS_LIAB[i], x]).filter(([, x]) => nz(x.amt) || nz(x.pay));
  const liab = Lb.length ? `<table class="fpp-t"><tr><th>הלוואה</th><th>יתרה</th><th>ריבית</th><th>שנים שנותרו</th><th>החזר חודשי</th><th>מחזור מתוכנן</th></tr>${Lb.map(([n, x]) => `<tr><td>${esc(n)}</td><td>${M(xNum(x.amt))}</td><td>${P(xNum(x.rate))}</td><td>${N(xNum(x.yrs))}</td><td>${M(xNum(x.pay))}</td><td>${esc(x.refi)}</td></tr>`).join('')}</table>` : '';
  const X = s.xf.map((x, i) => [FPS_XF[i][0], x, i]).filter(([, x]) => nz(x.amt));
  const xf = X.length ? `<table class="fpp-t"><tr><th>אפיק</th><th>סכום</th><th>ריבית</th><th>שנים</th><th>החזר חודשי צפוי</th><th>ריבית כוללת צפויה</th></tr>${X.map(([n, x, i]) => `<tr><td>${esc(n)}</td><td>${M(xNum(x.amt))}</td><td>${P(xNum(x.rate))}</td><td>${N(xNum(x.yrs))}</td><td>${M(c.xfPay[i])}</td><td>${M(c.xfInt[i])}</td></tr>`).join('')}</table>` : '';
  const target = (nz(s.passive) || nz(s.home) || nz(s.grow)) ? `${fppKV([nz(s.passive) && ['מטרה הונית להכנסה הפסיבית', M(c.C25)], nz(s.home) && ['שווי דירת המגורים בעתיד', M(c.C33)], nz(s.home) && ['הון עצמי לדירת המגורים בעתיד', M(c.C35)], nz(s.grow) && ['יעד הגדלת הון', M(c.C39)], ['זמן (שנים)', N(c.C26)]])}
    <table class="fpp-t"><tr><th>רמת סיכון</th><th>תשואה חזויה</th><th>חיסכון בסוף התקופה</th><th>השלמה להון המטרה</th><th>תשואת מטרה שנתית מנדל"ן (בלי דירת המגורים)</th><th>כולל דירת המגורים</th></tr>
    ${c.rk.map((r, i) => `<tr><td>${esc(FPS_RISK[i][0])}</td><td>${P(r.r)}</td><td>${M(r.D)}</td><td>${M(r.E)}</td><td>${P(r.F)}</td><td>${P(r.H)}</td></tr>`).join('')}</table>` : '';
  const W = FPW_Q.map((q, i) => [q, F.w[i]]).filter(([, v]) => String(v || '').trim());
  const wanted = W.length ? fppKV(W.map(([q, v]) => [esc(q), esc(String(v))])) : '';
  const deals = F.deals.map((d) => {
    const nm = esc(d.name || (d.kind === 'y1' ? 'יד 1' : 'יד 2'));
    if (d.kind === 'y1') { const o = fprY1Outs(d.F), f = d.F;
      return fppSec(`תוכנית עסקה יד 1 · ${nm}`, fppKV([['מחיר הדירה', M(xNum(f.price))], nz(f.market) && ['שווי שוק מוערך', M(xNum(f.market))], ['עליית ערך שנתית צפויה', P(xNum(f.growth))], f.type && ['סוג דירה', esc(String(f.type))],
        ['סה"כ שנים לעסקה', N(o.C13)], ['סה"כ הוצאות נלוות ברכישה', M(o.C21)], ['משכנתא', M(o.F18)], ['החזר משכנתא חודשי צפוי', M(o.F20)], nz(f.rent) && ['שכירות צפויה', M(xNum(f.rent))], ['תזרים חודשי צפוי', M(o.F23)]])
        + `<div class="fpp-big"><div><span>הון עצמי לעסקה (3 הפעימות)</span><b>${M(o.I31)}</b></div><div><span>צפי מחיר מכירה</span><b>${M(o.I33)}</b></div><div><span>תשואה כוללת על ההון</span><b>${P(o.I34)}</b></div><div class="fpp-hi"><span>סה"כ רווח בעסקה</span><b>${M(o.I36)}</b></div></div>`
        + fppKV([['פעימה 1: הון עצמי נדרש', M(o.I7)], ['פעימה 2: הון עצמי נדרש', M(o.I13)], ['פעימה 3: הון עצמי נדרש', M(o.I21)], ['תשואה שנתית (IRR)', P(o.I35)]])
        + (d.desc ? `<p class="fpp-desc">${esc(d.desc)}</p>` : '')); }
    const o = fprY2Outs(d.F), f = d.F, yrs = xNum(f.years);
    return fppSec(`תוכנית עסקה יד 2 · ${nm}`, fppKV([['מחיר רכישה', M(xNum(f.price))], nz(f.market) && ['הערכת מחיר שוק', M(xNum(f.market))], ['עלויות נלוות', M(o.related)], ['אחוז מימון', P(xNum(f.ltv))], ['משכנתא', M(o.mort)], ['החזר משכנתא חודשי', M(o.pay)],
      ['שכירות חודשית נטו', M(o.rent)], ['תזרים חודשי', M(o.cfM)], ['כמות שנים לעסקה', N(yrs)]])
      + `<div class="fpp-big"><div><span>הון עצמי לעסקה</span><b>${M(o.equity)}</b></div><div><span>סה"כ עלויות רכישה</span><b>${M(o.total)}</b></div><div class="fpp-hi"><span>רווח ב-${N(yrs)} שנים (תזרים + קרן)</span><b>${M(o.cfProfit)}</b></div></div>`
      + `<table class="fpp-t"><tr><th></th><th>פסימי</th><th>ריאלי</th><th>אופטימי</th></tr><tr><td>עליית ערך שנתית</td><td>${P(xNum(f.gP))}</td><td>${P(xNum(f.gR))}</td><td>${P(xNum(f.gO))}</td></tr>
      ${[['צפי מחיר מכירה', 'sale', M], ['סה"כ רווח בעסקה', 'profit', M], ['סה"כ תשואה על ההון', 'roe', P], ['תשואה שנתית ממוצעת על ההון', 'roeY', P]].map(([n, k, fn]) => `<tr><td>${n}</td>${[0, 1, 2].map((i) => `<td>${fn(o[k + i])}</td>`).join('')}</tr>`).join('')}</table>`
      + (d.desc ? `<p class="fpp-desc">${esc(d.desc)}</p>` : ''));
  }).join('');
  return `<style>
  @page{size:A4 portrait;margin:12mm}
  #fpPrint{direction:rtl;font-family:"IBM Plex Sans Hebrew",Rubik,Arial,sans-serif;color:#04161d;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:12.5px;line-height:1.45}
  html.fp-printing,body.fp-printing{color-scheme:light!important;background:#fff!important;margin:0!important;padding:0!important;width:auto!important;min-width:0!important;overflow:visible!important;height:auto!important}
  #fpPrint *{box-sizing:border-box}
  #fpPrint .fpp-top{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-radius:14px;background:#0a2430;color:#fff;border-bottom:4px solid #5fcebf}
  #fpPrint .fpp-top small{display:block;letter-spacing:.08em;color:#7fd3e6;font-weight:600;font-size:11px}#fpPrint .fpp-top img{height:46px}
  #fpPrint h1{font-family:Rubik,Arial,sans-serif;font-size:25px;margin:2px 0 0}#fpPrint .fpp-top .fpp-per{color:#bfe3ea;margin-top:3px}
  #fpPrint section{margin-top:16px;break-inside:avoid}
  #fpPrint h2{font-family:Rubik,Arial,sans-serif;font-size:15px;margin:0 0 7px;color:#0d6b62;border-bottom:2px solid #d9e3e6;padding-bottom:4px}
  #fpPrint table{width:100%!important;min-width:0!important;max-width:100%!important;table-layout:fixed;border-collapse:collapse;font-size:12px}#fpPrint td,#fpPrint th{white-space:normal!important;overflow-wrap:anywhere;position:static!important}#fpPrint td,#fpPrint th{padding:5px 7px;border-bottom:1px solid #e3ecee;text-align:right;vertical-align:top}
  #fpPrint th{background:#f2f7f8;font-weight:600;color:#3a5560}#fpPrint .fpp-kv td:first-child{width:42%;color:#3a5560}#fpPrint .fpp-kv td.v{font-weight:600}#fpPrint tr.fpp-s td{font-weight:700;background:#f7fafb}
  #fpPrint .fpp-big{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));grid-auto-flow:column;gap:8px;margin:8px 0}
  #fpPrint .fpp-big div{border:1px solid #d9e3e6;border-radius:12px;padding:9px 11px;background:#f7fafb}#fpPrint .fpp-big span{display:block;font-size:11px;color:#3a5560;font-weight:600}
  #fpPrint .fpp-big b{display:block;font-family:Rubik,Arial,sans-serif;font-size:19px;margin-top:2px}#fpPrint .fpp-big .fpp-hi{background:#0a2430;border-color:#0a2430;color:#fff}#fpPrint .fpp-big .fpp-hi span{color:#bfe3ea}
  #fpPrint .fpp-desc{margin:6px 0 0;color:#3a5560}#fpPrint .fpp-foot{margin-top:20px;padding-top:9px;border-top:1px solid #d9e3e6;font-size:10.5px;color:#5b7079}
  </style>
  <div class="fpp-top"><div><small>MY SIDE · תכנון פיננסי</small><h1>התוכנית הפיננסית של ${esc(l.name || '')}</h1><div class="fpp-per">${today}${by ? ' · הוכן עם ' + esc(by) : ''}</div></div>
    ${typeof PJ_LOGO !== 'undefined' ? `<img src="${PJ_LOGO}" alt="My Side">` : ''}</div>
  ${fppSec('המטרות', goals)}${fppSec('שווי נקי', worth)}${fppSec('תזרים וחיסכון', flow)}${fppSec('מיפוי נכסים', assets)}${fppSec('מיפוי התחייבויות', liab)}
  ${fppSec('מימון נוסף לעסקה', xf)}${fppSec('תשואת מטרה שנתית נדרשת', target)}${fppSec('שאלון WANTED', wanted)}${deals}
  <div class="fpp-foot">הוכן ב-My Side, דוד סחרוב 3, ראשון לציון. הנתונים הם הערכה להמחשה לפי המידע שמסרת ואינם ייעוץ השקעות, מס או משכנתא. מס רכישה, ריביות ועליית ערך עשויים להשתנות.</div>`;
}
function fpPdf(l) {
  if (!l || !fpIsRec(l)) return;
  const old = document.getElementById('fpPrint'); if (old) old.remove();
  const box = document.createElement('div'); box.id = 'fpPrint'; box.innerHTML = fppSheet(l); document.body.appendChild(box);
  const t0 = document.title; document.title = `תכנון פיננסי - ${String(l.name || '').replace(/[^֐-׿\w .–-]/g, '').trim()} - My Side`;
  document.body.classList.add('fp-printing'); document.documentElement.classList.add('fp-printing');
  const done = () => { document.body.classList.remove('fp-printing'); document.documentElement.classList.remove('fp-printing'); box.remove(); document.title = t0; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  const F = l.fp; F.pdfAt = new Date().toISOString(); F.pdfBy = ME ? ME.id : '';
  l.notes = l.notes || []; l.notes.push({ t: nowTxt(), at: F.pdfAt, x: `תכנון פיננסי: הופק PDF ללקוח (${ME ? ME.name : ''})` }); fpSave(l);
  toast('בחלון שנפתח בוחרים "שמירה כ-PDF"');
  setTimeout(() => window.print(), 60);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-x="fppdf"],[data-x="fpqfill"]'); if (!t) return;
  const l = S.leads.find((x) => x.id === t.dataset.id); if (!l || !fpIsRec(l)) return;
  if (t.dataset.x === 'fppdf') fpPdf(l);
  else { fpqFill(l); render(); }
});
