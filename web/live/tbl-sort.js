/* ---- sort any list table by clicking its column header (Orel 2026-11-23) ----
   Click a header: A→Z / small→big. Click again: reverse. Third click: back to the screen's own order.
   Text columns with repeating values (מקור, סטטוס, מתאמת, יועץ...) are shown in groups with a title row + count.
   Works on every table that has a <thead>; the choice is kept per table while the screen re-draws (e.g. the 30-second refresh).
   A cell can give its own sort value with data-sort="..." (dates, money). Opt out: <table data-nosort> / <th data-nosort>. */
(function () {
  const ST = new Map();                       // table signature -> {c: column index, d: 1 | -1}
  const EMPTY = /^(—|-|–|אין|\s*)$/;
  const SKIP = 'fpp-t,fpp-kv,tiers';
  const coll = new Intl.Collator('he', { numeric: true, sensitivity: 'base' });
  const heads = (t) => [...(t.tHead ? t.tHead.rows[t.tHead.rows.length - 1].cells : [])];
  const sig = (t) => {
    const v = document.querySelector('#view .head h1');
    return (v ? v.textContent.trim() : '') + '|' + heads(t).map((h) => h.textContent.trim()).join('|');
  };
  const ok = (t) => t.tHead && t.tBodies.length === 1 && !t.hasAttribute('data-nosort') && !SKIP.split(',').some((c) => t.classList.contains(c))
    && !t.tBodies[0].querySelector('input:not([type=checkbox]),select,textarea');
  const sortable = (h) => !h.hasAttribute('data-nosort') && h.textContent.trim() && !(h.colSpan > 1);
  const cols = (t) => heads(t).length;
  // a "group" row: one cell across the whole table (day titles, our own group titles)
  const isGrp = (r) => r.cells.length === 1 && r.cells[0].colSpan > 1;
  const isTotal = (r) => /^\s*(סה["״]כ|סך הכל|סיכום)/.test(r.cells[0] ? r.cells[0].textContent : '');
  const cellOf = (r, c) => { let i = 0; for (const td of r.cells) { if (c < i + td.colSpan) return td; i += td.colSpan; } return null; };
  const txt = (td) => (td ? (td.dataset.sort != null ? td.dataset.sort : td.textContent) : '').replace(/\s+/g, ' ').trim();
  function key(s) {                           // -> [kind, value]  kind 0 = number, 1 = text
    if (EMPTY.test(s)) return null;
    let m = s.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?:\s+(\d{1,2}):(\d{2}))?$/);
    if (m) { let y = +(m[3] || new Date().getFullYear()); if (y < 100) y += 2000; return [0, Date.UTC(y, m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0))]; }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (m) return [0, Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0))];
    m = s.match(/^(\d{1,2}):(\d{2})$/); if (m) return [0, m[1] * 60 + +m[2]];
    if (s === 'היום') return [0, 0]; if (s === 'אתמול') return [0, -1];
    m = s.match(/^לפני (\d+) (ימים|יום|שעות|שעה|דקות|דקה)/); if (m) return [0, -(+m[1]) * (/^י/.test(m[2]) ? 1 : 0.01)];
    const n = s.replace(/[₪%,\s]|\+$/g, '').replace(/^(-?[\d.]+)[KkאM]$/, (x, a) => a * (/[Mמ]/.test(x) ? 1e6 : 1e3));
    if (/^-?\d+(\.\d+)?$/.test(n)) return [0, +n];
    return [1, s];
  }
  function apply(t) {
    const tb = t.tBodies[0], st = ST.get(sig(t));
    tb.querySelectorAll(':scope>tr.ts-grp').forEach((r) => r.remove());
    const rows = [...tb.rows];
    rows.forEach((r, i) => { if (r.dataset.tsI == null) r.dataset.tsI = i; });
    heads(t).forEach((h, i) => { if (!sortable(h)) return;
      h.classList.add('ts-h'); h.tabIndex = 0; h.classList.toggle('ts-on', !!st && st.c === i);
      h.setAttribute('aria-sort', st && st.c === i ? (st.d > 0 ? 'ascending' : 'descending') : 'none');
      h.dataset.tsArrow = st && st.c === i ? (st.d > 0 ? '▲' : '▼') : '⇅'; });
    tb.dataset.tsDone = '1';
    if (!st) { rows.sort((a, b) => a.dataset.tsI - b.dataset.tsI).forEach((r) => { r.classList.remove('ts-hide'); tb.appendChild(r); }); return; }
    const data = [], keep = [];
    rows.forEach((r) => { if (isGrp(r)) { r.classList.add('ts-hide'); keep.push(r); } else if (isTotal(r)) keep.push(r); else data.push(r); });
    if (data.length < 2) return;
    const k = new Map(data.map((r) => [r, key(txt(cellOf(r, st.c)))]));
    data.sort((a, b) => { const x = k.get(a), y = k.get(b);
      if (!x || !y) return x ? -1 : y ? 1 : a.dataset.tsI - b.dataset.tsI;            // empty always last
      if (x[0] !== y[0]) return (x[0] - y[0]) * st.d;
      const c = x[0] ? coll.compare(x[1], y[1]) : x[1] - y[1];
      return c * st.d || a.dataset.tsI - b.dataset.tsI; });
    // group titles for text columns with repeating values
    const vals = data.map((r) => k.get(r)), txtCol = vals.filter((v) => v && v[0] === 1).length >= vals.filter(Boolean).length * 0.8;
    const uniq = new Set(vals.map((v) => (v ? v[1] : ''))).size, grp = txtCol && uniq > 1 && uniq <= Math.max(2, data.length * 0.8);
    const frag = document.createDocumentFragment(), n = cols(t), title = heads(t)[st.c].textContent.trim();
    let last;
    data.forEach((r, i) => {
      const v = vals[i] ? vals[i][1] : '';
      if (grp && (i === 0 || coll.compare(v, last) !== 0)) {
        const cnt = vals.slice(i).findIndex((w, j) => j > 0 && coll.compare(w ? w[1] : '', v) !== 0);
        const g = document.createElement('tr'); g.className = 'ts-grp';
        g.innerHTML = `<td colspan="${n}"><b></b> · <span></span></td>`;
        g.querySelector('b').textContent = v || `בלי ${title}`;
        { const c = cnt < 0 ? vals.length - i : cnt; g.querySelector('span').textContent = c === 1 ? 'שורה אחת' : c + ' שורות'; }
        frag.appendChild(g); last = v;
      }
      r.classList.remove('ts-hide'); frag.appendChild(r);
    });
    keep.forEach((r) => frag.appendChild(r));
    tb.appendChild(frag);
  }
  function wire() {
    document.querySelectorAll('table').forEach((t) => {
      if (!ok(t)) return;
      if (!t.dataset.ts) { t.dataset.ts = '1'; t.tBodies[0].dataset.tsDone = ''; }
      const tb = t.tBodies[0];
      if (!tb.dataset.tsDone || tb.querySelector(':scope>tr:not([data-ts-i]):not(.ts-grp)')) apply(t);
    });
  }
  function click(h) {
    const t = h.closest('table'); if (!t || !ok(t) || !sortable(h)) return;
    const c = heads(t).indexOf(h); if (c < 0) return;
    const s = sig(t), st = ST.get(s);
    if (!st || st.c !== c) ST.set(s, { c, d: 1 }); else if (st.d > 0) st.d = -1; else ST.delete(s);
    apply(t);
  }
  document.addEventListener('click', (e) => { const h = e.target.closest && e.target.closest('thead th.ts-h'); if (h) click(h); });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('thead th.ts-h')) { e.preventDefault(); click(e.target); } });
  // tables are re-drawn as HTML; a new tbody has no tsDone flag, so the saved choice is applied again
  let q = 0; const run = () => { q = 0; wire(); };
  new MutationObserver(() => { if (!q) q = requestAnimationFrame(run); }).observe(document.documentElement, { childList: true, subtree: true });
  run();
})();
