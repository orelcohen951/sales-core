/* ---- live: שעון נוכחות (Orel 2026-11-30: "תעשה לתמרה ולמור - לחצן של תחילת עבודה וסיום - שיחשב להם שעות עבודה, וסוף
   החודש תן סיכום מי עבד כמה שעות" + "שזה ישלח לנונה כל סוף חודש"). Server: 0170 (work_me / work_start / work_stop /
   work_month / work_fix / work_add / work_del, cron wk_tick). Hours only: nothing here calculates pay (Orel 26/11).
   Tamara ('shiran') + Mor ('dana'): header button "דיווח שעות" (Orel 30/11 14:44: "שהם יוכלו להזין כמה שעות עבדו בסוף היום",
   0178 work_report / work_unreport): at day's end she writes start + end for today or up to 7 days back, sees and fixes her
   week. The live clock-in/out of 0170 is gone; a session left open from it is closed by her report.
   "שעות עבודה" (#hours): Orel/Or can correct, add and delete sessions; Nona (collect) sees it read only. CSV download.
   All top-level names are var/function (appended to the demo script). */
function wkWho() { return ['shiran', 'dana']; }
function wkS() { if (!window.__WKST) window.__WKST = { me: null, at: 0, busy: false, m: null, mon: null, mErr: '', mBusy: false, edit: null, add: null }; return window.__WKST; }
function wkHM(min) { min = Math.max(0, Math.round(Number(min) || 0)); return Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0'); }
function wkT(iso) { try { return new Date(iso).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (_) { return ''; } }
function wkD(iso) { try { return new Date(iso).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }); } catch (_) { return ''; } }
function wkDay(iso) { return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }
function wkMonthNow() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7); }
function wkMN() { return ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']; }
function wkWD() { return ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']; }
function wkMonName(m) { const [y, mm] = String(m).split('-'); return wkMN()[+mm - 1] + ' ' + y; }
function wkMonAdd(m, n) { let [y, mm] = String(m).split('-').map(Number); mm += n; while (mm < 1) { mm += 12; y--; } while (mm > 12) { mm -= 12; y++; } return y + '-' + String(mm).padStart(2, '0'); }
// Israel wall clock (YYYY-MM-DD + HH:MM) -> ISO instant
function wkIso(day, hm) {
  const [y, mo, d] = day.split('-').map(Number), [h, mi] = hm.split(':').map(Number);
  let t = Date.UTC(y, mo - 1, d, h, mi) - 2 * 3600e3;
  for (let i = 0; i < 2; i++) {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t));
    const g = (k) => +p.find((x) => x.type === k).value, seen = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
    t += Date.UTC(y, mo - 1, d, h, mi) - seen;
  }
  return new Date(t).toISOString();
}
function wkErr(e) {
  const m = String((e && e.message) || e || '');
  return /forbidden|42501/.test(m) ? 'אין הרשאה לפעולה הזו' : /open_stale/.test(m) ? 'יש יום קודם שלא נסגר. קודם כתבו מתי סיימתם בו.' : /need_end/.test(m) ? 'עברו יותר מ-16 שעות. כתבו מתי סיימתם.'
    : /bad_end|bad_time/.test(m) ? 'השעה לא תקינה (סיום אחרי התחלה, עד 16 שעות)' : /bad_day|too_old/.test(m) ? 'אפשר לדווח על היום או על יום שעבר (עד 3 חודשים אחורה)' : /future/.test(m) ? 'אי אפשר לדווח היום יותר שעות ממה שכבר עבר מתחילת היום' : /overlap/.test(m) ? 'כבר יש שורה בשעות האלה ביום הזה. ערכו או מחקו אותה למטה.' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'לא נשמר: ' + m.slice(0, 80);
}

// ---------------------------------------------------------------- the header button (Tamara, Mor)
function wkMine() { return !!(typeof ME !== 'undefined' && ME && wkWho().includes(ME.id) && !(typeof VA !== 'undefined' && VA && VA.on) && typeof __LIVE !== 'undefined' && __LIVE.workMe); }
function wkLoad(force) {
  const W = wkS(); if (!wkMine() || W.busy || (!force && W.me && Date.now() - W.at < 300000)) return;
  W.busy = true;
  __LIVE.workMe().then((d) => { W.me = d; W.at = Date.now(); }, () => { W.at = Date.now(); }).finally(() => { W.busy = false; wkPaint(); });
}
function wkBtnEl() {
  let b = document.getElementById('wkBtn');
  if (!b) { const t = document.querySelector('.top-actions'); if (!t) return null; b = document.createElement('button'); b.type = 'button'; b.id = 'wkBtn'; b.className = 'wk-btn'; t.insertBefore(b, t.firstChild); }
  return b;
}
// Orel 2/12: no clock that counts by itself. She writes what she wants: any past date, כניסה, יציאה (several rows a day).
function wkPaint() {
  const b = wkBtnEl(); if (!b) return;
  const W = wkS(), d = W.me;
  if (!wkMine() || !d || !d.can) { b.hidden = true; return; }
  b.hidden = false;
  const t = Number(d.today_min) || 0;
  b.className = 'wk-btn ' + (t ? 'on' : 'off');
  b.innerHTML = `<i aria-hidden="true">🕒</i><span>דיווח שעות</span>${t ? `<small>היום</small><b>${wkHM(t)}</b>` : ''}`;
  b.title = (t ? `דיווחת היום ${wkHM(t)} שעות. ` : '') + `לחיצה: לכתוב כמה שעות עבדת · החודש ${wkHM(d.month_min)} שעות`;
  b.setAttribute('aria-label', b.title);
}
function wkDialog(html, onOk) {
  const w = document.createElement('div');
  w.className = 'md-ov wk-ov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
  w.innerHTML = `<div class="md-box">${html}</div>`;
  const done = () => { w.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wq]');
    if (b && b.dataset.wq === 'yes') { if (b.disabled) return; b.disabled = true; try { if ((await onOk(w)) !== false) done(); } finally { b.disabled = false; } }
    else if (b || e.target === w) done();
  });
  document.addEventListener('keydown', key, true);
  document.body.appendChild(w);
  const f = w.querySelector('input'); if (f) f.focus();
  return w;
}
// ---- the report dialog: date (any past day), כניסה, יציאה; her rows below with עריכה / מחיקה
function wkToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }
function wkYest() { return new Date(new Date(wkToday() + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10); }
function wkMinDay() { return new Date(new Date(wkToday() + 'T12:00:00Z').getTime() - 90 * 864e5).toISOString().slice(0, 10); }
function wkDur(s, e) { if (!/^\d\d:\d\d$/.test(s) || !/^\d\d:\d\d$/.test(e)) return null; let m = (+e.slice(0, 2) * 60 + +e.slice(3)) - (+s.slice(0, 2) * 60 + +s.slice(3)); if (m <= 0) m += 1440; return m; }
function wkDLabel(k) { const dt = new Date(k + 'T12:00:00Z'); return `${k === wkToday() ? 'היום' : 'יום ' + wkWD()[dt.getUTCDay()]} ${dt.getUTCDate()}.${dt.getUTCMonth() + 1}`; }
// Orel 2/12 (second, and again 13:23 after a short entry/exit try): "כל סוף יום להכניס שעה או יום לפני ... ואז זה יסכם אוטומטית".
// She writes only how many hours she worked that day (quick היום / אתמול); the month is summed automatically.
// Stored as one row per day: 00:00 -> 00:00 + the hours (wk_tot marks it), so the month sums stay as they are.
function wkIsTot(x) { return x && x.start && wkT(x.start) === '00:00'; }
function wkRecent(d) {
  const R = (d.recent || []).filter((x) => !x.open);
  if (!R.length) return '<p class="wk-none">עוד אין דיווחים.</p>';
  const days = []; R.forEach((x) => { let g = days.find((y) => y.d === x.d); if (!g) days.push(g = { d: x.d, L: [], m: 0 }); g.L.push(x); g.m += x.min || 0; });
  return `<div class="wk-rec">${days.map((g) => `<div class="wk-ri wk-rt"><span>${wkDLabel(g.d)}</span><b>${wkHM(g.m)} שעות</b><span class="wk-ra"><button type="button" class="linkb" data-wr="edit" data-day="${g.d}">עריכה</button><button type="button" class="linkb wk-del" data-wr="del" data-ids="${g.L.map((x) => x.id).join(',')}">מחיקה</button></span></div>`).join('')}</div>`;
}
function wkReport(day0) {
  const W = wkS(), d = W.me; if (!d) return;
  const day = day0 || wkToday(), dayRows = (dd) => (d.recent || []).filter((x) => x.d === dd && !x.open);
  const cur = (dd) => dayRows(dd).reduce((m, x) => m + (x.min || 0), 0), m0 = cur(day);
  const w = wkDialog(`<h3>דיווח שעות</h3>
    <p>בסוף היום (או למחרת) כותבים כמה שעות עבדת באותו יום. המערכת מסכמת לבד את החודש.</p>
    <div class="wk-qd"><button type="button" class="btn sm glass" data-wd="${wkToday()}">היום</button><button type="button" class="btn sm glass" data-wd="${wkYest()}">אתמול</button></div>
    <div class="wk-rf wk-rf2"><label class="wk-f"><small>תאריך</small><input type="date" data-wf="day" value="${day}" min="${wkMinDay()}" max="${wkToday()}"></label>
      <label class="wk-f"><small>שעות</small><input type="number" inputmode="numeric" min="0" max="16" step="1" data-wf="h" value="${m0 ? Math.floor(m0 / 60) : ''}" placeholder="8"></label>
      <label class="wk-f"><small>דקות</small><input type="number" inputmode="numeric" min="0" max="59" step="1" data-wf="m" value="${m0 ? m0 % 60 : ''}" placeholder="0"></label></div>
    <p class="wk-tot2" data-wf="note">${m0 ? `כבר דיווחת על היום הזה ${wkHM(m0)} שעות. שמירה תחליף את זה.` : ''}</p>
    <div class="md-acts"><button type="button" class="btn sm glass" data-wq="no">סגירה</button><button type="button" class="btn sm md-ok" data-wq="yes">שמירה</button></div>
    <h4 class="wk-h4">הדיווחים שלי (חודש אחרון)</h4>${wkRecent(d)}<p class="wk-none">החודש עד עכשיו: <b>${wkHM(d.month_min)}</b> שעות</p>`, async (w) => {
    const v = (k) => w.querySelector(`[data-wf="${k}"]`).value, dd = v('day');
    const h = parseInt(v('h') || '0', 10), mi = parseInt(v('m') || '0', 10), tot = h * 60 + mi;
    if (!dd) { toast('בחרו תאריך'); return false; }
    if (!(h >= 0 && mi >= 0 && mi < 60) || tot <= 0) { toast('כתבו כמה שעות עבדת'); return false; }
    if (tot > 960) { toast('יותר מ-16 שעות. בדקו את המספר.'); return false; }
    try {
      const old = dayRows(dd);   // one row per day: replace what was there
      for (const x of old.slice(1)) W.me = await __LIVE.workUnreport(x.id);
      W.me = await __LIVE.workReport(dd, '00:00', wkHM(tot).padStart(5, '0'), old.length ? old[0].id : null);
      W.at = Date.now(); wkPaint(); toast(`נשמר ✓ ${wkDLabel(dd)} · ${wkHM(tot)} שעות`);
    } catch (er) { toast(wkErr(er)); return false; }
    w.remove(); wkReport(dd); return false;
  });
  const qd = () => { const v = w.querySelector('[data-wf="day"]').value; w.querySelectorAll('[data-wd]').forEach((b) => b.classList.toggle('on', b.dataset.wd === v)); };
  w.addEventListener('click', (e) => { const b = e.target.closest('[data-wd]'); if (!b) return; const f = w.querySelector('[data-wf="day"]'); f.value = b.dataset.wd; f.dispatchEvent(new Event('change', { bubbles: true })); w.querySelector('[data-wf="h"]').focus(); });
  w.addEventListener('change', (e) => {
    if (!e.target.matches('[data-wf="day"]')) return;
    qd();
    const m = cur(e.target.value);
    w.querySelector('[data-wf="h"]').value = m ? Math.floor(m / 60) : ''; w.querySelector('[data-wf="m"]').value = m ? m % 60 : '';
    w.querySelector('[data-wf="note"]').textContent = m ? `כבר דיווחת על היום הזה ${wkHM(m)} שעות. שמירה תחליף את זה.` : '';
  });
  qd();
  const f = w.querySelector('[data-wf="h"]'); if (f) f.focus();
}
document.addEventListener('click', async (e) => {
  const r = e.target.closest && e.target.closest('[data-wr]');
  if (r) {
    e.preventDefault(); e.stopPropagation();
    const ov = r.closest('.wk-ov');
    if (r.dataset.wr === 'edit') { if (ov) ov.remove(); wkReport(r.dataset.day); return; }
    if (r.dataset.wr === 'del') {
      if (!confirm('למחוק את השעות של היום הזה?')) return;
      try { const W = wkS(); for (const id of String(r.dataset.ids).split(',').map(Number)) W.me = await __LIVE.workUnreport(id); wkPaint(); toast('נמחק'); if (ov) ov.remove(); wkReport(); } catch (er) { toast(wkErr(er)); }
    }
    return;
  }
  if (!e.target.closest || !e.target.closest('#wkBtn')) return;
  e.preventDefault();
  const W = wkS(); if (!W.me || !W.me.can) return;
  wkReport();
}, true);
setInterval(() => { wkLoad(false); wkPaint(); }, 60000);
setTimeout(() => { wkLoad(true); }, 1500);
window.addEventListener('focus', () => wkLoad(true));

// ---------------------------------------------------------------- "שעות עבודה" (Orel/Or edit, Nona reads)
function wkMLoad(force) {
  const W = wkS(); if (!W.mon) W.mon = wkMonthNow();
  if (W.mBusy || (!force && W.m && W.m.month === W.mon)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE.workMonth) { W.mErr = 'לא זמין'; return; }
  W.mBusy = true;
  __LIVE.workMonth(W.mon).then((d) => { W.m = d; W.mErr = ''; }, (e) => { W.mErr = String((e && e.message) || e); })
    .finally(() => { W.mBusy = false; if (cur() === 'hours') rerender(); });
}
function wkShiftForm(p, s) {
  const day = s ? wkDay(s.start) : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  return `<div class="wk-form" data-wkform="${s ? s.id : 'new:' + p}">
    <label>תאריך<input type="date" data-wk="day" value="${day}"></label>
    <label>כניסה<input type="time" data-wk="s" value="${s ? wkT(s.start) : '09:00'}"></label>
    <label>יציאה<input type="time" data-wk="e" value="${s && s.end ? wkT(s.end) : ''}"></label>
    <label class="wk-note">הערה<input type="text" maxlength="200" data-wk="note" value="${s && s.note ? esc(s.note) : ''}" placeholder="למשל: שכחה ללחוץ יציאה"></label>
    <div class="wk-fb"><button type="button" class="btn primary sm" data-wka="save" data-id="${s ? s.id : ''}" data-p="${esc(p)}">${ic('check')}שמירה</button><button type="button" class="btn sm" data-wka="cancel">ביטול</button>
    ${s ? `<button type="button" class="btn sm wk-del" data-wka="del" data-id="${s.id}">מחיקה</button>` : ''}</div></div>`;
}
function wkPerson(x, canEdit) {
  const W = wkS(), days = x.days || [], avg = x.days_n ? x.total_min / x.days_n : 0;
  const rows = days.map((d) => {
    const dt = new Date(d.d + 'T12:00:00Z'), wd = wkWD()[dt.getUTCDay()];
    const sh = d.shifts.map((s) => W.edit === s.id ? wkShiftForm(x.persona, s) : `<span class="wk-s${s.open ? ' open' : ''}">${wkIsTot(s) && !s.open ? `<span class="wk-r">דווח ${wkHM(s.min)} שעות</span>` : `<bdi dir="ltr" class="wk-r">${esc(wkT(s.start))}–${s.open ? '' : esc(wkT(s.end))}</bdi>`}${s.open ? `<b>${wkDay(s.start) === wkToday() ? 'בעבודה עכשיו' : 'לא נלחצה יציאה'}</b>` : ''}${s.how === 'admin' ? `<small title="${s.how === 'self' ? 'שעת הסיום נכתבה ידנית (שכחה ללחוץ)' : 'תוקן ע״י ' + esc(s.edited || 'מנהל')}${s.note ? ': ' + esc(s.note) : ''}">✎ ${s.how === 'self' ? 'ידני' : 'תוקן'}</small>` : ''}${canEdit ? `<button type="button" class="linkb" data-wka="edit" data-id="${s.id}">תיקון</button>` : ''}</span>`).join('');
    return `<div class="wk-day${d.open ? ' open' : ''}"><span class="wk-dd">${wd} ${+d.d.slice(8)}.${+d.d.slice(5, 7)}</span><span class="wk-ss">${sh}</span><b class="wk-dm">${d.min ? wkHM(d.min) : '—'}</b></div>`;
  }).join('');
  return `<div class="card wk-p">
    <div class="wk-ph"><h3>${esc(x.name)}</h3>${(() => { const n = days.reduce((k, d) => k + d.shifts.filter((s) => s.open && wkDay(s.start) !== wkToday()).length, 0); return n ? `<span class="chip warm">${n} בלי יציאה</span>` : ''; })()}</div>
    <div class="wk-k"><div><b>${wkHM(x.total_min)}</b><small>שעות בחודש</small></div><div><b>${x.days_n}</b><small>ימי עבודה</small></div><div><b>${wkHM(avg)}</b><small>ממוצע ליום</small></div></div>
    <div class="wk-days">${rows || '<div class="more-note">עוד אין שעות בחודש הזה.</div>'}</div>
    ${canEdit ? (W.add === x.persona ? wkShiftForm(x.persona, null) : `<div class="wk-fb"><button type="button" class="btn sm" data-wka="add" data-p="${esc(x.persona)}">${ic('plus')}הוספת כניסה ויציאה</button></div>`) : ''}
  </div>`;
}
function vHours() {
  const W = wkS(); wkMLoad(false);
  const mon = W.mon || wkMonthNow(), isNow = mon >= wkMonthNow();
  const head = `<div class="head fade-in"><div><h1>שעות עבודה</h1><p>לפי מה שתמרה ומור כותבות בעצמן בסוף כל יום (או למחרת): כמה שעות עבדו. הסיכום החודשי אוטומטי. שעות בלבד, בלי חישוב שכר. ב־1 לכל חודש ב־08:00 נשלח סיכום החודש הקודם לאוראל ולנונה.</p></div>
    <div class="acts wk-mon"><button type="button" class="btn sm glass" data-wka="mon" data-n="-1" aria-label="החודש הקודם">›</button><b>${esc(wkMonName(mon))}</b><button type="button" class="btn sm glass" data-wka="mon" data-n="1" aria-label="החודש הבא"${isNow ? ' disabled' : ''}>‹</button>
    <button type="button" class="btn sm" data-wka="csv"${W.m && W.m.month === mon ? '' : ' disabled'}>${ic('upload')}הורדה לאקסל</button></div></div>`;
  if (W.mErr && !(W.m && W.m.month === mon)) return head + `<div class="nudge">השעות לא נטענו (${esc(/forbidden|42501/.test(W.mErr) ? 'אין הרשאה' : W.mErr)}).</div>`;
  if (!W.m || W.m.month !== mon) return head + '<div class="more-note">טוען את השעות…</div>';
  const P = W.m.people || [], tot = P.reduce((s, x) => s + (x.total_min || 0), 0);
  return head + `<div class="wk-sum card fade-in">${P.map((x) => `<span><b>${esc(x.name)}</b> ${wkHM(x.total_min)} ש׳ · ${x.days_n} ימים</span>`).join('')}<span class="wk-tot">ביחד <b>${wkHM(tot)}</b> שעות</span></div>
    <div class="grid g-2 wk-grid">${P.map((x) => wkPerson(x, !!W.m.can_edit)).join('')}</div>`;
}
function wkCsv() {
  const W = wkS(); if (!W.m) return;
  const L = [['שם', 'תאריך', 'כניסה', 'יציאה', 'שעות', 'הערה']];
  (W.m.people || []).forEach((x) => {
    (x.days || []).forEach((d) => d.shifts.forEach((s) => L.push([x.name, d.d.split('-').reverse().join('/'), wkIsTot(s) ? '' : wkT(s.start), s.open ? 'לא נלחצה יציאה' : wkIsTot(s) ? '' : wkT(s.end), s.open ? '' : wkHM(s.min), s.note || (s.how === 'self' ? 'נכתב ידנית' : '')])));
    L.push([x.name + ' - סה״כ', '', '', '', wkHM(x.total_min), x.days_n + ' ימי עבודה']);
  });
  const csv = '﻿' + L.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `שעות-עבודה-${W.m.month}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
document.addEventListener('click', async (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-wka]'); if (!b) return;
  const W = wkS(), a = b.dataset.wka;
  if (a === 'mon') { W.mon = wkMonAdd(W.mon || wkMonthNow(), +b.dataset.n); W.edit = W.add = null; wkMLoad(true); rerender(); return; }
  if (a === 'csv') { wkCsv(); return; }
  if (a === 'edit') { W.edit = Number(b.dataset.id); W.add = null; rerender(); return; }
  if (a === 'add') { W.add = b.dataset.p; W.edit = null; rerender(); return; }
  if (a === 'cancel') { W.edit = W.add = null; rerender(); return; }
  if (a === 'del') {
    if (!confirm('למחוק את המשמרת הזו? (המחיקה נשמרת ביומן)')) return;
    try { await __LIVE.workDel(Number(b.dataset.id)); W.edit = null; toast('המשמרת נמחקה'); wkMLoad(true); } catch (er) { toast(wkErr(er)); }
    return;
  }
  if (a === 'save') {
    const f = b.closest('.wk-form'), v = (k) => (f.querySelector(`[data-wk="${k}"]`) || {}).value || '';
    if (!v('day') || !v('s') || !v('e')) { toast('מלאו תאריך, התחלה וסיום'); return; }
    const s = wkIso(v('day'), v('s')); let en = wkIso(v('day'), v('e'));
    if (new Date(en) <= new Date(s)) en = new Date(new Date(en).getTime() + 864e5).toISOString();   // finished after midnight
    b.disabled = true;
    try {
      if (b.dataset.id) await __LIVE.workFix(Number(b.dataset.id), s, en, v('note')); else await __LIVE.workAdd(b.dataset.p, s, en, v('note'));
      W.edit = W.add = null; toast('נשמר ✓'); W.mon = v('day').slice(0, 7); wkMLoad(true);
    } catch (er) { b.disabled = false; toast(wkErr(er)); }
  }
});
