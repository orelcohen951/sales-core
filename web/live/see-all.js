/* ---- live: every client card for the whole team, read only (Orel 2026-11-29: "שכולם יוכלו לראות את הלידים של כולם
   בכרטיסי לקוח", card "כולם רואים את כולם"). Lists stay "mine" (RLS unchanged, nobody loads 12k leads).
   The search (gsearch.js) also asks the server (0157 lead_find) for clients that are not this person's; they show with
   "לקוח של <name>". Opening one fetches the whole client (lead_view, written to audit_log), puts it in S.leads with _ext,
   and the card opens read only: a banner, no saving (live.js push skips _ext), inputs and action buttons off, card tabs on.
   Leaving the card drops the borrowed client again. Managers see everything already, so none of this runs for them.
   All top-level names are var/function (appended to the demo script). */
var SA = { seq: 0, rows: [], busy: false };
function saOn() { return typeof ME !== 'undefined' && ME && !isMgr() && ME.role !== 'field' && ME.role !== 'collect' && typeof __LIVE !== 'undefined' && !!__LIVE.leadFind; }
// 0169 (Orel 30/11 "תפתח לתמרה גישה לשנות הכל"): Tamara's borrowed cards are not read only. live.js saves them key by key
// (lead_save_ext); a task she gives herself there makes the client one of hers (data.tw). The server decides who may.
function saEdit() { return saOn() && !!(__LIVE.canEditAll && __LIVE.canEditAll()); }
function saWho(id) { const u = (typeof USERS !== 'undefined' ? USERS : []).find((x) => x.id === id); return u ? u.name : ''; }
function saOwner(l) { return [saWho(l.rep), saWho(l.coord)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || 'מנהל המערכת'; }
var saRun0 = gsRun, saRows0 = gsRows, saOpen0 = gsOpen, saClose0 = gsClose;
gsRows = function () { return saRows0().concat(SA.rows); };
gsRun = function (inp) {
  SA.rows = []; saRun0(inp);
  if (!saOn()) return;
  const q = GS.q.trim(), seq = ++SA.seq; if (q.length < 2) return;
  setTimeout(() => {
    if (seq !== SA.seq) return;
    __LIVE.leadFind(q).then((rows) => {
      if (seq !== SA.seq || GS.q.trim() !== q) return;
      const have = new Set(gsPool().map((l) => l.id)); GS.hits.concat(GS.srv).forEach(([l]) => have.add(l.id));
      SA.rows = rows.filter((x) => Array.isArray(x) && x[0] && !have.has(x[0])).slice(0, 8)
        .map((x) => { const l = { id: x[0], name: x[1] || '', phone: x[2] || '', stage: x[3] || 'new', rep: x[4], coord: x[5], _ext: 1 }; return [l, ['לקוח של', saOwner(l)]]; });
      if (SA.rows.length) { GS.n += SA.rows.length; gsDraw(); }
    }).catch(() => {});
  }, 300);
};
gsClose = function () { ++SA.seq; saClose0(); };
gsOpen = function (id) {
  if (!id) return;
  if (!saOn() || S.leads.some((l) => l.id === id)) return saOpen0(id);
  const i = GS.inp; gsClose(); if (i) { i.value = ''; i.blur(); } GS.q = '';
  toast('פותח את הכרטיס…');
  __LIVE.leadView(id).then((l) => {
    if (!l) { toast('הלקוח לא נמצא'); return; }
    saDrop(id); S.leads.push(l); location.hash = '#client-' + id;
  }).catch(() => toast('לא הצלחתי לפתוח את הכרטיס'));
};
// drop borrowed clients that are not on the screen any more
function saDrop(keep) {
  if (!S || !Array.isArray(S.leads)) return;
  const open = keep || ((/^#(client|deal)-/.test(location.hash)) ? clientId() : '');
  for (let k = S.leads.length - 1; k >= 0; k--) {
    const l = S.leads[k]; if (!l || !l._ext || l.id === open) continue;
    if (__LIVE.extDirty && __LIVE.extDirty(l)) { if (typeof save === 'function') save(); setTimeout(saDrop, 3000); continue; }   // not saved yet: keep it until it is
    S.leads.splice(k, 1);
  }
}
function saExtNow() { if (!/^#(client|deal)-/.test(location.hash)) return null; const id = clientId(); return S.leads.find((l) => l && l._ext && l.id === id) || null; }
// after each render: banner + read only on a borrowed card
// a screen that redraws by itself while someone types in the home search box (e.g. the dashboard when the supplier
// data arrives) used to drop the box and its list: put the text and the focus back into the new box
function saKeep() {
  try {
    const old = GS.inp; if (!old || old.isConnected || old.id !== 'gsHomeQ' || !GS.q) return;
    const nu = document.getElementById('gsHomeQ'); if (!nu) return;
    nu.value = GS.q; GS.inp = nu; nu.focus(); try { nu.setSelectionRange(GS.q.length, GS.q.length); } catch (_) {}
    gsDraw();
  } catch (_) {}
}
function saMark() {
  saKeep();
  const l = saExtNow(), ed = !!l && saEdit(); document.body.classList.toggle('sa-ro', !!l && !ed);
  if (!l) return;
  const V = document.getElementById('view'); if (!V || V.querySelector('.sa-banner')) return;
  const b = document.createElement('div'); b.className = 'sa-banner' + (ed ? ' sa-ed' : ''); b.setAttribute('role', 'status');
  b.innerHTML = ed ? `<b>הלקוח של ${esc(saOwner(l))}</b> · יש לך הרשאה לשנות אותו: סטטוס, פגישות, משימות. השינויים נשמרים.`
    : `<b>צפייה בלבד</b> · הלקוח של ${esc(saOwner(l))}. אפשר לראות הכל ולשנות את השם (✎). שאר השינויים: רק הנציג שלו או מנהל.`;
  V.prepend(b);
}
window.addEventListener('hashchange', () => { saDrop(); });
// 0169: a meeting in the calendar on a client that is not loaded here: Tamara gets the client (lead_view), so the
// meeting window shows "שינוי מועד" / "ביטול" and "כרטיס לקוח" opens it (editable)
var saCalBusy = {};
window.addEventListener('click', (e) => {   // window: runs before meet-detail.js's document handler
  const t = e.target.closest && e.target.closest('[data-x="calev"]'); if (!t || !saEdit()) return;
  const id = String(t.dataset.e || ''); if (!id || id.startsWith('imt') || typeof evs !== 'function') return;
  const ev = evs().find((q) => q.id === id); if (!ev || ev.k !== 'meet' || !ev.lid || S.leads.some((l) => l.id === ev.lid) || saCalBusy[ev.lid]) return;
  saCalBusy[ev.lid] = 1;
  __LIVE.leadView(ev.lid).then((l) => {
    if (!l || S.leads.some((x) => x.id === l.id)) return;
    S.leads.push(l);
    if (typeof mtdS === 'function' && mtdS().ev && mtdS().lid === l.id) mtdDraw();
  }).catch(() => {}).finally(() => { delete saCalBusy[ev.lid]; });
}, true);
// any change on a borrowed card is not kept: say so once instead of silently losing it
document.addEventListener('change', (e) => { if (document.body.classList.contains('sa-ro') && e.target.closest('#view') && !e.target.closest('[data-lrn]')) toast('צפייה בלבד: השינוי לא נשמר'); }, true);
// read-only peek for the e2e hook (live/test/see-all.cjs): which borrowed clients are loaded
window.__saDbg = function () { return { n: S.leads.length, ext: S.leads.filter((l) => l && l._ext).map((l) => l.id), mine: myLeads().map((l) => l.id) }; };
