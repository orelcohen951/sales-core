// ---- live: "צפייה כמו עובד" (Orel 2026-11-22: "תן לי לראות במערכת מה נמצא אצל כל משתמש לפי הדשבורד שלו ... גם בלידים והכל")
// A full manager picks a team member and the whole system switches to exactly what that person sees after login: their menu,
// their dashboard (my_kpis for that persona), their leads (myLeads by their persona), their calendar and tasks.
// Read only: live.js refuses every write while it is on (__LIVE.viewAsStart). Leaving reloads the page, so nothing changed
// on the local copy while viewing can ever reach the server.
var VA_WHO = [['shiran', 'תמרה', 'מתאמת'], ['omer', 'שון', 'מתאם'], ['michal', 'שון', 'מכירות'], ['dana', 'מור', 'מכירות'], ['yossi', 'שניר', 'מכירות ותכנון פיננסי'], ['tohar', 'טוהר', 'מנהלת משרד'], ['mark', 'מארק', 'יד 2 וסיורים'], ['shon', 'שון', 'יד 2 וסיורים']];
var VA = { on: null, busy: false };
function vaPicker() {
  if (VA.on || typeof isFullMgr !== 'function' || !isFullMgr() || typeof __LIVE === 'undefined' || !__LIVE.viewAsStart) return '';
  return `<div class="card va-pick" style="margin-bottom:14px"><div class="va-pick-h"><b>${ic('users', 16)} להיכנס למערכת כמו עובד</b>
    <small>כל המערכת עוברת למה שהעובד רואה אחרי הכניסה: התפריט, הדשבורד, הלידים והלקוחות שלו, היומן והמשימות. צפייה בלבד, שום שינוי לא נשמר.</small></div>
    <div class="va-pick-b">${VA_WHO.filter((w) => USERS.some((u) => u.id === w[0])).map((w) => `<button type="button" class="btn glass" data-va="go" data-v="${w[0]}">${esc(w[1])} <small>${esc(w[2])}</small></button>`).join('')}</div></div>`;
}
function vaBar() {
  let b = document.getElementById('vaBar');
  if (!VA.on) { if (b) b.remove(); document.body.classList.remove('va-on'); return; }
  if (!b) { b = document.createElement('div'); b.id = 'vaBar'; b.className = 'va-bar'; b.setAttribute('role', 'status'); const m = document.querySelector('#app .main'); (m || document.body).prepend(b); }
  const u = user(ME.id), w = VA_WHO.find((x) => x[0] === VA.on);
  b.innerHTML = `<span>${ic('users', 15)} מוצג עכשיו: <b>מה ש${esc((w ? w[1] : u.name.split(' ')[0]))} רואה במערכת</b>${w ? ' (' + esc(w[2]) + ')' : ''} · צפייה בלבד, שום שינוי לא נשמר</span>
    <button type="button" class="btn" data-va="end">חזרה לתצוגה שלי</button>`;
  document.body.classList.add('va-on');
}
function vaGo(id) {
  if (VA.busy || VA.on || !isFullMgr() || !USERS.some((u) => u.id === id)) return;
  VA.busy = true;
  __LIVE.viewAsStart(id).then(() => {
    VA.on = id; ME = user(id); sim = null;
    leadFilter = { stage: 'all', source: 'all', q: '' };
    try { if (typeof calWho !== 'undefined') calWho = null; } catch (_) {}
    if (typeof MD !== 'undefined' && MD) { MD.data = null; MD.agr = null; MD.center = null; MD.err = ''; MD.at = 0; }
    S.tour = S.tour || {}; S.tour[id] = 1;   // no welcome tour for the person being viewed (local only, nothing is saved)
    enter(); vaBar(); window.scrollTo({ top: 0 });
    toast('צפייה כמו ' + user(id).name + '. חזרה מהפס למעלה.');
  }, (e) => toast('לא הצלחתי לעבור לצפייה: ' + (e && e.message || e))).finally(() => { VA.busy = false; });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-va]'); if (!b) return;
  e.preventDefault();
  if (b.dataset.va === 'go') vaGo(b.dataset.v);
  else if (b.dataset.va === 'end') { b.disabled = true; b.textContent = 'חוזר…'; __LIVE.viewAsEnd(); }
});
// the logout button while viewing: leave the view first (reload), the real session stays
document.addEventListener('click', (e) => { if (VA.on && e.target.closest && e.target.closest('#logoutBtn')) { e.preventDefault(); e.stopImmediatePropagation(); __LIVE.viewAsEnd(); } }, true);
// while viewing, a screen's own "saved" message right after a refused save would be untrue: say that nothing was saved
var vaToast0 = toast;
toast = function (m) { if (VA.on && __LIVE.viewAsBlockedAt && Date.now() - __LIVE.viewAsBlockedAt < 800) m = 'מצב צפייה: השינוי לא נשמר (רק לתצוגה)'; return vaToast0(m); };
