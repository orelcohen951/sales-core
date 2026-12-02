// ---- live: a client asked on WhatsApp to postpone / cancel a meeting (Orel 2026-11-23; server 0073 resched_due / resched_done)
// The server reads every incoming message on the company WhatsApp (Bulldog). When it asks to postpone, move or cancel and
// the client has a meeting that is still "נקבעה" in the next 14 days, it opens one request, writes a note + today's step on
// the client and sends a phone push. Here the meeting's seller + coordinator, the client's seller + coordinator and the
// managers get: a card at the bottom ("אחר כך" hides it for 30 minutes), the same buttons at the top of the bell (🔔),
// an entry in the bell list and a desktop notification.
// It goes away when the meeting is updated in Fireberry (new time or status), or when someone marks it here.
var RS = { items: [], busy: false, at: 0, seen: {}, snooze: {} };
var RS_ANS = [['moved', 'שינוי מועד', 'ss-yes'], ['kept', 'נשאר במועד', ''], ['cancel', 'הפגישה בוטלה', '']];
try { RS.snooze = JSON.parse(localStorage.getItem('myside-rs-snooze') || '{}') || {}; } catch (_) { RS.snooze = {}; }
function rsKeepSnooze() { try { localStorage.setItem('myside-rs-snooze', JSON.stringify(RS.snooze)); } catch (_) { /* private mode */ } }
function rsWho(p) { if (!p) return ''; if (/^x:/.test(p)) return p.slice(2); try { const u = USERS.find((x) => x.id === p); return u ? u.name : ''; } catch (_) { return ''; } }
function rsWhen(at) {
  try {
    const f = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const d = f(at), t = f(Date.now()), tm = f(Date.now() + 864e5);
    const day = d === t ? 'היום' : d === tm ? 'מחר' : new Date(at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric' });
    return day + ' ' + new Date(at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
  } catch (_) { return ''; }
}
function rsVerb(m) { return m.intent === 'cancel' ? 'לבטל' : 'לדחות'; }
function rsLine(m) { const w = rsWho(m.seller); return `הפגישה ${rsWhen(m.start)}${w ? ' עם ' + w : ''}`; }
function rsBtns(m) { return RS_ANS.map((a) => `<button type="button" class="${a[2]}" data-rsans="${a[0]}" data-rs="${m.id}">${a[1]}</button>`).join(''); }
function rsQuote(m) { const b = String(m.body || ''); return '"' + (b.length > 160 ? b.slice(0, 157) + '…' : b) + '"'; }
function rsDraw() {
  let box = document.getElementById('rsBox');
  const now = Date.now(), list = RS.items.filter((m) => !(RS.snooze[m.id] > now)).sort((a, b) => (b.mine - a.mine) || (a.start < b.start ? -1 : 1));
  if (!list.length || typeof ME === 'undefined' || !ME) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'rsBox'; box.className = 'mc-box rs-box'; box.setAttribute('dir', 'rtl'); box.setAttribute('role', 'alert'); document.body.appendChild(box); }
  const m = list[0];
  box.innerHTML = `<div class="mc-h"><b>📅 <a href="#client-${esc(m.lead)}">${esc(m.name || 'לקוח')}</a> ביקש בוואטסאפ ${rsVerb(m)} את הפגישה</b>
    <button type="button" class="mc-x" data-rssnooze="${m.id}" aria-label="אחר כך">אחר כך</button></div>
    <div class="rs-q">${esc(rsQuote(m))}</div>
    <small>${esc(rsLine(m))} · לתאם מועד חדש${list.length > 1 ? ' · ועוד ' + (list.length - 1) : ''}</small>
    <div class="mc-b">${rsBtns(m)}</div><small class="mc-n" aria-live="polite"></small>`;
  const mc = document.getElementById('mcBox');   // "הגיע?" card is open too: stack above it
  box.style.bottom = mc ? `calc(${mc.offsetHeight + 28}px + env(safe-area-inset-bottom,0px))` : '';
}
function rsBell(pop) {
  if (!pop) return;
  const old = pop.querySelector('.rs-bell'); if (old) old.remove();
  if (!RS.items.length) return;
  const h = pop.querySelector('.np-h');
  const html = `<div class="mc-bell rs-bell"><div class="mc-bh">📅 לקוחות שביקשו לדחות פגישה (${RS.items.length})</div>${RS.items.slice(0, 8).map((m) =>
    `<div class="mc-bi"><div><a href="#client-${esc(m.lead)}"><b>${esc(m.name || 'לקוח')}</b></a> <small>${esc(rsLine(m))}</small></div><div class="rs-q">${esc(rsQuote(m))}</div><div class="mc-b">${rsBtns(m)}</div></div>`).join('')}</div>`;
  if (h) h.insertAdjacentHTML('afterend', html); else pop.insertAdjacentHTML('afterbegin', html);
}
function rsRedraw() { rsDraw(); const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) rsBell(pop); }
async function rsTick(force) {
  if (RS.busy || typeof ME === 'undefined' || !ME || typeof __LIVE === 'undefined' || !__LIVE.reschedDue) return;
  if (!force && Date.now() - RS.at < 60e3) return;
  RS.busy = true; RS.at = Date.now();
  try {
    const r = await __LIVE.reschedDue(), items = (r && r.items) || [];
    RS.items = items;
    let added = 0;
    for (const m of items) {
      if (RS.seen[m.id]) continue;
      RS.seen[m.id] = 1;
      S.notifs = S.notifs || [];
      if (S.notifs.some((x) => x.rsid === m.id)) continue;
      S.notifs.unshift({ id: newId(), to: ME.id, text: `📅 ${m.name || 'לקוח'} ביקש ${rsVerb(m)} · ${rsLine(m)}`, lead: m.lead, tab: 'wa', at: nowTxt(), read: false, rsid: m.id });
      added++;
      if (m.mine) {
        try {
          if (window.Notification && Notification.permission === 'granted') {
            const n = new Notification('לקוח ביקש ' + rsVerb(m) + ' פגישה', { body: (m.name || 'לקוח') + ': ' + rsQuote(m), tag: 'rs-' + m.id, lang: 'he', dir: 'rtl' });
            n.onclick = () => { window.focus(); location.hash = '#client-' + m.lead; n.close(); };
          }
        } catch (_) { /* notifications blocked */ }
      }
    }
    if (added) { save(); if (typeof bellDot === 'function') bellDot(); }
    rsRedraw();
  } catch (_) { /* next tick */ } finally { RS.busy = false; }
}
function rsApply(m, a, res) {
  const l = S.leads.find((x) => x.id === m.lead);
  if (!l) return '';
  const by = ' (' + (ME ? ME.name : '') + ')', when = rsWhen(m.start);
  l.notes = l.notes || [];
  const x = a === 'moved' ? 'בקשת הדחייה טופלה: נקבע מועד חדש במקום ' + when + by
    : a === 'kept' ? 'בקשת הדחייה נבדקה: הפגישה נשארת ' + when + by
      : 'הפגישה ' + when + ' בוטלה לבקשת הלקוח' + by;
  l.notes.push({ t: nowTxt(), at: new Date().toISOString(), x });
  l.touch = 0.05;
  if (a === 'cancel') {
    // 0173 (Orel 30/11 "תמרה לא מצליחה לבטל פגישה"): the server cancelled the meeting itself (calendar + client reminders)
    const gone = res && res.cancelled;
    if (gone && l.meet && (!l.meet.mId || String(l.meet.mId) === String(gone))) { l.meet = null; l.mst = 'cancel'; if (l.stage === 'meeting') l.stage = 'contact'; }
    l.next = { d: 1, type: 'call', text: 'לברר אם לקבוע פגישה חדשה' }; l.done = false;
    return (gone ? 'הפגישה בוטלה והתזכורות ללקוח נעצרו. ' : 'נשמר. ') + 'נפתחה משימה למחר: לברר אם לקבוע פגישה חדשה';
  }
  return 'נשמר ✓';
}
async function rsMark(id, a, btn) {
  const m = RS.items.find((x) => String(x.id) === String(id));
  if (!m) return;
  const wrap = btn && btn.closest('.mc-box,.mc-bi'), n = wrap && wrap.querySelector('.mc-n');
  if (wrap) wrap.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    const res = await __LIVE.reschedDone(m.id, a);
    const msg = rsApply(m, a, res);
    RS.items = RS.items.filter((x) => x.id !== m.id);
    (S.notifs || []).forEach((x) => { if (x.rsid === m.id) x.read = true; });
    save(); rsRedraw();
    if (typeof render === 'function' && ['client', 'leads', 'newleads', 'home', 'my'].includes(typeof cur === 'function' ? cur() : '')) render();
    toast(msg || 'נשמר ✓');
  } catch (e) {
    if (wrap) wrap.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    if (n) n.textContent = 'השמירה נכשלה. נסו שוב.'; else toast('השמירה נכשלה. נסו שוב.');
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rsans],[data-rssnooze]');
  if (!b) return;
  e.stopPropagation();
  if (b.dataset.rssnooze) { RS.snooze[b.dataset.rssnooze] = Date.now() + 30 * 60e3; rsKeepSnooze(); rsDraw(); toast('נזכיר שוב בעוד חצי שעה. נמצא גם בפעמון 🔔'); return; }
  // Orel 30/11 "שינוי מועד יבטל את הישן וירשום ביומן את החדש": "שינוי מועד" opens the real move (meet_move) on the
  // meeting itself, so the old time does not stay in the calendar / Google / Fireberry. The request closes after the move.
  if (b.dataset.rsans === 'moved' && rsMoveOpen(b.dataset.rs)) return;
  rsMark(b.dataset.rs, b.dataset.rsans, b);
}, true);
function rsMoveOpen(id) {
  const m = RS.items.find((x) => String(x.id) === String(id)); if (!m) return false;
  const l = (S.leads || []).find((x) => x.id === m.lead);
  if (!l || !l.meet || !l.meet.mId || typeof fbkMoveStart !== 'function') return false;
  fbkMoveStart(l.id);
  if (typeof calBook !== 'undefined' && calBook) calBook.rs = m.id;
  RS.snooze[m.id] = Date.now() + 10 * 60e3; rsKeepSnooze(); rsDraw();
  const pop = document.getElementById('notifPop'); if (pop) pop.hidden = true;
  toast('בחרו מועד חדש. הפגישה עוברת למועד החדש, והישנה לא נשארת ביומן');
  return true;
}
// called by fbkMove after a successful move that was opened from a request
async function rsMovedDone(id) {
  try { await __LIVE.reschedDone(id, 'moved'); } catch (_) { /* already closed by the move */ }
  RS.items = RS.items.filter((x) => String(x.id) !== String(id));
  (S.notifs || []).forEach((x) => { if (String(x.rsid) === String(id)) x.read = true; });
  delete RS.snooze[id]; rsKeepSnooze(); rsRedraw();
}
setInterval(() => { if (!document.hidden) rsTick(); }, 30e3);
setInterval(() => { if (!document.hidden) rsDraw(); }, 60e3);
setTimeout(function first() { if (typeof ME !== 'undefined' && ME) rsTick(true); else setTimeout(first, 2000); }, 5000);
window.__rs = { tick: rsTick, items: () => RS.items, notifs: () => (S.notifs || []).filter((x) => x.rsid) };   // for the e2e test
