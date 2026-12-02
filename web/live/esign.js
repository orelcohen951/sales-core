/* ---- live: digital signing of support agreements through PowerDoc (Orel chose PowerDoc, 2026-11-17) ----
   Appended inside the demo scope by build-live.mjs. Server side: migration 0034 + edge function `powerdoc`.
   - An agreement whose template a manager linked to a PowerDoc template is sent through PowerDoc: PowerDoc sends the
     client a link (SMS or email), the client signs there, the signed PDF comes back to our private storage.
   - The PowerDoc state of each agreement (c.pd) is written by the server only; the browser just shows it.
   - When an agreement is signed in PowerDoc, the same steps as the demo's signing run once here (stage, flows, alerts).
   - Agreements whose template is not linked keep the demo's flow unchanged. */
var ES = { linked: null, loading: false, tpls: null, forms: null, fields: {}, edit: null, busy: false, synced: {}, scanned: false, err: '' };
var ES_KEYS = [['name', 'שם מלא'], ['idn', 'ת.ז / ח.פ'], ['phone', 'טלפון'], ['email', 'מייל'], ['address', 'כתובת'], ['advisor', 'מלווה המשקיעים'], ['day', 'יום'], ['month', 'חודש'], ['year', 'שנה'], ['notes', 'הערות']];
var ES_GUESS = [[/שם/, 'name'], [/ת\.?\s?ז|תעודת|ח\.?\s?פ/, 'idn'], [/טלפון|נייד/, 'phone'], [/מייל|דוא/, 'email'], [/כתובת/, 'address'], [/מלווה|יועץ/, 'advisor'], [/^יום|יום$/, 'day'], [/חודש/, 'month'], [/שנה/, 'year']];
var ES_ERR = { store: 'הקובץ החתום עוד לא הגיע מ-PowerDoc. נסה שוב בעוד דקה', not_configured: 'PowerDoc עוד לא מחובר (חסרים מפתחות ב-Supabase)', no_template: 'ההסכם הזה עוד לא מחובר לתבנית ב-PowerDoc', already_signed: 'ההסכם כבר נחתם',
  bad_phone: 'אין בכרטיס מספר טלפון תקין', wa_not_configured: 'בולדוג לא מחובר (חסר מפתח ב-Supabase)', not_on_whatsapp: 'למספר הזה אין וואטסאפ. אפשר לשלוח במייל', wa_failed: 'בולדוג לא הצליח לשלוח', wa_busy: 'בולדוג עמוס כרגע (429). נסה "שלח שוב" בעוד דקה', wa_window: 'הלקוח לא כתב למספר של החברה ב-24 השעות האחרונות, ולכן וואטסאפ חוסם הודעה חופשית. שלח הסכם חדש (יישלח אוטומטית ב-SMS), או בקש מהלקוח לשלוח הודעה למספר ואז "שלח שוב"', rate_limited: 'יותר מדי הודעות בדקה האחרונה. נסה שוב עוד רגע', bad_email: 'אין מייל תקין בכרטיס', not_allowed: 'אין לך הרשאה לשלוח הסכם ללקוח הזה', powerdoc: 'PowerDoc החזיר שגיאה', nothing_to_resend: 'אין שליחה פתוחה לשלוח שוב', managers_only: 'רק מנהל' };
function esErr(e) { const i = e && e.info || {}; return (ES_ERR[i.error] || ES_ERR[e && e.message] || 'משהו השתבש') + (i.error === 'powerdoc' && i.message ? `: ${i.message}` : ''); }
function esLoad() {
  if (ES.linked || ES.loading) return; ES.loading = true;
  __LIVE.esLinked().then((r) => { ES.linked = r; }, () => { ES.linked = []; }).finally(() => { ES.loading = false; if (cur() === 'client') render(); esScan(); });
}
function esOn(tid) { return !!(ES.linked && ES.linked.includes(tid)); }
function esMine(l) { return isMgr() || (ME && (l.rep === ME.id || l.coord === ME.id)); }

// ---- the agreement's state from the server (c.pd is the truth for PowerDoc)
function esMerge(l, list) {
  let changed = false;
  (list || []).forEach((s) => {
    const c = (l.contracts || []).find((x) => x.id === s.id); if (!c || !s.pd) return;
    if (JSON.stringify(c.pd) !== JSON.stringify(s.pd)) { c.pd = s.pd; changed = true; }
    ['status', 'viewedAt', 'signedAt'].forEach((k) => { if (s[k] && c[k] !== s[k]) { c[k] = s[k]; changed = true; } });
  });
  (l.contracts || []).forEach((c) => { if (c.pd && c.pd.st === 'signed' && !c.pdDone && esMine(l)) { esComplete(l, c); changed = true; } });
  return changed;
}
function esSync(l, force) {
  if (!(l.contracts || []).some((c) => c.pd)) return;
  const t = ES.synced[l.id] || 0; if (!force && Date.now() - t < 10000) return;
  ES.synced[l.id] = Date.now();
  __LIVE.esContracts(l.id).then((list) => { if (esMerge(l, list) && cur() === 'client' && location.hash.includes(l.id)) render(); }, () => {});
}
// once after load: agreements signed in PowerDoc while nobody had the card open
function esScan() {
  if (ES.scanned) return; ES.scanned = true;
  (S.leads || []).forEach((l) => { if ((l.contracts || []).some((c) => c.pd && c.pd.st === 'signed' && !c.pdDone) && esMine(l)) esMerge(l, []); });
}
// the demo's completeSign, minus the in-app signature pad: PowerDoc holds the signature and its audit trail
function esComplete(l, c) {
  c.pdDone = true; c.status = 'signed';
  const d = ensureDeal(l);
  if (!d.docs.some((x) => x.id === 'pd' + c.id)) d.docs.push({ id: 'pd' + c.id, pd: c.id, name: `${c.title} - חתום ב-PowerDoc - ${l.name}.pdf`, size: 0, cat: 'agreement', date: TODAY_ISO, by: 'PowerDoc' });
  if (prqIs(c.tpl)) { prqSigned(l, c); return; }   // purchase request: no support-agreement onboarding (purchase-req.js)
  d.steps[0] = true;
  stopFlow('contract', l, 'ההסכם נחתם');
  if (l.stage !== 'won') { l.stage = 'won'; l.touch = 0.05; l.next = { d: 0, type: 'call', text: 'שיחת פתיחת ליווי' }; l.done = false; addEv('won', l.rep); if (l.coord && l.attended) addEv('cdeal', l.coord); }
  if (!l.signedFlow) { l.signedFlow = true; runFlow('signed', l, { deposit: depositOf(c.tpl) }); startTrack(l); }
  notify([l.rep, ...USERS.filter((u) => u.role === 'manager').map((u) => u.id)], `🎉 ${l.name} חתם/ה על ${c.title}`, l.id, 'contracts');
  liveToast('trophy', '🎉 עסקה נחתמה', `${l.name} · ${c.title} · ${rep(l.rep).name}`, l.id, 'win');
  save();
}

// ---- documents tab: the signed PDF lives in the private 'esign' storage, opened through a 5-minute link
function esViewDoc(l, meta, box) {
  if (box) box.innerHTML = '<div class="warn-box">פותח את ההסכם החתום...</div>';
  __LIVE.esCall({ action: 'file', lead: l.id, cid: meta.pd, view: true }).then((r) => {
    if (!box) { window.open(r.url, '_blank'); return; }
    box.innerHTML = `<div class="preview"><div class="dg-h"><b>${esc(meta.name)}</b><a class="qbtn yes" href="${esc(r.url)}" target="_blank" rel="noopener">פתח בחלון חדש</a><button class="qbtn no" data-x="closeprev">סגור</button></div><object data="${esc(r.url)}" type="application/pdf" style="width:100%;height:520px;border-radius:12px"><p>הדפדפן לא מציג PDF כאן. לחץ "פתח בחלון חדש".</p></object></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, (er) => { if (box) box.innerHTML = `<div class="warn-box">${esc(esErr(er))}</div>`; });
}

// ---- send
async function esSend(l, tid, target) {
  if (ES.busy) return; ES.busy = true;
  const t = tplOf(tid); l.contracts = l.contracts || [];
  const c = { id: 'C' + newId(), tpl: tid, title: t.name, fields: { ...contractFields(l), ...prqFields(l, tid) }, status: 'sent', sentAt: nowTxt(), by: ME ? ME.name : '', viewedAt: null, signedAt: null };
  l.contracts.unshift(c); save();
  try {
    await __LIVE.flushNow();   // the server reads the agreement from the saved lead
    const r = await __LIVE.esCall({ action: 'send', lead: l.id, cid: c.id, target });
    c.pd = { sid: r.sid, st: 'sent', to: r.target, sent: new Date().toISOString() };
    if (r.waError) c.waErr = r.waError;   // stays on the row until a resend goes through
    if (l.stage !== 'won' && l.stage !== 'proposal') l.stage = 'proposal';
    stopFlow('noans', l, 'נשלח הסכם');
    save(); ES.synced[l.id] = Date.now();
    toast(r.waError ? `ההסכם מוכן ב-PowerDoc, אבל הוואטסאפ לא נשלח: ${ES_ERR[r.waError] || r.waError}. אפשר ללחוץ "שלח שוב"` : `${t.name} נשלח ל${first(l.name)} לחתימה ${r.target === 'Email' ? 'במייל' : r.target === 'Phone' ? 'ב-SMS (אין לו שיחה פתוחה בוואטסאפ ב-24 השעות האחרונות)' : 'בוואטסאפ'}`);
  } catch (e) {
    l.contracts = l.contracts.filter((x) => x !== c); save();
    toast(esErr(e));
  } finally { ES.busy = false; render(); }
}

// ---- rows of the agreements list: sent -> opened -> signed, each with its time (Orel 2026-11-19, team meeting item 5)
function esT(iso) {   // "19.11 14:05" in Israel time
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ''); } catch (e) { return ''; }
}
function esAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (!isFinite(m)) return '';
  if (m < 60) return m <= 1 ? 'דקה' : `${m} דקות`;
  const h = Math.round(m / 60); if (h < 24) return h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  const d = Math.round(h / 24); return d === 1 ? 'יום' : d === 2 ? 'יומיים' : `${d} ימים`;
}
function esLast(c) { const P = c.pd || {}; return P.signed || P.opened || P.sent || ''; }
// what the agreement waits for: '' (signed / cancelled), 'open' (not opened yet), 'sign' (opened, not signed)
function esWait(c) { const P = c.pd; if (!P || P.st === 'signed' || P.st === 'blocked') return ''; return P.st === 'opened' ? 'sign' : 'open'; }
function esHint(c) {
  const P = c.pd, w = esWait(c);
  if (w === 'sign' && P.opened && Date.now() - new Date(P.opened).getTime() > 24 * 3600e3) return `נפתח לפני ${esAgo(P.opened)} ועוד לא נחתם. כדאי להתקשר ללקוח`;
  if (w === 'open' && P.sent && Date.now() - new Date(P.sent).getTime() > 48 * 3600e3) return `נשלח לפני ${esAgo(P.sent)} ועוד לא נפתח. כדאי לשלוח שוב או להתקשר`;
  return '';
}
function esSteps(c) {
  const P = c.pd, sig = P.st === 'signed', op = !!P.opened || P.st === 'opened' || sig;
  const step = (on, lbl, iso, off) => `<span class="es-st ${on ? 'on' : ''}">${on ? '✓' : '○'} ${lbl}${on ? (iso ? ` <i>${esc(esT(iso))}</i>` : '') : off ? ` <i>${off}</i>` : ''}</span>`;
  return `<div class="es-steps">${step(true, 'נשלח', P.sent, '')}<span class="es-ln"></span>${step(op, 'נפתח', P.opened, P.st === 'blocked' ? '' : 'עוד לא')}<span class="es-ln"></span>${P.st === 'blocked' ? '<span class="es-st x">✕ בוטל</span>' : step(sig, 'נחתם', P.signed, op ? 'ממתין לחתימה' : '')}</div>`;
}
function contractRowEs(l, c, withName) {   // wrapped by contractRow in mgr-del.js (manager delete button)
  if (!c.pd) return contractRowDemo(l, c, withName);
  const P = c.pd, st = P.st === 'signed' ? ['נחתם', 'ok'] : P.st === 'opened' ? ['נפתח, ממתין לחתימה', 'warm'] : P.st === 'blocked' ? ['בוטל', 'late'] : c.waErr ? ['הוואטסאפ לא נשלח', 'late'] : ['נשלח, עוד לא נפתח', 'warm'];
  const hint = esHint(c);
  return `<div class="ct-row"><div class="who"><b>${withName ? esc(l.name) + ' · ' : ''}${esc(c.title)}</b>${esSteps(c)}<small>PowerDoc · ${P.to === 'Email' ? 'במייל' : P.to === 'WhatsApp' ? 'בוואטסאפ' : 'ב-SMS'}${c.by ? ' · נשלח ע"י ' + esc(c.by) : ''}</small>${hint ? `<small class="es-hint">${esc(hint)}</small>` : ''}</div>
  <span class="chip ${st[1]}">${st[0]}</span>${P.st === 'signed' ? (P.file ? `<button class="qbtn yes" data-x="esfile" data-id="${l.id}" data-cid="${c.id}">הורד PDF חתום</button>` : '<small>העותק החתום בדרך</small>') : P.st === 'blocked' ? '' : `<button class="qbtn" data-x="esresend" data-id="${l.id}" data-cid="${c.id}">שלח שוב</button>`}</div>`;
}
// agreements screen: newest activity first, and three tiles on top (waiting to open / opened, waiting to sign / signed)
function esSortAll(all) {
  all.sort((a, b) => (esLast(b.c) > esLast(a.c) ? 1 : esLast(b.c) < esLast(a.c) ? -1 : 0));
  return all;
}
function esTrackTiles(all) {
  const pd = all.filter((x) => x.c.pd);
  if (!pd.length) return '';
  const open = pd.filter((x) => esWait(x.c) === 'open'), sign = pd.filter((x) => esWait(x.c) === 'sign');
  const month = pd.filter((x) => x.c.pd.st === 'signed' && x.c.pd.signed && Date.now() - new Date(x.c.pd.signed).getTime() < 30 * 86400e3);
  const late = pd.filter((x) => esHint(x.c)).length;
  return `<div class="grid stagger es-tiles" style="margin-bottom:16px">${uiTile({ title: 'נשלחו ועוד לא נפתחו', value: open.length })}${uiTile({ title: 'נפתחו וממתינים לחתימה', value: sign.length, chip: late ? `${late} כדאי לחזור אליהם` : '', chipTone: 'down' })}${uiTile({ title: 'נחתמו ב-30 הימים האחרונים', value: month.length, cls: 'feature' })}</div>`;
}

// ---- send box on the contracts tab: PowerDoc when the chosen agreement is linked
function esSendBox(l) {
  esLoad();
  return `<div class="es-box" id="esBox" data-id="${l.id}"><div class="es-h">${ic('check', 16)}<b>חתימה דיגיטלית ב-PowerDoc</b></div>
    <p class="sub keep" id="esNote">${ES.linked == null ? 'בודק חיבור...' : ES.linked.length ? 'בהסכם מחובר, הלקוח מקבל קישור לחתימה בוואטסאפ מהמספר של החברה (בולדוג). כשהוא חותם, ה-PDF החתום נשמר כאן לבד.' : 'עוד אין הסכם מחובר ל-PowerDoc. עד שמנהל יחבר, השליחה עובדת כמו היום.'}</p>
    <div class="row" id="esRow"><label class="lbl-s" for="esTo">לשלוח ב</label><select id="esTo" class="sel"><option value="WhatsApp">וואטסאפ מבולדוג ל-${esc(l.phone || '')}</option><option value="Email">מייל ${esc((l.p && l.p.email) || '')}</option></select>
    <button class="btn brand" data-x="essend" data-id="${l.id}" ${ES.busy ? 'disabled' : ''}>${ic('check')}שלח לחתימה ב-PowerDoc</button></div>
    ${isMgr() && !isOffice() ? `<button class="linkbtn" data-x="esadmin" data-id="${l.id}">חיבור הסכמים לתבניות PowerDoc (מנהל)</button>` : ''}</div>${ES.edit ? esAdmin() : ''}`;
}
function esToggle() {   // show the PowerDoc button only for a linked agreement
  const s = document.getElementById('ctTpl'), row = document.getElementById('esRow'), demo = document.querySelector('[data-x="ctsend"]');
  if (!s || !row) return; const on = esOn(s.value);
  row.style.display = on ? '' : 'none'; if (demo) demo.style.display = on ? 'none' : '';
}

// ---- managers: link each agreement to a PowerDoc template and its fields
function esAdmin() {
  const E = ES.edit;
  if (E.err) return `<div class="card es-admin"><p class="sub">${esc(E.err)}</p><button class="btn sm glass" data-x="esclose">סגור</button></div>`;
  if (!ES.forms || !ES.tpls) return `<div class="card es-admin"><p class="sub">טוען תבניות מ-PowerDoc...</p></div>`;
  const rows = tplList().map((t) => {
    const cur_ = ES.tpls.find((x) => x.tpl === t.id) || {}, sel = E.sel[t.id] ?? cur_.form_id ?? '';
    const flds = sel ? ES.fields[sel] : null, fmap = E.fmap[t.id] || cur_.fmap || {};
    const keys = ES_KEYS.concat(t.kind === 'project' ? Object.keys(t.p.fields || {}).map((k) => [k, 'פרויקט: ' + k]) : []);
    return `<div class="es-t"><div class="es-t-h"><b>${esc(t.name)}</b>${cur_.form_id ? `<span class="chip ${cur_.hooked ? 'ok' : 'warm'}">${cur_.hooked ? 'מחובר' : 'לא הושלם'}</span>` : ''}</div>
      <select class="sel" data-esform="${esc(t.id)}"><option value="">לא מחובר</option>${ES.forms.map((f) => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(f.folder ? f.folder + ' / ' : '')}${esc(f.name)}</option>`).join('')}</select>
      ${sel ? (flds ? `<div class="es-f">${flds.length ? flds.map((f) => `<label><span>${esc(f.name || 'שדה ' + f.key)}</span><select class="sel" data-esfield="${esc(t.id)}" data-k="${f.key}"><option value="">הלקוח ימלא</option>${keys.map(([k, n]) => `<option value="${k}" ${fmap[f.key] === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`).join('') : '<small>אין בתבנית שדות למילוי מראש</small>'}</div>` : '<small>טוען שדות...</small>') : ''}
      <button class="btn sm brand" data-x="essave" data-t="${esc(t.id)}">שמור וחבר</button></div>`;
  }).join('');
  return `<div class="card es-admin"><div class="card-head"><div><h3>חיבור הסכמים ל-PowerDoc</h3><p class="sub">לכל הסכם בחרו את התבנית שלו ב-PowerDoc, ואיזה פרט מהכרטיס נכנס לכל שדה. שדה שלא משויך, הלקוח ממלא בעצמו.</p></div><button class="btn sm glass" data-x="esclose">סגור</button></div>${rows}</div>`;
}
function esFields(id) {
  if (!id || ES.fields[id]) return;
  ES.fields[id] = null;
  __LIVE.esCall({ action: 'fields', form_id: id }).then((r) => { ES.fields[id] = r.fields || []; }, (e) => { ES.fields[id] = []; toast(esErr(e)); }).finally(render);
}
function esOpenAdmin() {
  ES.edit = { sel: {}, fmap: {} }; render();
  Promise.all([__LIVE.esCall({ action: 'forms' }), __LIVE.esTemplates()]).then(([f, t]) => {
    ES.forms = f.forms || []; ES.tpls = t; t.forEach((x) => esFields(x.form_id));
  }, (e) => { ES.edit.err = esErr(e); }).finally(render);
}
function esGuess(tid, id) {
  const fl = ES.fields[id]; if (!fl) return;
  const m = ES.edit.fmap[tid] = ES.edit.fmap[tid] || {};
  fl.forEach((f) => { if (m[f.key]) return; const g = ES_GUESS.find(([re]) => re.test(f.name)); if (g) m[f.key] = g[1]; });
}
async function esSave(tid) {
  const E = ES.edit, cur_ = ES.tpls.find((x) => x.tpl === tid) || {}, form = E.sel[tid] ?? cur_.form_id ?? '';
  const f = ES.forms.find((x) => x.id === form);
  const fmap = Object.fromEntries(Object.entries(E.fmap[tid] || cur_.fmap || {}).filter(([, v]) => v));
  try {
    await __LIVE.esTemplateSet(tid, form, f ? f.name : '', fmap);
    if (form) await __LIVE.esCall({ action: 'hook', tpl: tid });
    ES.tpls = await __LIVE.esTemplates(); ES.linked = await __LIVE.esLinked();
    toast(form ? 'ההסכם חובר ל-PowerDoc' : 'החיבור הוסר');
  } catch (e) { toast(esErr(e)); }
  render();
}

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'ctTpl') esToggle();
  if (t.dataset && t.dataset.esform !== undefined) { const tid = t.dataset.esform; ES.edit.sel[tid] = t.value; ES.edit.fmap[tid] = {}; if (t.value) { if (ES.fields[t.value]) esGuess(tid, t.value); else { esFields(t.value); const iv = setInterval(() => { if (ES.fields[t.value]) { clearInterval(iv); esGuess(tid, t.value); render(); } }, 300); setTimeout(() => clearInterval(iv), 20000); } } render(); }
  if (t.dataset && t.dataset.esfield !== undefined) { const tid = t.dataset.esfield, cur_ = ES.tpls.find((x) => x.tpl === tid) || {}; ES.edit.fmap[tid] = ES.edit.fmap[tid] || { ...(cur_.fmap || {}) }; ES.edit.fmap[tid][t.dataset.k] = t.value; }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-x^="es"]'); if (!b) return;
  const x = b.dataset.x, l = b.dataset.id ? S.leads.find((y) => y.id === b.dataset.id) : null;
  e.stopImmediatePropagation();
  if (x === 'essend' && l) { const tid = document.getElementById('ctTpl').value; esSend(l, tid, (document.getElementById('esTo') || {}).value || 'WhatsApp'); }
  if (x === 'esresend' && l) { const c = (l.contracts || []).find((y) => y.id === b.dataset.cid); __LIVE.esCall({ action: 'resend', lead: l.id, cid: b.dataset.cid }).then((r) => { if (c && c.waErr) { delete c.waErr; save(); render(); } toast(`נשלח שוב ${r.target === 'Email' ? 'במייל' : r.target === 'WhatsApp' ? 'בוואטסאפ' : 'ב-SMS'}`); }, (er) => { if (c && er && er.info && /^wa_/.test(er.info.error || '')) { c.waErr = er.info.error; save(); render(); } toast(esErr(er)); }); }
  if (x === 'esfile' && l) { const w = window.open('', '_blank'); __LIVE.esCall({ action: 'file', lead: l.id, cid: b.dataset.cid }).then((r) => { if (w) w.location = r.url; else location.href = r.url; }, (er) => { if (w) w.close(); toast(esErr(er)); }); }
  if (x === 'esadmin') esOpenAdmin();
  if (x === 'esclose') { ES.edit = null; render(); }
  if (x === 'essave') esSave(b.dataset.t);
}, true);
// keep the open card's agreements fresh while the client signs
setInterval(() => { if (cur() !== 'client' || cTab !== 'contracts') return; const l = S.leads.find((y) => location.hash.includes(y.id)); if (l) esSync(l); }, 30000);
