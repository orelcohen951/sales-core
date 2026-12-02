/* ---- live: אוטומציות אמיתיות דרך בולדוג (Orel 2026-11-18: "ready, so we run it at the push of a button") ----
   Engine = migration 0036 (auto_* tables, triggers, auto_claim) + Edge Function auto-wa (every minute).
   This screen: the mode (admin only: כבוי / צל / בדיקה / חי), each flow's switch and texts (managers), links used in texts,
   what is waiting, what went out, and per-flow numbers for the last 30 days. The demo's flows stay below, closed. */
var AW = { d: null, tpl: null, loading: false, err: '', edit: null, vars: false, tab: 'flows' };
// WhatsApp 24h rule (0038): a client who did not write in the last 24h gets only a Meta-approved template
function awTpl(f, n) { return ((AW.tpl && AW.tpl.steps) || []).find((x) => x.flow === f && x.n === n) || { tpl: null, vars: [] }; }
var AW_MODE = [
  ['off', 'כבוי', 'שום דבר לא רץ ולא נשלח'],
  ['shadow', 'צל', 'הרצפים רצים ונרשמים, אבל שום הודעה לא נשלחת. כך רואים מה היה יוצא'],
  ['test', 'בדיקה', 'כל ההודעות נשלחות רק למספר הבדיקה, עם כותרת "בדיקה"'],
  ['live', 'חי', 'ההודעות נשלחות ללקוחות']];
var AW_ST = { wait: ['ממתין', ''], sending: ['בשליחה', 'warm'], sent: ['נשלח', 'ok'], test: ['נשלח לבדיקה', 'ok'], shadow: ['צל (לא נשלח)', ''], skipped: ['דולג', ''], failed: ['נכשל', 'late'] };
var AW_CH = { wa: 'וואטסאפ ללקוח', alert: 'התראה לצוות', task: 'משימה לצוות', mail: 'מייל ללקוח' };   // mail: 0094 follow-up
var AW_VARS = [['book_link', 'קישור חיצוני לקביעת שיחה (לא חובה: בלי קישור כל לקוח מקבל קישור אישי לעמוד הקביעה שלנו)'], ['pay_link', 'קישור תשלום לדמי פתיחה'], ['bit_link', 'קישור ביט למקדמת 199'], ['review_link', 'קישור לביקורת בגוגל'], ['ref_base', 'קישור הפניות'], ['q_link', 'קישור לשאלון'], ['address', 'כתובת המשרד'], ['waze', 'קישור Waze'], ['podcast_link', 'קישור לפודקאסט (פולואפ חצי שנה)'], ['deal_link', 'קישור לעסקה שפתוחה עכשיו (פולואפ חצי שנה)'], ['test_email', 'מייל לבדיקה: במצב בדיקה כל המיילים של הפולואפ מגיעים רק אליו']];
function awWait(m, anchor) {
  const a = Math.abs(m), t = a === 0 ? 'מיד' : a < 60 ? a + ' דק׳' : a < 1440 ? Math.round(a / 60 * 10) / 10 + ' שעות' : Math.round(a / 1440 * 10) / 10 + ' ימים';
  if (anchor === 'meet') return m < 0 ? t + ' לפני הפגישה' : t + ' אחרי הפגישה';
  return a === 0 ? 'מיד' : 'אחרי ' + t;
}
function awWhen(t) { if (!t) return '—'; const d = new Date(t); return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' }) + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); }
function awFlowName(id) { const f = AW.d && AW.d.flows.find((x) => x.id === id); return f ? f.name : id; }
function awLoad() {
  if (AW.loading) return; AW.loading = true; AW.err = '';
  if (__LIVE.autoTpls) __LIVE.autoTpls().then((t) => { AW.tpl = t; if (cur() === 'automations' && AW.d) render(); }, () => {});
  __LIVE.autoAdmin().then((d) => { AW.d = d; }, (e) => { AW.err = String(e && e.message || e); }).finally(() => { AW.loading = false; if (cur() === 'automations') render(); });
}
function awErr(e) {
  const m = String(e && e.message || e);
  toast(m.includes('test_phone') ? 'למצב בדיקה צריך מספר טלפון לבדיקה' : m.includes('bad_tpl') ? 'שם תבנית: אותיות באנגלית קטנות, ספרות וקו תחתון בלבד' : m.includes('bad_var') ? 'משתני תבנית: שמות כמו first, coord (עד 10)' : m.includes('bad_link') ? 'קישור חייב להתחיל ב-https://' : m.includes('bad_body') ? 'הטקסט ריק או ארוך מדי' : m.includes('forbidden') ? 'אין הרשאה לפעולה הזו' : 'הפעולה נכשלה: ' + m);
}
function vAutoLive() {
  if (ME.role !== 'manager') return '<div class="card"><h3>אין הרשאה</h3></div>';
  if (!AW.d && !AW.err) awLoad();
  const demo = `<details class="aw-demo"><summary>הרצפים של ההדגמה (רק נרשמים בכרטיס, לא נשלחים)</summary>${vFlows()}</details>`;
  if (AW.err) return `<div class="head"><div><h1>אוטומציות</h1></div></div><div class="card"><p>לא הצלחתי לטעון: ${esc(AW.err)}</p><button class="btn" data-aw="reload">ניסיון נוסף</button></div>${demo}`;
  if (!AW.d) return `<div class="head"><div><h1>אוטומציות</h1></div></div><div class="card"><p>טוען…</p></div>`;
  const d = AW.d, c = d.cfg, mode = AW_MODE.find((m) => m[0] === c.mode) || AW_MODE[0], t = d.today || {};
  const modeBtns = AW_MODE.map((m) => `<button type="button" class="btn ${m[0] === c.mode ? 'primary' : 'glass'} aw-m-${m[0]}" data-aw="mode" data-m="${m[0]}" ${d.admin ? '' : 'disabled'}>${m[1]}</button>`).join('');
  const head = `<div class="head fade-in"><div><h1>אוטומציות ללקוחות</h1><p>הודעות שיוצאות לבד מהמספר של בולדוג, לפי מה שקורה לליד. כל אוטומציה נעצרת לבד כשהלקוח עונה, כשנקבעת פגישה או כשהסטטוס זז.</p></div></div>
  <div class="card aw-mode aw-mode-${c.mode}"><div class="card-head" style="margin:0"><div><h3>מצב המערכת: ${mode[1]}</h3><p class="sub">${mode[2]}${c.modeAt ? ' · שונה ' + awWhen(c.modeAt) + (c.modeBy ? ' ע"י ' + esc(c.modeBy) : '') : ''}</p></div></div>
    <div class="aw-btns">${modeBtns}</div>
    <div class="aw-row"><label>מספר לבדיקה <input type="tel" id="awTestPh" value="${esc(c.testPhone || '')}" placeholder="05X-XXX-XXXX" ${d.admin ? '' : 'disabled'}></label>
      <small>${c.open ? 'עכשיו שעות שליחה' : 'עכשיו שעות שקט: ההודעות מחכות'} · א׳-ה׳ 08:30-21:00, ו׳ 08:30-13:00, שבת וחג סגור · עד ${c.cap} הודעות ביום</small></div>
    ${d.admin ? '' : '<small>רק אדמין משנה את מצב המערכת.</small>'}
    <div class="aw-today">היום: <b>${t.sent || 0}</b> נשלחו · <b>${t.test || 0}</b> לבדיקה · <b>${t.shadow || 0}</b> בצל · <b>${t.skipped || 0}</b> דולגו${t.failed ? ` · <b class="sup-due-late">${t.failed} נכשלו</b>` : ''} · ${d.optouts} ביקשו הסרה</div></div>`;
  const tabs = `<div class="aw-tabs">${[['flows', 'האוטומציות'], ['queue', `ממתין (${d.queue.length})`], ['done', 'מה יצא'], ['vars', 'קישורים ופרטים'], ['groups', 'קבוצת ווטסאפ לליווי'], ['ho', 'שורש וביטוח'], ['agent', 'סוכן ווטסאפ ללידים']].map(([k, n]) => `<button type="button" class="chip ${AW.tab === k ? 'on' : ''}" data-aw="tab" data-t="${k}">${n}</button>`).join('')}</div>`;
  let body = '';
  if (AW.tab === 'flows') {
    let w = 0;
    const waSteps = d.flows.flatMap((f) => (f.steps || []).filter((s) => s.ch === 'wa').map((s) => awTpl(f.id, s.n)));
    const noTpl = waSteps.filter((x) => !x.tpl).length;
    body = `<div class="card aw-24h"><h3>חוק 24 השעות של וואטסאפ</h3><p class="sub">המספר של בולדוג הוא וואטסאפ עסקי רשמי. ללקוח שלא כתב לנו ב-24 השעות האחרונות אפשר לשלוח רק <b>תבנית שמטא אישרה מראש</b>. ללקוח שכתב, נשלח הטקסט החופשי כאן.</p>
      <p class="sub">${AW.tpl ? (noTpl ? `<b class="sup-due-late">${noTpl} מתוך ${waSteps.length} הודעות עדיין בלי תבנית</b>: הן יישלחו רק למי שכתב ב-24 שעות, ולשאר יופיעו ב"מה יצא" כ"דולג".` : `לכל ${waSteps.length} ההודעות יש תבנית.`) : ''} את התבנית יוצרים בבולדוג (שם באנגלית, עברית, משתנים {{1}}, {{2}} לפי הסדר שכתוב כאן), ואחרי אישור מטא כותבים את השם שלה בעריכת האוטומציה.</p></div>` + d.flows.map((f) => {
      const st = f.stats || {}, ed = AW.edit === f.id;
      const wh = f.wave !== w ? `<h2 class="aw-wave">גל ${(w = f.wave)}</h2>` : '';
      return wh + `<div class="card auto aw-flow ${f.on ? 'on' : ''}"><div class="card-head" style="margin:0 0 8px"><div><h3>${esc(f.name)} <small class="aw-code">${esc(f.code)}</small></h3>
        <p class="sub">מתי: ${esc(f.trig)}<br>נעצר: ${esc(f.stops)}</p></div>
        <button type="button" class="switch ${f.on ? 'on' : ''}" data-aw="flow" data-f="${f.id}" role="switch" aria-checked="${f.on}" aria-label="${esc(f.name)}"></button></div>
        <div class="aw-stats">30 יום: ${st.runs || 0} התחילו · ${st.sent || 0} נשלחו · ${st.replied || 0} ענו${st.runs ? ` (${Math.round((st.replied || 0) / st.runs * 100)}%)` : ''} · ${st.waiting || 0} ממתינים${st.shadow ? ` · ${st.shadow} בצל` : ''}${st.test ? ` · ${st.test} בבדיקה` : ''}</div>
        <div class="aw-steps">${(f.steps || []).map((s) => ed ? `<div class="aw-step edit"><div class="aw-sh"><b>${AW_CH[s.ch]}</b>
            <label>${s.anchor === 'meet' ? 'דקות ביחס לפגישה (מינוס = לפני)' : 'דקות מההתחלה'} <input type="number" data-aw-w="${s.n}" value="${s.wait}" step="1"></label>
            <label class="aw-on"><input type="checkbox" data-aw-on="${s.n}" ${s.on ? 'checked' : ''}> פעיל</label></div>
            <textarea rows="${s.ch === 'mail' ? 10 : 3}" maxlength="${s.ch === 'mail' ? 6000 : 1500}" data-aw-b="${s.n}">${esc(s.body)}</textarea>
            ${s.ch === 'wa' ? `<div class="aw-row aw-tpl-ed"><label>שם התבנית המאושרת בבולדוג <input type="text" dir="ltr" maxlength="512" data-aw-t="${s.n}" value="${esc(awTpl(f.id, s.n).tpl || '')}" placeholder="myside_new_lead"></label>
              <label>משתני התבנית לפי הסדר <input type="text" dir="ltr" maxlength="200" data-aw-tv="${s.n}" value="${esc((awTpl(f.id, s.n).vars || []).join(', '))}" placeholder="first, coord"></label></div>` : ''}</div>`
          : `<div class="aw-step ${s.on ? '' : 'off'}"><span class="aw-w">${awWait(s.wait, s.anchor)}</span><span class="chip">${AW_CH[s.ch]}</span>${s.ch === 'wa' && AW.tpl ? (awTpl(f.id, s.n).tpl ? ` <span class="chip ok" dir="ltr">${esc(awTpl(f.id, s.n).tpl)}</span>` : ' <span class="chip warm">אין תבנית</span>') : ''}${s.on ? '' : ' <small>(כבוי)</small>'}<div class="aw-txt">${esc(s.body).replace(/\n/g, '<br>')}</div></div>`).join('')}</div>
        ${ed ? `<p class="vars">משתנים: ${['{first}', '{name}', '{coord}', '{rep}', '{seller}', '{meet_time}', '{meet_when}', '{book_link}', '{address}', '{waze}', '{pay_link}', '{bit_link}', '{review_link}', '{q_link}'].map((v) => `<code>${v}</code>`).join(' ')}</p>
          <div class="sup-acts"><button class="btn primary" data-aw="save" data-f="${f.id}">שמירה</button><button class="btn" data-aw="cancel">ביטול</button></div>`
          : `<button class="btn sm glass" data-aw="edit" data-f="${f.id}">עריכת טקסטים וזמנים</button>`}</div>`;
    }).join('') + `<p class="aw-note">הגלים הבאים במפת האוטומציות (תדריך בוקר, עדכון שבועי ללקוח, החייאת לידים ישנים ועוד) ייכנסו לכאן אחרי שהגלים האלה יוכיחו את עצמם.</p>`;
  } else if (AW.tab === 'queue') {
    body = `<div class="card"><div class="list">${d.queue.length ? d.queue.map((q) => `<div class="li click" data-client="${esc(q.lead)}"><b>${esc(q.name || q.lead)}</b> · ${esc(awFlowName(q.flow))} · שלב ${q.n} (${AW_CH[q.ch]}) <small>${awWhen(q.due)}</small></div>`).join('') : '<p>אין כרגע הודעות שממתינות.</p>'}</div></div>`;
  } else if (AW.tab === 'done') {
    body = `<div class="card"><div class="list">${d.done.length ? d.done.map((q) => { const s = AW_ST[q.status] || [q.status, '']; return `<div class="li aw-done"><div><b class="click" data-client="${esc(q.lead)}">${esc(q.name || q.lead)}</b> · ${esc(awFlowName(q.flow))} · <span class="chip ${s[1]}">${s[0]}</span> <small>${awWhen(q.at)}</small>${q.note ? ` <small>· ${esc(q.note)}</small>` : ''}</div>${q.body ? `<div class="aw-txt">${esc(q.body).replace(/\n/g, '<br>')}</div>` : ''}</div>`; }).join('') : '<p>עוד לא יצא כלום.</p>'}</div></div>`;
  } else if (AW.tab === 'groups') {
    body = vWaGroups();
  } else if (AW.tab === 'ho') {
    body = vHandoffs();
  } else if (AW.tab === 'agent') {
    body = typeof vLeadAgent === 'function' ? vLeadAgent() : '';   // 0149 (lead-agent.js)
  } else {
    body = `<div class="card sup-add"><h3>קישורים ופרטים שנכנסים לטקסטים</h3><p class="sub">הודעה שצריכה קישור שעוד לא מולא כאן לא תישלח, ותופיע ב"מה יצא" כ"דולג".</p>
      ${AW_VARS.map(([k, n]) => `<label>${n} <code>{${k}}</code><input type="${k === 'address' ? 'text' : k === 'test_email' ? 'email' : 'url'}" maxlength="400" data-aw-v="${k}" value="${esc((c.vars || {})[k] || '')}" placeholder="${k === 'address' ? '' : k === 'test_email' ? 'name@example.com' : 'https://'}"></label>`).join('')}
      <div class="sup-acts"><button class="btn primary" data-aw="vars">שמירה</button></div></div>`;
  }
  return head + tabs + body + demo;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-aw]');
  if (!b || cur() !== 'automations') return;
  const a = b.dataset.aw;
  try {
    if (a === 'reload') { AW.err = ''; awLoad(); return; }
    if (a === 'tab') { AW.tab = b.dataset.t; render(); return; }
    if (a === 'edit') { AW.edit = b.dataset.f; render(); return; }
    if (a === 'cancel') { AW.edit = null; render(); return; }
    if (a === 'mode') {
      const m = b.dataset.m, ph = ($('#awTestPh') || {}).value || '';
      if (m === 'live' && !confirm('להפעיל מצב חי? מעכשיו ההודעות יישלחו ללקוחות אמיתיים מהמספר של בולדוג.')) return;
      if (m === 'off' && !confirm('לכבות? כל מה שממתין יבוטל.')) return;
      await __LIVE.autoSetMode(m, ph); toast('מצב המערכת: ' + AW_MODE.find((x) => x[0] === m)[1]); awLoad(); return;
    }
    if (a === 'flow') {
      const f = AW.d.flows.find((x) => x.id === b.dataset.f); if (!f) return;
      await __LIVE.autoSetFlow(f.id, !f.on); f.on = !f.on; toast(f.name + (f.on ? ' הודלקה' : ' כובתה')); awLoad(); return;
    }
    if (a === 'save') {
      const f = AW.d.flows.find((x) => x.id === b.dataset.f);
      for (const s of f.steps) {
        const body = (document.querySelector(`[data-aw-b="${s.n}"]`) || {}).value, w = parseInt((document.querySelector(`[data-aw-w="${s.n}"]`) || {}).value, 10), on = !!(document.querySelector(`[data-aw-on="${s.n}"]`) || {}).checked;
        if (body !== s.body || w !== s.wait || on !== s.on) await __LIVE.autoSetStep(f.id, s.n, isNaN(w) ? s.wait : w, body, on);
        const ti = document.querySelector(`[data-aw-t="${s.n}"]`);
        if (ti && __LIVE.autoSetTpl) {
          const old = awTpl(f.id, s.n), t = ti.value.trim().toLowerCase(),
            vs = ((document.querySelector(`[data-aw-tv="${s.n}"]`) || {}).value || '').split(/[,\s]+/).map((x) => x.trim().replace(/^\{|\}$/g, '')).filter(Boolean);
          if (t !== (old.tpl || '') || vs.join(',') !== (old.vars || []).join(',')) await __LIVE.autoSetTpl(f.id, s.n, t, vs);
        }
      }
      AW.edit = null; toast('נשמר'); awLoad(); return;
    }
    if (a === 'vars') {
      const v = {}; document.querySelectorAll('[data-aw-v]').forEach((i) => { v[i.dataset.awV] = i.value.trim(); });
      await __LIVE.autoSetVars(v); toast('נשמר'); awLoad(); return;
    }
  } catch (err) { awErr(err); }
});
// team alerts from the automations (client answered, no call after 15 minutes, tasks) -> bell + toast
(function () {
  const KEY = 'myside-aw-since';
  let since = null, busy = false;
  async function tick() {
    if (busy || !ME || typeof __LIVE === 'undefined' || !__LIVE.autoAlerts) return;
    busy = true;
    try {
      if (!since) { try { const v = localStorage.getItem(KEY); since = v && Date.now() - new Date(v) < 864e5 ? v : null; } catch (_) { /* private mode */ } }
      if (!since) since = new Date(Date.now() - 60e3).toISOString();
      const r = await __LIVE.autoAlerts(since), items = (r && r.items) || [];
      for (const m of items) {
        S.notifs = S.notifs || [];
        if (S.notifs.some((x) => x.awid === m.id)) continue;
        const text = (m.kind === 'task' ? '📌 ' : m.kind === 'reply' ? '💬 ' : ['q', 'pre', 'rec', 'sum', 'booked', 'tmrw', 'team', 'stale', 'task_at', 'task_new', 'overdue', 'delreq', 'leadedit'].includes(m.kind) ? '' : '⏰ ') + m.body;   // 0138 kinds: the body has its own icon   // 'q' (0076): the body has its own 📝
        S.notifs.unshift({ id: newId(), to: ME.id, text, lead: m.lead || '', tab: m.kind === 'reply' ? 'wa' : 'timeline', at: nowTxt(), read: false, awid: m.id });
        toast(text);
      }
      if (items.length) { save(); if (typeof bellDot === 'function') bellDot(); }
      since = items.length ? items[items.length - 1].at : (r && r.now) || since;
      try { localStorage.setItem(KEY, since); } catch (_) { /* private mode */ }
    } catch (_) { /* next tick */ } finally { busy = false; }
  }
  setInterval(() => { if (!document.hidden) tick(); }, 30e3);
})();
