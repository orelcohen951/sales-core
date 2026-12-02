/* ---- live: "היעד שלי" (Orel 2026-11-25: "שנשנה את עמודת השכר שלי לעמודה של היעד שלי. בלי כסף") ----
   Replaces "השכר שלי" in the team's menus (Tamara, Shon, Mor, Snir). No money anywhere on this screen: only the person's
   monthly target (app_state 'targets', getTarget()), what they did so far this month, and the pace (paceState, ui-tile.js).
   The numbers are exactly the managers' team table (team-live.js):
     תמרה, שון  = their own meetings that took place this month (my_kpis via payLoad/payCount, statuses 1/8/9/10)
     מור        = כניסות לליווי this month, company-wide (my_goal 0126 'agr' = company_dash_rows 'agr')
     שניר       = closings this month, יד 1 + יד 2, company-wide (my_goal 0126 'deals' = company_dash_rows 'y1all' + 'y2all') */
// state behind a function, not a top-level var: these files run after the first render (a var would still be undefined)
function goalS() { return window.__goalS || (window.__goalS = { k: null, at: 0, busy: false, err: '', tick: null }); }
// whose target: Shon is one person with two personas; his target is the coordinator one (10 meetings)
function goalId(u) { u = u || ME; if (!u) return null; if (u.role === 'coord') return u.id; const a = u.alt && user(u.alt); return a && a.role === 'coord' ? a.id : u.id; }
function goalKind(id) { const u = user(id); return u.role === 'coord' ? 'held' : u.fp ? 'deals' : 'agr'; }
function goalLoad(force) {
  const GOALL = goalS();
  if (GOALL.busy || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.myGoal) return;
  if (!force && GOALL.k && Date.now() - GOALL.at < 120000) return;
  GOALL.busy = true; GOALL.err = '';
  const [from, to] = tmMonth();
  __LIVE.myGoal(from, to).then((d) => { GOALL.k = d || {}; GOALL.at = Date.now(); }, (e) => { GOALL.err = String(e && e.message || e); })
    .finally(() => { GOALL.busy = false; if (cur() === 'goal') render(); });
}
function goalActual(id) {
  const GOALL = goalS();
  const k = goalKind(id);
  if (k === 'held') {
    if (typeof PAYL === 'undefined' || !PAYL) return null;
    if (PAYL.err[id] && !PAYL.k[id]) return { err: PAYL.err[id] };
    if (!payReady(id)) { payLoad(id); return null; }
    const m = M(id); return { a: m.attended, sub: `${m.coordinated} פגישות תואמו החודש`, at: PAYL.at[id] };
  }
  // after a failed load, wait for the 'נסו שוב' button: loading again on every draw would redraw the screen forever
  if (GOALL.err && !GOALL.k) return { err: GOALL.err };
  goalLoad();
  if (!GOALL.k) return null;
  return { a: +GOALL.k[k] || 0, sub: k === 'agr' ? 'כל הכניסות לליווי בחברה החודש' : 'כל הסגירות בחברה החודש, יד 1 + יד 2', at: GOALL.at };
}
function vGoal() {
  const id = goalId(), u = user(id), k = goalKind(id), T = getTarget(id, MONTH_KEY);
  const unit = k === 'held' ? 'פגישות שהגיעו' : k === 'agr' ? 'כניסות לליווי' : 'סגירות';
  const head = `<div class="head fade-in"><div><h1>היעד שלי</h1><p>${MONTH_NAME} · היעד: ${T} ${unit} · מתעדכן לבד מהנתונים בפיירברי</p></div><div class="acts"><button type="button" class="btn glass" data-goalx="reload">${ic('log')}רענון</button></div></div>`;
  if (!goalS().tick) goalTick();
  const r = goalActual(id);
  if (!r) return head + `<div class="nudge fade-in">טוען את הנתונים מפיירברי…</div>`;
  if (r.err) return head + `<div class="nudge fade-in">הנתונים לא נטענו (${esc(r.err)}). <button type="button" class="btn sm glass" data-goalx="reload">נסו שוב</button></div>`;
  const a = r.a, exp = T * WD_DONE / WD_TOTAL, left = Math.max(0, WD_TOTAL - WD_DONE), ps = paceState(a, exp);
  const st = a >= T ? ['ok', '✓ היעד הושג', '🎉'] : !ps || ps.k === 'on' ? ['pon', '✓ בקצב', '👍'] : ps.k === 'up' ? ['ok', '▲ מעל הקצב', '🚀'] : ['late', '▼ מתחת לקצב', '⚠️'];
  const pct = T ? Math.round(a / T * 100) : 0, fc = proj(a), fpct = T ? Math.round(fc / T * 100) : 0, need = Math.max(0, T - a);
  const per = left ? Math.ceil(need / left * 10) / 10 : need, gap = Math.round(a - exp);
  return head + `<div class="card fade-in" style="margin-bottom:16px"><div class="card-head"><div><h3>${st[2]} איפה אני מול היעד</h3><p class="sub">נשארו <b>${left}</b> ימי עבודה עד סוף ${MONTH_NAME} (${WD_DONE} מתוך ${WD_TOTAL} עברו)</p></div><span class="chip ${st[0]}" style="font-size:15px;padding:6px 14px">${st[1]}</span></div>
    <div class="row" style="flex-wrap:nowrap;gap:10px;margin:4px 0 16px"><div class="lb-bar" style="flex:1;min-width:80px"><span style="width:${Math.min(100, pct)}%"></span></div><b>${a} מתוך ${T}</b></div>
    <div class="grid g-4">${kKpi(a + ' / ' + T, unit + ' מול היעד', r.sub)}${kKpi(Math.round(exp), 'איפה צריך להיות היום לפי הקצב', gap ? (gap > 0 ? '+' + gap + ' מעל' : Math.abs(gap) + ' מתחת') : 'בדיוק בקצב')}${kKpi(fc, 'צפי לסוף החודש', `${fpct}% מהיעד, אם ממשיכים באותו קצב`)}${kKpi(need ? per : '✓', need ? 'ביום, כדי לעמוד ביעד' : 'היעד כבר הושג', need ? `עוד ${need} עד היעד` : '')}</div></div>
  <p style="color:var(--ink-2);font-size:13px;margin:0 4px">${k === 'held' ? 'נספרות פגישות שלך שמקושרות ללקוח ובסטטוס התקיימה / פולואפ / הגיע וחתם / הגיע ולא חתם.' : k === 'agr' ? 'נספרות כל הכניסות לליווי בחברה החודש, כמו בכרטיס "כניסות לליווי החודש".' : 'נספרות כל הסגירות בחברה החודש (דירות שנקנו, יד 1 + יד 2), כמו בכרטיס "סגירות החודש".'}${r.at ? ' עודכן ' + kWhen(r.at) + '.' : ''}</p>` + (k === 'held' ? goalConv(id) : '');
}
// 2026-11-30 (Orel): "כמה פגישות ממי שהיא הביאה חתמו ליווי וכמה מהם סגרו עסקה", with a date range she picks.
// Base: clients whose meeting that she set (coordinator, not a planning meeting) took place in the range, same statuses
// as the target (1/8/9/10). Signed support = the meeting is "הגיע וחתם" (9) or the client's status today is
// "הגיע וחתם" or later; closed a deal = the client's status today is "נסגרה עסקה" (or Fireberry 51). One row per client.
function goalCS() { const g = goalS(); return g.c || (g.c = { from: TODAY_ISO.slice(0, 8) + '01', to: TODAY_ISO, d: null, key: '', busy: false, err: '', at: 0 }); }
function goalCShift(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); }
function goalCLoad(id, force) {
  const C = goalCS(), key = id + '|' + C.from + '|' + C.to;
  if (C.busy || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.myKpis) return;
  if (!force && C.key === key && C.d) return;
  if (C.errKey === key && !force) return;
  C.busy = true; C.err = '';
  __LIVE.myKpis(C.from, C.to, isMgr() ? id : null).then((d) => { C.d = d || {}; C.key = key; C.at = Date.now(); C.errKey = ''; }, (e) => { C.err = String(e && e.message || e); C.errKey = key; })
    .finally(() => { C.busy = false; if (cur() === 'goal') render(); });
}
function goalConvRows(D, id) {
  const C = goalCS(), now = Date.now(), by = new Map();
  (D && D.meets || []).filter((m) => m.coord === id && m.atype !== '307' && m.lead && m.start && Date.parse(m.start) <= now && PAY_HELD.includes(m.status))
    .filter((m) => { const d = kDay(m.start); return d >= C.from && d <= C.to; })
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .forEach((m) => { const p = by.get(m.lead); if (!p || m.status === '9') by.set(m.lead, Object.assign({}, m, { first: p ? p.first : m.start })); });
  const all = [...by.values()].map((m) => { const st = kAppSt(m.lead); return Object.assign(m, { st, deal: st === 'deal' || m.leadStatus === '51', sup: m.status === '9' || ['support', 'finplan', 'supp', 'deal'].includes(st) || m.leadStatus === '51' }); });
  const sup = all.filter((m) => m.sup), deal = sup.filter((m) => m.deal);
  return { all, sup, deal };
}
function goalConv(id) {
  const C = goalCS(); goalCLoad(id);
  const pres = [['m0', 'החודש', TODAY_ISO.slice(0, 8) + '01', TODAY_ISO], ['m1', 'חודש שעבר', goalCShift(TODAY_ISO.slice(0, 8) + '01', -1), (() => { const d = new Date(TODAY_ISO.slice(0, 8) + '01T12:00:00Z'); d.setUTCDate(0); return d.toISOString().slice(0, 10); })()], ['m3', '3 חודשים', goalCShift(TODAY_ISO, -3), TODAY_ISO], ['y', 'מתחילת השנה', TODAY_ISO.slice(0, 4) + '-01-01', TODAY_ISO]];
  const bar = `<div class="toolbar" style="margin:0 0 12px;flex-wrap:wrap;gap:8px"><div class="seg">${pres.map((p) => `<button type="button" data-goalc="${p[2]}|${p[3]}" class="${C.from === p[2] && C.to === p[3] ? 'on' : ''}">${p[1]}</button>`).join('')}</div>
    <label class="field" style="gap:6px">מתאריך <input type="date" id="goalcF" value="${C.from}" max="${TODAY_ISO}"></label><label class="field" style="gap:6px">עד <input type="date" id="goalcT" value="${C.to}" max="${TODAY_ISO}"></label></div>`;
  const head = `<div class="card fade-in goal-conv" style="margin-top:16px"><div class="card-head"><div><h3>${ic('trophy', 16)} מהפגישות שהבאתי: מי חתם ליווי ומי סגר עסקה</h3><p class="sub">לקוחות שהפגישה שקבעת להם התקיימה בתאריכים שבחרת</p></div></div>${bar}`;
  if (C.err && C.key !== id + '|' + C.from + '|' + C.to) return head + `<div class="nudge">הנתונים לא נטענו (${esc(C.err)}). <button type="button" class="btn sm glass" data-goalcr="1">נסו שוב</button></div></div>`;
  if (!C.d || C.key !== id + '|' + C.from + '|' + C.to) return head + `<div class="more-note">טוען…</div></div>`;
  const R = goalConvRows(C.d, id), pc = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const cols = [['לקוח', (m) => kLead(m.lead, m.name)], ['הפגישה', (m) => kWhen(m.start)], ['עם', (m) => kWho(m.seller)], ['סטטוס פגישה', (m) => kMst(m.status)], ['סטטוס לקוח היום', (m) => (typeof ssChip === 'function' && S.leads.find((x) => x.id === m.lead) ? ssChip(S.leads.find((x) => x.id === m.lead)) : '—')], ['מקור', (m) => esc(m.src || '—')]];
  return head + `<div class="grid g-4">${kKpi(R.all.length, 'פגישות שהתקיימו', '')}${kKpi(R.sup.length, 'חתמו ליווי · ' + pc(R.sup.length, R.all.length) + ' מהפגישות', '')}${kKpi(R.deal.length, 'סגרו עסקה · ' + pc(R.deal.length, R.sup.length) + ' ממי שחתם', '')}</div>
    ${kRow('חתמו ליווי', R.sup, cols, '', 'ok')}${kRow('סגרו עסקה', R.deal, cols, '', 'ok')}${kRow('כל הפגישות שהתקיימו', R.all, cols, '', '')}
    <div class="more-note">חתם ליווי = הפגישה בסטטוס "הגיע וחתם" או שהלקוח היום ב"הגיע וחתם" ומעלה. סגר עסקה = הלקוח היום ב"נסגרה עסקה". עודכן ${kWhen(C.at)}.</div></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-goalc],[data-goalcr]'); if (!b || cur() !== 'goal') return;
  const C = goalCS();
  if (b.dataset.goalc) { const [f, t] = b.dataset.goalc.split('|'); C.from = f; C.to = t; }
  goalCLoad(goalId(), !!b.dataset.goalcr); render();
});
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || (t.id !== 'goalcF' && t.id !== 'goalcT') || cur() !== 'goal') return;
  const C = goalCS(), v = t.value; if (!/^\d{4}-\d\d-\d\d$/.test(v)) return;
  if (t.id === 'goalcF') C.from = v; else C.to = v > TODAY_ISO ? TODAY_ISO : v;
  if (C.from > C.to) [C.from, C.to] = [C.to, C.from];
  // the server takes at most 400 days
  const d = new Date(C.to + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 399); const min = d.toISOString().slice(0, 10); if (C.from < min) C.from = min;
  goalCLoad(goalId()); render();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-goalx]'); if (!b || cur() !== 'goal') return;
  const id = goalId(); if (goalKind(id) === 'held') { delete PAYL.err[id]; payLoad(id, true); } else { goalS().k = null; goalLoad(true); }
  render();
});
// while the screen is open: the numbers every minute, the days left at midnight
function goalTick() {
  const g = goalS(); clearInterval(g.tick);
  g.tick = setInterval(() => {
    if (cur() !== 'goal') { clearInterval(g.tick); g.tick = null; return; }
    if (KPI_DAY.format(new Date()) !== TODAY_ISO) { location.reload(); return; }
    const id = goalId();   // each loader redraws this screen when it finishes
    if (goalKind(id) === 'held') payLoad(id, true); else goalLoad(true);
  }, 60000);
}
