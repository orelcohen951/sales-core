/* ---- live: "צוות ושכר" table, target columns on real data (Orel 2026-11-23: "תדייק את כולם מתחילת נובמבר עד היום",
   "השכר לא רלוונטי ... אני מדבר על היעד והעמידה בו") ----
   One row per person (Shon was listed twice: once as a seller with made-up numbers, once as a coordinator).
   Each person is measured on the target Orel set for them (app_state 'targets', getTarget()):
     תמרה, שון  = meetings that took place this month (their own Fireberry meetings, the same count as the pay screen, payCount)
     מור        = כניסות לליווי this month: company_dash_rows('agr'), the same records as the home tile "כניסות לליווי החודש"
     שניר       = closings this month (apartments bought, יד 1 + יד 2): company_dash_rows('y1all' + 'y2all'), same as the home tile "סגירות החודש"
   The column shows the actual against the target, % to date and the month-end forecast at the current pace (proj()).
   The pay columns are left as they were (Orel: pay will be handled separately). */
var TML = { rows: null, busy: false, at: 0, err: '' };
var TM_PEOPLE = [
  { id: 'shiran', role: 'מתאמת פגישות', kind: 'held' },
  { id: 'omer', role: 'מתאם פגישות · יועץ בהכשרה', kind: 'held', also: 'michal' },
  { id: 'dana', role: 'פגישות מכירה וצירוף לליווי', kind: 'agr' },
  { id: 'yossi', role: 'תכנון פיננסי וסגירות', kind: 'deals' },
];
function tmMonth() { const m0 = TODAY_ISO.slice(0, 8) + '01', [y, m] = m0.split('-').map(Number); return [m0, m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`]; }
function tmLoad(force) {
  if (TML.busy || !isMgr() || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.companyDashRows) return;
  if (!force && TML.rows && Date.now() - TML.at < 120000) return;
  TML.busy = true; TML.err = '';
  const [from, to] = tmMonth();
  Promise.all(['agr', 'y1all', 'y2all'].map((k) => __LIVE.companyDashRows(k, from, to).then((r) => r.map((x) => ({ ...x, key: k })))))
    .then((a) => { const all = [].concat(...a); TML.rows = { agr: all.filter((x) => x.key === 'agr'), deals: all.filter((x) => x.key !== 'agr') }; TML.at = Date.now(); },
      (e) => { TML.err = String(e && e.message || e); })
    .finally(() => { TML.busy = false; if (cur() === 'team') render(); });
}
function tmPerf(p) {
  const T = getTarget(p.id, MONTH_KEY);
  if (p.kind === 'held') {
    if (!payReady(p.id)) { payLoad(p.id); return { wait: true, T }; }
    const m = M(p.id);
    return { a: m.attended, T, unit: 'פגישות שהגיעו', sub: `${m.coordinated} תואמו החודש` };
  }
  if (!TML.rows) { tmLoad(); return { wait: true, T }; }
  const R = TML.rows[p.kind], own = R.filter((x) => x.owner === p.id).length;
  return { a: R.length, T, unit: p.kind === 'agr' ? 'כניסות לליווי' : 'סגירות', sub: p.kind === 'agr' ? `${own} מהן בבעלות ${user(p.id).name}` : `יד 1 + יד 2 · ${own} בבעלות ${user(p.id).name}` };
}
function vTeamLive() {
  if (isMgr()) tmLoad();
  const rows = TM_PEOPLE.map((p) => {
    const u = user(p.id), isC = u.role === 'coord', m = M(p.id);
    const pr = isC ? coordPay(projCoord(m)) : sellerPay(projSeller(m)), now = isC ? coordPay(m) : sellerPay(m);
    const ids = [p.id].concat(p.also ? [p.also] : []);
    const open = S.leads.filter((l) => (ids.includes(l.coord) || ids.includes(l.rep)) && l.stage !== 'won').length;
    return { p, u, pr, now, open, f: tmPerf(p) };
  });
  const cell = (f) => {
    if (f.wait) return [`<span class="sub">טוען מפיירברי…</span>`, `<span class="sub">יעד ${f.T}</span>`];
    const pct = f.T ? f.a / f.T * 100 : 0, fc = proj(f.a), fpct = f.T ? fc / f.T * 100 : 0, ps = f.T ? paceState(f.a, f.T * WD_DONE / WD_TOTAL) : null;
    return [`<b>${f.a}</b> ${f.unit}<div class="sub" style="font-size:12px">${f.sub}</div>`,
      `<div class="row" style="flex-wrap:nowrap;gap:8px"><div class="lb-bar" style="flex:1;min-width:70px"><span style="width:${Math.min(100, pct)}%"></span></div><b>${f.a} מתוך ${f.T}</b>${paceChip(ps)}</div>
       <div class="sub" style="font-size:12px">${Math.round(pct)}% עד היום · צפי ${fc} (${Math.round(fpct)}%)</div>`];
  };
  const [from] = tmMonth();
  return `<div class="head fade-in"><div><h1>צוות ושכר</h1><p>${MONTH_NAME}: מ-${from.slice(8, 10).replace(/^0/, '')}/${+from.slice(5, 7)} עד היום · עמידה ביעד לפי הנתונים מפיירברי · צפי לפי קצב ימי העבודה (${WD_DONE} מתוך ${WD_TOTAL})</p></div>
    ${isMgr() ? `<div class="acts"><button class="btn glass" data-tmx="reload">${ic('log')}רענון</button></div>` : ''}</div>
  ${TML.err ? `<div class="nudge" style="margin-bottom:12px">הנתונים של מור ושניר לא נטענו (${esc(TML.err)}). <button type="button" class="btn sm glass" data-tmx="reload">נסו שוב</button></div>` : ''}
  <div class="tbl-wrap fade-in"><table><thead><tr><th>עובד</th><th>תפקיד</th><th>ביצוע עד היום</th><th>עמידה ביעד (צפי)</th><th>שכר עד היום</th><th>צפי שכר</th><th>לידים פתוחים</th><th></th></tr></thead><tbody>
  ${rows.map((r) => { const [c1, c2] = cell(r.f); return `<tr data-payof="${r.u.id}"><td><div class="nm"><span class="ava" style="background:${r.u.c}">${initials(r.u.name)}</span><b>${r.u.name}</b></div></td><td>${r.p.role}</td>
   <td>${c1}</td><td>${c2}</td>
   <td>${fmt(r.now.total)}</td><td><b>${fmt(r.pr.total)}</b></td><td>${r.open}</td><td><span class="chip">פירוט ←</span></td></tr>`; }).join('')}
  </tbody></table></div>
  <p style="color:var(--ink-2);font-size:13px;margin:12px 4px 0">היעדים: תמרה ${getTarget('shiran', MONTH_KEY)} ושון ${getTarget('omer', MONTH_KEY)} פגישות שהגיעו (פגישה שמקושרת ללקוח בסטטוס התקיימה / פולואפ / הגיע וחתם / הגיע ולא חתם), מור ${getTarget('dana', MONTH_KEY)} כניסות לליווי (כמו בכרטיס "כניסות לליווי החודש" בבית), שניר ${getTarget('yossi', MONTH_KEY)} סגירות (כמו בכרטיס "סגירות החודש"). לחיצה על עובד פותחת את מסך השכר שלו.</p>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-tmx]'); if (!b || cur() !== 'team') return;
  TML.rows = null; TML.at = 0; ['shiran', 'omer'].forEach((id) => { if (typeof PAYL !== 'undefined') delete PAYL.at[id]; payLoad(id, true); }); tmLoad(true); render();
});
