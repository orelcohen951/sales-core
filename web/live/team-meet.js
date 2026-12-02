/* ישיבות פנימיות ביומן (Orel 2026-11-26): "תפתח ביומן אופציה לקבוע פגישה עם כמה אנשים במקביל משלנו ... ישיבת צוות עם טוהר ומור",
   ואחר כך: "ותן גם אופציה לתת שם לכל פגישה. שיהיה סוג פגישה".
   - "ישיבה פנימית" button in the calendar header opens a card: type, name, who (any number of us), day, start, end, office / Zoom, note.
   - Saved by team_meet_book (0130) in app_team_meets, a table of its own: never a client meeting, never in any count / KPI / target.
   - Every participant sees it in their calendar column (k 'imeet'), and the 0120 worker puts it in each participant's Google Calendar.
   - A participant is busy at that time: client booking (book-meet.js fbkBusy + meet_book on the server) skips it.
   - A click on it opens its details; who booked it (or a manager) can cancel it. */
var IMT_; function imtS() { return IMT_ || (IMT_ = { rows: null, from: '', to: '', at: 0, busy: false, form: null, open: '', saving: false }); }
function imtKinds() { return [['team', 'ישיבת צוות'], ['training', 'הדרכה'], ['personal', 'שיחה אישית'], ['work', 'ישיבת עבודה'], ['other', 'אחר']]; }
function imtKindN(k) { const x = imtKinds().find((y) => y[0] === k); return x ? x[1] : 'פגישה פנימית'; }
function imtPeople() { return CALP.filter((p) => ['shiran', 'dana', 'yossi', 'michal', 'mark', 'shon', 'orel', 'or', 'tohar'].includes(p.id)); }
function imtMe() { const id = typeof ctWho === 'function' ? ctWho(ME.id) : ME.id; return calP(id) ? id : ''; }
function imtLoad(force) { const T = imtS();
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.teamMeetList || T.busy) return;
  const r = ctRange();
  if (!force && T.rows && T.from <= r.from && T.to >= r.to && Date.now() - T.at < 120e3) return;
  T.busy = true;
  __LIVE.teamMeetList(r.from, r.to).then((rows) => { T.rows = rows || []; T.from = r.from; T.to = r.to; T.at = Date.now();
    if (['cal', 'home', 'mydash'].includes(cur()) || (typeof calBook !== 'undefined' && calBook)) render(); }, () => {}).finally(() => { T.busy = false; });
}
// [id, start, end, who[], title, zoom, note, by, canCancel, kind, guests (0166), series_id, series_rule (0175)]
function imtRow(id) { const T = imtS(); return (T.rows || []).find((x) => x[0] === id); }
function imtEvents() { const T = imtS(); if (!T.rows) return [];
  const out = [];
  T.rows.forEach((x) => { const [id, st, en, who, title] = x, s = ctIL(st); if (!s || !Array.isArray(who)) return;
    const dur = Math.max(15, Math.round((Date.parse(en) - Date.parse(st)) / 6e4)), gn = who.map((w) => (calP(w) || { n: w }).n).join(', ');
    who.forEach((w) => { if (calP(w)) out.push({ id: 'imt' + id + '|' + w, tm: id, grp: 'imt' + id, date: s.date, time: s.time, dur, who: w, t: (x[11] ? '🔁 ' : '') + (title || imtKindN(x[9])), ttl: true, k: 'imeet', gn, lid: '' }); });
  });
  return out;
}
function imtDedupe(E) { const seen = new Set(); return E.filter((e) => !e.grp || (seen.has(e.grp) ? false : (seen.add(e.grp), true))); }
const IMT_DURS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480];
function imtTimes() { const r = []; for (let m = 7 * 60; m <= 22 * 60 + 45; m += 15) r.push(fbkHm(m)); return r; }
function imtDurTxt(m) { return m < 60 ? m + ' דק׳' : m === 60 ? 'שעה' : (m / 60) + ' שעות'; }
function imtClash(f) {   // what the participants already have then (shown, not blocking: an internal meeting may sit on top)
  if (!f.date || !f.time) return [];
  const s = tm(f.time), e = s + f.dur;
  return evs().filter((x) => f.who.includes(x.who) && x.date === f.date && x.k !== 'task' && !(x.t || '').startsWith('כל היום') && tm(x.time) < e && s < tm(x.time) + (x.dur || 60));
}
// 0175 (Orel 2026-11-30 "פגישה קבועה ... שלא נצטרך לקבוע כל שבוע"): repeat weekly / every 2 weeks / monthly until a date
const IMT_REP = [['', 'חד פעמית'], ['w', 'כל שבוע'], ['2w', 'כל שבועיים'], ['m', 'כל חודש']];
function imtRepN(r) { const x = IMT_REP.find((y) => y[0] === r); return x ? x[1] : ''; }
function imtMaxUntil() { return isoAdd(TODAY_ISO, 180); }
function imtUntilDef(f) { const d = new Date((f.date || TODAY_ISO) + 'T00:00'); d.setMonth(d.getMonth() + 3); const v = iso(d); return v > imtMaxUntil() ? imtMaxUntil() : v; }
function imtDates(f) {   // same rule as the server (team_meet_book_series)
  if (!f.rep || !f.date || !f.until) return [];
  const r = [], d0 = new Date(f.date + 'T12:00'), day = d0.getDate();
  for (let i = 0, k = 0; i <= 40 && k < 26; i++) {
    let d;
    if (f.rep === 'm') { d = new Date(d0); d.setDate(1); d.setMonth(d0.getMonth() + i); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); if (day > last) continue; d.setDate(day); }
    else { d = new Date(d0); d.setDate(d0.getDate() + (f.rep === '2w' ? 14 : 7) * i); }
    const v = iso(d); if (v > f.until) break; r.push(v); k++;
  }
  return r;
}
function imtRepBox(f) { const D = imtDates(f), n = D.length;
  return `<div class="fbk-step"><b>🔁</b>פגישה קבועה</div>
   <div class="cb-row fbk-pills">${IMT_REP.map(([k, t]) => `<button type="button" class="pill ${(f.rep || '') === k ? 'on' : ''}" data-x="imtrep" data-r="${k}">${t}</button>`).join('')}
   ${f.rep ? `<label class="fbk-jump"><small>עד</small><input type="date" class="sel cb-in" id="imtUntil" min="${f.date || TODAY_ISO}" max="${imtMaxUntil()}" value="${f.until}"></label>` : ''}</div>
   ${f.rep ? `<div class="fbk-note">${f.date ? (n >= 2 ? `${n} פגישות, ${imtRepN(f.rep)}, מ-${dLbl(f.date)} עד ${dLbl(D[n - 1])}. ביומן Google זה אירוע חוזר אחד` : 'בוחרים תאריך סיום רחוק יותר (לפחות 2 פגישות)') : 'בוחרים יום ראשון לפגישה'}</div>` : ''}`;
}
function imtCard() { const T = imtS();
  if (T.open) return imtInfo(T.open);
  const f = T.form; if (!f) return '';
  imtLoad();
  const days = fbkDays(6), P = imtPeople(), cl = imtClash(f), ok = f.who.length && f.date && f.time && !T.saving && (!f.rep || imtDates(f).length >= 2);
  const past = f.date === TODAY_ISO && f.time && tm(f.time) < fbkNowM() - 5;
  return `<div class="card fade-in cal-book tmb"><div class="card-head"><div><h3>ישיבה פנימית</h3><p class="sub keep">פגישה של הצוות בלי לקוח. נכנסת ליומן של כל המשתתפים וליומן Google שלהם, ולא נספרת בפגישות וביעדים</p></div><button type="button" class="ibtn" data-x="imtclose" aria-label="סגירה">${ic('x')}</button></div>
   ${imtGuestBox(f)}
   <div class="fbk-step"><b>1</b>סוג</div>
   <div class="cb-row fbk-pills">${imtKinds().map(([k, n]) => `<button type="button" class="pill ${f.kind === k ? 'on' : ''}" data-x="imtkind" data-k="${k}">${n}</button>`).join('')}</div>
   <div class="cb-row"><span>שם</span><input class="sel" id="imtTitle" maxlength="120" value="${esc(f.title)}" placeholder="${esc(imtKindN(f.kind))} (אפשר לתת שם משלך)"></div>
   <div class="fbk-step"><b>2</b>מי משתתף <small class="fbk-mut">(בוחרים כמה שרוצים)</small></div>
   <div class="cb-row fbk-pills tmb-who">${P.map((p) => `<button type="button" class="pill ${f.who.includes(p.id) ? 'on' : ''}" data-x="imtwho" data-w="${p.id}" aria-pressed="${f.who.includes(p.id)}"><i style="background:${calC(p.id)}"></i>${esc(p.n)}</button>`).join('')}</div>
   <div class="fbk-step"><b>3</b>מתי</div>
   <div class="cb-row fbk-pills">${days.map((d) => `<button type="button" class="pill ${f.date === d ? 'on' : ''}" data-x="imtdate" data-d="${d}">${d === TODAY_ISO ? 'היום' : dLbl(d)}</button>`).join('')}<input type="date" class="sel cb-in" id="imtD" min="${TODAY_ISO}" value="${f.date}" aria-label="תאריך אחר"></div>
   <div class="cb-row"><span>שעה</span><select class="sel" id="imtT" aria-label="שעת התחלה"><option value="">בוחרים שעה</option>${imtTimes().map((t) => `<option ${f.time === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
     <span>משך</span><select class="sel" id="imtDur" aria-label="משך">${IMT_DURS.map((m) => `<option value="${m}" ${f.dur === m ? 'selected' : ''}>${imtDurTxt(m)}${f.time ? ' · עד ' + fbkHm(Math.min(tm(f.time) + m, 24 * 60 - 1)) : ''}</option>`).join('')}</select></div>
   <div class="cb-row fbk-pills"><button type="button" class="pill ${!f.zoom ? 'on' : ''}" data-x="imtzoom" data-z="0">במשרד</button><button type="button" class="pill ${f.zoom ? 'on' : ''}" data-x="imtzoom" data-z="1">זום</button></div>
   ${imtRepBox(f)}
   <div class="cb-row"><span>הערה</span><input class="sel" id="imtNote" maxlength="1000" value="${esc(f.note)}" placeholder="לא חובה. למשל: נושאים לישיבה"></div>
   ${cl.length ? `<div class="cb-warn">⚠️ כבר יש ביומן בזמן הזה: ${imtDedupe(cl).slice(0, 4).map((x) => esc((calP(x.who) || { n: '' }).n + ' ' + x.time + ' ' + (x.t || CK[x.k] || ''))).join(' · ')}. אפשר לקבוע בכל זאת</div>` : ''}
   ${past ? '<div class="cb-warn">⚠️ השעה הזו כבר עברה</div>' : ''}
   <button type="button" class="btn brand big fbk-go" data-x="imtok" ${ok && !past ? '' : 'disabled'}>${T.saving ? 'קובע…' : ok ? `${ic('check')}קביעה: ${esc(f.title.trim() || imtKindN(f.kind))} · ${f.date === TODAY_ISO ? 'היום' : dLbl(f.date)} ${f.time} עד ${fbkHm(Math.min(tm(f.time) + f.dur, 24 * 60 - 1))} · ${f.who.length} משתתפים${f.rep ? ' · 🔁 ' + imtRepN(f.rep) : ''}` : !f.who.length ? 'בוחרים משתתפים' : f.rep && f.date && f.time ? 'בוחרים תאריך סיום' : 'בוחרים יום ושעה'}</button></div>`;
}
// 0164 (Orel 2026-11-30): emails of people outside the office -> Google invite (team_meet_guests after team_meet_book)
function imtGuests(txt) { return [...new Set(String(txt || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))]; }
function imtGuestBad(txt) { return imtGuests(txt).filter((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x)); }
function imtGuestBox(f) { const bad = imtGuestBad(f.guests), n = imtGuests(f.guests).length;
  return `<div class="fbk-gbox"><label for="imtGuests"><b>📧 זימון ביומן גוגל במייל</b><small>למי שמגיע מחוץ למשרד (ספק, יועץ, לקוח). אפשר כמה מיילים, מופרדים בפסיק. לא חובה</small></label>
   <div class="fbk-guest"><input type="text" id="imtGuests" dir="ltr" inputmode="email" autocomplete="off" placeholder="name@gmail.com, other@company.co.il" value="${esc(f.guests || '')}"></div>
   <div class="fbk-note fbk-gerr" ${bad.length ? '' : 'hidden'}>${bad.length ? 'לא נראה תקין: ' + esc(bad.join(', ')) : ''}</div>
   <div class="fbk-note imt-gn" ${n && !bad.length ? '' : 'hidden'}>${n > 10 ? 'עד 10 מיילים' : n + ' יקבלו זימון'}</div></div>`;
}
function imtInfo(id) { const x = imtRow(id); if (!x) return '';
  const [, st, en, who, title, zoom, note, by, can, kind] = x, s = ctIL(st), e = ctIL(en);
  return `<div class="card fade-in cal-book tmb"><div class="card-head"><div><h3>${esc(title || imtKindN(kind))}</h3><p class="sub keep">${esc(imtKindN(kind))} · ישיבה פנימית (לא נספרת כפגישה)</p></div><button type="button" class="ibtn" data-x="imtclose" aria-label="סגירה">${ic('x')}</button></div>
   <div class="tmb-l"><div>📅 ${s ? esc((s.date === TODAY_ISO ? 'היום' : dLbl(s.date, { weekday: 'long', day: 'numeric', month: 'numeric' })) + ' ' + s.time + (e ? ' עד ' + e.time : '')) : ''}</div>
   <div>👥 ${esc((who || []).map((w) => (calP(w) || { n: w }).n).join(', '))}</div>${x[11] ? `<div>🔁 פגישה קבועה, ${esc(imtRepN(x[12]))}</div>` : ''}${x[10] && x[10].length ? `<div>📧 זימון גוגל נשלח ל: <span dir="ltr">${esc(x[10].join(', '))}</span></div>` : ''}<div>📍 ${zoom ? 'זום' : 'במשרד'}</div>${note ? `<div>📝 ${esc(note)}</div>` : ''}${by ? `<div><small class="fbk-mut">נקבעה ע"י ${esc(by)}</small></div>` : ''}</div>
   ${can ? `<div class="row"><button type="button" class="btn glass sm" data-x="imtcancel" data-id="${esc(id)}">${x[11] ? 'ביטול הפגישה הזו בלבד' : 'ביטול הישיבה'}</button>${x[11] ? `<button type="button" class="btn glass sm" data-x="imtcancels" data-id="${esc(id)}">ביטול כל הפגישות הקבועות מהיום</button>` : ''}</div>` : ''}</div>`;
}
function imtNew(date, time) { const T = imtS(), me = imtMe();
  T.open = ''; T.form = { kind: 'team', title: '', who: me ? [me] : [], date: date || '', time: time || '', dur: 60, zoom: false, note: '', guests: '', rep: '', until: '' };
  if (typeof calBook !== 'undefined') calBook = null;
  render(); scrollTo({ top: 0, behavior: 'smooth' });
}
async function imtOk() { const T = imtS(), f = T.form; if (!f || T.saving || !f.who.length || !f.date || !f.time) return;
  const gl = imtGuests(f.guests);
  if (imtGuestBad(f.guests).length || gl.length > 10) { toast('יש מייל לא תקין בזימון (או יותר מ-10). מתקנים או מוחקים אותו.'); return; }
  T.saving = true; render();
  try {
    const b = { kind: f.kind, title: f.title.trim(), date: f.date, time: f.time, dur: f.dur, who: f.who, zoom: f.zoom, note: f.note.trim() };
    const r = f.rep ? await __LIVE.teamMeetBookSeries({ ...b, freq: f.rep, until: f.until }) : await __LIVE.teamMeetBook(b);
    let gt = '';   // the meeting is already saved: a failure here only says so
    if (gl.length && r && r.id) {
      try { const g = await __LIVE.teamMeetGuests(r.id, gl);
        gt = g && g.via ? ` זימון גוגל נשלח ל-${gl.length} ${gl.length === 1 ? 'מייל' : 'מיילים'} (מהיומן של ${g.via}).` : ' הזימון במייל נשמר, אבל אין יומן גוגל מחובר ולכן הוא לא נשלח.';
      } catch (e2) { gt = ` הזימון במייל לא נשלח (${String(e2 && e2.message) === 'bad_email' ? 'מייל לא תקין' : 'שגיאה'}).`; }
    }
    toast(`נקבע ✓ ${(r && r.title) || imtKindN(f.kind)}, ${f.date === TODAY_ISO ? 'היום' : dLbl(f.date)} ${f.time}${f.rep && r && r.count ? ` ו${imtRepN(f.rep)} (${r.count} פגישות, עד ${dLbl(r.last)})` : ''}. נכנס ליומן של ${f.who.map((w) => (calP(w) || { n: w }).n).join(', ')}.${gt}`);
    calDate = f.date; T.form = null; imtLoad(true);
  } catch (e) {
    const m = String(e && e.message || '');
    toast(({ bad_time: 'השעה לא תקינה או שכבר עברה', bad_who: 'צריך לבחור משתתפים', bad_until: 'תאריך הסיום לא תקין (עד חצי שנה קדימה, לפחות 2 פגישות)', rate_limited: 'יותר מדי קביעות בדקה האחרונה. חכה רגע', forbidden: 'אין הרשאה' })[m] || 'הישיבה לא נשמרה. אפשר לנסות שוב');
  } finally { T.saving = false; render(); }
}
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x]'); if (!t) return;
  const x = t.dataset.x, T = imtS();
  if (x === 'calev' && String(t.dataset.e || '').startsWith('imt')) { e.preventDefault(); e.stopImmediatePropagation();
    const ev = evs().find((q) => q.id === t.dataset.e); if (!ev) return;
    T.form = null; T.open = ev.tm; if (typeof calBook !== 'undefined') calBook = null; if (cur() !== 'cal') location.hash = 'cal'; render(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (!x.startsWith('imt')) { if (x === 'calbook' || x === 'calslot' || x === 'cbfrom') { T.form = null; T.open = ''; } return; }
  e.stopImmediatePropagation();
  if (x === 'imtnew') { imtNew(calDate >= TODAY_ISO ? calDate : TODAY_ISO, ''); return; }
  if (x === 'imtclose') { T.form = null; T.open = ''; render(); return; }
  if (x === 'imtcancel') {
    if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'לחיצה נוספת מבטלת'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'ביטול הישיבה'; } }, 4000); return; }
    __LIVE.teamMeetCancel(t.dataset.id).then(() => { toast('הישיבה בוטלה. היא יורדת גם מיומני Google'); T.open = ''; imtLoad(true); render(); }, () => toast('לא הצלחתי לבטל. אפשר לנסות שוב'));
    return; }
  if (x === 'imtcancels') {
    if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'לחיצה נוספת מבטלת את כולן'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'ביטול כל הפגישות הקבועות מהיום'; } }, 4000); return; }
    __LIVE.teamMeetCancelSeries(t.dataset.id).then((n) => { toast(`בוטלו ${n || 0} פגישות קבועות מהיום והלאה. הן יורדות גם מיומני Google`); T.open = ''; imtLoad(true); render(); }, () => toast('לא הצלחתי לבטל. אפשר לנסות שוב'));
    return; }
  const f = T.form; if (!f) return;
  if (x === 'imtrep') { f.rep = t.dataset.r || ''; if (f.rep && !f.until) f.until = imtUntilDef(f); }
  if (x === 'imtkind') f.kind = t.dataset.k;
  if (x === 'imtwho') { const w = t.dataset.w; f.who = f.who.includes(w) ? f.who.filter((y) => y !== w) : [...f.who, w]; }
  if (x === 'imtdate') f.date = t.dataset.d;
  if (x === 'imtzoom') f.zoom = t.dataset.z === '1';
  if (x === 'imtok') { imtOk(); return; }
  render();
}, true);
document.addEventListener('input', (e) => { const f = imtS().form; if (!f || !e.target) return;
  if (e.target.id === 'imtTitle') { f.title = e.target.value; const b = document.querySelector('[data-x="imtok"]'); if (b && !b.disabled) b.innerHTML = `${ic('check')}קביעה: ${esc(f.title.trim() || imtKindN(f.kind))} · ${f.date === TODAY_ISO ? 'היום' : dLbl(f.date)} ${f.time} · ${f.who.length} משתתפים`; }
  if (e.target.id === 'imtNote') f.note = e.target.value;
  if (e.target.id === 'imtGuests') { f.guests = e.target.value;   // no re-render (keeps the cursor), only the hints
    const bad = imtGuestBad(f.guests), n = imtGuests(f.guests).length, w = document.querySelector('.tmb .fbk-gerr'), c = document.querySelector('.tmb .imt-gn');
    if (w) { w.hidden = !bad.length; w.textContent = bad.length ? 'לא נראה תקין: ' + bad.join(', ') : ''; }
    if (c) { c.hidden = !(n && !bad.length); c.textContent = n > 10 ? 'עד 10 מיילים' : n + ' יקבלו זימון'; } }
});
document.addEventListener('change', (e) => { const f = imtS().form; if (!f || !e.target) return;
  const id = e.target.id;
  if (id === 'imtD' && e.target.value) { f.date = e.target.value; render(); }
  if (id === 'imtT') { f.time = e.target.value; render(); }
  if (id === 'imtUntil' && e.target.value) { const v = e.target.value; f.until = v > imtMaxUntil() ? imtMaxUntil() : v; render(); }
  if (id === 'imtDur') { f.dur = +e.target.value || 60; render(); }
});
