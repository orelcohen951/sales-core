/* ---- live: managers hand leads to the team as "ליד חדש" (Orel 2026-11-22: "תן לי את היכולת כמנהל להעביר להם לידים
   ולהגדיר אותם כליד חדש", for everyone in the team). Appended inside the demo scope by build-live.mjs: var/function only.
   Who: managers only (Orel, Or); the server refuses anyone else (0064, lead_assign).
   Where: one client from the card header ("העברה"); many at once from a checkbox on every row of the client list,
   "לידים חדשים" and "החייאת לידים", then the bar at the bottom.
   What the server does: the person goes in as seller or coordinator (by their role), status "ליד חדש", next step a first
   call today, a note with who handed it over, and a phone push to that person. Fireberry is never written; the hand-over
   stays while Fireberry still shows what it showed then (a change made in Fireberry later wins).
   The person sees it at the top of their dashboard ("לטפל עכשיו" = the leads handed to them, laMine below). */
var LA_SEL = new Set();
var LA_SCREENS = ['leads', 'newleads', 'reactivate'];
function laCan() { return typeof __LIVE !== 'undefined' && !!__LIVE.canAssign && __LIVE.canAssign() && typeof isFullMgr === 'function' && isFullMgr(); }
// Orel 2026-11-26 ("תן להם אופציה גם לשנות מנהל לקוח"): the team changes the client's person too, one client at a time from
// the card, for any client they can open (0139; first 0133 = only their own). Managers: as before.
function laMineL(l) { if (!l || typeof ME === 'undefined' || !ME) return false; const me = [ME.id, ME.alt].filter(Boolean); return me.includes(l.rep) || me.includes(l.coord); }
function laCanOne(l) {
  if (laCan()) return true;
  if (typeof VA !== 'undefined' && VA && VA.on) return false;
  return typeof __LIVE !== 'undefined' && !!__LIVE.leadAssign && !!ME && ME.role !== 'field';   // 0139: any client they can open (Orel 26/11 "לכולם")
}
// the team, coordinators first; Shon appears twice (coordinator / sales), as in the rest of the system
function laPeople() {
  const o = { coord: 0, seller: 1 };
  return USERS.filter((u) => u.role === 'coord' || u.role === 'seller').sort((a, b) => o[a.role] - o[b.role])
    .map((u) => [u.id, u.name, u.role === 'coord' ? 'תיאום פגישות' : 'מכירות']);
}
function laLeadBtn(l, cls) {
  if (!l || !l.id || !laCanOne(l)) return '';
  return `<button type="button" class="${cls || 'cc-a'} la-lead" data-la-one="${esc(l.id)}" title="שינוי מנהל לקוח: העברה לאיש צוות">${ic('users', 18)}<span>${laCan() ? 'העברה' : 'שינוי מנהל לקוח'}</span></button>`;
}
function laHasAsg(l) { return !!(l && l.asg && typeof l.asg === 'object' && l.asg.to); }
function laAsgTxt(l) {
  if (!laHasAsg(l)) return '';
  const a = l.asg, when = a.at ? new Date(a.at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return `הועבר אל ${user(a.to).name}${a.byName ? ' ע"י ' + a.byName : ''}${when ? ' · ' + when : ''}`;
}

// ---- the pick-a-person step
function laPick(ids) {
  return new Promise((res) => {
    const P = laPeople(), one = ids.length === 1 ? S.leads.find((x) => x.id === ids[0]) : null;
    const nowS = new Set(one ? [laHasAsg(one) ? one.asg.to : '', one.rep, one.coord].filter(Boolean) : []);   // who has the client now
    const w = document.createElement('div');
    w.className = 'md-ov la-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = `<div class="md-box la-box"><h3>${one ? 'להעביר את ' + esc(one.name || 'הליד') : 'להעביר ' + ids.length + ' לידים'} אל:</h3>
      <div class="la-people" role="radiogroup">${P.map(([id, nm, r]) => `<label class="la-p${nowS.has(id) ? ' now' : ''}"><input type="radio" name="laTo" value="${id}"><b>${esc(nm)}</b><small>${r}${nowS.has(id) ? ' · אצלו/ה עכשיו' : ''}</small></label>`).join('')}</div>
      <label class="la-fresh"><input type="checkbox" id="laFresh"${laCan() ? ' checked' : ''}> להגדיר כ"ליד חדש" (יופיע אצלו/ה למעלה ב"לטפל עכשיו", עם משימת שיחה להיום)</label>
      <small>נשלחת התראה לטלפון של מי שמקבל. שום דבר לא משתנה ב-Fireberry.</small>
      <div class="md-acts"><button type="button" class="btn sm glass" data-la="no">ביטול</button><button type="button" class="btn sm brand" data-la="yes" disabled>העברה</button></div></div>`;
    const ok = w.querySelector('[data-la="yes"]');
    const done = (v) => { w.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    w.addEventListener('change', () => { ok.disabled = !w.querySelector('input[name="laTo"]:checked'); });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-la]');
      if (b) { if (b.dataset.la === 'yes') { const t = w.querySelector('input[name="laTo"]:checked'); if (t) done({ to: t.value, fresh: w.querySelector('#laFresh').checked }); } else done(null); }
      else if (e.target === w) done(null);
    });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(w);
    (w.querySelector('input[name="laTo"]') || ok).focus();
  });
}
function laErr(e) { const m = String((e && e.message) || e || ''); return /forbidden|42501/.test(m) ? (laCan() ? 'רק מנהל יכול להעביר לידים' : 'אין הרשאה להעביר את הלקוח הזה') : /too_many/.test(m) ? 'עד 500 לידים בכל העברה' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'ההעברה לא נשמרה. נסו שוב.'; }
async function laGo(ids) {
  ids = ids.filter((id) => S.leads.some((x) => x.id === id));
  if (!ids.length || !(laCan() || (ids.length === 1 && laCanOne(S.leads.find((x) => x.id === ids[0]))))) return;
  const p = await laPick(ids); if (!p) return;
  let r;
  try { r = await __LIVE.leadAssign(ids, p.to, p.fresh); } catch (e) { toast(laErr(e)); return; }
  (r.leads || []).forEach((x) => {
    const l = S.leads.find((y) => y.id === x.id); if (!l) return;
    Object.assign(l, x.patch || {});
    if (p.fresh) delete l.ssWhy;
    if (x.note) { l.notes = l.notes || []; l.notes.push(x.note); }
    __LIVE.leadSynced(l);
  });
  ids.forEach((id) => LA_SEL.delete(id));
  toast(r.n === 1 ? `הליד הועבר אל ${user(p.to).name}` : `${r.n} לידים הועברו אל ${user(p.to).name}`);
  render();
  { const dw = document.getElementById('drawer'); if (dw && dw.classList.contains('open') && ids.length === 1 && typeof openLead === 'function') openLead(ids[0]); }
}

// ---- checkboxes on list rows + the bar at the bottom (added after each render, like the delete buttons)
function laRowId(tr) { return tr.dataset.lead || tr.dataset.client || ''; }
function laDecorate() {
  const on = laCan() && LA_SCREENS.includes(cur());
  let bar = document.getElementById('laBar');
  if (!on) { if (bar) bar.remove(); return; }
  document.querySelectorAll('#view .tbl-wrap tbody tr[data-lead], #view .tbl-wrap tbody tr[data-client]').forEach((tr) => {
    const id = laRowId(tr), td = tr.querySelector('td');
    if (!id || !td || td.querySelector('.la-ck')) return;
    td.insertAdjacentHTML('afterbegin', `<label class="la-ck" title="סימון להעברה"><input type="checkbox" data-la-row="${esc(id)}" ${LA_SEL.has(id) ? 'checked' : ''} aria-label="סימון להעברה"></label>`);
  });
  if (!LA_SEL.size) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'laBar'; bar.className = 'la-bar'; document.body.appendChild(bar); }
  const h = `<b>נבחרו ${LA_SEL.size} לידים</b><button type="button" class="btn sm brand" data-la-bulk="go">${ic('users', 15)} העברה לאיש צוות</button><button type="button" class="btn sm glass" data-la-bulk="all">סימון כל המוצגים</button><button type="button" class="btn sm glass" data-la-bulk="clear">ניקוי</button>`;
  if (bar._h !== h) { bar._h = h; bar.innerHTML = h; }
}
let laRaf = 0;
new MutationObserver(() => { if (!laRaf) laRaf = requestAnimationFrame(() => { laRaf = 0; laDecorate(); }); })
  .observe(document.body, { childList: true, subtree: true });
window.addEventListener('hashchange', () => { LA_SEL.clear(); setTimeout(laDecorate, 0); });
// capture: a click on the checkbox must not open the client card (the row itself opens it)
document.addEventListener('click', (e) => {
  const ck = e.target.closest && e.target.closest('.la-ck');
  if (ck) { e.stopPropagation(); return; }
  const one = e.target.closest && e.target.closest('[data-la-one]');
  if (one) { e.preventDefault(); e.stopPropagation(); laGo([one.dataset.laOne]); return; }
  const b = e.target.closest && e.target.closest('[data-la-bulk]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  if (b.dataset.laBulk === 'go') laGo([...LA_SEL]);
  else if (b.dataset.laBulk === 'clear') { LA_SEL.clear(); document.querySelectorAll('[data-la-row]').forEach((x) => { x.checked = false; }); laDecorate(); }
  else { document.querySelectorAll('[data-la-row]').forEach((x) => { x.checked = true; LA_SEL.add(x.dataset.laRow); }); laDecorate(); }
}, true);
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || !t.dataset || !t.dataset.laRow) return;
  if (t.checked) LA_SEL.add(t.dataset.laRow); else LA_SEL.delete(t.dataset.laRow);
  laDecorate();
});

// ---- "לטפל עכשיו" on each person's dashboard: the leads a manager handed to them that are still open
// (ליד חדש / אין מענה / פולואפ). A lead leaves the list once its status moves on (meeting booked, closed...).
function laMineOf(id) {
  const u = user(id), mine = [id, u.alt].filter(Boolean);
  return S.leads.filter((l) => laHasAsg(l) && mine.includes(l.asg.to) && !l.done && ['new', 'noans', 'called', 'follow', 'resched', 'nosign'].includes(ssCur(l)))
    .sort((a, b) => String(b.asg.at || '').localeCompare(String(a.asg.at || '')));
}
function laMine(id) {
  laPoll();
  const L = laMineOf(id), fresh = L.filter((l) => ssCur(l) === 'new'), rest = L.filter((l) => ssCur(l) !== 'new');
  const ago = (t) => { if (!t) return '—'; const h = Math.floor((Date.now() - Date.parse(t)) / 36e5); return h < 1 ? 'עכשיו' : h < 48 ? h + ' שעות' : Math.floor(h / 24) + ' ימים'; };
  const row = (l) => `<tr data-client="${esc(l.id)}"><td><div class="nm"><span class="ava">${initials(l.name)}</span><div><b>${esc(l.name)}</b><small>${esc(l.phone || '')}</small></div></div></td>
    <td>${ssChip(l)}</td><td>${ago(l.asg.at)}</td><td>${esc(l.asg.byName || '—')}</td><td>${esc((l.fb && l.fb.srcName) || src(l.source).name || '—')}</td>
    <td class="td-card"><a class="mini-open" href="tel:${esc(l.phone || '')}">${ic('phone', 14)} שיחה</a> <button type="button" class="mini-open" data-client="${esc(l.id)}">כרטיס לקוח ←</button></td></tr>`;
  const tbl = (rows, empty) => `<div class="tbl-wrap"><table><thead><tr><th>ליד</th><th>סטטוס</th><th>הועבר לפני</th><th>ע"י</th><th>מקור</th><th></th></tr></thead><tbody>${rows.map(row).join('') || `<tr><td colspan="6" class="empty">${empty}</td></tr>`}</tbody></table></div>`;
  return `<h2 class="sec-t" style="margin-top:0">${ic('bolt', 16)} לטפל עכשיו</h2><div class="card la-mine" style="margin-bottom:14px">
    <div class="k-sub"><b>לידים חדשים שהועברו אליך: ${fresh.length}</b></div>${tbl(fresh, 'אין כרגע לידים חדשים שהועברו אליך')}
    ${rest.length ? `<div class="k-sub" style="margin-top:12px"><b>בטיפול: אין מענה ופולואפ (${rest.length})</b></div>${tbl(rest, '')}` : ''}
    <div class="more-note">כאן מופיעים הלידים שהמנהל העביר אליך, החדש למעלה. ליד יוצא מהרשימה כשהסטטוס שלו מתקדם (נקבעה פגישה, נסגר). מתעדכן כל דקה.</div></div>`;
}
// while a dashboard is open: once a minute, leads that were handed over (or changed) since login
var LA_POLL = { at: 0, busy: false };
function laPoll() {
  if (!LA_POLL || LA_POLL.busy || Date.now() - LA_POLL.at < 60e3 || typeof __LIVE === 'undefined' || !__LIVE.freshLeads) return;
  LA_POLL.busy = true; LA_POLL.at = Date.now();
  let changed = 0;
  __LIVE.freshLeads(new Set(S.leads.map((l) => l.id)), new Map(S.leads.map((l) => [l.id, l]))).then((rows) => {
    (rows || []).forEach((l) => {
      if (!l || !l.id) return;
      const i = S.leads.findIndex((x) => x.id === l.id);
      if (i < 0) { S.leads.push(l); changed++; } else if (S.leads[i] !== l) { S.leads[i] = l; changed++; }
    });
  }, (e) => console.warn('[live] handed-over leads', e)).finally(() => {
    LA_POLL.busy = false;
    if (changed && cur() === 'mydash') render();
  });
}
setInterval(() => { if (typeof cur === 'function' && cur() === 'mydash') laPoll(); }, 60e3);
