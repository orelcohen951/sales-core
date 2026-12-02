/* ---- live: the team "deletes" a lead = it goes to Orel (Orel 2026-11-29: "תן להם את האופציה למחוק ליד אבל זה יעבור ישר
   אליי כמנהל מערכת עם התראה"). Server: 0160 lead_del_request / lead_del_return.
   Team (everyone who is not a full manager): a "מחיקה" button on their own client card. Nothing is deleted: the client moves
   to Orel (rep, and coord when it had one), a note is written, Orel gets the bell + phone notification, and the client leaves
   their lists. An optional reason goes with it.
   Managers: a red strip on the client card ("X ביקש/ה למחוק") with "מחיקה" (the real delete, 0059 recycle bin) and
   "החזרה ל-X" (the client goes back to the people it had). The same list is at the top of "סל מחזור".
   Fireberry is never written. All top-level names are var/function (appended to the demo script). */
function drqHas(l) { return !!(l && l.delreq && typeof l.delreq === 'object' && l.delreq.at); }
function drqCan(l) {
  if (!l || !l.id || l._ext || drqHas(l)) return false;
  if (typeof ME === 'undefined' || !ME || ME.role === 'field' || ME.role === 'collect') return false;
  if (typeof VA !== 'undefined' && VA && VA.on) return false;
  if (typeof isFullMgr === 'function' && isFullMgr()) return false;   // managers have the real delete
  return typeof __LIVE !== 'undefined' && !!__LIVE.leadDelRequest;
}
function drqBtn(l) {
  if (!drqCan(l)) return '';
  return `<button type="button" class="cc-a drq-btn" data-drq="${esc(l.id)}" title="מחיקת הליד: הוא עובר לאוראל (מנהל המערכת) עם התראה, והוא מחליט">🗑<span>מחיקה</span></button>`;
}
function drqWhen(iso) { try { return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ''); } catch (_) { return ''; } }
function drqBackName(a) { const p = a.prevRep || a.prevCoord; return p ? (typeof user === 'function' ? user(p).name : p) : ''; }
function drqMgr() { return typeof isFullMgr === 'function' && isFullMgr() && typeof __LIVE !== 'undefined' && !!__LIVE.leadDelReturn; }
// managers: the strip on the client card
function drqBanner(l) {
  if (!drqHas(l) || !drqMgr()) return '';
  const a = l.delreq, back = drqBackName(a);
  return `<div class="drq-strip" role="status"><div><b>🗑 ${esc(a.byName || 'איש צוות')} ביקש/ה למחוק את הליד</b>
    <small>${esc(drqWhen(a.at))}${a.why ? ' · סיבה: ' + esc(a.why) : ' · בלי סיבה'} · הליד הועבר אליך</small></div>
    <div class="drq-acts">${typeof mdLeadBtn === 'function' ? mdLeadBtn(l).replace('cc-a md-lead', 'btn sm md-ok drq-del') : ''}<button type="button" class="btn sm glass" data-drr="${esc(l.id)}">החזרה${back ? ' ל' + esc(back) : ''}</button></div></div>`;
}
// managers: the open requests (top of סל מחזור)
function drqList() {
  if (!drqMgr()) return '';
  const R = S.leads.filter(drqHas).sort((a, b) => String(b.delreq.at).localeCompare(String(a.delreq.at)));
  if (!R.length) return '';
  const rows = R.map((l) => { const a = l.delreq, back = drqBackName(a); return `<div class="md-row"><span class="chip warm">בקשת מחיקה</span>
    <div class="md-t"><b><a href="#client-${esc(l.id)}">${esc(l.name || 'ללא שם')}</a></b><small>${esc(drqWhen(a.at))} · ע"י ${esc(a.byName || '—')}${a.why ? ' · ' + esc(a.why) : ''}</small></div>
    ${typeof mdLeadBtn === 'function' ? mdLeadBtn(l).replace('cc-a md-lead', 'btn sm md-ok drq-del') : ''}<button type="button" class="btn sm glass" data-drr="${esc(l.id)}">החזרה${back ? ' ל' + esc(back) : ''}</button></div>`; }).join('');
  return `<div class="card fade-in drq-card"><div class="card-head"><div><h3>${R.length} בקשות מחיקה מהצוות</h3><p class="sub">הלידים כבר אצלך. "מחיקה" = לסל המחזור. "החזרה" = חוזר למי שהיה אצלו.</p></div></div><div class="md-list">${rows}</div></div>`;
}

// ---- the request (team)
function drqAsk(l) {
  return new Promise((res) => {
    const w = document.createElement('div');
    w.className = 'md-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = `<div class="md-box"><h3>למחוק את ${esc(l.name || 'הליד')}?</h3>
      <p>הליד לא נמחק מיד. הוא עובר לאוראל (מנהל המערכת) עם התראה, ויוצא מהרשימות שלך. אוראל מחליט אם למחוק או להחזיר.</p>
      <label class="drq-why"><small>למה? (לא חובה)</small><textarea rows="2" maxlength="300" placeholder="למשל: ליד כפול, מספר לא תקין, ליד בדיקה"></textarea></label>
      <div class="md-acts"><button type="button" class="btn sm glass" data-dq="no">ביטול</button><button type="button" class="btn sm md-ok" data-dq="yes">כן, להעביר לאוראל</button></div></div>`;
    const done = (v) => { w.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dq]');
      if (b) done(b.dataset.dq === 'yes' ? { why: w.querySelector('textarea').value.trim() } : null);
      else if (e.target === w) done(null);
    });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(w);
    w.querySelector('textarea').focus();
  });
}
function drqErr(e) { const m = String((e && e.message) || e || ''); return /forbidden|42501/.test(m) ? 'אין הרשאה לליד הזה' : /not_found/.test(m) ? 'הליד כבר לא קיים' : /no_request/.test(m) ? 'אין בקשת מחיקה פתוחה על הליד' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'לא הצלחתי. נסו שוב.'; }
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-drq]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const l = S.leads.find((x) => x.id === b.dataset.drq); if (!l || !drqCan(l) || b.disabled) return;
  const p = await drqAsk(l); if (!p) return;
  b.disabled = true;
  try {
    await __LIVE.leadDelRequest(l.id, p.why);
    const i = S.leads.indexOf(l); if (i >= 0) S.leads.splice(i, 1);   // it is Orel's now: out of this person's lists
    if (typeof closeDrawer === 'function') closeDrawer();
    if (location.hash.includes(l.id)) location.hash = 'mydash'; else render();
    toast('הליד הועבר לאוראל למחיקה · נשלחה לו התראה');
  } catch (er) { b.disabled = false; toast(drqErr(er)); }
}, true);
// ---- give it back (managers)
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-drr]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const l = S.leads.find((x) => x.id === b.dataset.drr); if (!l || !drqMgr() || b.disabled) return;
  b.disabled = true;
  try {
    const r = await __LIVE.leadDelReturn(l.id);
    if (r && r.data) { Object.keys(l).forEach((k) => { if (!(k in r.data)) delete l[k]; }); Object.assign(l, r.data); __LIVE.leadSynced(l); }
    toast(`הליד הוחזר${r && r.name ? ' ל' + r.name : ''} · נשלחה התראה`);
    render();
  } catch (er) { b.disabled = false; toast(drqErr(er)); }
}, true);
