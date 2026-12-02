// ---- live: "לידים חדשים" (Orel 2026-11-18): every lead that entered the system from 15/11/2026 on, newest first, and
// every lead that enters later. The day is Fireberry's own "נוצר בתאריך" (fb.createdAt, Israel local time labelled Z, so
// its first 10 characters are the Israel day). While the screen is open it asks the server every minute for leads that
// arrived after login (the Fireberry sync brings them every 30 seconds) and adds them, so no refresh is needed.
// Appended inside the demo scope by build-live.mjs: var/function only (the first render runs before this file's lines).
var NL = { from: '2026-11-15', month: '', q: '', src: 'all', day: 'all', timer: null, at: 0, busy: false, err: '', mode: 'created' };
// 2026-11-19 (Orel): a second view like Fireberry's list, by "עודכן בתאריך" (fb.modifiedAt) newest first, date + time.
// Old leads that the team works again today (e.g. a webinar list handed to Shon) show there, not only new ones.
var NL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }), NL_HM = null;
function nlToday() { return NL_DAY.format(new Date()); }
function nlShift(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isNaN(d) ? day : d.toISOString().slice(0, 10); }
// the lead's entry: Fireberry's created time; a lead opened inside the system has only "days ago"
function nlWhen(l) {
  const c = l && l.fb && l.fb.createdAt ? String(l.fb.createdAt) : '';
  if (/^\d{4}-\d\d-\d\d/.test(c)) return { day: c.slice(0, 10), time: /T\d\d:\d\d/.test(c) ? c.slice(11, 16) : '', key: c };
  // a card made inside the system (WhatsApp / Instagram / Meta form): its own creation time, in Israel time
  const a = l && !l.fb ? Date.parse(l.createdAt || (l.wa && l.wa.firstAt) || '') : NaN;
  if (Number.isFinite(a)) { const day = NL_DAY.format(new Date(a)), time = (NL_HM || (NL_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))).format(new Date(a)); return { day, time, key: day + 'T' + time }; }
  if (l && !l.fb && typeof l.created === 'number' && Number.isFinite(l.created) && Math.abs(l.created) < 1e5) { const d = nlShift(nlToday(), -l.created); return { day: d, time: '', key: d }; }
  return null;
}
// 2026-11-22 (Orel, "הליד הזה לא נכנס"): a returning lead. Fireberry keeps the old account and only adds inquiry notes, so
// "נוצר בתאריך" stays e.g. 2024. data.inqAt (0067, server side) = time of the latest inquiry note; when it is more than an hour
// after creation the lead shows on its inquiry day, marked "פנייה חוזרת".
function nlRet(l) {
  const i = l && l.inqAt ? String(l.inqAt) : '', c = l && l.fb && l.fb.createdAt ? String(l.fb.createdAt) : '';
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(i) || !/^\d{4}-\d\d-\d\d/.test(c)) return null;
  return Date.parse(i) - Date.parse(c) > 36e5 ? nlStamp(i) : null;
}
function nlEntry(l) { return nlRet(l) || nlWhen(l); }
function nlStamp(c) { c = c ? String(c) : ''; return /^\d{4}-\d\d-\d\d/.test(c) ? { day: c.slice(0, 10), time: /T\d\d:\d\d/.test(c) ? c.slice(11, 16) : '', key: c } : null; }
function nlUpd(l) { return l && l.fb ? nlStamp(l.fb.modifiedAt) : null; }
// 2026-11-23 (Orel): "תאריך עדכון אחרון" column in לקוחות ולידים and in this screen = Fireberry's "עודכן בתאריך"
// (fb.modifiedAt); a card made inside the system shows its own creation time. data-sort lets the column header sort by it.
function nlUpdCell(l) {
  const w = nlUpd(l) || nlWhen(l);
  return w ? `<td class="nl-upd" data-sort="${esc(w.key)}">${nlDate(w.day)}${w.time ? ` <small>${w.time}</small>` : ''}</td>` : '<td class="nl-upd" data-sort="">—</td>';
}
function nlSrc(l) { return (l.fb && l.fb.srcName) ? String(l.fb.srcName).trim() : src(l.source).name; }
// 2026-12-02 (Orel): the screen shows one calendar month, this month by default (from 1/12), with a month picker back to
// November 2026. Tamara (coordinator) gets the same screen with her own leads (myLeads), see nav-groups.js.
function nlMonths() { const out = [], t = nlToday().slice(0, 7); for (let m = t; m >= '2026-11' && out.length < 24; m = nlShift(m + '-01', -1).slice(0, 7)) out.push(m); return out; }
function nlMonth() { const ms = nlMonths(); if (!ms.includes(NL.month)) NL.month = ms[0]; return NL.month; }
function nlMonthEnd(m) { const d = new Date(m + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7) + '-01'; }
function nlMonthName(m) { const [y, mm] = m.split('-'); return ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'][+mm - 1] + ' ' + y; }
function nlAll() {
  const m = nlMonth(); NL.from = m + '-01'; const to = nlMonthEnd(m);
  return myLeads().map((l) => [l, NL.mode === 'updated' ? nlUpd(l) : nlEntry(l)]).filter(([, w]) => w && w.day >= NL.from && w.day < to)
    .sort((a, b) => (a[1].key < b[1].key ? 1 : a[1].key > b[1].key ? -1 : 0));
}
function nlDate(day) { const [y, m, d] = day.split('-'); return `${+d}/${+m}/${y}`; }
function nlDayName(day) {
  const t = nlToday();
  if (day === t) return 'היום';
  if (day === nlShift(t, -1)) return 'אתמול';
  return ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'][new Date(day + 'T12:00:00Z').getUTCDay()];
}
function vNewLeads() {
  nlTimer();
  const all = nlAll(), t = nlToday(), q = NL.q.trim();
  const wk = nlShift(t, -new Date(t + 'T12:00:00Z').getUTCDay());   // Sunday of this week
  const nToday = all.filter(([, w]) => w.day === t).length, nYest = all.filter(([, w]) => w.day === nlShift(t, -1)).length, nWeek = all.filter(([, w]) => w.day >= wk).length;
  const srcs = [...new Set(all.map(([l]) => nlSrc(l)))].sort((a, b) => a.localeCompare(b, 'he'));
  const days = [...new Set(all.map(([, w]) => w.day))];
  if (NL.src !== 'all' && !srcs.includes(NL.src)) NL.src = 'all';
  if (NL.day !== 'all' && !days.includes(NL.day)) NL.day = 'all';
  const list = all.filter(([l, w]) => (NL.src === 'all' || nlSrc(l) === NL.src) && (NL.day === 'all' || w.day === NL.day) &&
    (!q || [l.name, l.phone, nlSrc(l), rep(l.rep).name, rep(l.coord).name].join(' ').includes(q)));
  const groups = [];
  list.forEach(([l, w]) => { const g = groups[groups.length - 1]; if (g && g.day === w.day) g.rows.push([l, w]); else groups.push({ day: w.day, rows: [[l, w]] }); });
  const upd = NL.at ? new Date(NL.at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }) : '';
  return `<div class="head fade-in"><div><h1>לידים חדשים</h1><p>${NL.mode === 'updated' ? `כל ליד שעודכן ב-Fireberry ב${nlMonthName(NL.month)}, לפי תאריך ושעת העדכון, האחרון למעלה (כמו "עודכן בתאריך" ב-Fireberry).` : `כל ליד שנכנס ב${nlMonthName(NL.month)}, החדש ביותר למעלה, כולל לקוחות ותיקים שפנו שוב (פנייה חוזרת).`} לידים שנכנסים עכשיו מתווספים לבד${upd ? ` · נבדק לאחרונה ${upd}` : ''}${NL.err ? ' · <span class="chip late" title="' + esc(NL.err) + '">הבדיקה האחרונה נכשלה, ננסה שוב בעוד חצי דקה</span>' : ''}</p></div></div>
  <div class="grid g-4 stagger nl-kpis">
   <div class="card kpi"><div class="val">${all.length}</div><div class="lbl">${NL.mode === 'updated' ? 'עודכנו' : 'נכנסו'} ב${nlMonthName(NL.month)}</div></div>
   <div class="card kpi"><div class="val">${nToday}</div><div class="lbl">היום</div></div>
   <div class="card kpi"><div class="val">${nYest}</div><div class="lbl">אתמול</div></div>
   <div class="card kpi"><div class="val">${nWeek}</div><div class="lbl">השבוע (מיום ראשון)</div></div>
  </div>
  <div class="toolbar nl-bar">
   <div class="seg" role="group" aria-label="מיון"><button type="button" id="nlmC" class="${NL.mode === 'created' ? 'on' : ''}" aria-pressed="${NL.mode === 'created'}">לפי כניסה</button><button type="button" id="nlmU" class="${NL.mode === 'updated' ? 'on' : ''}" aria-pressed="${NL.mode === 'updated'}">לפי עדכון אחרון</button></div>
   <select class="sel" id="nlmon" aria-label="חודש">${nlMonths().map((m) => `<option value="${m}" ${NL.month === m ? 'selected' : ''}>${nlMonthName(m)}${m === nlToday().slice(0, 7) ? ' (החודש)' : ''}</option>`).join('')}</select>
   <label class="field" for="nlq">${ic('filter')}<input id="nlq" placeholder="סינון לפי שם, טלפון, מקור או נציג" value="${esc(q)}"></label>
   <select class="sel" id="nlsrc" aria-label="מקור"><option value="all">כל המקורות</option>${srcs.map((s) => `<option value="${esc(s)}" ${NL.src === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
   <select class="sel" id="nlday" aria-label="יום"><option value="all">כל הימים</option>${days.map((d) => `<option value="${d}" ${NL.day === d ? 'selected' : ''}>${nlDayName(d)} ${nlDate(d)} (${all.filter(([, w]) => w.day === d).length})</option>`).join('')}</select>
  </div>
  ${list.length !== all.length ? `<p class="more-note">מוצגים ${list.length} מתוך ${all.length}</p>` : ''}
  <div class="tbl-wrap fade-in"><table><thead><tr><th>${NL.mode === 'updated' ? 'עודכן' : 'נכנס'}</th>${NL.mode === 'updated' ? '<th>נוצר</th>' : ''}<th>לקוח</th><th>מקור</th><th>סטטוס</th><th>מתאמת</th><th>יועץ</th>${NL.mode === 'updated' ? '' : '<th>עדכון אחרון</th>'}<th></th></tr></thead><tbody>
  ${groups.map((g) => `<tr class="nl-day"><td colspan="8"><b>${nlDayName(g.day)} ${nlDate(g.day)}</b> · ${g.rows.length} לידים</td></tr>` + g.rows.map(([l, w]) => `<tr data-client="${esc(l.id)}">
   <td data-sort="${w.day || ''} ${w.time || ''}">${w.time || '—'}</td>${NL.mode === 'updated' ? `<td>${(() => { const c = nlWhen(l); return c ? nlDate(c.day) + (c.time ? ' ' + c.time : '') : '—'; })()}</td>` : ''}
   <td><div class="nm"><span class="ava" style="background:${src(l.source).c}33">${initials(l.name)}</span><div><b>${esc(l.name)}</b>${(() => { if (!nlRet(l)) return ''; const c = nlWhen(l); return ` <span class="chip" title="${c ? 'נוצר ב-Fireberry ' + nlDate(c.day) : ''}">פנייה חוזרת${c ? ' · מ-' + nlDate(c.day) : ''}</span>`; })()}<small>${esc(l.phone)}</small></div></div></td>
   <td>${esc(nlSrc(l))}</td>
   <td>${ssChip(l)}</td>
   <td>${l.coord ? esc(rep(l.coord).name) : '—'}</td>
   <td>${l.rep ? esc(rep(l.rep).name) : '—'}</td>${NL.mode === 'updated' ? '' : nlUpdCell(l)}
   <td class="td-card"><button type="button" class="mini-open" data-client="${esc(l.id)}">כרטיס לקוח ←</button></td></tr>`).join('')).join('') || `<tr><td colspan="8" class="empty">אין לידים שמתאימים לסינון</td></tr>`}
  </tbody></table></div>`;
}
// while the screen is open: once a minute, leads that reached the server after login
function nlTimer() {
  if (NL.timer) { if (Date.now() - NL.at > 15000) nlFetch(); return; }   // coming back to the screen: check again right away
  nlFetch();
  NL.timer = setInterval(() => { if (cur() !== 'newleads') { clearInterval(NL.timer); NL.timer = null; return; } nlFetch(); }, 30000);   // 2026-11-19 Orel: every 30 seconds (the Fireberry sync runs every 30 seconds too)
}
function nlFetch() {
  if (NL.busy || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.freshLeads) return;
  NL.busy = true;
  const errBefore = NL.err; let added = 0;
  __LIVE.freshLeads(new Set(S.leads.map((l) => l.id)), new Map(S.leads.map((l) => [l.id, l]))).then((rows) => {
    NL.err = '';
    const have = new Set(S.leads.map((l) => l.id));
    (rows || []).forEach((l) => {
      if (!l || !l.id) return;
      if (!have.has(l.id)) { S.leads.push(l); have.add(l.id); added++; return; }
      // 2026-11-19: a lead already on screen that changed on the server (Fireberry sync) is swapped in, only if it has no unsaved edits (live.js checks)
      const i = S.leads.findIndex((x) => x.id === l.id); if (i >= 0 && S.leads[i] !== l) { S.leads[i] = l; added++; }
    });
  }, (e) => { NL.err = String(e && e.message || e); console.warn('[live] new leads', e); }).finally(() => {
    // 2026-11-18 fix: a failed check used to leave NL.at unchanged, so the redraw asked again at once -> endless
    // fetch + redraw loop (flickering screen that can't be used). Mark the attempt either way, redraw only on a change.
    NL.busy = false; NL.at = Date.now();
    if ((added || NL.err !== errBefore) && cur() === 'newleads' && !(document.activeElement && document.activeElement.id === 'nlq')) render();
  });
}
document.addEventListener('input', (e) => { const t = e.target; if (!t || t.id !== 'nlq') return; NL.q = t.value; const p = t.selectionStart; render(); const n = document.getElementById('nlq'); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (_) {} } });
document.addEventListener('click', (e) => { const b = e.target && e.target.closest && e.target.closest('#nlmC,#nlmU'); if (!b) return; NL.mode = b.id === 'nlmU' ? 'updated' : 'created'; NL.day = 'all'; render(); });
document.addEventListener('change', (e) => { const t = e.target; if (!t) return; if (t.id === 'nlmon') { NL.month = t.value; NL.day = 'all'; render(); } else if (t.id === 'nlsrc') { NL.src = t.value; render(); } else if (t.id === 'nlday') { NL.day = t.value; render(); } });

// 2026-12-02 (Orel): Tamara gets this screen too (her own leads). The demo's VIEWS has it for managers only.
if (typeof VIEWS !== 'undefined' && VIEWS.coord && !VIEWS.coord.some((v) => v.id === 'newleads')) VIEWS.coord.push({ id: 'newleads', name: 'לידים חדשים', ic: 'bolt', grp: 'ראשי' });
