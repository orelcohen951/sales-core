// ההתראות שלי (Orel 2026-11-26: "סוגי התראות רלוונטיות וכל אחד יחליט מה להדליק ומה לכבות"). 0138.
// Each person turns every kind on or off for themselves (defaults by role, approved by Orel). A manager can open anyone's list.
// The server filters phone pushes + bell items by these switches; the on-screen pop-ups below ask nfOn() too.
// Quiet hours stop only the PHONE push; the bell inside the system still gets everything.
const NF = { me: null, cur: null, user: null, busy: false, msg: '', started: false };
const NF_LIST = [
  ['פגישות', [
    ['pre', 'תזכורת לפני פגישה', 'פגישה עם לקוח שלך מתחילה בקרוב', 'pre'],
    ['rec', 'תזכורת להקליט', 'בשעת תחילת הפגישה, עם קישור לכרטיס הלקוח'],
    ['arrive', '"הגיע לפגישה?"', 'שעה אחרי הפגישה: לסמן אם הלקוח הגיע'],
    ['sum', 'סיכום הפגישה מוכן', 'אחרי הקלטה, כשהסיכום נכנס לכרטיס'],
    ['booked', 'נקבעה לך פגישה חדשה', 'כשמישהו אחר קבע לך פגישה עם לקוח'],
    ['tmrw', 'הפגישות שלך מחר', 'כל ערב ב־20:00, רק כשיש פגישות'],
    ['rs', 'לקוח ביקש לדחות או לבטל', 'הודעת וואטסאפ מלקוח על פגישה שנקבעה'],
    ['team', 'תזכורת לפגישת צוות פנימית', 'רק תזכורת. פגישת צוות לא נספרת כפגישה'],
  ]],
  ['לידים ולקוחות', [
    ['newlead', 'ליד חדש', 'כל ליד שנכנס למערכת'],
    ['assign', 'ליד הועבר אליך', ''],
    ['stale', 'ליד חדש בלי שיחה 30 דקות', ''],
    ['wa', 'הודעת וואטסאפ מלקוח', ''],
    ['q', 'לקוח מילא שאלון', ''],
    ['delreq', 'בקשת מחיקת ליד', 'מנהל: נציג ביקש למחוק והליד עבר אליך. נציג: הליד הוחזר אליך'],
    ['leadedit', 'עריכת ליד ע"י מי שהליד לא שלו', 'מנהל: למשל שניר בלקוח בתכנון פיננסי. התראה אחת לכל 10 דקות לכל לקוח'],
  ]],
  ['משימות', [
    ['task_at', 'תזכורת למשימה בשעה שלה', ''],
    ['task_new', 'נוספה לך משימה', 'כשמישהו אחר נתן לך משימה'],
    ['overdue', 'משימות באיחור', 'כל בוקר ב־09:00, רק כשיש'],
  ]],
  ['חתימות ועסקאות', [
    ['esign', 'הסכם נחתם', 'חתימה דיגיטלית שהושלמה'],
    ['deal', 'עסקה נסגרה (לחשבונית)', ''],
  ]],
  ['לפי תפקיד', [
    ['gantt', 'גאנט שיווק', 'תוכן שמתוכנן היום ותוכן באיחור'],
    ['y2', 'סיורים ומשימות יד 2', ''],
  ]],
];
const NF_SOON = [['pace', 'מתחת לקצב ביעד', 'פעם בשבוע, ביום ראשון. בקרוב']];
const NF_ROLE = { mgr: 'מנהל', coord: 'רכז/ת', coord_s: 'רכז ופגישות', sales: 'מכירות', planner: 'תכנון פיננסי', office: 'מנהלת משרד', y2: 'יד 2', other: 'צוות' };

// on-screen pop-ups ask this; true until the list is loaded (nothing changes for anyone before that)
function nfOn(k) { const o = NF.me && NF.me.on; return !o || o[k] !== false; }
async function nfLoad() {
  if (typeof __LIVE === 'undefined' || !__LIVE.notifGet) return;
  try { NF.me = await __LIVE.notifGet(null); } catch (_) { /* keep the defaults */ }
  nfBellDraw();
}
setInterval(() => { if (!NF.started && typeof ME !== 'undefined' && ME) { NF.started = true; nfLoad(); } }, 1500);
setInterval(() => { if (NF.started && !document.hidden) nfLoad(); }, 10 * 60e3);

function nfCount(st) { const o = (st && st.on) || {}; const ks = NF_LIST.flatMap((g) => g[1].map((x) => x[0])); return [ks.filter((k) => o[k]).length, ks.length]; }
function nfBellHtml() {
  if (!NF.me) return '';
  const [a, b] = nfCount(NF.me);
  return `<div class="push-box nf-box"><div class="push-l">🔔 ההתראות שלי: ${a} מתוך ${b} סוגים דלוקים. כל אחד בוחר לעצמו מה לקבל.</div><div class="push-b"><button type="button" class="btn pri" data-nf="open">בחירת התראות</button></div></div>`;
}
function nfBox(pop) {
  if (!pop) return;
  const old = pop.querySelector('.nf-box'); if (old) old.remove();
  const h = nfBellHtml(); if (!h) return;
  // right under the phone switch (top of the bell), before the calendar / invoices boxes
  const after = pop.querySelector('.push-box:not(.nf-box):not(.gcal-box)') || pop.querySelector('.np-h');
  if (after) after.insertAdjacentHTML('afterend', h);
}
function nfBellDraw() { const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) nfBox(pop); }

function nfSw(k, on, dis) { return `<label class="nf-sw"><input type="checkbox" data-nfk="${esc(k)}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''} aria-label="הפעלה"><span></span></label>`; }
function nfHours(id, v) { let o = ''; for (let h = 0; h < 24; h++) o += `<option value="${h}" ${h === v ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`; return `<select class="sel" data-nfq="${id}">${o}</select>`; }
function nfHtml() {
  const st = NF.cur; if (!st) return `<div class="nf-card"><p>טוען…</p></div>`;
  const me = NF.me && st.user === NF.me.user, team = (NF.me && Array.isArray(NF.me.team)) ? NF.me.team : null;
  const who = team ? `<div class="nf-who"><span>ההתראות של</span><select class="sel" data-nfu="1">${team.map((t) => `<option value="${esc(t.id)}" ${t.id === st.user ? 'selected' : ''}>${esc(t.name || '')}${t.id === NF.me.user ? ' (אני)' : ''} · ${esc(NF_ROLE[t.role] || '')}</option>`).join('')}</select></div>` : '';
  const rows = NF_LIST.map(([g, list]) => `<div class="nf-grp">${esc(g)}</div>` + list.map(([k, name, desc, extra]) => {
    const on = !!(st.on && st.on[k]), def = st.def && st.def[k];
    let d = desc;
    if (k === 'newlead' && !st.newlead_list) d = 'כרגע לידים חדשים מגיעים רק למי שמקבל את הלידים (תמרה) ולמנהלים';
    const sel = extra === 'pre' ? `<select class="sel" data-nfpre="1" aria-label="כמה זמן לפני">${[15, 30, 60].map((m) => `<option value="${m}" ${m === st.pre_min ? 'selected' : ''}>${m} דק׳ לפני</option>`).join('')}</select>` : '';
    return `<div class="nf-row ${on ? '' : 'off'}"><div class="nf-t"><b>${esc(name)}</b>${d ? `<small>${esc(d)}</small>` : ''}${on !== def ? `<small class="nf-def">ברירת המחדל לתפקיד: ${def ? 'דלוק' : 'כבוי'}</small>` : ''}</div>${sel}${nfSw(k, on, NF.busy)}</div>`;
  }).join('')).join('') + NF_SOON.map(([k, n, d]) => `<div class="nf-row soon"><div class="nf-t"><b>${esc(n)}</b><small>${esc(d)}</small></div>${nfSw(k, false, true)}</div>`).join('');
  const quiet = `<div class="nf-grp">שעות שקט לפלאפון</div><div class="nf-row"><div class="nf-t"><b>בלי התראות לפלאפון בשעות האלה</b><small>במערכת עצמה (בפעמון) הכל ממשיך להיכנס</small><div class="nf-q">מ־${nfHours('from', st.q_from)} עד ${nfHours('to', st.q_to)}</div></div>${nfSw('__q', st.q_on, NF.busy)}</div>`;
  const dev = st.devices > 0 ? `📱 פלאפון מחובר להתראות (${st.devices} ${st.devices === 1 ? 'מכשיר' : 'מכשירים'})`
    : (me ? '📱 עוד אין פלאפון מחובר. כדי לקבל גם לפלאפון: בפעמון, "הפעלה" (באייפון: מהאייקון שבמסך הבית).' : '📱 עוד אין לו/ה פלאפון מחובר להתראות.');
  return `<div class="nf-card" role="dialog" aria-modal="true" aria-labelledby="nfTtl"><div class="nf-top"><h3 id="nfTtl">ההתראות שלי</h3><button type="button" class="ibtn" data-nf="close" aria-label="סגירה">${typeof ic === 'function' ? ic('x') : '✕'}</button></div>
    <p class="nf-sub">כל מתג נשמר מיד. ${esc(dev)}</p>${who}${rows}${quiet}<div class="nf-msg" role="status">${esc(NF.msg)}</div></div>`;
}
function nfDraw() { const m = document.getElementById('nfModal'); if (m) m.innerHTML = nfHtml(); }
async function nfOpen(uid) {
  let m = document.getElementById('nfModal');
  if (!m) { m = document.createElement('div'); m.id = 'nfModal'; m.className = 'nf-scrim'; document.body.appendChild(m); }
  const pop = document.getElementById('notifPop'); if (pop) pop.hidden = true;
  NF.msg = ''; NF.cur = uid ? null : NF.me; nfDraw();
  try { NF.cur = await __LIVE.notifGet(uid || null); if (!uid || (NF.me && uid === NF.me.user)) NF.me = Object.assign({}, NF.me || {}, NF.cur, { team: (NF.me && NF.me.team) || NF.cur.team }); }
  catch (e) { NF.msg = 'לא הצליח לטעון: ' + String((e && e.message) || e).slice(0, 80); }
  nfDraw();
  const f = m.querySelector('input,select,button'); if (f) f.focus();
}
function nfClose() { const m = document.getElementById('nfModal'); if (m) m.remove(); nfBellDraw(); }
async function nfSave(prefs, pre, qOn, qFrom, qTo) {
  if (!NF.cur || NF.busy) return;
  NF.busy = true; NF.msg = 'שומר…'; nfDraw();
  try {
    const mine = NF.me && NF.cur.user === NF.me.user;
    const r = await __LIVE.notifSet(mine ? null : NF.cur.user, prefs, pre, qOn, qFrom, qTo);
    NF.cur = Object.assign({}, NF.cur, r);
    if (mine) NF.me = Object.assign({}, NF.me, r, { team: NF.me.team });
    NF.msg = 'נשמר ✓';
  } catch (e) {
    const m = String((e && e.message) || e);
    NF.msg = /blocked|צפייה/.test(m) ? 'מצב צפייה: השינוי לא נשמר' : 'לא נשמר: ' + m.slice(0, 80);
  } finally { NF.busy = false; nfDraw(); }
}
document.addEventListener('click', (e) => {
  const t = e.target; if (!t || !t.closest) return;
  const b = t.closest('[data-nf]');
  if (b) { e.stopPropagation(); if (b.dataset.nf === 'open') nfOpen(null); else nfClose(); return; }
  const m = document.getElementById('nfModal'); if (m && t === m) nfClose();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('nfModal')) nfClose(); });
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || !t.closest || !t.closest('#nfModal')) return;
  if (t.dataset.nfu) { nfOpen(t.value); return; }
  if (t.dataset.nfpre) { nfSave(null, +t.value, null, null, null); return; }
  if (t.dataset.nfq) { const st = NF.cur || {}; nfSave(null, null, null, t.dataset.nfq === 'from' ? +t.value : st.q_from, t.dataset.nfq === 'to' ? +t.value : st.q_to); return; }
  if (t.dataset.nfk === '__q') { nfSave(null, null, t.checked, null, null); return; }
  if (t.dataset.nfk) nfSave({ [t.dataset.nfk]: t.checked }, null, null, null, null);
});
