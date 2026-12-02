/* פרטי פגישה (Orel 2026-11-26: "אני רוצה גם שיהיה אפשר להיכנס לתוך פגישה ולראות את הפרטים שלה. עם מי איפה וכו").
   A click on a client meeting in the calendar, or in "today's meetings" lists (both are data-x="calev"), opens a details window
   instead of jumping straight to the client card: type, when (from-to), the client (name, phone, status), the seller and the
   coordinator, where (office address / Zoom, for meetings booked here; Fireberry's location is not mirrored), confirmation, where it was booked, and the client's last notes.
   Actions: client card; for a meeting booked in our system also "שינוי מועד" (0140) and "ביטול" (0068). A meeting from Fireberry
   is changed in Fireberry (read-only here). Team meetings (imt*) keep their own card (team-meet.js); Google busy keeps its toast.
   The window is drawn outside render(), on document.body, so the app's re-renders never close it by surprise. */
const MTD_ADDR = 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ\'י), קומה 7';
const MTD_TYPES = { '301': 'פגישת אפיון', '307': 'תכנון פיננסי', '300': 'פגישה', '302': 'פגישה', '305': 'פגישה' };
var MTD_; function mtdS() { return MTD_ || (MTD_ = { ev: null, lid: '' }); }
function mtdHm(m) { return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
function mtdLead(ev) { return ev && ev.lid ? S.leads.find((x) => x.id === ev.lid) || null : null; }
// the lead's own meeting record when it is the same meeting as the calendar event
function mtdOwn(ev, l) {
  const M = l && l.meet; if (!M || !M.date) return null;
  if (ev.id === 'm' + l.id) return M;
  if (M.mId && ev.fb === 'm:' + String(M.mId).toLowerCase()) return M;
  if (M.fbId && ev.fb && String(M.fbId).toLowerCase() === ev.fb) return M;
  return M.date === ev.date && M.time === ev.time ? M : null;
}
function mtdRow(k, v) { return v ? `<div class="mtd-r"><span>${k}</span><b>${v}</b></div>` : ''; }
function mtdHtml() {
  const st = mtdS(), ev = st.ev; if (!ev) return '';
  const l = mtdLead(ev), M = mtdOwn(ev, l), app = !!(M && M.mId) || String(ev.fb || '').startsWith('m:');
  const ty = MTD_TYPES[ev.fbT || (M && M.fbType) || ''] || (CK && CK[ev.k]) || 'פגישה';
  const dur = ev.dur || (M && M.dur) || 60, s = tm(ev.time);
  const when = `${dLbl(ev.date, { weekday: 'long', day: 'numeric', month: 'numeric' })} · ${ev.time}-${mtdHm(s + dur)}`;
  const seller = (calP(ev.who) || {}).n || '', coW = ev.co || (M && M.coord) || (l && l.coord) || '', coord = coW ? (calP(coW) || {}).n || '' : '';
  const zoom = M ? M.type === 'zoom' : /זום/.test(ev.t || '');
  const where = zoom ? '💻 זום (את הקישור שולחים ללקוח)' : app ? '📍 משרד: ' + esc(MTD_ADDR) : '';   // Fireberry's location is not mirrored here
  const cf = ev.cf && typeof CONF === 'object' && CONF[ev.cf] ? CONF[ev.cf][0] + ' ' + CONF[ev.cf][1] : '';
  const fut = ev.date > TODAY_ISO || (ev.date === TODAY_ISO && s + dur > (new Date().getHours() * 60 + new Date().getMinutes()));
  const canMove = !!(l && M && M.mId && M.fbStatus !== '2' && typeof futMeet === 'function' && futMeet(l));
  const nm = l ? esc(l.name || '') : esc(String(ev.t || '').replace(/^[^·]*·\s*/, '') || 'תפוס');
  const ph = l && l.phone ? `<a href="tel:${esc(String(l.phone).replace(/[^\d+]/g, ''))}" dir="ltr">${esc(l.phone)}</a>` : '';
  const chip = l && typeof ssChip === 'function' ? ssChip(l) : '';
  const notes = l && Array.isArray(l.notes) ? l.notes.slice(-3).reverse() : [];
  const subj = M && M.subject ? esc(M.subject) : '';
  return `<div class="mtd-bg" data-x="mtdclose"></div><div class="mtd card" role="dialog" aria-modal="true" aria-label="פרטי פגישה">
    <div class="card-head"><div><h3>${esc(ty)} · ${nm}</h3><p class="sub keep">${when}</p></div><button type="button" class="ibtn" data-x="mtdclose" aria-label="סגירה">${ic('x')}</button></div>
    <div class="mtd-g">
      ${mtdRow('לקוח', l ? `${nm} ${ph ? '· ' + ph : ''} ${chip}` : ev.cl ? 'לקוח שאין לך גישה אליו' : 'לא מקושר ללקוח (לא נספר כפגישה)')}
      ${mtdRow('עם', esc(seller))}
      ${mtdRow('קבע/ה', coord ? esc(coord) : '')}
      ${mtdRow('איפה', where)}
      ${mtdRow('אישור הגעה', esc(cf))}
      ${mtdRow('נקבעה', app ? 'במערכת' : 'בפיירברי (שינוי וביטול שם)')}
      ${mtdRow('נושא', subj)}
    </div>
    ${notes.length ? `<div class="mtd-n"><span>הערות אחרונות</span>${notes.map((n) => `<p><small>${esc(n.t || '')}</small> ${esc(String(n.x || '').slice(0, 220))}</p>`).join('')}</div>` : ''}
    <div class="mtd-a">
      ${l ? `<button type="button" class="btn brand sm" data-x="mtdcard">${ic('users', 16)}לכרטיס הלקוח</button>` : ''}
      ${canMove ? `<button type="button" class="btn glass sm" data-x="mtdmove">שינוי מועד / העברה</button><button type="button" class="btn glass sm" data-x="mtdcancel">ביטול הפגישה</button>` : ''}
      ${!app && l && fut ? '<small class="mtd-mut">פגישה מפיירברי: משנים או מבטלים אותה בפיירברי</small>' : ''}
    </div></div>`;
}
function mtdDraw() {
  let el = document.getElementById('mtdBox');
  if (!mtdS().ev) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'mtdBox'; el.className = 'mtd-wrap'; document.body.appendChild(el); }
  el.innerHTML = mtdHtml();
}
function mtdOpen(ev) { const st = mtdS(); st.ev = ev; st.lid = ev.lid || ''; mtdDraw(); const b = document.querySelector('#mtdBox .mtd .ibtn'); if (b) b.focus(); }
function mtdClose() { mtdS().ev = null; mtdDraw(); }
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x]'); if (!t) return;
  const x = t.dataset.x;
  if (x === 'calev') {
    const id = String(t.dataset.e || ''); if (!id || id.startsWith('imt')) return;   // team meetings: team-meet.js
    const ev = evs().find((q) => q.id === id); if (!ev || ev.k !== 'meet') return;     // tasks, Google busy...: as before
    e.preventDefault(); e.stopImmediatePropagation(); mtdOpen(ev); return;
  }
  if (!x.startsWith('mtd')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const st = mtdS(), l = st.lid ? S.leads.find((q) => q.id === st.lid) : null;
  if (x === 'mtdclose') { mtdClose(); return; }
  if (x === 'mtdcard') { mtdClose(); if (l) goClient(l.id, 'timeline'); return; }
  if (x === 'mtdmove') { mtdClose(); if (l) fbkMoveStart(l.id); return; }
  if (x === 'mtdcancel') {
    if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'לחיצה נוספת מבטלת'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'ביטול הפגישה'; } }, 4000); return; }
    if (l && l.meet && l.meet.mId) fbkCancelDo(l).then((ok) => { if (ok) mtdClose(); });
  }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mtdS().ev) mtdClose(); });
window.addEventListener('hashchange', () => { if (mtdS().ev) mtdClose(); });
