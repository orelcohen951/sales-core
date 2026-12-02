// "יש גרסה חדשה" (Orel 2026-11-25): after every deploy a tab that was already open keeps running the old code (Tamara could not
// double-book Or for that reason). Every 2 minutes, and when the tab comes back to the front, the page asks /version.json
// (written by build-live.mjs next to index.html) for the build id. If it differs from this page's <meta name="myside-build">,
// a banner at the bottom says so with a "לרענן עכשיו" button. Never reloads by itself, so nothing being typed is lost.
function avMine() { const m = document.querySelector('meta[name="myside-build"]'); return m ? m.content : ''; }
async function avCheck() {
  try {
    if (!avMine() || location.protocol === 'file:' || (document.getElementById('avBar') && !document.hidden)) return;
    const r = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) return;
    const v = String((await r.json()).v || '');
    if (v && v !== avMine()) { if (avSafeReload()) return; avShow(); }
  } catch (_) { /* offline or not on the site: try again later */ }
}
function avShow() {
  if (document.getElementById('avBar')) return;
  const b = document.createElement('div');
  b.id = 'avBar'; b.setAttribute('role', 'status');
  b.style.cssText = 'position:fixed;z-index:9999;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:14px;background:#0a2430;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.25);font:600 14px/1.3 Rubik,system-ui,sans-serif;direction:rtl;max-width:calc(100vw - 32px)';
  b.innerHTML = '<span>יש גרסה חדשה של המערכת</span><button type="button" id="avGo" style="border:0;border-radius:10px;padding:7px 12px;background:#5fcebf;color:#0a2430;font:inherit;cursor:pointer">לרענן עכשיו</button><button type="button" id="avX" aria-label="אחר כך" style="border:0;background:transparent;color:#fff;opacity:.7;font:inherit;cursor:pointer">✕</button>';
  document.body.appendChild(b);
  b.querySelector('#avGo').onclick = () => location.reload();
  b.querySelector('#avX').onclick = () => { b.remove(); setTimeout(avShow, 30 * 60e3); };   // asks again in half an hour
}
// Orel 2026-11-26 (Mor saw Moshe Dvash's questionnaire with a 2-day-old build): a tab that is in the background
// reloads by itself to the new version, but only when nothing can be lost: no recording, nothing typed, no open form.
// A tab in front still gets only the banner.
function avDirty() {
  try { if (typeof MR !== 'undefined' && MR && MR.rec) return true; } catch (_) {}
  try { if (typeof y2Typing === 'function' && typeof Y2 !== 'undefined' && Y2 && y2Typing()) return true; } catch (_) {}   // Mark's property forms (2/12)
  const els = document.querySelectorAll('input, textarea, select');
  for (const el of els) {
    const t = (el.type || '').toLowerCase();
    if (['hidden', 'button', 'submit', 'search', 'file'].includes(t) || el.disabled || el.readOnly) continue;
    if (el.closest && el.closest('.side, .top, header')) continue;   // global search box / menu
    if (t === 'checkbox' || t === 'radio') { if (el.checked !== el.defaultChecked) return true; continue; }
    if (el.tagName === 'SELECT') {   // a select with no "selected" attribute shows its first option: that is not a change
      const o = [...el.options], di = o.findIndex((x) => x.defaultSelected);
      if (el.multiple ? o.some((x) => x.selected !== x.defaultSelected) : o.length && el.selectedIndex !== (di < 0 ? 0 : di)) return true; continue; }
    if (el.value !== el.defaultValue) return true;
  }
  if (document.querySelector('[contenteditable="true"]:focus')) return true;
  return false;
}
function avSafeReload() {
  if (!document.hidden || avDirty()) return false;
  try { if (Date.now() - (+sessionStorage.getItem('myside-av-auto') || 0) < 15 * 60e3) return false; } catch (_) {}   // never a reload loop
  try { sessionStorage.setItem('myside-av-auto', String(Date.now())); } catch (_) {}
  location.reload(); return true;
}
function avStart() {
  setInterval(avCheck, 120e3);
  document.addEventListener('visibilitychange', () => { avCheck(); });   // front: banner; background: safe reload
  setTimeout(avCheck, 15e3);
}
avStart();
