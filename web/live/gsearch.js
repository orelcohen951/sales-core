/* ---- live: search anything -> client card (Orel 2026-11-24: "בחיפוש שמחפשים כל דבר זה גם יעלה את הכרטיס לקוח", "גם במסך הבית")
   One search for the top bar and the home screen. While typing, a list of matching clients opens under the box:
   name (any order of words), phone in any format (050-123-4567, 0501234567, +972501234567, 972...), email, Fireberry id,
   our lead id, goal, the notes already in the browser, and (server, 0092 lead_search) the full note history.
   Click a row, or Enter when there is exactly one match (or a row is marked with the arrows), and the client card opens.
   Enter with several matches keeps the old behaviour: the clients list filtered by the same search.
   Visibility: only leads this user may see. The pool is the same as the other client pickers (fpPool/trkPool):
   managers everything loaded, everyone else myLeads() (the same rule cur() uses to open a card); the server search runs
   under RLS and is cut to the pool too.
   All top-level names are var/function (appended to the demo script). */
var GS = { t: 0, srvT: 0, seq: 0, inp: null, hits: [], srv: [], sel: -1, q: '' };
function gsPool() { return isMgr() ? S.leads : myLeads(); }   // same rule as cur(): a card opens only for these
function gsDig(s) { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d; }
function gsLow(s) { return String(s || '').toLowerCase().replace(/[״"׳'`]/g, ''); }
// which field matched: [label, text] or null. Every word of the search has to appear somewhere.
function gsWhy(l, q) {
  const qt = gsLow(q).trim(); if (!l || !qt) return null;
  const qd = gsDig(q), onlyDig = /^[\d\s()+\-.]+$/.test(q.trim());
  const F = [['שם', l.name], ['מייל', l.email], ['מזהה Fireberry', l.fb && l.fb.id], ['מזהה', l.id], ['מטרה', l.goal]];
  const notes = Array.isArray(l.notes) ? l.notes : [];
  if (qd.length >= 3) {
    const ph = [l.phone, l.phone2].filter(Boolean);
    for (const p of ph) { const d = gsDig(p); if (d.includes(qd) || (qd.startsWith('0') && qd.length >= 4 && d.includes(qd.slice(1)))) return ['טלפון', p]; }
    if (onlyDig) {   // digits only: an id or a number written in a note
      for (const [k, v] of F) if (v && String(v).replace(/\D/g, '').includes(qd)) return [k, v];
      for (const n of notes) if (n && n.x && gsDig(n.x).includes(qd)) return ['הערה', n.x];
      return null;
    }
  }
  const W = qt.split(/\s+/).filter(Boolean);
  const nm = gsLow(l.name);
  if (W.every((w) => nm.includes(w))) return ['שם', l.name];
  for (const [k, v] of F) { const t = gsLow(v); if (t && W.every((w) => t.includes(w))) return [k, v]; }
  for (const n of notes) { const t = gsLow(n && n.x); if (t && W.every((w) => t.includes(w))) return ['הערה', n.x]; }
  const all = [nm, ...F.slice(1).map(([, v]) => gsLow(v)), gsLow(l.phone)].join(' ');
  if (W.length > 1 && W.every((w) => all.includes(w))) return ['כמה שדות', [l.name, l.email].filter(Boolean).join(' · ')];
  return null;
}
function gsHit(l, q) { return !!gsWhy(l, q); }
function gsFind(q) {
  q = String(q || '').trim(); if (q.length < 2) return { list: [], n: 0 };
  const out = [], qt = gsLow(q);
  for (const l of gsPool()) { if (!l || !l.id) continue; const w = gsWhy(l, q); if (w) out.push([l, w]); }
  const rank = ([l, w]) => { const nm = gsLow(l.name); return w[0] === 'טלפון' ? 0 : nm === qt ? 1 : nm.startsWith(qt) ? 2 : w[0] === 'שם' ? 3 : w[0] === 'הערה' ? 6 : 4; };
  out.sort((a, b) => rank(a) - rank(b) || String(a[0].name || '').localeCompare(String(b[0].name || ''), 'he'));
  return { list: out.slice(0, 8), n: out.length, all: out };
}
function gsStat(l) {
  try { if (typeof ssCur === 'function' && typeof SS !== 'undefined') { const id = ssCur(l), s = SS.concat(typeof SS_CLOSE !== 'undefined' ? SS_CLOSE : []).find((x) => x[0] === id); if (s) return s[1]; } } catch (_) {}
  try { return stg(l.stage).name; } catch (_) { return ''; }
}
function gsMark(text, q) {
  text = String(text || ''); const W = gsLow(q).trim().split(/\s+/).filter((w) => w.length > 1);
  const lt = text.toLowerCase(); let at = -1, len = 0;
  for (const w of W) { const i = lt.indexOf(w); if (i >= 0) { at = i; len = w.length; break; } }
  if (at < 0) return esc(text.length > 90 ? text.slice(0, 90) + '…' : text);
  const a = Math.max(0, at - 35), pre = (a ? '…' : '') + text.slice(a, at), z = text.slice(at + len, at + len + 50) + (at + len + 50 < text.length ? '…' : '');
  return esc(pre) + '<mark>' + esc(text.slice(at, at + len)) + '</mark>' + esc(z);
}
function gsPop() {
  let p = document.getElementById('gsPop');
  if (!p) {
    p = document.createElement('div'); p.id = 'gsPop'; p.className = 'gs-pop'; p.setAttribute('role', 'listbox'); p.hidden = true;
    p.addEventListener('mousedown', (e) => e.preventDefault());   // keep the focus in the box
    p.addEventListener('click', (e) => {
      const r = e.target.closest('[data-gs]'); if (!r) return;
      if (r.dataset.gs === 'all') gsAll(); else gsOpen(r.dataset.gs);
    });
    document.body.appendChild(p);
  }
  return p;
}
function gsPlace() {
  const p = document.getElementById('gsPop'), i = GS.inp; if (!p || !i || p.hidden) return;
  const box = i.closest('.search,.gs-home-box') || i, r = box.getBoundingClientRect(), vw = document.documentElement.clientWidth;
  const w = Math.min(vw - 16, Math.max(r.width, 360));
  p.style.top = Math.round(r.bottom + 6) + 'px';
  p.style.width = Math.round(w) + 'px';
  p.style.left = Math.round(Math.max(8, Math.min(r.right - w, vw - 8 - w))) + 'px';
}
function gsRows() { return GS.hits.concat(GS.srv); }
function gsDraw() {
  const p = gsPop(), q = GS.q;
  if (!GS.inp || q.trim().length < 2) { p.hidden = true; return; }
  const R = gsRows();
  const row = ([l, w], i) => `<button type="button" class="gs-row${i === GS.sel ? ' on' : ''}" role="option" aria-selected="${i === GS.sel}" data-gs="${esc(l.id)}">
      <span class="gs-n"><b>${esc(l.name || 'ללא שם')}</b>${l.phone ? `<small dir="ltr">${esc(l.phone)}</small>` : ''}</span>
      <span class="gs-s">${esc(gsStat(l))}</span>
      ${w[0] !== 'שם' ? `<span class="gs-w"><em>${esc(w[0])}:</em> ${gsMark(w[1], q)}</span>` : ''}</button>`;
  const more = GS.n > GS.hits.length ? `<button type="button" class="gs-all" data-gs="all">כל ${GS.n} התוצאות ברשימת הלקוחות ←</button>` : '';
  const wait = GS.srvBusy ? '<div class="gs-note">מחפש גם בכל ההערות…</div>' : '';
  p.innerHTML = R.length ? R.map(row).join('') + more + wait
    : (GS.srvBusy ? '<div class="gs-note">מחפש…</div>' : '<div class="gs-note">לא נמצא לקוח. אפשר לחפש לפי שם, טלפון, מייל, מזהה Fireberry או מילה מהערה.</div>');
  p.hidden = false; gsPlace();
}
function gsRun(inp) {
  GS.inp = inp; GS.q = inp.value; GS.sel = -1; GS.srv = [];
  const r = gsFind(GS.q); GS.hits = r.list; GS.n = r.n; GS.all = r.all || [];
  clearTimeout(GS.srvT); const seq = ++GS.seq, q = GS.q.trim();
  GS.srvBusy = q.length >= 3 && typeof __LIVE !== 'undefined' && !!__LIVE.leadSearch;
  gsDraw();
  if (!GS.srvBusy) return;
  GS.srvT = setTimeout(() => {
    __LIVE.leadSearch(q).then((rows) => {
      if (seq !== GS.seq) return;
      const pool = new Map(gsPool().map((l) => [l.id, l])), have = new Set(GS.all.map(([l]) => l.id));
      GS.srv = rows.filter((x) => Array.isArray(x) && pool.has(x[0]) && !have.has(x[0])).slice(0, 8).map((x) => [pool.get(x[0]), ['הערה', x[1] || '']]);
      GS.n += GS.srv.length;
    }).catch(() => {}).finally(() => { if (seq !== GS.seq) return; GS.srvBusy = false; gsDraw(); });
  }, 350);
}
function gsClose() { const p = document.getElementById('gsPop'); if (p) p.hidden = true; GS.sel = -1; ++GS.seq; GS.srvBusy = false; clearTimeout(GS.srvT); }
function gsOpen(id) {
  if (!id) return; const i = GS.inp; gsClose();
  if (i) { i.value = ''; i.blur(); }
  GS.q = ''; location.hash = '#client-' + id;
}
// several matches: the clients list with the same search (the old top-bar behaviour)
function gsAll() {
  const q = GS.inp ? GS.inp.value : GS.q; gsClose();
  leadFilter = { stage: 'all', source: 'all', q };
  const tq = document.getElementById('q'); if (tq && GS.inp !== tq) tq.value = q;
  if (cur() !== 'leads') location.hash = 'leads'; else rerender();
}
function gsKey(e) {
  const inp = e.target, R = gsRows(), p = document.getElementById('gsPop'), open = p && !p.hidden;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!R.length) return; e.preventDefault(); if (!open) gsRun(inp);
    GS.sel = e.key === 'ArrowDown' ? (GS.sel + 1) % R.length : (GS.sel <= 0 ? R.length - 1 : GS.sel - 1); gsDraw();
    const on = gsPop().querySelector('.gs-row.on'); if (on) on.scrollIntoView({ block: 'nearest' }); return;
  }
  if (e.key === 'Escape') { if (open) { e.stopPropagation(); gsClose(); } return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (inp.value.trim().length < 2) return;
  if (GS.q !== inp.value) gsRun(inp);
  const Rr = gsRows();
  if (GS.sel >= 0 && Rr[GS.sel]) return gsOpen(Rr[GS.sel][0].id);
  if (GS.n === 1 && Rr.length === 1) return gsOpen(Rr[0][0].id);
  if (GS.n > 1) return gsAll();
}
function gsBind(inp) {
  if (!inp || inp.dataset.gsOn) return; inp.dataset.gsOn = '1';
  inp.setAttribute('autocomplete', 'off'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-controls', 'gsPop');
  inp.addEventListener('input', () => { clearTimeout(GS.t); GS.t = setTimeout(() => gsRun(inp), 90); });
  inp.addEventListener('keydown', gsKey);
  inp.addEventListener('focus', () => { if (inp.value.trim().length >= 2) gsRun(inp); });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp && GS.inp === inp) gsClose(); }, 150));
}
// the search card at the top of the home screen (managers and team alike)
function gsHome(c) {
  if (c !== 'home' && !(typeof navFirst === 'function' && c === navFirst())) return;   // the first screen after login
  if (ME && (ME.role === 'field' || ME.role === 'collect')) return;   // Mark has no client list to search (y2.js)
  const V = document.getElementById('view'); if (!V || V.querySelector('.gs-home')) return;
  const d = document.createElement('div'); d.className = 'card gs-home fade-in';
  d.innerHTML = `<label class="gs-home-box" for="gsHomeQ"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="gsHomeQ" type="search" dir="rtl" enterkeyhint="search" spellcheck="false" placeholder="חיפוש לקוח: שם, טלפון, מייל, מזהה Fireberry או מילה מהערה"></label>`;
  const h = V.querySelector('.head'); if (h && h.parentNode === V) h.after(d); else V.prepend(d);
  gsBind(d.querySelector('input'));
}
window.addEventListener('resize', gsPlace);
window.addEventListener('scroll', gsPlace, true);
window.addEventListener('hashchange', gsClose);
