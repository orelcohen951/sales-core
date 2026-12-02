/* ---- live: קבוצת ווטסאפ אוטומטית לנכנסים לליווי (Orel 2026-11-19, financial-planning workstream phase 6) ----
   Engine = migration 0047 (wg_config, wa_groups, wg_claim) + the auto-wa Edge Function (every minute).
   A tab in "אוטומציות": the team and their phones, who joins every group / every יד 2 group / each יד 1 project
   (incl. people outside the staff such as the developer's lawyer), the group name and welcome texts, the mode
   (admin only: כבוי / בדיקה / חי) and the list of groups (opened, waiting, failed, with "open again"). */
var WG = { d: null, loading: false, err: '', proj: null, gv: null };
var WG_MODE = [
  ['off', 'כבוי', 'לא נפתחות קבוצות. לקוחות שנכנסים לליווי נרשמים כאן כ"ממתין", כדי לראות מה היה קורה'],
  ['test', 'בדיקה', 'הקבוצה נפתחת רק עם מספר הבדיקה בפנים, בשם "בדיקה · ...". לקוח וצוות לא מצורפים'],
  ['live', 'חי', 'הקבוצה נפתחת עם הלקוח והצוות, והודעת הפתיחה נשלחת בה']];
var WG_ST = { queued: ['ממתין', ''], sending: ['נפתחת', 'warm'], done: ['נפתחה', 'ok'], failed: ['נכשל', 'late'], skipped: ['לא נפתח', ''] };
var WG_TR = { y1: 'יד 1', y2: 'יד 2', '': 'מסלול לא ידוע' };
function wgLoad() {
  if (WG.loading || !__LIVE.wgAdmin) return; WG.loading = true; WG.err = '';
  Promise.all([__LIVE.wgAdmin(), __LIVE.gvAdmin ? __LIVE.gvAdmin().catch(() => null) : null])
    .then(([d, gv]) => { WG.d = d; WG.proj = null; WG.gv = gv; }, (e) => { WG.err = String(e && e.message || e); })
    .finally(() => { WG.loading = false; if (cur() === 'automations' && AW.tab === 'groups') render(); });
}
// the team list: saved members first, then app users that are not in it yet (one row per person)
function wgTeam() {
  const c = WG.d.cfg, out = (c.team || []).map((m) => ({ ...m }));
  const seen = new Set(out.map((m) => m.id)), names = new Set(out.map((m) => m.name));
  USERS.forEach((u) => { if (!seen.has(u.id) && !names.has(u.name) && u.role !== 'none') { out.push({ id: u.id, name: u.name, phone: '' }); seen.add(u.id); names.add(u.name); } });
  return out;
}
function wgPhone(p) { const d = String(p || '').replace(/\D/g, ''); return d ? '0' + d.replace(/^0+/, '') : ''; }
function vWaGroups() {
  if (!WG.d && !WG.err) wgLoad();
  if (WG.err) return `<div class="card"><p>לא הצלחתי לטעון: ${esc(WG.err)}</p><button class="btn" data-wg="reload">ניסיון נוסף</button></div>`;
  if (!WG.d) return '<div class="card"><p>טוען…</p></div>';
  const d = WG.d, c = d.cfg, mode = WG_MODE.find((m) => m[0] === c.mode) || WG_MODE[0], team = wgTeam();
  const base = new Set(c.base || []), y2 = new Set(c.y2 || []);
  const projs = WG.proj || Object.entries(c.projects || {}).map(([name, p]) => ({ name, ids: (p && p.ids) || [], extra: (p && p.extra) || [] }));
  WG.proj = projs;
  const modeCard = `<div class="card aw-mode aw-mode-${c.mode === 'test' ? 'test' : c.mode}"><div class="card-head" style="margin:0"><div><h3>קבוצת ווטסאפ לנכנסים לליווי: ${mode[1]}</h3>
      <p class="sub">${mode[2]}${c.modeAt ? ' · שונה ' + awWhen(c.modeAt) + (c.modeBy ? ' ע"י ' + esc(c.modeBy) : '') : ''}</p></div></div>
    <div class="aw-btns">${WG_MODE.map((m) => `<button type="button" class="btn ${m[0] === c.mode ? 'primary' : 'glass'}" data-wg="mode" data-m="${m[0]}" ${d.admin ? '' : 'disabled'}>${m[1]}</button>`).join('')}</div>
    <div class="aw-row"><label>מספר לבדיקה <input type="tel" id="wgTestPh" value="${esc(c.testPhone || '')}" placeholder="05X-XXX-XXXX" ${d.admin ? '' : 'disabled'}></label>
      <small>ברגע שהלקוח חותם דיגיטלית (PowerDoc) על הסכם הליווי נפתחת לו קבוצה אחת, פעם אחת. בקשת רכישה לא פותחת קבוצה. נפתחת ${c.delay ? c.delay + ' דק׳ אחרי' : 'מיד'}, רק בשעות שליחה (א׳-ה׳ 08:30-21:00, ו׳ עד 13:00).</small></div>
    <div class="aw-row"><label>המספר לקבוצות (מספר רגיל נוסף ב-Bulldog) <input type="tel" id="wgGrpPh" value="${esc(c.grpPhone || '')}" placeholder="05X-XXX-XXXX" ${d.admin ? '' : 'disabled'}></label>
      ${d.admin ? '<button type="button" class="btn sm glass" data-wg="grp">שמירת המספר</button>' : ''}
      <small>${c.grpPhone ? 'הקבוצות נפתחות ומקבלות הודעות וסרטונים מהמספר הזה. הודעות פרטיות נשארות במספר הרשמי.' : 'ריק = אין מספר לקבוצות. המספר הרשמי לא יכול לפתוח קבוצות, אז בלי מספר כאן קבוצות לא ייפתחו.'}</small></div>
    ${d.admin ? '' : '<small>רק אדמין משנה את המצב.</small>'}</div>`;
  const teamCard = `<div class="card wg-team"><h3>הצוות</h3><p class="sub">טלפון של כל מי שיכול להיכנס לקבוצות. מי שמסומן "בכל קבוצה" נכנס לכל לקוח (כרגע מור ושניר), "יד 2" נכנס לכל לקוח ביד 2. המספר של בולדוג נמצא בכל קבוצה, כי הוא פותח אותה.</p>
    <div class="wg-rows">${team.map((m, i) => `<div class="wg-row" data-wg-row="${i}" data-id="${esc(m.id)}">
      <input type="text" class="wg-n" maxlength="60" value="${esc(m.name || '')}" placeholder="שם" aria-label="שם">
      <input type="tel" class="wg-p" value="${esc(wgPhone(m.phone))}" placeholder="05X-XXX-XXXX" aria-label="טלפון של ${esc(m.name || '')}">
      <label><input type="checkbox" class="wg-b" ${base.has(m.id) ? 'checked' : ''}> בכל קבוצה</label>
      <label><input type="checkbox" class="wg-y2" ${y2.has(m.id) ? 'checked' : ''}> יד 2</label></div>`).join('')}</div>
    <div class="sup-acts"><button type="button" class="btn sm glass" data-wg="addm">+ איש צוות</button>
      <label class="aw-on"><input type="checkbox" id="wgRep" ${c.addRep ? 'checked' : ''}> גם איש המכירות שסגר נכנס לקבוצה</label></div></div>`;
  const projCard = `<div class="card wg-proj"><h3>פרויקטים ביד 1</h3><p class="sub">לכל פרויקט: מי מהצוות נכנס, ועוד אנשים מחוץ לצוות (עו"ד היזם, עו"ד שלנו). שורה לכל אחד: שם, טלפון, תפקיד. הפרויקט מזוהה לפי העסקה ב-Fireberry או דשבורד הלקוחות בליווי.</p>
    ${projs.length ? projs.map((p, i) => `<div class="wg-p1" data-wg-proj="${i}"><div class="aw-row"><label>שם הפרויקט <input type="text" class="wg-pn" maxlength="60" value="${esc(p.name)}" placeholder="למשל: קריית גת"></label>
        <button type="button" class="btn sm glass" data-wg="delp" data-i="${i}">הסרה</button></div>
      <div class="wg-chk">${team.map((m) => `<label><input type="checkbox" class="wg-pi" value="${esc(m.id)}" ${(p.ids || []).includes(m.id) ? 'checked' : ''}> ${esc(m.name || m.id)}</label>`).join('')}</div>
      <label>עוד אנשים בקבוצה <textarea class="wg-px" rows="2" maxlength="1000" placeholder="עו&quot;ד ישראל ישראלי, 050-0000000, עו&quot;ד היזם">${esc((p.extra || []).map((x) => [x.name, wgPhone(x.phone), x.role].filter(Boolean).join(', ')).join('\n'))}</textarea></label></div>`).join('')
      : '<p class="sub">עוד אין פרויקטים. לקוח יד 1 בלי פרויקט מוגדר מקבל את הצוות של "בכל קבוצה" ואת איש המכירות.</p>'}
    <div class="sup-acts"><button type="button" class="btn sm glass" data-wg="addp">+ פרויקט</button></div></div>`;
  const textCard = `<div class="card wg-text"><h3>שם הקבוצה והודעת הפתיחה</h3><p class="vars">משתנים: ${['{first}', '{name}', '{rep}'].map((v) => `<code>${v}</code>`).join(' ')} (שם פרטי, שם מלא, איש המכירות)</p>
    <label>שם הקבוצה <input type="text" id="wgName" maxlength="100" value="${esc(c.gname || '')}"></label>
    <label>תיאור הקבוצה <input type="text" id="wgDesc" maxlength="500" value="${esc(c.gdesc || '')}"></label>
    <label>הודעת פתיחה (נשלחת מהמספר של בולדוג) <textarea id="wgW1" rows="6" maxlength="2000">${esc(c.welcome || '')}</textarea></label>
    <label>הודעה שנייה, למשל מאור (ריק = לא נשלחת) <textarea id="wgW2" rows="4" maxlength="2000" placeholder="היי {first}, כאן אור דמרי...">${esc(c.welcome2 || '')}</textarea></label>
    <label>כמה דקות לחכות אחרי החתימה <input type="number" id="wgDelay" min="0" max="1440" value="${c.delay}"></label>
    <div class="sup-acts"><button type="button" class="btn primary" data-wg="save">שמירת כל ההגדרות</button></div></div>`;
  const list = `<div class="card"><h3>קבוצות</h3><div class="list">${d.list.length ? d.list.map((g) => { const s = WG_ST[g.status] || [g.status, ''];
      return `<div class="li aw-done"><div><b class="click" data-client="${esc(g.lead)}">${esc(g.name || g.lead)}</b> · <span class="chip ${s[1]}">${s[0]}</span>${g.mode === 'test' ? ' <span class="chip">בדיקה</span>' : ''}
        · ${esc(WG_TR[g.track] || '')}${g.project ? ' · ' + esc(g.project) : ''} <small>${awWhen(g.done || g.at)}${g.via && g.via !== 'auto' ? ' · ידני: ' + esc(g.via) : ''}</small>
        ${(g.members || []).length ? `<br><small>צוות: ${(g.members || []).map((m) => esc(m.name)).join(', ')}</small>` : ''}
        ${g.invite ? `<br><small dir="ltr">${esc(g.invite)}</small>` : ''}${g.note ? `<br><small class="sup-due-late">${esc(g.note)}</small>` : ''}
        ${(g.failed || []).length ? `<br><small>לא נוספו ישירות וקיבלו קישור: ${(g.failed || []).length}</small>` : ''}</div>
        ${g.status === 'failed' || g.status === 'skipped' || (g.status === 'done' && g.mode === 'test') ? `<button type="button" class="btn sm glass" data-wg="again" data-l="${esc(g.lead)}">לפתוח שוב</button>` : ''}</div>`; }).join('')
      : '<p class="sub">עוד לא נכנס אף לקוח לליווי מאז שזה הופעל.</p>'}</div></div>`;
  return modeCard + teamCard + projCard + textCard + gvCard() + list;
}
// ---- 0094: videos into the support group (Orel 2026-11-24): 12h before the planning meeting with Snir, then 7/21/45 days after
var GV_ST = { wait: ['ממתין', ''], sending: ['נשלח עכשיו', 'warm'], sent: ['נשלח', 'ok'], skipped: ['לא נשלח', ''], failed: ['נכשל', 'late'] };
function gvWhen(s) {
  if (s.anchor === 'group') return s.wait < 60 ? 'מיד כשהקבוצה נפתחת' : Math.round(s.wait / 1440) + ' ימים אחרי פתיחת הקבוצה';
  if (s.wait < 0) return Math.round(-s.wait / 60) + ' שעות לפני הפגישה עם שניר';
  return Math.round(s.wait / 1440) + ' ימים אחרי הפגישה' + (s.hour != null ? ', ב-' + String(s.hour).padStart(2, '0') + ':00' : '');
}
function gvCard() {
  const g = WG.gv; if (!g) return '';
  const steps = g.steps || [];
  const rows = steps.map((s, i) => {
    const before = s.anchor === 'meet' && s.wait < 0, amt = before ? Math.round(-s.wait / 60) : Math.round(s.wait / 1440);
    return `<div class="gv-step card-in" data-gv-row="${i}" data-n="${s.n}" style="border-top:1px solid var(--line,#ddd);padding-top:10px;margin-top:10px">
      <div class="aw-row"><label class="aw-on"><input type="checkbox" class="gv-on" ${s.on ? 'checked' : ''}> <b>סרטון ${s.n}</b></label>
        <small>${esc(gvWhen(s))}</small></div>
      <div class="aw-row"><label>מתי <input type="number" class="gv-amt" min="0" max="60" value="${amt}" style="width:5em"></label>
        <select class="gv-unit" aria-label="יחידה"><option value="hb" ${before ? 'selected' : ''}>שעות לפני הפגישה</option><option value="da" ${before ? '' : 'selected'}>ימים אחרי הפגישה</option></select>
        <label>בשעה <input type="number" class="gv-hr" min="8" max="20" value="${s.hour != null ? s.hour : ''}" placeholder="—" style="width:4em"></label></div>
      <label>שם הסרטון <input type="text" class="gv-t" maxlength="120" value="${esc(s.title || '')}"></label>
      <label>קישור <input type="url" class="gv-u" dir="ltr" maxlength="300" value="${esc(s.url || '')}" placeholder="https://youtu.be/..."></label>
      <label>הטקסט <textarea class="gv-b" rows="6" maxlength="2000">${esc(s.body || '')}</textarea></label></div>`; }).join('');
  const q = (g.queue || []).map((x) => { const st = GV_ST[x.status] || [x.status, ''];
    return `<div class="li"><div><b class="click" data-client="${esc(x.lead)}">${esc(x.name || x.lead)}</b> · סרטון ${x.n} · <span class="chip ${st[1]}">${st[0]}</span>${x.mode === 'test' ? ' <span class="chip">בדיקה</span>' : ''}
      <small>${awWhen(x.done || x.due)}</small>${x.note ? `<br><small class="sup-due-late">${esc(x.note)}</small>` : ''}</div></div>`; }).join('');
  return `<div class="card gv-card"><div class="card-head" style="margin:0"><div><h3>סרטונים בקבוצה: ${g.on ? 'פועל' : 'כבוי'}</h3>
      <p class="sub">רצף סרטונים של אור שנשלח לקבוצת הליווי מהמספר של בולדוג. נשלח רק כשקבוצות הווטסאפ במצב בדיקה או חי, ורק לקבוצה שנפתחה באותו מצב. כל סרטון פעם אחת ללקוח. הפגישה זזה, הזמנים זזים איתה. סרטון שנופל בלילה או בשבת יוצא בשעת השליחה האחרונה שלפני.${g.onAt ? ' · שונה ' + awWhen(g.onAt) + (g.onBy ? ' ע"י ' + esc(g.onBy) : '') : ''}</p></div>
      <button type="button" class="btn ${g.on ? 'glass' : 'primary'}" data-wg="gvon" ${g.admin ? '' : 'disabled'}>${g.on ? 'כיבוי' : 'הפעלה'}</button></div>
    <p class="vars">משתנים: ${['{first}', '{name}', '{url}', '{meet_wday}', '{meet_day}', '{meet_time}'].map((v) => `<code>${v}</code>`).join(' ')} (שם פרטי, שם מלא, הקישור, יום, תאריך ושעת הפגישה)</p>
    ${rows}
    <div class="sup-acts"><button type="button" class="btn sm glass" data-wg="gvadd">+ סרטון</button><button type="button" class="btn primary" data-wg="gvsave">שמירת הסרטונים</button></div>
    ${q ? `<h3 style="margin-top:14px">מה נשלח ומה ממתין</h3><div class="list">${q}</div>` : ''}</div>`;
}
function gvRead() {
  return [...document.querySelectorAll('[data-gv-row]')].map((r) => {
    const amt = Math.max(0, parseInt(r.querySelector('.gv-amt').value, 10) || 0), before = r.querySelector('.gv-unit').value === 'hb';
    const hr = r.querySelector('.gv-hr').value.trim();
    return { n: +r.dataset.n, on: r.querySelector('.gv-on').checked, anchor: 'meet', wait: before ? -amt * 60 : amt * 1440,
      hour: before || hr === '' ? null : Math.min(20, Math.max(8, parseInt(hr, 10) || 10)),
      title: r.querySelector('.gv-t').value.trim(), url: r.querySelector('.gv-u').value.trim(), body: r.querySelector('.gv-b').value };
  });
}
// read the screen back into a settings object (also keeps unsaved edits when adding a row)
function wgRead() {
  const team = [], base = [], y2 = [];
  document.querySelectorAll('[data-wg-row]').forEach((r) => {
    const id = r.dataset.id, name = r.querySelector('.wg-n').value.trim(), phone = r.querySelector('.wg-p').value.trim();
    if (!name && !phone) return;
    team.push({ id, name, phone });
    if (r.querySelector('.wg-b').checked) base.push(id);
    if (r.querySelector('.wg-y2').checked) y2.push(id);
  });
  const projects = {}, list = [];
  document.querySelectorAll('[data-wg-proj]').forEach((p) => {
    const name = p.querySelector('.wg-pn').value.trim();
    const ids = [...p.querySelectorAll('.wg-pi:checked')].map((x) => x.value);
    const extra = p.querySelector('.wg-px').value.split('\n').map((l) => l.split(/[,،]/).map((x) => x.trim())).filter((x) => x[0] || x[1])
      .map(([n, ph, role]) => ({ name: n || '', phone: ph || '', role: role || '' }));
    list.push({ name, ids, extra });
    if (name) projects[name] = { ids, extra };
  });
  return { team, base, y2, projects, list, addRep: !!($('#wgRep') || {}).checked, delay: parseInt(($('#wgDelay') || {}).value, 10) || 0,
    gname: ($('#wgName') || {}).value || '', gdesc: ($('#wgDesc') || {}).value || '', welcome: ($('#wgW1') || {}).value || '', welcome2: ($('#wgW2') || {}).value || '' };
}
function wgKeep() {   // keep what was typed before re-rendering for add/remove
  const r = wgRead(), c = WG.d.cfg;
  Object.assign(c, { team: r.team, base: r.base, y2: r.y2, addRep: r.addRep, delay: r.delay, gname: r.gname, gdesc: r.gdesc, welcome: r.welcome, welcome2: r.welcome2 });
  WG.proj = r.list;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-wg]');
  if (!b || cur() !== 'automations') return;
  const a = b.dataset.wg;
  try {
    if (a === 'reload') { WG.err = ''; wgLoad(); return; }
    if (a === 'addm') { wgKeep(); WG.d.cfg.team.push({ id: 'm' + Date.now().toString(36), name: '', phone: '' }); render(); return; }
    if (a === 'addp') { wgKeep(); WG.proj.push({ name: '', ids: [], extra: [] }); render(); return; }
    if (a === 'delp') { wgKeep(); WG.proj.splice(+b.dataset.i, 1); render(); return; }
    if (a === 'save') {
      const r = wgRead();
      const bad = r.team.filter((m) => m.phone && m.phone.replace(/\D/g, '').length < 9);
      if (bad.length) { toast('טלפון לא תקין: ' + bad.map((m) => m.name).join(', ')); return; }
      if (!r.welcome.trim()) { toast('הודעת הפתיחה ריקה'); return; }
      await __LIVE.wgSet({ team: r.team, base: r.base, y2: r.y2, projects: r.projects, addRep: r.addRep, delay: r.delay,
        gname: r.gname, gdesc: r.gdesc, welcome: r.welcome, welcome2: r.welcome2 });
      toast('נשמר'); wgLoad(); return;
    }
    if (a === 'grp') {     // 0097: the second, regular Bulldog number the groups go through
      const ph = (($('#wgGrpPh') || {}).value || '').trim();
      if (ph && ph.replace(/\D/g, '').length < 9) { toast('טלפון לא תקין'); return; }
      wgKeep(); await __LIVE.wgSetGrpPhone(ph); toast(ph ? 'המספר לקבוצות נשמר' : 'המספר לקבוצות הוסר'); wgLoad(); return;
    }
    if (a === 'mode') {
      const m = b.dataset.m, ph = ($('#wgTestPh') || {}).value || '';
      if (m === 'live' && !confirm('להפעיל מצב חי? מעכשיו כל לקוח שנכנס לליווי יקבל קבוצת ווטסאפ אמיתית עם הצוות, מהמספר של בולדוג.')) return;
      await __LIVE.wgSetMode(m, ph); toast('קבוצות ווטסאפ: ' + WG_MODE.find((x) => x[0] === m)[1]); wgLoad(); return;
    }
    if (a === 'gvadd') {
      const st = gvRead(), n = Math.max(0, ...st.map((x) => x.n)) + 1;
      if (n > 12) { toast('עד 12 סרטונים'); return; }
      WG.gv.steps = st.concat([{ n, on: true, anchor: 'meet', wait: 1440 * 7, hour: 10, title: '', url: '', body: 'היי {first} 🩵\n\n{url}\n\nאור' }]); render(); return;
    }
    if (a === 'gvsave') {
      const st = gvRead(), bad = st.find((x) => x.url && !/^https:\/\/\S+$/.test(x.url));
      if (bad) { toast('קישור לא תקין בסרטון ' + bad.n + ' (צריך להתחיל ב-https://)'); return; }
      const nourl = st.find((x) => x.on && !x.url); if (nourl) { toast('חסר קישור בסרטון ' + nourl.n); return; }
      await __LIVE.gvSetSteps(st); toast('הסרטונים נשמרו'); wgLoad(); return;
    }
    if (a === 'gvon') {
      const on = !WG.gv.on;
      if (on && !confirm('להפעיל את רצף הסרטונים? מעכשיו כל קבוצת ליווי פתוחה תקבל את הסרטונים בזמנים שנקבעו (בבדיקה: רק קבוצת הבדיקה).')) return;
      const r = await __LIVE.gvSetOn(on); toast(on ? 'הסרטונים פועלים' + (r && r.queued ? ' · ' + r.queued + ' נכנסו לתור' : '') : 'הסרטונים כובו'); wgLoad(); return;
    }
    if (a === 'again') { await __LIVE.wgQueue(b.dataset.l); toast('נכנס לתור: ייפתח בדקה הקרובה (לפי המצב)'); wgLoad(); return; }
  } catch (err) {
    const m = String(err && err.message || err);
    toast(m.includes('test_phone') ? 'למצב בדיקה צריך מספר טלפון לבדיקה' : m.includes('already') ? 'ללקוח הזה כבר נפתחה קבוצה' : m.includes('forbidden') ? 'אין הרשאה' : 'שגיאה: ' + m);
  }
});
