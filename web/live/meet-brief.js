// ---- live: תדריך לפני פגישה (Orel 2026-11-27, agent 1; 0148 + edge fn meet-brief). Appended by build-live.mjs: var/function only.
// Client card header: a button "תדריך לפגישה" opens ONE page on the client, written by the AI an hour before the meeting
// (or now, from the button): who the client is, the goal, the numbers + the business plan from the questionnaire, what
// happened so far (Tamara's calls, WhatsApp, earlier meetings), a suggested opening, questions and the objections to expect.
// STARTS OFF (mb_cfg.on_ = false): only managers see the button until Orel turns it on. Nothing is sent to the client.
var MBF = { me: null, meBusy: false, cur: null, poll: 0 };
var MBF_TN = { '301': 'פגישה ראשונה', '307': 'פגישת תכנון פיננסי' };
function mbfOk() { return typeof __LIVE !== 'undefined' && !!__LIVE.mbGet; }
function mbfLoadMe() {
  if (!mbfOk() || MBF.me || MBF.meBusy) return;
  MBF.meBusy = true;
  __LIVE.mbMe().then((r) => { MBF.me = r || { can: false }; if (MBF.me.can) document.querySelectorAll('.mbf-slot').forEach((s) => { const l = S.leads.find((x) => x.id === s.dataset.id); if (l) s.outerHTML = mbfBtn(l); }); },
    () => { MBF.me = { can: false }; }).finally(() => { MBF.meBusy = false; });
}
function mbfBtn(l) {
  if (!mbfOk() || !l) return '';
  if (!MBF.me) { mbfLoadMe(); return `<span class="mbf-slot" data-id="${esc(l.id)}" hidden></span>`; }
  if (!MBF.me.can) return '';
  return `<button type="button" class="cc-a mbf-a" data-mbfx="open" data-id="${esc(l.id)}" title="תדריך של עמוד אחד על הלקוח לפני הפגישה">${ic('spark', 18)}<span>תדריך לפגישה</span></button>`;
}
function mbfWhen(t) { try { return new Date(t).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } }
function mbfList(a) { a = (Array.isArray(a) ? a : []).filter((x) => x && String(x).trim()); return a.length ? `<ul>${a.map((x) => `<li>${esc(String(x))}</li>`).join('')}</ul>` : ''; }
function mbfSec(t, inner) { return inner ? `<section class="mbf-s"><h4>${t}</h4>${inner}</section>` : ''; }
function mbfPlan(p) {
  if (!p) return '';
  if (!p.ok) return mbfList(p.flags);
  const rg = p.range && p.range[0] !== p.range[1] ? ` (טווח ${fmt(p.range[0])} עד ${fmt(p.range[1])})` : '';
  return `<div class="mbf-nums"><div><small>כוח קנייה משוער</small><b>${fmt(p.P)}</b><span>${esc(rg.trim())}</span></div>
    <div><small>משכנתא</small><b>${fmt(p.M)}</b><span>החזר ${fmt(p.pay)} בחודש</span></div>
    <div><small>הון נדרש לעסקה</small><b>${fmt(p.need)}</b><span>כולל מס ${fmt(p.taxAmt)}</span></div>
    <div class="${p.cf < 0 ? 'neg' : ''}"><small>תזרים חודשי</small><b>${p.cf < 0 ? '-' : ''}${fmt(Math.abs(p.cf))}</b><span>שכירות ${fmt(p.rent)}</span></div></div>
    <p class="mbf-fine">מוגבל בעיקר לפי ${esc(p.limit || '')}. הערכה מהשאלון בלבד, המספרים הסופיים אחרי שורש.</p>`;
}
function mbfBody(l, r) {
  const B = r && r.brief;
  if (!r || (!B && !r.busy && r.st !== 'queued' && r.st !== 'run')) {
    return `<p class="mbf-empty">${r && r.st === 'error' ? 'הבנייה הקודמת לא הצליחה. אפשר לנסות שוב.' : 'עוד אין תדריך ללקוח הזה.'} התדריך נבנה מהשאלון, סיכומי השיחות, הוואטסאפ והפגישות שבכרטיס, תוך כדקה.</p>`;
  }
  if (!B) return `<p class="mbf-wait"><i class="mbf-spin"></i>בונה את התדריך… זה לוקח בערך דקה. אפשר לסגור ולחזור.</p>`;
  const n = r.n || {}, meet = r.meet_at ? `${MBF_TN[r.atype] || 'פגישה'} ${mbfWhen(r.meet_at)}${r.owner ? ' עם ' + r.owner : ''}` : 'לפי בקשה (אין פגישה קבועה)';
  const obj = (Array.isArray(B.objections) ? B.objections : []).filter((o) => o && o.obj).map((o) => `<div class="mbf-o"><b>${esc(o.obj)}</b>${o.why ? `<small>למה לצפות לזה: ${esc(o.why)}</small>` : ''}<p>${esc(o.answer || '')}</p></div>`).join('');
  return `${r.busy ? '<p class="mbf-wait"><i class="mbf-spin"></i>בונה גרסה מעודכנת…</p>' : ''}
    <p class="mbf-meta">${esc(meet)} · נכתב ${esc(mbfWhen(r.at))} · מבוסס על: ${n.q ? 'שאלון' : 'בלי שאלון'}, ${+n.calls || 0} סיכומי שיחה, ${+n.notes || 0} הערות, ${+n.wa || 0} הודעות וואטסאפ</p>
    ${B.headline ? `<p class="mbf-head">${esc(B.headline)}</p>` : ''}
    ${mbfSec('פתיחה מוצעת', B.opening ? `<p class="mbf-open">${esc(B.opening)}</p>` : '')}
    ${mbfSec('מי הלקוח', mbfList(B.who))}
    ${mbfSec('מה הוא רוצה', B.goal ? `<p>${esc(B.goal)}</p>` : '')}
    ${mbfSec('מספרים', mbfList(B.money))}
    ${mbfSec('תוכנית עסקית מהשאלון', mbfPlan(r.plan))}
    ${mbfSec('מה היה עד עכשיו', mbfList(B.so_far))}
    ${mbfSec('שאלות לפגישה', mbfList(B.questions))}
    ${mbfSec('התנגדויות שכדאי להתכונן אליהן', obj)}
    ${mbfSec('לשים לב', mbfList(B.watch))}
    ${mbfSec('מידע שחסר', mbfList(B.missing))}
    <p class="mbf-fine">נכתב אוטומטית רק ממה שיש בכרטיס. סיכומי שיחה ותשובות שאלון הם מה שהלקוח אמר, לא עובדה מאומתת.</p>`;
}
function mbfPaint() {
  const d = document.getElementById('mbfDlg'), c = MBF.cur; if (!d || !c) return;
  const l = S.leads.find((x) => x.id === c.id) || { id: c.id, name: '' }, r = c.r, busy = !!(r && (r.busy || (!r.brief && ['queued', 'run'].includes(r.st))));
  d.querySelector('.mbf-b').innerHTML = c.loading ? '<p class="mbf-wait"><i class="mbf-spin"></i>טוען…</p>' : mbfBody(l, r);
  const go = d.querySelector('[data-mbfx="build"]'); if (go) { go.disabled = c.loading || busy; go.textContent = r && r.brief ? 'בנייה מחדש' : 'בניית תדריך'; }
}
function mbfLoad(id) {
  return __LIVE.mbGet(id).then((r) => { if (!MBF.cur || MBF.cur.id !== id) return; MBF.cur.r = r; MBF.cur.loading = false; mbfPaint();
    clearTimeout(MBF.poll);
    const busy = r && (r.busy || (!r.brief && ['queued', 'run'].includes(r.st)));
    if (busy && Date.now() - MBF.cur.t0 < 4 * 60e3) MBF.poll = setTimeout(() => { if (document.getElementById('mbfDlg')) mbfLoad(id); }, 5000);
  }, (e) => { if (MBF.cur) { MBF.cur.loading = false; MBF.cur.r = null; mbfPaint(); } toast('לא הצלחנו לטעון את התדריך: ' + String((e && e.message) || e).slice(0, 60)); });
}
function mbfOpen(id) {
  const l = S.leads.find((x) => x.id === id); mbfClose();
  MBF.cur = { id, r: null, loading: true, t0: Date.now() };
  document.body.insertAdjacentHTML('beforeend', `<div class="mr-dlg mbf-dlg" id="mbfDlg" role="dialog" aria-modal="true" aria-label="תדריך לפגישה"><div class="mr-box mbf-box">
    <div class="mbf-top"><h3>${ic('spark', 18)} תדריך לפגישה${l ? ': ' + esc(l.name) : ''}</h3><button type="button" class="mbf-x" data-mbfx="close" aria-label="סגירה">✕</button></div>
    <div class="mbf-b"></div>
    <div class="mr-acts"><button type="button" class="btn primary" data-mbfx="build">בניית תדריך</button><button type="button" class="btn glass" data-mbfx="print">הדפסה</button><button type="button" class="btn glass" data-mbfx="close">סגירה</button></div></div></div>`);
  mbfPaint(); mbfLoad(id);
}
function mbfClose() { clearTimeout(MBF.poll); const d = document.getElementById('mbfDlg'); if (d) d.remove(); MBF.cur = null; document.documentElement.classList.remove('mbf-printing'); }
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-mbfx]'); if (!b) { if (e.target && e.target.id === 'mbfDlg') mbfClose(); return; }
  e.preventDefault(); e.stopPropagation();
  const x = b.dataset.mbfx;
  if (x === 'open') return mbfOpen(b.dataset.id);
  if (x === 'close') return mbfClose();
  if (x === 'print') { document.documentElement.classList.add('mbf-printing'); setTimeout(() => { try { window.print(); } finally { document.documentElement.classList.remove('mbf-printing'); } }, 50); return; }
  if (x === 'build' && MBF.cur) {
    const id = MBF.cur.id; b.disabled = true;
    __LIVE.mbRequest(id).then(() => { if (MBF.cur && MBF.cur.id === id) { MBF.cur.t0 = Date.now(); MBF.cur.r = Object.assign({}, MBF.cur.r || { st: 'queued' }, { busy: true }); mbfPaint(); setTimeout(() => mbfLoad(id), 4000); } },
      (er) => { b.disabled = false; toast(/rate_limited/.test(String(er && er.message)) ? 'יותר מדי בקשות בשעה האחרונה. נסו שוב מאוחר יותר' : 'לא הצלחנו להתחיל: ' + String((er && er.message) || er).slice(0, 60)); });
  }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('mbfDlg')) mbfClose(); });
// the notification link (/#client-<id>) opens the card; the seller presses the button there
