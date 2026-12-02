// ---- live: client card, reorganised for ease of use (Orel 2026-11-17: "too cluttered, maximum convenience")
// Same data, same buttons, same cards as before. Only the arrangement changes:
//  1. header: who the client is, the key numbers, and one row of quick actions (call, WhatsApp, no answer +1,
//     book a meeting, note, status, agreement), plus the next step with a tick box.
//  2. overview: the work column (what needs action now + the notes panel with all notes) and a side column of
//     sections that open and close (status, tasks, details, questionnaire, what they look for, track, activity).
//     Each section remembers whether it is open, per browser.
// Every button keeps the demo's own data-x action, so the existing handlers do the work.
var CC_KEY = 'myside-cc-open';
function ccOpenMap() { try { return JSON.parse(localStorage.getItem(CC_KEY) || '{}') || {}; } catch (_) { return {}; } }
function ccPhone() { return window.matchMedia && matchMedia('(max-width:560px)').matches; }
function ccSec(k, title, meta, inner, def) {
  if (!inner) return '';
  const m = ccOpenMap(), open = k in m ? m[k] : (ccPhone() ? def === 2 : !!def);
  return `<details class="cc-sec" data-cc="${k}" ${open ? 'open' : ''}><summary><span class="cc-st">${title}</span>${meta ? `<span class="cc-sm">${meta}</span>` : ''}<span class="cc-chev" aria-hidden="true">▾</span></summary><div class="cc-sb">${inner}</div></details>`;
}
// Orel 2026-11-17 (option א): while Fireberry is the source of truth, the status is changed only there; the card shows it
// and the 5-minute sync brings the change back. The status list for later (option ב) is in project memory.
function ccFbUrl(l) { const id = l.fb && l.fb.id; return id && /^[0-9a-f-]{36}$/i.test(id) ? 'https://app.fireberry.com/app/record/1/' + id : ''; }
function ccWa(l) { const d = String(l.phone || '').replace(/\D/g, '').replace(/^00/, '').replace(/^972/, '').replace(/^0/, ''); return d ? 'https://wa.me/972' + d : ''; }
function ccHead(l, tabs) {
  const s = score(l), h = heat(s), signed = (l.contracts || []).find((c) => c.status === 'signed');
  ssLoadCalls(l); if (ssAuto(l)) save();   // smart statuses (smart-status.js)
  const nt = nxT(l);   // the nearest open task (no-next.js); the old "next step" is not shown any more
  const stats = [
    isOffice() ? null : ['הון עצמי', nis(l.budget)],   // office manager: no client money in the header (Orel 2026-11-22)
    ['מוכר / מתאם', `${rep(l.rep).name} / ${l.coord ? user(l.coord).name : '—'}`],
    ['מגע אחרון', touchTxt(l.touch)],
    ['ציון חום', `<span class="chip ${h[0]}">${h[1]} · ${s}</span>`],
  ];
  return `<div class="cc-top fade-in">
   <div class="cc-id">
    <button type="button" class="cc-back" data-x="back" aria-label="חזרה">→</button>
    <span class="ava cc-ava" style="background:${src(l.source).c}44">${initials(l.name)}</span>
    <div class="cc-nm">${typeof lrnHead === 'function' ? lrnHead(l) : `<h1>${esc(l.name)}</h1>`}
     <div class="cc-tags"><span class="chip"><i style="background:${src(l.source).c}"></i>${srcN(l)}</span>${(typeof ssNaCount === 'function' ? ssNaCount(l) : l.noN) ? `<span class="chip warm">📵 לא ענה ${typeof ssNaCount === 'function' ? ssNaCount(l) : l.noN}</span>` : ''}${signed ? '<span class="chip ok">לקוח בליווי</span>' : ''}${typeof dupChip === 'function' ? dupChip(l) : ''}</div>
     <div class="cc-phr"><a class="cc-ph" href="tel:${esc(l.phone)}">${ic('phone', 14)}<span>${esc(l.phone)}</span></a>${typeof ccpHeadPhone === 'function' ? ccpHeadPhone(l) : ''}</div></div>
   </div>
   <div class="cc-acts">
    ${ssHead(l)}
    <a class="cc-a call" href="tel:${esc(l.phone)}">${ic('phone', 18)}<span>שיחה</span></a>
    ${ccWa(l) ? `<a class="cc-a wa" href="${ccWa(l)}" target="_blank" rel="noopener noreferrer" title="פתיחת צ'אט בווטסאפ בחלון חדש (מחוץ למערכת)">${ic('chat', 18)}<span>וואטסאפ</span></a>` : ''}
    ${typeof ccpAllBtn === 'function' ? ccpAllBtn(l) : ''}
    <button type="button" class="cc-a" data-ccx="note">${ic('log', 18)}<span>הערה</span></button>
    ${typeof fbkBtn === 'function' ? fbkBtn(l) : ''}
    ${typeof laLeadBtn === 'function' ? laLeadBtn(l) : ''}
    ${typeof mdLeadBtn === 'function' ? mdLeadBtn(l) : ''}
    ${typeof mrBtn === 'function' ? mrBtn(l) : ''}
    ${typeof mbfBtn === 'function' ? mbfBtn(l) : ''}
   </div>
   ${ssAsk(l)}${typeof drqBanner === 'function' ? drqBanner(l) : ''}
   <div class="cc-stats">${stats.filter(Boolean).map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
   <div class="cc-next">
    ${nt ? `<button type="button" class="chk" data-x="tdone" data-id="${l.id}" data-t="${esc(nt.id)}" aria-label="סמן כבוצע"></button><div><small>המשימה הבאה · <span class="${tkLate(nt)?'tk-late':''}">${tkWhen(nt)}</span>${tkOwnTxt(l, nt)}</small><b>${esc(nt.text)}</b></div>` : `<div><small>המשימה הבאה</small><b>אין משימה פתוחה</b></div>`}
    <div class="cc-meet">${ic('cal', 16)}<div><small>פגישה</small><b>${l.meet ? esc(meetTxt(l)) : 'לא נקבעה'}</b></div>${typeof fbkCancelBtn === 'function' ? fbkCancelBtn(l) : ''}${l.meet && typeof mdBtn === 'function' ? mdBtn('meet', l.id, '', 'מחיקת הפגישה') : ''}</div>
   </div>
  </div>${keyStrip(l)}${typeof y2CcSec === 'function' ? (y2CcWarm(), y2CcSec(l)) : ''}${tabs}`;
}
function ccOverview(l) {
  const b = l.q ? bizPlan(l.q.a) : null, tasks = (l.tasks || []).filter((t) => t && !t.done).length;
  const pI = typeof ccpIn === 'function' ? ccpIn : pfIn;   // cc-copy.js: a copy icon on each detail (Orel 2026-11-30)
  const details = `<div class="deal-form">${pI(l, 'idn', 'ת.ז')}${pI(l, 'email', 'מייל', 'email')}${pI(l, 'address', 'כתובת')}${pI(l, 'family', 'מצב משפחתי', 'text', 'נשוי + 2')}${pI(l, 'job', 'עיסוק')}${pI(l, 'birth', 'תאריך לידה', 'date')}</div>
      <div class="kv" style="margin-top:12px">${typeof ccpPhoneRows === 'function' ? ccpPhoneRows(l) : `<div><small>טלפון</small><b>${esc(l.phone)}</b></div>`}<div><small>מקור</small><b>${srcN(l)}</b></div><div><small>מטרה</small><b>${esc(l.goal)}</b></div><div><small>נכנס</small><b>${l.created === 0 ? 'היום' : 'לפני ' + l.created + ' ימים'}</b></div><div><small>כוח קנייה</small><b>${b ? fmt(b.P) : 'עוד אין שאלון'}</b></div></div>`;
  const ai = `<div class="ai-box cc-ai"><h5>${ic('spark', 14)}סיכום AI</h5><p>${esc(aiSummary(l))}${b ? ' ' + esc('לפי השאלון: ' + b.strat + '.') : ''}</p></div>`;
  const main = `${hoMini(l)}${futMeet(l) ? confCard(l) : ''}${prodCard(l)}${ai}${l.flight ? flGoals(l, 'cc') : ''}${typeof mrCard === 'function' ? mrCard(l) : ''}${notesCard(l)}`;   // Orel 2026-11-19: the client's goals from bike/car/plane, in the work column
  const side = [
    ccSec('status', 'סטטוס פגישה ותהליך (מ-Fireberry)', '', `<div class="cc-ro">${fbCard(l)}</div>`, 0),
    ccSec('tasks', 'משימות', tasks ? tasks + ' פתוחות' : '', `<div class="card">${leadTasksBlock(l)}</div>`, 2),
    futMeet(l) ? '' : ccSec('meet', 'פגישה', l.meet ? 'האחרונה: ' + esc(meetTxt(l)) : 'לא נקבעה', confCard(l), 1),
    ccSec('details', 'פרטי הלקוח', '', `<div class="card">${details}</div>`, 1),
    l.flight ? '' : ccSec('flight', 'אופניים, רכב, מטוס', flGoalsMeta(l), flGoals(l, 'cc'), 1),   // Orel 2026-11-19: not filled yet -> a side section with the button
    ccSec('q', 'שאלון לפני הפגישה', l.q ? '✓ מולא' : (typeof foPart === 'function' && foPart(l) ? 'מולא חלקית' : 'לא מולא'), qMini(l), l.q ? 2 : 0),   // 0076: a filled questionnaire opens by itself (also on the phone)
    typeof fuConsentSec === 'function' ? fuConsentSec(l) : '',   // 0094: consent for the follow-up mailings (spam law)
    ccSec('want', 'מה ' + esc(first(l.name)) + ' מחפש', '', wantCard(l), 0),
    ccSec('track', 'המסלול של ' + esc(first(l.name)), l.trk ? '' : 'נפתח בחתימה', trackCard(l), 0),
    ccSec('act', 'פעילות אחרונה', '', `<div class="card"><div class="tl2-wrap">${timelineHtml(l, 5)}</div><button class="btn sm glass" data-x="ctab" data-t="timeline" style="margin-top:8px">לציר הזמן המלא</button></div>`, 0),
  ].join('');
  return `<div class="cc-grid"><div class="cc-main">${main}</div><aside class="cc-side">${side}</aside></div>`;
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d || !d.matches || !d.matches('details.cc-sec')) return;
  const m = ccOpenMap(); m[d.dataset.cc] = d.open;
  try { localStorage.setItem(CC_KEY, JSON.stringify(m)); } catch (_) {}
}, true);
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-ccx="note"]');
  if (n) { const t = document.getElementById('cnText'); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => t.focus({ preventScroll: true }), 350); } return; }
});
