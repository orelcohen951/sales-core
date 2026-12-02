// רענון בלי לטעון את הדף + "נכנס לכם ליד חדש" (Orel 2026-11-24).
// 1. Every 30 seconds (60 when the tab is in the background) the browser asks the server for leads that changed since the
//    last look (__LIVE.freshLeads: only rows this person may see, and only rows with no unsaved edits here). Lead-driven
//    screens redraw by themselves when nothing is being typed. The ⟳ button in the header does the same at once and also
//    reloads the dashboards that keep their own numbers (my dashboard, team KPIs, control room, weekly report).
// 2. A lead that reaches this browser for the first time and is really new (entered in the last 3 hours, or handed over
//    as "ליד חדש"), or an existing card with a new inquiry, shows a banner "נכנס לכם ליד חדש" with a short sound.
//    Who sees it: managers for every new lead; everyone else only for leads that are theirs (rep / coordinator). The
//    server already sends each person only the leads they may see, so a coordinator never hears about someone else's lead.
var LS = { busy: false, at: 0, n: 0, q: [], t: null, title: '', mute: false, started: false };
try { LS.mute = localStorage.getItem('myside-nl-mute') === '1'; } catch (_) {}
// screens that redraw by themselves on a change (lists; the dashboards with counting numbers keep their own timers)
var LS_AUTO = ['leads', 'newleads', 'queue', 'deals', 'cal', 'trk', 'suppliers'];
// a quiet redraw: no fade-in, so a list that updates while someone reads it does not blink
function lsQuiet() { render(); const V = document.getElementById('view'); if (V) V.classList.remove('swap'); }
function lsMine(l) {
  if (typeof isMgr === 'function' && isMgr()) return true;
  const mine = (typeof __LIVE !== 'undefined' && __LIVE.myPersonas ? __LIVE.myPersonas() : []).concat(ME && ME.id ? [ME.id] : []);
  return !!l && (mine.includes(l.rep) || mine.includes(l.coord));
}
// Fireberry times are Israel local time labelled Z; compare them with "now" written the same way
function lsNowIL() { try { return Date.parse(new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T') + 'Z'); } catch (_) { return Date.now(); } }
function lsRecent(l) {
  const H3 = 3 * 36e5;
  if (l.fb && l.fb.createdAt) { const t = Date.parse(String(l.fb.createdAt)); if (Number.isFinite(t) && lsNowIL() - t < H3) return true; }
  if (!l.fb) {
    const t = Date.parse(l.createdAt || (l.wa && l.wa.firstAt) || '');
    if (Number.isFinite(t)) { if (Date.now() - t < H3) return true; }
    else if (l.created === 0) return true;
  }
  // handed over by a manager as "ליד חדש" (lead_assign): new for the person who gets it
  return !(typeof isMgr === 'function' && isMgr()) && l.stage === 'new';
}
function lsBackRecent(l) { const t = Date.parse(String(l.inqAt || '')); return Number.isFinite(t) && lsNowIL() - t < 3 * 36e5; }
function lsSafe() {
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return false;
  if (document.querySelector('.k-row[open],.sup-form,.sup-add,dialog[open]')) return false;
  return true;
}
// fold server rows into S.leads; returns how many changed
function lsMerge(rows) {
  let n = 0;
  if (!rows || !rows.length) return 0;
  const idx = new Map(S.leads.map((l, i) => [l.id, i]));
  rows.forEach((l) => {
    if (!l || !l.id) return;
    const i = idx.get(l.id);
    if (i == null) { S.leads.push(l); idx.set(l.id, S.leads.length - 1); n++; } else if (S.leads[i] !== l) { S.leads[i] = l; n++; }
  });
  return n;
}
function lsSync(manual) {
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.freshLeads || !ME) return Promise.resolve(0);
  if (LS.busy) return LS.busy;
  LS.busy = __LIVE.freshLeads(new Set(S.leads.map((l) => l.id)), new Map(S.leads.map((l) => [l.id, l])))
    .then((rows) => lsMerge(rows), (e) => { console.warn('[live] refresh', e); if (manual) throw e; return 0; })
    .then((n) => {
      LS.at = Date.now(); LS.n = n;
      lsEvents();
      if (n && !manual && LS_AUTO.includes(cur()) && lsSafe()) lsQuiet();
      lsBtn();
      return n;
    })
    .finally(() => { LS.busy = false; });
  return LS.busy;
}
// the alert: leads the other checks brought in count too (they all go through __LIVE.freshLeads)
function lsEvents() {
  if (!__LIVE.takeLeadEvents) return;
  const ev = __LIVE.takeLeadEvents();
  if (!ev.length || __LIVE.viewAs) return;
  const fresh = [];
  ev.forEach((x) => {
    const l = S.leads.find((y) => y.id === x.id);
    if (!l || !lsMine(l)) return;
    if (x.kind === 'new' ? lsRecent(l) : lsBackRecent(l)) fresh.push({ l, back: x.kind === 'back' });
  });
  if (!fresh.length) return;
  fresh.forEach((f) => { if (!LS.q.some((g) => g.l.id === f.l.id)) LS.q.push(f); });
  lsShow(); lsBeep();
  if (document.hidden) { if (!LS.title) LS.title = document.title; document.title = `🆕 ${LS.q.length > 1 ? LS.q.length + ' לידים חדשים' : 'ליד חדש'} · ${LS.title}`; }
}
function lsSrc(l) { return (l.fb && l.fb.srcName) || l.source || (String(l.id).startsWith('WA-') ? 'וואטסאפ' : String(l.id).startsWith('IG-') ? 'אינסטגרם' : ''); }
function lsShow() {
  let box = document.getElementById('nlAlert');
  if (!box) { box = document.createElement('div'); box.id = 'nlAlert'; box.setAttribute('role', 'alert'); document.body.appendChild(box); }
  const q = LS.q, one = q.length === 1 ? q[0] : null, mgr = typeof isMgr === 'function' && isMgr();
  const who = one ? `${esc(one.l.name || 'ליד חדש')}${lsSrc(one.l) ? ` · <small>${esc(lsSrc(one.l))}</small>` : ''}${one.back ? ' · <small>פנייה חוזרת</small>' : ''}` : q.slice(0, 3).map((f) => esc(f.l.name || 'ליד')).join(', ') + (q.length > 3 ? ' ועוד' : '');
  box.innerHTML = `<div class="nla-ic" aria-hidden="true">🆕</div>
    <div class="nla-t"><b>${one ? 'נכנס לכם ליד חדש' : `נכנסו לכם ${q.length} לידים חדשים`}</b><span>${who}</span></div>
    <div class="nla-b">${one ? `<button type="button" class="btn pri sm" data-nla="open">לכרטיס</button>` : `<button type="button" class="btn pri sm" data-nla="list">${mgr ? 'ללידים החדשים' : 'לרשימה שלי'}</button>`}
    <button type="button" class="nla-x" data-nla="mute" title="${LS.mute ? 'הפעלת צליל' : 'השתקת צליל'}" aria-label="${LS.mute ? 'הפעלת צליל' : 'השתקת צליל'}">${LS.mute ? '🔕' : '🔔'}</button>
    <button type="button" class="nla-x" data-nla="close" title="סגירה" aria-label="סגירה">✕</button></div>`;
  box.classList.add('show');
  clearTimeout(LS.t); LS.t = setTimeout(lsHide, 60000);
}
function lsHide() { const box = document.getElementById('nlAlert'); if (box) box.classList.remove('show'); LS.q = []; clearTimeout(LS.t); }
var LS_AC = null;
function lsBeep() {
  if (LS.mute) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    LS_AC = LS_AC || new AC(); const ac = LS_AC; if (ac.state === 'suspended') ac.resume();
    [[880, 0], [1320, 0.16]].forEach(([f, s]) => {
      const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + s;
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      o.start(t0); o.stop(t0 + 0.4);
    });
  } catch (_) { /* no sound here */ }
}
// a click anywhere unlocks sound for later (browsers allow audio only after the person touched the page)
document.addEventListener('pointerdown', () => { try { if (!LS_AC && !LS.mute) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) LS_AC = new AC(); } else if (LS_AC && LS_AC.state === 'suspended') LS_AC.resume(); } catch (_) {} }, { once: false, passive: true });
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-nla]'); if (!b) return;
  const act = b.dataset.nla;
  if (act === 'mute') { LS.mute = !LS.mute; try { localStorage.setItem('myside-nl-mute', LS.mute ? '1' : '0'); } catch (_) {} lsShow(); if (!LS.mute) lsBeep(); return; }
  if (act === 'open' && LS.q[0]) location.hash = 'client-' + LS.q[0].l.id;
  if (act === 'list') location.hash = (typeof isMgr === 'function' && isMgr()) ? 'newleads' : 'mydash';
  lsHide();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { if (LS.title) { document.title = LS.title; LS.title = ''; } if (Date.now() - LS.at > 15000) lsSync(false); }
});
// ⟳ in the header
function lsAgo() { if (!LS.at) return ''; const m = Math.round((Date.now() - LS.at) / 60000); return m < 1 ? 'עודכן עכשיו' : `עודכן לפני ${m} דק׳`; }
function lsBtn() { const b = document.getElementById('syncBtn'); if (b) b.title = 'רענון נתונים בלי לטעון את הדף' + (LS.at ? ' · ' + lsAgo() : ''); }
function lsReloadScreen() {
  const v = cur();
  try {
    if (v === 'mydash' && typeof mdLoad === 'function') mdLoad();
    else if (v === 'kpi' && typeof kLoad === 'function') kLoad();
    else if (v === 'targets' && typeof cdLoad === 'function') cdLoad();
    else if (v === 'weekly' && typeof orLoad === 'function') orLoad();
    if (v === 'home' && typeof cdHomeRefresh === 'function') cdHomeRefresh();
    if (typeof dealLoad === 'function') dealLoad();
    if (typeof mcTick === 'function') mcTick(true);
    if (typeof rsTick === 'function') rsTick(true);
  } catch (e) { console.warn('[live] screen reload', e); }
}
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('#syncBtn'); if (!b) return;
  if (b.classList.contains('spin')) return;
  b.classList.add('spin');
  const t0 = Date.now();
  lsSync(true).then((n) => {
    lsReloadScreen();
    if (cur() !== 'client' || lsSafe()) render();
    toast(n ? `הנתונים עודכנו · ${n} ${n === 1 ? 'כרטיס התעדכן' : 'כרטיסים התעדכנו'}` : 'הנתונים מעודכנים ✓');
  }, () => toast('הרענון לא הצליח. בדקו חיבור לאינטרנט ונסו שוב.'))
    .finally(() => setTimeout(() => b.classList.remove('spin'), Math.max(0, 600 - (Date.now() - t0))));
});
setInterval(() => {
  if (typeof ME === 'undefined' || !ME) return;
  const gap = document.hidden ? 60e3 : 30e3;
  if (Date.now() - LS.at >= gap - 500) lsSync(false);
  lsBtn();
}, 10e3);
