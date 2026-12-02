// ---- live: Snir's two dashboards (Orel 2026-11-24, "נגיע אליו ונפתיע אותו")
// On "הדשבורד שלי" of the financial planner: first the planner's dashboard, then his sales-rep dashboard (my-dash.js).
// Planner numbers, two sources, each the most exact one for its question:
//   - where every client stands now: the board "לקוחות בליווי" (trk.js: Fireberry's deal + Snir's own moves, latest wins)
//   - closings, agreements, conversion and time: Fireberry's deals (fp_dash 0099), the same definitions as the company
//     dashboard: closing = purchase day set and process not 7/12 (= home tile "סגירות החודש"); agreement = linked meeting
//     "הגיע וחתם" (= "כניסות לליווי"). Target = Snir's target (getTarget, 11), יד 1 and יד 2 together (Orel).
// Conversion is per quarter (Orel): of the clients who entered support in the quarter, how many bought since.
// Average time = from the deal's creation to the purchase day, יד 1 apart from יד 2, without the days spent at מחלצי הון
// (our stage, Orel 24/11). Every number opens the clients behind it.
// Appended inside the demo scope by build-live.mjs: var/function only.
var SD = null;
function sdS() { if (!SD) SD = { q: { md: '', trk: '' }, D: null, busy: false, err: '', at: 0 }; return SD; }
function sdDay(iso) { return String(iso || '').slice(0, 10); }
function sdLoad(force) {
  const D = sdS();
  if (D.busy || typeof __LIVE === 'undefined' || !__LIVE.fpDash) return;
  if (!force && D.at && Date.now() - D.at < 5 * 60e3) return;
  D.busy = true;
  __LIVE.fpDash().then((rows) => {
    D.D = (rows || []).filter(Array.isArray).map((r) => ({ id: r[0], lead: r[1], t: String(r[2] || ''), proc: String(r[3] || ''), dc: sdDay(r[4]), db: sdDay(r[5]), owner: r[6] || '', mst: String(r[7] || ''), seller: r[8] || '', name: r[9] || '' }));
    D.err = '';
  }).catch((e) => { D.err = String((e && e.message) || e); })
    .finally(() => { D.busy = false; D.at = Date.now(); if (['mydash', 'trk'].includes(cur())) render(); });
}
// the same rules as company_dash_rows (0020)
function sdClosed(d) { return !!d.db && !['7', '12'].includes(d.proc); }
function sdFell(d) { return ['7', '12'].includes(d.proc); }
function sdAgr(d) { return d.mst === '9'; }
function sdQ(iso) { const m = +iso.slice(5, 7); return iso.slice(0, 4) + '-Q' + Math.ceil(m / 3); }
function sdQName(q) { return 'רבעון ' + q.slice(-1) + ' · ' + q.slice(0, 4); }
function sdQs(n) { const out = [], d = new Date(TODAY_ISO + 'T12:00:00'); d.setDate(1); for (let i = 0; i < n; i++) { const q = sdQ(KPI_DAY.format(d)); if (!out.includes(q)) out.push(q); d.setMonth(d.getMonth() - 3); } return out; }
function sdLeadName(d) { const l = d.lead && S.leads.find((x) => x.id === d.lead); return (l && l.name) || d.name || 'לקוח'; }
// days the client spent at מחלצי הון (from the board's history); counted out of the average time
function sdXtrDays(leadId, from, to) {
  const l = leadId && S.leads.find((x) => x.id === leadId), H = l && l.ftrk && Array.isArray(l.ftrk.hist) ? l.ftrk.hist : [];
  let n = 0;
  H.forEach((h, i) => { if (h.st !== TRK_XTR) return; const a = Math.max(Date.parse(h.at), Date.parse(from)), nx = H[i + 1], b = Math.min(nx ? Date.parse(nx.at) : Date.now(), Date.parse(to + 'T23:59:59'));
    if (isFinite(a) && isFinite(b) && b > a) n += (b - a) / 864e5; });
  return n;
}
function sdAvg(a) { return a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null; }
// ---------- search: any client, straight to the card / the financial planning / bike-car-plane / his place on the board
function sdHits(q) {
  q = String(q || '').trim(); if (q.length < 2) return [];
  const t = q.toLowerCase(), dg = q.replace(/\D/g, ''), out = [];
  for (const l of trkPool()) {
    if (!l || !l.id) continue;
    if (String(l.name || '').toLowerCase().includes(t) || (dg.length >= 3 && String(l.phone || '').replace(/\D/g, '').includes(dg))) { out.push(l); if (out.length >= 60) break; }
  }
  const w = (l) => (trkCur(l) ? 2 : 0) + (fpIsRec(l) ? 1 : 0);
  return out.sort((a, b) => w(b) - w(a)).slice(0, 12);
}
function sdRes(where) {
  const q = sdS().q[where] || '';
  if (q.trim().length < 2) return '';
  const H = sdHits(q);
  if (!H.length) return '<p class="sub sd-none">לא נמצא לקוח כזה</p>';
  return `<div class="sd-hits">${H.map((l) => { const c = trkCur(l);
    return `<div class="sd-hit"><div class="sd-hn"><b>${esc(l.name || '')}</b><small dir="ltr">${esc(l.phone || '')}</small></div>
      <div class="sd-hs">${typeof ssChip === 'function' ? ssChip(l) : ''}${c ? ` <span class="chip" style="background:${TRK_T[c.t].c}22;color:${TRK_T[c.t].c}">${esc(TRK_T[c.t].d)} · ${esc(trkStName(c.t, c.st))}</span>` : ''}</div>
      <div class="sd-ha"><a class="btn sm brand" href="#client-${esc(l.id)}">${ic('users', 14)}כרטיס לקוח</a>
        ${fpIsRec(l) ? `<a class="btn sm glass" href="#client-${esc(l.id)}/fin">${ic('wallet', 14)}תכנון פיננסי</a>` : `<button type="button" class="btn sm glass" data-sd="fp" data-id="${esc(l.id)}">${ic('plus', 14)}פתיחת תכנון פיננסי</button>`}
        <button type="button" class="btn sm glass" data-flopen="${esc(l.id)}">${ic('plane', 14)}אופניים, רכב, מטוס</button>
        ${c ? `<button type="button" class="btn sm glass" data-sd="board" data-id="${esc(l.id)}">${ic('kanban', 14)}בלוח הליווי</button>` : ''}</div></div>`; }).join('')}</div>`;
}
function sdSearch(where) {
  return `<div class="card sd-search fade-in"><label class="sd-ql">${ic('filter', 16)}<input class="sel fp-q" id="sdQ-${where}" data-sdq="${where}" type="text" dir="rtl" autocomplete="off" spellcheck="false" placeholder="חיפוש לקוח: שם או טלפון. משם ישר לכרטיס, לתכנון הפיננסי או לאופניים, רכב, מטוס" value="${esc(sdS().q[where] || '')}"></label>
    <div id="sdRes-${where}">${sdRes(where)}</div></div>`;
}
// ---------- the planner's dashboard
function sdPlanner(who) {
  const D = sdS(); trkLoad(false); sdLoad(false);
  const rows = trkRows(), act = rows.filter((r) => r.c && !TRK_END[r.c.st] && r.c.t !== 't1'), xtr = act.filter((r) => r.c.st === TRK_XTR), sup = act.filter((r) => r.c.st !== TRK_XTR);
  const y1 = sup.filter((r) => r.c.t === 't3'), y2 = sup.filter((r) => r.c.t === 't2'), dr = sup.filter((r) => r.c.st === 'draft'), t1 = rows.filter((r) => r.c && r.c.t === 't1' && !TRK_END[r.c.st]);
  const BC = [['לקוח', (r) => kLead(r.l.id, r.l.name)], ['מסלול', (r) => esc(TRK_T[r.c.t].d)], ['שלב', (r) => esc(trkStName(r.c.t, r.c.st))], ['ימים בשלב', (r) => { const d = trkDays(r.c.at); return d == null ? '—' : `<span class="k-n ${trkTone(r.c.st, d)}" style="font-size:13px;min-width:28px">${d}</span>`; }], ['פרויקט', (r) => esc(r.c.proj || '—')]];
  const byDays = (a, b) => String(a.c.at).localeCompare(String(b.c.at));
  const board = `<div class="grid stagger sd-5" style="margin-bottom:10px">
      ${kKpi(sup.length, 'לקוחות בליווי', `יד 1 ויד 2 יחד, בלי מחלצי הון${t1.length ? ` · ועוד ${t1.length} בפגישת תכנון אסטרטגי` : ''}`)}
      ${kKpi(y1.length, 'מתוכם יד 1', 'פרויקטים חדשים')}
      ${kKpi(y2.length, 'מתוכם יד 2', 'חיפה והקריות')}
      ${kKpi(dr.length, 'בטיוטות', 'משא ומתן, בקשת רכישה וטיוטות חוזה')}
      ${kKpi(xtr.length, 'מחלצי הון', 'לא תלוי בשניר · לא נספר בזמן הממוצע')}</div>
    <div class="card" style="margin-bottom:14px">${kRow('לקוחות בליווי · יד 1', y1.slice().sort(byDays), BC, 'הוותיקים בשלב למעלה')}${kRow('לקוחות בליווי · יד 2', y2.slice().sort(byDays), BC, 'הוותיקים בשלב למעלה')}${kRow('בטיוטות', dr.slice().sort(byDays), BC, '', 'warm')}${kRow('מחלצי הון', xtr.slice().sort(byDays), BC)}
      <div class="more-note">מלוח "לקוחות בליווי": העסקה ב-Fireberry, וכל הזזה ששניר עשה בלוח (האחרון קובע). <a href="#trk">ללוח המלא ←</a></div></div>`;
  if (D.err) return board + `<div class="nudge">המספרים מ-Fireberry לא נטענו (${esc(D.err)}). <button type="button" class="btn sm glass" data-sd="reload">נסו שוב</button></div>`;
  if (!D.D) return board + '<div class="more-note">טוען את העסקאות מ-Fireberry…</div>';
  const F = D.D, m0 = TODAY_ISO.slice(0, 8) + '01', inM = (x) => x && x >= m0 && x <= TODAY_ISO;
  // closings this month vs the target (= home tile "סגירות החודש" + team table)
  const cl = F.filter((d) => sdClosed(d) && inM(d.db)), T = +getTarget(who, MONTH_KEY) || 0, exp = T * WD_DONE / WD_TOTAL, ps = T ? paceState(cl.length, exp) : null;
  const c1 = cl.filter((d) => d.t === '1').length, mine = (d) => d.owner === who || d.seller === who;
  const target = uiTile({ title: 'סגירות החודש מול היעד', value: cl.length, raw: cl.length, target: T || null, pace: T ? Math.round(WD_DONE / WD_TOTAL * 100) : null, tone: ps ? ps.cls : '', chip: ps ? ps.i + ' ' + ps.t : '', chipTone: ps ? ps.chg : 'flat',
    details: `יד 1: ${c1} · יד 2: ${cl.length - c1} (היעד משותף) · בקצב היום צריך ${Math.round(exp)} · צפי לסוף החודש ${proj(cl.length)}` });
  const agr = F.filter((d) => sdAgr(d) && inM(d.dc) && mine(d));
  // conversion per quarter: entered support in the quarter -> bought since (and fell)
  const QS4 = sdQs(4), qRow = (q) => { const c = F.filter((d) => sdAgr(d) && d.dc && sdQ(d.dc) === q), b = c.filter(sdClosed), f = c.filter(sdFell); return { q, c, b, f, p: c.length ? Math.round(b.length / c.length * 100) : null }; };
  const QR = QS4.map(qRow), qNow = QR[0], qPrev = QR.find((x, i) => i > 0 && x.c.length) || null, qMax = Math.max(1, ...QR.map((x) => x.p || 0));
  const conv = `<div class="card sd-conv"><div class="card-head"><div><h3>${ic('trophy', 16)} אחוז המרה מלקוח בליווי לסגירה, לפי רבעון</h3><p class="sub">מכל מי שנכנס לליווי ברבעון (הסכם ליווי, "הגיע וחתם"), כמה כבר קנו דירה. רבעון שעוד רץ ממשיך לעלות</p></div></div>
    <div class="sd-qs">${QR.slice().reverse().map((x) => `<div class="sd-q ${x === qNow ? 'now' : ''}"><b>${x.p == null ? '—' : x.p + '%'}</b><span class="sd-qb"><i style="height:${x.p == null ? 0 : Math.max(4, Math.round(x.p / qMax * 100))}%"></i></span><small>${sdQName(x.q)}</small><small>${x.b.length} מתוך ${x.c.length}${x.f.length ? ` · ${x.f.length} נפלו` : ''}</small></div>`).join('')}</div>
    ${qPrev && qNow.p != null && qPrev.p != null ? `<p class="sub" style="margin:8px 0 0">${qNow.p >= qPrev.p ? '▲' : '▼'} ${Math.abs(qNow.p - qPrev.p)} נקודות לעומת ${sdQName(qPrev.q)}</p>` : ''}</div>`;
  // average time to closing, יד 1 apart from יד 2, without מחלצי הון days (closings of the last 12 months)
  const y0 = (() => { const d = new Date(TODAY_ISO + 'T12:00:00'); d.setFullYear(d.getFullYear() - 1); return KPI_DAY.format(d); })();
  const dur = (d) => Math.max(0, (Date.parse(d.db) - Date.parse(d.dc)) / 864e5 - sdXtrDays(d.lead, d.dc, d.db));
  const closed12 = F.filter((d) => sdClosed(d) && d.dc && d.db >= y0), tt = (t) => closed12.filter((d) => d.t === t).map(dur);
  const nowAge = (t) => sup.filter((r) => r.c.t === t).map((r) => { const ds = (trkS().D && trkS().D.get(r.l.id)) || [], c = ds.map((x) => x.created).filter(Boolean).sort()[0] || (r.l.ftrk && r.l.ftrk.hist && r.l.ftrk.hist[0] && r.l.ftrk.hist[0].at);
    return c ? Math.max(0, (Date.now() - Date.parse(c)) / 864e5 - sdXtrDays(r.l.id, c, TODAY_ISO)) : null; }).filter((x) => x != null);
  const a1 = sdAvg(tt('1')), a2 = sdAvg(tt('2')), n1 = sdAvg(nowAge('t3')), n2 = sdAvg(nowAge('t2'));
  const time = `<div class="grid g-4 stagger" style="margin-bottom:10px">
      ${kKpi(a1 == null ? '—' : a1 + ' ימים', 'זמן ממוצע עד סגירה · יד 1', `${tt('1').length} סגירות ב-12 החודשים האחרונים`)}
      ${kKpi(a2 == null ? '—' : a2 + ' ימים', 'זמן ממוצע עד סגירה · יד 2', `${tt('2').length} סגירות ב-12 החודשים האחרונים`)}
      ${kKpi(n1 == null ? '—' : n1 + ' ימים', 'בליווי כרגע · יד 1', 'ממוצע מאז פתיחת העסקה')}
      ${kKpi(n2 == null ? '—' : n2 + ' ימים', 'בליווי כרגע · יד 2', 'ממוצע מאז פתיחת העסקה')}</div>
    <div class="more-note">מתאריך פתיחת העסקה ב-Fireberry ועד תאריך רכישת הדירה. הימים שהלקוח היה ב"מחלצי הון" לא נספרים, ומי שנמצא שם עכשיו לא בממוצע.</div>`;
  const DC = [['לקוח', (d) => d.lead ? kLead(d.lead, sdLeadName(d)) : esc(d.name || 'לקוח')], ['סוג', (d) => d.t === '1' ? 'יד 1' : 'יד 2'], ['נפתחה', (d) => kDate(d.dc)], ['נרכשה', (d) => d.db ? kDate(d.db) : '—'], ['בעלים', (d) => kWho(d.owner)]];
  const top = `<div class="grid g-4 stagger sd-top" style="margin-bottom:10px">${target}
      ${kKpi(agr.length, 'הסכמים חתומים החודש', 'כל ההסכמים שלך: מפגישות שלך (גם אפיון) או עסקאות בבעלותך')}
      ${kKpi(qNow.p == null ? '—' : qNow.p + '%', 'המרה לסגירה ברבעון הזה', `${qNow.b.length} קנו מתוך ${qNow.c.length} שנכנסו לליווי`)}
      ${kKpi(cl.filter(mine).length, 'מהסגירות החודש בבעלותך', `מתוך ${cl.length} בחברה`)}</div>
    <div class="card" style="margin-bottom:14px">${kRow('הסגירות החודש', cl, DC, 'יד 1 + יד 2 לפי תאריך הרכישה, כמו בדף הבית', 'ok')}${kRow('הסכמים חתומים החודש', agr, DC)}</div>`;
  // focus for today (Orel 24/11 "be creative"): the oldest stuck clients, what can still close this month, the slowest stage
  const stuck = sup.filter((r) => trkTone(r.c.st, trkDays(r.c.at)) === 'late').sort(byDays).slice(0, 3);
  const near = sup.filter((r) => ['draft', 'key'].includes(r.c.st) && !(r.c.t === 't2' && r.c.st === 'key'));
  const SL = []; ['t3', 't2'].forEach((t) => TRK_T[t].st.forEach(([k, n]) => { if (k === TRK_XTR || k === 'key') return; const R = sup.filter((r) => r.c.t === t && r.c.st === k), d = R.map((r) => trkDays(r.c.at)).filter((x) => x != null);
    if (d.length) SL.push({ t, k, n, c: R.length, avg: sdAvg(d) }); }));
  const slow = SL.slice().sort((a, b) => b.avg - a.avg)[0];
  const y2t = typeof __LIVE !== 'undefined' && typeof sdY2Tasks === 'function' ? sdY2Tasks(who) : '';
  const left = T ? Math.max(0, T - cl.length) : 0;
  const focus = `<div class="card sd-focus"><div class="card-head"><div><h3>${ic('bolt', 16)} הפוקוס של היום</h3><p class="sub">מה יקצר הכי הרבה את התהליך ויקרב לעמידה ביעד</p></div></div>
    <div class="sd-fg">
      <div class="sd-f"><b>${T ? (left ? `חסרות ${left} סגירות ליעד` : 'היעד החודשי הושג') : 'אין יעד מוגדר'}</b><small>${near.length ? `${near.length} לקוחות בטיוטות / בקשת רכישה יכולים להיסגר החודש` : 'אין כרגע לקוחות בטיוטות'}</small>
        ${near.slice(0, 4).map((r) => `<button type="button" class="chip ok" data-sd="board" data-id="${esc(r.l.id)}">${esc(r.l.name || '')}</button>`).join('')}</div>
      <div class="sd-f"><b>${stuck.length ? `${stuck.length} תקועים הכי הרבה זמן` : 'אין לקוחות תקועים מעל 30 יום'}</b><small>מחלצי הון לא נספרים</small>
        ${stuck.map((r) => `<button type="button" class="chip late" data-sd="board" data-id="${esc(r.l.id)}">${esc(r.l.name || '')} · ${trkDays(r.c.at)} ימים</button>`).join('')}</div>
      <div class="sd-f"><b>${slow ? `צוואר הבקבוק: ${esc(slow.n)}` : 'אין עדיין נתוני שלבים'}</b><small>${slow ? `${esc(TRK_T[slow.t].d)} · ${slow.c} לקוחות · ממוצע ${slow.avg} ימים בשלב` : ''}</small>
        ${SL.length ? `<span class="sd-sl">${SL.map((x) => `<span class="${x === slow ? 'on' : ''}" title="${esc(TRK_T[x.t].d)} · ${esc(x.n)}">${x.t === 't3' ? 'יד 1' : 'יד 2'} · ${esc(x.n)}: <b>${x.avg}</b> ימ׳</span>`).join('')}</span>` : ''}</div>
    </div>${y2t}</div>`;
  return `${focus}${sdPrep(who)}${top}${board}${sdWaitPlan(rows, who)}${sdStale(sup)}${conv}<h2 class="sec-t">${ic('clock', 16)} זמן ממוצע בתהליך</h2>${time}
    <p class="fine-s">מסונכרן עם Fireberry ${D.at ? 'לפני ' + Math.max(0, Math.round((Date.now() - D.at) / 60e3)) + ' דק׳' : ''} · מתעדכן לבד כל 5 דקות · <button type="button" class="linkbtn" data-sd="reload">רענון עכשיו</button></p>`;
}
document.addEventListener('input', (e) => { const t = e.target; if (!t || !t.dataset || !t.dataset.sdq) return; const w = t.dataset.sdq; sdS().q[w] = t.value; const b = document.getElementById('sdRes-' + w); if (b) b.innerHTML = sdRes(w); });
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-sd]'); if (!b) return;
  const l = b.dataset.id ? S.leads.find((x) => x.id === b.dataset.id) : null;
  if (b.dataset.sd === 'reload') { sdLoad(true); trkLoad(true); render(); return; }
  if (b.dataset.sd === 'fp' && l) { fpOpenRec(l); return; }
  if (b.dataset.sd === 'board' && l) { const T = trkS(), c = trkCur(l); T.sel = l.id; if (c && !TRK_END[c.st]) T.tab = c.t; if (cur() === 'trk') render(); else location.hash = 'trk'; setTimeout(() => { const p = document.querySelector('.trk-panel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); }
});
// Snir <-> Mark (Mark's thread builds y2 screens and __LIVE.y2Board): Snir's open tasks from Mark, shown only when it exists
var SD_Y2 = { rows: null, busy: false, at: 0 };
function sdY2Tasks(who) {
  if (typeof __LIVE === 'undefined' || typeof __LIVE.y2Board !== 'function') return '';
  if (!SD_Y2.busy && Date.now() - SD_Y2.at > 120e3) { SD_Y2.busy = true; SD_Y2.at = Date.now();
    Promise.resolve(__LIVE.y2Board()).then((d) => { const T = (d && (d.tasks || d.task)) || []; SD_Y2.rows = (Array.isArray(T) ? T : []).filter((t) => t && t.owner === who && !t.done_at); })
      .catch(() => { SD_Y2.rows = null; }).finally(() => { SD_Y2.busy = false; if (cur() === 'mydash') render(); }); }
  if (!SD_Y2.rows) return '';
  return `<div class="sd-y2"><b>${ic('users', 15)} ממארק: ${SD_Y2.rows.length ? SD_Y2.rows.length + ' משימות פתוחות שלך' : 'אין משימות פתוחות'}</b>
    ${SD_Y2.rows.slice(0, 5).map((t) => `<small>· ${esc(t.text || t.title || 'משימה')}${t.due ? ' · עד ' + esc(String(t.due).slice(0, 10).split('-').reverse().join('.')) : ''}</small>`).join('')}
    <a class="mini-open" href="#y2clients">ללקוחות ומאצ׳ים ←</a></div>`;
}

// ---------- Orel 25/11 "10/10" (no money, no tabs): prep for today's planning meetings, signed clients still waiting for one,
// and cleaning the board of clients who have not moved in 90 days (so "לקוחות בליווי" is a true number)
var SD_STALE = 90;
function sdPlanMeets(who) {   // Snir's planning meetings (Fireberry type 307) from the team KPI data
  const M = (typeof KPI !== 'undefined' && KPI && KPI.data && KPI.data.meets) || [];
  return M.filter((m) => m.seller === who && m.atype === '307' && m.start && !['2', '11'].includes(m.status));
}
function sdLeadOf(id) { return id ? S.leads.find((x) => x.id === id) : null; }
function sdPrepBtns(l) {
  if (!l) return '';
  const chk = trkChk(l, 't1'), done = chk.filter((x) => x.on).length;
  return `<span class="chip ${l.q ? 'ok' : 'late'}">${l.q ? 'שאלון ✓' : 'שאלון לא מולא'}</span>
    <span class="chip ${fpIsRec(l) ? 'ok' : ''}">${fpIsRec(l) ? 'תכנון פיננסי נפתח' : 'אין עדיין תכנון פיננסי'}</span>
    <span class="chip">צ׳ק ליסט ${done}/${chk.length}</span>
    <a class="btn sm brand" href="#client-${esc(l.id)}">${ic('users', 14)}כרטיס + שאלון</a>
    ${fpIsRec(l) ? `<a class="btn sm glass" href="#client-${esc(l.id)}/fin">${ic('wallet', 14)}תכנון פיננסי</a>` : `<button type="button" class="btn sm glass" data-sd="fp" data-id="${esc(l.id)}">${ic('plus', 14)}פתיחת תכנון פיננסי</button>`}`;
}
function sdPrep(who) {
  const t1 = new Date(TODAY_ISO + 'T12:00:00'); t1.setDate(t1.getDate() + 1); const tom = KPI_DAY.format(t1);
  const L = sdPlanMeets(who).filter((m) => [TODAY_ISO, tom].includes(kDay(m.start))).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!L.length) return '';
  return `<div class="card sd-prep"><div class="card-head"><div><h3>${ic('cal', 16)} הכנה לפגישות התכנון היום ומחר</h3><p class="sub">לכל לקוח: האם מילא שאלון, האם נפתח תכנון פיננסי, וכמה מהצ׳ק ליסט של פגישת התכנון מוכן</p></div></div>
    ${L.map((m) => { const l = sdLeadOf(m.lead);
      return `<div class="sd-pr"><div class="sd-hn"><b>${kDay(m.start) === TODAY_ISO ? 'היום' : 'מחר'} ${mdHm(m.start)}</b> · ${l ? esc(l.name || '') : esc(m.name || 'לקוח')}</div><div class="sd-ha">${l ? sdPrepBtns(l) : m.lead ? `<a class="btn sm brand" href="#client-${esc(m.lead)}">${ic('users', 14)}כרטיס + שאלון</a>` : '<small>הפגישה לא מקושרת ללקוח בפיירברי</small>'}</div></div>`; }).join('')}</div>`;
}
function sdWaitPlan(rows, who) {
  const up = new Map(); sdPlanMeets(who).filter((m) => Date.parse(m.start) > Date.now() - 864e5).forEach((m) => { if (m.lead && !up.has(m.lead)) up.set(m.lead, m); });
  const W = rows.filter((r) => (r.c && r.c.t === 't1' && !TRK_END[r.c.st]) || !r.c).map((r) => {
    const meet = up.get(r.l.id), set = !!meet || trkChk(r.l, 't1').some((x) => x.id === 'meet' && x.on);
    const since = r.c ? r.c.at : (r.l.ssAt || '');
    return { l: r.l, meet, set, d: trkDays(since) };
  }).sort((a, b) => (a.set - b.set) || ((b.d || 0) - (a.d || 0)));
  if (!W.length) return '';
  const no = W.filter((x) => !x.set);
  const C = [['לקוח', (x) => kLead(x.l.id, x.l.name)], ['פגישת תכנון', (x) => x.meet ? `<span class="chip ok">${esc(kDay(x.meet.start).split('-').reverse().join('.'))} ${mdHm(x.meet.start)}</span>` : x.set ? '<span class="chip ok">סומן שנקבעה</span>' : '<span class="chip late">עוד לא נקבעה</span>'],
    ['ימים מאז החתימה', (x) => x.d == null ? '—' : `<span class="k-n ${x.set ? '' : trkTone('wait', x.d)}" style="font-size:13px;min-width:28px">${x.d}</span>`], ['שאלון', (x) => x.l.q ? '✓' : '—']];
  return `<div class="card" style="margin-bottom:14px">${kRow('חתמו על ליווי וממתינים לפגישת תכנון', W, C, no.length ? `${no.length} עוד בלי פגישה ביומן, הוותיקים למעלה` : 'לכולם כבר נקבעה פגישה', no.length ? 'late' : 'ok')}</div>`;
}
function sdKept(l) { const k = l.ftrk && l.ftrk.okAt; return k && (Date.now() - Date.parse(k)) / 864e5 < SD_STALE; }
function sdStale(sup) {
  const R = sup.filter((r) => (trkDays(r.c.at) || 0) > SD_STALE && !sdKept(r.l)).sort((a, b) => String(a.c.at).localeCompare(String(b.c.at)));
  if (!R.length) return '';
  const C = [['לקוח', (r) => kLead(r.l.id, r.l.name)], ['מסלול ושלב', (r) => esc(TRK_T[r.c.t].d + ' · ' + trkStName(r.c.t, r.c.st))], ['ימים בלי תזוזה', (r) => `<span class="k-n late" style="font-size:13px;min-width:28px">${trkDays(r.c.at)}</span>`],
    ['מה עושים', (r) => `<span class="sd-ha"><button type="button" class="btn sm glass" data-sd="keep" data-id="${esc(r.l.id)}">${ic('check', 14)}עדיין בליווי</button>
      <select class="sel" data-trkdrop="${esc(r.l.id)}" aria-label="נשר מהליווי: סיבה"><option value="">נשר: סיבה…</option>${TRK_WHY.map((w) => `<option>${esc(w)}</option>`).join('')}</select></span>`]];
  return `<div class="card sd-stale" style="margin-bottom:14px">${kRow('ניקוי הלוח: לא זזו מעל ' + SD_STALE + ' יום', R, C, 'לכל לקוח: "עדיין בליווי" (יחזור לרשימה רק אחרי עוד 90 יום) או "נשר" עם סיבה. ככה "לקוחות בליווי" הוא מספר אמיתי', 'late')}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-sd="keep"]'); if (!b) return;
  const l = sdLeadOf(b.dataset.id); if (!l) return;
  const at = new Date().toISOString(), k = l.ftrk = Object.assign({ hist: [], chk: {} }, l.ftrk || {});
  k.okAt = at; k.okBy = ME ? ME.id : '';
  l.notes = l.notes || []; l.notes.push({ t: nowTxt(), at, x: `דשבורד לקוחות: אושר שעדיין בליווי (${ME ? ME.name : ''})` });
  fpSave(l); render(); toast(`${first(l.name)}: נשאר בליווי`);
});
