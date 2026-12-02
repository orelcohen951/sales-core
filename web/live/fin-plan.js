// ---- live: "תכנון פיננסי" starts empty. A client gets a record only when someone opens one on purpose:
// the "חדש" button (search over the system's clients) or the client card's "פתיחת רשומה". The record is l.fp with
// l.fp.rec = {at, by}. Plans that exist without rec (made by the demo, or before this change) are kept, not listed.
// Appended inside the demo scope by build-live.mjs: var/function only (the first render runs before this file's lines).
var fpNewOpen = false, fpNewQ = '';
// save only this client's row (the full save compares all ~12k leads and froze typing ~0.5 s; Orel 2026-11-19)
function fpSave(l) { if (typeof __LIVE !== 'undefined' && __LIVE.saveLead) __LIVE.saveLead(S, l); else save(); }
// one shared formatter each (toLocaleString / toLocaleDateString build a new one per call); same output
var FP_DATE = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem' }), FP_NUM = new Intl.NumberFormat('he-IL');
function fpIsRec(l) { return !!(l && l.fp && l.fp.rec); }
function fpPool() { if (ME && ME.id === 'yossi' && !isMgr()) return S.leads.filter((l) => !(l.sOff && typeof l.sOff === 'object')); return isMgr() ? S.leads : myLeads(); }   // 0188 sOff: off Snir
function fpSigned(l) { return l.stage === 'won' || (typeof isSigned === 'function' && isSigned(l)); }
function fpDigits(s) { return String(s || '').replace(/\D/g, ''); }
function fpWhen(iso) { const d = new Date(iso); return isNaN(d) ? '' : FP_DATE.format(d); }
function fpByName(id) { try { const u = id && USERS.find((x) => x.id === id); return u ? u.name : ''; } catch (_) { return ''; } }
function fpOpenRec(l) {
  if (!l) return;
  if (!l.fp) l.fp = FPDEF();
  if (!l.fp.rec) {
    l.fp.rec = { at: new Date().toISOString(), by: ME ? ME.id : '' };
    l.notes.push({ t: 'עכשיו', x: 'נפתחה רשומה בתכנון פיננסי' });
    if (typeof flToFp === 'function' && flToFp(l)) l.notes.push({ t: 'עכשיו', x: 'היעדים מאופניים, רכב, מטוס הועתקו לאסטרטגיה הפיננסית' });   // Orel 2026-11-19
  }
  fpGet(l); fpSave(l);
  fpNewOpen = false; fpNewQ = '';
  toast(`נפתחה רשומה ל${first(l.name)}`);
  const h = 'client-' + l.id + '/fin';
  if (location.hash.slice(1) === h) render(); else location.hash = h;   // from the client card the hash is already there: no hashchange, so draw now
}
function fpSearchHits(q) {
  q = String(q || '').trim(); if (q.length < 2) return [];
  const t = q.toLowerCase(), d = fpDigits(q), out = [];
  for (const l of fpPool()) {
    if (!l || !l.id) continue;
    const ok = String(l.name || '').toLowerCase().includes(t) || (d.length >= 3 && fpDigits(l.phone).includes(d)) || String(l.email || '').toLowerCase().includes(t);
    if (ok) { out.push(l); if (out.length >= 200) break; }
  }
  return out.sort((a, b) => fpSigned(b) - fpSigned(a)).slice(0, 30);
}
function fpSearchList(q) {
  if (String(q || '').trim().length < 2) return '<p class="sub" style="margin:8px 0 0">מקלידים לפחות 2 תווים: שם, טלפון או מייל</p>';
  const H = fpSearchHits(q);
  if (!H.length) return '<p class="sub" style="margin:8px 0 0">לא נמצא לקוח כזה במערכת</p>';
  return `<div class="tbl-wrap" style="margin-top:10px"><table><thead><tr><th>לקוח</th><th>טלפון</th><th>שלב</th><th>ליווי</th><th>איש מכירות</th><th></th></tr></thead><tbody>${H.map((l) => {
    const r = (() => { try { return rep(l.rep); } catch (_) { return null; } })();
    return `<tr><td><b>${esc(l.name || '')}</b></td><td dir="ltr" style="text-align:right">${esc(l.phone || '')}</td><td>${esc(stg(l.stage).name)}</td><td>${fpSigned(l) ? '<span class="chip ok">חתם על ליווי</span>' : '<span class="chip">לא חתם</span>'}</td><td>${esc(r && r.name ? r.name : '')}</td>
    <td>${fpIsRec(l) ? `<a class="mini-open" href="#client-${esc(l.id)}/fin">כבר יש רשומה ←</a>` : `<button type="button" class="btn sm brand" data-x="fpnewpick" data-id="${esc(l.id)}">בחירה</button>`}</td></tr>`;
  }).join('')}</tbody></table>${H.length >= 30 ? '<p class="sub" style="margin:6px 0 0">מוצגות 30 התוצאות הראשונות. אפשר לדייק את החיפוש</p>' : ''}</div>`;
}
function fpNewBox() {
  return `<div class="card fade-in" id="fpNewBox" style="margin-bottom:16px"><div class="card-head"><div><h3>רשומה חדשה בתכנון פיננסי</h3><p class="sub">מחפשים את הלקוח במערכת ובוחרים אותו</p></div>
   <button type="button" class="btn sm glass" data-x="fpnewclose">ביטול</button></div>
   <input class="sel fp-q" id="fpNewQ" type="text" dir="rtl" autocomplete="off" spellcheck="false" placeholder="שם, טלפון או מייל" value="${esc(fpNewQ)}">
   <div id="fpNewRes">${fpSearchList(fpNewQ)}</div></div>`;
}
function vFinPlan() {
  const L = fpPool().filter(fpIsRec).sort((a, b) => String(b.fp.rec.at || '').localeCompare(String(a.fp.rec.at || '')));
  const row = (l) => { const F = fprRec(l), c = fpsCalc(F.st), D = F.deals, k1 = D.filter((d) => d.kind === 'y1').length, k2 = D.length - k1;
    return `<tr><td><b>${esc(l.name)}</b><small style="display:block;color:var(--ink-2)">${esc(stg(l.stage).name)}</small></td>
   <td>${fpSigned(l) ? '<span class="chip ok">חתם על ליווי</span>' : '<span class="chip">לא חתם</span>'}</td>
   <td>${fprMoney(c.J23)}</td><td>${fprMoney(c.I18)}</td>
   <td>${D.length ? [k1 ? `יד 1: ${k1}` : '', k2 ? `יד 2: ${k2}` : ''].filter(Boolean).join(' · ') : '—'}</td>
   <td>${fpWhen(F.rec.at)}<small style="display:block;color:var(--ink-2)">${esc(fpByName(F.rec.by))}</small></td>
   <td><a class="mini-open" href="#client-${esc(l.id)}/fin">לרשומה ←</a></td></tr>`; };
  return `<div class="head fade-in"><div><h1>תכנון פיננסי</h1><p>אסטרטגיה פיננסית, שאלון WANTED ותוכניות עסקה יד 1 / יד 2 לכל לקוח</p></div>
   <div class="acts"><button type="button" class="btn brand" data-x="fpnew">${ic('plus')}חדש</button></div></div>
  ${fpNewOpen ? fpNewBox() : ''}
  <div class="tbl-wrap fade-in"><table><thead><tr><th>לקוח</th><th>ליווי</th><th>שווי נקי</th><th>הון נזיל</th><th>תוכניות עסקה</th><th>נפתחה</th><th></th></tr></thead><tbody>
  ${L.map(row).join('') || '<tr><td colspan="7" class="empty">עוד אין רשומות. לוחצים "חדש" ובוחרים לקוח</td></tr>'}</tbody></table></div>`;
}
// client card tab: no record yet -> one button, nothing is created by just looking
function fpStart(l) {
  return `${flGoals(l, 'fp')}<div class="card"><h3>תכנון פיננסי</h3><p class="sub">ל${esc(first(l.name))} עוד אין רשומה בתכנון פיננסי.${l.flight ? ' בפתיחת הרשומה היעדים מאופניים, רכב, מטוס נכנסים לאסטרטגיה הפיננסית.' : ''}</p>
   <button type="button" class="btn brand" data-x="fpnewpick" data-id="${esc(l.id)}">${ic('plus')}פתיחת רשומה</button></div>`;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-x="fpnew"],[data-x="fpnewclose"],[data-x="fpnewpick"]'); if (!t) return;
  const x = t.dataset.x;
  if (x === 'fpnew') { fpNewOpen = true; render(); setTimeout(() => { const i = document.getElementById('fpNewQ'); if (i) i.focus(); }, 30); return; }
  if (x === 'fpnewclose') { fpNewOpen = false; fpNewQ = ''; render(); return; }
  if (x === 'fpnewpick') fpOpenRec(S.leads.find((y) => y.id === t.dataset.id));
});
document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'fpNewQ') { fpNewQ = e.target.value; const r = document.getElementById('fpNewRes'); if (r) r.innerHTML = fpSearchList(fpNewQ); }
});
