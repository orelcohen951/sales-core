// Phone push notifications for new leads (Orel 2026-11-19: "an alert to my phone every moment a new lead enters, only me").
// 0039 (queue, devices, who hears it = push_config.newlead_to) + Edge Function push-send + /sw.js (shows the notification).
// The switch lives at the top of the bell (🔔) popup, only for the people in push_config (now: Orel).
// iPhone: works only when the system is opened from its home-screen icon (iOS 16.4+), as Apple requires.
const PUSH = { st: null, reg: null, sub: null, msg: '', started: false };
function pushOk() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
function pushIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function pushHome() { return navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
function pushKey(s) { const t = s.replace(/-/g, '+').replace(/_/g, '/'); const b = atob(t + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
async function pushInit() {
  if (typeof __LIVE === 'undefined' || !__LIVE.pushStatus) return;
  try { PUSH.st = await __LIVE.pushStatus(); } catch (_) { PUSH.st = null; return; }
  if (!PUSH.st || !PUSH.st.allowed || !pushOk()) return;
  try { await navigator.serviceWorker.register('/sw.js', { scope: '/' }); PUSH.reg = await navigator.serviceWorker.ready; } catch (_) { PUSH.reg = null; return; }
  try { PUSH.sub = await PUSH.reg.pushManager.getSubscription(); } catch (_) { PUSH.sub = null; }
  // keep the server's copy current (a browser can renew the subscription by itself)
  if (PUSH.sub && Notification.permission === 'granted') __LIVE.pushSubscribe(PUSH.sub.toJSON(), navigator.userAgent).catch(() => {});
  pushDraw();
}
// a tap on a notification while the system is open: go to the lead
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
  const u = e.data && e.data.go; if (typeof u === 'string' && u.includes('#')) location.hash = u.slice(u.indexOf('#') + 1);
});
setInterval(() => { if (!PUSH.started && typeof ME !== 'undefined' && ME) { PUSH.started = true; pushInit(); } }, 1500);

function pushHtml() {
  const st = PUSH.st; if (!st || !st.allowed) return '';
  let line, btns = '';
  if (!pushOk()) line = pushIOS() && !pushHome() ? '📱 כדי לקבל התראות לפלאפון: פתחו את המערכת מהאייקון שבמסך הבית (אייפון עם iOS 16.4 ומעלה).' : '📱 הדפדפן הזה לא תומך בהתראות לפלאפון.';
  else if (Notification.permission === 'denied') line = '📱 ההתראות חסומות במכשיר הזה. באייפון: הגדרות ← התראות ← My Side ← לאפשר התראות.';
  else if (!PUSH.reg) line = '📱 טוען…';
  else if (!st.key) line = '📱 ההתראות לפלאפון עוד לא הופעלו בשרת.';
  else if (!PUSH.sub) { line = st.leads === false ? '📱 התראה לפלאפון על כל עסקה שנסגרת (לחשבונית)' : '📱 התראה לפלאפון על כל ליד חדש ועל כל עסקה שנסגרת'; btns = '<button type="button" class="btn pri" data-push="on">הפעלה</button>'; }
  else { line = '📱 התראות לפלאפון פועלות במכשיר הזה ✓'; btns = '<button type="button" class="btn" data-push="test">בדיקה</button><button type="button" class="btn" data-push="off">כיבוי</button>'; }
  return `<div class="push-box"><div class="push-l">${esc(line)}</div>${btns ? `<div class="push-b">${btns}</div>` : ''}${PUSH.msg ? `<small>${esc(PUSH.msg)}</small>` : ''}</div>`;
}
function pushBox(pop) {
  if (!pop || !PUSH.st || !PUSH.st.allowed) return;
  const old = pop.querySelector('.push-box'); if (old) old.remove();
  const h = pop.querySelector('.np-h'); if (h) h.insertAdjacentHTML('afterend', pushHtml());
}
function pushDraw() { const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) pushBox(pop); }
const PUSH_ERR = { rate_limited: 'יותר מדי בדיקות. נסו שוב בעוד כמה דקות.', forbidden: 'אין הרשאה.', bad_endpoint: 'המכשיר הזה לא נתמך.', too_many_devices: 'יותר מדי מכשירים רשומים.' };
function pushErr(e) { const m = String((e && e.message) || e || ''); return PUSH_ERR[m] || (e && e.name === 'NotAllowedError' ? 'לא אושר. אפשר לנסות שוב, ולבחור "אפשר".' : 'לא הצליח: ' + m.slice(0, 80)); }
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-push]'); if (!b) return;
  e.stopPropagation();
  const act = b.dataset.push;
  if (act === 'on') {
    if (!PUSH.reg || !PUSH.st || !PUSH.st.key) return;
    // subscribe() is called right inside the tap: iPhone shows its "allow notifications" question only then
    let p; try { p = PUSH.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey(PUSH.st.key) }); } catch (x) { p = Promise.reject(x); }
    PUSH.msg = 'מאשרים בחלונית שנפתחה…'; pushDraw();
    p.then((sub) => __LIVE.pushSubscribe(sub.toJSON(), navigator.userAgent).then(() => { PUSH.sub = sub; return __LIVE.pushTest(); }))
      .then(() => { PUSH.msg = 'הופעל ✓ התראת בדיקה בדרך לפלאפון.'; }, (x) => { PUSH.msg = pushErr(x); })
      .finally(pushDraw);
  } else if (act === 'test') {
    PUSH.msg = 'שולח…'; pushDraw();
    __LIVE.pushTest().then(() => { PUSH.msg = 'נשלחה התראת בדיקה ✓ (אמורה להגיע תוך כמה שניות)'; }, (x) => { PUSH.msg = pushErr(x); }).finally(pushDraw);
  } else if (act === 'off') {
    const s = PUSH.sub; if (!s) return;
    PUSH.msg = 'מכבה…'; pushDraw();
    __LIVE.pushUnsubscribe(s.endpoint).then(() => s.unsubscribe()).then(() => { PUSH.sub = null; PUSH.msg = 'כובה. אפשר להפעיל שוב מתי שרוצים.'; }, (x) => { PUSH.msg = pushErr(x); }).finally(pushDraw);
  }
}, true);
