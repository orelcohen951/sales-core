// ---- live: מצב פגישה (appended by build-live.mjs). One header button hides the side menu, the phone's bottom bar,
// search, notifications and the AI button, so a client in a meeting sees only the current screen. The choice is
// remembered on this device; the same button brings everything back.
(function () {
  const KEY = 'myside-meet';
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.5-.6 4.9-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function on() { try { return localStorage.getItem(KEY) === '1'; } catch (_) { return false; } }
  function paint() {
    const m = on(), b = document.getElementById('meetBtn');
    document.body.classList.toggle('meet', m);
    if (m) document.body.classList.remove('nav-open');
    if (!b) return;
    b.innerHTML = (m ? EYE : EYE_OFF) + `<span>${m ? 'הצגת התפריט' : 'מצב פגישה'}</span>`;
    b.setAttribute('aria-pressed', String(m));
    b.title = m ? 'יציאה ממצב פגישה: התפריט, החיפוש וההתראות יחזרו' : 'מצב פגישה: הסתרת התפריט, החיפוש וההתראות מול הלקוח';
    b.setAttribute('aria-label', b.title);
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#meetBtn')) return;
    try { localStorage.setItem(KEY, on() ? '0' : '1'); } catch (_) {}
    paint();
  });
  // the "/" shortcut opens the lead search; keep it closed while a client is watching
  document.addEventListener('keydown', (e) => { if (e.key === '/' && on()) e.stopImmediatePropagation(); }, true);
  paint();
})();
