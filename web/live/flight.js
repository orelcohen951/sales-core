// ---- live: "אופניים, רכב, מטוס" (Orel 2026-11-17): Mor's discovery-meeting flow, built 1:1 on Orel's Google Sheet
// "הגדרת יעדים ואלטרנטיבות השקעה". Steps: where you are today -> where you want to get -> three vehicles -> which plane
// fits you, with a personal price quote on a matching apartment (the projects module's own quote).
// Sheet formulas: saving = income - expense; income from real estate = target income - income from work;
// target capital = real-estate income * 12 / 4%; gap = target capital - initial capital; required saving = gap / (years*12) - saving.
// The sheet's capital-market years (13.77) = everything at 10% a year; its real-estate years (9.42) = the capital at 20% a year on
// equity, and the monthly saving at 10% in the capital market. Walking = savings only (the sheet's 48.75 years), bike = money-market fund, car = capital market, plane = real estate (Orel 2026-11-17).
// Appended inside the demo scope by build-live.mjs: var/function only (the first render runs before this file's lines).
var flLead = null, flQ = '', flIn = null;
function flDef() { return { age: null, cap: null, inc: null, exp: null, tInc: null, tWork: null, years: null, wd: 4, rBike: 4, rCar: 10, rPlane: 15, buyer: 'invest', txCg: false, txSh: false, txLev: false, txBuy: false, levPct: 10, txFix: false, fixM: null }; }
// one client's numbers, with the defaults filled in (also used by the client card and the financial planning record)
function flNorm(l) {
  l.flight = Object.assign(flDef(), l.flight || {});
  if (l.flight.v15 && !l.flight.v20) { if (l.flight.rPlane === 15) l.flight.rPlane = 20; l.flight.v20 = 1; }   // Orel 18/11: back to 20% (the 15% step is undone once)
  if (!l.flight.v15n) { if (l.flight.rPlane === 20) l.flight.rPlane = 15; l.flight.v15n = 1; }   // Orel 2026-11-19: the plane is 15% (clients saved at 20% move once; a hand-typed other rate stays)
  if (!l.flight.vfx) { if (l.flight.fixM === 500) l.flight.fixM = null; l.flight.vfx = 1; }   // additional costs start empty (old 500 placeholder cleared once)
  return l.flight;
}
function flState() {
  const l = flLead && S.leads.find((x) => x.id === flLead);
  if (l) return flNorm(l);
  return flIn || (flIn = flDef());
}
// save only this client's row (a full save compares every lead)
function flSave() { const l = flLead && S.leads.find((x) => x.id === flLead); if (!l) return; l.flight.at = new Date().toISOString(); l.flight.by = ME ? ME.id : '';
  if (typeof __LIVE !== 'undefined' && __LIVE.saveLead) __LIVE.saveLead(S, l); else save(); }
// Orel 2026-11-17: steps 3 and 4 open only after every field of steps 1 and 2 is filled
var FL_REQ = ['age', 'cap', 'inc', 'exp', 'tInc', 'tWork', 'years'];
function flHas(F, ks) { return ks.every((k) => F[k] != null && F[k] !== ''); }
function flReady(F) { return flHas(F, FL_REQ); }
function flNum(v) { const n = +String(v == null ? '' : v).replace(/[^\d.\-]/g, ''); return isFinite(n) ? n : 0; }
// months until fv(m) >= goal, up to 60 years
function flMonths(goal, fv) { if (fv(0) >= goal) return 0; for (let m = 1; m <= 720; m++) if (fv(m) >= goal) return m; return Infinity; }
function flGrow(pv, pmt, rYear) {
  const r = Math.pow(1 + rYear / 100, 1 / 12) - 1;
  return (m) => (r ? pv * Math.pow(1 + r, m) + pmt * (Math.pow(1 + r, m) - 1) / r : pv + pmt * m);
}
function flCalc(F) {
  const save = F.inc - F.exp, reInc = Math.max(0, F.tInc - F.tWork), goal = reInc * 12 / (F.wd / 100), gap = Math.max(0, goal - F.cap);
  // taxes (Orel 2026-11-17, V boxes): capital gains 25% on the bike/car return; betterment tax 25% on the plane's return;
  // betterment levy = 50% of the zoning value rise on the apartment; purchase tax on the apartment the capital buys (paid at the start)
  const net = (r, on) => (on ? r * .75 : r), rB = net(F.rBike, F.txCg), rC = net(F.rCar, F.txCg), rP = net(F.rPlane, F.txSh);
  const price = flMaxPrice(F.cap || 0, F.buyer), buyTax = F.txBuy ? Math.round(pjPurchaseTax(price, F.buyer === 'invest' ? 'invest' : 'first')) : 0, levy = F.txLev ? Math.round(price * (F.levPct || 0) / 100 * .5) : 0;
  const walkFv = flGrow(F.cap, save, 0), bikeFv = flGrow(F.cap, save, rB), carFv = flGrow(F.cap, save, rC);
  const fix = F.txFix ? (F.fixM || 0) : 0 /* additional costs (Orel 23/11): ONE-TIME total (e.g. 40,000 support), paid at the start out of the plane's capital, not monthly */, planeEq = flGrow(Math.max(0, F.cap - buyTax - fix), 0, rP), planeSave = flGrow(0, save, rC), planeFv = (m) => planeEq(m) + planeSave(m) - levy;
  // the sheet's line: monthly saving needed to reach the goal in F.years by walking (savings only, no interest)
  const need = gap / (Math.max(1, F.years) * 12);
  return {
    save, reInc, goal, gap, price, buyTax, levy, fix, rB, rC, rP, need: Math.max(0, need), addNeed: Math.max(0, need - save),
    V: [
      { k: 'walk', e: '🚶', n: 'ברגל', d: 'חיסכון בלבד', r: 0, c: '#9aa9ae', fv: walkFv, m: flMonths(goal, walkFv) },
      { k: 'bike', e: '🚲', n: 'אופניים', d: 'קרן כספית', r: F.rBike, rn: rB, c: '#2aa7d8', fv: bikeFv, m: flMonths(goal, bikeFv) },
      { k: 'car', e: '🚗', n: 'רכב', d: 'שוק ההון', r: F.rCar, rn: rC, c: '#f0a53a', fv: carFv, m: flMonths(goal, carFv) },
      { k: 'plane', e: '✈️', n: 'מטוס', d: 'נדל״ן (והחיסכון החודשי בשוק ההון)', r: F.rPlane, rn: rP, c: '#0d6b62', fv: planeFv, m: flMonths(goal, planeFv) },
    ],
  };
}
// the highest apartment price this capital can buy: equity share by buyer type + purchase tax + lawyer + My Side fee (projects module rules)
function flMaxPrice(cap, buyer) {
  const eq = buyer === 'first' ? .25 : buyer === 'upgrade' ? .3 : .5;
  const costs = (p) => pjPurchaseTax(p, buyer === 'invest' ? 'invest' : 'first') + p * .005 * (1 + PJ_VAT) + PJ_FEE * (1 + PJ_VAT) + 6500;
  let lo = 0, hi = cap / eq;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (mid * eq + costs(mid) <= cap) lo = mid; else hi = mid; }
  return Math.floor(lo / 1000) * 1000;
}
function flUnits(cap, buyer) {
  const out = [], max = flMaxPrice(cap, buyer);
  let P = []; try { P = pjS().projects || []; } catch (_) { P = []; }
  P.forEach((p) => {
    const best = [];
    for (let f = 1; f <= p.floors; f++) for (let u = 0; u < p.perFloor; u++) {
      const key = f + '-' + u; if (p.status[key] !== 'av') continue;
      const price = pjPrice(p, f, u); if (price > max) continue;
      best.push({ p, f, u, key, price });
    }
    best.sort((a, b) => b.price - a.price);
    if (best.length) out.push({ p, n: best.length, top: best.slice(0, 3) });
  });
  return { max, list: out };
}
function flYears(m) { return isFinite(m) ? (m / 12).toFixed(1).replace(/\.0$/, '') + ' שנים' : 'לא מגיעים ב-60 שנה'; }
function flField(k, lbl, v, suf, calc) {
  return `<label class="fl-f${calc ? ' calc' : ''}"><span>${lbl}</span><span class="fl-in">${calc ? `<output id="fl-o-${k}">${v}</output>` : `<input type="text" inputmode="numeric" data-fl="${k}" value="${v == null ? '' : esc(String(v))}" aria-label="${esc(lbl)}">`}<i>${suf}</i></span></label>`;
}
function flMoney(n) { return '₪' + Math.round(n).toLocaleString('he-IL'); }
function flResults(F) {
  if (!flReady(F)) { const n = FL_REQ.filter((k) => !flHas(F, [k])).length;
    return `<div class="card fl-lock fade-in">${ic('clock', 18)}<div><b>3. ארבע דרכים להגיע · 4. איזה מטוס מתאים לך</b><p class="sub" style="margin:2px 0 0">ייפתחו אחרי שממלאים את כל השדות בשלבים 1 ו-2 (חסרים עוד ${n})</p></div></div>`; }
  const c = flCalc(F), V = c.V, bike = V[1], car = V[2], plane = V[3], maxM = Math.max(...V.map((x) => isFinite(x.m) ? x.m : 0), 12);
  const ref = isFinite(plane.m) ? Math.max(1, plane.m) : maxM;
  const prog = (x) => c.goal <= F.cap ? 1 : Math.max(0, Math.min(1, (x.fv(ref) - F.cap) / (c.goal - F.cap)));
  const U = flUnits(F.cap, F.buyer), L = flLead && S.leads.find((x) => x.id === flLead);
  const saved = isFinite(V[0].m) && isFinite(plane.m) ? V[0].m - plane.m : null;
  return `
  <div class="card fade-in"><div class="card-head"><div><h3>3. ארבע דרכים להגיע</h3><p class="sub">כמה זמן לוקח להגיע להון המטרה של ${flMoney(c.goal)} בכל דרך</p></div></div>
   <div class="fl-race">${V.map((x) => { const pct = Math.round(prog(x) * 100); return `<div class="fl-rr fl-${x.k}">
     <div><b>${x.e} ${x.n}</b><small>${x.d} · ${x.r ? x.r + '% בשנה' + (x.rn != null && x.rn !== x.r ? ` (נטו ${+x.rn.toFixed(1)}%)` : '') : 'בלי תשואה'}</small></div>
     <div class="fl-track"><span class="fl-flag">🏁</span><span class="fl-veh" style="right:calc(${pct}% - ${pct * .3}px)">${x.e}</span></div>
     <div class="fl-t"><b class="fl-age">${isFinite(x.m) ? 'בגיל ' + Math.floor(F.age + x.m / 12) : 'לא מגיעים'}</b><span class="fl-y">${isFinite(x.m) ? 'בעוד ' + flYears(x.m) : 'גם לא ב-60 שנה'}</span><small>${isFinite(x.m) && x.m <= F.years * 12 ? 'בתוך הזמן שרצית' : isFinite(x.m) ? `${(x.m / 12 - F.years).toFixed(1).replace(/\.0$/, '')} שנים אחרי מה שרצית` : ''}</small></div></div>`; }).join('')}</div>
   ${saved != null && saved > 0 ? `<div class="nudge good" style="margin:14px 0 0;font-size:15px">${ic('spark', 16)}<span><b>המטוס מקצר את הדרך ב-${flYears(saved)}</b> לעומת ההליכה ברגל${isFinite(bike.m) && bike.m > plane.m ? `, ב-${flYears(bike.m - plane.m)} לעומת האופניים` : ''}${isFinite(car.m) && car.m > plane.m ? ` וב-${flYears(car.m - plane.m)} לעומת הרכב` : ''}.</span></div>` : ''}
   <p class="fl-need">${ic('target', 14)} כדי להגיע ב-${F.years} שנים ברגל (חיסכון בלבד) צריך לחסוך <b>${flMoney(c.need)} בחודש</b>${c.addNeed ? `, כלומר עוד ${flMoney(c.addNeed)} על מה שנחסך היום` : ''}.</p>
   <div class="fl-tx"><b>מיסים ועלויות בחישוב</b>
    ${[['txCg', 'מס רווחי הון בשוק ההון (25%)', 'אופניים ורכב, וגם החיסכון החודשי במטוס'], ['txSh', 'מס שבח (25% מהרווח)', 'על התשואה בנדל״ן'], ['txLev', 'היטל השבחה', `50% מעליית ערך של <input type="text" inputmode="numeric" data-fl="levPct" value="${F.levPct}" aria-label="אחוז עליית ערך מתב״ע">% מתב״ע${F.txLev ? ` · ≈ ${flMoney(c.levy)}` : ''}`], ['txBuy', 'מס רכישה', `${F.txBuy ? `≈ ${flMoney(c.buyTax)} על דירה של ${flMoney(c.price)}, יורד מההון בהתחלה` : 'על הדירה שההון קונה'}`], ['txFix', 'עלויות נוספות', `<input type="text" inputmode="numeric" data-fl="fixM" value="${F.fixM == null ? '' : F.fixM}" placeholder="סכום" aria-label="עלויות נוספות, סכום כולל חד-פעמי"> ₪ סכום כולל חד-פעמי (למשל ליווי). יורד מההון בהתחלה`]]
      .map(([k, n, d]) => `<label class="fl-chk"><input type="checkbox" data-flt="${k}"${F[k] ? ' checked' : ''}><span><b>${n}</b><small>${d}</small></span></label>`).join('')}</div>
   <details class="fl-asm"><summary>ההנחות בחישוב</summary><div class="fl-grid">
    ${flField('rBike', 'אופניים: קרן כספית, תשואה שנתית', F.rBike, '%')}${flField('rCar', 'רכב: שוק ההון, תשואה שנתית', F.rCar, '%')}${flField('rPlane', 'מטוס: נדל״ן, תשואה שנתית על ההון', F.rPlane, '%')}${flField('wd', 'שיעור משיכה מהון המטרה', F.wd, '%')}</div>
    <p class="sub" style="margin:8px 0 0">במטוס ההון הראשוני עובד בנדל״ן, והחיסכון החודשי מושקע בשוק ההון. הון המטרה = ההכנסה מנדל״ן × 12 ÷ שיעור המשיכה.</p></details></div>

  <div class="card fade-in"><div class="card-head"><div><h3>4. איזה מטוס מתאים לך</h3><p class="sub">עם הון של ${flMoney(F.cap)} אפשר לקנות דירה עד כ-<b>${flMoney(U.max)}</b>, כולל מס רכישה, עו״ד וליווי</p></div>
    <select class="sel" data-fl="buyer" aria-label="סוג הקונה"><option value="invest"${F.buyer === 'invest' ? ' selected' : ''}>דירה להשקעה (50% הון)</option><option value="first"${F.buyer === 'first' ? ' selected' : ''}>דירה ראשונה (25% הון)</option><option value="upgrade"${F.buyer === 'upgrade' ? ' selected' : ''}>משפרי דיור (30% הון)</option></select></div>
   <div class="fl-planes">
    <div class="fl-pl"><h4>✈️ יד ראשונה · פרויקטים</h4>${U.list.length ? U.list.map((g) => `<div class="fl-proj"><div class="fl-ph"><b>${esc(g.p.name)}</b><small>${g.n} דירות פנויות בתקציב</small></div>
      ${g.top.map((x) => `<div class="fl-u"><span>דירה ${pjUnitName(x.p, x.f, x.u)} · ${esc(pjType(x.p, x.u).name)} · קומה ${x.f}</span><b>${pjM(x.price)}</b>
       <button type="button" class="btn sm brand" data-flq="${esc(x.p.id)}" data-k="${x.key}">${ic('doc', 14)}הצעת מחיר אישית</button></div>`).join('')}</div>`).join('')
      : `<p class="sub">אין כרגע דירה פנויה בפרויקטים שבמערכת עד ${flMoney(U.max)}.</p>`}
      <a class="mini-open" href="#projects">לכל הפרויקטים והדירות ←</a></div>
    <div class="fl-pl"><h4>✈️ יד שנייה · חיפה והקריות</h4><p>דירה עד כ-${flMoney(U.max)}. מארק מאתר דירות ומוביל סיורים בשטח.</p></div>
   </div>${L ? '' : '<p class="sub" style="margin:10px 0 0">כדי שההצעה תצא על שם הלקוח, בוחרים לקוח למעלה.</p>'}</div>`;
}
function flCalcBox(F) {
  const c = flCalc(F), d = '—', ok1 = flHas(F, ['inc', 'exp']), ok2 = flHas(F, ['tInc', 'tWork']);
  return { save: ok1 ? flMoney(c.save) : d, reInc: ok2 ? flMoney(c.reInc) : d, goal: ok2 ? flMoney(c.goal) : d, gap: ok2 && flHas(F, ['cap']) ? flMoney(c.gap) : d };
}
function flClientBox() {
  const L = flLead && S.leads.find((x) => x.id === flLead);
  if (L) return `<div class="card fl-cl fade-in"><div><b>${esc(L.name)}</b> <small>${esc(L.phone || '')} · ${esc(stg(L.stage).name)}</small><p class="sub" style="margin:2px 0 0">המספרים נשמרים בתיק הלקוח ועוברים לתכנון הפיננסי</p></div>
   <div class="acts">${typeof fsdBtn === 'function' ? fsdBtn(L) : ''}<a class="btn sm glass" href="#client-${esc(L.id)}">כרטיס לקוח</a><button type="button" class="btn sm glass" data-flx="clear">לקוח אחר</button></div></div>`;
  return `<div class="card fl-cl fade-in"><div style="flex:1"><label class="sub" for="flQ">בוחרים לקוח כדי שהמספרים יישמרו בתיק שלו ויעברו לתכנון הפיננסי</label><input class="sel fp-q" id="flQ" type="text" dir="rtl" autocomplete="off" spellcheck="false" placeholder="שם, טלפון או מייל" value="${esc(flQ)}"><div id="flHits">${flHits(flQ)}</div></div></div>`;
}
function flHits(q) {
  q = String(q || '').trim(); if (q.length < 2) return '';
  const t = q.toLowerCase(), d = q.replace(/\D/g, ''), pool = isMgr() ? S.leads : myLeads(), H = [];
  for (const l of pool) { if (!l || !l.id) continue; if (String(l.name || '').toLowerCase().includes(t) || (d.length >= 3 && String(l.phone || '').replace(/\D/g, '').includes(d))) { H.push(l); if (H.length >= 8) break; } }
  if (!H.length) return '<p class="sub" style="margin:6px 0 0">לא נמצא לקוח כזה</p>';
  return `<div class="fl-hits">${H.map((l) => `<button type="button" class="chip" data-flpick="${esc(l.id)}">${esc(l.name)}${l.phone ? ` · ${esc(l.phone)}` : ''}</button>`).join('')}</div>`;
}
function vFlight() {
  const F = flState(), k = flCalcBox(F);
  return `<div class="head fade-in"><div><h1>ברגל, אופניים, רכב <em>או מטוס?</em></h1><p>איפה אתה היום, לאן אתה רוצה להגיע, ואיך הכי מהר מגיעים</p></div></div>
  ${flClientBox()}
  <div class="grid g-2 fl-top">
   <div class="card fade-in"><h3>1. איפה אתה היום</h3><div class="fl-grid">
    ${flField('age', 'גיל היום', F.age, 'שנים')}${flField('cap', 'הון ראשוני', F.cap, '₪')}${flField('inc', 'הכנסה חודשית', F.inc, '₪')}${flField('exp', 'הוצאה חודשית', F.exp, '₪')}${flField('save', 'חיסכון חודשי', k.save, '', 1)}</div></div>
   <div class="card fade-in"><h3>2. לאן אתה רוצה להגיע</h3><div class="fl-grid">
    ${flField('tInc', 'יעד הכנסה כולל', F.tInc, '₪')}${flField('tWork', 'יעד הכנסה מעבודה', F.tWork, '₪')}${flField('reInc', 'הכנסה נדרשת מנדל״ן', k.reInc, '', 1)}
    ${flField('goal', 'הון מטרה', k.goal, '', 1)}${flField('years', 'זמן רצוי להשגת המטרה', F.years, 'שנים')}${flField('gap', 'המרחק מהון המטרה', k.gap, '', 1)}</div></div>
  </div>
  <div id="flRes">${flResults(F)}</div>`;
}
function flRefresh() {
  const F = flState(), k = flCalcBox(F);
  Object.entries(k).forEach(([n, v]) => { const o = document.getElementById('fl-o-' + n); if (o) o.textContent = v; });
  const r = document.getElementById('flRes');
  if (r) { const open = r.querySelector('.fl-asm') && r.querySelector('.fl-asm').open, a = document.activeElement, ak = a && a.dataset ? a.dataset.fl : null, pos = a && a.selectionStart;
    r.innerHTML = flResults(F);
    if (open) r.querySelector('.fl-asm').open = true;
    if (ak) { const n = r.querySelector(`[data-fl="${ak}"]`); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } } }
}
var flSaveT = null;
document.addEventListener('input', (e) => {
  const t = e.target; if (!t) return;
  if (t.id === 'flQ') { flQ = t.value; const h = document.getElementById('flHits'); if (h) h.innerHTML = flHits(flQ); return; }
  const k = t.dataset && t.dataset.fl; if (!k || k === 'buyer') return;
  flState()[k] = String(t.value).trim() === '' ? null : flNum(t.value); flRefresh();
  if (flLead) { clearTimeout(flSaveT); flSaveT = setTimeout(flSave, 600); }
});
document.addEventListener('change', (e) => {
  const t = e.target; if (t && t.dataset && t.dataset.flt) { flState()[t.dataset.flt] = t.checked; flRefresh(); if (flLead) flSave(); return; }
  if (!t || !t.dataset || t.dataset.fl !== 'buyer') return;
  flState().buyer = t.value; flRefresh(); if (flLead) flSave();
});
document.addEventListener('click', (e) => {
  const p = e.target.closest && e.target.closest('[data-flpick],[data-flx],[data-flq]'); if (!p) return;
  if (p.dataset.flpick) {
    const l = S.leads.find((x) => x.id === p.dataset.flpick); if (!l) return;
    const had = !!l.flight; flLead = l.id; flQ = '';
    if (!had) { l.flight = Object.assign(flDef(), flIn || {}, { v15n: 1, v20: 1, vfx: 1 }); flIn = null; l.notes = l.notes || []; l.notes.push({ t: 'עכשיו', x: `אופניים, רכב, מטוס (${ME ? ME.name : ''}): נפתח מחשבון יעדים, נשמר בתיק הלקוח` }); flSave(); }
    render(); return;
  }
  if (p.dataset.flx === 'clear') { flLead = null; render(); return; }
  if (p.dataset.flq) {
    const P = pjGet(p.dataset.flq); if (!P) return;
    pjSel[P.id] = p.dataset.k; pjQuoteOpen(P);
    const L = flLead && S.leads.find((x) => x.id === flLead), fm = document.querySelector('.pj-qov form');
    if (L && fm) {
      if (![...fm.lead.options].some((o) => o.value === L.id)) { const o = document.createElement('option'); o.value = L.id; o.textContent = L.name; fm.lead.appendChild(o); }
      fm.lead.value = L.id; fm.elements.name.value = L.name || ''; fm.elements.phone.value = L.phone || '';
    }
  }
});
// the client card opens the flow on that client
function flOpenFor(id) { flLead = id; flQ = ''; location.hash = 'flight'; render(); }

// ---- Orel 2026-11-19: "everything we did in bike/car/plane goes into the client's file, and that file moves to financial planning".
// One card with the client's financial goals, shown in the client card and at the top of the financial planning record.
function flGoals(l, where) {
  const nm = esc(first(l.name)), open = `<button type="button" class="btn sm ${l.flight ? 'glass' : 'brand'}" data-flopen="${esc(l.id)}">${ic('plane', 14)}${l.flight ? 'פתיחה במחשבון' : 'מילוי אופניים, רכב, מטוס'}</button>`;
  if (!l.flight) return `<div class="card fl-g"><div class="card-head"><div><h3>היעדים הפיננסיים של ${nm}</h3><p class="sub keep">עוד לא מולא מחשבון אופניים, רכב, מטוס ללקוח הזה</p></div>${open}</div></div>`;
  const F = flNorm(l), d = '—', has = (k) => flHas(F, k), c = flCalc(F), m = (ok, v) => (ok ? flMoney(v) : d);
  const kv = [
    ['גיל היום', has(['age']) ? F.age : d],
    ['הון עצמי היום', m(has(['cap']), F.cap)],
    ['הכנסה חודשית', m(has(['inc']), F.inc)],
    ['הוצאה חודשית', m(has(['exp']), F.exp)],
    ['חיסכון חודשי', m(has(['inc', 'exp']), c.save)],
    ['יעד הכנסה כולל', m(has(['tInc']), F.tInc)],
    ['מתוכו מעבודה', m(has(['tWork']), F.tWork)],
    ['הכנסה נדרשת מנדל״ן', m(has(['tInc', 'tWork']), c.reInc)],
    ['הון מטרה', m(has(['tInc', 'tWork']), c.goal)],
    ['המרחק מהון המטרה', m(has(['tInc', 'tWork', 'cap']), c.gap)],
    ['זמן רצוי', has(['years']) ? F.years + ' שנים' + (has(['age']) ? ` (עד גיל ${Math.floor(F.age + F.years)})` : '') : d],
  ];
  const ready = flReady(F), tx = [F.txCg && 'רווחי הון', F.txSh && 'מס שבח', F.txLev && 'היטל השבחה', F.txBuy && 'מס רכישה', F.txFix && F.fixM && `עלויות נוספות ${flMoney(F.fixM)} חד-פעמי`].filter(Boolean);
  const race = ready ? `<div class="fl-gv">${c.V.map((x) => `<div class="${x.k === 'plane' ? 'on' : ''}"><small>${x.e} ${x.n}${x.r ? ' · ' + x.r + '%' : ''}</small><b>${isFinite(x.m) ? 'בגיל ' + Math.floor(F.age + x.m / 12) : 'לא מגיעים'}</b><small>${isFinite(x.m) ? 'בעוד ' + flYears(x.m) : 'גם לא ב-60 שנה'}</small></div>`).join('')}</div>
    <p class="sub" style="margin:8px 0 0">${tx.length ? 'בחישוב: ' + tx.join(', ') : 'בלי מיסים ועלויות בחישוב'} · ${{ invest: 'דירה להשקעה', first: 'דירה ראשונה', upgrade: 'משפרי דיור' }[F.buyer] || ''}</p>`
    : `<p class="sub" style="margin:8px 0 0">כדי לראות מתי ${nm} מגיע למטרה בכל דרך, משלימים את השדות החסרים במחשבון.</p>`;
  const when = F.at ? `עודכן ${fpWhen(F.at)}${F.by && fpByName(F.by) ? ' ע"י ' + esc(fpByName(F.by)) : ''} · ` : '';
  const fill = where === 'fp' && fpIsRec(l) && flToFp(l, true) ? `<button type="button" class="btn sm brand" data-fltofp="${esc(l.id)}">העתקה לאסטרטגיה הפיננסית</button>` : '';
  return `<div class="card fl-g"><div class="card-head"><div><h3>היעדים הפיננסיים של ${nm}</h3><p class="sub keep">${when}מתוך אופניים, רכב, מטוס</p></div><div class="acts">${fill}${typeof fsdBtn === 'function' ? fsdBtn(l) : ''}${open}</div></div>
   <div class="kv fl-gk">${kv.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>${race}</div>`;
}
function flGoalsMeta(l) { if (!l.flight) return 'לא מולא'; const F = flNorm(l); return flHas(F, ['tInc', 'tWork']) ? 'הון מטרה ' + flMoney(flCalc(F).goal) : 'מולא חלקית'; }
// copy the goals into the financial strategy, only into fields that are still empty (0); dry=true only counts them
function flToFp(l, dry) {
  if (!l.flight || !l.fp) return 0;
  const F = flNorm(l), s = l.fp.st = fpsFill(l.fp.st), c = flCalc(F), set = [];
  if (!s.passive && flHas(F, ['tInc', 'tWork']) && c.reInc > 0) set.push(['passive', Math.round(c.reInc)]);
  if (!s.net && flHas(F, ['inc'])) set.push(['net', F.inc]);
  if (!s.save && flHas(F, ['inc', 'exp']) && c.save > 0) set.push(['save', Math.round(c.save)]);
  if (flHas(F, ['years']) && s.endY === fpsDef().endY && s.startY === fpsDef().startY && +s.startY + F.years !== +s.endY) set.push(['endY', +s.startY + Math.round(F.years)]);
  if (!dry) set.forEach(([k, v]) => { s[k] = v; });
  return set.length;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-flopen],[data-fltofp]'); if (!b) return;
  if (b.dataset.flopen) { flOpenFor(b.dataset.flopen); return; }
  const l = S.leads.find((x) => x.id === b.dataset.fltofp); if (!l || !fpIsRec(l)) return;
  const n = flToFp(l); if (n) { l.notes.push({ t: 'עכשיו', x: 'היעדים מאופניים, רכב, מטוס הועתקו לאסטרטגיה הפיננסית' }); fpSave(l); toast(`הועתקו ${n} שדות לאסטרטגיה הפיננסית`); }
  render();
});
