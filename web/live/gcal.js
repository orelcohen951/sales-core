// Google Calendar (Orel 2026-11-25: "כן אני רוצה שיכנס ישר למוכר" + "גם לשלי"). 0120 + Edge Function gcal.
// Every meeting booked in the system goes into the seller's own Google Calendar, and into Orel's (all meetings).
// Each person connects once, from the top of the bell (🔔) popup. Shown only to people who hold meetings + Orel.
const GC = { st: null, msg: '', busy: false, at: 0 };
async function gcLoad(force) {
  if (typeof __LIVE === 'undefined' || !__LIVE.gcalMe) return;
  if (!force && Date.now() - GC.at < 20000) return;
  GC.at = Date.now();
  GC.st = await __LIVE.gcalMe().catch(() => null);
  gcDraw();
}
function gcHtml() {
  const st = GC.st; if (!st || !st.can) return '';
  let line, btns = '';
  if (!st.on) line = '📅 הכנסת פגישות ליומן Google כבויה כרגע.';
  else if (st.connected && st.err === 'revoked') { line = '📅 החיבור ליומן Google נותק. צריך לחבר שוב כדי שהפגישות ייכנסו ליומן.'; btns = '<button type="button" class="btn pri" data-gcal="start">חיבור מחדש</button>'; }
  else if (st.connected) {
    line = `📅 מחובר ליומן Google${st.email ? ' (' + st.email + ')' : ''} ✓ כל פגישה שנקבעת לך במערכת נכנסת ליומן לבד.` + (st.n ? ` ביומן עכשיו: ${st.n} פגישות קרובות.` : '');
    btns = '<button type="button" class="btn" data-gcal="off">ניתוק</button>';
  } else { line = '📅 שהפגישות שנקבעות לך במערכת ייכנסו לבד ליומן Google שלך (חיבור חד-פעמי)'; btns = '<button type="button" class="btn pri" data-gcal="start">חיבור ליומן Google</button>'; }
  const team = Array.isArray(st.team) && st.team.length
    ? `<small>מחוברים: ${st.team.map((t) => esc(t.name) + (t.on ? (t.err === 'revoked' ? ' ⚠️' : ' ✓') : ' ✗')).join(' · ')}</small>` : '';
  return `<div class="push-box gcal-box"><div class="push-l">${esc(line)}</div>${btns ? `<div class="push-b">${btns}</div>` : ''}${GC.msg ? `<small>${esc(GC.msg)}</small>` : ''}${team}</div>`;
}
function gcBox(pop) {
  if (!pop) return;
  gcLoad(false);
  const old = pop.querySelector('.gcal-box'); if (old) old.remove();
  const h = gcHtml(); if (!h) return;
  const after = pop.querySelector('.push-box:not(.gcal-box)') || pop.querySelector('.np-h'); if (after) after.insertAdjacentHTML('afterend', h);
}
function gcDraw() { const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) gcBox(pop); }
const GC_ERR = { not_configured: 'החיבור ליומן עוד לא הוגדר בשרת.', rate_limited: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.', forbidden: 'אין הרשאה.' };
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-gcal]'); if (!b || GC.busy) return;
  e.stopPropagation();
  GC.busy = true;
  if (b.dataset.gcal === 'start') {
    GC.msg = 'פותח את Google…'; gcDraw();
    __LIVE.gcal('start').then((j) => { if (j && typeof j.url === 'string' && j.url.startsWith('https://accounts.google.com/')) location.href = j.url; else throw new Error('error'); })
      .catch((x) => { GC.msg = GC_ERR[x && x.message] || 'לא הצליח, נסו שוב.'; GC.busy = false; gcDraw(); });
  } else {
    GC.msg = 'מנתק…'; gcDraw();
    __LIVE.gcal('disconnect').then(() => { GC.msg = 'נותק. הפגישות שכבר ביומן נשארות שם.'; }, (x) => { GC.msg = GC_ERR[x && x.message] || 'לא הצליח, נסו שוב.'; })
      .finally(() => { GC.busy = false; gcLoad(true); });
  }
}, true);
// back from Google's consent page: ?gcal=ok / denied / ...
(() => {
  const r = new URLSearchParams(location.search).get('gcal'); if (!r) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const T = { ok: 'היומן חובר ✓ מעכשיו כל פגישה שנקבעת לך נכנסת ליומן Google', denied: 'החיבור ליומן בוטל', expired: 'עבר יותר מדי זמן. נסו לחבר שוב מהפעמון 🔔',
    scope: 'צריך לסמן את ההרשאה ליומן במסך של Google. נסו שוב מהפעמון 🔔' };
  setTimeout(() => toast(T[r] || 'החיבור ליומן לא הצליח. נסו שוב מהפעמון 🔔'), 1500);
})();
