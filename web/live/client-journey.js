/* ---- live: צד הלקוח = כל מה שהלקוח מקבל, לפי סדר המסע (Orel 2026-11-20: "שתכניס את כל האוטומציות הכל כולל הכל") ----
   One screen to review everything a client sees: our own automations (auto_* engine, 0036/0046/0050, texts read live from
   auto_admin when the viewer is a manager, otherwise the copy in cj-our.js), the booking page (0049), the questionnaire,
   the PowerDoc signing message, the support WhatsApp group (0047), and the templates that already live in Bulldog and are
   sent by Fireberry / Make (cj-data.js). Variables are filled with sample values, never with a real client. */
var CJ = { f: 'all', grp: null, grpLoading: false, awTried: false };
var CJ_SAMPLE = {
  first: 'דנה', name: 'דנה לוי', coord: 'תמרה', rep: 'מור', seller: 'מור', meet_time: '12:00', meet_when: 'יום ראשון 22.11',
  address: 'דוד סחרוב 3, ראשון לציון, קומה 7', waze: 'https://waze.com/ul/hsv8wp0j76',
  book_link: 'https://myside-live.pages.dev/book?l=…', pay_link: 'https://pay…/myside', bit_link: 'https://bit…', review_link: 'https://g.page/…', q_link: 'https://myside-live.pages.dev/#q-…', ref_link: 'https://…'
};
var CJ_STAGES = [
  ['lead', 'השאיר פרטים', 'ליד חדש נכנס מכל מקור: פייסבוק, אתר, וובינר, הפניה'],
  ['noans', 'לא ענה לשיחות', 'אחרי 4 שיחות יוצאות שלא נענו (כל אחת צלצלה 20 שניות לפחות)'],
  ['book', 'קובע לבד מועד', 'הקישור האישי מההודעות פותח את עמוד הקביעה'],
  ['meet', 'נקבעה פגישה', 'אישור, שאלון, תזכורות ושינוי מועד'],
  ['noshow', 'לא הגיע לפגישה', 'פגישה סומנה "בוטלה" עם סיבה "הבריז"'],
  ['nosign', 'הגיע ולא חתם', 'רצף של ימים 1, 3 ו-7 אחרי הפגישה'],
  ['sign', 'הסכם לחתימה', 'הקישור לחתימה דיגיטלית ב-PowerDoc'],
  ['signed', 'נחתם: ברוכים הבאים', 'קליטה, תשלום, מסמכים, קבוצת ליווי ופגישת תכנון'],
  ['after', 'לקוח בליווי ואחרי', 'הפניות וקהילת המשקיעים'],
  ['camp', 'קמפיינים ושיווק', 'תבניות של קמפיינים ופרויקטים, נשלחות ידנית או מ-Make לפי קמפיין']];
var CJ_FLOW_STAGE = { newlead: 'lead', noans: 'noans', booked: 'meet', noshow: 'noshow', nosign: 'nosign', signed: 'signed', replan: 'signed' };
var CJ_FLOW_NAME = { newlead: 'ליד חדש', noans: 'אין מענה', booked: 'לפני פגישה', noshow: 'לא הגיע', nosign: 'הגיע ולא חתם', signed: 'נחתם ליווי', replan: 'שינוי פגישת תכנון' };

function cjFill(t, ex) {
  return String(t || '')
    .replace(/\{\{(\d+)\}\}/g, (m, i) => (ex && ex[i - 1]) || (i === '1' ? CJ_SAMPLE.first : '…'))
    .replace(/\{\{(name|variable_\d+)\}\}/g, () => CJ_SAMPLE.first)
    .replace(/\{(\w+)\}/g, (m, k) => (k in CJ_SAMPLE ? CJ_SAMPLE[k] : m));
}
// WhatsApp look: *bold*, links in blue (not clickable), line breaks
function cjWa(t) {
  return esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/(https?:\/\/[^\s<]+)/g, '<span class="cj-ln" dir="ltr">$1</span>').replace(/\n/g, '<br>');
}
function cjWhen(s) {
  if (s.anchor === 'meet') { const a = Math.abs(s.wait); return (a >= 60 ? Math.round(a / 6) / 10 + ' שעות' : a + ' דק׳') + (s.wait < 0 ? ' לפני הפגישה' : ' אחרי הפגישה'); }
  const w = s.wait, t = w === 0 ? 'מיד' : w < 60 ? 'אחרי ' + w + ' דק׳' : w < 1440 ? 'אחרי ' + Math.round(w / 6) / 10 + ' שעות' : 'אחרי ' + Math.round(w / 144) / 10 + ' ימים';
  return t + (s.cond === 'day' ? ' (ליד שנכנס עד 18:00 או בסופ״ש)' : s.cond === 'eve' ? ' (ליד שנכנס א׳-ה׳ 18:00-21:00)' : s.cond === 'no_call' ? ', אם עוד לא התקשרו' : s.cond === 'no_confirm' ? ', אם לא אישר הגעה' : '');
}
function cjOur() {
  const live = typeof AW !== 'undefined' && AW.d && AW.d.flows;
  const tpl = (f, n) => (((typeof AW !== 'undefined' && AW.tpl && AW.tpl.steps) || []).find((x) => x.flow === f && x.n === n) || {}).tpl;
  const mode = live ? AW.d.cfg.mode : null;
  const steps = live ? AW.d.flows.flatMap((f) => (f.steps || []).map((s) => ({ ...s, flow: f.id, flowOn: f.on, tpl: tpl(f.id, s.n) || (CJ_OUR.find((x) => x.flow === f.id && x.n === s.n) || {}).tpl })))
    : CJ_OUR.map((s) => ({ ...s, flowOn: null }));
  return { live: !!live, mode, steps };
}
function cjOurState(s, mode) {
  if (s.flowOn === null || mode === null) return '';
  if (!s.on) return '<span class="chip">השלב כבוי</span>';
  if (!s.flowOn || mode === 'off') return '<span class="chip">כבוי</span>';
  if (mode === 'shadow') return '<span class="chip warm">במצב צל: לא נשלח</span>';
  if (mode === 'test') return '<span class="chip warm">בבדיקה: רק למספר הבדיקה</span>';
  return '<span class="chip ok">פעיל</span>';
}
function cjMsg(o) {
  // o: { src: 'our'|'fb'|'camp', when, title, h, b, btn, ex, img, tpl, state, note }
  const srcChip = o.src === 'our' ? '<span class="chip cj-our">המערכת שלנו</span>' : '<span class="chip cj-fb">Fireberry / Make</span>';
  return `<div class="cj-msg cj-${o.src}" data-src="${o.src}"><div class="cj-mh"><b>${esc(o.when)}</b><div class="cj-chips">${srcChip}${o.state || ''}</div></div>
    <div class="cj-chat"><div class="cj-bub">${o.img ? '<div class="cj-img">🖼️ תמונה</div>' : ''}${o.h ? `<b class="cj-bh">${esc(cjFill(o.h, o.ex))}</b>` : ''}${cjWa(cjFill(o.b, o.ex))}
      <small class="cj-t">12:00 ✓✓</small></div>${(o.btn || []).map((x) => `<div class="cj-btn">${esc(x)}</div>`).join('')}</div>
    <div class="cj-mf">${o.tpl ? `<code dir="ltr">${esc(o.tpl)}</code>` : ''}${o.note ? `<small>${esc(o.note)}</small>` : ''}</div></div>`;
}
function cjTeam(s) {
  return `<div class="cj-team">${s.ch === 'task' ? '📌 משימה לצוות' : '⏰ התראה לצוות'} · ${esc(cjWhen(s))}: ${esc(cjFill(s.body))}</div>`;
}
// phone frames for pages the client opens (not WhatsApp messages)
function cjPhone(title, sub, inner) {
  return `<div class="cj-phone-col"><div class="phone cj-phone"><div class="ph-notch"></div><div class="ph-screen cj-ph-screen">${inner}</div></div><b>${esc(title)}</b><small>${esc(sub)}</small></div>`;
}
function cjBookMock(done) {
  const head = `<div class="cjb-head"><small>My Side</small><b>${done ? 'נקבע!' : 'היי ' + CJ_SAMPLE.first + ' 👋'}</b><span>${done ? '' : 'אפשר לבחור כאן מועד לשיחה קצרה עם ' + CJ_SAMPLE.coord}</span></div>`;
  if (done) return `<div class="cjb">${head}<div class="cjb-card cjb-ok"><div>✅</div><b>יום ראשון 22.11 בשעה 10:30</b><p>${CJ_SAMPLE.coord} מ-My Side ייצור איתך קשר בשעה הזו.</p><small>צריך לשנות? אפשר לפתוח שוב את הקישור ולבחור מועד אחר.</small></div></div>`;
  const days = [['ראשון', '22.11'], ['שני', '23.11'], ['שלישי', '24.11'], ['רביעי', '25.11']];
  const slots = ['09:00', '09:30', '10:30', '11:00', '13:30', '14:00', '15:30', '16:00', '17:30'];
  return `<div class="cjb">${head}<div class="cjb-card"><p>באיזה יום?</p><div class="cjb-days">${days.map((d, i) => `<span class="${i ? '' : 'on'}"><b>${d[0]}</b>${d[1]}</span>`).join('')}</div></div>
    <div class="cjb-card"><p>באיזו שעה?</p><div class="cjb-slots">${slots.map((s) => `<span class="${s === '10:30' ? 'on' : ''}">${s}</span>`).join('')}</div></div>
    <div class="cjb-go">לקבוע ליום ראשון בשעה 10:30</div><small class="cjb-note">שיחה קצרה של 15 דקות עם ${CJ_SAMPLE.coord}. השעות לפי שעון ישראל.</small></div>`;
}
function cjSignMock() {
  return `<div class="cjs"><div class="cjs-top">PowerDoc</div><div class="cjs-doc"><b>הסכם ליווי · My Side</b><p>1. השירות: ליווי אישי בתהליך רכישת נכס להשקעה…</p><p>2. התמורה: דמי פתיחה 5,770 ש"ח + מע"מ…</p><p class="cjs-fade">…</p></div>
    <div class="cjs-f"><span>שם מלא</span><span>ת"ז</span></div><div class="cjs-sig">✍️ חתימה באצבע</div><div class="cjs-go">חתימה ושליחה</div></div>`;
}
function cjGroupMsgs() {
  if (!CJ.grp && !CJ.grpLoading && typeof __LIVE !== 'undefined' && __LIVE.wgAdmin && ME.role === 'manager') {
    CJ.grpLoading = true;
    __LIVE.wgAdmin().then((d) => { CJ.grp = d && d.cfg; }, () => { CJ.grp = {}; }).finally(() => { CJ.grpLoading = false; if (cur() === 'clientview') render(); });
  }
  const c = CJ.grp || {}, mode = c.mode, st = mode === 'live' ? '<span class="chip ok">פעיל</span>' : mode === 'test' ? '<span class="chip warm">בבדיקה</span>' : mode ? '<span class="chip">כבוי</span>' : '';
  const w1 = c.welcome || 'היי {first}, ברוכים הבאים למשפחת מיי סייד! 🎉\nבקבוצה הזו נמצאים אנשי הצוות שילוו אתכם מעכשיו ועד המפתח.\nכאן נעדכן אתכם בכל שלב, נשלח מסמכים, ונענה על כל שאלה, מהר ובמקום אחד.\nשמחים שבחרתם בנו לדרך הזאת, ומחכים להתחיל.\n{rep}, מיי סייד';
  const gname = cjFill(c.gname || 'מיי סייד · {name}');
  const out = [
    cjMsg({ src: 'our', when: 'אחרי החתימה: הזמנה לקבוצת הליווי (אם לא צורף ישירות)', b: `היי, פתחנו עבורך קבוצת ווטסאפ עם צוות מיי סייד: "${gname}". להצטרפות: https://chat.whatsapp.com/…`, state: st }),
    cjMsg({ src: 'our', when: 'בתוך הקבוצה: הודעת פתיחה', h: gname, b: w1, state: st, note: 'נכתבת בבולדוג מתוך הקבוצה' })];
  if (c.welcome2) out.push(cjMsg({ src: 'our', when: 'בתוך הקבוצה: הודעה שנייה', b: c.welcome2, state: st }));
  return out.join('');
}
function vClientJourney() {
  const our = cjOur();
  if (!our.live && !CJ.awTried && typeof AW !== 'undefined' && ME.role === 'manager' && typeof __LIVE !== 'undefined' && __LIVE.autoAdmin) {
    CJ.awTried = true;
    Promise.all([__LIVE.autoAdmin().then((d) => { AW.d = d; }), __LIVE.autoTpls ? __LIVE.autoTpls().then((t) => { AW.tpl = t; }, () => {}) : null])
      .catch(() => {}).finally(() => { if (cur() === 'clientview') render(); });
  }
  const by = {}; CJ_STAGES.forEach((s) => { by[s[0]] = []; });
  const add = (st, html, src, o) => by[st].push({ html, src, o: o == null ? 5 : o });   // o: order inside the stage (time order)
  our.steps.forEach((s) => {
    const st = CJ_FLOW_STAGE[s.flow]; if (!st) return;
    if (s.ch === 'wa') add(st, cjMsg({ src: 'our', when: CJ_FLOW_NAME[s.flow] + ' · ' + cjWhen(s), b: s.body, tpl: s.tpl, state: cjOurState(s, our.mode) }), 'our', s.flow === 'booked' ? 3 : s.flow === 'replan' ? 7 : 5);
    else add(st, cjTeam(s), 'team');
  });
  add('noans', cjMsg({ src: 'our', when: 'אין מענה · גרסה קצרה (עוד לא מחוברת לרצף)', b: 'היי {first}, ניסינו להשיג אותך בטלפון ולא הצלחנו 🙂\nנשמח לתאם איתך שיחה קצרה. מה נוח לך יותר, בוקר או ערב?', tpl: 'myside_noans_short', state: '<span class="chip">לא בשימוש עדיין</span>' }), 'our');
  add('book', cjPhone('עמוד הקביעה', 'הלקוח בוחר יום ושעה פנויים מהיומן של איש הצוות', cjBookMock(false)), 'our');
  add('book', cjPhone('אחרי שקבע', 'איש הצוות מקבל התראה לרשום ב-Fireberry, והודעות "אין מענה" נעצרות', cjBookMock(true)), 'our');
  add('meet', cjPhone('שאלון לפני הפגישה', 'שאלה אחת בכל עמוד, מהנייד', `<div class="pub ph-pub">${(() => { const d = document.createElement('div'); try { showPublic('q-preview', d, true); } catch (_) { return ''; } return d.innerHTML; })()}</div>`), 'our', 1.5);
  add('sign', cjMsg({ src: 'our', when: 'כשהמוכר שולח הסכם מהמערכת', b: 'היי {first}, מצורף הסכם הליווי של מיי סייד לחתימה דיגיטלית:\nhttps://powerdoc.co.il/…\n\nהחתימה לוקחת דקה מהנייד. אם יש שאלה, אני כאן.\n{rep}, מיי סייד', note: 'נשלח מבולדוג. אם הוואטסאפ נכשל, PowerDoc שולח SMS ומייל', state: '<span class="chip ok">פעיל</span>' }), 'our');
  add('sign', cjPhone('עמוד החתימה', 'PowerDoc: קריאה, פרטים וחתימה באצבע', cjSignMock()), 'our');
  add('signed', cjGroupMsgs(), 'our', 5.5);
  const FBO = { new_meeting_details: 1, reminder: 2, time_change: 4, new_planning_meeting: 6 };
  CJ_FB.forEach((t) => add(t.st, cjMsg({ src: t.st === 'camp' ? 'camp' : 'fb', when: t.when, h: t.h, b: t.b, btn: t.btn, ex: t.ex, img: t.img, tpl: t.n, state: '<span class="chip ok">תבנית מאושרת</span>' }), t.st === 'camp' ? 'camp' : 'fb', FBO[t.n]));
  CJ_STAGES.forEach((s) => by[s[0]].sort((a, b) => a.o - b.o));

  const show = (x) => CJ.f === 'all' || x.src === CJ.f || (CJ.f === 'our' && x.src === 'team');
  const cnt = (src) => CJ_STAGES.reduce((a, s) => a + by[s[0]].filter((x) => x.src === src).length, 0);
  const chips = [['all', 'הכול'], ['our', `המערכת שלנו (${cnt('our')})`], ['fb', `Fireberry / Make (${cnt('fb')})`], ['camp', `קמפיינים (${cnt('camp')})`]]
    .map(([k, n]) => `<button type="button" class="chip ${CJ.f === k ? 'on' : ''}" data-cj="f" data-v="${k}">${n}</button>`).join('');
  let i = 0;
  const stages = CJ_STAGES.map(([id, name, sub]) => {
    const items = by[id].filter(show); if (!items.length) return '';
    const body = `<div class="cj-row">${items.filter((x) => x.src !== 'team').map((x) => x.html).join('')}</div>${items.filter((x) => x.src === 'team').map((x) => x.html).join('')}`;
    i++;
    return id === 'camp'
      ? `<details class="card cj-stage" ${CJ.f === 'camp' ? 'open' : ''}><summary><span class="cj-n">${i}</span><div><h3>${name}</h3><p class="sub">${sub}</p></div></summary>${body}<p class="cj-more">${esc(CJ_FB_MORE)}</p></details>`
      : `<section class="card cj-stage"><div class="cj-sh"><span class="cj-n">${i}</span><div><h3>${name}</h3><p class="sub">${sub}</p></div></div>${body}</section>`;
  }).join('');
  const modeTxt = our.mode ? ({ off: 'כבוי', shadow: 'צל (רצים ונרשמים, לא נשלחים)', test: 'בדיקה', live: 'חי' })[our.mode] : '';
  return `<div class="head fade-in"><div><h1>צד הלקוח</h1><p>כל מה שהלקוח מקבל, לפי סדר המסע: הודעות הוואטסאפ, עמוד הקביעה, השאלון, החתימה והקבוצה. הדוגמאות מלאות בשם "${CJ_SAMPLE.first}" ולא בלקוח אמיתי.</p></div></div>
    <div class="card cj-top"><div class="cj-filters">${chips}</div>
      <p class="sub">${our.live ? `הטקסטים של המערכת שלנו נקראים עכשיו מהאוטומציות. מצב המערכת: <b>${modeTxt}</b>.` : 'הטקסטים של המערכת שלנו מוצגים מהעותק השמור, עד שהרשימה החיה נטענת.'}
      הודעות "Fireberry / Make" הן תבניות שכבר קיימות בבולדוג ונשלחות משם, לא מהמערכת שלנו. כדאי לבדוק כפילויות באותו שלב, למשל שתי הודעות פתיחה לליד חדש.</p></div>
    <div class="cj">${stages}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-cj]');
  if (!b || cur() !== 'clientview') return;
  if (b.dataset.cj === 'f') { CJ.f = b.dataset.v; render(); }
});
