// ---- live: "הגיע?" about an hour after each meeting (Orel 2026-11-20, team meeting item 3; server 0041 meet_due / meet_mark)
// The people on the meeting (seller + coordinator) and the managers get, about 60 minutes after the meeting's start:
//   * a small card at the bottom of the screen with the answer buttons ("אחר כך" hides it for 30 minutes),
//   * the same buttons at the top of the bell (🔔) popup, an entry in the bell list and a desktop notification.
// One tap marks it: the client's status moves in OUR system (smart statuses, as the card's own "הגיע?" buttons do),
// a note is written with who marked it, and the server keeps the answer so nobody is asked again.
// Fireberry is not written: when the team updates the meeting there, the question goes away by itself.
var MC = { items: [], busy: false, at: 0, seen: {}, snooze: {}, open: false };
var MC_ANS = {
  first: [['signed', 'הגיע וחתם', 'ss-yes'], ['follow', 'הגיע ולא חתם', ''], ['fup', 'הגיע, פולואפ', ''], ['noshow', 'לא הגיע', ''], ['moved', 'נדחתה', '']],
  plan: [['came', 'הגיע', 'ss-yes'], ['noshow', 'לא הגיע', ''], ['moved', 'נדחתה', '']],
};
var MC_TYPE = { '301': 'פגישת אפיון', '302': 'פגישת פולואפ', '305': 'פגישת זום', '307': 'פגישת תכנון' };
try { MC.snooze = JSON.parse(localStorage.getItem('myside-mc-snooze') || '{}') || {}; } catch (_) { MC.snooze = {}; }
function mcKeepSnooze() { try { localStorage.setItem('myside-mc-snooze', JSON.stringify(MC.snooze)); } catch (_) { /* private mode */ } }
function mcWho(p) { if (!p) return ''; if (/^x:/.test(p)) return p.slice(2); try { const u = USERS.find((x) => x.id === p); return u ? u.name : ''; } catch (_) { return ''; } }
function mcTime(at) { try { return new Date(at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } }
function mcDay(at) {
  try {
    const f = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const d = f(at), t = f(Date.now()), y = f(Date.now() - 864e5);
    return d === t ? 'היום' : d === y ? 'אתמול' : new Date(at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
  } catch (_) { return ''; }
}
function mcLine(m) {
  const who = mcWho(m.seller);
  return `${MC_TYPE[m.type] || 'פגישה'} ${mcDay(m.start)} ${mcTime(m.start)}${who ? ' · ' + who : ''}`;
}
function mcBtns(m) {
  return (m.type === '307' ? MC_ANS.plan : MC_ANS.first)
    .map((a) => `<button type="button" class="${a[2]}" data-mcans="${a[0]}" data-mc="${esc(m.id)}">${a[1]}</button>`).join('');
}
// the card at the bottom: my meetings first, then (managers) everyone's; one at a time, with "עוד N"
function mcDraw() {
  let box = document.getElementById('mcBox');
  const now = Date.now(), list = MC.items.filter((m) => !(MC.snooze[m.id] > now)).sort((a, b) => (b.mine - a.mine) || (a.start < b.start ? -1 : 1));
  // 0138: "הגיע לפגישה?" can be turned off in ההתראות שלי (the bell keeps the list)
  if (!list.length || typeof ME === 'undefined' || !ME || (typeof nfOn === 'function' && !nfOn('arrive'))) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'mcBox'; box.className = 'mc-box'; box.setAttribute('dir', 'rtl'); box.setAttribute('role', 'alert'); document.body.appendChild(box); }
  const m = list[0];
  // small pill by default so it never hides the card under it (Orel 2026-11-23); a tap opens the full question
  box.classList.toggle('mc-min', !MC.open);
  if (!MC.open) {
    box.innerHTML = `<button type="button" class="mc-pill" data-mcopen="1" aria-expanded="false">⏰ הגיע? ${esc(m.name || 'לקוח')}${list.length > 1 ? ' +' + (list.length - 1) : ''}</button>`;
    return;
  }
  box.innerHTML = `<div class="mc-h"><b>⏰ הפגישה עם <a href="#client-${esc(m.lead)}">${esc(m.name || 'לקוח')}</a> הסתיימה. הגיע?</b>
    <span class="mc-xs"><button type="button" class="mc-x" data-mcsnooze="${esc(m.id)}" aria-label="אחר כך">אחר כך</button><button type="button" class="mc-x" data-mcclose="1" aria-label="מזער">מזער ▾</button></span></div>
    <small>${esc(mcLine(m))}${list.length > 1 ? ' · ועוד ' + (list.length - 1) + ' לסימון' : ''}</small>
    <div class="mc-b">${mcBtns(m)}</div><small class="mc-n" aria-live="polite"></small>`;
}
// the same questions at the top of the bell popup (all of them, also the snoozed ones)
function mcBell(pop) {
  if (!pop) return;
  const old = pop.querySelector('.mc-bell'); if (old) old.remove();
  if (!MC.items.length) return;
  const h = pop.querySelector('.np-h');
  const html = `<div class="mc-bell"><div class="mc-bh">⏰ ממתינות לסימון "הגיע?" (${MC.items.length})</div>${MC.items.slice(0, 8).map((m) =>
    `<div class="mc-bi"><div><b>${esc(m.name || 'לקוח')}</b> <small>${esc(mcLine(m))}</small></div><div class="mc-b">${mcBtns(m)}</div></div>`).join('')}</div>`;
  if (h) h.insertAdjacentHTML('afterend', html); else pop.insertAdjacentHTML('afterbegin', html);
}
function mcRedraw() { mcDraw(); const pop = document.getElementById('notifPop'); if (pop && !pop.hidden) mcBell(pop); }
async function mcTick(force) {
  if (MC.busy || typeof ME === 'undefined' || !ME || typeof __LIVE === 'undefined' || !__LIVE.meetDue) return;
  if (!force && Date.now() - MC.at < 90e3) return;
  MC.busy = true; MC.at = Date.now();
  try {
    const r = await __LIVE.meetDue(), items = (r && r.items) || [];
    MC.items = items;
    let added = 0;
    for (const m of items) {
      if (MC.seen[m.id]) continue;
      MC.seen[m.id] = 1;
      S.notifs = S.notifs || [];
      if (S.notifs.some((x) => x.mcid === m.id)) continue;
      const text = `⏰ הגיע? ${m.name || 'לקוח'} · ${mcLine(m)}`;
      S.notifs.unshift({ id: newId(), to: ME.id, text, lead: m.lead, tab: 'overview', at: nowTxt(), read: false, mcid: m.id });
      added++;
      if (m.mine && (typeof nfOn !== 'function' || nfOn('arrive'))) {
        try {
          if (window.Notification && Notification.permission === 'granted') {
            const n = new Notification('הגיע לפגישה?', { body: (m.name || 'לקוח') + ' · ' + mcLine(m), tag: 'mc-' + m.id, lang: 'he', dir: 'rtl' });
            n.onclick = () => { window.focus(); n.close(); };
          }
        } catch (_) { /* notifications blocked */ }
      }
    }
    if (added) { save(); if (typeof bellDot === 'function') bellDot(); }
    mcRedraw();
  } catch (_) { /* next tick */ } finally { MC.busy = false; }
}
// what the answer does to the client in our system (same rules as the card's own "הגיע?" buttons)
function mcApply(m, a) {
  const l = S.leads.find((x) => x.id === m.lead);
  if (!l) return '';
  const by = ', סימן ' + (ME ? ME.name : ''), cur = typeof ssCur === 'function' ? ssCur(l) : '';
  const note = (x) => { l.notes = l.notes || []; l.notes.push({ t: nowTxt(), at: new Date().toISOString(), x }); l.touch = 0.05; };
  const tpe = MC_TYPE[m.type] || 'פגישה', when = mcDay(m.start) + ' ' + mcTime(m.start);
  if (m.type === '307') {
    if (a === 'came') {
      l.attended = true;
      if (!['supp', 'deal', 'lost'].includes(cur)) { ssSet(l, 'supp', 'הגיע לפגישת התכנון ' + when + by); l.next = { d: 2, type: 'call', text: 'המשך ליווי: תוכנית עסקה וספקים' }; }
      else note('הגיע לפגישת התכנון ' + when + by);
      return 'נשמר: הגיע לפגישת התכנון';
    }
    if (a === 'noshow') { note('לא הגיע לפגישת התכנון ' + when + by); l.next = { d: 0, type: 'call', text: 'לקבוע מחדש פגישת תכנון' }; l.done = false; return 'נפתחה משימה: לקבוע מחדש פגישת תכנון'; }
    note('פגישת התכנון ' + when + ' נדחתה' + by); l.next = { d: 0, type: 'meeting', text: 'לקבוע מועד חדש לפגישת התכנון' }; l.done = false;
    return 'נפתחה משימה: לקבוע מועד חדש';
  }
  if (a === 'signed') { l.attended = true; ssSet(l, 'supp', 'הגיע ל' + tpe + ' ' + when + ' וחתם' + by); return 'מעולה, סומן הגיע וחתם'; }
  if (a === 'follow') { l.attended = true; ssSet(l, 'nosign', 'הגיע ל' + tpe + ' ' + when + ' ולא חתם' + by); return 'נשמר: הגיע ולא חתם'; }
  // Orel 2026-11-24: "פולואפ" = the meeting took place (counts as arrived, like Fireberry's meeting result "פולואפ"),
  // nothing decided yet; the client moves to status פולואפ (shown "· אחרי פגישה") with a follow-up task.
  if (a === 'fup') {
    l.attended = true; ssSet(l, 'follow', 'הגיע ל' + tpe + ' ' + when + ', ממשיך לפולואפ' + by);
    l.next = { d: 2, type: 'call', text: 'פולואפ אחרי פגישה' };
    return 'נשמר: הגיע, עבר לפולואפ';
  }
  if (a === 'noshow') {
    ssSet(l, 'resched', 'לא הגיע ל' + tpe + ' ' + when + by);   // Orel 2026-11-29: תיאום מחדש
    l.next = { d: 0, type: 'call', text: 'לקבוע פגישה מחדש' }; l.noshow = (l.noshow || 0) + 1;
    return 'נפתחה משימה: לקבוע פגישה מחדש';
  }
  note(tpe + ' ' + when + ' נדחתה' + by); l.next = { d: 0, type: 'meeting', text: 'לקבוע מועד חדש לפגישה' }; l.done = false;
  return 'נפתחה משימה: לקבוע מועד חדש';
}
async function mcMark(id, a, btn) {
  const m = MC.items.find((x) => x.id === id);
  if (!m) return;
  const wrap = btn && btn.closest('.mc-box,.mc-bi'), n = wrap && wrap.querySelector('.mc-n');
  if (wrap) wrap.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    await __LIVE.meetMark(id, a === 'fup' ? 'came' : a);   // the server keeps 'came' for פולואפ (took place)
    const msg = mcApply(m, a);
    MC.items = MC.items.filter((x) => x.id !== id);
    (S.notifs || []).forEach((x) => { if (x.mcid === id) x.read = true; });
    save(); mcRedraw();
    if (typeof render === 'function' && ['client', 'leads', 'newleads', 'home', 'my'].includes(typeof cur === 'function' ? cur() : '')) render();
    toast(msg || 'נשמר ✓');
  } catch (e) {
    if (wrap) wrap.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    if (n) n.textContent = 'השמירה נכשלה. נסו שוב.'; else toast('השמירה נכשלה. נסו שוב.');
  }
}
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-mcopen],[data-mcclose]');
  if (o) { e.stopPropagation(); MC.open = !!o.dataset.mcopen; mcDraw(); if (typeof rsDraw === 'function') rsDraw(); return; }
  const b = e.target.closest('[data-mcans],[data-mcsnooze]');
  if (b) {
    e.stopPropagation();
    if (b.dataset.mcsnooze) { MC.snooze[b.dataset.mcsnooze] = Date.now() + 30 * 60e3; mcKeepSnooze(); MC.open = false; mcDraw(); toast('נזכיר שוב בעוד חצי שעה. נמצא גם בפעמון 🔔'); return; }
    mcMark(b.dataset.mc, b.dataset.mcans, b);
    return;
  }
  // the card's own "הגיע?" buttons answer the same question: mark it on the server too
  const c = e.target.closest('[data-ccmeet]');
  if (c) {
    const a = { yes: 'signed', fu: 'follow', fup: 'came', no: 'noshow', moved: 'moved' }[c.dataset.ccmeet];
    MC.items.filter((m) => m.lead === c.dataset.id && m.type !== '307').forEach((m) => {
      __LIVE.meetMark(m.id, a).then(() => { MC.items = MC.items.filter((x) => x.id !== m.id); mcRedraw(); }, () => {});
    });
  }
}, true);
setInterval(() => { if (!document.hidden) mcTick(); }, 30e3);
setInterval(() => { if (!document.hidden) mcDraw(); }, 60e3);   // a snooze that ran out shows the card again
setTimeout(function first() { if (typeof ME !== 'undefined' && ME) mcTick(true); else setTimeout(first, 2000); }, 4000);
window.__mc = { tick: mcTick, open: () => { MC.open = true; mcDraw(); }, notifs: () => (S.notifs || []).filter((x) => x.mcid) };   // for the e2e test
