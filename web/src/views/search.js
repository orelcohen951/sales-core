// Global search: anyone can FIND any client; opening a card that isn't yours is allowed by setting and audited.
import { h, clear, toast, errMsg } from '../ui.js';
import { app, stage, go } from '../app.js';

export function searchBox() {
  const list = h('div', { class: 'search-list', role: 'listbox', hidden: true });
  let timer, last = '';
  const box = h('input', { type: 'search', placeholder: 'חיפוש לפי שם או טלפון…', 'aria-label': 'חיפוש לקוח', oninput: e => {
    clearTimeout(timer); const q = e.target.value.trim();
    if (q.length < 2) { list.hidden = true; return; }
    timer = setTimeout(async () => {
      last = q;
      try {
        const rows = await app.api.search(q);
        if (q !== last) return;
        clear(list, rows.length ? rows.map(r => h('button', { class: 'search-row', role: 'option', onclick: async () => {
          list.hidden = true; box.value = '';
          try { if (await app.api.openLead(r.id)) go('#/lead/' + r.id); else toast('אין הרשאה לפתוח את הכרטיס', 'err'); } catch (er) { toast(errMsg(er), 'err'); }
        } }, h('b', null, r.full_name), h('span', { dir: 'ltr' }, r.phone_tail ? '…' + r.phone_tail : ''),
          h('span', null, stage(r.stage)?.label || r.stage), h('small', null, r.owner_name || ''))) : h('div', { class: 'muted pad' }, 'לא נמצא'));
        list.hidden = false;
      } catch (er) { toast(errMsg(er), 'err'); }
    }, 250);
  }, onkeydown: e => { if (e.key === 'Escape') { list.hidden = true; e.target.blur(); } } });
  document.addEventListener('click', e => { if (!wrap.contains(e.target)) list.hidden = true; });
  const wrap = h('div', { class: 'search' }, box, list);
  return wrap;
}
