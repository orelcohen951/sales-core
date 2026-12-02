/* ליד כפול: השוואה + מיזוג (Orel 2026-11-23: "כשיש במערכת 'ליד כפול' תיתן אופציה ללחוץ על זה לראות את הליד הישן + לעשות מיזוג ביניהם").
   Appended after dup-lead.js and mgr-del.js (uses dupOf, mdCan, mdConfirm, mdApply).
   1. Clicking the red "ליד כפול" chip opens a side-by-side view of the cards with the same phone number: where each came
      from, when, status, people, meeting, notes, with "פתיחת הכרטיס" for each.
   2. "מיזוג": pick which card stays, confirm, and the other is folded into it on the server (0082 mgr_merge).
      Orel 2026-11-24 "תיתן לכולם גם הרשאה למזג ליד כפול": everyone may merge two cards they are allowed to work on
      (managers / office: any card; the team: cards where they are the seller or coordinator; 0093 on the server).
      Undo from סל מחזור (managers). Nothing is written to Fireberry.
   3. An old link to a card that was merged away (#client-<id>) opens the card it lives in now. */
const LM = { map: null, busy: null };
// who may merge: managers any two cards, everyone else only cards they work on (the server checks the same, 0093)
const lmMgr = () => typeof __LIVE !== 'undefined' && !!__LIVE.canDelete && __LIVE.canDelete();
const lmMine = (l) => { try { const P = (__LIVE.myPersonas && __LIVE.myPersonas()) || []; return !!l && P.some((p) => p && (p === l.rep || p === l.coord)); } catch (_) { return false; } };
const lmCan = (a, b) => typeof __LIVE !== 'undefined' && !!__LIVE.mgrMerge && (lmMgr() || (lmMine(a) && (!b || lmMine(b))));
function lmLoad() {
  if (LM.map) return Promise.resolve(LM.map);
  if (!LM.busy) LM.busy = __LIVE.mergeMap().then((r) => { LM.map = new Map(r); return LM.map; }, () => { LM.busy = null; return new Map(); });
  return LM.busy;
}
const lmD = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const lmSrc = (l) => esc(l.srcLabel || (l.fb && l.fb.srcName) || (typeof src === 'function' ? src(l.source).name : '') || '—');
const lmCreated = (l) => lmD((l.fb && l.fb.createdAt) || l.createdAt) || (typeof l.created === 'number' ? (l.created === 0 ? 'היום' : 'לפני ' + l.created + ' ימים') : '—');
const lmStatus = (l) => { try { return esc(ssLabel(l)); } catch (_) { return esc(l.stage || ''); } };
const lmClosed = (l) => { try { return ssCur(l) === 'lost'; } catch (_) { return ['lost', 'invalid', 'lostmeet'].includes(l.stage); } };
const lmWho = (id) => { try { return id ? esc(rep(id).name) : '—'; } catch (_) { return '—'; } };
const lmMeet = (l) => l.meet && l.meet.date ? `${lmD(l.meet.date)} ${esc(l.meet.time || '')}` : 'אין';
const lmOrigin = (l) => (String(l.id).startsWith('FB-') ? 'Fireberry' : String(l.id).startsWith('IG-') ? 'אינסטגרם' : String(l.id).startsWith('ML-') ? 'טופס לידים' : String(l.id).startsWith('WA-') ? 'ווטסאפ' : 'במערכת');
// which card should stay: an open card over a closed one; otherwise the Fireberry card, the older one first
function lmPick(a, b) {
  if (lmClosed(a) !== lmClosed(b)) return lmClosed(a) ? b : a;
  const fa = String(a.id).startsWith('FB-'), fb = String(b.id).startsWith('FB-');
  if (fa !== fb) return fa ? a : b;
  const ca = (a.fb && a.fb.createdAt) || a.createdAt || '', cb = (b.fb && b.fb.createdAt) || b.createdAt || '';
  return ca && cb && cb < ca ? b : a;
}
function lmCol(l, here, other) {
  const notes = (l.notes || []).length, tasks = (l.tasks || []).filter((t) => !t.done).length;
  return `<div class="lm-col${here ? ' here' : ''}">
    <div class="lm-top"><b>${esc(l.name || 'ללא שם')}</b>${here ? '<span class="chip">הכרטיס הזה</span>' : ''}</div>
    <dl><dt>טלפון</dt><dd dir="ltr">${esc(l.phone || '')}</dd><dt>מקור</dt><dd>${lmSrc(l)}</dd><dt>נכנס</dt><dd>${lmCreated(l)} · ${lmOrigin(l)}</dd>
    <dt>סטטוס</dt><dd>${lmStatus(l)}</dd><dt>מוכר</dt><dd>${lmWho(l.rep)}</dd><dt>מתאם/ת</dt><dd>${lmWho(l.coord)}</dd>
    <dt>פגישה</dt><dd>${lmMeet(l)}</dd><dt>משימות פתוחות</dt><dd>${tasks}</dd>${notes && !l._nP ? `<dt>הערות</dt><dd>${notes}</dd>` : ''}</dl>
    <div class="lm-acts">${here ? '' : `<a class="btn sm glass" href="#client-${esc(l.id)}" data-lmopen="1">פתיחת הכרטיס</a>`}
      ${!here && other && lmCan(l, other) ? `<button type="button" class="btn sm" data-lmmerge="${esc(l.id)}" data-lmwith="${esc(other.id)}">🔗 מיזוג</button>` : ''}</div></div>`;
}
function lmClose() { const w = document.getElementById('lmOv'); if (w) w.remove(); document.removeEventListener('keydown', lmKey, true); }
function lmKey(e) { if (e.key === 'Escape') { e.stopPropagation(); lmClose(); } }
function lmOpen(l) {
  const D = dupOf(l); if (!D.length) return;
  lmClose();
  const w = document.createElement('div');
  w.id = 'lmOv'; w.className = 'md-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
  w.innerHTML = `<div class="md-box lm-box"><h3>⚠️ ליד כפול: ${D.length === 1 ? 'עוד כרטיס' : D.length + ' כרטיסים נוספים'} עם אותו מספר</h3>
    <div class="lm-grid">${lmCol(l, true)}${D.map((x) => lmCol(x, false, l)).join('')}</div>
    ${D.some((x) => lmCan(l, x)) ? `<small>"מיזוג" מאחד את שני הכרטיסים לכרטיס אחד. ${lmMgr() ? 'אפשר לבטל מסל המחזור.' : 'מנהל יכול לבטל מסל המחזור.'} שום דבר לא משתנה ב-Fireberry.</small>` : '<small>אפשר למזג רק כרטיסים שאתם המוכר/ת או המתאם/ת שלהם. לכרטיס של מישהו אחר: לפנות למנהל.</small>'}
    <div class="md-acts"><button type="button" class="btn sm glass" data-lmx="1">סגירה</button></div></div>`;
  w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-lmx]') || e.target.closest('[data-lmopen]')) lmClose(); });
  document.addEventListener('keydown', lmKey, true);
  document.body.appendChild(w);
}
// step 2: which card stays
function lmChoose(a, b) {
  return new Promise((res) => {
    const def = lmPick(a, b);
    const opt = (l) => `<label class="lm-opt"><input type="radio" name="lmKeep" value="${esc(l.id)}" ${l === def ? 'checked' : ''}>
      <span><b>${esc(l.name || 'ללא שם')}</b><small>${lmSrc(l)} · נכנס ${lmCreated(l)} · ${lmStatus(l)}${l === def ? ' · מומלץ' : ''}</small></span></label>`;
    const w = document.createElement('div');
    w.className = 'md-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = `<div class="md-box"><h3>🔗 מיזוג שני כרטיסים</h3><p>איזה כרטיס נשאר?</p>${opt(a)}${opt(b)}
      <p class="lm-what">לכרטיס שנשאר עוברים מהכרטיס השני: כל ההערות, השיחות, הווטסאפ, המשימות, הפגישות, ההסכמים, השאלון והמקור שממנו הגיע. שדות ריקים מתמלאים.
      הסטטוס, המוכר והמתאם/ת נשארים של הכרטיס שנשאר.</p>
      <small>${lmMgr() ? 'אפשר לבטל מ"סל מחזור" (בתפריט, תחת מערכת).' : 'טעות? מנהל יכול לבטל את המיזוג מסל המחזור.'} שום דבר לא משתנה ב-Fireberry.</small>
      <div class="md-acts"><button type="button" class="btn sm glass" data-lm="no">ביטול</button><button type="button" class="btn sm" data-lm="yes">כן, למזג</button></div></div>`;
    const done = (v) => { w.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    w.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lm]');
      if (btn) { if (btn.dataset.lm !== 'yes') return done(null); const k = w.querySelector('input[name="lmKeep"]:checked').value; return done(k === a.id ? [a, b] : [b, a]); }
      if (e.target === w) done(null);
    });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(w);
    w.querySelector('[data-lm="no"]').focus();
  });
}
const lmErr = (e) => { const m = String((e && e.message) || e || ''); return /forbidden|42501/.test(m) ? 'אין הרשאה למזג את הכרטיסים האלה (רק כרטיסים שאתם המוכר/ת או המתאם/ת שלהם)' : /not_dup/.test(m) ? 'אפשר למזג רק כרטיסים עם אותו מספר טלפון' : /not_found/.test(m) ? 'אחד הכרטיסים כבר לא קיים (אולי מוזג כבר)' : 'המיזוג לא הצליח. נסו שוב'; };
async function lmMerge(a, b) {
  const pick = await lmChoose(a, b); if (!pick) return;
  const [keep, drop] = pick;
  let r;
  try { r = await __LIVE.mgrMerge(keep.id, drop.id); } catch (e) { toast(lmErr(e)); return; }
  const i = S.leads.indexOf(drop); if (i >= 0) S.leads.splice(i, 1);
  mdApply(keep, r && r.data);
  if (LM.map) { LM.map.forEach((v, k) => { if (v === drop.id) LM.map.set(k, keep.id); }); LM.map.set(drop.id, keep.id); }
  DUP.n = -1;   // the duplicates index is rebuilt
  toast(lmMgr() ? 'הכרטיסים מוזגו · אפשר לבטל מסל המחזור' : 'הכרטיסים מוזגו');
  if (location.hash.slice(1) === 'client-' + keep.id) render(); else location.hash = 'client-' + keep.id;
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('.dup-chip');
  if (c) { e.preventDefault(); e.stopImmediatePropagation(); const id = c.dataset.lead, l = S.leads.find((x) => x.id === id); if (l) lmOpen(l); return; }
  const m = e.target.closest('[data-lmmerge]');
  if (m) {
    e.preventDefault(); e.stopImmediatePropagation();
    const a = S.leads.find((x) => x.id === m.dataset.lmwith), b = S.leads.find((x) => x.id === m.dataset.lmmerge);
    if (!lmCan(a, b)) return;
    lmClose(); if (a && b) lmMerge(a, b);
  }
}, true);
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.dup-chip')) { e.preventDefault(); e.target.closest('.dup-chip').click(); } });
// the card that stayed tells where the merged card came from
function lmFromChip(l) {
  const M = Array.isArray(l && l.mergedFrom) ? l.mergedFrom : []; if (!M.length) return '';
  const t = M.map((x) => `${x.name || x.id} · ${x.src || ''}${x.created ? ' · נכנס ' + lmD(x.created) : ''}${x.at ? ' · מוזג ' + lmD(x.at) : ''}`).join('\n');
  return `<span class="chip lm-from" title="${esc(t)}">🔗 מוזג${M.length > 1 ? ' ×' + M.length : ''}: ${esc(M.map((x) => x.src || x.name || '').filter(Boolean).join(', ') || 'כרטיס נוסף')}</span>`;
}
// an old link to a card that was merged away opens the card it lives in now
function lmRoute() {
  const h = location.hash.slice(1), mm = h.match(/^(client|deal)-([^/]+)(.*)$/); if (!mm) return;
  if (!S || !S.leads || S.leads.some((x) => x.id === mm[2])) return;
  lmLoad().then((map) => { let to = map.get(mm[2]), n = 0; while (to && map.get(to) && n++ < 5) to = map.get(to);
    if (to && to !== mm[2] && S.leads.some((x) => x.id === to) && location.hash.slice(1) === h) location.replace('#' + mm[1] + '-' + to + mm[3]); });
}
window.addEventListener('hashchange', lmRoute);
// a link opened straight into the app: wait for the leads to load (up to a minute)
(function lmFirst(n) { if (S && S.leads && S.leads.length) lmRoute(); else if (n < 30) setTimeout(() => lmFirst(n + 1), 2000); })(0);
