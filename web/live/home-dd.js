/* ---- live: home header tiles for managers (Orel 2026-11-23) ----
   Order: לידים, פגישות, כניסות לליווי, סגירות. Every tile opens the exact records behind its number, under the tiles:
   - לידים חדשים היום: company_dash_rows('leads', today) (same count as the tile)
   - פגישות היום: the calendar's meetings of today linked to a client (same list as meetsToday(); Orel 2026-11-22: only linked meetings count)
   - כניסות לליווי החודש: company_dash_rows('agr', this month) vs the 'agr' target (Mor's target, 12 in 11/2026)
   - סגירות החודש: company_dash_rows('y1all' + 'y2all', this month) vs the 'deals' target (Snir's target, 11 in 11/2026)
   Month meetings line: meetings held this month ('m_held') vs its target (Tamara 30 + Shon 10 = 40 in 11/2026).
   Uses cdHome()/cdOpen-style rows and cdDDView() from company-dash.js. All top-level names are var/function. */
var HD = { k: null, dd: null };
function hdIso(d) { return d.toISOString().slice(0, 10); }
function hdNext(s) { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return hdIso(d); }
function hdMeets() {
  return evs().filter((e) => e.date === TODAY_ISO && e.k === 'meet' && calP(e.who) && (e.lid || e.cl) && (!e.fbT || ['301', '307'].includes(e.fbT)))
    .sort((a, b) => tm(a.time) - tm(b.time));
}
function hdBar(v, t) { return `<i class="b4-bar"><em style="width:${Math.min(100, v / Math.max(1, t) * 100)}%"></em></i>`; }
function hdTiles(HR, MT) {
  const on = (k) => (HD.k === k ? ' on' : ''), ex = (k) => `aria-expanded="${HD.k === k}"`;
  return `<button type="button" class="b4${on('leads')}" data-hd="leads" ${ex('leads')}><b>${HR.newToday}</b><span>לידים חדשים היום<small class="b4-who">החודש: ${HR.leadsM}</small></span></button>
   <button type="button" class="b4${on('meet')}" data-hd="meet" ${ex('meet')}><b>${MT.n}</b><span>פגישות היום${MT.who ? `<small class="b4-who">אצל ${esc(MT.who)}</small>` : ''}<small class="b4-who">החודש התקיימו ${HR.held} מתוך ${HR.heldT}</small></span>${hdBar(HR.held, HR.heldT)}</button>
   <button type="button" class="b4${on('agr')}" data-hd="agr" ${ex('agr')}><b>${HR.agr}<small> מתוך ${HR.agrT}</small></b><span>כניסות לליווי החודש</span>${hdBar(HR.agr, HR.agrT)}</button>
   <button type="button" class="b4 money${on('sig')}" data-hd="sig" ${ex('sig')}><b>${HR.sig}<small> מתוך ${HR.sigT}</small></b><span>סגירות החודש</span>${hdBar(HR.sig, HR.sigT)}</button>`;
}
function hdMeetView() {
  const E = hdMeets(), nm = (e) => { const l = e.lid && S.leads.find((x) => x.id === e.lid); return l ? l.name : e.t || '—'; };
  const body = E.map((e) => `<tr><td>${esc(e.time || '—')}</td><td>${e.lid ? `<a href="#" data-hd="lead" data-id="${esc(e.lid)}">${esc(nm(e))}</a>` : esc(nm(e))}</td><td>${esc((calP(e.who) || { n: '—' }).n)}</td><td>${e.co ? esc((calP(e.co) || { n: '—' }).n) : '—'}</td><td>${e.fbT === '307' ? 'תכנון פיננסי' : 'פגישת אפיון'}</td></tr>`).join('');
  return `<div class="card cd-list" id="hdDD"><div class="card-head"><div><h3>פגישות היום · ${E.length}</h3>
      <p class="more-note" style="padding:0;text-align:start">רק פגישות שמקושרות ללקוח, בלי מבוטלות ו"לתאם מחדש". לחיצה על שם הלקוח פותחת את הכרטיס.</p></div><button class="btn ghost" data-hd="close">סגירה</button></div>
    ${E.length ? `<div class="tbl-wrap flat"><table class="tight cd-dd"><thead><tr><th>שעה</th><th>לקוח</th><th>עם מי</th><th>מי תיאם/ה</th><th>סוג</th></tr></thead><tbody>${body}</tbody></table></div>` : '<div class="more-note">אין היום פגישות</div>'}</div>`;
}
function hdList() {
  if (!HD.k) return '';
  if (HD.k === 'meet') return hdMeetView();
  if (!HD.dd) return '';
  const keep = CD.dd; CD.dd = HD.dd;
  try { return cdDDView().replace(/data-cd="ddclose"/g, 'data-hd="close"').replace(/data-cd="lead"/g, 'data-hd="lead"').replace('id="cdDD"', 'id="hdDD"'); } finally { CD.dd = keep; }
}
function hdOpen(k, HR) {
  const D = cdDataNow(); if (!D) return;
  const m0 = D.month, mEnd = cdMonthEnd(m0.slice(0, 7)), t = D.today;
  const def = { leads: [['leads'], t, hdNext(t), 'לידים חדשים היום', cdDefs().leads + ', שנוצרו היום', HR.newToday],
    agr: [['agr'], m0, mEnd, 'כניסות לליווי החודש', cdDefs().agr, HR.agr],
    sig: [['y1all', 'y2all'], m0, mEnd, 'סגירות החודש', 'דירות שנקנו החודש (יד 1 + יד 2) לפי תאריך רכישת הדירה, בלי עסקאות שירדו', HR.sig] }[k];
  const [keys, from, to, title, sub, expect] = def;
  const dd = HD.dd = { keys, from, to, title, sub, expect, rows: null, err: '', loading: true }; render();
  Promise.all(keys.map((x) => __LIVE.companyDashRows(x, from, to).then((r) => r.map((y) => ({ ...y, key: x })))))
    .then((a) => { dd.rows = [].concat(...a).sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : 0)); }, (e) => { dd.err = String(e && e.message || e); })
    .finally(() => { dd.loading = false; if (HD.dd === dd && cur() === 'home') render(); });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-hd]'); if (!b || cur() !== 'home') return;
  const k = b.dataset.hd;
  if (k === 'lead') { e.preventDefault(); if (S.leads.some((l) => l.id === b.dataset.id)) openLead(b.dataset.id); else toast('הליד הזה לא נמצא במערכת'); return; }
  if (k === 'close' || HD.k === k) { HD.k = null; HD.dd = null; render(); return; }
  const HR = cdHome(); if (!HR) return;
  HD.k = k; HD.dd = null;
  if (k === 'meet') { render(); } else hdOpen(k, HR);
  setTimeout(() => { const el = document.getElementById('hdDD'); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 60);
});
