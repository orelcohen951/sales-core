/* ---- live: managers delete data (Orel 2026-11-22: "שמנהלים יכולים למחוק כל דבר במערכת, אבל לקבל אישור לפני.
   חוץ מהעמודות. אני מתכוון רק לדאטה"). Appended inside the demo scope by build-live.mjs.
   Who: managers only (Orel, Or). Tohar (office manager) and the team see no delete buttons, and the server refuses them
   anyway (0059, private.is_manager()).
   What: a client / lead (card header), a note (notes card), a task (any task row), the meeting (card header), an agreement
   (agreements lists). Data only: no field, column or screen can be removed.
   Every delete asks first, goes to the recycle bin (סל מחזור, menu → מערכת) and can be restored from there.
   Fireberry is never written to; what was deleted here does not come back with the next sync. */
const mdCan = () => typeof __LIVE !== 'undefined' && !!__LIVE.canDelete && __LIVE.canDelete() && typeof isFullMgr === 'function' && isFullMgr();
const MD_KIND = { merge: 'מיזוג', lead: 'לקוח / ליד', note: 'הערה', task: 'משימה', meet: 'פגישה', contract: 'הסכם' };
const MD_DONE = { lead: 'הלקוח נמחק', note: 'ההערה נמחקה', task: 'המשימה נמחקה', meet: 'הפגישה נמחקה', contract: 'ההסכם נמחק' };
const MD_BACK = { merge: 'המיזוג בוטל: שני הכרטיסים חזרו', lead: 'הלקוח שוחזר', note: 'ההערה שוחזרה', task: 'המשימה שוחזרה', meet: 'הפגישה שוחזרה', contract: 'ההסכם שוחזר' };
function mdBtn(kind, lead, key, title) {
  if (!mdCan()) return '';
  return `<button type="button" class="md-x" data-mdk="${kind}" data-id="${esc(lead)}" data-key="${esc(key || '')}" title="${esc(title || 'מחיקה')}" aria-label="${esc(title || 'מחיקה')}">🗑</button>`;
}
function mdLeadBtn(l) {
  if (!mdCan()) return typeof drqBtn === 'function' ? drqBtn(l) : '';   // the team: a delete request that goes to Orel (0160, del-req.js)
  return `<button type="button" class="cc-a md-lead" data-mdk="lead" data-id="${esc(l.id)}" title="מחיקת הלקוח מהמערכת (אפשר לשחזר מסל המחזור)">🗑<span>מחיקה</span></button>`;
}
// notes card rows (notes-card.js): a row that comes from a stored note can be deleted; a team note goes with its card copy
const MD_ROWS = new Map(); let mdSeq = 0;
function mdNoteBtn(l, r) {
  if (!mdCan() || !r || !(r.n || r.c)) return '';
  const k = 'n' + (++mdSeq); MD_ROWS.set(k, { l, n: r.n || null, c: r.c || null });
  if (MD_ROWS.size > 3000) MD_ROWS.delete(MD_ROWS.keys().next().value);
  return mdBtn('note', l.id, k, 'מחיקת ההערה');
}
// agreements rows (esign.js / demo): the button sits at the end of the row
function contractRow(l, c, withName) {
  const h = contractRowEs(l, c, withName);
  return mdCan() && c && c.id ? h.replace(/<\/div>\s*$/, mdBtn('contract', l.id, c.id, 'מחיקת ההסכם') + '</div>') : h;
}
// task rows (demo leadTasksBlock and the tasks screen): added after each render; the main "next step" is the lead's own field
function mdDecorate() {
  if (!mdCan()) return;
  document.querySelectorAll('.task .chk[data-x="tdone"][data-id][data-t]').forEach((b) => {
    const row = b.closest('.task'), t = b.dataset.t;
    if (!row || row.querySelector('.md-x') || !t || t === 'main' || t === 'undefined') return;
    const l = S.leads.find((x) => x.id === b.dataset.id);
    if (!l || !(l.tasks || []).some((x) => String(x.id) === t)) return;
    row.insertAdjacentHTML('beforeend', mdBtn('task', l.id, t, 'מחיקת המשימה'));
  });
}
let mdRaf = 0;
new MutationObserver(() => { if (!mdRaf) mdRaf = requestAnimationFrame(() => { mdRaf = 0; mdDecorate(); }); })
  .observe(document.body, { childList: true, subtree: true });

// ---- the confirmation step
function mdConfirm(title, body, okTxt) {
  return new Promise((res) => {
    const w = document.createElement('div');
    w.className = 'md-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = `<div class="md-box"><h3>${esc(title)}</h3><p>${body}</p><small>אפשר לשחזר מ"סל מחזור" (בתפריט, תחת מערכת). שום דבר לא נמחק ב-Fireberry.</small>
      <div class="md-acts"><button type="button" class="btn sm glass" data-md="no">ביטול</button><button type="button" class="btn sm md-ok" data-md="yes">${esc(okTxt || 'כן, למחוק')}</button></div></div>`;
    const done = (v) => { w.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    w.addEventListener('click', (e) => { const b = e.target.closest('[data-md]'); if (b) done(b.dataset.md === 'yes'); else if (e.target === w) done(false); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(w);
    w.querySelector('[data-md="no"]').focus();
  });
}
const mdErr = (e) => { const m = String((e && e.message) || e || ''); return /forbidden|42501/.test(m) ? 'רק מנהל יכול למחוק' : /not_found/.test(m) ? 'זה כבר לא קיים (אולי נמחק כבר)' : /lead_gone/.test(m) ? 'הלקוח עצמו נמחק. קודם משחזרים את הלקוח' : /exists/.test(m) ? 'הלקוח כבר קיים במערכת' : 'המחיקה לא הצליחה. נסו שוב'; };
// the browser's copy of the lead now matches the server's (what was deleted / restored)
function mdApply(l, data) {   // data = the server's lead (full note history), already brought to today
  if (!l || !data) return;
  Object.keys(l).forEach((k) => { if (!(k in data)) delete l[k]; });
  Object.assign(l, data);
  __LIVE.leadSynced(l);
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mdk]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  if (!mdCan() || b.disabled) return;
  const kind = b.dataset.mdk, l = S.leads.find((x) => x.id === b.dataset.id); if (!l) return;
  const nm = esc(l.name || 'ללא שם');
  let q, key = b.dataset.key || null, item = null, extra = null;
  if (kind === 'lead') q = [`למחוק את ${nm}?`, `הלקוח ייעלם מכל המסכים, כולל ההערות, המשימות, הפגישה וההסכמים שלו.`];
  if (kind === 'note') { const r = MD_ROWS.get(key); if (!r) return; item = r.n; extra = r.c; key = null; q = ['למחוק את ההערה?', `"${esc(String((item && item.x) || (extra && extra.text) || '').slice(0, 140))}" · ${nm}`]; }
  if (kind === 'task') { const t = (l.tasks || []).find((x) => String(x.id) === key); if (!t) return; q = ['למחוק את המשימה?', `"${esc(t.text || '')}" · ${nm}`]; }
  if (kind === 'meet') q = ['למחוק את הפגישה?', `${esc(typeof meetTxt === 'function' ? meetTxt(l) : '')} · ${nm}`];
  if (kind === 'contract') { const c = (l.contracts || []).find((x) => x.id === key); if (!c) return; q = ['למחוק את ההסכם?', `"${esc(c.title || '')}" · ${nm}${c.pd ? '<br>גם המעקב שלו (נשלח / נפתח / נחתם) יימחק כאן. ההסכם עצמו נשאר ב-PowerDoc.' : ''}`]; }
  if (!q || !(await mdConfirm(q[0], q[1]))) return;
  b.disabled = true;
  try {
    const r = await __LIVE.mgrDelete(kind, l.id, key, item, extra);
    if (kind === 'lead') {
      const i = S.leads.indexOf(l); if (i >= 0) S.leads.splice(i, 1);
      if (typeof closeDrawer === 'function') closeDrawer();
      if (location.hash.includes(l.id)) location.hash = 'leads'; else render();
    } else { mdApply(l, r && r.data); render(); }
    toast(`${MD_DONE[kind]} · אפשר לשחזר מסל המחזור`);
  } catch (er) { b.disabled = false; toast(mdErr(er)); }
}, true);

// ---- סל מחזור: what managers deleted, newest first, with "שחזור"
const MDT = { rows: null, busy: false, err: '' };
function mdtLoad() {
  if (MDT.busy) return; MDT.busy = true;
  __LIVE.mgrTrash().then((r) => { MDT.rows = r; MDT.err = ''; }, (e) => { MDT.err = mdErr(e); MDT.rows = MDT.rows || []; })
    .finally(() => { MDT.busy = false; if (cur() === 'trash') render(); });
}
const mdWhen = (iso) => { try { return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ''); } catch (_) { return ''; } };
function vTrash() {
  if (!mdCan()) return `<div class="empty">המסך הזה למנהלים בלבד</div>`;
  if (!MDT.rows) { mdtLoad(); return `<div class="empty">טוען את סל המחזור…</div>`; }
  const R = MDT.rows, live = R.filter((r) => !r.restored_at);
  const rows = R.map((r) => `<div class="md-row ${r.restored_at ? 'back' : ''}"><span class="chip">${MD_KIND[r.kind] || r.kind}</span><div class="md-t"><b>${esc(r.label || r.lead_id)}</b><small>${r.kind === 'merge' ? 'מוזג' : 'נמחק'} ${esc(mdWhen(r.deleted_at))}${r.deleted_by_name ? ' · ע"י ' + esc(r.deleted_by_name) : ''}${r.restored_at ? ' · שוחזר ' + esc(mdWhen(r.restored_at)) : ''}</small></div>${r.restored_at ? '<span class="chip ok">שוחזר</span>' : `<button type="button" class="btn sm glass" data-mdr="${r.id}">שחזור</button>`}</div>`).join('');
  return `<div class="head fade-in"><div><h1>סל מחזור</h1><p class="sub">מה שמנהלים מחקו במערכת. לוחצים "שחזור" והכל חוזר למקום. Fireberry לא משתנה.</p></div></div>
    ${MDT.err ? `<div class="warn-box">${esc(MDT.err)}</div>` : ''}${typeof drqList === 'function' ? drqList() : ''}
    <div class="card fade-in"><div class="card-head"><div><h3>${live.length ? live.length + ' פריטים שאפשר לשחזר' : 'אין פריטים מחוקים'}</h3></div><button type="button" class="btn sm glass" data-mdrefresh="1">רענון</button></div>
    <div class="md-list">${rows || '<div class="empty" style="padding:12px">עוד לא נמחק כלום</div>'}</div></div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-mdrefresh]')) { MDT.rows = null; render(); return; }
  const b = e.target.closest('[data-mdr]'); if (!b || !mdCan() || b.disabled) return;
  const id = +b.dataset.mdr, row = (MDT.rows || []).find((r) => r.id === id); if (!row) return;
  b.disabled = true;
  try {
    const r = await __LIVE.mgrRestore(id);
    const l = S.leads.find((x) => x.id === r.lead);
    if (r.kind === 'merge') {   // 0082: the merged card comes back, the card that stayed gives back what it got
      if (r.data) { if (!l) { S.leads.push(r.data); __LIVE.leadSynced(r.data); } }
      const k = S.leads.find((x) => x.id === r.into); if (k) mdApply(k, r.intoData);
      if (typeof LM !== 'undefined' && LM.map) LM.map.delete(r.lead);
      if (typeof DUP !== 'undefined') DUP.n = -1;
    } else if (r.kind === 'lead') { if (!l && r.data) { S.leads.push(r.data); __LIVE.leadSynced(r.data); } }
    else if (l) mdApply(l, r.data);
    row.restored_at = new Date().toISOString();
    toast(MD_BACK[r.kind] || 'שוחזר');
    render();
  } catch (er) { b.disabled = false; toast(mdErr(er)); }
});
