/* ---- live: "גבייה מקבלן" inside "יתרות לגבייה" (Orel 2026-12-01: "תוסיף בגביה גם - גביה מקבלן. צריך לעשות את זה מפורט")
   The fee My Side collects from the developer on a יד 1 deal, separate from the client's balance (0187).
   Orel's choice (decision card 1/12): every project is defined once (developer, % of the apartment price or a fixed amount,
   minimum, days after the contract until the developer pays, terms); in each deal the apartment price is typed and the fee is
   calculated, and a manual amount can override it. Rows open by themselves when a client is marked "נסגרה עסקה" with a יד 1
   deal; older Fireberry יד 1 purchases are added in one click. Payments from the developer are recorded here (no payment
   links, nothing is sent to the developer). Same people as the client side: Nona, managers, Tohar. Fireberry is not written. */
function dvS() { if (!DVST) DVST = { d: null, busy: false, err: '', at: 0, tab: 'open', open: null, edit: null, pedit: null, saving: false, proj: false, cand: false, dev: '' }; return DVST; }
var DVST = null;
var DV_ST = { wait: ['ממתין לחשבונית', 'w'], inv: ['חשבונית נשלחה', 'iv'], part: ['שולם חלקית', 'p'], late: ['באיחור', 'l'], paid: ['שולם ✓', 'ok'], nodata: ['חסר מחיר / הגדרת פרויקט', 'n'], cancelled: ['בוטל', 'x'] };
function dvLoad(force) {
  const D = dvS(); if (D.busy || (!force && D.d && Date.now() - D.at < 60000)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE.devList) { D.err = 'לא זמין'; return; }
  D.busy = true;
  __LIVE.devList().then((d) => { D.d = d || { items: [], projects: [], cands: [] }; D.err = ''; D.at = Date.now(); }, (e) => { D.err = String((e && e.message) || e); D.at = Date.now(); })
    .finally(() => { D.busy = false; if (cur() === 'collect') rerender(); });
}
function dvErr(e) { const m = String((e && e.message) || e || ''); toast(/forbidden|42501/.test(m) ? 'אין הרשאה לפעולה הזו' : /bad_amount/.test(m) ? 'סכום לא תקין' : /bad_date/.test(m) ? 'תאריך לא תקין' : /bad_name/.test(m) ? 'חסר שם' : /exists/.test(m) ? 'העסקה הזו כבר ברשימה' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'לא נשמר: ' + m.slice(0, 80)); }
function dvNum(v) { const n = Number(v); return v === null || v === undefined || v === '' || isNaN(n) ? '' : String(n); }
function dvHow(x) {
  if (x.how === 'manual') return 'סכום ידני';
  const p = (dvS().d.projects || []).find((q) => q.id === x.pid);
  if (x.how === 'fixed') return 'סכום קבוע לפרויקט';
  if (x.how === 'pct' && p) return `${Number(p.pct)}% ממחיר הדירה${p.min ? ` (מינימום ${colNis(p.min)})` : ''}`;
  return '';
}
function dvMissing(x) {
  if (x.st !== 'nodata') return '';
  const p = (dvS().d.projects || []).find((q) => q.id === x.pid);
  return !x.pid ? 'לבחור פרויקט' : !p || (p.kind === 'pct' ? !p.pct : !p.fixed) ? 'להגדיר עמלה לפרויקט' : !x.price ? 'לרשום מחיר דירה' : 'לבדוק';
}
function dvBadge(x) { const s = DV_ST[x.st] || [x.st, 'n']; return `<span class="dv-st dv-${s[1]}">${s[0]}</span>${x.late && x.st !== 'late' ? '<span class="dv-st dv-l">באיחור</span>' : ''}`; }
function dvFeeForm(x) {
  const D = dvS(), P = (D.d.projects || []).filter((p) => p.active || p.id === (x && x.pid)), v = (k) => esc(x && x[k] != null ? String(x[k]) : '');
  return `<div class="col-form dv-form" data-dvform="${x ? x.id : 'new'}">
    ${x ? '' : `<label class="col-note">שם הלקוח<input type="text" maxlength="80" data-dvf="name" placeholder="שם מלא"></label>`}
    <label>פרויקט<select data-dvf="pid"><option value="">בחירה…</option>${P.map((p) => `<option value="${p.id}"${x && x.pid === p.id ? ' selected' : ''}>${esc(p.name)}${p.developer ? ' · ' + esc(p.developer) : ''}</option>`).join('')}</select></label>
    <label>איזו דירה<input type="text" maxlength="120" data-dvf="apt" value="${v('apt')}" placeholder="למשל: בניין B דירה 12, 4 חד׳"></label>
    <label>מחיר הדירה (₪)<input type="number" inputmode="decimal" min="1" step="1" data-dvf="price" value="${x ? dvNum(x.price) : ''}"></label>
    <label>עמלה ידנית לפני מע״מ (לא חובה)<input type="number" inputmode="decimal" min="1" step="0.01" data-dvf="amount" value="${x ? dvNum(x.manual) : ''}" placeholder="ריק = לפי הגדרת הפרויקט"></label>
    <label>תאריך חתימת חוזה<input type="date" data-dvf="signed" value="${v('signed')}"></label>
    <label>לתשלום עד (לא חובה)<input type="date" data-dvf="due" value="${v('due_manual')}" title="ריק = לפי מספר הימים שהוגדר לפרויקט"></label>
    <label>מספר חשבונית לקבלן<input type="text" maxlength="40" data-dvf="inv_no" value="${v('inv_no')}"></label>
    <label>תאריך החשבונית<input type="date" data-dvf="inv_on" value="${v('inv_on')}"></label>
    <label class="col-note">הערה<input type="text" maxlength="500" data-dvf="note" value="${v('note')}" placeholder="למשל: הקבלן משלם אחרי 15% מהתמורה"></label>
    <div class="col-fb"><button type="button" class="btn primary" data-dv="fsave" data-id="${x ? x.id : ''}"${D.saving ? ' disabled' : ''}>${ic('check')}שמירה</button><button type="button" class="btn" data-dv="close">ביטול</button>
      ${x ? `<button type="button" class="linkb dv-cancel" data-dv="fcancel" data-id="${x.id}" data-on="${x.st === 'cancelled' ? '0' : '1'}">${x.st === 'cancelled' ? 'החזרה לרשימה' : 'ביטול השורה (העסקה לא יצאה לפועל)'}</button>` : ''}</div>
  </div>`;
}
function dvPayForm(x) {
  const bal = Math.max(0, Number(x.bal) || 0);
  return `<div class="col-form" data-dvpay="${x.id}">
    <label>סכום שהתקבל מהקבלן (₪, כולל מע״מ)<input type="number" inputmode="decimal" min="1" step="0.01" data-dvp="amount" value="${bal || ''}"></label>
    <label>איך שולם<select data-dvp="method">${COL_M.map(([k, n]) => `<option value="${k}"${k === 'transfer' ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>תאריך התשלום<input type="date" data-dvp="on" value="${colToday()}" max="${colToday()}"></label>
    <label class="col-note">הערה (לא חובה)<input type="text" maxlength="300" data-dvp="note" placeholder="למשל: אסמכתא, תשלום 1 מתוך 2"></label>
    <div class="col-fb"><button type="button" class="btn primary" data-dv="psave" data-id="${x.id}"${dvS().saving ? ' disabled' : ''}>${ic('check')}שמירת התשלום</button><button type="button" class="btn" data-dv="close">ביטול</button></div>
  </div>`;
}
function dvRow(x) {
  const D = dvS(), total = Number(x.total) || 0, paid = Number(x.paid) || 0, bal = x.bal == null ? null : Number(x.bal), pct = total ? Math.min(100, Math.round(paid / total * 100)) : 0;
  const pays = (x.pays || []).map((p) => `<li><b>${colNis(p.amount)}</b> · ${esc((COL_M.find((m) => m[0] === p.method) || [0, p.method])[1])} · ${esc(colDay(p.on))}${p.note ? ' · ' + esc(p.note) : ''}${p.by ? ` <small>(${esc(p.by)})</small>` : ''}
      <button type="button" class="linkb" data-dv="pvoid" data-id="${p.id}" title="ביטול התשלום הזה (נשמר ביומן)">ביטול</button></li>`).join('');
  const miss = dvMissing(x), how = dvHow(x);
  const facts = [
    ['פרויקט', x.project ? esc(x.project) : '<em>לא נבחר</em>'], ['קבלן', x.developer ? esc(x.developer) : '<em>לא הוגדר</em>'],
    ['דירה', x.apt ? esc(x.apt) : '—'], ['מחיר דירה', x.price ? colNis(x.price) : '—'],
    ['חוזה נחתם', esc(colDay(x.signed))], ['לתשלום עד', x.due ? `<span class="${x.late ? 'dv-late' : ''}">${esc(colDay(x.due))}</span>` : '—'],
    ['חשבונית', x.inv_no || x.inv_on ? `${x.inv_no ? 'מס׳ ' + esc(x.inv_no) : 'הופקה'}${x.inv_on ? ' · ' + esc(colDay(x.inv_on)) : ''}` : '<em>עוד לא</em>'],
    ['סוגר', x.rep ? esc(x.rep) : '—']];
  return `<div class="card col-i dv-i${x.st === 'paid' ? ' done' : ''}${x.st === 'cancelled' ? ' dv-cx' : ''}" data-dvrow="${x.id}">
    <div class="col-top"><div><h3>${esc(x.name)} ${dvBadge(x)}</h3><small>${x.via === 'auto' ? 'נפתח אוטומטית בסגירת העסקה' : x.via === 'fb' ? 'עסקת יד 1 מ-Fireberry' : 'נוסף ידנית'}${x.by ? '' : ''}</small></div>
      <div class="col-bal"><span>${x.st === 'paid' ? 'נגבה מהקבלן ✓' : bal == null ? 'עמלה לגבייה' : 'יתרה לגבייה מהקבלן'}</span><b>${bal == null ? '—' : x.st === 'paid' ? colNis(paid) : colNis(Math.max(0, bal))}</b></div></div>
    <dl class="dv-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${x.fee != null ? `<div class="col-sum"><span>עמלה: <b>${colNis(x.fee)}</b> + מע״מ = <b>${colNis(total)}</b>${how ? ` <small>· ${esc(how)}</small>` : ''}</span><span>שולם: <b>${colNis(paid)}</b></span></div>
      <div class="col-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>`
      : `<div class="nudge dv-miss">כדי לחשב את העמלה: ${esc(miss)}</div>`}
    ${x.note ? `<p class="dv-note">${esc(x.note)}</p>` : ''}
    ${pays ? `<ul class="col-pays">${pays}</ul>` : ''}
    ${D.edit === x.id ? dvFeeForm(x) : D.open === x.id ? dvPayForm(x) : `<div class="col-fb">${x.st !== 'cancelled' && x.st !== 'paid' && x.fee != null ? `<button type="button" class="btn primary" data-dv="pay" data-id="${x.id}">${ic('plus')}רישום תשלום מהקבלן</button>` : ''}<button type="button" class="btn" data-dv="edit" data-id="${x.id}">✎ עריכת פרטים</button></div>`}
  </div>`;
}
function dvProjForm(p) {
  const v = (k) => esc(p && p[k] != null ? String(p[k]) : ''), kind = (p && p.kind) || 'pct';
  return `<div class="col-form dv-form" data-dvproj="${p ? p.id : 'new'}">
    <label>שם הפרויקט<input type="text" maxlength="80" data-dvj="name" value="${v('name')}"></label>
    <label>קבלן / יזם<input type="text" maxlength="80" data-dvj="developer" value="${v('developer')}" placeholder="שם החברה"></label>
    <label>איש קשר לגבייה<input type="text" maxlength="120" data-dvj="contact" value="${v('contact')}" placeholder="שם וטלפון"></label>
    <label>איך מחושבת העמלה<select data-dvj="kind"><option value="pct"${kind === 'pct' ? ' selected' : ''}>אחוז ממחיר הדירה</option><option value="fixed"${kind === 'fixed' ? ' selected' : ''}>סכום קבוע לעסקה</option></select></label>
    <label>אחוז (%)<input type="number" inputmode="decimal" min="0.1" max="20" step="0.01" data-dvj="pct" value="${p ? dvNum(p.pct) : ''}" placeholder="למשל 2"></label>
    <label>מינימום לעסקה (₪, לפני מע״מ)<input type="number" inputmode="decimal" min="0" step="1" data-dvj="min" value="${p ? dvNum(p.min) : ''}"></label>
    <label>סכום קבוע (₪, לפני מע״מ)<input type="number" inputmode="decimal" min="1" step="1" data-dvj="fixed" value="${p ? dvNum(p.fixed) : ''}"></label>
    <label>הקבלן משלם תוך (ימים מהחוזה)<input type="number" inputmode="numeric" min="0" max="1000" step="1" data-dvj="days" value="${p ? dvNum(p.days) : ''}"></label>
    <label class="col-note">תנאי ההסכם עם הקבלן<input type="text" maxlength="500" data-dvj="terms" value="${v('terms')}" placeholder="למשל: משולם אחרי העברת 15% מהתמורה, נגד חשבונית"></label>
    <div class="col-fb"><button type="button" class="btn primary" data-dv="jsave" data-id="${p ? p.id : ''}"${dvS().saving ? ' disabled' : ''}>${ic('check')}שמירת הפרויקט</button><button type="button" class="btn" data-dv="close">ביטול</button>
      ${p ? `<button type="button" class="linkb" data-dv="jact" data-id="${p.id}">${p.active ? 'הסתרה מהרשימה' : 'החזרה לרשימה'}</button>` : ''}</div>
  </div>`;
}
function dvProjects() {
  const D = dvS(), P = D.d.projects || [];
  const rows = P.map((p) => D.pedit === p.id ? dvProjForm(p) : `<div class="dv-pr${p.active ? '' : ' off'}"><div><b>${esc(p.name)}</b>${p.developer ? ' · ' + esc(p.developer) : ' · <em>קבלן לא הוגדר</em>'}
      <small>${p.kind === 'fixed' ? (p.fixed ? colNis(p.fixed) + ' לעסקה' : '<em>סכום לא הוגדר</em>') : p.pct ? `${Number(p.pct)}% ממחיר הדירה${p.min ? ` · מינימום ${colNis(p.min)}` : ''}` : '<em>אחוז לא הוגדר</em>'}${p.days != null ? ` · תוך ${p.days} ימים` : ''}${p.n ? ` · ${p.n === 1 ? 'עסקה אחת' : p.n + ' עסקאות'}` : ''}${p.fb ? ' · מ-Fireberry' : ''}</small>
      ${p.terms ? `<small>${esc(p.terms)}</small>` : ''}${p.contact ? `<small>איש קשר: ${esc(p.contact)}</small>` : ''}</div>
      <button type="button" class="btn" data-dv="jedit" data-id="${p.id}">✎ עריכה</button></div>`).join('');
  return `<div class="card dv-box"><button type="button" class="dv-fold" data-dv="fold" data-k="proj" aria-expanded="${D.proj}"><b>הגדרות פרויקטים וקבלנים</b><small>${P.filter((p) => p.active).length} פרויקטים · ההסכם עם כל קבלן נרשם פעם אחת</small><span>${D.proj ? '▲' : '▼'}</span></button>
    ${D.proj ? `<div class="dv-prs">${rows}${D.pedit === 'new' ? dvProjForm(null) : `<button type="button" class="btn" data-dv="jnew">${ic('plus')}פרויקט חדש</button>`}</div>` : ''}</div>`;
}
function dvCands() {
  const D = dvS(), C = D.d.cands || [];
  if (!C.length && D.edit !== 'new') return `<div class="col-fb"><button type="button" class="btn" data-dv="new">${ic('plus')}הוספת עסקה ידנית</button></div>`;
  return `<div class="card dv-box"><button type="button" class="dv-fold" data-dv="fold" data-k="cand" aria-expanded="${D.cand}"><b>עסקאות יד 1 מ-Fireberry שעוד לא בגבייה</b><small>${C.length === 1 ? 'עסקה אחת שנרכשה' : C.length + ' עסקאות שנרכשו'} · לחיצה אחת מוסיפה לרשימה</small><span>${D.cand ? '▲' : '▼'}</span></button>
    ${D.cand ? `<div class="dv-cands">${C.map((c) => `<div class="dv-pr"><div><b>${esc(c.name)}</b><small>${c.project ? esc(c.project) : 'בלי פרויקט'} · נרכש ${esc(colDay(c.on))}</small></div><button type="button" class="btn" data-dv="cadd" data-fbdeal="${esc(c.deal)}">${ic('plus')}הוספה לגבייה</button></div>`).join('')}</div>` : ''}
    <div class="col-fb">${D.edit === 'new' ? '' : `<button type="button" class="btn" data-dv="new">${ic('plus')}הוספת עסקה ידנית</button>`}</div>
    ${D.edit === 'new' ? dvFeeForm(null) : ''}</div>`;
}
function vDevCollect() {
  const D = dvS(); if (!D.d && !D.err) dvLoad();
  if (D.err && !D.d) return `<div class="nudge">הרשימה לא נטענה (${esc(/forbidden|42501/.test(D.err) ? 'אין הרשאה' : D.err)}).</div>`;
  if (!D.d) return '<div class="more-note">טוען את הגבייה מקבלנים…</div>';
  const all = D.d.items || [], live = all.filter((x) => x.st !== 'cancelled');
  const open = live.filter((x) => x.st !== 'paid'), done = live.filter((x) => x.st === 'paid'), cx = all.filter((x) => x.st === 'cancelled');
  const ym = colToday().slice(0, 7), month = live.reduce((s, x) => s + (x.pays || []).filter((p) => String(p.on || '').slice(0, 7) === ym).reduce((a, p) => a + Number(p.amount || 0), 0), 0);
  const late = open.filter((x) => x.late), miss = open.filter((x) => x.st === 'nodata');
  // per developer: what is still open
  const by = {}; open.forEach((x) => { const k = x.developer || (x.project ? x.project + ' (קבלן לא הוגדר)' : 'בלי פרויקט'); const o = by[k] || (by[k] = { n: 0, s: 0, late: 0 }); o.n++; o.s += Math.max(0, Number(x.bal) || 0); if (x.late) o.late++; });
  const devs = Object.entries(by).sort((a, b) => b[1].s - a[1].s);
  let list = D.tab === 'done' ? done : D.tab === 'cx' ? cx : open;
  if (D.dev) list = list.filter((x) => (x.developer || (x.project ? x.project + ' (קבלן לא הוגדר)' : 'בלי פרויקט')) === D.dev);
  return `<div class="grid g-4 stagger col-k">
      ${kKpi(colNis(open.reduce((s, x) => s + Math.max(0, Number(x.bal) || 0), 0)), 'פתוח לגבייה מקבלנים (כולל מע״מ)')}
      ${kKpi(open.length, 'עסקאות שמחכות לתשלום מקבלן')}
      ${kKpi(late.length ? `${late.length} · ${colNis(late.reduce((s, x) => s + Math.max(0, Number(x.bal) || 0), 0))}` : '0', 'באיחור')}
      ${kKpi(colNis(month), 'נגבה מקבלנים החודש')}</div>
    ${miss.length ? `<div class="nudge">${miss.length === 1 ? 'עסקה אחת' : miss.length + ' עסקאות'} בלי סכום: חסר פרויקט, הגדרת עמלה לפרויקט או מחיר דירה. ✎ עריכת פרטים בכל שורה, או הגדרות פרויקטים למטה.</div>` : ''}
    ${devs.length ? `<div class="dv-devs">${devs.map(([k, o]) => `<button type="button" class="dv-dev${D.dev === k ? ' on' : ''}" data-dv="dev" data-k="${esc(k)}"><b>${esc(k)}</b><span>${o.s ? colNis(o.s) : 'סכום חסר'} · ${o.n === 1 ? 'עסקה אחת' : o.n + ' עסקאות'}${o.late ? ` · <i>${o.late} באיחור</i>` : ''}</span></button>`).join('')}${D.dev ? '<button type="button" class="linkb" data-dv="dev" data-k="">כל הקבלנים</button>' : ''}</div>` : ''}
    <div class="seg col-tabs">${[['open', `לגבות (${open.length})`], ['done', `נגבה במלואו (${done.length})`], ['cx', `בוטל (${cx.length})`]].map(([k, n]) => `<button type="button" class="${D.tab === k ? 'on' : ''}" data-dv="tab" data-k="${k}">${n}</button>`).join('')}</div>
    <div class="col-l">${list.map(dvRow).join('') || `<div class="more-note">${D.tab === 'done' ? 'עוד אין עסקאות שהקבלן שילם במלואן.' : D.tab === 'cx' ? 'אין שורות שבוטלו.' : 'אין כרגע גבייה פתוחה מקבלנים ✓'}</div>`}</div>
    ${dvCands()}
    ${dvProjects()}`;
}
document.addEventListener('click', async (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-dv]'); if (!b) return;
  const D = dvS(), a = b.dataset.dv, id = b.dataset.id ? Number(b.dataset.id) : null;
  if (a === 'tab') { D.tab = b.dataset.k; D.open = D.edit = null; rerender(); return; }
  if (a === 'dev') { D.dev = D.dev === b.dataset.k ? '' : b.dataset.k; rerender(); return; }
  if (a === 'fold') { D[b.dataset.k] = !D[b.dataset.k]; rerender(); return; }
  if (a === 'pay') { D.open = id; D.edit = null; rerender(); const f = document.querySelector(`[data-dvpay="${id}"] [data-dvp="amount"]`); if (f) f.focus(); return; }
  if (a === 'edit') { D.edit = id; D.open = null; rerender(); return; }
  if (a === 'new') { D.edit = 'new'; D.open = null; D.cand = true; rerender(); return; }
  if (a === 'jedit') { D.pedit = id; rerender(); return; }
  if (a === 'jnew') { D.pedit = 'new'; rerender(); return; }
  if (a === 'close') { D.open = D.edit = D.pedit = null; rerender(); return; }
  if (D.saving) return;
  const run = async (fn, ok) => { D.saving = true; b.disabled = true; try { await fn(); if (ok) toast(ok); D.open = D.edit = D.pedit = null; dvLoad(true); } catch (er) { dvErr(er); } finally { D.saving = false; rerender(); } };
  if (a === 'fsave') {
    const f = b.closest('[data-dvform]'); if (!f) return; const v = (k) => ((f.querySelector(`[data-dvf="${k}"]`) || {}).value || '').trim();
    const p = { pid: v('pid'), apt: v('apt'), price: v('price'), amount: v('amount'), signed: v('signed'), due: v('due'), inv_no: v('inv_no'), inv_on: v('inv_on'), note: v('note') };
    if (id) p.id = id; else { p.name = v('name'); if (!p.name) { toast('כתבו את שם הלקוח'); return; } }
    await run(() => __LIVE.devFeeSave(p), 'נשמר ✓'); return;
  }
  if (a === 'cadd') { await run(() => __LIVE.devFeeSave({ deal: b.dataset.fbdeal }), 'נוסף לגבייה מקבלן ✓'); return; }
  if (a === 'fcancel') {
    const on = b.dataset.on === '1'; if (on && !confirm('לבטל את שורת הגבייה הזו? (אפשר להחזיר אחר כך)')) return;
    await run(() => __LIVE.devFeeCancel(id, on), on ? 'השורה בוטלה' : 'הוחזר לרשימה'); return;
  }
  if (a === 'psave') {
    const f = b.closest('[data-dvpay]'); if (!f) return; const v = (k) => (f.querySelector(`[data-dvp="${k}"]`) || {}).value || '';
    const amt = Math.round(parseFloat(v('amount')) * 100) / 100; if (!(amt > 0)) { toast('כתבו את הסכום שהתקבל'); return; }
    const x = (D.d.items || []).find((i) => i.id === id);
    if (x && x.bal != null && amt > Number(x.bal) + 0.5 && !confirm(`הסכום (${colNis(amt)}) גבוה מהיתרה (${colNis(x.bal)}). לשמור בכל זאת?`)) return;
    await run(() => __LIVE.devPay(id, amt, v('method'), v('on') || colToday(), v('note')), 'התשלום נשמר ✓'); return;
  }
  if (a === 'pvoid') { if (!confirm('לבטל את התשלום הזה? (הביטול נשמר ביומן)')) return; await run(() => __LIVE.devVoid(id), 'התשלום בוטל'); return; }
  if (a === 'jsave') {
    const f = b.closest('[data-dvproj]'); if (!f) return; const v = (k) => ((f.querySelector(`[data-dvj="${k}"]`) || {}).value || '').trim();
    const p = { name: v('name'), developer: v('developer'), contact: v('contact'), kind: v('kind'), pct: v('pct'), min: v('min'), fixed: v('fixed'), days: v('days'), terms: v('terms') };
    if (!p.name) { toast('כתבו את שם הפרויקט'); return; }
    if (p.kind === 'pct' && p.pct && !(Number(p.pct) > 0 && Number(p.pct) <= 20)) { toast('אחוז בין 0.1 ל-20'); return; }
    if (id) p.id = id;
    await run(() => __LIVE.devProjSave(p), 'הפרויקט נשמר ✓'); return;
  }
  if (a === 'jact') { const p = (D.d.projects || []).find((q) => q.id === id); if (!p) return;
    await run(() => __LIVE.devProjSave({ id: p.id, name: p.name, developer: p.developer, contact: p.contact, kind: p.kind, pct: dvNum(p.pct), min: dvNum(p.min), fixed: dvNum(p.fixed), days: dvNum(p.days), terms: p.terms, active: !p.active }), p.active ? 'הוסתר' : 'הוחזר'); return; }
});
