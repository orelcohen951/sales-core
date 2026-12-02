// ---- live: one place for all of a client's notes (appended inside the demo scope by build-live.mjs)
// Lists every note of the lead in the "notes on <client>" card: Fireberry notes (mirrored, read-only), notes the team
// wrote here (with mood / pin), and system actions. Newest first; AI call summaries pinned on top. Nothing is copied or changed: it only reads l.notes
// (full list arrives per lead from the server) and l.cnotes (the card's own notes, shown inside their history line).
var cnFilter = 'notes', cnShowAll = {};
var CN_PAGE = 40, CN_FMT = null;   // CN_FMT: one date formatter for every note (2026-11-29 speed)   // (vars below are read only on clicks / card renders after load; functions are hoisted)
function cnKind(n) { return n.ch === 'fb' ? 'fb' : n.ch === 'ai' ? 'ai' : (/^הערה( של |: )/.test(n.x || '') ? 'team' : 'sys'); }
function cnWhen(n) {
  if (n.ch !== 'fb' && n.at && /^\d{4}-\d\d-\d\dT/.test(n.at)) {
    try {   // same look as Fireberry's dates: dd.mm.yyyy hh:mm, Israel time
      const p = Object.fromEntries((CN_FMT || (CN_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))).formatToParts(new Date(n.at)).map((x) => [x.type, x.value]));
      return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
    } catch (_) {}
  }
  return n.t || '';
}
function cnAllNotes(l) {
  const C = l.cnotes || [], used = new Set();
  // a card note is also written to the history as "הערה של <by> (<mood>): <text>"; show it once, with its mood / pin
  const rows = (l.notes || []).map((n) => {
    const r = { n, kind: cnKind(n), text: n.x || '', when: cnWhen(n) };
    if (r.kind === 'team' && r.text.startsWith('הערה: ')) r.text = r.text.slice(6);   // a note written in the side panel
    if (r.kind === 'ai') {   // written by our AI from the call's transcript (call-ai): who was on the call + the summary
      const u = (typeof USERS !== 'undefined' ? USERS : []).find((x) => x.id === n.p);
      r.by = u ? 'שיחה עם ' + u.name : 'שיחה';
      r.text = r.text.replace(/^סיכום AI של שיחה: /, '');
    }
    if (r.kind === 'team') {
      const i = C.findIndex((c, k) => !used.has(k) && n.x === `הערה של ${c.by}${c.mood ? ' (' + moodTxt(c.mood) + ')' : ''}: ${c.text}`);
      if (i >= 0) { used.add(i); Object.assign(r, { by: C[i].by, mood: C[i].mood, key: C[i].key, text: C[i].text, c: C[i] }); }
    }
    return r;
  });
  C.forEach((c, k) => { if (!used.has(k)) rows.push({ kind: 'team', by: c.by, mood: c.mood, key: c.key, text: c.text, when: c.at || '', c }); });
  rows.reverse();   // newest first; the AI call summaries stay pinned on top (Orel, 2026-11-17), newest of them first
  return rows.filter((r) => r.kind === 'ai').concat(rows.filter((r) => r.kind !== 'ai'));
}
function cnHist(l) {
  const all = cnAllNotes(l);
  const cnt = { notes: all.filter((r) => r.kind !== 'sys').length, sys: all.filter((r) => r.kind === 'sys').length, all: all.length };
  const rows = all.filter((r) => (cnFilter || 'notes') === 'all' || (cnFilter === 'sys' ? r.kind === 'sys' : r.kind !== 'sys'));
  const shown = (cnShowAll || {})[l.id] ? rows : rows.slice(0, 40);
  const loading = l._nP && !l._nAll;
  const tag = { fb: 'Fireberry', team: 'צוות', sys: 'מערכת', ai: 'סיכום AI' };
  const seg = [['notes', 'הערות'], ['sys', 'פעולות במערכת'], ['all', 'הכל']]
    .map(([k, n]) => `<button type="button" data-cnf="${k}" data-id="${l.id}" class="${(cnFilter || 'notes') === k ? 'on' : ''}">${n} · ${cnt[k]}</button>`).join('');
  return `<div id="cnHist" data-id="${esc(l.id)}" class="cn-list">
    <div class="cn-row" style="margin:0"><span class="lbl-s">כל ההערות על הלקוח${loading ? ' · טוען את כל ההיסטוריה…' : ''}</span><div class="moods">${seg}</div></div>
    ${shown.map((r) => `<div class="cn-i ${r.key || r.kind === 'ai' ? 'key' : ''}"><div class="cn-h">${r.by ? `<b>${esc(r.by)}</b>` : ''}<span class="chip" style="font-size:11px;padding:1px 8px">${tag[r.kind]}</span>${r.mood ? `<span>${moodTxt(r.mood)}</span>` : ''}${r.key ? '<span>📌 דגש</span>' : r.kind === 'ai' ? '<span>📌 מוצמד למעלה</span>' : ''}<small>${esc(r.when)}</small>${typeof mdNoteBtn === 'function' ? mdNoteBtn(l, r) : ''}</div><p>${esc(r.text)}</p></div>`).join('')
      || `<div class="empty" style="padding:12px">${loading ? 'טוען…' : 'אין עדיין הערות'}</div>`}
    ${rows.length > shown.length ? `<button type="button" class="btn ghost" data-cnmore="${esc(l.id)}">להציג את כל ${rows.length} ההערות</button>` : ''}
  </div>`;
}
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-cnf]'), m = e.target.closest('[data-cnmore]');
  if (!f && !m) return;
  const id = (f || m).dataset[f ? 'id' : 'cnmore'], l = S.leads.find((x) => x.id === id), h = document.getElementById('cnHist');
  if (!l || !h) return;
  if (f) cnFilter = f.dataset.cnf; else cnShowAll[id] = true;
  h.outerHTML = cnHist(l);
});
function cnCount(l) { return cnAllNotes(l).filter((r) => r.kind !== 'sys').length; }
