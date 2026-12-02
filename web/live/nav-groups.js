// ---- live: the side menu in titled groups (appended inside the demo scope by build-live.mjs)
// Every screen in VIEWS[role] is shown under a heading. Screens are placed by id; a screen that is not listed here
// (for example one added later) still shows, under "כלים נוספים", so nothing ever disappears from the menu.
// To place a new screen: add its id to the right group below.
// Orel 2026-11-24 20:15: the supplier board and the old "לקוחות בליווי" view are off every menu ('trk' replaces both;
// supplier chips stay on the trk cards)
function navHidden() { return ['deals', 'suppliers']; }
function navGroupDefs() { return {
  manager: [
    ['ראשי', ['home', 'cal', 'tasks', 'gantt', 'onboard']],   // gantt: גאנט שיווק (Gantt thread, Orel 2026-11-26)
    ['לקוחות ומכירות', ['leads', 'newleads', 'flight', 'projects', 'pipeline', 'journey', 'tele', 'clientview', 'referrals']],
    ['אחרי חתימה', ['trk', 'contracts', 'finplan', 'collect']],   // collect: יתרות לגבייה (Nona's screen, 0162)
    ['יד 2 · מארק', ['y2dash', 'y2props', 'y2clients']],   // Orel 2026-11-24: Mark's board, shared with Snir (y2.js)
    ['ביצועי צוות', ['kpi', 'mydash', 'targets', 'insights', 'office', 'overview', 'weekly']],
    ['שיווק ולידים', ['data', 'quality', 'demand', 'marketing', 'meta']],
    ['אוטומציות', ['automations', 'feas', 'qedit', 'reactivate']],
    ['צוות ושכר', ['team', 'hours', 'paymodel', 'partners']],   // hours: שעות עבודה (clock in/out, 0170)
    ['מערכת', ['import', 'roadmap', 'trash']],   // סל מחזור: managers only (mgr-del.js)
  ],
  // Orel 2026-11-25: 'goal' (היעד שלי, goal-live.js, no money) replaces השכר שלי in the team's menus
  // Orel 2026-11-21: השכר שלי for the whole team except Tohar (a manager); shown only where a real pay model exists (payVisible)
  // Orel 2026-11-17: lean menus by ROLE (a new hire with the same role gets the same menu). Screens that still show demo
  // numbers (הבית שלי, השכר שלי, אתגר, המספרים שלי, הצנרת) are hidden until they run on real data. משימות stays
  // reachable from a button on the dashboard (navExtra), not from the menu. Orel 17/11 evening: יומן in the menu for everyone.
  seller: [
    ['ראשי', ['mydash', 'cal', 'goal', 'insights']],   // insights = הסקירות שלי (own AI reviews, Orel 2026-11-26)
    ['הלקוחות שלי', ['leads', 'flight', 'projects', 'contracts']],
  ],
  // seller who also does financial planning and owns the clients at suppliers (Snir; USERS fp:1, server: sees_finplan)
  // Orel 2026-11-24: sales apart from finance. "אופניים, רכב, מטוס" and "תכנון פיננסי" open from the client (card / search on
  // the dashboard), not from the menu; the demo's old "לקוחות בליווי" is gone. 'id:name' gives the screen another name here.
  // 'y2props' (נכסים יד 2, Mark's properties) is built in Mark's thread; until it exists it simply does not show.
  seller_fp: [
    ['ראשי', ['mydash', 'cal', 'goal', 'insights']],
    ['הלקוחות שלי (מכירות)', ['leads:לקוחות שעוד לא בליווי', 'contracts']],
    ['אחרי חתימה (פיננסים)', ['trk']],
    ['פרויקטים ונכסים', ['projects:פרויקטים יד ראשונה', 'y2props', 'y2clients', 'feas']],   // y2clients: Snir <-> Mark hand-over + matches (Mark's thread)
  ],
  // Orel 2026-11-22: coordinators also see their clients (no new-leads screen), like the managers' screens (only their own leads)
  coord: [
    // Orel 2026-11-22: "לידים להתקשר" removed from the coordinators' menu (their leads to call are in "לטפל עכשיו" on the dashboard)
    ['ראשי', ['mydash', 'cal', 'tasks', 'goal', 'insights']],
    ['הלקוחות שלי', ['leads', 'newleads']],   // newleads: Tamara only (Orel 2026-12-02), see navGroups
  ],
  // Nona, collect (Orel 2026-11-30): bookkeeping, ONLY collecting money (collect.js, persona 'nona', 0162)
  collect: [
    ['גבייה', ['collect', 'hours']],   // hours: the team's monthly hours summary (Orel 30/11, 0170), read only
  ],
  // Mark, field (Orel 2026-11-24): second-hand deals + tours in Haifa & Krayot, one board with Snir (y2.js, persona 'mark', role 'field')
  field: [
    ['ראשי', ['y2dash', 'cal']],
    ['יד 2', ['y2props', 'y2clients']],
  ],
  // Tohar, office manager (Orel 2026-11-22): every client, the whole after-signing work, marketing and automations, without
  // the team's numbers, pay, AI call reviews or the client's financial planning. Server role 'office' (0058).
  // Orel 2026-11-26: tighter menu for her real work (client groups, follow-up replies, after-signing operations).
  // Off: new leads (they go to Tamara only), marketing, feasibility, questionnaire editing, lead revival.
  office: [
    ['ראשי', ['cal', 'tasks', 'gantt']],
    ['לקוחות', ['leads', 'contracts', 'projects']],
    ['אחרי חתימה', ['trk', 'collect', 'y2props', 'y2clients']],   // collect: יתרות לגבייה, Tohar oversees Nona (Orel 30/11)
    ['אוטומציות', ['automations']],
  ],
}; }
// client-card tabs the office manager does not get (financial planning, questionnaire + business plan)
function officeHideTabs() { return ['fin', 'plan']; }
// the screen to land on when a hash is not allowed: managers -> home, everyone else -> the first item of their menu
function navFirst() { if (ME.role === 'manager' && !ME.office) return VIEWS.manager[0].id; const g = navGroups(ME.role); return g.length ? g[0][1][0].id : VIEWS[ME.role][0].id; }
var navClosed = null;   // read on first use: this file runs after the first render, so nothing here may be needed earlier
function navClosedMap() {
  if (!navClosed) { try { navClosed = JSON.parse(localStorage.getItem('myside-nav-closed') || '{}') || {}; } catch (_) { navClosed = {}; } }
  return navClosed;
}
function navExtra() { return ['tasks'].concat(navSalesOnly() ? ['flight', 'finplan'] : []); }   // Snir: opened from a client, not from the menu
function navSalesOnly() { return !!(ME && ME.role === 'seller' && ME.fp); }   // a function, not a var: the first render runs before this file's vars are set
function navKey(role, u) { u = u || ME; return role === 'seller' && u && u.fp ? 'seller_fp' : role === 'manager' && u && u.office ? 'office' : role; }
// a team member may open only the screens of their menu (+ NAV_EXTRA); managers keep everything
function navAllowed(id) { if (!ME || (ME.role === 'manager' && !ME.office)) return true; return navExtra().includes(id) || navGroups(ME.role).some(([, items]) => items.some((v) => v.id === id)); }
function navGroups(role, u) {
  const V = VIEWS[role] || [], placed = new Set(), out = [];
  (navGroupDefs()[navKey(role, u)] || []).forEach(([name, ids]) => {
    // השכר שלי (pay-live.js, Orel 2026-11-21): coordinators now; sellers once their real pay model is in (Shon: his coordinator pay)
    const items = ids.map((x) => x.split(':')).filter(([id]) => id !== 'pay' || payVisible(u || ME))
      .filter(([id]) => id !== 'newleads' || navKey(role, u) !== 'coord' || ((u || ME) && (u || ME).id === 'shiran'))
      .map(([id, nm]) => { const v = V.find((w) => w.id === id); return v && nm ? Object.assign({}, v, { name: nm }) : v; }).filter(Boolean);
    items.forEach((v) => placed.add(v.id));
    if (items.length) out.push([name, items]);
  });
  const rest = V.filter((v) => !placed.has(v.id) && !navHidden().includes(v.id));
  if (rest.length && navKey(role, u) === 'manager') out.push(['כלים נוספים', rest]);   // team menus show only what is listed
  return out;
}
var navLastCur = null;   // the group of a screen you just moved to opens; after that its header can close it like any other
function renderNav(cur) {
  const c = navCounts();
  let h = '';
  const moved = cur !== navLastCur; navLastCur = cur;
  navGroups(ME.role).forEach(([name, items]) => {
    const here = items.some((v) => v.id === cur), k = ME.role + ':' + name;
    if (here && moved && navClosedMap()[k]) { delete navClosedMap()[k]; try { localStorage.setItem('myside-nav-closed', JSON.stringify(navClosedMap())); } catch (_) {} }
    const open = !navClosedMap()[k];
    h += `<button type="button" class="nav-grp${open ? ' open' : ''}" data-navgrp="${esc(name)}" aria-expanded="${open}"><span>${esc(name)}</span><i class="nav-chev" aria-hidden="true"></i></button>`;
    if (!open) return;
    items.forEach((v) => { const n = c[v.id]; h += `<a href="#${v.id}" class="${v.id === cur ? 'on' : ''}">${ic(v.ic, 17)}<span>${v.name}</span>${n ? `<span class="count">${n}</span>` : ''}</a>`; });
  });
  $('#nav').innerHTML = h;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-navgrp]');
  if (!b || !ME) return;
  const k = ME.role + ':' + b.dataset.navgrp;
  const m = navClosedMap();
  if (b.classList.contains('open')) m[k] = 1; else delete m[k];
  try { localStorage.setItem('myside-nav-closed', JSON.stringify(m)); } catch (_) {}
  render();
});
