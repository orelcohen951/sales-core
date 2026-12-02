// ---- live: "החייאת לידים" on real data (Orel 2026-11-20, after the CRM audit: "תעשה את 4 תחזיר לחיים ובנוסף את הלידים התקועים").
// Replaces the demo's simulated screen. A work list for managers, nothing is sent and nothing is written to Fireberry:
// every row opens the client card, where the team calls / writes as usual. A lead leaves the list by itself once its
// Fireberry status changes (the sync brings the new status every 30 seconds).
// Groups (all from the Fireberry mirror on each lead, l.fb):
//   met     - stage "פגישת ייעוץ", came to the meeting (fb.arrivedAt), status unchanged 30+ days, no future meeting
//   nomeet  - stage "פגישת ייעוץ", never came (no fb.arrivedAt), unchanged 30+ days, no future meeting
//   nocall  - entered from 1/11/2026 (Voice Center history starts then), still new / no answer, no outgoing call at all
//   noowner - stage "ליד חדש" with no seller and no coordinator (mostly webinar registrants)
//   other   - no answer / follow-up / contact / qualifying call, unchanged 30+ days
// Calls come from __LIVE.reviveCalls (revive_calls, 0052, managers only); without it the call columns show "—".
// Appended inside the demo scope by build-live.mjs: var/function only.
var RV = { g: 'met', q: '', who: 'all', more: 0, calls: null, at: 0, busy: false, err: '' };
var RVB = { grp: '', ids: null, dry: null, per: 60, busy: false, err: '', armed: false, done: null, hist: null, histAt: 0 };
var RVT = { data: null, at: 0, busy: false, edit: false, txt: '', err: '', msg: '' };
function rvTyping() { const a = document.activeElement; return !!(a && (a.id === 'rvq' || a.id === 'rvtTxt')); }
var RV_STUCK = 30, RV_PAGE = 150, RV_VC_FROM = '2026-11-01';
var RV_G = [
  ['met', 'הגיעו לפגישה ולא חתמו', 'הכי חמים: כבר הכירו אותנו. שיחה אישית מהיועץ שפגש אותם, עם שאלה אחת: מה עוצר אותך היום?'],
  ['nomeet', 'נקבעה פגישה ולא הגיעו', 'רצו להיפגש ולא הגיעו. שיחה קצרה לקביעת מועד חדש, אפשר להציע זום.'],
  ['nocall', 'ליד חדש בלי אף שיחה', 'נכנסו מ-1/11 ועוד לא קיבלו שיחה יוצאת. להתקשר היום, קודם החדשים.'],
  ['noowner', 'ליד חדש בלי נציג', 'רובם נרשמו לוובינר. לשייך למתאמת, ולהתחיל מהוובינר האחרון.'],
  ['other', 'תקועים בשלבים אחרים', 'אין מענה, פולואפ, נוצר קשר או שיחת אפיון, בלי שינוי 30 יום ומעלה.'],
];
function rvDay(s) { s = s ? String(s) : ''; return /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : ''; }
function rvAge(s) { const d = rvDay(s); if (!d) return null; return Math.max(0, Math.round((Date.parse(nlToday() + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 864e5)); }
function rvDate(s) { const d = rvDay(s); return d ? nlDate(d) : '—'; }
function rvFuture(s) { const d = rvDay(s); return !!d && d >= nlToday(); }
// days in the current stage: Fireberry's status change date, else the lead's creation date
function rvStuck(l) { const f = l.fb || {}; const a = rvAge(f.statusChangedAt); return a != null ? a : rvAge(f.createdAt); }
function rvCall(l) { const c = RV.calls && RV.calls[l.id]; return c ? { out: c[0], ans: c[1], n: c[2] || 0, inc: c[3] } : null; }
function rvGroup(l) {
  if (!l || !l.fb || l.fb.signedAt) return '';
  const f = l.fb, st = l.stage, stuck = rvStuck(l), old = stuck == null || stuck >= RV_STUCK;
  if (st === 'meeting') { if (!old || rvFuture(f.nextMeetAt)) return ''; return f.arrivedAt ? 'met' : 'nomeet'; }
  if (st === 'new' || st === 'noanswer') {
    const c = rvDay(f.createdAt), call = rvCall(l);
    if (RV.calls && c >= RV_VC_FROM && !(call && call.n > 0)) return 'nocall';
    if (st === 'new' && !l.rep && !l.coord) return 'noowner';
    return st === 'noanswer' && old ? 'other' : '';
  }
  if ((st === 'follow' || st === 'contact' || st === 'qualify') && old) return 'other';
  return '';
}
// order inside a group: the warmest first
function rvSort(g, a, b) {
  const k = (l) => g === 'met' ? rvDay(l.fb.arrivedAt) : g === 'nomeet' ? rvDay(l.fb.statusChangedAt || l.fb.createdAt) : rvDay(l.fb.createdAt);
  const x = k(a), y = k(b); return x < y ? 1 : x > y ? -1 : 0;
}
function rvWho(l) { return [l.rep ? rep(l.rep).name : '', l.coord ? rep(l.coord).name : ''].filter(Boolean).join(' · ') || '—'; }
function rvLoad() {
  if (RV.busy || (RV.at && Date.now() - RV.at < 120000) || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.reviveCalls) return;
  RV.busy = true;
  __LIVE.reviveCalls().then((d) => { RV.calls = (d && d.calls) || {}; RV.err = ''; }, (e) => { RV.err = String(e && e.message || e); console.warn('[live] revive calls', e); })
    .finally(() => { RV.busy = false; RV.at = Date.now(); if (cur() === 'reactivate' && !rvTyping()) render(); });
}
function vReactivate() {
  rvLoad();
  const all = myLeads().map((l) => [l, rvGroup(l)]).filter(([, g]) => g);
  const cnt = {}; RV_G.forEach(([id]) => { cnt[id] = 0; }); all.forEach(([, g]) => { cnt[g]++; });
  if (!RV.calls && RV.g === 'nocall') RV.g = 'met';
  const gi = RV_G.find((x) => x[0] === RV.g) || RV_G[0], q = RV.q.trim();
  const inG = all.filter(([, g]) => g === gi[0]).map(([l]) => l);
  const whos = [...new Set(inG.map(rvWho))].sort((a, b) => a.localeCompare(b, 'he'));
  if (RV.who !== 'all' && !whos.includes(RV.who)) RV.who = 'all';
  const list = inG.filter((l) => (RV.who === 'all' || rvWho(l) === RV.who) && (!q || [l.name, l.phone, rvWho(l), nlSrc(l)].join(' ').includes(q)))
    .sort((a, b) => rvSort(gi[0], a, b));
  const show = list.slice(0, RV_PAGE * (RV.more + 1));
  const met = gi[0] === 'met' || gi[0] === 'nomeet';
  const callsNote = RV.calls ? '' : (RV.err ? ' · <span class="chip late">נתוני השיחות לא נטענו, ננסה שוב</span>' : ' · טוען נתוני שיחות…');
  return `<div class="head fade-in"><div><h1>החייאת לידים</h1><p>לידים שנתקעו, מחולקים לפי מה צריך לעשות איתם. הודעה יוצאת מכאן רק דרך כפתור הדיוור ורק אחרי אישור, ו-Fireberry לא משתנה. ליד יוצא מהרשימה לבד ברגע שהסטטוס שלו ב-Fireberry משתנה.${callsNote}</p></div></div>
  <div class="grid g-4 stagger rv-tiles">${RV_G.filter(([id]) => id !== 'nocall' || RV.calls).map(([id, name]) => `<button type="button" class="card kpi rv-t ${RV.g === id ? 'feature' : ''}" data-rvg="${id}" aria-pressed="${RV.g === id}"><div class="val">${cnt[id]}</div><div class="lbl">${name}</div></button>`).join('')}</div>
  <div class="card rv-how"><b>${gi[1]}</b> · ${gi[2]}</div>
  <div class="toolbar">
   <label class="field" for="rvq">${ic('filter')}<input id="rvq" placeholder="סינון לפי שם, טלפון, מקור או נציג" value="${esc(q)}"></label>
   <select class="sel" id="rvwho" aria-label="נציג"><option value="all">כל הנציגים</option>${whos.map((w) => `<option value="${esc(w)}" ${RV.who === w ? 'selected' : ''}>${esc(w)} (${inG.filter((l) => rvWho(l) === w).length})</option>`).join('')}</select>
  </div>
  ${rvBlastBox(gi[0], list)}
  ${list.length !== inG.length ? `<p class="more-note">מוצגים ${list.length} מתוך ${inG.length}</p>` : ''}
  <div class="tbl-wrap fade-in"><table><thead><tr><th>לקוח</th><th>מקור</th><th>${met ? 'הגיע לפגישה' : 'נכנס'}</th><th>ימים בלי שינוי</th><th>שיחה יוצאת אחרונה</th><th>נציג</th><th></th></tr></thead><tbody>
  ${show.map((l) => { const c = rvCall(l), s = rvStuck(l); return `<tr data-client="${esc(l.id)}">
   <td><div class="nm"><span class="ava" style="background:${src(l.source).c}33">${initials(l.name)}</span><div><b>${esc(l.name)}</b><small>${esc(l.phone)}</small></div></div></td>
   <td>${esc(nlSrc(l))}</td>
   <td>${met ? (l.fb.arrivedAt ? rvDate(l.fb.arrivedAt) : '<span class="chip">לא הגיע</span>') : rvDate(l.fb.createdAt)}</td>
   <td>${s == null ? '—' : `<span class="chip ${s >= 90 ? 'late' : 'warm'}">${s}</span>`}</td>
   <td>${!RV.calls ? '—' : c && c.out ? `${rvDate(c.out)}${c.n > 1 ? ` <small>(${c.n} שיחות)</small>` : ''}` : '<span class="chip late">אין מ-1/11</span>'}</td>
   <td>${esc(rvWho(l))}</td>
   <td class="td-card"><button type="button" class="mini-open" data-client="${esc(l.id)}">כרטיס לקוח ←</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">אין לידים בקבוצה הזו</td></tr>'}
  </tbody></table></div>
  ${list.length > show.length ? `<div class="rv-more"><button type="button" class="btn" id="rvMore">הצג עוד ${Math.min(RV_PAGE, list.length - show.length)} (נשארו ${list.length - show.length})</button></div>` : ''}
  <p class="more-note">שיחות נספרות מ-1/11/2026, מאז שהמרכזייה מחוברת למערכת. "ימים בלי שינוי" לפי תאריך שינוי הסטטוס ב-Fireberry.</p>`;
}
document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest && e.target.closest('[data-rvg],#rvMore');
  if (!t) return;
  if (t.id === 'rvMore') RV.more++; else { RV.g = t.dataset.rvg; RV.more = 0; RV.who = 'all'; }
  render();
});
document.addEventListener('input', (e) => { const t = e.target; if (!t || t.id !== 'rvq') return; RV.q = t.value; RV.more = 0; const p = t.selectionStart; render(); const n = document.getElementById('rvq'); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (_) {} } });
document.addEventListener('change', (e) => { const t = e.target; if (t && t.id === 'rvwho') { RV.who = t.value; RV.more = 0; render(); } });

// ---- דיוור (0053): the same lead list as on screen (group + rep filter + search) -> dry run -> send through the
// automation engine. The engine's mode decides what really happens: צל = nothing is sent (preview in "מה יצא"),
// בדיקה = 3 messages to the test phone, חי = to the clients, spread over the coming days.
var RVB_MODE = { off: ['כבוי', 'late'], shadow: ['מצב צל: שום הודעה לא נשלחת', 'warm'], test: ['מצב בדיקה: 3 הודעות למספר הבדיקה בלבד', 'warm'], live: ['מצב חי: נשלח ללקוחות', 'ok'] };
var RVB_SKIP = { nophone: 'בלי טלפון תקין', optout: 'ביקשו הסרה', stage: 'השלב כבר השתנה', recent: 'קיבלו הודעת החייאה ב-60 הימים האחרונים', running: 'יש להם אוטומציה פעילה עכשיו', dup: 'טלפון כפול' };
var RVB_ERR = { engine_off: 'מנוע האוטומציות כבוי. מדליקים אותו במסך האוטומציות.', flow_off: 'אוטומציית ההחייאה של הקבוצה כבויה במסך האוטומציות.', no_test_phone: 'במצב בדיקה חסר מספר בדיקה במסך האוטומציות.' };
function rvbErr(e) { const m = String(e && e.message || e); const k = Object.keys(RVB_ERR).find((x) => m.includes(x)); return k ? RVB_ERR[k] : m; }
function rvBlastBox(g, list) {
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.reviveBlast) return '';
  rvHist();
  if (g === 'nocall') return '<div class="card rv-blast"><b>דיוור</b> · לקבוצה הזו לא שולחים דיוור: הם עוד לא קיבלו שיחה ראשונה, אז מתקשרים.</div>';
  if (RVB.grp !== g || (RVB.ids && RVB.ids.join() !== list.map((l) => l.id).join())) { RVB.grp = g; RVB.ids = null; RVB.dry = null; RVB.armed = false; RVB.err = ''; RVB.done = null; }
  const d = RVB.dry, mine = (RVB.hist || []).filter((b) => b.grp === g);
  let body = '';
  if (!d) body = `<p class="sub">שולח הודעת וואטסאפ אישית לכל ${list.length} הלידים שברשימה למטה (אחרי הסינון). קודם רואים כמה באמת יקבלו ואיך ההודעה נראית, ורק אז שולחים.</p>
    <button type="button" class="btn" id="rvbDry" ${list.length && !RVB.busy ? '' : 'disabled'}>${RVB.busy ? 'בודק…' : `הכנת דיוור ל-${list.length} לידים`}</button>`;
  else {
    const md = RVB_MODE[d.mode] || [d.mode, ''], sk = Object.entries(d.skipped || {});
    body = `<div class="rv-b-row"><span class="chip ${md[1]}">${md[0]}</span>${d.tpl ? `<span class="chip">תבנית: ${esc(d.tpl)}</span>` : ''}${d.flow_on ? '' : '<span class="chip late">האוטומציה כבויה</span>'}</div>
    <p><b>${d.ok}</b> מתוך ${d.asked} יקבלו הודעה${sk.length ? ` · דולגו: ${sk.map(([k, n]) => `${n} ${RVB_SKIP[k] || k}`).join(', ')}` : ''}.</p>
    ${d.mode === 'live' ? `<label class="rv-b-per">קצב: <select class="sel" id="rvbPer">${[30, 60, 100].map((n) => `<option value="${n}" ${RVB.per === n ? 'selected' : ''}>${n} ביום</option>`).join('')}</select> · ייקח בערך ${Math.max(1, Math.ceil(d.ok / RVB.per))} ימי שליחה (א׳-ה׳ מ-10:00, שישי עד 35, לא בשבת)</label>` : ''}
    <div class="rv-b-samples">${(d.samples || []).map((x) => `<div><small>${esc(x.name || '')}</small><div class="wa-bubble">${esc(x.text).replace(/\n/g, '<br>')}</div></div>`).join('')}</div>
    <p class="more-note">מי שעונה עוצר את הרצף והנציג מקבל התראה בפעמון. "הסר" מוריד מכל ההודעות. בלי תבנית מאושרת ב-Meta ההודעה לא תצא ללקוחות שלא כתבו לנו ב-24 השעות האחרונות.</p>
    <div class="rv-b-row"><button type="button" class="btn ${RVB.armed ? 'brand' : 'dark'}" id="rvbGo" ${d.ok && !RVB.busy && d.mode !== 'off' && d.flow_on ? '' : 'disabled'}>${RVB.busy ? 'שולח…' : RVB.armed ? `לחצו שוב לאישור: ${d.mode === 'live' ? `${d.ok} הודעות אמיתיות ללקוחות` : d.mode === 'test' ? 'עד 3 הודעות בדיקה' : `${d.ok} הודעות במצב צל`}` : d.mode === 'live' ? `שליחה ל-${d.ok} לקוחות` : d.mode === 'test' ? 'שליחת בדיקה' : `הרצה במצב צל (${d.ok})`}</button>
    <button type="button" class="btn" id="rvbCancel">ביטול</button></div>`;
  }
  body = rvTplBox(g, list) + body;
  const done = RVB.done ? `<p class="chip ok">${RVB.done}</p>` : '';
  const hist = mine.length ? `<details class="rv-b-hist" ${mine.some((b) => b.wait && !b.stopped) ? 'open' : ''}><summary>דיוורים קודמים לקבוצה (${mine.length})</summary>${mine.map((b) => `<div class="rv-b-h">
     <span>${new Date(b.at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })} · ${(RVB_MODE[b.mode] || [b.mode])[0].split(':')[0]} · ${b.n} לידים${b.by ? ' · ' + esc(b.by) : ''}</span>
     <span>${b.mode === 'live' ? `נשלחו ${b.sent}` : b.mode === 'test' ? `בדיקה ${b.test}` : `צל ${b.shadow}`} · ממתינים ${b.wait} · ענו ${b.replied} · דולגו ${b.skipped}${b.failed ? ` · נכשלו ${b.failed}` : ''}${b.stopped ? ' · נעצר' : ''}</span>
     ${b.wait && !b.stopped ? `<button type="button" class="btn" data-rvbstop="${b.id}">עצירת הדיוור</button>` : ''}</div>`).join('')}</details>` : '';
  return `<div class="card rv-blast"><b>דיוור וואטסאפ לקבוצה</b>${RVB.err ? ` <span class="chip late">${esc(RVB.err)}</span>` : ''}${done}${body}${hist}</div>`;
}
function rvHist(force) {
  if (RVB.histBusy || (!force && RVB.histAt && Date.now() - RVB.histAt < 60000)) return;
  RVB.histBusy = true;
  __LIVE.reviveBlasts().then((h) => { RVB.hist = h; }, (e) => console.warn('[live] revive blasts', e))
    .finally(() => { RVB.histBusy = false; RVB.histAt = Date.now(); if (cur() === 'reactivate' && !rvTyping()) render(); });
}
function rvbList() {
  const gi = RV_G.find((x) => x[0] === RV.g) || RV_G[0], q = RV.q.trim();
  return myLeads().filter((l) => rvGroup(l) === gi[0] && (RV.who === 'all' || rvWho(l) === RV.who) && (!q || [l.name, l.phone, rvWho(l), nlSrc(l)].join(' ').includes(q)))
    .sort((a, b) => rvSort(gi[0], a, b));
}
document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest && e.target.closest('#rvbDry,#rvbGo,#rvbCancel,[data-rvbstop]');
  if (!t || RVB.busy) return;
  if (t.id === 'rvbCancel') { RVB.dry = null; RVB.armed = false; RVB.ids = null; render(); return; }
  if (t.dataset.rvbstop) {
    RVB.busy = true; render();
    __LIVE.reviveBlastStop(+t.dataset.rvbstop).then((n) => { RVB.done = `הדיוור נעצר: ${n} הודעות לא ייצאו`; RVB.err = ''; }, (e2) => { RVB.err = rvbErr(e2); })
      .finally(() => { RVB.busy = false; rvHist(true); render(); });
    return;
  }
  if (t.id === 'rvbDry') {
    const list = rvbList(); RVB.ids = list.map((l) => l.id); RVB.grp = RV.g; RVB.busy = true; RVB.err = ''; RVB.done = null; render();
    __LIVE.reviveBlast(RV.g, RVB.ids.slice(0, 3000), RVB.per, true).then((d) => { RVB.dry = d; }, (e2) => { RVB.err = rvbErr(e2); })
      .finally(() => { RVB.busy = false; render(); });
    return;
  }
  if (t.id === 'rvbGo') {
    if (!RVB.armed) { RVB.armed = true; render(); return; }
    RVB.busy = true; RVB.armed = false; render();
    __LIVE.reviveBlast(RVB.grp, RVB.ids.slice(0, 3000), RVB.per, false).then((r) => {
      const md = r.mode === 'live' ? `${r.enrolled} הודעות בתור לשליחה${r.last_due ? ', אחרונה ב-' + new Date(r.last_due).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : ''}` : r.mode === 'test' ? `${r.enrolled} הודעות בדיקה בדרך למספר הבדיקה` : `${r.enrolled} הודעות רצות במצב צל. אפשר לראות אותן במסך האוטומציות, בלשונית "מה יצא"`;
      RVB.done = 'הדיוור יצא לדרך: ' + md; RVB.dry = null; RVB.err = '';
    }, (e2) => { RVB.err = rvbErr(e2); }).finally(() => { RVB.busy = false; rvHist(true); render(); });
  }
});
document.addEventListener('change', (e) => { const t = e.target; if (t && t.id === 'rvbPer') { RVB.per = +t.value || 60; render(); } });

// ---- עריכת נוסח (0055): Meta only lets us send approved templates, so an edited text is submitted as a new template.
// Until Meta approves it (usually a few hours) the blast goes out with the current text; on approval it switches by itself.
var RVT_ERR = { too_short: 'הנוסח קצר מדי.', too_long: 'הנוסח ארוך מדי (עד 900 תווים).', bad_spaces: 'בלי טאבים ובלי 4 רווחים ברצף (כלל של Meta).',
  bad_var: 'אפשר להשתמש רק ב-{first} (שם פרטי) וב-{rep} (שם הנציג).', dup_var: 'כל אחד מ-{first} ו-{rep} יכול להופיע רק פעם אחת.',
  var_edge: 'ההודעה לא יכולה להתחיל או להסתיים ב-{first} או {rep} (כלל של Meta).', pending_exists: 'כבר יש נוסח שממתין לאישור Meta לקבוצה הזו.',
  bulldog_auth: 'Bulldog לא אישרו את החיבור. צריך לבדוק את מפתח ה-API.', bulldog: 'Bulldog / Meta לא קיבלו את התבנית. נסו שוב בעוד כמה דקות.', forbidden: 'רק מנהל עם אימות דו-שלבי יכול לערוך נוסח.' };
var RVT_ST = { SUBMITTING: ['נשלח ל-Meta…', 'warm'], PENDING: ['ממתין לאישור Meta', 'warm'], APPROVED: ['אושר ע"י Meta ופעיל', 'ok'], REJECTED: ['נדחה ע"י Meta', 'late'], FAILED: ['לא הוגש', 'late'], PAUSED: ['מושהה ע"י Meta', 'late'], DISABLED: ['בוטל ע"י Meta', 'late'] };
function rvtErr(e) { const m = String(e && e.message || e); const k = Object.keys(RVT_ERR).find((x) => m.includes(x)); return k ? RVT_ERR[k] : m; }
function rvTplLoad(force) {
  if (!__LIVE.reviveTpls || RVT.busy || (!force && RVT.at && Date.now() - RVT.at < 120000)) return;
  RVT.busy = true;
  const get = () => __LIVE.reviveTpls().then((d) => { RVT.data = d; return d; });
  get().then((d) => Object.values(d || {}).some((x) => x.edit && /SUBMITTING|PENDING|PAUSED/.test(x.edit.status))
    ? __LIVE.reviveTpl('sync').then((r) => (r && r.changed ? get() : d)) : d)
    .catch((e) => console.warn('[live] revive tpls', e))
    .finally(() => { RVT.busy = false; RVT.at = Date.now(); if (cur() === 'reactivate' && !rvTyping()) render(); });
}
function rvFirst(s) { return String(s || '').trim().split(/\s+/)[0] || ''; }
function rvtFill(txt, l) { return esc(txt).replace(/\{first\}/g, `<b>${esc(rvFirst(l && l.name) || 'דנה')}</b>`).replace(/\{rep\}/g, `<b>${esc(rvFirst(l && rvWho(l)) || 'תמר')}</b>`).replace(/\n/g, '<br>'); }
function rvTplBox(g, list) {
  if (!__LIVE.reviveTpls) return '';
  rvTplLoad();
  const t = RVT.data && RVT.data[g];
  if (!t) return '';
  if (RVT.grp !== g) { RVT.grp = g; RVT.edit = false; RVT.err = ''; RVT.msg = ''; }
  const e = t.edit, st = e && (RVT_ST[e.status] || [e.status, '']);
  const open = e && /SUBMITTING|PENDING|PAUSED/.test(e.status);
  const when = (x) => new Date(x).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  let stat = '';
  if (e && open) stat = `<p class="more-note"><span class="chip ${st[1]}">נוסח חדש: ${st[0]}</span> הוגש ב-${when(e.at)}${e.by ? ' ע"י ' + esc(e.by) : ''}. עד שיאושר הדיוור יוצא בנוסח הנוכחי, ומרגע האישור הוא מתחלף לבד.</p>
    <details><summary>הנוסח שממתין</summary><div class="wa-bubble">${rvtFill(e.body, list[0])}</div></details>`;
  else if (e && !e.applied && e.status !== 'APPROVED') stat = `<p class="more-note"><span class="chip ${st[1]}">הנוסח שהוגש ב-${when(e.at)}: ${st[0]}</span>${e.reason ? ' · ' + esc(e.reason) : ''} · הדיוור נשאר בנוסח הקודם.</p>`;
  else if (e && e.applied && Date.now() - new Date(e.at) < 7 * 864e5) stat = `<p class="more-note"><span class="chip ok">הנוסח הערוך אושר ע"י Meta והוא הנוסח הפעיל</span></p>`;
  const msg = RVT.msg ? `<p class="chip ok">${esc(RVT.msg)}</p>` : '', err = RVT.err ? `<p class="chip late">${esc(RVT.err)}</p>` : '';
  if (!RVT.edit) return `<div class="rv-tpl">${stat}${msg}<div class="rv-b-row"><span class="sub">נוסח ההודעה:</span>
    <button type="button" class="btn" id="rvtEdit" ${open ? 'disabled title="יש נוסח שממתין לאישור"' : ''}>עריכת הנוסח</button></div></div>`;
  return `<div class="rv-tpl rv-tpl-on">${stat}
    <label class="sub" for="rvtTxt">עריכת נוסח ההודעה לקבוצה. <b>{first}</b> = השם הפרטי של הליד, <b>{rep}</b> = השם של הנציג שלו.</label>
    <textarea id="rvtTxt" class="rv-tpl-txt" rows="7" maxlength="900" dir="rtl">${esc(RVT.txt)}</textarea>
    <div><small>כך זה ייראה${list[0] ? ' אצל ' + esc(list[0].name) : ''}:</small><div class="wa-bubble" id="rvtPrev">${rvtFill(RVT.txt, list[0])}</div></div>
    <p class="more-note">Meta מאשרים כל נוסח חדש לפני שאפשר לשלוח אותו (בדרך כלל כמה שעות). אחרי ההגשה הדיוור יוצא בנוסח הנוכחי עד האישור, ואז מתחלף לבד. אפשר גם לחכות לאישור ורק אז לשלוח.</p>
    ${err}<div class="rv-b-row"><button type="button" class="btn brand" id="rvtSub" ${RVT.busy2 ? 'disabled' : ''}>${RVT.busy2 ? 'מגיש…' : 'הגשת הנוסח לאישור Meta'}</button>
    <button type="button" class="btn" id="rvtX">ביטול</button></div></div>`;
}
document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest && e.target.closest('#rvtEdit,#rvtSub,#rvtX');
  if (!t || RVT.busy2) return;
  const g = RV.g, cur0 = RVT.data && RVT.data[g];
  if (t.id === 'rvtEdit') { RVT.edit = true; RVT.err = ''; RVT.msg = ''; RVT.txt = (cur0 && cur0.body) || ''; render(); const x = document.getElementById('rvtTxt'); if (x) x.focus(); return; }
  if (t.id === 'rvtX') { RVT.edit = false; RVT.err = ''; render(); return; }
  if (t.id === 'rvtSub') {
    const x = document.getElementById('rvtTxt'); if (x) RVT.txt = x.value;
    if (cur0 && RVT.txt.trim() === String(cur0.body || '').trim()) { RVT.err = 'הנוסח לא השתנה.'; render(); return; }
    RVT.busy2 = true; RVT.err = ''; render();
    __LIVE.reviveTpl('submit', g, RVT.txt).then((r) => {
      RVT.edit = false; RVT.msg = r && r.status === 'applied' ? 'הנוסח אושר מיד והוא הנוסח הפעיל.' : 'הנוסח הוגש ל-Meta. נעדכן כאן כשיאושר.';
      RVB.dry = null; RVB.armed = false;
    }, (e2) => { RVT.err = rvtErr(e2); }).finally(() => { RVT.busy2 = false; rvTplLoad(true); render(); });
  }
});
document.addEventListener('input', (e) => {
  const t = e.target; if (!t || t.id !== 'rvtTxt') return;
  RVT.txt = t.value; const p = document.getElementById('rvtPrev');
  if (p) p.innerHTML = rvtFill(RVT.txt, rvbList()[0]);
});
