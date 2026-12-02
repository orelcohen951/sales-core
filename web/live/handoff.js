/* ---- live: העברות אוטומטיות לספקים (Orel 2026-11-24, list items 9 + 10). Engine = migration 0096 + auto-wa Edge Function.
   A tab in "אוטומציות": שורש (אישור עקרוני אחרי ליווי + מקדמה) and the insurance agent (after the apartment contract).
   Mode + switches: admin only. Everything OFF until Orel approves after the meetings with Snir and the agent. */
var HOF = { d: null, loading: false, err: '' };
var HOF_MODE = [['off', 'כבוי', 'לא נשלח כלום. כל מקרה נרשם כאן, כדי לראות מה היה קורה'],
  ['test', 'בדיקה', 'הכל נשלח רק למספר הבדיקה, עם "בדיקה" בשם. לקוח, ספק וטוהר לא מקבלים'],
  ['live', 'חי', 'נשלח באמת: לשורש, לטוהר, לסוכן הביטוח וללקוח']];
var HOF_ST = { wait_pay: ['ממתין למקדמה', 'warm'], queued: ['ממתין', ''], sending: ['נשלח עכשיו', 'warm'], done: ['נשלח', 'ok'], failed: ['נכשל', 'late'], skipped: ['לא נשלח', ''] };
var HOF_KIND = { shoresh: 'שורש · אישור עקרוני', ins: 'ביטוח משכנתא' };
function hoLoad() {
  if (HOF.loading || !__LIVE.hoAdmin) return; HOF.loading = true; HOF.err = '';
  __LIVE.hoAdmin().then((d) => { HOF.d = d; }, (e) => { HOF.err = String(e && e.message || e); })
    .finally(() => { HOF.loading = false; if (cur() === 'automations' && AW.tab === 'ho') render(); });
}
function vHandoffs() {
  if (!HOF.d && !HOF.err) hoLoad();
  if (HOF.err) return `<div class="card"><p>לא הצלחתי לטעון: ${esc(HOF.err)}</p><button class="btn" data-ho="reload">ניסיון נוסף</button></div>`;
  if (!HOF.d) return '<div class="card"><p>טוען…</p></div>';
  const d = HOF.d, c = d.cfg, mode = HOF_MODE.find((m) => m[0] === c.mode) || HOF_MODE[0], dis = d.admin ? '' : 'disabled';
  const modeCard = `<div class="card aw-mode aw-mode-${c.mode}"><h3>העברות לספקים: ${mode[1]}</h3>
    <p class="sub">${mode[2]}${c.modeAt ? ' · שונה ' + awWhen(c.modeAt) + (c.modeBy ? ' ע"י ' + esc(c.modeBy) : '') : ''}</p>
    <div class="aw-btns">${HOF_MODE.map((m) => `<button type="button" class="btn ${m[0] === c.mode ? 'primary' : 'glass'}" data-ho="mode" data-m="${m[0]}" ${dis}>${m[1]}</button>`).join('')}</div>
    <div class="aw-row"><label>מספר לבדיקה <input type="tel" id="hoTestPh" value="${esc(c.testPhone || '')}" placeholder="05X-XXX-XXXX" ${dis}></label>
      <label class="aw-on"><input type="checkbox" id="hoShOn" ${c.shOn ? 'checked' : ''} ${dis}> שורש פעיל</label>
      <label class="aw-on"><input type="checkbox" id="hoInsOn" ${c.insOn ? 'checked' : ''} ${dis}> ביטוח פעיל</label></div>
    <small>נשלח רק בשעות שליחה (א׳-ה׳ 08:30-21:00, ו׳ עד 13:00). פעם אחת לכל לקוח. ${d.admin ? '' : 'רק אדמין משנה מצב ומתגים.'}</small></div>`;
  const shCard = `<div class="card wg-text"><h3>שורש: בקשה לאישור עקרוני</h3><p class="sub">מתי: הלקוח נכנס לליווי (חתם על הסכם הליווי)${c.needPaid ? ', ואז מחכה ללחיצה "המקדמה התקבלה" ברשימה למטה' : ''}.</p>
    <div class="aw-row"><label>שם <input type="text" id="hoShName" maxlength="60" value="${esc(c.shName)}"></label>
      <label>טלפון שורש <input type="tel" id="hoShPh" value="${esc(c.shPhone)}" placeholder="05X-XXX-XXXX"></label>
      <label>טלפון נעמי (שורש) <input type="tel" id="hoNaomiPh" value="${esc(c.naomiPhone)}" placeholder="05X-XXX-XXXX"></label>
      <label>טלפון טוהר <input type="tel" id="hoToharPh" value="${esc(c.toharPhone)}" placeholder="05X-XXX-XXXX"></label></div>
    <p class="sub">מור ושניר נלקחים מהצוות של "קבוצת ווטסאפ לליווי". שורש ונעמי מצורפים רק ללקוחות יד 2.</p>
    <div class="aw-row"><label>איך <select id="hoShHow"><option value="msg" ${c.shHow === 'msg' ? 'selected' : ''}>הודעה פרטית לשורש, לנעמי ולטוהר (יד 2)</option>
      <option value="join" ${c.shHow === 'join' ? 'selected' : ''}>קבוצה אחת (צריך מספר ווטסאפ רגיל בבולדוג): שורש ונעמי מצטרפים לקבוצת הליווי</option>
      <option value="group" ${c.shHow === 'group' ? 'selected' : ''}>קבוצה נפרדת: לקוח, טוהר, מור, שניר (+ שורש ונעמי ביד 2)</option>
</select></label>
      <label class="aw-on"><input type="checkbox" id="hoNeedPaid" ${c.needPaid ? 'checked' : ''}> לחכות לאישור מקדמה</label></div>
    <label>ההודעה בקבוצת הליווי כששורש ונעמי מצטרפים <textarea id="hoShJ" rows="6" maxlength="2000">${esc(c.shJoin || '')}</textarea></label>
    <label>שם הקבוצה הנפרדת <input type="text" id="hoShG" maxlength="100" value="${esc(c.shGname)}"></label>
    <label>קבוצה נפרדת, יד 2: הודעת פתיחה <textarea id="hoShW" rows="7" maxlength="2000">${esc(c.shWelcome)}</textarea></label>
    <label>קבוצה נפרדת, לא יד 2: הודעת פתיחה <textarea id="hoShW1" rows="5" maxlength="2000">${esc(c.shWelcome1 || '')}</textarea></label>
    <label>ההודעה הפרטית (לשורש, לנעמי ולטוהר) <textarea id="hoShM" rows="6" maxlength="2000">${esc(c.shMsg)}</textarea></label>
    <label>תבנית מאושרת לשורש (אם לא כתב ב-24 שעות) <input type="text" dir="ltr" id="hoShTpl" maxlength="80" value="${esc(c.shTpl)}"></label></div>`;
  const insCard = `<div class="card wg-text"><h3>ביטוח משכנתא</h3><p class="sub">מתי: הלקוח חתם על חוזה הדירה (Fireberry "סגר דירה" או הסטטוס "נסגרה עסקה").</p>
    <div class="aw-row"><label>סוכן <input type="text" id="hoInsName" maxlength="60" value="${esc(c.insName)}"></label>
      <label>טלפון סוכן <input type="tel" id="hoInsPh" value="${esc(c.insPhone)}"></label></div>
    <label>ההודעה לסוכן <textarea id="hoInsM" rows="7" maxlength="2000">${esc(c.insMsg)}</textarea></label>
    <label>הודעה ללקוח (ריק = לא נשלחת) <textarea id="hoInsC" rows="3" maxlength="2000" placeholder="היי {first}, מזל טוב על הדירה! אריאל מרציאנו, סוכן ביטוח המשכנתא שלנו, ייצור איתך קשר...">${esc(c.insClient)}</textarea></label>
    <label>תבנית מאושרת לסוכן (אם לא כתב ב-24 שעות) <input type="text" dir="ltr" id="hoInsTpl" maxlength="80" value="${esc(c.insTpl)}"></label>
    <p class="vars">משתנים: ${['{first}', '{name}', '{phone}', '{email}', '{email_line}', '{idn}', '{track}', '{project}', '{project_line}', '{rep}'].map((v) => `<code>${v}</code>`).join(' ')}</p>
    <label>כמה דקות לחכות <input type="number" id="hoDelay" min="0" max="1440" value="${c.delay}"></label>
    ${d.manager ? '<div class="sup-acts"><button type="button" class="btn primary" data-ho="save">שמירת ההגדרות</button></div>' : ''}</div>`;
  const list = `<div class="card"><h3>מקרים</h3><div class="list">${d.list.length ? d.list.map((h) => { const s = HOF_ST[h.status] || [h.status, ''];
      return `<div class="li aw-done"><div><b class="click" data-client="${esc(h.lead)}">${esc(h.name || h.lead)}</b> · ${HOF_KIND[h.kind] || h.kind} · <span class="chip ${s[1]}">${s[0]}</span>${h.mode === 'test' ? ' <span class="chip">בדיקה</span>' : ''}
        <small>${awWhen(h.done || h.at)}${h.via && h.via !== 'auto' ? ' · ידני: ' + esc(h.via) : ''}</small>${h.note ? `<br><small class="sup-due-late">${esc(h.note)}</small>` : ''}</div>
        ${h.status === 'wait_pay' ? `<button type="button" class="btn sm primary" data-ho="paid" data-i="${h.id}">המקדמה התקבלה</button>` : ''}
        ${d.manager && (h.status === 'failed' || h.status === 'skipped' || (h.status === 'done' && h.mode === 'test')) ? `<button type="button" class="btn sm glass" data-ho="again" data-l="${esc(h.lead)}" data-k="${h.kind}">לשלוח שוב</button>` : ''}</div>`; }).join('')
      : '<p class="sub">עוד אין מקרים מאז שזה הותקן.</p>'}</div></div>`;
  return modeCard + list + shCard + insCard;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-ho]');
  if (!b || cur() !== 'automations') return;
  const a = b.dataset.ho, v = (id) => ($('#' + id) || {}).value || '';
  try {
    if (a === 'reload') { HOF.err = ''; hoLoad(); return; }
    if (a === 'save') {
      await __LIVE.hoSet({ shName: v('hoShName'), shPhone: v('hoShPh'), naomiPhone: v('hoNaomiPh'), toharPhone: v('hoToharPh'), shJoin: v('hoShJ'), shWelcome1: v('hoShW1'), shHow: v('hoShHow'), needPaid: !!($('#hoNeedPaid') || {}).checked,
        shGname: v('hoShG'), shWelcome: v('hoShW'), shMsg: v('hoShM'), shTpl: v('hoShTpl'), insName: v('hoInsName'), insPhone: v('hoInsPh'),
        insMsg: v('hoInsM'), insClient: v('hoInsC'), insTpl: v('hoInsTpl'), delay: parseInt(v('hoDelay'), 10) || 0 });
      toast('נשמר'); hoLoad(); return;
    }
    if (a === 'mode') {
      const m = b.dataset.m;
      if (m === 'live' && !confirm('להפעיל מצב חי? מעכשיו ההעברות יישלחו באמת לשורש, לטוהר ולסוכן הביטוח מהמספר של בולדוג.')) return;
      await __LIVE.hoSetMode(m, v('hoTestPh'), !!($('#hoShOn') || {}).checked, !!($('#hoInsOn') || {}).checked);
      toast('העברות לספקים: ' + HOF_MODE.find((x) => x[0] === m)[1]); hoLoad(); return;
    }
    if (a === 'paid') { await __LIVE.hoPaid(+b.dataset.i); toast('סומן: המקדמה התקבלה'); hoLoad(); return; }
    if (a === 'again') { await __LIVE.hoQueue(b.dataset.l, b.dataset.k); toast('נכנס לתור (לפי המצב)'); hoLoad(); return; }
  } catch (err) {
    const m = String(err && err.message || err);
    toast(m.includes('test_phone') ? 'למצב בדיקה צריך מספר טלפון לבדיקה' : m.includes('already') ? 'ללקוח הזה זה כבר נשלח' : m.includes('forbidden') ? 'אין הרשאה' : 'שגיאה: ' + m);
  }
});
