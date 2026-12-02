// ---- live: "התאמת תצוגה" (Orel 2026-11-29): everyone arranges their OWN screens: hide or move sections of a dashboard,
// hide or move tiles inside a row of tiles, and (trk.js) hide or move the columns of the "לקוחות בליווי" board.
// Only the look of the screen changes, for that user only. No client, status or number is changed or hidden from others.
// Saved per user in user_ui.prefs.layout (my_ui_get / my_ui_set, 0142 + 0154), so it follows the user to every computer
// and phone; a copy in localStorage paints the first screen before the server answers.
// Works on the screen as rendered: after render() the direct children of #view are the sections (a section title h2/h3
// takes the blocks after it with it), and a row of tiles (.grid / .big4 / .k-grid / .trk-tiles) has its tiles as items.
// Each item gets a key from its class + title text without digits, so counts that change do not change the key.
// "צפייה כמו עובד" (view-as) shows the screen exactly as the team member sees it by default, and nothing is saved there.
// Appended inside the demo scope by build-live.mjs: var/function only (the first render may run before these lines).
var LY_ = null;
var LY_SKIP = ['client', 'qedit', 'import', 'paymodel', 'pay', 'onboard', 'trash'];   // the client card and editing forms are not dashboards
// Orel 2026-11-29: Snir gets "everything": also his menu (move / hide / rename items) and renaming of sections and tiles.
// Managers too (to set it up with him). Still his own view only.
function lyFull() { return !!(ME && (ME.id === 'yossi' || (typeof isFullMgr === 'function' && isFullMgr()))); }
function lyVA() { return typeof VA !== 'undefined' && VA && VA.on; }
function lyLK() { return 'myside-ly:' + (ME ? ME.id : ''); }
function lyS() {
  const who = ME ? ME.id : '';
  if (!LY_ || LY_.who !== who) {
    LY_ = { who, p: {}, edit: '', loaded: false, t: 0, keys: {} };
    try { const c = JSON.parse(localStorage.getItem(lyLK()) || 'null'); if (c && typeof c === 'object' && !Array.isArray(c)) LY_.p = c; } catch (_) {}
    if (ME) setTimeout(lyLoad, 0);
  }
  return LY_;
}
function lyLoad() {
  const L = LY_; if (!L || L.loaded || typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.uiGet) return;
  L.loaded = true;
  __LIVE.uiGet().then((p) => {
    if (LY_ !== L || !p || !p.layout || typeof p.layout !== 'object' || Array.isArray(p.layout)) return;
    if (JSON.stringify(p.layout) === JSON.stringify(L.p)) return;
    L.p = p.layout; try { localStorage.setItem(lyLK(), JSON.stringify(L.p)); } catch (_) {}
    if (!L.edit && typeof render === 'function') render();
  }).catch(() => {});
}
function lySave() {
  const L = lyS(); if (lyVA()) return;
  try { localStorage.setItem(lyLK(), JSON.stringify(L.p)); } catch (_) {}
  clearTimeout(L.t);
  L.t = setTimeout(() => { if (typeof __LIVE !== 'undefined' && __LIVE && __LIVE.uiSet && !lyVA()) __LIVE.uiSet('layout', L.p).catch(() => { toast('לא הצלחתי לשמור את התצוגה בשרת. היא נשמרה במכשיר הזה'); }); }, 700);
}
// one scope = one list of items (a screen, a row of tiles inside it, or a board's columns): { hide: [keys], order: [keys] }
function lyGet(scope) {
  if (lyVA()) return { hide: [], order: [], names: {} };
  const v = lyS().p[scope] || {};
  return { hide: Array.isArray(v.hide) ? v.hide.slice() : [], order: Array.isArray(v.order) ? v.order.slice() : [], names: v.names && typeof v.names === 'object' ? Object.assign({}, v.names) : {} };
}
function lyPut(scope, v) {
  const L = lyS();
  const nm = v.names && Object.keys(v.names).length ? v.names : null;
  if ((!v.hide || !v.hide.length) && (!v.order || !v.order.length) && !nm) delete L.p[scope]; else L.p[scope] = Object.assign({ hide: v.hide || [], order: v.order || [] }, nm ? { names: nm } : {});
  lySave();
}
// the keys in the order the user wants: saved order first, any new item stays at its own default place
function lyOrder(keys, L) {
  const known = L.order.filter((k) => keys.includes(k)), out = known.slice();
  keys.forEach((k, i) => { if (!known.includes(k)) out.splice(Math.min(i, out.length), 0, k); });
  return out;
}
function lyMove(scope, keys, k, dir) {
  const L = lyGet(scope), o = lyOrder(keys, L), i = o.indexOf(k), j = i + dir;
  if (i < 0 || j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]]; L.order = o; lyPut(scope, L);
}
function lyToggle(scope, k) { const L = lyGet(scope), i = L.hide.indexOf(k); if (i < 0) L.hide.push(k); else L.hide.splice(i, 1); lyPut(scope, L); }
function lyHidden(scope) { return lyGet(scope).hide.length; }
// ---------- reading the screen
function lyTxt(el) {
  const h = /^H[1-4]$/.test(el.tagName) || el.classList.contains('sec-t') ? el : el.querySelector('h1,h2,h3,h4,summary,.lbl');
  return h ? String(h.textContent || '').replace(/[0-9٠-٩.,:%₪()\[\]·•\-–/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
}
function lyCls(el) { return String(el.className || '').split(/\s+/).filter((c) => c && !['fade-in', 'stagger', 'on', 'open', 'swap', 'ly-ed', 'ly-off', 'ly-hid'].includes(c)).sort().join('.'); }
function lyIsHead(el) { return /^H[23]$/.test(el.tagName) || el.classList.contains('sec-t'); }
function lyKeyed(list) {   // [{els, k0}] -> unique keys
  const seen = {};
  return list.map((it) => { const n = seen[it.k0] = (seen[it.k0] || 0) + 1; return { els: it.els, k: n > 1 ? it.k0 + '#' + n : it.k0, el: it.els[0] }; });
}
function lyBlocks(V) {
  const out = []; let grp = null;
  [...V.children].forEach((el) => {
    if (el.classList.contains('head') || el.classList.contains('ly-bar') || el.id === 'vaBar') return;
    if (lyIsHead(el)) { grp = { els: [el], k0: (el.dataset.ly || 'sec|' + lyTxt(el) || 'sec') }; out.push(grp); return; }
    if (grp) { grp.els.push(el); return; }
    out.push({ els: [el], k0: el.dataset.ly || lyCls(el) + '|' + lyTxt(el) });
  });
  return lyKeyed(out);
}
var LY_GRID = /(^|\s)(grid|big4|big5|k-grid|trk-tiles|trk-cols|y2-tiles|nl-kpis|rv-tiles|es-tiles)(\s|$)/;
function lyTiles(box) {
  const kids = [...box.children].filter((e) => e.nodeType === 1);
  if (kids.length < 2 || kids.length > 12) return [];
  if (kids.some((e) => /^(TABLE|FORM|INPUT|SELECT|TEXTAREA)$/.test(e.tagName))) return [];
  return lyKeyed(kids.map((e) => ({ els: [e], k0: e.dataset.ly || lyTxt(e) || lyCls(e) })));
}
// the title element of an item, and its last text (an icon or a count next to it stays)
function lyTitleEl(el) { return /^H[1-4]$/.test(el.tagName) || el.classList.contains('sec-t') ? el : el.matches && el.matches('a') ? el.querySelector('span') : el.querySelector('h1,h2,h3,h4,summary,.lbl,.trk-col-h b'); }
function lyRename(el, txt) {
  const h = lyTitleEl(el); if (!h || !txt) return;
  const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement && n.parentElement.closest('.ly-tb,.count,.k-n,em') ? NodeFilter.FILTER_REJECT : n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const T = []; while (w.nextNode()) T.push(w.currentNode);
  if (!T.length) { h.append(txt); return; }
  T[0].nodeValue = txt; T.slice(1).forEach((n) => { if (!/^[\s\d().,·:%-]*$/.test(n.nodeValue)) n.nodeValue = ''; });
}
// ---------- applying + the edit tools
function lyTools(scope, k, off, small) {   // built as DOM nodes: a tile can itself be a <button>
  const s = document.createElement('span');
  s.className = 'ly-tb' + (small ? ' ly-sm' : ''); s.dataset.lys = scope; s.dataset.lyk = k;
  s.innerHTML = `<button type="button" data-ly="up" title="להזיז למעלה / קודם">▲</button><button type="button" data-ly="down" title="להזיז למטה / אחר כך">▼</button>${lyFull() ? '<button type="button" data-ly="name" title="לשנות את השם (רק אצלך)">✎</button>' : ''}<button type="button" data-ly="hide" class="${off ? 'off' : ''}">${off ? 'להציג' : 'להסתיר'}</button>`;
  return s;
}
function lyArrange(parent, items, scope, ed) {
  const L = lyGet(scope), keys = items.map((x) => x.k); lyS().keys[scope] = keys;
  const ord = lyOrder(keys, L), by = new Map(items.map((x) => [x.k, x]));
  if (L.order.length) ord.forEach((k) => by.get(k).els.forEach((e) => parent.appendChild(e)));
  let hid = 0;
  items.forEach((it) => {
    const off = L.hide.includes(it.k); if (off) hid++;
    if (L.names[it.k] && lyFull()) lyRename(it.el, L.names[it.k]);
    it.els.forEach((e, i) => {
      e.classList.toggle('ly-hid', off && !ed);
      e.classList.toggle('ly-off', off && ed);
      if (ed && i === 0) { e.classList.add('ly-ed'); e.prepend(lyTools(scope, it.k, off, scope.includes('>'))); }
    });
  });
  return hid;
}
// the side menu (full mode): items of each group move / hide / rename. A hidden item still opens from a link.
function lyNav(ed) {
  const N = document.getElementById('nav'); if (!N) return 0;
  let hid = 0, grp = null; const G = [];
  [...N.children].forEach((e) => { if (e.matches('[data-navgrp]')) { grp = { name: e.dataset.navgrp, btn: e, items: [] }; G.push(grp); } else if (grp && e.matches('a[href]')) grp.items.push(e); });
  G.forEach((g) => {
    if (g.items.length < 1) return;
    const items = lyKeyed(g.items.map((a) => ({ els: [a], k0: a.getAttribute('href').slice(1) })));
    const scope = 'nav>' + g.name, L = lyGet(scope), keys = items.map((x) => x.k); lyS().keys[scope] = keys;
    if (L.order.length) { const by = new Map(items.map((x) => [x.k, x.el])); let ref = g.btn; lyOrder(keys, L).forEach((k) => { const a = by.get(k); ref.after(a); ref = a; }); }
    items.forEach((it) => { const off = L.hide.includes(it.k); if (off) hid++;
      if (L.names[it.k]) lyRename(it.el, L.names[it.k]);
      it.el.classList.toggle('ly-hid', off && !ed); it.el.classList.toggle('ly-off', off && ed);
      if (ed) { it.el.classList.add('ly-ed', 'ly-nav'); it.el.append(lyTools(scope, it.k, off, true)); } });
  });
  return hid;
}
function lyApply(c) {
  try {
    if (!ME || LY_SKIP.includes(c)) return;
    const V = document.getElementById('view'); if (!V) return;
    const S0 = lyS(), ed = S0.edit === c && !lyVA();
    if (S0.edit && S0.edit !== c) S0.edit = '';
    const blocks = lyBlocks(V); if (blocks.length < 2) return;
    let hid = 0;
    blocks.forEach((b) => { b.els.forEach((e) => { const box = [e, ...e.children].find((x) => LY_GRID.test(String(x.className || ''))); if (!box) return;
      const T = lyTiles(box); if (T.length >= 2) hid += lyArrange(box, T, c + '>' + b.k, ed); }); });
    hid += lyArrange(V, blocks, c, ed);
    if (lyFull()) hid += lyNav(ed);
    const head = V.querySelector(':scope > .head');
    if (head && !lyVA()) {
      let acts = head.querySelector(':scope > .acts'); if (!acts) { acts = document.createElement('div'); acts.className = 'acts'; head.appendChild(acts); }
      acts.insertAdjacentHTML('beforeend', `<button type="button" class="btn glass ly-btn${ed ? ' on' : ''}" data-ly="edit" title="להסתיר ולסדר את חלקי המסך הזה, רק אצלך">${ed ? 'סיום עריכה' : 'התאמת תצוגה'}${!ed && hid ? ` <small>(${hid === 1 ? '1 מוסתר' : hid + ' מוסתרים'})</small>` : ''}</button>`);
      if (ed) head.insertAdjacentHTML('afterend', `<div class="card ly-bar"><div><b>עריכת התצוגה שלך</b><small>▲▼ מזיזים חלק או אריח, "להסתיר" מוריד אותו מהמסך.${lyFull() ? ' ✎ משנה שם. גם התפריט בצד נערך כאן.' : ''} זה נשמר רק אצלך, בכל מחשב וטלפון. לקוחות ונתונים לא משתנים, ושאר הצוות רואה את המסך כרגיל.</small></div>
        <div class="acts"><button type="button" class="btn sm glass" data-ly="reset">איפוס המסך הזה</button>${lyFull() ? '<button type="button" class="btn sm glass" data-ly="navreset">איפוס התפריט</button>' : ''}<button type="button" class="btn sm brand" data-ly="edit">סיום</button></div></div>`);
    }
  } catch (e) { try { console.warn('ly', e); } catch (_) {} }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ly]');
  if (!b || b.tagName !== 'BUTTON') {   // while editing, a click on a section or tile does not open it
    if (LY_ && LY_.edit && e.target.closest && e.target.closest('.ly-ed')) { e.preventDefault(); e.stopPropagation(); }
    return; }
  if (!ME) return;
  const S0 = lyS(), c = cur(), x = b.dataset.ly;
  e.preventDefault(); e.stopPropagation();
  if (x === 'edit') { S0.edit = S0.edit === c ? '' : c; render(); return; }
  if (x === 'reset') { Object.keys(S0.p).forEach((k) => { if (k === c || k.startsWith(c + '>')) delete S0.p[k]; }); lySave(); render(); toast('המסך חזר לתצוגה הרגילה'); return; }
  if (x === 'navreset') { Object.keys(S0.p).forEach((k) => { if (k.startsWith('nav>')) delete S0.p[k]; }); lySave(); render(); toast('התפריט חזר לרגיל'); return; }
  if (x === 'nameok') { const f = b.closest('.ly-tb'), i = f && f.querySelector('input'); if (!f || !i) return; const L = lyGet(f.dataset.lys), v = i.value.trim().slice(0, 60);
    if (v) L.names[f.dataset.lyk] = v; else delete L.names[f.dataset.lyk]; lyPut(f.dataset.lys, L); render(); return; }
  const tb = b.closest('.ly-tb'); if (!tb) return;
  const scope = tb.dataset.lys, k = tb.dataset.lyk;
  if (x === 'hide') { lyToggle(scope, k); render(); return; }
  if (x === 'name') { const cur0 = lyGet(scope).names[k] || ''; tb.innerHTML = `<input type="text" dir="rtl" maxlength="60" placeholder="שם חדש (ריק = השם הרגיל)" value="${esc(cur0)}"><button type="button" data-ly="nameok">✓</button>`;
    const i = tb.querySelector('input'); i.focus(); i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); tb.querySelector('[data-ly="nameok"]').click(); } }); i.addEventListener('click', (ev) => ev.stopPropagation()); return; }
  lyMove(scope, S0.keys[scope] || [], k, x === 'up' ? -1 : 1);
  render();
}, true);
