// ---- live: the client's "תכנון פיננסי" record, laid out like Orel's Excel files (2026-11-17).
// l.fp.st = אסטרטגיה פיננסית, l.fp.w = שאלון WANTED, l.fp.deals = [{id, kind:'y1'|'y2', F}] תוכניות עסקה.
// Math is in fp-calc.js (checked cell by cell against the Excel). Inputs carry data-fpx="<path under l.fp>"; every
// computed number carries data-fpo="<key>" and is refreshed in place while typing, so the cursor never jumps.
// Appended inside the demo scope by build-live.mjs: var/function only.
var FPR_OPT = { y2: 'tab', fixY1: true, fixBroker: true };   // Orel 2026-11-17: Yad 2 = the tab in "פורמט תכנון פיננסי" + חילוץ הון, supporting data, description; Yad 1 = one presale form; fix the 4 formula slips
var fprSub = 'st', fprDeal = 0;
function fprRec(l) {
  const F = l.fp; F.st = fpsFill(F.st); if (!F.w || typeof F.w !== 'object') F.w = {};
  if (!Array.isArray(F.deals)) F.deals = [];
  F.deals.forEach((d) => { const D = d.kind === 'y1' ? FP1_DEF : FP2_DEF[FPR_OPT.y2]; for (const k in D) if (d.F[k] === undefined) d.F[k] = D[k]; if (!d.sup) d.sup = {}; });
  return F;
}
// ---------- formatting (Excel shows ₪ without agorot, % with 2 decimals; errors as "—" with the Excel error in the tooltip)
function fprMoney(x) { if (!Number.isFinite(x)) return '<span title="לא ניתן לחשב (באקסל: שגיאה)">—</span>'; const v = Math.round(x) || 0; return v < 0 ? '⁦-₪' + FP_NUM.format(Math.abs(v)) + '⁩' : '₪' + FP_NUM.format(v); }
function fprPct(x) { return Number.isFinite(x) ? '⁦' + FP_NUM.format(Math.round(x * 10000) / 100) + '%⁩' : '<span title="לא ניתן לחשב (באקסל: שגיאה)">—</span>'; }
function fprNum(x) { return Number.isFinite(x) ? FP_NUM.format(Math.round(x * 100) / 100) : '—'; }
function fprFmt(v, u) { return u === '%' ? fprPct(v) : u === '₪' ? fprMoney(v) : fprNum(v); }
// ---------- one input. u: '₪' | '%' (stored as a fraction) | 'n' | 'yr' | 'text' | ['opt1','opt2'] (select)
function fprIn(lid, path, v, u, ph) {
  const a = `data-fpx="${esc(path)}" data-id="${esc(lid)}"`;
  if (Array.isArray(u)) return `<select class="sel fpr-in" ${a}>${u.map((o) => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (u === 'text') return `<input class="sel fpr-in fpr-t" ${a} value="${esc(v == null ? '' : v)}" placeholder="${esc(ph || '')}">`;
  const shown = v == null || v === '' ? '' : u === '%' ? Math.round(xNum(v) * 1e8) / 1e6 : u === '₪' ? Math.round(xNum(v) * 100) / 100 : v;
  return `<span class="fpr-cell"><input class="sel fpr-in" inputmode="decimal" ${a} data-u="${u}" value="${esc(u === '₪' && shown !== '' ? Number(shown).toLocaleString('en-US') : shown)}" placeholder="${esc(ph || '')}">${u === '₪' ? '<i>₪</i>' : u === '%' ? '<i>%</i>' : u === 'yr' ? '<i>שנים</i>' : ''}</span>`;
}
function fprOut(key, v, u, cls) { return `<b class="fpr-o ${cls || ''}" data-fpo="${esc(key)}" data-u="${u}">${fprFmt(v, u)}</b>`; }
function fprRow(label, cell) { return `<div class="fpr-r"><span>${label}</span>${cell}</div>`; }
// a cell whose Excel formula was corrected (Orel approved 2026-11-17): the label says so, the tooltip says what changed
function fprFix(label, why) { return `${label} <span class="chip fpr-fix" title="${esc(why)}">תוקן</span>`; }
function fprCard(t, body, cls) { return `<div class="card fpr-card ${cls || ''}"><h3>${t}</h3>${body}</div>`; }
function fprPath(obj, path) { const k = path.split('.'); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]]; return [o, k[k.length - 1]]; }

// ===================== אסטרטגיה פיננסית =====================
function fprStOuts(s) { const c = fpsCalc(s), o = {};
  ['J8', 'J9', 'J10', 'I18', 'J18', 'I20', 'J20', 'I22', 'J22', 'J23', 'H23', 'C23', 'C24', 'C25', 'C26', 'C29', 'C30', 'C31', 'C33', 'C35', 'C38', 'C39', 'C40', 'B48', 'E48', 'G48'].forEach((k) => o[k] = c[k]);
  c.xfPay.forEach((v, i) => { o['I' + (38 + i)] = v; o['J' + (38 + i)] = c.xfInt[i]; });
  c.rk.forEach((r, i) => 'DEFGH'.split('').forEach((k) => o[k + (50 + i)] = r[k]));
  return o; }
function fprSt(l) {
  const s = l.fp.st, id = l.id, o = fprStOuts(s), I = (p, u, ph) => fprIn(id, 'st.' + p, p.split('.').reduce((a, k) => a[k], s), u, ph), O = (k, u, c) => fprOut(k, o[k], u, c);
  const goals = fprCard('הגדרת מטרות', fprRow('שנת התחלה', I('startY', 'n')) + fprRow('שנת סיום', I('endY', 'n')) + fprRow('הכנסה פסיבית', I('passive', '₪')) + fprRow('קניית דירת מגורים', I('home', '₪')) + fprRow('הגדלת הון', I('grow', '₪')));
  const assets = fprCard('מיפוי נכסים', `<div class="tbl-wrap"><table class="tight fpr-tbl"><thead><tr><th>סוג נכס</th><th>נזילות</th><th>מיקום לפני תכנון</th><th>מיקום לאחר תכנון</th></tr></thead><tbody>
    ${FPS_ASSETS.map(([n, , hasH], i) => `<tr><td>${esc(n)}</td><td>${I(`assets.${i}.liq`, ['נזיל', 'לא נזיל'])}</td><td>${I(`assets.${i}.g`, '₪')}</td><td>${hasH ? I(`assets.${i}.h`, '₪') : ''}</td></tr>`).join('')}
    <tr class="fpr-sum"><td colspan="3">סכום נזיל שנותר:</td><td>${O('H23', '₪')}</td></tr></tbody></table></div>`, 'fpr-wide');
  const flow = fprCard('תזרים וחיסכון', fprRow('הכנסה חודשית נטו', I('net', '₪')) + fprRow('הכנסה משכירויות', I('rentInc', '₪')) + fprRow('חיסכון חודשי', I('save', '₪')) + fprRow('השקעה חודשית בשוק ההון (מתוך החיסכון)', I('invest', '₪'))
    + fprRow('החזר חודשי להתחייבויות קיימות', O('J8', '₪')) + fprRow('החזר חודשי למימון נוסף', O('J9', '₪')) + fprRow('החזר מקסימלי למשכנתא', O('J10', '₪')));
  const worth = fprCard('שווי נקי', `<div class="fpr-2"><div><h4>נכסים</h4>${fprRow('הון נזיל', O('I18', '₪'))}${fprRow('הון לא נזיל', O('I20', '₪'))}${fprRow('סה"כ הון', O('I22', '₪', 't'))}</div>
    <div><h4>התחייבויות</h4>${fprRow('סך הלוואות קיימות', O('J18', '₪'))}${fprRow('סך הלוואות עתידיות', O('J20', '₪'))}${fprRow('סה"כ חוב', O('J22', '₪', 't'))}</div></div>${fprRow('<b>שווי נקי</b>', O('J23', '₪', 'big'))}`);
  const liab = fprCard('מיפוי התחייבויות', `<div class="tbl-wrap"><table class="tight fpr-tbl"><thead><tr><th>אפיק הלוואה</th><th>סכום הלוואה נותר</th><th>ריבית</th><th>זמן שנותר (בשנים)</th><th>החזר חודשי</th><th>האם מתוכנן מחזור</th></tr></thead><tbody>
    ${FPS_LIAB.map((n, i) => `<tr><td>${esc(n)}</td><td>${I(`liab.${i}.amt`, '₪')}</td><td>${I(`liab.${i}.rate`, '%')}</td><td>${I(`liab.${i}.yrs`, 'n')}</td><td>${I(`liab.${i}.pay`, '₪')}</td><td>${I(`liab.${i}.refi`, ['כן', 'לא'])}</td></tr>`).join('')}</tbody></table></div>`, 'fpr-wide');
  const xf = fprCard('מחשבון מימון נוסף לעסקה', `<div class="tbl-wrap"><table class="tight fpr-tbl"><thead><tr><th>אפיק הלוואה</th><th>סכום ההלוואה</th><th>ריבית</th><th>תקופת ההלוואה (בשנים)</th><th>החזר חודשי צפוי</th><th>תשלום ריבית כולל צפוי</th></tr></thead><tbody>
    ${FPS_XF.map(([n], i) => `<tr><td>${esc(n)}</td><td>${I(`xf.${i}.amt`, '₪')}</td><td>${I(`xf.${i}.rate`, '%')}</td><td>${I(`xf.${i}.yrs`, 'n')}</td><td>${O('I' + (38 + i), '₪')}</td><td>${O('J' + (38 + i), '₪')}</td></tr>`).join('')}</tbody></table></div>`, 'fpr-wide');
  const assume = fprCard('הנחות לחישוב תשואת מטרה כללית', `<h4>הכנסה פסיבית חודשית</h4>${fprRow('סה"כ הון להשקעה (בקיזוז פנסיה ודירת מגורים)', O('C23', '₪'))}${fprRow('יעד הכנסה פסיבית חודשית', O('C24', '₪'))}${fprRow('מטרה הונית כדי להגיע להכנסה פסיבית', O('C25', '₪'))}${fprRow('זמן (שנים)', O('C26', 'n'))}`);
  const home = fprCard('רכישת דירה למגורים', fprRow('סה"כ הון (בקיזוז פנסיה)', O('C29', '₪')) + fprRow('שווי דירה למגורים כיום', O('C30', '₪')) + fprRow('זמן (שנים)', O('C31', 'n')) + fprRow('עליית ערך ממוצעת', I('homeG', '%'))
    + fprRow('שווי דירה למגורים בעתיד', O('C33', '₪')) + fprRow('אחוז משכנתא רצויה', I('homeLtv', '%')) + fprRow('הון עצמי למגורים בעתיד', O('C35', '₪')));
  const grow = fprCard('מטרה- הגדלת הון', fprRow('סה"כ הון (בקיזוז פנסיה ודירת מגורים)', O('C38', '₪')) + fprRow('יעד הגדלת הון', O('C39', '₪')) + fprRow('זמן (שנים)', O('C40', 'n')));
  const target = fprCard('חישוב תשואת מטרה שנתית נדרשת מנדל"ן', `<div class="fpr-3">${fprRow('השקעות כיום בשוק ההון (ללא פנסיה)', O('B48', '₪'))}${fprRow('השקעות כיום בנדל"ן (ללא דירת המגורים)', O('E48', '₪'))}${fprRow('השקעות כיום בנדל"ן (כולל דירת המגורים)', O('G48', '₪'))}</div>
    <div class="tbl-wrap"><table class="tight fpr-tbl"><thead><tr><th>רמת סיכון</th><th>תשואה חזויה</th><th>חיסכון בסיום התקופה (כולל הפקדות)</th><th>השלמה להון מטרה</th><th>תשואת מטרה שנתית מנדל"ן</th><th>השלמה להון מטרה</th><th>תשואת מטרה שנתית מנדל"ן</th></tr>
    <tr class="fpr-sub"><th></th><th></th><th></th><th colspan="2">ללא דירת המגורים</th><th colspan="2">כולל דירת המגורים</th></tr></thead><tbody>
    ${FPS_RISK.map(([n], i) => `<tr><td>${esc(n)}</td><td>${I(`risk.${i}`, '%')}</td><td>${O('D' + (50 + i), '₪')}</td><td>${O('E' + (50 + i), '₪')}</td><td>${O('F' + (50 + i), '%')}</td><td>${O('G' + (50 + i), '₪')}</td><td>${O('H' + (50 + i), '%')}</td></tr>`).join('')}</tbody></table></div>`, 'fpr-wide');
  return `<div class="fpr-grid">${goals}${flow}${worth}${assets}${liab}${xf}${assume}${home}${grow}${target}</div>`;
}

// ===================== שאלון WANTED =====================
function fprW(l) {
  return fprCard('שאלון WANTED', FPW_Q.map((q, i) => fprRow(esc(q), i === FPW_Q.length - 1 ? `<textarea class="sel fpr-in fpr-t" rows="3" data-fpx="w.${i}" data-id="${esc(l.id)}">${esc(l.fp.w[i] || '')}</textarea>` : fprIn(l.id, 'w.' + i, l.fp.w[i] || '', 'text'))).join(''), 'fpr-w');
}

// ===================== תוכניות עסקה =====================
function fprY2Outs(F) { const c = fp2Calc(F, { v: FPR_OPT.y2, fixBroker: FPR_OPT.fixBroker }), o = { support: c.support, broker: c.broker, related: c.related, equity: c.equity, mort: c.mort, pay: c.pay, int: c.int, prin: c.prin,
  rentT: c.rentT, intT: c.intT, prinT: c.prinT, payT: c.payT, cfT: c.cfT, cfM: c.cfM, cfProfit: c.cfProfit, total: c.total, price: xNum(F.price), rent: xNum(F.rent) };
  Object.entries(c.g).forEach(([k, v]) => o['g_' + k] = v);
  c.sc.forEach((s, i) => ['sale', 'profit', 'roe', 'roeY'].forEach((k) => o[k + i] = s[k])); return o; }
function fprY2(l, d, di) {
  const F = d.F, id = l.id, o = fprY2Outs(F), P = `deals.${di}.F.`, I = (k, u) => fprIn(id, P + k, F[k], u), O = (k, u, c) => fprOut(k, o[k], u, c), yrs = xNum(F.years);
  const dflt = (k, lbl) => fprRow(lbl, `${fprIn(id, P + k, F[k], '₪', 'אוטומטי')}<small class="fpr-auto">${F[k] == null || F[k] === '' ? 'לפי הנוסחה: ' : 'הנוסחה נותנת: '}${O(k, '₪')}</small>`);
  const dry = fprCard('פרטים יבשים', fprRow('מחיר רכישה', I('price', '₪')) + fprRow('הערכת מחיר שוק נוכחי', I('market', '₪')) + fprRow('עלויות נלוות', O('related', '₪')) + fprRow('אחוז מימון', I('ltv', '%'))
    + fprRow('הון עצמי לעסקה', O('equity', '₪', 't')) + fprRow('משכנתא', O('mort', '₪')) + fprRow('הלוואות נוספות', I('loans', '₪')) + fprRow('כמות שנים לעסקה', I('years', 'n')));
  const inc = fprCard('פירוט הכנסות | הוצאות - משכנתא | הערכת שכירות', fprRow('הכנסות חודשית משכירות נטו', I('rent', '₪')) + fprRow(`הכנסה ב${yrs} שנים משכירות`, O('rentT', '₪')) + fprRow(`הוצאות ריבית ב${yrs} שנים`, O('intT', '₪'))
    + fprRow(`תשלומי קרן ב${yrs} שנים על המשכנתא`, O('prinT', '₪')) + fprRow('החזר משכנתא חודשי', O('pay', '₪')) + fprRow(`החזר משכנתא ב${yrs} שנים`, O('payT', '₪')) + fprRow(`תזרים ב${yrs} שנים כולל שכירות`, O('cfT', '₪'))
    + fprRow('תזרים חודשי כולל שכירות', O('cfM', '₪')) + fprRow(`סה"כ רווח ב${yrs} שנים - תזרים + קרן`, O('cfProfit', '₪', 't')));
  const mort = fprCard('משכנתא', fprRow('פריסת שנים', I('term', ['15', '20', '25', '30'])) + fprRow('החזר ל100,000 ש"ח', I('per100', '₪')) + fprRow('החזר חודשי', O('pay', '₪')) + fprRow('החזר ריבית', O('int', '₪')) + fprRow('החזר קרן', O('prin', '₪')) + fprRow('הלוואה נוספת', I('extraLoan', '₪')));
  const flow = fprCard('תזרים', fprRow('תשלום משכנתא חודשי', O('pay', '₪')) + fprRow('שכירות חודשית', O('rent', '₪')) + fprRow('תזרים חודשי', O('cfM', '₪', 't')));
  const sumRow = (k) => fprRow('סה"כ', O('g_' + k, '₪', 't'));
  const costs = fprCard('פירוט הוצאות נלוות', `<h4>הוצאות משפטיות</h4>${fprRow('עו"ד רכישה', I('lawyer', '₪'))}${fprRow('אגרות משפטיות + טאבו', I('tabu', '₪'))}${fprRow('שליחויות משפטיות', I('courier', '₪'))}${sumRow('buy')}
    <h4>שמאות מקדימה</h4>${fprRow('שמאי', I('appraiser', '₪'))}${fprRow('הזמנת תיק טאבו-תשריט בניין', I('tabufile', '₪'))}${sumRow('appr')}
    <h4>הוצאות עסקה</h4>${fprRow('מקדמה לליווי (לא מחושב)', I('deposit', '₪'))}${dflt('support', 'ליווי עסקה')}${dflt('broker', FPR_OPT.y2 === 'file' ? fprFix('תיווך רכישה', 'בקובץ "תוכנית עסקה": 2% מסך השכירות לכל השנים. תוקן ל: 2% ממחיר הרכישה, מינימום 22,000 ₪ + מע"מ') : 'תיווך רכישה')}${fprRow('מרווח משמאות (במחולקות)', I('margin', '₪'))}${fprRow('חילוץ הון', I('extract', '₪'))}${sumRow('brk')}
    <h4>חילוץ הון מנכס קיים</h4>${fprRow('ייעוץ משכנתאות', I('mortAdvice', '₪'))}${fprRow('שמאות', I('appraisal2', '₪'))}${fprRow('עלויות נוספות', I('otherCost', '₪'))}${sumRow('xtr')}
    <h4>רשויות</h4>${fprRow('עירייה-העברת בעלות', I('city', '₪'))}${sumRow('auth')}
    <h4>ניהול נכס שנה ראשונה</h4>${fprRow('ניהול והחזקה שנתית', I('mgmt', 'text'))}${fprRow('איתור שוכרים', I('tenant', '₪'))}${sumRow('mg')}
    <h4>הערכת שיפוץ לא כולל מע"ם</h4>${fprRow('שיפוץ כללי', I('renGen', '₪'))}${fprRow('בלתמים', I('renX', '₪'))}${fprRow('מזגנים', I('ac', '₪'))}${fprRow('דוד שמש', I('boiler', '₪'))}${fprRow('דלת', I('door', '₪'))}${fprRow('חלונות', I('windows', '₪'))}${sumRow('ren')}
    <h4>מיסוי</h4>${fprRow('מס רכישה', I('ptax', '₪'))}${sumRow('tax')}`, 'fpr-costs');
  const sc = fprCard('סיכום תוכנית + רווחים', `<div class="tbl-wrap"><table class="tight fpr-tbl"><thead><tr><th></th><th>פסימי</th><th>ריאלי</th><th>אופטימי</th></tr></thead><tbody>
    <tr><td>עליית ערך שנתית</td><td>${I('gP', '%')}</td><td>${I('gR', '%')}</td><td>${I('gO', '%')}</td></tr>
    ${[['מחיר רכישה', 'price', '₪', 1], ['עלויות נלוות', 'related', '₪', 1], ['סה"כ הון עצמי לעסקה', 'equity', '₪', 1], ['סה"כ עלויות רכישה', 'total', '₪', 1], ['רווח\\הפסד תזרימי', 'cfProfit', '₪', 1],
       ['צפי מחיר מכירה', 'sale', '₪'], ['סה"כ רווח בעסקה', 'profit', '₪'], ['סה"כ תשואה על ההון', 'roe', '%'], ['תשואה שנתית ממוצעת על ההון', 'roeY', '%']]
      .map(([n, k, u, same]) => `<tr><td>${n}</td>${[0, 1, 2].map((i) => `<td>${O(same ? k : k + i, u)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, 'fpr-wide');
  const more = fprCard('פרטים נוספים על העסקה', `${FPSUP.map(([k, n]) => `<label class="fpr-chk"><input type="checkbox" data-fpx="deals.${di}.sup.${k}" data-id="${esc(id)}" ${d.sup[k] ? 'checked' : ''}>${n}</label>`).join('')}
    ${fprRow('לספר בכמה מילים על הדירה', `<textarea class="sel fpr-in fpr-t" rows="3" data-fpx="deals.${di}.desc" data-id="${esc(id)}">${esc(d.desc || '')}</textarea>`)}`);
  return `<div class="fpr-grid">${dry}${inc}${mort}${flow}${costs}${sc}${more}</div>`;
}
function fprY1Outs(F) { const c = fp1Calc(F, { fix: FPR_OPT.fixY1 }), o = {}; for (const k in c) o[k] = c[k]; if (c.tax == null) o.tax = NaN; return o; }
function fprY1(l, d, di) {
  const F = d.F, id = l.id, o = fprY1Outs(F), P = `deals.${di}.F.`, I = (k, u) => fprIn(id, P + k, F[k], u), O = (k, u, c) => fprOut(k, o[k], u, c);
  const det = fprCard('פרטי הדירה והרכישה', fprRow('מחיר הדירה בעת הרכישה', I('price', '₪')) + fprRow('שווי שוק מוערך של הדירה', I('market', '₪')) + fprRow('עליית ערך שנתית צפויה', I('growth', '%')) + fprRow('סוג דירה', I('type', FP1_TYPES))
    + fprRow('אחוז הון עצמי עד להיתר', I('eqPermit', '%')) + fprRow('מספר שנים עד ההיתר', I('yPermit', 'n')) + fprRow('השלמת הון עצמי לאחר ההיתר', I('eqAfter', '%')) + fprRow('מספר שנים מהיתר לאכלוס', I('yOcc', 'n')) + fprRow('סה"כ שנים לעסקה', O('C13', 'n')));
  const buy = fprCard('הוצאות נלוות ברכישה', fprRow('ליווי עסקה', I('support', '₪')) + fprRow('עו"ד פרטי', I('lawyer', '₪')) + fprRow('עו"ד קבלן', I('devLawyer', '₪'))
    + fprRow('מס רכישה צפוי (עלול להשתנות)', o.tax == null || !Number.isFinite(o.tax) ? '<b class="fpr-o" data-fpo="tax" data-u="₪">בחר סוג דירה</b>' : O('tax', '₪')) + fprRow('נוטריון', I('notary', '₪')) + fprRow('סה"כ הוצאות נלוות ברכישה', O('C21', '₪', 't'))
    + '<h4>הוצאות נלוות באכלוס</h4>' + fprRow('יועץ משכנתא', I('mortAdv', '₪')) + fprRow('התקנות וחיבורים תשתיות בדירה', I('installs', '₪')) + fprRow('רישומים ואגרות', I('regs', '₪')) + fprRow('סה"כ הוצאות נלוות באכלוס', O('C27', '₪', 't')));
  const fin = fprCard('הוצאות מימון', '<h4>מימון נוסף בחתימה</h4>' + fprRow('גובה המימון', I('xf1', '₪')) + fprRow('אחוז ממחיר העסקה', O('F6', '%')) + fprRow('ריבית צפויה', I('xf1r', '%')) + fprRow(fprFix('החזר חודשי צפוי', 'באקסל: אחוז המימון כפול הריבית חלקי 12. תוקן ל: גובה המימון כפול הריבית חלקי 12'), O('F8', '₪'))
    + '<h4>מימון נוסף באכלוס</h4>' + fprRow('גובה המימון', I('xf2', '₪')) + fprRow('אחוז ממחיר העסקה', O('F12', '%')) + fprRow('ריבית צפויה', I('xf2r', '%')) + fprRow(fprFix('החזר חודשי צפוי', 'באקסל: אחוז המימון כפול הריבית חלקי 12. תוקן ל: גובה המימון כפול הריבית חלקי 12'), O('F14', '₪'))
    + '<h4>משכנתא ותזרים</h4>' + fprRow('אחוז מימון', I('ltv', '%')) + fprRow('משכנתא', O('F18', '₪')) + fprRow('אחוז ריבית ממוצעת', I('rate', '%')) + fprRow('החזר משכנתא חודשי צפוי', O('F20', '₪')) + fprRow('משכורת נטו לצורך קבלת משכנתא', O('F21', '₪'))
    + fprRow('שכירות צפויה', I('rent', '₪')) + fprRow('תזרים חודשי צפוי', O('F23', '₪'))
    + '<h4>סיכום המימון לעסקה</h4>' + fprRow('אחוז המימון לעסקה', O('F26', '%')) + fprRow('גובה המימון לעסקה', O('F27', '₪')) + fprRow(fprFix('אחוז ריבית משוקלל', 'באקסל: הנוסחה לקחה את ההחזר החודשי ואת סכום המימון באכלוס במקום הריבית והאחוז. תוקן ל: ממוצע הריביות לפי אחוז כל מימון'), O('F28', '%')) + fprRow(fprFix('החזר מימון חודשי צפוי - 4 שנים ראשונות', 'באקסל: הפנייה לתא ריק (F9). תוקן ל: ההחזר על המימון בחתימה'), O('F29', '₪'))
    + fprRow(fprFix('תזרים חודשי צפוי - 4 שנים ראשונות', 'באקסל: הפנייה לתא ריק (F9). תוקן ל: ההחזר על המימון בחתימה'), O('F30', '₪')) + fprRow(fprFix('החזר מימון חודשי צפוי - לאחר 4 שנים', 'באקסל: הפנייה לתא ריק (F9). תוקן ל: ההחזר על המימון בחתימה'), O('F31', '₪')) + fprRow(fprFix('תזרים חודשי צפוי - לאחר 4 שנים', 'באקסל: הפנייה לתא ריק (F9). תוקן ל: ההחזר על המימון בחתימה'), O('F32', '₪')));
  const prof = fprCard('בחינת רווחיות', '<h4>רווחים מהחתימה עד ההיתר - פעימה ראשונה</h4>' + fprRow('הון עצמי נדרש לפעימה', O('I5', '₪')) + fprRow('סך הוצאות נלוות ברכישה', O('I6', '₪')) + fprRow('סה"כ הון עצמי נדרש לפעימה', O('I7', '₪', 't'))
    + fprRow(`<span data-fpo="lblI8" data-u="lbl">${esc(o.lblI8)}</span>`, O('I8', '₪')) + fprRow('רווח מעליית ערך + רווח ברכישה', O('I9', '₪')) + fprRow('תשואה כוללת חתימה עד היתר', O('I10', '%'))
    + '<h4>רווחים מההיתר עד האכלוס - פעימה שנייה</h4>' + fprRow('סה"כ הון עצמי נדרש לפעימה', O('I13', '₪', 't')) + fprRow(`<span data-fpo="lblI14" data-u="lbl">${esc(o.lblI14)}</span>`, O('I14', '₪')) + fprRow('רווח מעליית ערך', O('I15', '₪')) + fprRow('תשואה כוללת היתר עד אכלוס', O('I16', '%'))
    + '<h4>רווחים מהאכלוס עד המכירה - פעימה שלישית</h4>' + fprRow('הון עצמי נדרש לפעימה', O('I19', '₪')) + fprRow('הוצאות נלוות', O('I20', '₪')) + fprRow('סה"כ הון עצמי נדרש לפעימה', O('I21', '₪', 't')) + fprRow("מס' חודשים מאכלוס עד למכירה", I('months', 'n'))
    + fprRow(`<span data-fpo="lblI23" data-u="lbl">${esc(o.lblI23)}</span>`, O('I23', '₪')) + fprRow('רווח מעליית ערך מהאכלוס עד המכירה', O('I24', '₪')) + fprRow('תזרים שלילי מצטבר', O('I25', '₪')) + fprRow('סה"כ החזר קרן במשכנתא', O('I26', '₪'))
    + fprRow('רווח מעליית ערך + רווח תזרימי', O('I27', '₪')) + fprRow('תשואה כוללת אכלוס עד מכירה', O('I28', '%'))
    + '<h4>סיכום העסקה</h4>' + fprRow('סה"כ הון עצמי לעסקה (שלושת הפעימות)', O('I31', '₪', 't')) + fprRow('תקופת אחזקה בנכס בשנים', O('I32', 'n')) + fprRow('צפי מחיר מכירה', O('I33', '₪'))
    + fprRow('תשואה כוללת על ההון (ROE)', O('I34', '%')) + fprRow('תשואה שנתית (IRR)', O('I35', '%')) + fprRow('סה"כ רווח בעסקה', O('I36', '₪', 'big')));
  return `<div class="fpr-grid">${det}${buy}${fin}${prof}</div>`;
}
function fprDeals(l) {
  const D = l.fp.deals; if (fprDeal >= D.length) fprDeal = Math.max(0, D.length - 1);
  const tabs = D.map((d, i) => `<button type="button" class="${i === fprDeal ? 'on' : ''}" data-x="fprdeal" data-id="${esc(l.id)}" data-i="${i}">${esc(d.name || (d.kind === 'y1' ? 'יד 1' : 'יד 2'))}</button>`).join('');
  const d = D[fprDeal];
  return `<div class="card fpr-bar"><div class="seg" style="flex-wrap:wrap">${tabs || '<span class="sub">עוד אין תוכנית עסקה</span>'}</div>
    <div class="acts"><button type="button" class="btn sm glass" data-x="fpradd" data-k="y1" data-id="${esc(l.id)}">${ic('plus')}תוכנית יד 1</button><button type="button" class="btn sm glass" data-x="fpradd" data-k="y2" data-id="${esc(l.id)}">${ic('plus')}תוכנית יד 2</button>
    ${d ? `<button type="button" class="btn sm glass" data-x="fprdel" data-id="${esc(l.id)}" data-i="${fprDeal}">הסרת התוכנית</button>` : ''}</div></div>
    ${d ? `<div class="card fpr-name">${fprRow('שם התוכנית', fprIn(l.id, `deals.${fprDeal}.name`, d.name || '', 'text', d.kind === 'y1' ? 'למשל: פרויקט בקריית גת' : 'למשל: 3 חד׳ בקריית אתא'))}</div>${d.kind === 'y1' ? fprY1(l, d, fprDeal) : fprY2(l, d, fprDeal)}` : ''}`;
}
function fprOutsFor(l) { const F = l.fp; if (fprSub === 'st') return fprStOuts(F.st); const d = F.deals[fprDeal]; if (fprSub === 'deal' && d) return d.kind === 'y1' ? fprY1Outs(d.F) : fprY2Outs(d.F); return {}; }
function fpRecord(l) {
  const F = fprRec(l), by = fpByName(F.rec.by);
  const subs = [['st', 'אסטרטגיה פיננסית'], ['w', 'שאלון WANTED'], ['deal', `תוכניות עסקה${F.deals.length ? ` (${F.deals.length})` : ''}`]];
  return `${flGoals(l, 'fp')}<div class="card fpr-bar"><div><h3>תכנון פיננסי</h3><p class="sub">נפתחה ${fpWhen(F.rec.at)}${by ? ' ע"י ' + esc(by) : ''}. כל שינוי נשמר מיד והחישובים מתעדכנים.</p></div>
    <div class="acts" style="flex-wrap:wrap;gap:8px">${fpqHas(l) ? `<button type="button" class="btn sm glass" data-x="fpqfill" data-id="${esc(l.id)}">מילוי מהשאלון</button>` : ''}<button type="button" class="btn sm brand" data-x="fppdf" data-id="${esc(l.id)}">${ic('doc')}PDF ללקוח</button></div>
    ${F.pdfAt ? `<p class="sub" style="margin:0;flex-basis:100%">PDF אחרון הופק ${fpWhen(F.pdfAt)}${F.pdfBy ? ' ע"י ' + esc(fpByName(F.pdfBy)) : ''}</p>` : ''}
    <div class="seg" role="tablist">${subs.map(([k, n]) => `<button type="button" role="tab" class="${fprSub === k ? 'on' : ''}" data-x="fprsub" data-k="${k}" data-id="${esc(l.id)}">${n}</button>`).join('')}</div></div>
    <div id="fprBody" data-id="${esc(l.id)}">${fprSub === 'w' ? fprW(l) : fprSub === 'deal' ? fprDeals(l) : fprSt(l)}</div>`;
}
function fprRefresh(l) {
  const o = fprOutsFor(l);
  document.querySelectorAll('#fprBody [data-fpo]').forEach((e) => { const k = e.dataset.fpo, u = e.dataset.u; if (!(k in o)) return;
    if (u === 'lbl') e.textContent = o[k]; else if (k === 'tax' && (o.tax == null || !Number.isFinite(o.tax))) e.textContent = 'בחר סוג דירה'; else e.innerHTML = fprFmt(o[k], u); });
  document.querySelectorAll('#fprBody .fpr-auto').forEach((e) => { const inp = e.parentElement.querySelector('input'); if (inp) e.firstChild.textContent = inp.value === '' ? 'לפי הנוסחה: ' : 'הנוסחה נותנת: '; });
}
function fprSet(l, path, raw, u, el) {
  const [o, k] = fprPath(l.fp, path);
  if (el && el.type === 'checkbox') o[k] = el.checked;
  else if (u === '₪' || u === '%' || u === 'n') {
    const s = String(raw).replace(/,/g, '').trim();
    if (s === '' && /\.(support|broker)$/.test(path)) o[k] = null;
    else { const x = parseFloat(s.replace(/[^\d.\-]/g, '')); o[k] = isFinite(x) ? (u === '%' ? x / 100 : x) : 0; }
  } else if (/\.(term)$/.test(path)) o[k] = xNum(raw);
  else o[k] = raw;
  fpSave(l);
}
document.addEventListener('input', (e) => { const t = e.target; if (!t.dataset || !t.dataset.fpx) return; const l = S.leads.find((x) => x.id === t.dataset.id); if (!l || !fpIsRec(l)) return;
  fprSet(l, t.dataset.fpx, t.value, t.dataset.u, t); fprRefresh(l); });
document.addEventListener('change', (e) => { const t = e.target; if (!t.dataset || !t.dataset.fpx) return; const l = S.leads.find((x) => x.id === t.dataset.id); if (!l || !fpIsRec(l)) return;
  if (t.tagName === 'SELECT' || t.type === 'checkbox') { fprSet(l, t.dataset.fpx, t.value, t.dataset.u, t); fprRefresh(l); }
  if (t.dataset.u === '₪' && String(t.value).trim() !== '') { const x = parseFloat(String(t.value).replace(/,/g, '').replace(/[^\d.\-]/g, '')); t.value = isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0'; }
  if (t.type === 'checkbox') t.closest('label').classList.toggle('ok', t.checked); });
document.addEventListener('click', (e) => { const t = e.target.closest('[data-x^="fpr"]'); if (!t) return; const l = S.leads.find((x) => x.id === t.dataset.id); if (!l || !fpIsRec(l)) return; const x = t.dataset.x, F = fprRec(l);
  if (x === 'fprsub') { fprSub = t.dataset.k; render(); return; }
  if (x === 'fprdeal') { fprDeal = +t.dataset.i; render(); return; }
  if (x === 'fpradd') { const k = t.dataset.k, D = k === 'y1' ? FP1_DEF : FP2_DEF[FPR_OPT.y2];
    F.deals.push({ id: 'd' + Date.now().toString(36), kind: k, name: '', F: JSON.parse(JSON.stringify(D)), sup: {}, desc: '', at: new Date().toISOString(), by: ME ? ME.id : '' });
    fprDeal = F.deals.length - 1; fprSub = 'deal'; l.notes.push({ t: 'עכשיו', x: `נפתחה תוכנית עסקה ${k === 'y1' ? 'יד 1' : 'יד 2'} בתכנון פיננסי` }); fpSave(l); render(); return; }
  if (x === 'fprdel') { const i = +t.dataset.i, d = F.deals[i]; if (!d) return;
    if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'ללחוץ שוב כדי להסיר'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'הסרת התוכנית'; } }, 4000); return; }
    F.deals.splice(i, 1); fprDeal = Math.max(0, i - 1); l.notes.push({ t: 'עכשיו', x: 'הוסרה תוכנית עסקה מהתכנון הפיננסי' }); fpSave(l); render(); toast('התוכנית הוסרה'); }
});
