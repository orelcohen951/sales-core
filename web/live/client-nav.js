// ---- live: previous / next lead inside the client card (Orel 2026-11-23: "חצים < > כדי לעבור מליד לליד בלי לצאת ולהיכנס")
// When a client card is opened from a list (לקוחות ולידים, לידים חדשים, my leads, tasks...), the list's clients are taken
// from the screen as it is drawn at that moment, top to bottom: so the arrows follow that list's own filter, search and
// column sort. The card shows "‹ 3 מתוך 45 ›" at its top-left (chevrons are SVG so RTL text does not mirror them): in Hebrew the right arrow is back (previous), the left arrow is
// forward (next). The keyboard's ← / → do the same when no field has the cursor. Moving replaces the address, so the
// card's back button still returns to the list. The list is kept for the browser tab (sessionStorage), so a refresh keeps it.
// Appended inside the demo scope by build-live.mjs: var/function only.
var CNAV_KEY = 'myside-cnav';
var CNAV = (function () { try { const v = JSON.parse(sessionStorage.getItem(CNAV_KEY) || 'null'); return v && Array.isArray(v.ids) ? v : null; } catch (_) { return null; } })();
function cnavSave() { try { if (CNAV) sessionStorage.setItem(CNAV_KEY, JSON.stringify(CNAV)); else sessionStorage.removeItem(CNAV_KEY); } catch (_) {} }
function cnavIdOf(el) { return el.dataset.client || el.dataset.lead || ''; }
// the clients of the list the click came from, in screen order (one id once)
function cnavCollect(el) {
  const box = el.closest('tbody, .list, .tgroup, .col, ul, ol') || document.getElementById('view');
  const seen = new Set(), ids = [];
  box.querySelectorAll('[data-client],[data-lead]').forEach((x) => { const id = cnavIdOf(x); if (id && !seen.has(id)) { seen.add(id); ids.push(id); } });
  if (ids.length < 2 && box.id !== 'view') return cnavCollect(document.getElementById('view'));
  return ids;
}
document.addEventListener('click', (e) => {
  const el = e.target && e.target.closest && e.target.closest('[data-client],[data-lead]');
  if (!el) return;
  const view = document.getElementById('view');
  if (!view || !view.contains(el)) {
    // from the drawer (quick card) the list stays as it was; from anywhere else (bell, search...) there is no list
    if (!el.closest('#drawer')) { CNAV = null; cnavSave(); }
    return;
  }
  if (typeof cur === 'function' && cur() === 'client') return;   // a link inside the card itself keeps the list
  const ids = cnavCollect(el);
  const h1 = view.querySelector('.head h1');
  CNAV = ids.length > 1 ? { ids, name: h1 ? h1.textContent.trim() : '' } : null;
  cnavSave();
}, true);
function cnavPos() {
  if (!CNAV || typeof cur !== 'function' || cur() !== 'client') return null;
  const id = clientId(), i = CNAV.ids.indexOf(id);
  return i < 0 ? null : { i, n: CNAV.ids.length, prev: CNAV.ids[i - 1] || '', next: CNAV.ids[i + 1] || '' };
}
function cnavGo(id) {
  if (!id || !S.leads.some((l) => l.id === id)) { toast('הליד הזה כבר לא ברשימה'); return; }
  cLast = id;
  location.replace('#client-' + id);   // the tab stays as it was; back still returns to the list
}
function cnavMount() {
  const top = document.querySelector('#view .cc-top .cc-id');
  if (!top || top.querySelector('.cnav')) return;
  const p = cnavPos();
  if (!p) return;
  const nav = document.createElement('div');
  nav.className = 'cnav';
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', 'מעבר בין לידים' + (CNAV.name ? ' ב' + CNAV.name : ''));
  nav.innerHTML = `<button type="button" class="cnav-b" data-cnav="prev" ${p.prev ? '' : 'disabled'} aria-label="הליד הקודם" title="הליד הקודם (→)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>`
    + `<span class="cnav-n" title="${esc(CNAV.name || '')}">${p.i + 1} מתוך ${p.n}</span>`
    + `<button type="button" class="cnav-b" data-cnav="next" ${p.next ? '' : 'disabled'} aria-label="הליד הבא" title="הליד הבא (←)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>`;
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cnav]'); if (!b || b.disabled) return;
    e.stopPropagation();
    const q = cnavPos(); if (q) cnavGo(b.dataset.cnav === 'next' ? q.next : q.prev);
  });
  top.appendChild(nav);
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector('#drawer.open, dialog[open], .modal.open')) return;
  const p = cnavPos(); if (!p) return;
  const id = e.key === 'ArrowLeft' ? p.next : p.prev;   // RTL: left = forward
  if (!id) return;
  e.preventDefault();
  cnavGo(id);
});
(function () { const _bv = bindView; bindView = function (c) { _bv(c); if (c === 'client') cnavMount(); }; })();
