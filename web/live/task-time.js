/* משימות עם תאריך ושעה חופשיים (Orel 2026-11-22: "תעשה משימות עם טווח פתוח תאריך ושעה פשוט עדיף").
   The demo's task picker had 4 fixed choices (היום / מחר / בעוד 3 ימים / בעוד שבוע) kept as "days from now" (t.d).
   A new task now keeps its real moment: t.at = "YYYY-MM-DDTHH:MM" (Israel time; time optional = "YYYY-MM-DD"), plus who set it (t.by).
   - t.d of a task with t.at is always computed from t.at (tkD), so "היום / באיחור / מחר" never goes stale.
   - Old tasks and the ones the automations open keep t.d (live.js ages it like the next step).
   - The tasks screen sorts by day and then hour; the client card and the tasks screen show the hour.
   - A task with an hour shows in the calendar of whoever set it (not as "busy" for booking), and at its time
     the person who set it gets a reminder on the screen (once per device).
   Fireberry does not hold these tasks (the sync writes tasks:[] only on a new lead), so nothing there changes. */
function tkD(t) {
  if (t && typeof t.at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(t.at)) return Math.round((Date.parse(t.at.slice(0, 10)) - Date.parse(TODAY_ISO)) / 864e5);
  return t && typeof t.d === 'number' ? t.d : 0;
}
function tkT(t) { return t && typeof t.at === 'string' && /T\d{2}:\d{2}/.test(t.at) ? t.at.slice(11, 16) : ''; }
function tkDate(at) { const [y, m, d] = String(at).slice(0, 10).split('-'); return `${+d}/${+m}`; }
// "היום 14:30", "מחר 09:00", "יום ג׳ 25/11 · 14:30", "באיחור · 20/11 10:00"; tasks without t.at: the demo's words
function tkWhen(t) {
  if (!t || !t.at) return dayTxt(tkD(t));
  const d = tkD(t), h = tkT(t);
  let w;
  if (d < 0) w = 'באיחור · ' + tkDate(t.at);
  else if (d === 0) w = 'היום';
  else if (d === 1) w = 'מחר';
  else if (d < 7) w = new Date(t.at.slice(0, 10) + 'T00:00').toLocaleDateString('he-IL', { weekday: 'short' }) + ' ' + tkDate(t.at);
  else w = tkDate(t.at);
  return h ? `${w} · ${h}` : w;
}
function tkLate(t) { if (!t || t.done) return false; const d = tkD(t); if (d < 0) return true; if (d > 0 || !tkT(t)) return false;
  const n = new Date(); return tm(tkT(t)) <= n.getHours() * 60 + n.getMinutes(); }
// tasks screen: day, then hour (no hour = start of the day), then as before
function tkCmp(a, b) { return (a.d - b.d) || ((a.t || '') < (b.t || '') ? -1 : (a.t || '') > (b.t || '') ? 1 : 0); }
// the picker's defaults: today at the next whole hour; after 22:00 tomorrow 10:00
function tkDef() { const n = new Date(), h = n.getHours() + 1;
  if (h >= 23) { const x = new Date(TODAY); x.setDate(x.getDate() + 1); return { date: iso(x), time: '10:00' }; }
  return { date: TODAY_ISO, time: String(h).padStart(2, '0') + ':00' }; }
function tkPicker(id) { const v = Object.assign(tkDef(), tkDraft()[id] || {});   // a half-filled form survives a redraw (task-who.js)
  return `<input type="date" id="nt-date-${id}" class="sel" min="${TODAY_ISO}" value="${v.date}" aria-label="תאריך המשימה"><input type="time" id="nt-time-${id}" class="sel" step="300" value="${v.time}" aria-label="שעת המשימה">`; }
// the new task's time from the picker; null = not valid (toast says why)
function tkRead(id) {
  const de = $('#nt-date-' + id), te = $('#nt-time-' + id), date = de && de.value, time = te && te.value;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('בחרו תאריך למשימה'); return null; }
  if (date < TODAY_ISO) { toast('התאריך כבר עבר. בחרו היום או תאריך מאוחר יותר'); return null; }
  if (time && !/^\d{2}:\d{2}$/.test(time)) { toast('השעה לא תקינה'); return null; }
  const at = time ? date + 'T' + time : date;
  return { at, d: tkD({ at }), by: ME && ME.id };
}

// calendar (Orel 2026-11-26 "סימון v לכל אחד ביומן האישי שלו אם הוא רוצה לראות את המשימות של עצמו ביומן"):
// each person ticks "המשימות שלי ביומן" for themselves (saved per user, 0141 user_ui). Ticked: their own open tasks show in
// their calendar column, at the task's hour, or as a short line at 08:00 when the task has a day but no hour. Not ticked: none.
// Other people's tasks never show. Cached for a moment because evs() runs many times per draw.
var CTK_ = null;
function ctkS() {
  if (CTK_ && CTK_.me === (ME && ME.id)) return CTK_;
  const me = ME && ME.id; let on = false;
  try { on = localStorage.getItem('calTasks:' + me) === '1'; } catch (_) {}
  CTK_ = { me, on, asked: false };
  if (me && typeof __LIVE !== 'undefined' && __LIVE && __LIVE.uiGet) {
    CTK_.asked = true; const s = CTK_;
    __LIVE.uiGet().then((p) => { if (CTK_ !== s || !p || typeof p.cal_tasks !== 'boolean' || p.cal_tasks === s.on) return;
      s.on = p.cal_tasks; try { localStorage.setItem('calTasks:' + me, s.on ? '1' : '0'); } catch (_) {}
      tkDirty(); try { render(); } catch (_) {} }, () => {});
  }
  return CTK_;
}
function ctkBox() { return `<label class="cal-tk"><input type="checkbox" data-x="caltk" ${ctkS().on ? 'checked' : ''}> המשימות שלי ביומן</label>`; }
document.addEventListener('change', (e) => {
  const c = e.target; if (!c || c.dataset == null || c.dataset.x !== 'caltk') return;
  const s = ctkS(); s.on = !!c.checked;
  try { localStorage.setItem('calTasks:' + s.me, s.on ? '1' : '0'); } catch (_) {}
  if (typeof __LIVE !== 'undefined' && __LIVE && __LIVE.uiSet && !(typeof VA !== 'undefined' && VA && VA.on)) __LIVE.uiSet('cal_tasks', s.on).catch(() => {});
  tkDirty(); render();
  toast(s.on ? 'המשימות שלך מופיעות עכשיו ביומן' : 'המשימות הוסתרו מהיומן');
});
var TKC_ = null;
function tkEvents() {
  if (TKC_ && Date.now() - TKC_.at < 1500) return TKC_.v;
  const out = [];
  if (typeof ME !== 'undefined' && ME && ctkS().on) {
    const me = tkMe();
    S.leads.forEach((l) => (l.tasks || []).forEach((t) => {
      if (!t || t.done) return;
      const o = tkOwner(t) || l.rep; if (!o || !me.includes(tkP(o))) return;
      const who = typeof ctWho === 'function' ? ctWho(o) : o; if (!calP(who)) return;
      const date = t.at && /^\d{4}-\d{2}-\d{2}/.test(t.at) ? t.at.slice(0, 10) : typeof t.d === 'number' ? isoAdd(TODAY_ISO, t.d) : '';
      if (!date) return;
      const h = tkT(t);
      out.push({ id: 'tk' + l.id + '_' + t.id, date, time: h || '08:00', dur: 20, who, t: `${h ? '' : 'משימה ליום · '}${t.text} · ${l.name}`, k: 'task', lid: l.id, ttl: false });
    }));
  }
  TKC_ = { at: Date.now(), v: out };
  return out;
}
function tkDirty() { TKC_ = null; }

// on-screen reminder at the task's time, for whoever set it; once per task per device
var TKR_ = null;
function tkRemind() {
  if (typeof ME === 'undefined' || !ME || !S || !S.leads) return;
  if (typeof VA !== 'undefined' && VA && VA.on) return;   // a manager looking as someone else does not get their reminders
  let seen; try { seen = JSON.parse(localStorage.getItem('tkRem') || '{}'); } catch (_) { seen = {}; }
  const n = new Date(), nowM = n.getHours() * 60 + n.getMinutes(), due = [];
  S.leads.forEach((l) => (l.tasks || []).forEach((t) => {
    if (t.done || !tkMe().includes(tkP(tkOwner(t))) || !tkT(t) || tkD(t) !== 0) return;   // for whoever the task is for
    const m = tm(tkT(t)), k = l.id + '_' + t.id + '_' + t.at;
    if (m <= nowM && nowM - m <= 120 && !seen[k]) { seen[k] = Date.now(); due.push([l, t]); }
  }));
  if (!due.length || (typeof nfOn === 'function' && !nfOn('task_at'))) return;   // 0138: turned off in ההתראות שלי
  const cut = Date.now() - 3 * 864e5; Object.keys(seen).forEach((k) => { if (seen[k] < cut) delete seen[k]; });
  try { localStorage.setItem('tkRem', JSON.stringify(seen)); } catch (_) {}
  const [l, t] = due[0];
  tkToast(due.length > 1 ? `⏰ ${due.length} משימות לעכשיו · ${t.text} (${l.name}) ועוד` : `⏰ תזכורת ${tkT(t)} · ${t.text} · ${l.name}`, l.id);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification('My Side · תזכורת למשימה', { body: `${tkT(t)} · ${t.text} · ${l.name}`, tag: 'tk' + l.id + t.id }); } catch (_) {}
  }
}
function tkToast(msg, lid) {
  let b = document.getElementById('tkRemBox');
  if (!b) { b = document.createElement('div'); b.id = 'tkRemBox'; b.className = 'tk-rem'; b.setAttribute('role', 'alert'); document.body.appendChild(b); }
  b.innerHTML = `<span>${esc(msg)}</span><button type="button" class="btn sm dark" data-tkgo="${esc(lid)}">לכרטיס</button><button type="button" class="ibtn" data-tkx="1" aria-label="סגירה">${ic('x')}</button>`;
  b.classList.add('show');
}
document.addEventListener('click', (e) => {
  const g = e.target.closest && e.target.closest('[data-tkgo],[data-tkx]'); if (!g) return;
  const b = document.getElementById('tkRemBox'); if (b) b.classList.remove('show');
  if (g.dataset.tkgo) goClient(g.dataset.tkgo, 'overview');
});
if (!TKR_) TKR_ = setInterval(() => { try { tkRemind(); } catch (_) {} }, 30e3);
