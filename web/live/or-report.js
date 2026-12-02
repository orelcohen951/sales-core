/* ---- live: "דוח לאור" (screen id 'weekly'), managers only. Orel 2026-11-17: the old weekly report mixed real counts with demo
   text (simulated team events, demo planning history, invented "next week" focus). This screen shows only real numbers:
   - Fireberry (company_dash RPC, the same definitions and data as the dashboard tiles, "לוח בקרה ויעדים" and "נתונים"):
     leads = clients created in the period that have a status; meetings set = "פגישת אפיון ראשונית" created (booked) in the period;
     meetings held = type-301 meetings whose date is in the period, status הגיע וחתם / פולואפ / הגיע ולא חתם;
     support agreements = deals יד 1 / יד 2 created in the period whose linked meeting is "הגיע וחתם";
     apartments bought = deals יד 1 + יד 2 by purchase date, not dropped;
     revenue before VAT = agreements x 5,770 + apartments x 24,000 (Orel 2026-11-17, CD_PRICE in company-dash.js).
   - Voice Center (vc_metrics RPC, same as "מדדי צוות" > "כל המוקד"): talk = seconds of answered calls of the 4 team lines
     (Tamara, Shon, Snir, Mor; calls matched by agent code). Unmapped lines (רוין, office, IVR) are left out.
     Average talk per day = total talk / days on which the team had calls. Voice Center data starts 1.11.26.
   Period: day / week (Sunday to Saturday) / month, any period since 1.5.26; compared with the same days of the period before. */
var ORR = { kind: 'week', key: '', data: null, vc: null, vcErr: '', loading: false, err: '', at: 0, timer: null };
var OR_VC_FROM = '2026-11-01';
function orLoad() {
  if (ORR.loading) return; ORR.loading = true; ORR.err = '';
  __LIVE.companyDash().then((d) => {
    ORR.data = d; ORR.at = Date.now(); if (typeof CD !== 'undefined' && CD) { CD.data = d; CD.at = ORR.at; }
    return __LIVE.vcMetrics('2026-05-01', d.today).then((v) => { ORR.vc = v; ORR.vcErr = ''; }, (e) => { ORR.vc = null; ORR.vcErr = String(e && e.message || e); });
  }, (e) => { ORR.err = String(e && e.message || e); })
    .finally(() => { ORR.loading = false; if (cur() === 'weekly') render(); });
}
function orDM(s) { return +s.slice(8, 10) + '.' + +s.slice(5, 7); }
function orDay(s) { return ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][cdD(s).getUTCDay()]; }
// the periods the picker offers, newest first: [key, from, to (full end), label]
function orPeriods(kind, today) {
  const o = [], from = '2026-05-01';
  if (kind === 'day') {
    for (let d = today, i = 0; d >= from && i < 60; d = cdAdd(d, -1), i++)
      o.push([d, d, d, (i === 0 ? 'היום' : i === 1 ? 'אתמול' : 'יום ' + orDay(d)) + ' ' + orDM(d)]);
  } else if (kind === 'week') {
    let ws = cdAdd(today, -cdD(today).getUTCDay());
    for (let i = 0; ws >= cdAdd(from, -6); ws = cdAdd(ws, -7), i++)
      o.push([ws, ws, cdAdd(ws, 6), (i === 0 ? 'השבוע · ' : i === 1 ? 'שבוע שעבר · ' : '') + orDM(ws) + ' עד ' + orDM(cdAdd(ws, 6))]);
  } else {
    for (let ym = today.slice(0, 7), i = 0; ym >= from.slice(0, 7); i++) {
      o.push([ym + '-01', ym + '-01', ym + '-' + String(cdDim(ym)).padStart(2, '0'), cdMonName(ym) + ' ' + ym.slice(0, 4) + (i === 0 ? ' (החודש)' : '')]);
      const [y, m] = ym.split('-').map(Number); ym = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    }
  }
  return o;
}
// selected period + the comparison period (the period before, same number of days when this one is not over yet)
function orRange(D) {
  const P = orPeriods(ORR.kind, D.today), p = P.find((x) => x[0] === ORR.key) || P[0], [, a, endFull, label] = p;
  const b = endFull > D.today ? D.today : endFull, n = Math.round((cdD(b) - cdD(a)) / 864e5) + 1, partial = b < endFull;
  let pa, pb;
  if (ORR.kind === 'day') { pa = pb = cdAdd(a, -1); }
  else if (ORR.kind === 'week') { pa = cdAdd(a, -7); pb = cdAdd(pa, n - 1); }
  else { const [y, m] = a.slice(0, 7).split('-').map(Number), ym = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    pa = ym + '-01'; pb = ym + '-' + String(partial ? Math.min(n, cdDim(ym)) : cdDim(ym)).padStart(2, '0'); }
  return { P, key: p[0], a, b, label, partial, n, pa, pb };
}
function orSum(D, k, a, b) { const x = (D.days && D.days[k]) || {}; let n = 0; for (const d in x) if (d >= a && d <= b) n += x[d]; return n; }
function orCounts(D, a, b) {
  const c = { leads: orSum(D, 'leads', a, b), set: orSum(D, 'm_set', a, b), held: orSum(D, 'm_held', a, b), agr: orSum(D, 'agr', a, b),
    y1: orSum(D, 'y1all', a, b), y2: orSum(D, 'y2all', a, b), fp: orSum(D, 'fp', a, b) };
  c.deals = c.y1 + c.y2; c.rev = c.agr * CD_PRICE.agr + c.deals * CD_PRICE.deal;
  return c;
}
// Voice Center talk time of the team lines in [a, b]; null = no Voice Center data for this period (before 1.11.26)
// Orel 2026-11-17 (18:11): the call-center average counts all four team lines (Tamara, Shon, Mor, Snir). To leave someone out, add their persona here.
var OR_NOT_CENTER = [];
function orTalk(a, b) {
  if (!Array.isArray(ORR.vc) || b < OR_VC_FROM) return null;
  const rows = ORR.vc.filter((r) => kVcIn('all', r.who) && r.day >= a && r.day <= b);
  const people = K_PEOPLE.map(([id, nm]) => { const rs = rows.filter((r) => kVcIn(id, r.who)), dd = new Set(rs.filter((r) => +r.dials || +r.incoming || +r.talk).map((r) => r.day)).size;
    const s = (k) => rs.reduce((t, r) => t + (+r[k] || 0), 0); return { id, nm, out: OR_NOT_CENTER.includes(id), talk: s('talk'), days: dd, dials: s('dials'), ans: s('answered'), inc: s('incoming') }; }).filter((p) => p.dials || p.inc || p.talk);
  // Orel 2026-11-17 "ממוצע מוקדי": the headline is the average per agent per day = call-center talk / agent-days with calls
  const C = people.filter((x) => !x.out), S = (k) => C.reduce((t, x) => t + x[k], 0);
  const days = new Set(rows.filter((r) => !OR_NOT_CENTER.includes(r.who) && (+r.dials || +r.incoming || +r.talk)).map((r) => r.day)).size;
  const talk = S('talk'), ad = S('days'), ans = S('ans');
  return { n: days, talk, ad, agents: C.length, perDay: ad ? talk / ad : 0, dials: S('dials'), ans, perCall: ans ? talk / ans : 0, inc: S('inc'), people, partialVc: a < OR_VC_FROM };
}
function orDur(sec) { const m = Math.round((sec || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳` : `${m} דק׳`; }
function orChg(x, y, money) {
  if (y == null || x == null) return '';
  const d = x - y; if (!d) return `<span class="chip">כמו בתקופה הקודמת</span>`;
  return `<span class="chip ${d > 0 ? 'ok' : 'late'}">${d > 0 ? '▲' : '▼'} ${money ? fmt(Math.abs(d)) : cdFmt(Math.abs(d))} מהתקופה הקודמת</span>`;
}
function orTile(val, label, hint, chg) { return `<div class="card kpi">${chg || ''}<div class="val">${val}</div><div class="lbl">${label}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`; }
// meetings per coordinator (booked in the period) and outcome of meetings dated in the period, from the same type-301 meetings
function orMeet(D, a, b) {
  const by = {}, out = { 9: 0, 8: 0, 10: 0, 2: 0, 3: 0, other: 0 };
  (D.mp || []).forEach(([dc, ds, st, , coord]) => {
    if (dc && dc >= a && dc <= b) { const k = coord || ''; by[k] = (by[k] || 0) + 1; }
    if (ds && ds >= a && ds <= b) { if (st in out) out[st]++; else out.other++; }
  });
  return { by: Object.entries(by).sort((x, y) => y[1] - x[1]), out };
}
function orText(R, c, T) {
  const L = [`דוח My Side לאור · ${R.label}${R.partial ? ` (עד ${orDM(R.b)})` : ''}`,
    `• לידים שנכנסו: ${c.leads}`,
    `• פגישות שנקבעו: ${c.set}`,
    `• פגישות שהתקיימו: ${c.held}`,
    `• זמן שיחה ממוצע מוקד (לנציג ליום): ${T && T.ad ? orDur(T.perDay) : 'אין נתוני Voice Center לתקופה'}`,
    `• הסכמי ליווי שנסגרו: ${c.agr}`,
    `• דירות שנקנו: ${c.deals} (יד 1: ${c.y1}, יד 2: ${c.y2})`,
    `• הכנסות לפני מע״מ: ${fmt(c.rev)}`];
  return L.join('\n');
}
function vOrReport() {
  if (!ORR.data && !ORR.loading && !ORR.err) orLoad();
  clearInterval(ORR.timer); ORR.timer = setInterval(() => { if (cur() !== 'weekly') { clearInterval(ORR.timer); return; } if (document.querySelector('.k-row[open]')) return; orLoad(); }, 120000);
  const D = ORR.data;
  const kinds = [['day', 'יומי'], ['week', 'שבועי'], ['month', 'חודשי']];
  const head = (R) => `<div class="head fade-in no-print"><div><h1>דוח לאור</h1><p>נתוני אמת מפיירברי (מסונכרן כל 5 דקות) ומ-Voice Center${ORR.at ? ' · נטען ' + new Date(ORR.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : ''}</p></div>
    <div class="acts"><div class="seg" role="tablist">${kinds.map(([k, n]) => `<button type="button" data-or="kind" data-v="${k}" class="${k === ORR.kind ? 'on' : ''}">${n}</button>`).join('')}</div>
     ${R ? `<label class="ana-month on"><select data-or="key" aria-label="בחירת תקופה">${R.P.map((p) => `<option value="${p[0]}"${p[0] === R.key ? ' selected' : ''}>${esc(p[3])}</option>`).join('')}</select></label>` : ''}
     <button class="btn" data-or="reload">${ic('log')}רענון</button>${R ? `<button class="btn glass" data-or="copy">${ic('chat')}העתקה לוואטסאפ</button><button class="btn brand" data-or="pdf">${ic('copy')}הורדת PDF לאור</button>` : ''}</div></div>`;
  if (ORR.err) return head(null) + `<div class="nudge">הנתונים לא נטענו (${esc(ORR.err)}). רק מנהל עם אימות דו-שלבי רואה את המסך הזה.</div>`;
  if (!D) return head(null) + `<div class="more-note">טוען נתוני אמת מפיירברי ומ-Voice Center…</div>`;
  const R = orRange(D), c = orCounts(D, R.a, R.b), p = orCounts(D, R.pa, R.pb), T = orTalk(R.a, R.b), TP = orTalk(R.pa, R.pb), M = orMeet(D, R.a, R.b);
  const cmpTxt = ORR.kind === 'day' ? `מול ${orDM(R.pa)}` : `מול ${orDM(R.pa)} עד ${orDM(R.pb)}`;
  ORR.text = orText(R, c, T);
  ORR.last = { R, c, p, T, TP, M, cmpTxt, at: D.at };
  const talkTile = !T ? orTile('—', 'זמן שיחה ממוצע מוקד', ORR.vcErr ? `נתוני Voice Center לא נטענו (${esc(ORR.vcErr)})` : 'נתוני Voice Center קיימים מ-1.11.26')
    : orTile(T.ad ? orDur(T.perDay) : '—', 'זמן שיחה ממוצע מוקד', `לנציג ליום · ${orDur(T.talk)} בסך הכול, ${T.agents} נציגים, ${T.n} ימים עם שיחות${R.partial && R.b === D.today ? ' (כולל היום, שעוד לא נגמר)' : ''}${T.partialVc ? ' · Voice Center רק מ-1.11' : ''}`, TP && TP.ad && T.ad ? (() => { const d = Math.round((T.perDay - TP.perDay) / 60); return d ? `<span class="chip ${d > 0 ? 'ok' : 'late'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)} דק׳ מהתקופה הקודמת</span>` : `<span class="chip">כמו בתקופה הקודמת</span>`; })() : '');
  const mo = M.out, ST = [['9', 'הגיעו וחתמו'], ['8', 'פולואפ'], ['10', 'הגיעו ולא חתמו'], ['2', 'בוטלו'], ['3', 'עדיין "נקבעה" (לא עודכנו או עתידיות)']];
  return head(R) + `<div class="card wk fade-in"><div class="wk-top"><div><small>MY SIDE · דוח ${ORR.kind === 'day' ? 'יומי' : ORR.kind === 'week' ? 'שבועי' : 'חודשי'} לאור</small>
      <h2>${esc(R.label)}${R.partial ? ` (עד היום, ${orDM(R.b)})` : ''}</h2><p class="sub">${ORR.kind === 'day' ? '' : `${orDM(R.a)} עד ${orDM(R.b)} · `}השוואה ${cmpTxt}${R.partial && ORR.kind !== 'day' ? ' (אותו מספר ימים)' : ''}</p></div></div>
    <div class="grid g-4 stagger" style="margin-top:10px">
      ${orTile(c.leads, 'לידים שנכנסו', `${cmpTxt}: ${p.leads}`, orChg(c.leads, p.leads))}
      ${talkTile}
      ${orTile(c.set, 'פגישות שנקבעו', `פגישות אפיון שנקבעו בתקופה · ${cmpTxt}: ${p.set}`, orChg(c.set, p.set))}
      ${orTile(c.held, 'פגישות שהתקיימו', `לפי מועד הפגישה · ${cmpTxt}: ${p.held}`, orChg(c.held, p.held))}
      ${orTile(c.agr, 'הסכמי ליווי שנסגרו', `${cmpTxt}: ${p.agr}`, orChg(c.agr, p.agr))}
      ${orTile(c.deals, 'דירות שנקנו', `יד 1: ${c.y1} · יד 2: ${c.y2} · ${cmpTxt}: ${p.deals}`, orChg(c.deals, p.deals))}
      ${orTile(fmt(c.rev), 'הכנסות (לפני מע״מ)', `${c.agr} הסכמים × ${fmt(CD_PRICE.agr)} + ${c.deals} דירות × ${fmt(CD_PRICE.deal)} · כולל מע״מ ${fmt(Math.round(c.rev * (1 + CD_VAT)))}`, orChg(c.rev, p.rev, true))}
      ${orTile(c.fp, 'תכנון פיננסי', `עסקאות תכנון פיננסי שנפתחו · ${cmpTxt}: ${p.fp}`, orChg(c.fp, p.fp))}
    </div>
    <div class="wk-2"><div><h4>פגישות שנקבעו, לפי מי קבע</h4><ul>${M.by.map(([who, n]) => `<li>${who ? cdWho(who) : 'בלי מתאם בפיירברי'}: ${n}</li>`).join('') || '<li>לא נקבעו פגישות בתקופה</li>'}</ul></div>
     <div><h4>מה קרה בפגישות שמועדן בתקופה</h4><ul>${ST.map(([k, n]) => `<li>${n}: ${mo[k]}</li>`).join('')}${mo.other ? `<li>סטטוס אחר: ${mo.other}</li>` : ''}</ul></div></div>
    <div class="wk-2"><div><h4>זמן שיחה לפי אנשים (Voice Center)</h4><ul>${T && T.people.length ? T.people.map((x) => `<li>${esc(x.nm)}${x.out ? ' (לא נכלל בממוצע המוקד)' : ''}: ${x.days ? orDur(x.talk / x.days) : '—'} ביום בממוצע · ${orDur(x.talk)} בסך הכול · ${x.dials} יוצאות, ${x.ans} נענו · ${x.inc} נכנסות</li>`).join('') : '<li>אין נתוני שיחות לתקופה</li>'}</ul>
       ${T && T.ans ? `<p class="sub">ממוצע לשיחה שנענתה: ${orDur(T.perCall)} · ${T.dials} שיחות יוצאות, ${T.ans} נענו</p>` : ''}</div>
     <div><h4>איך נספר כל מספר</h4><ul class="sub">
       <li>לידים: לקוחות שנוצרו בפיירברי בתקופה ויש להם סטטוס.</li>
       <li>פגישות שנקבעו: "פגישת אפיון ראשונית" שנוצרה בתקופה. שהתקיימו: מועד הפגישה בתקופה, בסטטוס הגיע וחתם / פולואפ / הגיע ולא חתם.</li>
       <li>הסכמי ליווי: עסקאות יד 1 / יד 2 שנפתחו בתקופה, שהפגישה שלהן "הגיע וחתם".</li>
       <li>דירות שנקנו: לפי תאריך רכישת הדירה, בלי עסקאות שנפלו.</li>
       <li>הכנסות: הסכם ליווי ${fmt(CD_PRICE.agr)} + כל דירה ${fmt(CD_PRICE.deal)}, לפני מע״מ.</li>
       <li>זמן שיחה: שיחות שנענו בקווים של תמרה, שון, שניר ומור, לפי קוד נציג ב-Voice Center. בלי קווים לא משויכים (רוין, משרד). ממוצע מוקדי = סך הזמן חלקי ימי עבודה של נציגים (כל נציג בכל יום שהיו לו שיחות).</li>
       <li>אותם מספרים כמו ב"לוח בקרה ויעדים", "נתונים והמרות" ו"מדדי צוות".</li></ul></div></div>
  </div>`;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-or]'); if (!t) return; const a = t.dataset.or;
  if (a === 'kind') { ORR.kind = t.dataset.v; ORR.key = ''; render(); }
  if (a === 'reload') { orLoad(); toast('מרענן מפיירברי ומ-Voice Center…'); }
  if (a === 'pdf') orPdf();
  if (a === 'copy') { const txt = ORR.text || ''; (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('הדוח הועתק. אפשר להדביק בוואטסאפ לאור'), () => toast('ההעתקה לא הצליחה. אפשר להשתמש בהדפסה')); }
});
document.addEventListener('change', (e) => { const t = e.target; if (t && t.dataset && t.dataset.or === 'key') { ORR.key = t.value; render(); } });

// ---- PDF for Or (Orel 2026-11-17): a clean one-page A4 sheet, printed by the browser ("שמירה כ-PDF").
// The sheet is built from the same numbers as the screen (ORR.last), put directly under <body>, and only it is printed.
function orSheet() {
  const L = ORR.last; if (!L) return '';
  const { R, c, p, T, TP, M, cmpTxt } = L, kind = ORR.kind === 'day' ? 'יומי' : ORR.kind === 'week' ? 'שבועי' : 'חודשי';
  const dl = (x, y, money) => { if (x == null || y == null) return ''; const d = x - y; const v = money ? fmt(y) : cdFmt(y);
    return !d ? `<span class="o-d">כמו ${esc(cmpTxt.replace('מול ', ''))} (${v})</span>` : `<span class="o-d ${d > 0 ? 'up' : 'dn'}">${d > 0 ? '▲' : '▼'} ${money ? fmt(Math.abs(d)) : cdFmt(Math.abs(d))} · ${esc(cmpTxt)}: ${v}</span>`; };
  const k = (lbl, v, sub, d, hero) => `<div class="o-k${hero ? ' hero' : ''}"><div class="o-l">${lbl}</div><div class="o-v">${v}</div>${sub ? `<div class="o-s">${sub}</div>` : ''}${d || ''}</div>`;
  const talkD = T && TP && T.ad && TP.ad ? (() => { const d = Math.round((T.perDay - TP.perDay) / 60); return d ? `<span class="o-d ${d > 0 ? 'up' : 'dn'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)} דק׳ · ${esc(cmpTxt)}: ${orDur(TP.perDay)}</span>` : `<span class="o-d">כמו ${esc(cmpTxt.replace('מול ', ''))}</span>`; })() : '';
  const mo = M.out, held = mo[9] + mo[8] + mo[10];
  const now = new Date().toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<style>
  @page{size:A4 portrait;margin:11mm 12mm}
  #orPrint{direction:rtl;font-family:"IBM Plex Sans Hebrew",Rubik,Arial,sans-serif;color:#04161d;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:12.5px;line-height:1.45}
  html.or-printing,body.or-printing{color-scheme:light!important;background:#fff!important;margin:0!important;padding:0!important;width:auto!important;min-width:0!important;overflow:visible!important;height:auto!important}
  #orPrint{width:100%;box-sizing:border-box}#orPrint *{box-sizing:border-box}
  #orPrint .o-top{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-radius:14px;background:#0a2430;color:#fff;border-bottom:4px solid #2aa7d8}
  #orPrint .o-top .o-per{color:#bfe3ea}#orPrint .o-t small{color:#7fd3e6!important}
  #orPrint .o-top img{height:46px}
  #orPrint .o-t small{display:block;letter-spacing:.08em;color:#0d6b62;font-weight:600;font-size:11px}
  #orPrint h1{font-family:Rubik,Arial,sans-serif;font-size:26px;margin:2px 0 0}
  #orPrint .o-per{margin-top:3px;color:#3a5560;font-size:13px}
  #orPrint .o-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-top:16px}
  #orPrint .o-k{box-shadow:none;border:1px solid #d9e3e6;border-radius:12px;padding:11px 12px;background:#f7fafb;break-inside:avoid}
  #orPrint .o-k.hero{background:#0a2430;border-color:#0a2430;color:#fff}
  #orPrint .o-k.hero .o-l,#orPrint .o-k.hero .o-s{color:#bfe3ea}
  #orPrint .o-l{font-size:12px;color:#3a5560;font-weight:600}
  #orPrint .o-v{font-family:Rubik,Arial,sans-serif;font-weight:700;font-size:27px;line-height:1.15;margin-top:3px;font-variant-numeric:tabular-nums}
  #orPrint .o-s{font-size:11px;color:#5b7079;margin-top:2px}
  #orPrint .o-d{display:block;font-size:11px;margin-top:5px;color:#5b7079}
  #orPrint .o-d.up{color:#1f8a4c}#orPrint .o-d.dn{color:#c0392b}
  #orPrint .o-k.hero .o-d{color:#bfe3ea}#orPrint .o-k.hero .o-d.up{color:#7ee2a8}#orPrint .o-k.hero .o-d.dn{color:#ffb3a8}
  #orPrint .o-2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:18px}
  #orPrint h3{font-family:Rubik,Arial,sans-serif;font-size:14px;margin:0 0 6px;color:#0d6b62}
  #orPrint ul{margin:0;padding-inline-start:16px}#orPrint li{margin:2px 0}
  #orPrint .o-foot{margin-top:20px;padding-top:9px;border-top:1px solid #d9e3e6;font-size:10.5px;color:#5b7079}
  </style>
  <div class="o-top"><div class="o-t"><small>MY SIDE · דוח ${kind}</small><h1>דוח לאור</h1>
    <div class="o-per">${esc(R.label)}${ORR.kind === 'day' ? '' : ` · ${orDM(R.a)} עד ${orDM(R.b)}`}${R.partial ? ' (התקופה עוד לא הסתיימה)' : ''}</div></div>
    ${typeof PJ_LOGO !== 'undefined' ? `<img src="${PJ_LOGO}" alt="My Side">` : ''}</div>
  <div class="o-grid">
    ${k('הכנסות (לפני מע״מ)', fmt(c.rev), `כולל מע״מ ${fmt(Math.round(c.rev * (1 + CD_VAT)))}`, dl(c.rev, p.rev, true), true)}
    ${k('הסכמי ליווי שנסגרו', c.agr, '', dl(c.agr, p.agr), true)}
    ${k('דירות שנקנו', c.deals, `יד 1: ${c.y1} · יד 2: ${c.y2}`, dl(c.deals, p.deals), true)}
    ${k('תכנון פיננסי', c.fp, '', dl(c.fp, p.fp), true)}
    ${k('לידים שנכנסו', c.leads, '', dl(c.leads, p.leads))}
    ${k('פגישות שנקבעו', c.set, '', dl(c.set, p.set))}
    ${k('פגישות שהתקיימו', c.held, 'לפי מועד הפגישה', dl(c.held, p.held))}
    ${k('זמן שיחה ממוצע מוקד', T && T.ad ? orDur(T.perDay) : '—', T && T.ad ? `לנציג ליום · ${orDur(T.talk)} בסך הכול` : 'אין נתוני Voice Center (קיימים מ-1.11.26)', talkD)}
  </div>
  <div class="o-2">
    <div><h3>מה קרה בפגישות שמועדן בתקופה</h3><ul>
      <li>הגיעו וחתמו: ${mo[9]}</li><li>פולואפ: ${mo[8]}</li><li>הגיעו ולא חתמו: ${mo[10]}</li><li>בוטלו: ${mo[2]}</li><li>עדיין "נקבעה" (עתידיות או לא עודכנו): ${mo[3]}</li>
      ${held ? `<li>מתוך ${held} שהתקיימו, ${Math.round(mo[9] / held * 100)}% חתמו</li>` : ''}</ul></div>
    <div><h3>פגישות שנקבעו, לפי מי קבע</h3><ul>${M.by.map(([who, n]) => `<li>${who ? cdWho(who) : 'בלי מתאם בפיירברי'}: ${n}</li>`).join('') || '<li>לא נקבעו פגישות בתקופה</li>'}</ul></div>
  </div>
  <div class="o-2"><div><h3>זמן שיחה לפי אנשים</h3><ul>${T && T.people.length ? T.people.map((x) => `<li>${esc(x.nm)}${x.out ? ' (לא בממוצע המוקד)' : ''}: ${x.days ? orDur(x.talk / x.days) : '—'} ביום · ${x.dials} שיחות יוצאות, ${x.ans} נענו</li>`).join('') : '<li>אין נתוני שיחות לתקופה</li>'}</ul></div>
    <div><h3>במספרים</h3><ul>${T && T.ans ? `<li>ממוצע לשיחה שנענתה: ${orDur(T.perCall)}</li>` : ''}<li>הכנסות: ${c.agr} × ${fmt(CD_PRICE.agr)} + ${c.deals} × ${fmt(CD_PRICE.deal)}</li></ul></div></div>
  <div class="o-foot">המקור: Fireberry (מסונכרן כל 5 דקות) ו-Voice Center, אותם מספרים כמו בלוח הבקרה. הכנסות לפני מע״מ: הסכם ליווי ${fmt(CD_PRICE.agr)}, כל דירה ${fmt(CD_PRICE.deal)}. ${esc(cmpTxt)} = התקופה הקודמת${R.partial && ORR.kind !== 'day' ? ', אותו מספר ימים' : ''}. הופק ${now}.</div>`;
}
function orPdf() {
  if (!ORR.last) { toast('הדוח עוד נטען'); return; }
  const old = document.getElementById('orPrint'); if (old) old.remove();
  const box = document.createElement('div'); box.id = 'orPrint'; box.innerHTML = orSheet(); document.body.appendChild(box);
  const t0 = document.title, R = ORR.last.R; document.title = `דוח לאור - ${ORR.kind === 'day' ? 'יומי' : ORR.kind === 'week' ? 'שבועי' : 'חודשי'} - ${R.label.replace(/[^֐-׿\w .–-]/g, '').trim()}`;
  document.body.classList.add('or-printing'); document.documentElement.classList.add('or-printing');
  const done = () => { document.body.classList.remove('or-printing'); document.documentElement.classList.remove('or-printing'); box.remove(); document.title = t0; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  toast('בחלון שנפתח בחרו "שמירה כ-PDF"');
  setTimeout(() => window.print(), 60);
}
