/* קביעת פגישה ב-3 לחיצות, רק במערכת שלנו (Orel 2026-11-22: "שתהפוך את תהליך קביעת הפגישה לקל יותר נוח יותר ופרקטי יותר",
   ואחר כך: "לא אני לא רוצה שזה יהיה קשור לפיירברי בקביעה עצמה"; ההודעה ללקוח יוצאת מאיתנו, בלי תשלום).
   Replaces the demo's booking card (calBookCard / calOk), which only saved the meeting here and pretended to send a Google invite.
   1. Type: אפיון (301) or תכנון פיננסי (307), office or Zoom. Length is set by the type (2 hours, like the team books today).
   2. Seller: suggested by type (אפיון: מור / שון, the one with fewer client meetings this week; תכנון: שניר).
   3. Only the seller's FREE times are shown (Fireberry mirror, back-to-back allowed), the closest one ⭐.
   4. "קביעה" -> meet_book (0068) checks again on the server and saves it in app_meets. Nothing is written to Fireberry.
      The team calendar shows it at once (cal_team); flow 'mbook' sends the client the same approved WhatsApp templates
      Fireberry used (details now, reminder a day before; not for Zoom). No payment link: the team collects 199 ₪ itself. */
var FBK_; function fbkS() { return FBK_ || (FBK_ = { busy: false, q: '' }); }
// Orel 2026-11-24: "תן למתאם אופציה פשוט לקבוע למי שהוא רוצה מהמוכרים\מתכננים" -> every type can go to any of them;
// def = who is suggested first (fewest client meetings this week)
// and later (Orel 2026-11-24): "תוסיף לה את אור"
const FBK_ALL = ['dana', 'michal', 'yossi', 'orel', 'or'];
const FBK_TYPES = { '301': { n: 'פגישת אפיון', dur: 120, who: FBK_ALL, def: ['dana', 'michal'] }, '307': { n: 'תכנון פיננסי', dur: 120, who: FBK_ALL, def: ['yossi'] } };
// Orel 2026-11-24: "שקובעים פגישה לקבוע ולתחום זמן. נגיד מ-13 ועד 14" -> pick a start, then an end ("עד"), 30 minutes to 4 hours.
// Orel 2026-11-25: only Or ('or') may get a meeting ON TOP of another one ("תעשה את זה רק אצל אור"). For Or every time shows; a time
// that overlaps her calendar is marked "תפוס" and the card says what is there, but it can still be booked. Others: free times only.
// Orel 2026-12-02: "תעשה שאפשר לקבוע פגישות כפולות לכולם" -> now for EVERY seller (0202 on the server).
function fbkOver(who) { return true; }
const FBK_MIN = 30, FBK_MAXD = 240;
// 0140 (26/11: Tamara could not move Or's Monday meeting): while moving a meeting, the meeting itself is not "busy"
function fbkSelf(x) { const b = typeof calBook !== 'undefined' && calBook; return !!(b && b.mv && x && x.k === 'meet' && (x.fb === 'm:' + b.mv || (b.lid && x.lid === b.lid))); }
function fbkEnds(who, date, t) { const r = []; for (let m = FBK_MIN; m <= FBK_MAXD && tm(t) + m <= 24 * 60; m += 30) { if (!fbkOver(who) && fbkBusy(who, date, t, m)) break; r.push(m); } return r; }
function fbkFitDur(b) { const E = fbkEnds(b.who, b.date, b.time), want = b.dur || FBK_TYPES[b.ft].dur; b.dur = E.includes(want) ? want : E.filter((m) => m <= want).pop() || E[0] || FBK_MIN; }
// what the seller already has in [t, t+dur) (to show it, not to block)
function fbkClash(who, date, t, dur) { const s = tm(t), e = s + dur; return evs().filter((x) => !fbkSelf(x) && x.who === who && x.date === date && x.k !== 'team' && !(x.t || '').startsWith('כל היום') && tm(x.time) < e && s < tm(x.time) + (x.dur || 60)); }
const FBK_SLOTS = (() => { const r = []; for (let m = 9 * 60; m <= 20 * 60; m += 30) r.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')); return r; })();
const FBK_ERR = {
  busy: 'בדיוק נתפסה השעה הזו אצל המוכר. בחר שעה אחרת',
  has_meeting: 'ללקוח כבר יש פגישה שנקבעה. קודם מבטלים אותה בכרטיס הלקוח',
  bad_time: 'השעה לא תקינה או שכבר עברה',
  bad_owner: 'אי אפשר לקבוע אצל המוכר הזה',
  bad_type: 'סוג פגישה לא נתמך',
  rate_limited: 'יותר מדי קביעות בדקה האחרונה. חכה רגע',
  forbidden: 'אין לך הרשאה לקבוע פגישה ללקוח הזה',
  same_time: 'זו אותה שעה שכבר נקבעה',
};
const fbkHm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function fbkDays(n) { const r = []; let d = TODAY_ISO, g = 0; while (r.length < n && g++ < 20) { if (new Date(d + 'T00:00').getDay() <= 4) r.push(d); d = isoAdd(d, 1); } return r; }
function fbkNowM() { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':'); return +p[0] * 60 + +p[1]; }
// anything of the seller's (client meeting, personal calendar, just booked here) that overlaps. End is exclusive:
// a meeting 11:00-13:00 leaves 13:00 free (Orel 2026-11-25, back-to-back, half hours too).
function fbkBusy(who, date, t, dur) {
  const s = tm(t), e = tm(t) + dur;
  return evs().some((x) => !fbkSelf(x) && x.who === who && x.date === date && x.k !== 'team' && !(x.t || '').startsWith('כל היום') && tm(x.time) < e && s < tm(x.time) + (x.dur || 60));
}
function fbkFree(who, date, dur) {
  const past = date === TODAY_ISO ? fbkNowM() + 30 : -1;
  return FBK_SLOTS.filter((t) => tm(t) > past && (fbkOver(who) || !fbkBusy(who, date, t, dur)));
}
// Orel 2026-11-29: "ותן להם את האופציה לקבוע פגישה כל פעם מחדש גם 5 חודשים קדימה. ישר מהכרטיס לקוח" -> the card shows one
// week (Sun-Thu) at a time, with next / previous week and a date jump, up to 5 months ahead (the server allows the same, 0153).
// Moving between weeks moves calDate too, so the team calendar rows for that week load (cal_team takes up to 62 days at once).
function fbkMaxDate() { const x = new Date(TODAY_ISO + 'T00:00'); x.setMonth(x.getMonth() + 5); return iso(x); }
function fbkWk0() { return wkStart(TODAY_ISO); }
function fbkMaxWk() { return Math.round((Date.parse(wkStart(fbkMaxDate())) - Date.parse(fbkWk0())) / 6048e5); }
function fbkWkDays(wk) { const w = isoAdd(fbkWk0(), 7 * wk), mx = fbkMaxDate(), r = [];
  for (let i = 0; i < 5; i++) { const d = isoAdd(w, i); if (d >= TODAY_ISO && d <= mx) r.push(d); } return r; }
function fbkWkSet(b, wk) { wk = Math.max(0, Math.min(fbkMaxWk(), wk | 0));
  if (b.cd0 == null) b.cd0 = calDate;
  b.wk = wk; calDate = isoAdd(fbkWk0(), 7 * wk); }
function fbkWkName(wk) { return wk === 0 ? 'השבוע' : wk === 1 ? 'שבוע הבא' : `בעוד ${wk} שבועות`; }
function fbkWeekLoad(who, w0) { const w = w0 || wkStart(TODAY_ISO), z = isoAdd(w, 7); return evs().filter((e) => e.who === who && e.k === 'meet' && (e.cl || e.lid) && e.date >= w && e.date < z).length; }
function fbkDefault(b, l) {
  const T = FBK_TYPES[b.ft];
  if (l && T.def.includes(l.rep)) return l.rep;
  return T.def.map((w) => [w, fbkWeekLoad(w)]).sort((a, c) => a[1] - c[1])[0][0];
}
// 0141 (Orel 2026-11-26 "תן להם אופציה להעביר פגישות אחד מהשני"): Snir, Mor and Shon move each other's meetings and pass them
// between the three of them. While one of them moves a meeting, only the three are offered (the server allows only them too).
const FBK_PEERS = ['dana', 'yossi', 'michal'];
function fbkPeerMe() { return !!(ME && !isMgr() && [ME.id, ME.alt].some((x) => ['dana', 'yossi', 'michal', 'omer'].includes(x))); }
function fbkWhoList(b, T) { return b.mv && fbkPeerMe() ? T.who.filter((w) => FBK_PEERS.includes(w)) : T.who; }
function fbkFit(b) {   // the demo's calendar opens calBook with its own fields; bring them to this card's
  if (!b.ft) b.ft = b.k === 'plan' || b.who === 'yossi' ? '307' : '301';
  if (!b.dur) b.dur = FBK_TYPES[b.ft].dur;
  if (b.who && !FBK_TYPES[b.ft].who.includes(b.who)) b.who = '';
  if (b.zoom == null) b.zoom = false;
}
function fbkLeadPick(b) {
  const S2 = fbkS(), q = S2.q.trim(), dq = q.replace(/\D/g, '');
  const L = q.length < 2 ? [] : S.leads.filter((l) => (String(l.name || '').includes(q) || (dq.length >= 4 && String(l.phone || '').replace(/\D/g, '').includes(dq)))).slice(0, 8);
  return `<div class="cb-row"><span>לקוח</span><input class="sel" id="fbkQ" value="${esc(S2.q)}" placeholder="שם או טלפון" autocomplete="off">
    <div class="fbk-res">${L.map((l) => `<button type="button" class="pill" data-x="fbklead" data-id="${esc(l.id)}">${esc(l.name)} <small>${esc(String(l.phone || '').slice(-4))}</small></button>`).join('')}${q.length >= 2 && !L.length ? '<small class="fbk-mut">לא נמצא לקוח</small>' : ''}</div></div>`;
}
function calBookCard() {
  if (!calBook) return '';
  const b = calBook; fbkFit(b);
  const l = b.lid ? S.leads.find((x) => x.id === b.lid) : null;
  if (!b.who) b.who = fbkDefault(b, l);
  if (b.wk == null) {   // the client card opens on this week; the calendar on the week it shows (or the day clicked)
    const st = b.date || (b.fixed ? '' : calDate), w = st && st >= TODAY_ISO ? Math.round((Date.parse(wkStart(st)) - Date.parse(fbkWk0())) / 6048e5) : 0;
    fbkWkSet(b, w); if (!fbkWkDays(b.wk).length) fbkWkSet(b, b.wk + 1);   // Friday / Saturday: next week
  }
  else if (calDate !== isoAdd(fbkWk0(), 7 * b.wk)) calDate = isoAdd(fbkWk0(), 7 * b.wk);
  ctLoad();
  const T = FBK_TYPES[b.ft], days = fbkWkDays(b.wk), mv = !!b.mv, has = !mv && l && typeof futMeet === 'function' && futMeet(l);
  const ww = isoAdd(fbkWk0(), 7 * b.wk), mxw = fbkMaxWk(), CTs = ctS();
  const free = days.map((d) => ({ d, t: fbkFree(b.who, d, FBK_MIN) }));
  const ld = !CTs.rows || CTs.from > ww || CTs.to < isoAdd(ww, 6), bz = (d, x) => fbkBusy(b.who, d, x, FBK_MIN);
  const bd = free.find((x) => x.t.some((y) => !bz(x.d, y))), bestKey = bd ? bd.d + ' ' + bd.t.find((y) => !bz(bd.d, y)) : '';
  if (b.date && b.time && !fbkOver(b.who) && fbkBusy(b.who, b.date, b.time, FBK_MIN)) b.time = '';
  if (b.date && b.time && !fbkEnds(b.who, b.date, b.time).includes(b.dur)) fbkFitDur(b);
  const clash = b.date && b.time ? fbkClash(b.who, b.date, b.time, b.dur) : [];
  const sel = b.date && b.time ? `${b.date === TODAY_ISO ? 'היום' : dLbl(b.date)} ${b.time} עד ${fbkHm(tm(b.time) + b.dur)}` : '';
  return `<div class="card fade-in cal-book fbk"><div class="card-head"><div><h3>${mv ? 'שינוי מועד או העברה' : 'קביעת פגישה'}${l ? ' · ' + esc(l.name) : ''}</h3><p class="sub keep">${mv ? `עכשיו: ${esc(l && l.meet ? meetTxt(l) : '')}. בוחרים שעה חדשה (אפשר גם מוכר אחר). התזכורת ללקוח זזה איתה` : 'נשמרת במערכת, נכנסת ליומן הצוות, והלקוח מקבל וואטסאפ עם הפרטים ותזכורת יום לפני'}</p></div><button type="button" class="ibtn" data-x="cbclose" aria-label="סגירה">${ic('x')}</button></div>
   ${l || mv ? '' : fbkLeadPick(b)}
   ${has ? `<div class="cb-warn">⚠️ ללקוח כבר נקבעה פגישה (${esc(meetTxt(l))}). כדי לקבוע מועד אחר מבטלים אותה קודם</div>` : ''}
   ${mv ? '' : fbkGuestRow(b, l)}
   ${mv ? '' : `<div class="fbk-step"><b>1</b>סוג</div>
   <div class="cb-row fbk-pills">${Object.entries(FBK_TYPES).map(([k, t]) => `<button type="button" class="pill ${b.ft === k ? 'on' : ''}" data-x="fbktype" data-k="${k}">${t.n}</button>`).join('')}
     <span class="fbk-sep"></span><button type="button" class="pill ${!b.zoom ? 'on' : ''}" data-x="fbkzoom" data-z="0">במשרד</button><button type="button" class="pill ${b.zoom ? 'on' : ''}" data-x="fbkzoom" data-z="1">זום</button></div>`}
   <div class="fbk-step"><b>${mv ? 1 : 2}</b>עם מי</div>
   <div class="fbk-who">${fbkWhoList(b, T).map((w) => { const p = calP(w) || { n: w }, n = fbkWeekLoad(w, ww); return `<button type="button" class="fbk-p ${b.who === w ? 'on' : ''}" data-x="fbkwho" data-w="${w}"><b><i style="background:${calC(w)}"></i>${esc(p.n)}</b><small>${n ? n + ' פגישות עם לקוחות ' + (b.wk ? 'בשבוע הזה' : 'השבוע') : 'אין פגישות ' + (b.wk ? 'בשבוע הזה' : 'השבוע')}</small></button>`; }).join('')}</div>
   <div class="fbk-step"><b>${mv ? 2 : 3}</b>שעה עם ${esc((calP(b.who) || { n: '' }).n)} ${fbkOver(b.who) ? '<small class="fbk-mut">(אפשר גם על שעה תפוסה)</small>' : ''}</div>
   <div class="fbk-wk"><button type="button" class="btn glass sm" data-x="fbkwk" data-n="-1" ${b.wk > 0 ? '' : 'disabled'} aria-label="שבוע קודם">→ שבוע קודם</button>
     <span class="fbk-wkt"><b>${fbkWkName(b.wk)}</b> <small>${dLbl(ww, { day: 'numeric', month: 'numeric' })} עד ${dLbl(isoAdd(ww, 4), { day: 'numeric', month: 'numeric' })}</small></span>
     <button type="button" class="btn glass sm" data-x="fbkwk" data-n="1" ${b.wk < mxw ? '' : 'disabled'} aria-label="שבוע הבא">שבוע הבא ←</button>
     <label class="fbk-jump"><small>קפיצה לתאריך</small><input type="date" id="fbkJump" min="${TODAY_ISO}" max="${fbkMaxDate()}" value="${b.date && b.date >= ww && b.date < isoAdd(ww, 7) ? b.date : (days[0] || ww)}"></label>
     ${b.wk ? '<button type="button" class="btn glass sm" data-x="fbkwk" data-n="0">חזרה להשבוע</button>' : ''}</div>
   ${b.date && b.time && (b.date < ww || b.date >= isoAdd(ww, 7)) ? `<div class="fbk-note">נבחר: ${esc(sel)}. אפשר לקבוע, או לבחור שעה אחרת בשבוע הזה</div>` : ''}
   ${ld ? '<div class="fbk-days fbk-load"><small class="fbk-mut">בודק ביומן מה פנוי…</small></div>' : ''}<div class="fbk-days" ${ld ? 'hidden' : ''}>${free.map(({ d, t }) => `<div class="fbk-day"><h4>${d === TODAY_ISO ? 'היום' : dLbl(d, { weekday: 'short', day: 'numeric', month: 'numeric' })}</h4>${t.length ? t.map((x) => `<button type="button" class="fbk-s ${b.date === d && b.time === x ? 'on' : ''}${bestKey === d + ' ' + x ? ' best' : ''}${bz(d, x) ? ' busy' : ''}" data-x="fbkslot" data-d="${d}" data-t="${x}"${bz(d, x) ? ' title="יש כבר משהו ביומן בשעה הזו. אפשר לקבוע בכל זאת"' : ''}>${bestKey === d + ' ' + x ? '⭐ ' : ''}${x}${bz(d, x) ? ' <small>תפוס</small>' : ''}</button>`).join('') : '<small class="fbk-mut">אין שעה פנויה</small>'}</div>`).join('')}</div>
      ${b.time && !ld ? `<div class="fbk-step"><b>${mv ? 3 : 4}</b>עד מתי (מ-${b.time})</div><div class="cb-row fbk-pills fbk-ends">${fbkEnds(b.who, b.date, b.time).map((m) => `<button type="button" class="pill t ${b.dur === m ? 'on' : ''}" data-x="fbkend" data-m="${m}">עד ${fbkHm(tm(b.time) + m)}</button>`).join('')}</div>` : ''}
      ${clash.length && !ld ? `<div class="cb-warn">⚠️ ל${esc((calP(b.who) || { n: '' }).n)} כבר יש ביומן בזמן הזה: ${clash.slice(0, 3).map((x) => esc((x.time || '') + ' ' + (x.t || x.title || 'פגישה'))).join(' · ')}. הפגישה תיקבע בכל זאת, על הפגישה הקיימת</div>` : ''}
      ${mv && !b.zoom ? `<label class="fbk-note fbk-ntf"><input type="checkbox" data-x="fbknotify" ${b.notify ? 'checked' : ''}> לשלוח ללקוח עכשיו וואטסאפ עם המועד החדש</label>` : ''}
      ${b.zoom ? '<div class="fbk-note">בזום לא יוצאת הודעה אוטומטית ללקוח. את הקישור שולחים לו ידנית</div>' : ''}
   <button type="button" class="btn brand big fbk-go" data-x="fbkok" ${l && !has && sel && !ld && !fbkS().busy ? '' : 'disabled'}>${fbkS().busy ? (mv ? 'מזיז…' : 'קובע…') : sel ? `${ic('check')}${mv ? 'הזזה ל' : 'קביעה'}: ${esc(sel)} עם ${esc((calP(b.who) || { n: '' }).n)} · ${b.zoom ? 'זום' : 'משרד'}` : 'בוחרים שעה'}</button></div>`;
}
// 0163 (Orel 2026-11-30): optional email of someone outside the office -> a Google Calendar invite (meet_guest after meet_book)
const FBK_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function fbkGuestRow(b, l) {
  const g = b.guest || '', le = l && l.email && FBK_EMAIL.test(String(l.email).trim()) ? String(l.email).trim() : '';
  return `<div class="fbk-gbox"><label for="fbkGuest"><b>📧 זימון ביומן גוגל במייל</b><small>למי שמגיע מחוץ למשרד (הלקוח, בן/בת זוג). שמים מייל והוא מקבל זימון גוגל. לא חובה</small></label>
   <div class="fbk-guest"><input type="email" id="fbkGuest" dir="ltr" inputmode="email" autocomplete="off" placeholder="name@gmail.com" value="${esc(g)}">
     ${le && le.toLowerCase() !== g.trim().toLowerCase() ? `<button type="button" class="pill" data-x="fbkguestl" data-e="${esc(le)}">המייל של הלקוח: <span dir="ltr">${esc(le)}</span></button>` : ''}</div>
   <div class="fbk-note fbk-gerr" ${g.trim() && !FBK_EMAIL.test(g.trim()) ? '' : 'hidden'}>המייל לא נראה תקין</div></div>`;
}
function fbkGuestOk(b) { const g = (b && b.guest || '').trim(); return !g || FBK_EMAIL.test(g); }
async function calOk() {
  const b = calBook, l = b && S.leads.find((x) => x.id === b.lid), S2 = fbkS();
  if (!l || !b.time || !b.date || S2.busy) return;
  if (b.mv) return fbkMove(b, l);
  if (!fbkGuestOk(b)) { toast('המייל לזימון לא נראה תקין. מתקנים או מוחקים אותו.'); return; }
  S2.busy = true; render();
  try {
    const r = await __LIVE.meetBook({ lead: l.id, type: b.ft, owner: b.who, date: b.date, time: b.time, dur: b.dur, zoom: !!b.zoom });
    const p = calP(b.who) || { n: '' }, coord = r.coord || ME.id, when = (b.date === TODAY_ISO ? 'היום' : dLbl(b.date)) + ' ' + b.time + ' עד ' + fbkHm(tm(b.time) + b.dur);
    if (typeof stopFlow === 'function') stopFlow('noans', l, 'נקבעה פגישה');
    l.meet = { date: b.date, time: b.time, dur: b.dur, type: b.zoom ? 'zoom' : 'office', title: '', conf: 'sent', fbId: 'm:' + (r.id || ''), mId: r.id || '', fbStatus: '3', fbType: b.ft, with: b.who, withName: p.n, coord, subject: r.subject || '' };
    l.mst = 'set'; l.stage = 'meeting'; l.attended = null; l.status = 'inprog';
    l.next = { d: Math.round((new Date(b.date + 'T00:00') - TODAY) / 864e5), type: 'meeting', text: FBK_TYPES[b.ft].n };
    l.notes.push({ t: nowTxt(), x: `נקבעה ${FBK_TYPES[b.ft].n} עם ${p.n}: ${when}${b.zoom ? ' (זום)' : ''} · נקבעה במערכת ע"י ${ME.name}${b.zoom ? '' : ' · וואטסאפ עם הפרטים יוצא ללקוח'}`, ch: 'sys' });
    if (ME.role === 'coord' && typeof addEv === 'function') addEv('coord', ME.id);
    if (USERS.some((u) => u.id === b.who) && b.who !== ME.id) notify(b.who, `נכנסה לך ${FBK_TYPES[b.ft].n} עם ${l.name}, ${when}`, l.id, 'timeline');
    // the guest invite: the meeting is already saved, so a failure here only says so
    const gm = (b.guest || '').trim(); let gt = '';
    if (gm && r.id) {
      try {
        const g = await __LIVE.meetGuest(r.id, gm);
        l.meet.guest = g.email || gm;
        gt = g.via ? ` זימון ביומן גוגל נשלח ל-${gm} (מהיומן של ${g.via}).` : ` הזימון ל-${gm} נשמר, אבל אין יומן גוגל מחובר ולכן הוא לא נשלח.`;
        l.notes.push({ t: nowTxt(), x: g.via ? `זימון ביומן גוגל נשלח ל-${gm} (מהיומן של ${g.via})` : `זימון ל-${gm} לא נשלח: אין יומן גוגל מחובר`, ch: 'sys' });
      } catch (e) { gt = ` הזימון במייל לא נשלח (${String(e && e.message) === 'bad_email' ? 'מייל לא תקין' : 'שגיאה'}).`; }
    }
    toast(`נקבע ✓ ${FBK_TYPES[b.ft].n} עם ${p.n}, ${when}.${b.zoom ? '' : ' הלקוח מקבל וואטסאפ עם הפרטים' + (gt ? '.' : '')}${gt}`);
    if (b.rs && typeof rsMovedDone === 'function') rsMovedDone(b.rs);
    calDate = b.date; calBook = null; if (b.fixed) cTab = 'timeline';
    save(); render();
    ctLoad(true);
  } catch (e) {
    const m = String(e && e.message || '');
    toast((FBK_ERR[m] || 'הפגישה לא נשמרה. אפשר לנסות שוב') + '.');
    if (m === 'busy') { b.time = ''; ctLoad(true); }
  } finally { S2.busy = false; render(); }
}
// 0140: move a meeting booked here to another time / seller (meet_move). Same row, so Google, WhatsApp reminder and counts follow it
async function fbkMove(b, l) {
  const S2 = fbkS(); if (!l || !l.meet || l.meet.mId !== b.mv) return;
  S2.busy = true; render();
  try {
    const old = meetTxt(l), p = calP(b.who) || { n: '' };
    const r = await __LIVE.meetMove({ id: b.mv, date: b.date, time: b.time, dur: b.dur, owner: b.who, notify: !!b.notify });
    const when = (b.date === TODAY_ISO ? 'היום' : dLbl(b.date)) + ' ' + b.time + ' עד ' + fbkHm(tm(b.time) + b.dur);
    Object.assign(l.meet, { date: b.date, time: b.time, dur: b.dur, with: b.who, withName: p.n });
    l.next = { d: Math.round((new Date(b.date + 'T00:00') - TODAY) / 864e5), type: 'meeting', text: FBK_TYPES[b.ft].n };
    l.notes.push({ t: nowTxt(), x: `הפגישה הוזזה: ${old} ← ${when} עם ${p.n} · ע"י ${ME.name}${r && r.notified ? ' · וואטסאפ עם המועד החדש יוצא ללקוח' : ' · ללקוח לא נשלחה הודעה'}`, ch: 'sys' });
    if (USERS.some((u) => u.id === b.who) && b.who !== ME.id) notify(b.who, `הפגישה עם ${l.name} הוזזה ל${when}`, l.id, 'timeline');
    toast(`הוזז ✓ ${when} עם ${p.n}.${r && r.notified ? ' הלקוח מקבל וואטסאפ עם המועד החדש' : ' ללקוח לא נשלחה הודעה'}`);
    if (b.rs && typeof rsMovedDone === 'function') rsMovedDone(b.rs);
    calDate = b.date; calBook = null; if (b.fixed) cTab = 'timeline';
    save(); render(); ctLoad(true);
  } catch (e) {
    const m = String(e && e.message || '');
    toast((FBK_ERR[m] || 'השינוי לא נשמר. אפשר לנסות שוב') + '.');
    if (m === 'busy') { b.time = ''; ctLoad(true); }
  } finally { S2.busy = false; render(); }
}
// the card's quick action (client-card.js): only while no meeting is set
function fbkBtn(l) { return l && !(typeof futMeet === 'function' && futMeet(l)) ? `<button type="button" class="cc-a fbk-a" data-x="qbook" data-id="${esc(l.id)}">${ic('cal', 18)}<span>קביעת פגישה</span></button>` : ''; }
// "נקבעה פגישה" in the leads queue used to book a made-up time; now it opens this card on the client
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x="qbook"]');
  if (!t) return;
  e.preventDefault(); e.stopImmediatePropagation();
  calBook = { k: 'meet', who: '', date: '', time: '', title: '', lid: t.dataset.id, fixed: true };
  if (typeof goClient === 'function') goClient(t.dataset.id, cTab || 'timeline'); else render();
  scrollTo({ top: 0, behavior: 'smooth' });
}, true);
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x^="fbk"]'); if (!t || !calBook) return;
  const x = t.dataset.x, b = calBook;
  if (x === 'fbktype') { b.ft = t.dataset.k; b.dur = FBK_TYPES[b.ft].dur; b.time = ''; if (!b.whoSet) b.who = ''; }
  if (x === 'fbkzoom') b.zoom = t.dataset.z === '1';
  if (x === 'fbkend') { b.dur = +t.dataset.m; }
  if (x === 'fbkwho') { b.who = t.dataset.w; b.whoSet = true; b.time = ''; }
  if (x === 'fbkslot') { b.date = t.dataset.d; b.time = t.dataset.t; b.dur = FBK_TYPES[b.ft].dur; fbkFitDur(b); }
  if (x === 'fbklead') { b.lid = t.dataset.id; fbkS().q = ''; }
  if (x === 'fbkwk') { const n = +t.dataset.n; fbkWkSet(b, n === 0 ? 0 : (b.wk || 0) + n); }
  if (x === 'fbkok') { calOk(); return; }
  if (x === 'fbkguestl') { b.guest = t.dataset.e || ''; }
  if (x === 'fbknotify') { b.notify = !!t.checked; return; }
  render();
});
document.addEventListener('change', (e) => {
  if (!e.target || e.target.id !== 'fbkJump' || !calBook) return;
  const v = e.target.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  const d = v < TODAY_ISO ? TODAY_ISO : v > fbkMaxDate() ? fbkMaxDate() : v;
  fbkWkSet(calBook, Math.round((Date.parse(wkStart(d)) - Date.parse(fbkWk0())) / 6048e5)); render();
});
// closing the card without booking: the calendar goes back to the week it showed before
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x="cbclose"]');
  if (t && calBook && calBook.cd0 != null) calDate = calBook.cd0;
}, true);
document.addEventListener('input', (e) => {   // typing the guest email: no re-render (keeps the cursor), only the hint
  if (!e.target || e.target.id !== 'fbkGuest' || !calBook) return;
  calBook.guest = e.target.value;
  const w = document.querySelector('.fbk .fbk-gerr'); if (w) w.hidden = !(e.target.value.trim() && !FBK_EMAIL.test(e.target.value.trim()));
});
document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'fbkQ') { fbkS().q = e.target.value; const pos = e.target.selectionStart; render(); const i = document.getElementById('fbkQ'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} } }
});

// cancel a meeting booked here (client card): meet_cancel keeps the row, marked cancelled, and stops its WhatsApp messages
function fbkCancelBtn(l) { return l && l.meet && l.meet.mId && l.meet.fbStatus !== '2' && futMeet(l) ? `<button type="button" class="btn glass sm" data-x="fbkmove" data-id="${esc(l.id)}">שינוי מועד</button><button type="button" class="btn glass sm" data-x="fbkcancel" data-id="${esc(l.id)}">ביטול הפגישה</button>` : ''; }
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-x="fbkmove"]'); if (!t) return;
  e.preventDefault(); e.stopImmediatePropagation(); fbkMoveStart(t.dataset.id);
}, true);
function fbkMoveStart(id) {
  const l = S.leads.find((x) => x.id === id); if (!l || !l.meet || !l.meet.mId) return;
  const M = l.meet, ft = FBK_TYPES[M.fbType] ? M.fbType : '301';
  calBook = { k: 'meet', who: FBK_ALL.includes(M.with) ? M.with : '', whoSet: true, date: '', time: '', title: '', lid: l.id, fixed: true,
    mv: M.mId, ft, dur: M.dur || FBK_TYPES[ft].dur, zoom: M.type === 'zoom', notify: false };
  if (typeof goClient === 'function') goClient(l.id, cTab || 'timeline'); else render();
  scrollTo({ top: 0, behavior: 'smooth' });
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest && e.target.closest('[data-x="fbkcancel"]'); if (!t) return;
  const l = S.leads.find((x) => x.id === t.dataset.id); if (!l || !l.meet || !l.meet.mId) return;
  if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'לחיצה נוספת מבטלת'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'ביטול הפגישה'; } }, 4000); return; }
  await fbkCancelDo(l);
});
async function fbkCancelDo(l) {
  try {
    await __LIVE.meetCancel(l.meet.mId);
    l.notes.push({ t: nowTxt(), x: `הפגישה של ${meetTxt(l)} בוטלה ע"י ${ME.name}`, ch: 'sys' });
    l.meet.fbStatus = '2'; l.mst = 'cancel'; l.meet = null; l.stage = 'contact';
    toast('הפגישה בוטלה. ההודעות ללקוח נעצרו'); save(); ctLoad(true); render(); return true;
  } catch (err) { toast('לא הצלחתי לבטל. אפשר לנסות שוב'); return false; }
}
