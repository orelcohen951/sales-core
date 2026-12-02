/* ---- live: change the client's name from the client card (Orel 2026-12-01: "תעשה בבקשה שכולם יוכלו לשנות את השם של הלקוח").
   A small ✎ next to the name in the card header opens a box in place: type, ✓ (or Enter) saves, ✕ (or Esc) cancels.
   Everyone on the team, on every client they can open (also a client of someone else opened from the search),
   except a manager "viewing as" someone. Mark and Nona: only their own clients. The server decides (0185 lead_rename),
   writes the change to the audit log, and keeps the name if the Fireberry sync sends the old one again.
   Only the name changes. Fireberry is not written. All top-level names are var/function (appended to the demo script). */
var LRN = { id: '', busy: false };
function lrnOn(l) {
  if (!l || typeof __LIVE === 'undefined' || !__LIVE.leadRename || __LIVE.viewAs) return false;
  if (!l._ext) return true;                                  // own client (or a manager): the server lets them
  return typeof saOn === 'function' && saOn();               // someone else's client opened from the search
}
function lrnBtn(l) {
  if (!lrnOn(l)) return '';
  return `<button type="button" class="lrn-b" data-lrn="open" data-id="${esc(l.id)}" title="שינוי השם של הלקוח" aria-label="שינוי השם של הלקוח">✎</button>`;
}
function lrnHead(l) {   // the <h1> in the card header: the name, or the edit box while it is open
  if (typeof LRN !== 'undefined' && LRN && LRN.id === l.id && lrnOn(l)) {
    return `<div class="lrn"><input type="text" dir="rtl" maxlength="80" class="lrn-in" data-lrn="in" data-id="${esc(l.id)}" value="${esc(l.name || '')}" aria-label="השם החדש של הלקוח">`
      + `<button type="button" class="lrn-ok" data-lrn="ok" data-id="${esc(l.id)}" title="שמירה" aria-label="שמירה">✓</button>`
      + `<button type="button" class="lrn-no" data-lrn="no" title="ביטול" aria-label="ביטול">✕</button></div>`;
  }
  return `<h1>${esc(l.name)}${lrnBtn(l)}</h1>`;
}
function lrnClose() { LRN.id = ''; if (typeof render === 'function') render(); }
async function lrnSave(id) {
  if (LRN.busy) return;
  const inp = document.querySelector(`input[data-lrn="in"][data-id="${CSS.escape(id)}"]`); if (!inp) return;
  const nm = inp.value.replace(/\s+/g, ' ').trim(), l = S.leads.find((x) => x.id === id); if (!l) return lrnClose();
  if (nm === String(l.name || '').trim()) return lrnClose();
  if (nm.length < 2) { toast('השם קצר מדי'); inp.focus(); return; }
  LRN.busy = true; inp.disabled = true;
  try {
    const r = await __LIVE.leadRename(id, nm);
    l.name = (r && r.name) || nm;
    LRN.id = ''; render(); toast('השם עודכן ל-' + l.name);
  } catch (e) {
    inp.disabled = false; inp.focus();
    toast(/forbidden/.test(String(e && e.message)) ? 'אין לך הרשאה לשנות את השם של הלקוח הזה' : 'השם לא נשמר. נסו שוב');
  } finally { LRN.busy = false; }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-lrn]'); if (!b || b.dataset.lrn === 'in') return;
  e.preventDefault(); e.stopPropagation();
  if (b.dataset.lrn === 'open') {
    LRN.id = b.dataset.id; render();
    const i = document.querySelector('input[data-lrn="in"]'); if (i) { i.focus(); i.select(); }
  } else if (b.dataset.lrn === 'ok') lrnSave(b.dataset.id);
  else lrnClose();
}, true);
document.addEventListener('keydown', (e) => {
  const i = e.target.closest && e.target.closest('input[data-lrn="in"]'); if (!i) return;
  if (e.key === 'Enter') { e.preventDefault(); lrnSave(i.dataset.id); }
  else if (e.key === 'Escape') { e.preventDefault(); lrnClose(); }
}, true);
// leaving the card closes the box
window.addEventListener('hashchange', () => { LRN.id = ''; });
