/* ---- live: "יתרות לגבייה" (Orel 2026-11-30: Nona's account is ONLY for collecting money; she is the bookkeeper)
   Nona = persona 'nona', app role 'collect' (0162). Her whole menu is this one screen: every closed deal (support agreement /
   apartment contract, deal_alerts from 0043 / 0161) with the amount from the client card + VAT, what was paid so far and
   the balance. She records each payment that came in (amount, how, date, note) and can cancel a wrong one.
   Payment is always taken in person with the client (Orel 27/11): no payment links, nothing is sent to the client.
   She never opens a client card, a lead list or search (lead_find / lead_view refuse 'collect'). Managers + Tohar see the
   same screen. Fireberry is never touched. */
var COLST = null;
function colS() { if (!COLST) COLST = { d: null, busy: false, err: '', at: 0, tab: 'open', open: null, saving: false }; return COLST; }
var COL_M = [['transfer', 'העברה בנקאית'], ['credit', 'אשראי'], ['check', 'צ׳ק'], ['cash', 'מזומן'], ['other', 'אחר']];
function colIsMe() { return !!(ME && ME.role === 'collect'); }
function colNis(v) { const n = Number(v || 0); return '₪' + n.toLocaleString('he-IL', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
function colDay(t) { if (!t) return '—'; const d = new Date(t); return isNaN(d) ? '—' : d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: '2-digit' }); }
function colToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }
function colLoad(force) {
  const C = colS(); if (C.busy || (!force && C.d && Date.now() - C.at < 60000)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE.collectList) { C.err = 'לא זמין'; return; }
  C.busy = true;
  __LIVE.collectList().then((d) => { C.d = d || { items: [] }; C.err = ''; C.at = Date.now(); }, (e) => { C.err = String((e && e.message) || e); C.at = Date.now(); })
    .finally(() => { C.busy = false; if (cur() === 'collect') rerender(); });
}
function colErr(e) { const m = String((e && e.message) || e || ''); toast(/forbidden|42501/.test(m) ? 'אין הרשאה לפעולה הזו' : /bad_amount/.test(m) ? 'סכום לא תקין' : /bad_date/.test(m) ? 'תאריך לא תקין' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'לא נשמר: ' + m.slice(0, 80)); }
function colForm(x) {
  const bal = Math.max(0, Number(x.bal) || 0);
  return `<div class="col-form" data-colform="${x.id}">
    <label>סכום שהתקבל (₪, כולל מע״מ)<input type="number" inputmode="decimal" min="1" step="0.01" data-cf="amount" value="${bal ? bal : ''}"></label>
    <label>איך שולם<select data-cf="method">${COL_M.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
    <label>תאריך התשלום<input type="date" data-cf="on" value="${colToday()}" max="${colToday()}"></label>
    <label class="col-note">הערה (לא חובה)<input type="text" maxlength="300" data-cf="note" placeholder="למשל: מספר צ׳ק, תשלום 1 מתוך 3"></label>
    <div class="col-fb"><button type="button" class="btn primary" data-col="save" data-id="${x.id}"${colS().saving ? ' disabled' : ''}>${ic('check')}שמירת התשלום</button><button type="button" class="btn" data-col="close">ביטול</button></div>
  </div>`;
}
function colRow(x) {
  const C = colS(), total = Number(x.total) || 0, paid = Number(x.paid) || 0, bal = Number(x.bal) || 0, pct = total ? Math.min(100, Math.round(paid / total * 100)) : 0;
  const pays = (x.pays || []).map((p) => `<li><b>${colNis(p.amount)}</b> · ${esc((COL_M.find((m) => m[0] === p.method) || [0, p.method])[1])} · ${esc(colDay(p.on))}${p.note ? ' · ' + esc(p.note) : ''}${p.by ? ` <small>(${esc(p.by)})</small>` : ''}
      <button type="button" class="linkb" data-col="void" data-id="${p.id}" title="ביטול התשלום הזה (נשמר ביומן)">ביטול</button></li>`).join('');
  return `<div class="card col-i${bal <= 0 ? ' done' : ''}">
    <div class="col-top"><div><h3>${esc(x.name)}</h3><small>${x.kind === 'agr' ? 'הסכם ליווי' : 'עסקה (חוזה דירה)'} · נסגר ${esc(colDay(x.at))}${x.rep ? ' · ' + esc(x.rep) : ''}${x.phone ? ` · <a href="tel:${esc(x.phone)}" dir="ltr">${esc(x.phone)}</a>` : ''}</small>
      <small>ת.ז: ${x.idn ? esc(x.idn) : '<em>חסרה בכרטיס</em>'}${x.inv ? ' · הופקה חשבונית ✓' : ''}</small></div>
      <div class="col-bal"><span>${bal > 0 ? 'יתרה לגבייה' : 'נגבה במלואו ✓'}</span><b>${bal > 0 ? colNis(bal) : colNis(paid)}</b></div></div>
    <div class="col-sum"><span>לגבייה: <b>${colNis(x.amount)}</b> + מע״מ = <b>${colNis(total)}</b></span><span>שולם: <b>${colNis(paid)}</b></span></div>
    <div class="col-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    ${pays ? `<ul class="col-pays">${pays}</ul>` : ''}
    ${C.open === x.id ? colForm(x) : bal > 0 ? `<div class="col-fb"><button type="button" class="btn primary" data-col="add" data-id="${x.id}">${ic('plus')}רישום תשלום שהתקבל</button></div>` : ''}
  </div>`;
}
function vCollect() {
  // Nona: the top bar keeps only the bell, display and refresh (no client search, meeting mode, AI or Fireberry chip)
  if (document.body) document.body.classList.toggle('col-only', colIsMe());
  const C = colS(); if (!C.d && !C.err) colLoad();
  const h = new Date().getHours(), hi = h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : 'ערב טוב', first = ME ? String(ME.name || '').split(' ')[0] : '';
  const head = `<div class="head fade-in"><div><h1>${colIsMe() ? `${hi} ${esc(first)} 👋` : 'יתרות לגבייה'}</h1><p>${C.side === 'dev' ? 'העמלות מהקבלנים על עסקאות יד 1: לכל עסקה פרויקט, קבלן, סכום, עד מתי ומה כבר שולם. בנפרד מהיתרה של הלקוח.' : 'כל עסקה שנסגרה, כמה צריך לגבות לפי המוצרים בכרטיס הלקוח, כמה כבר שולם ומה נשאר. התשלום נעשה תמיד יחד עם הלקוח, בלי קישורי תשלום.'}</p></div>
    <div class="acts"><button type="button" class="btn" data-col="reload">${ic('log')}רענון</button></div></div>
    <div class="seg col-side" role="tablist" aria-label="גבייה מול">${[['client', 'גבייה מלקוחות'], ['dev', 'גבייה מקבלנים']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${(C.side || 'client') === k}" class="${(C.side || 'client') === k ? 'on' : ''}" data-col="side" data-k="${k}">${n}</button>`).join('')}</div>`;
  // 0187 "גבייה מקבלן" (Orel 1/12): fees from the developer, a separate list (dev-collect.js)
  if (C.side === 'dev' && typeof vDevCollect === 'function') return head + vDevCollect();
  if (C.err && !C.d) return head + `<div class="nudge">הרשימה לא נטענה (${esc(/forbidden|42501/.test(C.err) ? 'אין הרשאה' : C.err)}).</div>`;
  if (!C.d) return head + '<div class="more-note">טוען את היתרות לגבייה…</div>';
  const items = C.d.items || [], open = items.filter((x) => Number(x.bal) > 0), done = items.filter((x) => Number(x.bal) <= 0);
  const ym = colToday().slice(0, 7), month = items.reduce((s, x) => s + (x.pays || []).filter((p) => String(p.on || '').slice(0, 7) === ym).reduce((a, p) => a + Number(p.amount || 0), 0), 0);
  const list = C.tab === 'done' ? done : open;
  return head + `<div class="grid g-3 stagger col-k">
      ${kKpi(colNis(open.reduce((s, x) => s + Number(x.bal || 0), 0)), 'סה״כ יתרות פתוחות (כולל מע״מ)')}
      ${kKpi(open.length, 'לקוחות שמחכים לגבייה')}
      ${kKpi(colNis(month), 'נגבה החודש')}</div>
    <div class="seg col-tabs">${[['open', `לגבות (${open.length})`], ['done', `נגבה במלואו (${done.length})`]].map(([k, n]) => `<button type="button" class="${C.tab === k ? 'on' : ''}" data-col="tab" data-k="${k}">${n}</button>`).join('')}</div>
    <div class="col-l">${list.map(colRow).join('') || `<div class="more-note">${C.tab === 'done' ? 'עוד אין עסקאות שנגבו במלואן.' : 'אין כרגע יתרות לגבייה ✓'}</div>`}</div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-col]'); if (!b) return;
  const C = colS(), a = b.dataset.col;
  if (a === 'tab') { C.tab = b.dataset.k; C.open = null; rerender(); return; }
  if (a === 'side') { C.side = b.dataset.k; C.open = null; rerender(); return; }
  if (a === 'reload') { if (C.side === 'dev' && typeof dvLoad === 'function') dvLoad(true); else colLoad(true); toast('מרענן…'); return; }
  if (a === 'add') { C.open = Number(b.dataset.id); rerender(); const f = document.querySelector(`[data-colform="${C.open}"] [data-cf="amount"]`); if (f) f.focus(); return; }
  if (a === 'close') { C.open = null; rerender(); return; }
  if (a === 'save') {
    if (C.saving) return;
    const f = document.querySelector(`[data-colform="${b.dataset.id}"]`); if (!f) return;
    const v = (k) => (f.querySelector(`[data-cf="${k}"]`) || {}).value || '';
    const amt = Math.round(parseFloat(v('amount')) * 100) / 100;
    if (!(amt > 0)) { toast('כתבו את הסכום שהתקבל'); return; }
    const x = (C.d.items || []).find((i) => i.id === Number(b.dataset.id));
    if (x && amt > Number(x.bal) + 0.5 && !confirm(`הסכום (${colNis(amt)}) גבוה מהיתרה (${colNis(x.bal)}). לשמור בכל זאת?`)) return;
    C.saving = true; b.disabled = true;
    try { await __LIVE.collectPay(Number(b.dataset.id), amt, v('method'), v('on') || colToday(), v('note')); C.open = null; toast('התשלום נשמר ✓'); colLoad(true); }
    catch (er) { colErr(er); }
    finally { C.saving = false; rerender(); }
    return;
  }
  if (a === 'void') {
    if (!confirm('לבטל את התשלום הזה? (הביטול נשמר ביומן)')) return;
    try { await __LIVE.collectVoid(Number(b.dataset.id)); toast('התשלום בוטל'); colLoad(true); } catch (er) { colErr(er); }
  }
});
