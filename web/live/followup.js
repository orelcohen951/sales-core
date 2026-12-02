// 0094 six-month follow-up (Orel 2026-11-24): "הסכמה לדיוור" in the client card's side column.
// Israeli spam law: the follow-up emails / WhatsApps go only to a client who agreed. The coordinator or seller asks in the
// call ("אפשר לשלוח לך פעם בשבוע טיפ קצר בווטסאפ ופרק במייל?") and marks it here, with where it was given.
// The database keeps who marked it and when (mkt_consent + log). A client who wrote "הסר" or used the email link shows it.
const FU = { at: {}, busy: {} };
const FU_SRC = [['call', 'בשיחה טלפונית'], ['meeting', 'בפגישה'], ['wa', 'בוואטסאפ'], ['form', 'בטופס / דף נחיתה'], ['written', 'בכתב / במייל']];
function fuWhen(t) { try { return new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' }); } catch (_) { return ''; } }
function fuMeta(c) {
  if (!c) return '';
  if (c.optout) return 'ביקש הסרה';
  return c.wa && c.mail ? '✓ וואטסאפ ומייל' : c.wa ? '✓ וואטסאפ' : c.mail ? '✓ מייל' : 'אין הסכמה';
}
function fuBody(l) {
  const c = FU.at[l.id];
  if (c === undefined) return `<div class="card fu-c" data-fu-lead="${esc(l.id)}"><p class="fu-note">טוען...</p></div>`;
  if (c === null) return `<div class="card fu-c" data-fu-lead="${esc(l.id)}"><p class="fu-note">לא הצלחנו לטעון. <button type="button" class="btn sm glass" data-fu-re="${esc(l.id)}">נסו שוב</button></p></div>`;
  const run = c.run ? (c.run.stopped ? `הפולואפ נעצר${c.run.why ? ' (' + esc(c.run.why) + ')' : ''}` : `בפולואפ חצי שנה מ-${fuWhen(c.run.at)} · ${c.run.done} מתוך ${c.run.total} הודעות`) : (c.fits ? '<b>מתאים לפולואפ חצי שנה</b> (' + ({ stage: 'סטטוס פולואפ', follow: 'הפגישה סומנה פולואפ', nosign: 'הגיע ולא חתם' }[c.fits] || '') + '). ' + (c.wa || c.mail ? 'ייכנס כשהרצף יופעל באוטומציות.' : 'ייכנס ברגע שתסמנו הסכמה ותשמרו.') : 'עוד לא בפולואפ חצי שנה');
  return `<div class="card fu-c" data-fu-lead="${esc(l.id)}">
    ${c.optout ? '<p class="fu-warn">הלקוח כתב "הסר" בוואטסאפ. לא נשלחות אליו הודעות אוטומטיות.</p>' : ''}
    ${c.mailOff ? `<p class="fu-warn">הלקוח הסיר את עצמו מהמיילים ב-${fuWhen(c.mailOff)}.</p>` : ''}
    <label class="fu-row"><input type="checkbox" data-fu-wa ${c.wa ? 'checked' : ''}> מסכים/ה לקבל תוכן והצעות בוואטסאפ</label>
    <label class="fu-row"><input type="checkbox" data-fu-mail ${c.mail ? 'checked' : ''}> מסכים/ה לקבל תוכן והצעות במייל${c.email ? '' : ' <small>(אין מייל בכרטיס)</small>'}</label>
    <div class="fu-row2"><label>איפה נתן/ה הסכמה <select data-fu-src>${FU_SRC.map(([k, n]) => `<option value="${k}" ${c.src === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>הערה <input type="text" maxlength="300" data-fu-note value="${esc(c.note || '')}" placeholder="למשל: אמר כן בשיחה עם תמרה"></label></div>
    <div class="fu-row2"><button type="button" class="btn sm" data-fu-save>שמירה</button>${c.at ? `<small class="fu-note">עודכן ${fuWhen(c.at)}${c.by ? ' ע"י ' + esc(c.by) : ''}</small>` : ''}</div>
    <p class="fu-note">${run}</p>
  </div>`;
}
function fuPaint(id) {
  const el = document.querySelector(`.fu-c[data-fu-lead="${CSS.escape(id)}"]`);
  if (el) el.outerHTML = fuBody({ id });
  const sum = document.querySelector('details.cc-sec[data-cc="fu"] > summary');
  if (!sum) return;
  let sm = sum.querySelector('.cc-sm');
  if (!sm) { sm = document.createElement('span'); sm.className = 'cc-sm'; sum.insertBefore(sm, sum.querySelector('.cc-chev')); }
  sm.textContent = fuMeta(FU.at[id]);
}
function fuLoad(id) {
  if (FU.busy[id] || typeof __LIVE === 'undefined' || !__LIVE.consentGet) return;
  FU.busy[id] = true;
  __LIVE.consentGet(id).then((c) => { FU.at[id] = c; }, () => { FU.at[id] = null; }).finally(() => { FU.busy[id] = false; fuPaint(id); });
}
function fuConsentSec(l) {
  if (!l || !l.id || typeof __LIVE === 'undefined' || !__LIVE.consentGet) return '';
  if (FU.at[l.id] === undefined) setTimeout(() => fuLoad(l.id), 0);
  return ccSec('fu', 'הסכמה לדיוור', fuMeta(FU.at[l.id]), fuBody(l), 0);
}
document.addEventListener('click', (e) => {
  const re = e.target.closest && e.target.closest('[data-fu-re]');
  if (re) { delete FU.at[re.dataset.fuRe]; fuPaint(re.dataset.fuRe); fuLoad(re.dataset.fuRe); return; }
  const b = e.target.closest && e.target.closest('[data-fu-save]');
  if (!b) return;
  const box = b.closest('.fu-c'), id = box && box.dataset.fuLead;
  if (!id) return;
  const wa = box.querySelector('[data-fu-wa]').checked, mail = box.querySelector('[data-fu-mail]').checked;
  const src = box.querySelector('[data-fu-src]').value, note = box.querySelector('[data-fu-note]').value.trim();
  b.disabled = true; b.textContent = 'שומר...';
  __LIVE.consentSet(id, wa, mail, src, note).then((c) => { FU.at[id] = c; fuPaint(id); toast('ההסכמה נשמרה'); },
    (err) => { b.disabled = false; b.textContent = 'שמירה'; toast(/forbidden/.test(String(err && err.message)) ? 'אין הרשאה ללקוח הזה' : 'השמירה נכשלה, נסו שוב'); });
});
(function () {
  const st = document.createElement('style');
  st.textContent = '.fu-c .fu-row{display:flex;gap:8px;align-items:flex-start;margin:0 0 10px;line-height:1.5;cursor:pointer}'
    + '.fu-c .fu-row input{margin-top:4px;flex:0 0 auto}.fu-c .fu-row2{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 10px}'
    + '.fu-c .fu-row2 label{display:flex;flex-direction:column;gap:4px;font-size:13px;flex:1 1 180px;min-width:0}'
    + '.fu-c .fu-row2 select,.fu-c .fu-row2 input{font:inherit;padding:7px 9px;border-radius:9px;border:1px solid var(--line,#d6dde2);background:var(--card,#fff);color:inherit;width:100%;box-sizing:border-box}'
    + '.fu-c .fu-note{margin:0;font-size:13px;opacity:.75}.fu-c .fu-warn{margin:0 0 10px;font-size:13px;padding:8px 10px;border-radius:9px;background:rgba(232,176,75,.15)}';
  document.head.appendChild(st);
})();
