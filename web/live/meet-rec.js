// ---- live: הקלטת פגישה + סיכום AI (Orel 2026-11-24, 0094 + edge fn meet-ai). Appended by build-live.mjs: var/function only.
// 1. Client card header: one button "הקלטת פגישה" starts recording at once (Orel 2026-11-24: no verbal-consent step).
//    The meeting type is guessed (תכנון פיננסי once the client signed / has a plan, otherwise פגישה ראשונה).
// 2. While recording, a bar at the bottom (also in מצב פגישה, so the client sees it is on) shows the time, "סיום ושמירה" and
//    "עצירה ומחיקה". The audio goes up every minute to the private bucket, so a closed tab loses at most a minute.
// 3. The client card lists the recordings with their status and the AI summary; the summary is also a note on the card.
// 4. Bell popup (Or + managers): "סיכום יומי לאור": short points per client who entered support today + a suggested
//    message to copy. Nothing is sent from the system.
// 5. (Orel 1/12) X on the bar hides it from the screen (recording goes on); a small dot in the corner brings it back.
//    After a page refresh the recording is NOT lost: the bar and the client card offer "המשך הקלטה" (same recording,
//    meet-ai joins the runs), "סיום ושמירה" (what reached the server) or "עצירה ומחיקה".
var MR = { rec: null, lists: {}, loading: {}, cfg: null, dig: null, digDay: 0, msg: '', hide: false, cut: null };
var MR_CUR_KEY = 'myside-mr-cur';
function mrSave(R) { try { localStorage.setItem(MR_CUR_KEY, JSON.stringify({ id: R.id, lead: R.lead, name: R.name, kind: R.kind, n: R.sent, secs: Math.round(mrLiveSecs()), mime: R.mime || '', t: Date.now() })); } catch (_) {} }
function mrClear() { try { localStorage.removeItem(MR_CUR_KEY); } catch (_) {} }
var MR_KIND = { first: 'פגישה ראשונה', finplan: 'תכנון פיננסי', other: 'פגישה אחרת' };
var MR_ST = { rec: ['מקליט עכשיו', 'warm'], queued: ['בתור לתמלול', ''], stt: ['מתמלל…', ''], transcribed: ['מסכם…', ''], ai: ['מסכם…', ''],
  done: ['הסיכום מוכן', 'ok'], error: ['שגיאה', 'late'], refused: ['הלקוח לא אישר הקלטה', ''], cancelled: ['נעצרה ונמחקה', ''] };
var MR_MIC_KEY = 'myside-mr-mic';
Object.assign(ICONS, { mic: ICONS.mic || '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>' });
function mrOk() { return typeof __LIVE !== 'undefined' && !!__LIVE.mrStart && !!(navigator.mediaDevices && window.MediaRecorder); }
function mrTime(s) { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
function mrWhen(t) { try { return new Date(t).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } }
function mrMime() { for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (_) {} } return ''; }
function mrGuessKind(l) { return l && (l.fp || l.trk || (l.contracts || []).some((c) => c.status === 'signed')) ? 'finplan' : 'first'; }
function mrLiveSecs() { const r = MR.rec; return r ? (r.acc + (r.paused ? 0 : (Date.now() - r.t0) / 1000)) : 0; }

// ---------------------------------------------------------------- client card: header button + recordings card
function mrBtn(l) {
  if (!mrOk() || !l) return '';
  const on = !MR.hide && ((MR.rec && MR.rec.lead === l.id) || (!MR.rec && MR.cut && MR.cut.lead === l.id));
  if (MR.hide && MR.rec && MR.rec.lead === l.id) return `<button type="button" class="cc-a mr-a" data-mrx="show" data-id="${esc(l.id)}" title="הקלטת פגישה">${ic('mic', 18)}<span>הקלטת פגישה</span></button>`;
  return `<button type="button" class="cc-a mr-a${on ? ' on' : ''}" data-mrx="${on ? 'bar' : 'open'}" data-id="${esc(l.id)}" title="הקלטת הפגישה עם הלקוח לסיכום AI">${on ? '<i class="mr-dot"></i>' : ic('mic', 18)}<span>${on ? 'מקליט' : 'הקלטת פגישה'}</span></button>`;
}
function mrLoad(id, force) {
  if (!mrOk() || MR.loading[id] || (!force && MR.lists[id])) return;
  MR.loading[id] = true;
  __LIVE.mrList(id).then((r) => { MR.lists[id] = r; }, () => { MR.lists[id] = MR.lists[id] || []; })
    .finally(() => { MR.loading[id] = false; mrPaint(id);
      const busy = (MR.lists[id] || []).some((x) => ['queued', 'stt', 'transcribed', 'ai'].includes(x.st) || (x.st === 'rec' && !(MR.rec && MR.rec.id === x.id)));   // someone else's recording: the card follows it to the summary
      if (busy) setTimeout(() => { if (document.querySelector(`.mr-card[data-id="${CSS.escape(id)}"]`)) mrLoad(id, true); }, 45000); });
}
function mrCardInner(id) {
  const L = MR.lists[id] || [];
  if (!L.length) return '';
  return `<div class="card-head"><div><h3>${ic('mic', 16)} הקלטות פגישה</h3><small>הסיכום נכתב אוטומטית גם להערות. רק בתוך המערכת, לא נשלח לאף אחד.</small></div></div>
   ${L.map((x) => { let st = MR_ST[x.st] || [x.st, ''];
     const live = MR.rec && MR.rec.id === x.id;
     if (live && MR.hide) return '';
     const cut = x.st === 'rec' && !live && (x.mine || (MR.cut && MR.cut.id === x.id));
     if (cut) st = ['נקטעה', 'late'];
     return `<div class="mr-i">
      <div class="mr-ih"><b>${MR_KIND[x.kind] || 'פגישה'}</b><small>${esc(mrWhen(x.at))}${x.secs ? ' · ' + mrTime(x.secs) : ''}${x.by ? ' · ' + esc(x.by) : ''}</small><span class="chip ${st[1]}">${st[0]}</span></div>
      ${cut ? `<div class="mr-cut"><small>ההקלטה נקטעה (רענון או סגירת הדף). מה שעלה לשרת שמור.</small>
        ${MR.cut && MR.cut.id === x.id && !MR.rec ? `<button type="button" class="btn sm" data-mrx="resume">המשך הקלטה</button>` : ''}
        <button type="button" class="btn sm pri" data-mrx="cfin" data-rid="${esc(x.id)}" data-lead="${esc(id)}" data-secs="${+x.secs || 0}">סיום ושמירה</button>
        <button type="button" class="btn sm" data-mrx="cdel" data-rid="${esc(x.id)}" data-lead="${esc(id)}">עצירה ומחיקה</button></div>` : ''}
      ${x.st === 'error' && x.err ? `<small class="mr-err">${esc(x.err)}</small>` : ''}
      ${x.sum ? `<details class="mr-sum"><summary>הסיכום</summary><p>${esc(x.sum)}</p></details>` : ''}
      ${mrScoreBox(x)}
      ${x.tx ? `<button type="button" class="linkb" data-mrx="tx" data-rid="${esc(x.id)}">תמלול מלא</button>` : ''}
     </div>`; }).join('')}`;
}
// meeting score (0134, managers only: mr_list sends score/sd only to them). Rubric 1 = first meeting, 2 = financial planning.
var MR_SC_ST = { done: ['בוצע', 'var(--good)'], partial: ['חלקי', 'var(--warn)'], not_done: ['לא בוצע', 'var(--bad)'], na: ['לא רלוונטי', 'var(--muted)'] };
function mrScoreBox(x) {
  const D = x.sd;
  if (!D || !Array.isArray(D.items)) return '';
  const sc = D.max > 0 ? Math.round((D.got / D.max) * 100) : null;
  let last = '';
  const rows = D.items.map((it) => { const st = MR_SC_ST[it.st] || [it.st, ''];
    const h = it.sec !== last ? `<div class="mr-sc-sec">${esc(it.sec)}</div>` : ''; last = it.sec;
    return h + `<div class="mr-sc-r"><span style="color:${st[1]}">${st[0]}</span><span>${esc(it.t)}</span><small>${it.pts == null ? '' : `${+(+it.pts).toFixed(1)}/${it.max}`}</small>${it.q ? `<small class="mr-sc-q">"${esc(it.q)}"${it.at ? ` (${esc(it.at)})` : ''}</small>` : ''}</div>`; }).join('');
  const cls = sc == null ? '' : sc >= 80 ? 'ok' : sc >= 60 ? 'warm' : 'late';
  return `<details class="mr-sum mr-sc"><summary>ציון הפגישה: <span class="chip ${cls}">${sc == null ? '—' : sc}</span> <small>${esc(D.path_name || '')}${D.share != null ? ` · איש הצוות דיבר ${Math.round(D.share * 100)}%` : ''}</small></summary>
    <div class="mr-sc-l">${rows}</div><small class="mr-sc-n">${+(+D.got).toFixed(1)} מתוך ${+D.max} נקודות. סעיף לא רלוונטי לא נספר.</small></details>`;
}
function mrCard(l) {
  if (!mrOk() || !l) return '';
  mrLoad(l.id);
  const inner = mrCardInner(l.id);
  return `<div class="card mr-card" data-id="${esc(l.id)}"${inner ? '' : ' hidden'}>${inner}</div>`;
}
function mrPaint(id) {
  document.querySelectorAll(`.mr-card[data-id="${CSS.escape(id)}"]`).forEach((c) => { const h = mrCardInner(id); c.innerHTML = h; c.hidden = !h; });
  document.querySelectorAll(`.mr-a[data-id="${CSS.escape(id)}"]`).forEach((b) => { const l = S.leads.find((x) => x.id === id); if (l) b.outerHTML = mrBtn(l); });
}

// ---------------------------------------------------------------- recording
async function mrGo(l, kind, mic, cont) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: mic ? { exact: mic } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) { toast('אין גישה למיקרופון. צריך לאשר מיקרופון בדפדפן (סמל המנעול ליד הכתובת)'); return; }
  const mime = mrMime();
  let st;
  if (cont) st = { id: cont.id };
  else try { st = await __LIVE.mrStart(l.id, kind, 'yes', mime); } catch (e) { stream.getTracks().forEach((t) => t.stop()); toast('ההקלטה לא התחילה: ' + String((e && e.message) || e).slice(0, 80)); return; }
  let rec;
  try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 }); }
  catch (_) { rec = new MediaRecorder(stream); }
  const R = MR.rec = { id: st.id, lead: l.id, name: l.name, kind, stream, mr: rec, n: cont ? cont.n : 0, sent: cont ? cont.n : 0, mime, chain: Promise.resolve(), t0: Date.now(), acc: cont ? cont.secs : 0, paused: false, fail: 0, wl: null, stopping: false };
  rec.ondataavailable = (ev) => { if (!ev.data || !ev.data.size) return; const n = R.n++, b = ev.data, secs = Math.round(mrLiveSecs());
    R.chain = R.chain.then(() => mrUpload(R, n, b, secs)); };
  rec.onstop = () => { R.chain = R.chain.then(() => mrDone(R)); };
  rec.start(30000);
  MR.cut = null; mrSave(R);
  try { if (navigator.wakeLock) R.wl = await navigator.wakeLock.request('screen'); } catch (_) {}
  mrWatch(R);
  mrBar(); mrPaint(l.id);
  toast(cont ? 'ההקלטה ממשיכה' : 'ההקלטה התחילה');
}
async function mrUpload(R, n, blob, secs) {
  for (let i = 0; i < 4; i++) {
    try { await __LIVE.mrPart(R.id, n, blob, secs); R.sent = n + 1; R.fail = 0; if (MR.rec === R) mrSave(R); mrBar(); return; }
    catch (e) { R.fail++; mrBar(); await new Promise((r) => setTimeout(r, 3000 * (i + 1))); }
  }
  R.lost = (R.lost || 0) + 1; mrBar();
}
async function mrDone(R) {
  const cancel = !!R.cancel, secs = Math.round(R.acc);
  try { await __LIVE.mrFinish(R.id, R.sent, secs, cancel); toast(cancel ? 'ההקלטה נעצרה ונמחקת' : 'ההקלטה נשמרה. הסיכום יופיע בכרטיס הלקוח תוך כמה דקות'); }
  catch (e) { toast('שמירת ההקלטה נכשלה: ' + String((e && e.message) || e).slice(0, 80)); }
  mrClear(); MR.rec = null; MR.hide = false; mrBar(); mrLoad(R.lead, true);
}
// Is the microphone hearing anything? (Orel 1/12: a 2-hour meeting recorded on a phone came out silent.)
// A level check every second: 20 s of near silence, a muted track (a phone call / another app took the mic) or a page
// that went to the background on a phone (screen off) shows a warning on the bar and makes the hidden dot amber.
function mrWatch(R) {
  R.quiet = 0; R.warnMic = '';
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    R.ac = new AC(); const src = R.ac.createMediaStreamSource(R.stream), an = R.ac.createAnalyser(); an.fftSize = 2048; src.connect(an);
    const buf = new Float32Array(an.fftSize);
    R.lvl = setInterval(() => {
      if (R.stopping || R.paused) return;
      if (R.ac.state === 'suspended') R.ac.resume().catch(() => {});
      an.getFloatTimeDomainData(buf); let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      R.quiet = rms < 0.002 ? R.quiet + 1 : 0;
      mrMicWarn(R);
    }, 1000);
  } catch (_) {}
  const tr = R.stream.getAudioTracks()[0];
  if (tr) { tr.addEventListener('mute', () => mrMicWarn(R)); tr.addEventListener('unmute', () => mrMicWarn(R)); tr.addEventListener('ended', () => mrMicWarn(R)); }
  R.vis = () => {
    if (MR.rec !== R || R.stopping) return;
    if (document.hidden) { R.wasHidden = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent); return; }
    try { if (navigator.wakeLock && (!R.wl || R.wl.released)) navigator.wakeLock.request('screen').then((w) => { R.wl = w; }, () => {}); } catch (_) {}
    if (R.wasHidden) { R.wasHidden = false; toast('בטלפון ההקלטה עלולה לא לקלוט קול כשהמסך כבוי או כשעוברים לאפליקציה אחרת. השאירו את המסך דולק על המערכת'); }
  };
  document.addEventListener('visibilitychange', R.vis);
}
function mrMicWarn(R) {
  const tr = R.stream && R.stream.getAudioTracks()[0];
  const w = !tr || tr.readyState === 'ended' ? 'המיקרופון נותק. סיימו ושמרו והתחילו הקלטה חדשה'
    : tr.muted ? 'המיקרופון תפוס או מושתק (שיחה או אפליקציה אחרת). ההקלטה לא קולטת קול'
    : R.quiet >= 20 ? 'המיקרופון לא קולט קול. בדקו שהוא לא מושתק ושהוא קרוב לשיחה' : '';
  if (w === R.warnMic) return;
  R.warnMic = w; mrBar();
}
function mrUnwatch(R) {
  clearInterval(R.lvl);
  try { if (R.ac) R.ac.close(); } catch (_) {}
  if (R.vis) document.removeEventListener('visibilitychange', R.vis);
}
function mrStop(cancel) {
  const R = MR.rec; if (!R || R.stopping) return;
  R.stopping = true; R.cancel = !!cancel; mrUnwatch(R);
  R.acc = mrLiveSecs(); R.paused = true;
  try { if (R.wl) R.wl.release(); } catch (_) {}
  try { R.mr.state !== 'inactive' ? R.mr.stop() : R.chain.then(() => mrDone(R)); } catch (_) { R.chain.then(() => mrDone(R)); }
  R.stream.getTracks().forEach((t) => t.stop());
  mrBar();
}
function mrPause() {
  const R = MR.rec; if (!R || R.stopping) return;
  if (R.paused) { R.mr.resume(); R.t0 = Date.now(); R.paused = false; } else { R.acc = mrLiveSecs(); R.mr.pause(); R.paused = true; }
  mrBar();
}
var MR_TICK = null;
function mrBar() {
  let b = document.getElementById('mrBar');
  const R = MR.rec, C = !R && MR.cut;
  let m = document.getElementById('mrMini');
  if (!(R && MR.hide) && m) m.remove();
  if (!R && !C) { if (b) b.remove(); clearInterval(MR_TICK); MR_TICK = null; return; }
  if (R && MR.hide) {
    if (b) b.remove();
    if (!m) { document.body.insertAdjacentHTML('beforeend', '<button type="button" class="mr-mini" id="mrMini" data-mrx="show" title="הצגת הפס" aria-label="הצגת הפס"><i></i></button>'); m = document.getElementById('mrMini'); }
    m.classList.toggle('warn', !!R.warnMic); m.title = R.warnMic || 'הצגת הפס';
    return;
  }
  if (!b) { document.body.insertAdjacentHTML('beforeend', '<div class="mr-bar" id="mrBar" role="status" aria-live="polite"></div>'); b = document.getElementById('mrBar'); }
  if (C) {
    b.innerHTML = C.busy ? `<i class="mr-dot off"></i><span>${C.busy}</span>`
      : `<i class="mr-dot off"></i><span class="mr-bt"><b>ההקלטה נקטעה</b> · ${esc(C.name || '')} · ${MR_KIND[C.kind] || 'פגישה'} · ${mrTime(C.secs)} נשמרו</span>
       <button type="button" class="btn sm" data-mrx="resume">המשך הקלטה</button>
       <button type="button" class="btn sm pri" data-mrx="cfin" data-rid="${esc(C.id)}" data-lead="${esc(C.lead)}" data-secs="${+C.secs || 0}">סיום ושמירה</button>
       <button type="button" class="btn sm glass" data-mrx="cdel" data-rid="${esc(C.id)}" data-lead="${esc(C.lead)}">עצירה ומחיקה</button>`;
    return;
  }
  const warn = R.warnMic ? `<small class="mr-warn">${esc(R.warnMic)}</small>` : R.lost ? `<small class="mr-warn">${R.lost} דקות לא עלו לשרת</small>` : R.fail ? '<small class="mr-warn">אין חיבור, מנסה שוב…</small>' : '';
  b.innerHTML = R.stopping ? `<i class="mr-dot off"></i><span>${R.cancel ? 'עוצר ומוחק…' : 'שומר את ההקלטה…'}</span>`
    : `<i class="mr-dot${R.paused ? ' off' : ''}"></i><span class="mr-bt"><b>${R.paused ? 'מושהה' : 'מקליט'}</b> · ${esc(R.name)} · ${MR_KIND[R.kind]} · <span id="mrClock">${mrTime(mrLiveSecs())}</span></span>${warn}
     <button type="button" class="btn sm" data-mrx="pause">${R.paused ? 'המשך' : 'השהיה'}</button>
     <button type="button" class="btn sm pri" data-mrx="stop">סיום ושמירה</button>
     <button type="button" class="btn sm glass" data-mrx="cancel" title="הלקוח ביקש להפסיק: ההקלטה נמחקת ולא מסוכמת">עצירה ומחיקה</button>
     <button type="button" class="mr-x" data-mrx="hide" title="הסתרת הפס (ההקלטה ממשיכה)" aria-label="הסתרת הפס, ההקלטה ממשיכה">✕</button>`;
  if (!MR_TICK) MR_TICK = setInterval(() => { const c = document.getElementById('mrClock'); if (c) c.textContent = mrTime(mrLiveSecs()); }, 1000);
}
window.addEventListener('beforeunload', (e) => { if (MR.rec && !MR.rec.stopping) { e.preventDefault(); e.returnValue = ''; } });
// after a refresh: the recording this browser was making is offered again (checked with the server: still 'rec')
function mrRecover(tries) {
  let c = null; try { c = JSON.parse(localStorage.getItem(MR_CUR_KEY) || 'null'); } catch (_) {}
  if (!c || !c.id || MR.rec) return;
  if (Date.now() - (c.t || 0) > 12 * 3600e3) { mrClear(); return; }
  if (!mrOk()) { if ((tries || 0) < 40) setTimeout(() => mrRecover((tries || 0) + 1), 3000); return; }
  __LIVE.mrList(c.lead).then((L) => {
    const x = (L || []).find((r) => r.id === c.id);
    if (!x || x.st !== 'rec') { mrClear(); return; }
    MR.cut = { ...c, secs: Math.max(+c.secs || 0, +x.secs || 0) }; MR.lists[c.lead] = L; mrBar(); mrPaint(c.lead);
  }, () => { if ((tries || 0) < 40) setTimeout(() => mrRecover((tries || 0) + 1), 3000); });
}
setTimeout(() => mrRecover(0), 1500);
async function mrCutEnd(rid, lead, secs, cancel) {
  if (MR.rec && MR.rec.id === rid) return;
  const own = MR.cut && MR.cut.id === rid;
  if (own) { MR.cut.busy = cancel ? 'עוצר ומוחק…' : 'שומר את ההקלטה…'; mrBar(); }
  const parts = Math.max(own ? +MR.cut.n || 0 : 0, secs > 0 ? 1 : 0);
  try { await __LIVE.mrFinish(rid, parts, secs, cancel || !parts); toast(cancel || !parts ? 'ההקלטה נעצרה ונמחקת' : 'ההקלטה נשמרה. הסיכום יופיע בכרטיס הלקוח תוך כמה דקות'); if (own) { mrClear(); MR.cut = null; } }
  catch (e) { toast('הפעולה נכשלה: ' + String((e && e.message) || e).slice(0, 80)); if (own) MR.cut.busy = ''; }
  mrBar(); mrLoad(lead, true);
}

// ---------------------------------------------------------------- transcript viewer
function mrCloseTx() { const d = document.getElementById('mrDlg'); if (d) d.remove(); }
function mrShowTx(id) {
  __LIVE.mrTranscript(id).then((d) => {
    const T = Array.isArray(d.t) ? d.t : [];
    const old = document.getElementById('mrDlg'); if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="mr-dlg" id="mrDlg" role="dialog" aria-modal="true" aria-label="תמלול הפגישה"><div class="mr-box mr-tx">
      <h3>${ic('mic', 18)} תמלול הפגישה</h3><small class="mr-note">תמלול אוטומטי: יכולות להיות טעויות בשמות ובמספרים.</small>
      <div class="mr-txl">${T.map((x) => `<p><small>${mrTime(x.s)} · ${esc(String(x.sp || '').replace('speaker_', 'דובר '))}</small>${esc(x.x)}</p>`).join('') || '<p>אין תמלול</p>'}</div>
      <div class="mr-acts"><button type="button" class="btn" data-mrx="close">סגירה</button></div></div></div>`);
  }, (e) => toast('אין גישה לתמלול: ' + String((e && e.message) || e).slice(0, 60)));
}

// ---------------------------------------------------------------- bell popup: Or's daily digest
function mrIlDay(off) { const d = new Date(Date.now() - (off || 0) * 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }
function mrDigHtml() {
  const D = MR.dig; if (!D || !D.allowed) return '';
  const items = D.items || [], wait = D.wait || [];
  return `<div class="mr-dig"><div class="push-l">🎙️ סיכום יומי לאור · ${MR.digDay ? 'אתמול' : 'היום'} <button type="button" class="linkb" data-mrx="digday">${MR.digDay ? 'להיום' : 'לאתמול'}</button></div>
    ${items.map((x) => `<div class="mr-dg-i"><button type="button" class="deal-n" data-client="${esc(x.lead)}" data-tab="overview"><b>${esc(x.name)}</b><small>נכנס לליווי${x.rep ? ' · ' + esc(x.rep) : ''}</small></button>
      <p class="mr-dg-b">${esc(x.b)}</p>
      ${x.m ? `<div class="mr-dg-m"><small>הצעה להודעה (לא נשלחת מהמערכת):</small><p>${esc(x.m)}</p><button type="button" class="btn sm" data-mrx="copy" data-t="${esc(x.m)}">העתקה</button></div>` : ''}</div>`).join('')}
    ${wait.length ? `<small>${wait.length === 1 ? 'מחכה' : 'מחכים'} לסיכום${MR.digDay ? '' : ` (מ-${D.hour || 19}:00)`}: ${wait.map(esc).join(', ')}</small>` : ''}
    ${!items.length && !wait.length ? `<small>${MR.digDay ? 'אתמול' : 'היום'} אף לקוח עוד לא נכנס לליווי</small>` : ''}</div>`;
}
function mrDigBox(pop) {
  if (!pop || typeof __LIVE === 'undefined' || !__LIVE.mrDigest) return;
  const draw = () => { const o = pop.querySelector('.mr-dig'); if (o) o.remove(); const h = mrDigHtml(); if (!h) return;
    const after = pop.querySelector('.deal-box') || pop.querySelector('.push-box') || pop.querySelector('.np-h'); if (after) after.insertAdjacentHTML('afterend', h); };
  draw();
  if (!pop.hidden) __LIVE.mrDigest(mrIlDay(MR.digDay)).then((r) => { MR.dig = r; draw(); }, () => {});
}

// ---------------------------------------------------------------- clicks
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-mrx]');
  if (!b) { if (e.target && e.target.id === 'mrDlg') mrCloseTx(); return; }
  const a = b.dataset.mrx;
  if (a === 'digday' || a === 'copy') e.stopPropagation();
  if (a === 'open') { const l = S.leads.find((x) => x.id === b.dataset.id); if (!l) return;
    if (MR.rec) { toast('כבר מקליטים פגישה אחרת. קודם מסיימים אותה'); return; }
    if (MR.cut) { toast('יש הקלטה שנקטעה. קודם ממשיכים, שומרים או מוחקים אותה'); mrBar(); return; }
    let mic = ''; try { mic = localStorage.getItem(MR_MIC_KEY) || ''; } catch (_) {}
    mrGo(l, mrGuessKind(l), mic); return; }
  if (a === 'hide') { MR.hide = true; mrBar(); if (MR.rec) mrPaint(MR.rec.lead); return; }
  if (a === 'show') { MR.hide = false; mrBar(); if (MR.rec) mrPaint(MR.rec.lead); return; }
  if (a === 'resume') { const c = MR.cut; if (!c || MR.rec) return; let mic = ''; try { mic = localStorage.getItem(MR_MIC_KEY) || ''; } catch (_) {}
    mrGo({ id: c.lead, name: c.name }, c.kind, mic, c); return; }
  if (a === 'cfin' || a === 'cdel') { if (a === 'cdel' && !confirm('למחוק את ההקלטה? היא לא תסוכם')) return; mrCutEnd(b.dataset.rid, b.dataset.lead, +b.dataset.secs || 0, a === 'cdel'); return; }
  if (a === 'bar') { const x = document.getElementById('mrBar'); if (x) x.classList.add('flash'), setTimeout(() => x.classList.remove('flash'), 900); return; }
  if (a === 'close') { mrCloseTx(); return; }
  if (a === 'stop') { mrStop(false); return; }
  if (a === 'pause') { mrPause(); return; }
  if (a === 'cancel') { mrStop(true); return; }
  if (a === 'tx') { mrShowTx(b.dataset.rid); return; }
  if (a === 'digday') { MR.digDay = MR.digDay ? 0 : 1; MR.dig = null; mrDigBox(document.getElementById('notifPop')); return; }
  if (a === 'copy') { const t = b.dataset.t || ''; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('ההודעה הועתקה'), () => toast('לא הצלחנו להעתיק')); return; }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('mrDlg')) mrCloseTx(); });
