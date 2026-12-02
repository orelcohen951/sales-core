/* ---- live: "Meta: קמפיינים" v2 (Orel 2026-11-18, rebuilt 2026-11-23: "messy, I want to know everything 1:1, in % and ₪, what is active
   and what not, smarter feedback written clearly").
   Data: meta_report2(from, to) RPC (0070; falls back to meta_report 0061), managers with 2FA. Meta is synced READ-ONLY by meta-sync.
   Order of the screen: is the data right (recon) -> what runs right now -> bottom line -> smart feedback -> every campaign by state -> how it is counted.
   Every ratio shows its numerator and denominator under it, so each number can be checked by hand.
   CRM (Fireberry) numbers per campaign: leads of the campaign's linked Fireberry sources, created on a day the campaign spent money (or the day
   after); a lead goes to one campaign only. Leads of those sources on days no linked campaign ran are shown apart, never credited to a campaign.
   Appended inside the demo scope by build-live.mjs: var/function only (the first render runs before this file's lines). */
var MA = { range: 'month', from: '', to: '', data: null, key: '', loading: false, err: '', open: {}, saving: '', acc: 'all', showOld: false };
var MA_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
var MA_SIGN_VALUE = 5770;   // a support agreement, before VAT (Orel 2026-11-17 revenue rule)
var MA_ACC = { '4171338659763589': 'חברה', '1005143929693288': 'אור (אישי)', '5929124273801922': 'חברה 2', '1059824212317393': 'דובאי' };
function maToday() { return MA_DAY.format(new Date()); }
function maShift(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function maSince() { const s = MA.data && MA.data.config && MA.data.config.since; return s && s >= '2026-01-01' ? String(s).slice(0, 10) : '2026-05-01'; }
function maRange() {
  const t = maToday();
  if (MA.range === 'today') return [t, t];
  if (MA.range === 'yest') return [maShift(t, -1), maShift(t, -1)];
  if (MA.range === '7') return [maShift(t, -6), t];
  if (MA.range === '30') return [maShift(t, -29), t];
  if (MA.range === 'all') return [maSince(), t];
  if (MA.range === 'prev') { const f = new Date(t.slice(0, 8) + '01T12:00:00Z'); f.setUTCMonth(f.getUTCMonth() - 1); const a = f.toISOString().slice(0, 10); return [a, maShift(t.slice(0, 8) + '01', -1)]; }
  if (MA.range === 'custom' && MA.from && MA.to && MA.from <= MA.to) return [MA.from, MA.to];
  return [t.slice(0, 8) + '01', t];
}
function maLoad(force) {
  const [f, t] = maRange(), k = f + '|' + t;
  if (MA.loading || (!force && MA.key === k && MA.data)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.metaReport) { MA.err = 'not_live'; return; }
  MA.loading = true; MA.err = '';
  __LIVE.metaReport(f, t).then((d) => { MA.data = d; MA.key = k; }, (e) => { MA.err = String(e && e.message || e); })
    .finally(() => { MA.loading = false; if (cur() === 'meta' || cur() === 'marketing') render(); });
}
function maCur() { const a = MA.data && MA.data.config && MA.data.config.discovered && MA.data.config.discovered.accounts; const c = a && a[0] && a[0].currency; return c && c !== 'ILS' ? c + ' ' : '₪'; }
function maMoney(x, dec) { if (x == null || !isFinite(x)) return '—'; const v = Number(x), d = dec != null ? dec : (Math.abs(v) >= 10 ? 0 : v % 1 ? 2 : 0); return maCur() + v.toLocaleString('he-IL', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function maN(x) { return x == null ? '—' : Number(x).toLocaleString('he-IL'); }
function maPer(sp, n) { return n > 0 && sp > 0 ? maMoney(sp / n) : '—'; }
function maPct(a, b) { if (!(b > 0)) return '—'; const v = a / b * 100; return v.toLocaleString('he-IL', { minimumFractionDigits: v > 0 && v < 10 ? 2 : 1, maximumFractionDigits: v > 0 && v < 10 ? 2 : 1 }) + '%'; }
function maSub(a, b) { return `<small class="ma-f">${a} מתוך ${b}</small>`; }          // numerator / denominator under a ratio
function maDiv(a, b) { return `<small class="ma-f">${a} ÷ ${b}</small>`; }
function maDelta(now, prev, lowerIsBetter) {
  if (!(prev > 0) || now == null) return '';
  const d = (now - prev) / prev * 100; if (Math.abs(d) < 0.5) return `<span class="ma-d">ללא שינוי</span>`;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return `<span class="ma-d ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d)).toLocaleString('he-IL')}%</span>`;
}
function maDate(d) { if (!d) return ''; const [y, m, x] = String(d).slice(0, 10).split('-'); return `${+x}/${+m}${y !== maToday().slice(0, 4) ? '/' + y.slice(2) : ''}`; }
function maObj(o) { return ({ OUTCOME_LEADS: 'לידים', OUTCOME_TRAFFIC: 'תנועה', OUTCOME_ENGAGEMENT: 'מעורבות', OUTCOME_AWARENESS: 'מודעות', OUTCOME_SALES: 'מכירות', LEAD_GENERATION: 'לידים', MESSAGES: 'הודעות', LINK_CLICKS: 'קליקים (בוסט)' })[o] || o || ''; }
function maRank(r) { return ({ ABOVE_AVERAGE: 'מעל הממוצע', AVERAGE: 'ממוצע', BELOW_AVERAGE_10: 'מתחת (10% התחתונים)', BELOW_AVERAGE_20: 'מתחת (20% התחתונים)', BELOW_AVERAGE_35: 'מתחת (35% התחתונים)' })[r] || ''; }
function maSt(s) {
  const m = { ACTIVE: ['פעיל', 'ok'], PAUSED: ['מושהה', ''], CAMPAIGN_PAUSED: ['הקמפיין מושהה', ''], ADSET_PAUSED: ['הקבוצה מושהית', ''], ARCHIVED: ['בארכיון', ''],
    IN_PROCESS: ['בעיבוד', 'warm'], WITH_ISSUES: ['יש בעיה', 'late'], PENDING_REVIEW: ['בבדיקה של מטא', 'warm'], DISAPPROVED: ['נדחה', 'late'],
    PREAPPROVED: ['אושר מראש', 'warm'], PENDING_BILLING_INFO: ['חסר אמצעי תשלום', 'late'] }[s] || [s || '—', ''];
  return `<span class="chip ${m[1]}">${esc(m[0])}</span>`;
}
function maAccName(id) { if (MA_ACC[id]) return MA_ACC[id]; const a = (MA.data && MA.data.accounts || []).find((x) => String(x.id).replace(/^act_/, '') === id); return a ? a.name : id || ''; }
function maBudgetOf(c, D) {   // daily budget now, in shekels: campaign budget, or the sum of its active ad sets (Meta keeps budgets in agorot)
  if (c.daily) return { d: c.daily / 100 };
  const s = (D.adsets || []).filter((x) => x.c === c.id && x.st === 'ACTIVE' && x.daily);
  if (s.length) return { d: s.reduce((a, x) => a + x.daily / 100, 0) };
  if (c.lifetime) return { l: c.lifetime / 100 };
  return null;
}
function maBudgetTxt(c, D) { const b = maBudgetOf(c, D); return !b ? '—' : b.d ? maMoney(b.d) + ' ליום' : maMoney(b.l) + ' כולל'; }

/* state of a campaign right now, by what it actually did and not only by the switch in Meta:
   run   = switched on and delivered today or yesterday       ends = runs, and its end date is today
   stuck = switched on in Meta, but nothing delivered for 2+ days (no budget / ended boost / rejected ad)
   done  = switched on, but its end date passed (boost that finished)    off = switched off (paused / archived)    issue = Meta reports a problem */
function maState(c, D) {
  const today = D.today || maToday(), yest = maShift(today, -1), last = c.last ? String(c.last).slice(0, 10) : '';
  const endDay = c.end ? MA_DAY.format(new Date(c.end)) : '';
  if (/WITH_ISSUES|DISAPPROVED|PENDING_BILLING/.test(c.st || '')) return { k: 'issue', t: 'יש בעיה במטא', cls: 'late' };
  if (c.st === 'ACTIVE') {
    if (endDay && endDay < today) return { k: 'done', t: `הסתיים ${maDate(endDay)}`, cls: '' };
    if (last >= yest) return endDay === today ? { k: 'run', t: 'רץ · מסתיים היום', cls: 'warm', ends: 1 } : { k: 'run', t: 'רץ עכשיו', cls: 'ok' };
    return { k: 'stuck', t: last ? `דולק במטא, לא מוציא מאז ${maDate(last)}` : 'דולק במטא, לא הוציא אף פעם', cls: 'warm' };
  }
  return { k: 'off', t: last ? `כבוי · אחרון ${maDate(last)}` : 'כבוי', cls: '' };
}
function maIsLead(c) { return /LEAD/.test(c.objective || '') || ((c.srcs && c.srcs.length) || c.source) ? true : false; }
function maCrm(c, D) {   // the campaign's Fireberry funnel (v2), or the lead-form numbers of the old report
  if (c.crm) return c.crm;
  return { leads: +c.matched || 0, booked: null, met: +c.met || 0, signed: +c.signed || 0 };
}
function maBench(D) {
  const b = D.bench; if (!b || !(b.leads > 0)) return null;
  const sr = b.signed / b.leads;
  return { cpl: b.spend / b.leads, cpm: b.met > 0 ? b.spend / b.met : null, cps: b.signed > 0 ? b.spend / b.signed : null, meetRate: b.met / b.leads, signRate: sr,
    be: sr > 0 ? MA_SIGN_VALUE * sr : null, since: b.since, n: b.leads, spend: b.spend, met: b.met, signed: b.signed };
}
/* verdict per campaign (campaign-quality-audit): compared first to the account's own average since the sync start (bench), never to a generic number.
   wait  = too little data (under 3 days or 1,000 impressions in the range)   map = no Fireberry source linked, so leads can't be counted
   scale = cost per lead at most 80% of the average, with 5+ leads            keep = up to 125% of the average
   fix   = more expensive, with the layer that breaks (ad / landing page / lead quality)   stop = 2x the average with 5+ leads, or 3x the average spent with 0 leads */
function maVerdict(c, D) {
  if (!maIsLead(c)) return { k: 'info', t: 'לא נמדד בלידים', cls: '' };
  if (!(c.srcs && c.srcs.length) && !c.source) return { k: 'map', t: 'צריך שיוך', cls: 'warm', why: 'אין מקור ב-Fireberry, אז אי אפשר לספור לידים' };
  if ((c.days != null && c.days < 3) || +c.impr < 1000) return { k: 'wait', t: 'מוקדם לשפוט', cls: 'cold', why: `${maN(c.days || 0)} ימים, ${maN(c.impr)} חשיפות` };
  const B = maBench(D), L = maCrm(c, D).leads, sp = +c.spend;
  const ctr = c.impr > 0 ? c.link_clicks / c.impr : 0, lpc = (c.landing_views > 0 ? L / c.landing_views : c.link_clicks > 0 ? L / c.link_clicks : 0);
  const layer = ctr < 0.01 ? 'המודעה (מעט לוחצים)' : lpc < 0.03 ? 'דף הנחיתה (נכנסים ולא משאירים פרטים)' : 'איכות הלידים / הטיפול בהם';
  if (!B) return L > 0 ? { k: 'keep', t: 'אין עדיין ממוצע להשוואה', cls: '' } : { k: 'wait', t: 'מוקדם לשפוט', cls: 'cold' };
  if (L === 0) return sp >= 3 * B.cpl ? { k: 'stop', t: 'לעצור / לתקן', cls: 'late', why: `${maMoney(sp)} בלי אף ליד (ממוצע לליד ${maMoney(B.cpl)})`, layer } : { k: 'wait', t: 'מוקדם לשפוט', cls: 'cold', why: 'עוד אין לידים, אבל גם לא הוצא הרבה' };
  const cpl = sp / L, r = cpl / B.cpl, low = L < 30;
  if (L >= 5 && r <= 0.8) return { k: 'scale', t: 'להגדיל', cls: 'ok', why: `${maMoney(cpl)} לליד, ${Math.round((1 - r) * 100)}% זול מהממוצע`, low };
  if (r <= 1.25) return { k: 'keep', t: 'להשאיר', cls: 'ok', why: `${maMoney(cpl)} לליד, קרוב לממוצע ${maMoney(B.cpl)}`, low };
  if (L >= 5 && r > 2) return { k: 'stop', t: 'לעצור / לתקן', cls: 'late', why: `${maMoney(cpl)} לליד, פי ${(Math.round(r * 10) / 10).toLocaleString('he-IL')} מהממוצע`, layer, low };
  return { k: 'fix', t: 'לתקן', cls: 'warm', why: `${maMoney(cpl)} לליד, ${Math.round((r - 1) * 100)}% יקר מהממוצע`, layer, low };
}
function maVChip(v) { return `<span class="chip ${v.cls}" title="${esc(v.why || '')}">${esc(v.t)}</span>${v.low ? '<small class="ma-f">מעט נתונים</small>' : ''}`; }

function maWaiting(D) {
  const c = D && D.config, disc = c && c.discovered, run = c && c.last_run;
  const err = run && run.error ? String(run.error) : '';
  return `<div class="card ma-wait"><h3>${ic('bolt', 18)} החיבור למטא עוד לא פעיל</h3>
    ${disc && disc.accounts && disc.accounts.length ? `<p>הטוקן עובד. חשבונות מודעות שנמצאו: ${disc.accounts.map((a) => `<b>${esc(a.name)}</b> (${esc(a.id)}, ${esc(a.currency)})`).join(' · ')}</p>
      <p>השלב הבא: משיכת ההיסטוריה והצלבה מול Ads Manager.</p>`
    : `<p>כדי לחבר צריך טוקן קריאה בלבד של משתמש מערכת ב-Meta, שנשמר ב-Supabase בשם META_ACCESS_TOKEN (לא בצ׳אט).</p>`}
    ${err ? `<p class="ma-bad">ניסיון אחרון נכשל: ${esc(err.slice(0, 200))}</p>` : ''}</div>`;
}
function maRecon(D) {
  const r = D.recon || {}, bad = r.bad || [];
  if (!r.checked && !r.missing) return '';
  if (!bad.length && !r.missing) return `<div class="ma-ok fade-in">${ic('check', 14)} כל ${maN(r.checked)} הימים בטווח תואמים בדיוק לסיכום של Meta עצמה (הוצאה, חשיפות, קליקים ולידים)${r.at ? ` · נבדק ${kWhen(r.at)}` : ''}</div>`;
  return `<div class="nudge fade-in ma-alert">${ic('bolt', 16)}<span><b>לא לסמוך עדיין על המספרים.</b> ${bad.length ? `${bad.length} ימים לא תואמים לסיכום של Meta: ${bad.slice(0, 6).map((b) => `${maDate(b.d)} (מטא ${maMoney(b.meta, 2)}, אצלנו ${maMoney(b.db, 2)})`).join(' · ')}${bad.length > 6 ? ' …' : ''}. ` : ''}${r.missing ? `${r.missing} ימים עוד לא נבדקו מול Meta.` : ''}</span></div>`;
}

/* ---- what runs right now: one card per running campaign (always "now", whatever range is picked) */
function maNow(C, D) {
  const run = C.filter((x) => x.S.k === 'run'), stuck = C.filter((x) => x.S.k === 'stuck'), issue = C.filter((x) => x.S.k === 'issue');
  const daily = run.reduce((a, x) => { const b = maBudgetOf(x.c, D); return a + (b && b.d ? b.d : 0); }, 0);
  const card = (x) => { const c = x.c, k = maCrm(c, D), lead = maIsLead(c);
    return `<div class="ma-run ${lead ? 'lead' : 'boost'}"><div class="ma-run-h"><span class="chip ${x.S.cls}">${esc(x.S.t)}</span><span class="chip">${esc(maAccName(c.acc))}</span><span class="ma-mute">${esc(maObj(c.objective))}</span></div>
      <b class="ma-run-n">${esc(c.name || 'קמפיין')}</b>
      <div class="ma-run-k"><span>תקציב <b>${maBudgetTxt(c, D)}</b></span><span>הוצאה בטווח <b>${maMoney(c.spend)}</b></span>
      ${lead ? `<span>לידים <b>${maN(k.leads)}</b></span><span>עלות לליד <b>${maPer(c.spend, k.leads)}</b></span><span>קליק ← ליד <b>${maPct(k.leads, c.landing_views > 0 ? c.landing_views : c.link_clicks)}</b></span><span>ליד ← פגישה <b>${maPct(k.met, k.leads)}</b></span><span>פגישה ← חתימה <b>${maPct(k.signed, k.met)}</b></span><span>ליד ← חתימה <b>${maPct(k.signed, k.leads)}</b></span>` : `<span>CTR <b>${maPct(c.link_clicks, c.impr)}</b></span><span>קליקים <b>${maN(c.link_clicks)}</b></span><span>עלות לקליק <b>${maPer(c.spend, c.link_clicks)}</b></span>`}</div>
      <div class="ma-run-v">${maVChip(x.V)}${x.V.why ? `<small>${esc(x.V.why)}</small>` : ''}</div></div>`; };
  return `<section class="ma-sec fade-in"><h3 class="ma-h">${ic('bolt', 18)} מה רץ עכשיו <small>${maN(run.length)} קמפיינים מוציאים כסף · תקציב יומי כולל ${maMoney(daily)} · לפי היום ואתמול, לא לפי הטווח</small></h3>
    ${run.length ? `<div class="ma-runs">${run.map(card).join('')}</div>` : '<div class="nudge">אף קמפיין לא הוציא כסף היום או אתמול.</div>'}
    ${issue.length ? `<div class="nudge ma-alert">${ic('bolt', 16)}<span><b>מטא מדווחת על בעיה:</b> ${issue.map((x) => esc(x.c.name)).join(' · ')}</span></div>` : ''}
    ${stuck.length ? `<details class="ma-stuck"><summary><b>${maN(stuck.length)} קמפיינים מסומנים "פעיל" במטא אבל לא מוציאים כסף</b> <span class="ma-mute">(בוסטים שנגמרו, תקציב שנגמר או מודעה שנעצרה. לא עולים כסף, רק מבלבלים ב-Ads Manager)</span></summary>
      <ul>${stuck.map((x) => `<li>${esc(x.c.name)} <span class="ma-mute">· ${esc(maAccName(x.c.acc))} · ${esc(x.S.t)}</span></li>`).join('')}</ul></details>` : ''}</section>`;
}

/* ---- bottom line for the range */
function maBottom(C, D) {
  const T = D.totals || {}, P = D.prevTotals || {}, K = D.crmTotals;
  const L = C.filter((x) => maIsLead(x.c) && ((x.c.srcs && x.c.srcs.length) || x.c.source));
  const lSpend = L.reduce((a, x) => a + +x.c.spend, 0), lPrev = L.reduce((a, x) => a + +((x.c.prev && x.c.prev.spend) || 0), 0);
  const leads = K ? K.leads : L.reduce((a, x) => a + maCrm(x.c, D).leads, 0);
  const met = K ? K.met : L.reduce((a, x) => a + maCrm(x.c, D).met, 0), signed = K ? K.signed : L.reduce((a, x) => a + maCrm(x.c, D).signed, 0);
  const booked = K ? K.booked : null;
  const byAcc = {}; C.forEach((x) => { byAcc[x.c.acc] = (byAcc[x.c.acc] || 0) + +x.c.spend; });
  const accTxt = Object.keys(byAcc).filter((a) => byAcc[a] > 0).sort((a, b) => byAcc[b] - byAcc[a]).map((a) => `${esc(maAccName(a))} ${maMoney(byAcc[a])}`).join(' · ');
  const nonLead = C.filter((x) => !maIsLead(x.c)).reduce((a, x) => a + +x.c.spend, 0);
  const cpl = leads > 0 ? lSpend / leads : null, pcpl = K && K.prevLeads > 0 ? lPrev / K.prevLeads : null;
  return `<section class="ma-sec fade-in"><h3 class="ma-h">${ic('coin', 18)} השורה התחתונה <small>בטווח שנבחר · החצים מול ${D.prevFrom ? `${maDate(D.prevFrom)}–${maDate(D.prevTo)}` : 'התקופה הקודמת'}, באותו אורך</small></h3>
   <div class="grid g-3 stagger ma-kpis">
    ${kKpi(`${maMoney(T.spend)} ${maDelta(+T.spend, +P.spend, true)}`, 'הוצאה כוללת במטא', `${accTxt || '—'}<br>לידים: ${maMoney(lSpend)} (${maPct(lSpend, +T.spend)}) · בוסטים/עוקבים/תנועה: ${maMoney(nonLead)} (${maPct(nonLead, +T.spend)})`)}
    ${kKpi(`${maN(leads)} ${K ? maDelta(leads, K.prevLeads) : ''}`, 'לידים מהקמפיינים ב-Fireberry', `מטא דיווחה ${maN(L.reduce((a, x) => a + (+x.c.leads || 0), 0))} (פיקסל) · ${K && K.noCampaign ? `עוד ${maN(K.noCampaign)} מאותם מקורות בימים שלא רץ קמפיין (לא נספרו)` : 'רק מקמפיינים ששויכו למקור'}`)}
    ${kKpi(`${cpl != null ? maMoney(cpl) : '—'} ${pcpl != null && cpl != null ? maDelta(cpl, pcpl, true) : ''}`, 'עלות לליד', `${maMoney(lSpend)} ÷ ${maN(leads)} לידים`)}
    ${kKpi(maPct(met, leads), 'ליד ← פגישה שהתקיימה', `${maN(met)} פגישות מתוך ${maN(leads)} לידים${booked != null ? ` · נקבעו ${maN(booked)} (ליד ← פגישה שנקבעה ${maPct(booked, leads)})` : ''} · עלות לפגישה ${maPer(lSpend, met)}`)}
    ${kKpi(maN(signed), 'חתימות', `עלות לחתימה מקמפייני לידים ${maPer(lSpend, signed)} · כולל כל ההוצאה במטא ${maPer(+T.spend, signed)} · ליד ← חתימה ${maPct(signed, leads)} · פגישה ← חתימה ${maPct(signed, met)}`)}
    ${kKpi(`${maPct(+T.link_clicks, +T.impr)}`, 'CTR (לחצו על הקישור)', `${maN(T.link_clicks)} קליקים מתוך ${maN(T.impr)} חשיפות · עלות לקליק ${maPer(+T.spend, +T.link_clicks)} · עלות ל-1,000 חשיפות ${maPer(+T.spend * 1000, +T.impr)}`)}
   </div></section>`;
}

/* ---- smart feedback: max 8 points, worst money first, each = what happened (with the numbers) + what to do */
function maFeedback(C, D) {
  const out = [], B = maBench(D), T = D.totals || {}, P = D.prevTotals || {}, K = D.crmTotals;
  const add = (tone, pri, head, nums, todo) => out.push({ tone, pri, head, nums, todo });
  const spent = C.filter((x) => +x.c.spend > 0);
  if (!spent.length) return '';
  const lead = spent.filter((x) => maIsLead(x.c)), mapped = lead.filter((x) => (x.c.srcs && x.c.srcs.length) || x.c.source);
  // a landing page that eats clicks is said once, as the page problem (not also as "expensive")
  const lp = new Set(mapped.filter((x) => x.V.k !== 'scale' && x.V.k !== 'keep' && x.c.landing_views >= 50 && maCrm(x.c, D).leads / x.c.landing_views < 0.03).map((x) => x.c.id));
  // 1. verdicts with money at stake
  spent.filter((x) => x.V.k === 'stop' && !lp.has(x.c.id)).forEach((x) => add('bad', +x.c.spend * 3, `${x.c.name}: יקר מדי`, `${x.V.why}. ${x.V.layer ? `השכבה שנשברת: ${x.V.layer}.` : ''} הוצאה ${maMoney(x.c.spend)}, ${maN(x.c.link_clicks)} קליקים, ${maN(x.c.landing_views)} נכנסו לדף, ${maN(maCrm(x.c, D).leads)} לידים.`,
    x.S.k === 'run' ? 'לעצור או להחליף את מה שנשבר לפני שמוסיפים כסף.' : 'כבר לא רץ. לא להפעיל שוב באותה צורה.'));
  spent.filter((x) => x.V.k === 'fix' && !lp.has(x.c.id)).forEach((x) => add('warn', +x.c.spend * 2, `${x.c.name}: יקר מהממוצע`, `${x.V.why}. השכבה החלשה: ${x.V.layer}.`, 'לבדוק את השכבה החלשה לפני הגדלת תקציב.'));
  spent.filter((x) => x.V.k === 'scale').forEach((x) => add('good', +x.c.spend, `${x.c.name}: הכי משתלם`, `${x.V.why}. ${maN(maCrm(x.c, D).leads)} לידים, ${maN(maCrm(x.c, D).met)} פגישות, ${maN(maCrm(x.c, D).signed)} חתימות.${x.V.low ? ' (מעט נתונים, לאשר בעוד שבוע)' : ''}`,
    x.S.k === 'run' ? 'להגדיל תקציב בהדרגה (עד 20% בכל פעם) ולעקוב שהעלות לא קופצת.' : 'כבוי עכשיו. שווה לשקול להפעיל שוב.'));
  // 2. landing page that eats clicks
  mapped.filter((x) => lp.has(x.c.id)).forEach((x) => { const c = x.c, n = maCrm(c, D).leads;
    add('bad', +c.spend * 2.5, `${c.name}: הדף לא ממיר`, `${maMoney(c.spend)} הוצאה. ${maN(c.landing_views)} אנשים נכנסו לדף הנחיתה ורק ${maN(n)} השאירו פרטים (${maPct(n, c.landing_views)})${n ? `, ${maMoney(c.spend / n)} לליד` : ''}. ${c.link_clicks / Math.max(1, c.impr) >= 0.01 ? `המודעה עצמה עובדת (CTR ${maPct(c.link_clicks, c.impr)}), הבעיה בדף.` : `גם המודעה חלשה (CTR ${maPct(c.link_clicks, c.impr)}).`}`,
      x.S.k === 'run' ? 'לבדוק את הטופס בדף (שעובד, קצר, בלי תנאים לפני שאפשר למלא) לפני שמוציאים עוד.' : 'כבר לא רץ. לתקן את הדף לפני שמפעילים שוב.'); });
  // 3. unmapped lead campaigns
  lead.filter((x) => x.V.k === 'map' && +x.c.spend >= 20).forEach((x) => add('warn', +x.c.spend, `${x.c.name}: לא יודעים כמה לידים הביא`, `הוציא ${maMoney(x.c.spend)}, מטא מדווחת ${maN(x.c.leads)} לידים, אבל אין לו מקור ב-Fireberry.`, 'לשייך מקור בטבלה למטה (לחיצה על השורה).'));
  // 4. money that brings no measurable lead
  const other = spent.filter((x) => !maIsLead(x.c)).reduce((a, x) => a + +x.c.spend, 0);
  if (+T.spend > 0 && other / T.spend >= 0.25) add('warn', other * 0.8, 'חלק גדול מהכסף לא מביא ליד שאפשר למדוד', `${maMoney(other)} מתוך ${maMoney(T.spend)} (${maPct(other, +T.spend)}) הלכו לבוסטים, עוקבים ותנועה לאינסטגרם. אין להם ליד ב-Fireberry, אז אי אפשר לדעת אם החזירו את עצמם.`, 'להחליט כמה מהתקציב הוא מיתוג, ולבדוק פעם בחודש כמה לידים "אורגני - אינסטגרם" הגיעו.');
  // 5. leads -> meetings
  const leads = K ? K.leads : mapped.reduce((a, x) => a + maCrm(x.c, D).leads, 0), met = K ? K.met : mapped.reduce((a, x) => a + maCrm(x.c, D).met, 0);
  const lSpend = mapped.reduce((a, x) => a + +x.c.spend, 0);
  if (leads >= 5 && B && B.meetRate > 0) {
    const r = met / leads;
    if (r < B.meetRate * 0.6) add('bad', lSpend, 'מעט לידים מגיעים לפגישה', `${maN(met)} פגישות מתוך ${maN(leads)} לידים (${maPct(met, leads)}), מול ${maPct(B.met, B.n)} בממוצע מאז ${maDate(B.since)}.`, 'לבדוק כמה מהר מתקשרים לליד חדש, ושאלה מסננת בטופס.');
    else if (r >= B.meetRate * 1.3) add('good', lSpend * 0.5, 'יותר לידים מגיעים לפגישה מהרגיל', `${maN(met)} פגישות מתוך ${maN(leads)} לידים (${maPct(met, leads)}), מול ${maPct(B.met, B.n)} בממוצע.`, 'להמשיך באותו קהל ובאותו מסר.');
  } else if (leads >= 5 && met === 0) add('bad', lSpend, 'אף ליד מהקמפיינים עוד לא הגיע לפגישה', `${maN(leads)} לידים, 0 פגישות שהתקיימו.`, 'לוודא שכל ליד חדש מקבל שיחה באותו יום.');
  // 6. trend vs previous period
  if (K && K.prevLeads > 0 && leads >= 0 && lSpend > 0) {
    const lPrev = mapped.reduce((a, x) => a + +((x.c.prev && x.c.prev.spend) || 0), 0), cpl = leads > 0 ? lSpend / leads : null, pcpl = lPrev / K.prevLeads;
    if (cpl != null && pcpl > 0 && Math.abs(cpl / pcpl - 1) >= 0.2) add(cpl < pcpl ? 'good' : 'warn', lSpend * 0.4, cpl < pcpl ? 'הליד התזול מול התקופה הקודמת' : 'הליד התייקר מול התקופה הקודמת',
      `עכשיו ${maMoney(cpl)} לליד (${maMoney(lSpend)} ÷ ${maN(leads)}), קודם ${maMoney(pcpl)} (${maMoney(lPrev)} ÷ ${maN(K.prevLeads)}).`, cpl < pcpl ? 'לזהות מה השתנה ולשמור על זה.' : 'לבדוק איזה קמפיין התייקר (בטבלה למטה, החצים בעמודת עלות לליד).');
  }
  if (+P.spend > 0 && Math.abs(T.spend / P.spend - 1) >= 0.3) add('info', 1, `ההוצאה ${T.spend > P.spend ? 'עלתה' : 'ירדה'} ב-${Math.round(Math.abs(T.spend / P.spend - 1) * 100)}%`, `${maMoney(T.spend)} עכשיו מול ${maMoney(P.spend)} בתקופה הקודמת.`, '');
  // 7. pixel vs CRM
  const pix = mapped.reduce((a, x) => a + (+x.c.leads || 0), 0);
  if (leads > 0 && Math.abs(pix - leads) / leads >= 0.3) add('info', 2, pix < leads ? 'מטא לא רואה את כל הלידים' : 'מטא סופרת יותר לידים ממה שהגיע ל-Fireberry',
    `מטא (פיקסל) ספרה ${maN(pix)}, ב-Fireberry הגיעו ${maN(leads)}.`, pix < leads ? 'כשמטא לא רואה לידים היא לא לומדת למי להראות. כדאי לבדוק את הפיקסל בדפים.' : 'חלק מהלידים במטא הם כפולים או לא נקלטו ב-Fireberry. כדאי לבדוק שהטופס בדף מעביר כל ליד.');
  // 8. organic leads of the same sources
  if (K && K.noCampaign >= 3) add('info', 3, `${maN(K.noCampaign)} לידים מאותם מקורות הגיעו בלי קמפיין`, `בימים שאף קמפיין משויך לא הוציא כסף. מהם ${maN(K.noCampaignMet)} הגיעו לפגישה ו-${maN(K.noCampaignSigned)} חתמו. הם לא נספרו לאף קמפיין כדי לא ליפות את העלות.`, '');
  out.sort((a, b) => ({ bad: 0, warn: 1, good: 2, info: 3 })[a.tone] - ({ bad: 0, warn: 1, good: 2, info: 3 })[b.tone] || b.pri - a.pri);
  const top = out.slice(0, 8);
  const ico = { bad: '🔴', warn: '🟠', good: '🟢', info: 'ℹ️' };
  return `<section class="card ma-fb fade-in"><div class="ma-fb-h"><h3>${ic('trend', 18)} פידבק לשיווק</h3><span class="chip">מחושב מהנתונים בכל טעינה · ${maN(top.length)} נקודות, החשובה ראשונה</span></div>
   ${B ? `<p class="ma-bench">ההשוואה היא לממוצע שלכם מאז ${maDate(B.since)}: <b>${maMoney(B.cpl)} לליד</b> (${maMoney(B.spend)} ÷ ${maN(B.n)}) · <b>${maPct(B.met, B.n)}</b> מהלידים מגיעים לפגישה${B.cpm ? ` · ${maMoney(B.cpm)} לפגישה` : ''}${B.cps ? ` · <b>${maMoney(B.cps)} לחתימה</b>` : ''}${B.be ? ` · נקודת איזון לליד: ${maMoney(B.be)} (הסכם ${maMoney(MA_SIGN_VALUE)} × ${maPct(B.signed, B.n)} חתימות)` : ''}</p>` : '<p class="ma-bench">עוד אין ממוצע להשוואה: צריך לשייך קמפיינים למקור ב-Fireberry.</p>'}
   <ol class="ma-fbl">${top.map((x) => `<li class="${x.tone}"><span class="ma-fbi">${ico[x.tone]}</span><div><b>${esc(x.head)}</b><p>${esc(x.nums)}</p>${x.todo ? `<p class="ma-todo">מה לעשות: ${esc(x.todo)}</p>` : ''}</div></li>`).join('') || '<li class="info"><span class="ma-fbi">ℹ️</span><div>אין משהו בולט בטווח הזה.</div></li>'}</ol></section>`;
}

/* ---- campaign tables by state */
function maSrcName(v, D) { const s = (D.allSources || []).find((x) => x.v === v); return s ? s.n : v; }
function maSrcEdit(c, D) {
  const cur = c.srcs || (c.source ? [c.source] : []);
  if (!D.allSources || !D.allSources.length) return cur.map((s) => esc(maSrcName(s, D))).join(', ') || '—';
  return `<div class="ma-srcs">${cur.map((s) => `<span class="chip">${esc(maSrcName(s, D))}${D.v === 2 ? ` <button type="button" class="ma-x" data-ma-unsrc="${esc(c.id)}" data-s="${esc(s)}" aria-label="הסרה">×</button>` : ''}</span>`).join('')}
    ${D.v === 2 || !cur.length ? `<select class="sel ma-src" data-ma-src="${esc(c.id)}" aria-label="הוספת מקור ב-Fireberry" ${MA.saving === c.id ? 'disabled' : ''}><option value="">${cur.length ? '+ עוד מקור' : '— שיוך מקור —'}</option>${D.allSources.filter((s) => !cur.includes(s.v)).map((s) => `<option value="${esc(s.v)}">${esc(s.n)}</option>`).join('')}</select>` : ''}</div>`;
}
function maRowCells(c, D, V, S) {
  const k = maCrm(c, D), lead = maIsLead(c), pv = c.prev || null, cplNow = k.leads > 0 ? c.spend / k.leads : null, cplPrev = pv && pv.crm > 0 ? pv.spend / pv.crm : null;
  const lpv = c.landing_views > 0 ? c.landing_views : c.link_clicks;
  return `<td>${S ? `<span class="chip ${S.cls}">${esc(S.t)}</span>` : ''}</td><td>${maBudgetTxt(c, D)}</td>
   <td><b>${maMoney(c.spend)}</b>${pv ? `<small class="ma-f">${maDelta(+c.spend, +pv.spend)}</small>` : ''}</td>
   <td>${maPct(c.link_clicks, c.impr)}${maSub(maN(c.link_clicks), maN(c.impr))}</td><td>${maPer(c.spend, c.link_clicks)}</td>
   ${lead ? `<td><b>${maN(k.leads)}</b><small class="ma-f">מטא: ${maN(c.leads)}</small></td>
   <td>${maPct(k.leads, lpv)}${maSub(maN(k.leads), maN(lpv) + (c.landing_views > 0 ? ' בדף' : ' קליקים'))}</td>
   <td><b>${cplNow != null ? maMoney(cplNow) : '—'}</b>${cplNow != null && cplPrev != null ? `<small class="ma-f">${maDelta(cplNow, cplPrev, true)}</small>` : ''}</td>
   <td>${maN(k.met)}${k.booked != null ? `<small class="ma-f">נקבעו ${maN(k.booked)} (${maPct(k.booked, k.leads)} מהלידים)</small>` : ''}</td><td>${maPct(k.met, k.leads)}${maSub(maN(k.met), maN(k.leads))}</td><td>${maPer(c.spend, k.met)}</td>
   <td>${maN(k.signed)}<small class="ma-f">ליד ← חתימה ${maPct(k.signed, k.leads)}</small></td><td>${maPct(k.signed, k.met)}${maSub(maN(k.signed), maN(k.met))}</td><td>${maPer(c.spend, k.signed)}</td>` : `<td colspan="9" class="ma-mute ma-nl">${esc(maObj(c.objective))}: לא מביא ליד שאפשר לספור · ${maN(c.link_clicks)} קליקים ב-${maPer(c.spend, c.link_clicks)} לקליק</td>`}
   <td>${V ? maVChip(V) : ''}</td>`;
}
function maAds(D, sid) {
  return D.ads.filter((a) => a.s === sid).map((a) => `<tr class="ma-ad"><td><div class="ma-nm"><div><b>${esc(a.name || 'מודעה')}</b>${a.title ? `<small>${esc(a.title)}</small>` : ''}${a.quality ? `<small>איכות: ${esc(maRank(a.quality))} · מעורבות: ${esc(maRank(a.engagement))} · המרה: ${esc(maRank(a.conversion))}</small>` : ''}</div></div></td>
    <td>${maSt(a.st)}</td><td>${a.form ? 'טופס לידים' : a.link ? 'דף נחיתה' : ''}</td><td>${maMoney(a.spend)}</td><td>${maPct(a.link_clicks, a.impr)}${maSub(maN(a.link_clicks), maN(a.impr))}</td><td>${maPer(a.spend, a.link_clicks)}</td><td>מטא: ${maN(a.leads)}</td><td colspan="9"></td></tr>`).join('');
}
function maSets(D, cid) {
  return D.adsets.filter((s) => s.c === cid).map((s) => {
    const o = MA.open['s' + s.id];
    return `<tr class="ma-set" data-ma-open="s${esc(s.id)}"><td><span class="ma-tog">${o ? '▾' : '◂'}</span> ${esc(s.name || 'קבוצת מודעות')}</td><td>${maSt(s.st)}</td><td>${s.daily ? maMoney(s.daily / 100) + ' ליום' : '—'}</td><td>${maMoney(s.spend)}</td><td>${maPct(s.link_clicks, s.impr)}${maSub(maN(s.link_clicks), maN(s.impr))}</td><td>${maPer(s.spend, s.link_clicks)}</td><td>מטא: ${maN(s.leads)}</td><td colspan="9"></td></tr>${o ? maAds(D, s.id) : ''}`;
  }).join('');
}
function maTable(rows, D, title, sub) {
  if (!rows.length) return '';
  const head = `<th>קמפיין</th><th>מצב</th><th>תקציב</th><th>הוצאה</th><th>CTR</th><th>עלות לקליק</th><th>לידים ב-Fireberry</th><th>קליק ← ליד</th><th>עלות לליד</th><th>פגישות</th><th>ליד ← פגישה</th><th>עלות לפגישה</th><th>חתימות</th><th>פגישה ← חתימה</th><th>עלות לחתימה</th><th>ציון</th>`;
  const body = rows.map((x) => { const c = x.c, o = MA.open['c' + c.id];
    return `<tr class="ma-camp" data-ma-open="c${esc(c.id)}"><td class="ma-cn"><span class="ma-tog">${o ? '▾' : '◂'}</span> <b>${esc(c.name || 'קמפיין')}</b><small>${esc(maAccName(c.acc))} · ${esc(maObj(c.objective))}${c.first ? ` · ${maDate(c.first)}–${maDate(c.last)}` : ''}</small></td>${maRowCells(c, D, x.V, x.S)}</tr>
      ${o ? `<tr class="ma-map"><td colspan="16"><b>מקור ב-Fireberry:</b> ${maSrcEdit(c, D)} <span class="ma-mute">ליד נספר לקמפיין אם נכנס מהמקור הזה ביום שהקמפיין הוציא כסף או עד 7 ימים אחרי (כמו חלון הייחוס של מטא).</span></td></tr>${maSets(D, c.id)}` : ''}`; }).join('');
  const sp = rows.reduce((a, x) => a + +x.c.spend, 0), L = rows.filter((x) => maIsLead(x.c));
  const lsp = L.reduce((a, x) => a + +x.c.spend, 0), ld = L.reduce((a, x) => a + maCrm(x.c, D).leads, 0), mt = L.reduce((a, x) => a + maCrm(x.c, D).met, 0), sg = L.reduce((a, x) => a + maCrm(x.c, D).signed, 0);
  const ck = rows.reduce((a, x) => a + +x.c.link_clicks, 0), im = rows.reduce((a, x) => a + +x.c.impr, 0);
  const tot = `<tr class="ma-tot"><td><b>סה״כ (${maN(rows.length)})</b></td><td></td><td></td><td><b>${maMoney(sp)}</b></td><td>${maPct(ck, im)}</td><td>${maPer(sp, ck)}</td><td><b>${maN(ld)}</b></td><td></td><td><b>${maPer(lsp, ld)}</b>${maDiv(maMoney(lsp), maN(ld))}</td><td>${maN(mt)}</td><td>${maPct(mt, ld)}${maSub(maN(mt), maN(ld))}</td><td>${maPer(lsp, mt)}</td><td>${maN(sg)}<small class="ma-f">ליד ← חתימה ${maPct(sg, ld)}</small></td><td>${maPct(sg, mt)}${maSub(maN(sg), maN(mt))}</td><td>${maPer(lsp, sg)}</td><td></td></tr>`;
  return `<h3 class="ma-h">${title} <small>${sub}</small></h3><div class="tbl-wrap fade-in ma-tbl"><table><thead><tr>${head}</tr></thead><tbody>${body}${tot}</tbody></table></div>`;
}

function vMeta() {
  if (!isMgr()) return `<div class="nudge">המסך הזה למנהלים בלבד.</div>`;
  maLoad(false);
  const [f, t] = maRange(), D = MA.data;
  const ranges = [['today', 'היום'], ['yest', 'אתמול'], ['7', '7 ימים'], ['30', '30 יום'], ['month', 'החודש'], ['prev', 'חודש שעבר'], ['all', `מ-${maDate(maSince())}`], ['custom', 'טווח אחר']];
  const accs = D && D.campaigns ? [...new Set(D.campaigns.map((c) => c.acc).filter(Boolean))] : [];
  const head = `<div class="head fade-in"><div><h1>Meta: קמפיינים</h1><p>${maDate(f)}${f !== t ? ' עד ' + maDate(t) : ''} · כל חשבונות המודעות, מול הלידים, הפגישות והחתימות ב-Fireberry${D && D.config && D.config.last_run && D.config.last_run.at ? ` · סונכרן ${kWhen(D.config.last_run.at)} (כל 10 דקות)` : ''}</p></div></div>
   <div class="toolbar">${ranges.map(([k, n]) => `<button type="button" class="pill ${MA.range === k ? 'on' : ''}" data-ma-range="${k}">${n}</button>`).join('')}
   ${MA.range === 'custom' ? `<input type="date" class="sel" data-ma-d="from" value="${esc(MA.from || f)}" max="${maToday()}" aria-label="מתאריך"><input type="date" class="sel" data-ma-d="to" value="${esc(MA.to || t)}" max="${maToday()}" aria-label="עד תאריך">` : ''}
   <button type="button" class="pill ma-cmp-b ${MA.cmpOn ? 'on' : ''}" data-ma-cmp aria-pressed="${MA.cmpOn}">${ic('trend', 15)} השוואה לשבוע שעבר</button>
   ${typeof IGB !== 'undefined' && !IGB.on ? `<button type="button" class="pill ma-cmp-b" data-igb-on>${ic('users', 15)} בוסטים ועוקבים</button>` : ''}</div>
   ${accs.length > 1 ? `<div class="toolbar ma-accs"><span class="ma-mute">חשבון:</span>${[['all', 'הכל'], ...accs.map((a) => [a, maAccName(a)])].map(([k, n]) => `<button type="button" class="pill ${MA.acc === k ? 'on' : ''}" data-ma-acc="${esc(k)}">${esc(n)}</button>`).join('')}</div>` : ''}`;
  const kwk = typeof kwkSec === 'function' ? kwkSec() : '';   // weekly cost per signing report (0150), independent of the range above
  if (MA.err) return head + kwk + `<div class="nudge">הנתונים לא נטענו (${esc(MA.err)}).</div>`;
  if (!D || MA.key !== f + '|' + t) return head + kwk + `<div class="more-note">טוען נתונים מ-Meta…</div>`;
  const hasData = D.campaigns.length || (D.config && D.config.backfill && D.config.backfill.next);
  if (!hasData) return head + kwk + maWaiting(D);
  const all = D.campaigns.filter((c) => MA.acc === 'all' || c.acc === MA.acc).map((c) => ({ c, S: maState(c, D), V: maVerdict(c, D) }));
  const run = all.filter((x) => x.S.k === 'run'), spentOff = all.filter((x) => x.S.k !== 'run' && +x.c.spend > 0), idle = all.filter((x) => x.S.k !== 'run' && !(+x.c.spend > 0));
  const vOrd = { stop: 0, fix: 1, map: 2, scale: 3, keep: 4, wait: 5, info: 6 };
  run.sort((a, b) => vOrd[a.V.k] - vOrd[b.V.k] || b.c.spend - a.c.spend);
  const accNote = MA.acc !== 'all' ? `<div class="nudge">מוצג רק חשבון <b>${esc(maAccName(MA.acc))}</b>. השורה התחתונה והפידבק מחושבים רק ממנו.</div>` : '';
  const Dv = MA.acc === 'all' ? D : Object.assign({}, D, { totals: maSumTotals(all), prevTotals: maSumPrev(all), crmTotals: null });
  if (MA.cmpOn) maCmpLoad(false);
  return head + maRecon(D) + kwk + (MA.cmpOn ? maCmp() : '') + (typeof igbSec === 'function' ? igbSec(f, t) : '') + (D.v !== 2 ? `<div class="nudge">חסר עדכון מסד הנתונים 0070: מוצגים רק נתוני מטא, בלי שיוך מדויק ל-Fireberry.</div>` : '') + accNote + maNow(all, D) + maBottom(all, Dv) + maFeedback(all, Dv)
    + maTable(run, D, `${ic('bolt', 18)} רצים עכשיו`, 'הבעייתי ראשון · לחיצה על שורה: מקור ב-Fireberry, קבוצות מודעות ומודעות')
    + maTable(spentOff, D, 'הוציאו כסף בטווח ועצרו', 'לפי הוצאה, הגבוה ראשון')
    + (idle.length ? `<details class="ma-idle" ${MA.showOld ? 'open' : ''}><summary><b>${maN(idle.length)} קמפיינים בלי הוצאה בטווח</b> <span class="ma-mute">(דולקים במטא אבל לא מוציאים)</span></summary><ul>${idle.map((x) => `<li>${esc(x.c.name)} <span class="ma-mute">· ${esc(maAccName(x.c.acc))} · ${esc(x.S.t)}</span></li>`).join('')}</ul></details>` : '')
    + `<details class="card ma-defs"><summary><b>איך כל מספר נספר</b></summary>
   <p><b>הוצאה, חשיפות, קליקים, לידים לפי מטא:</b> בדיוק כמו ב-Ads Manager (לפני מע״מ), לפי ימי החשבון. כל יום מוצלב מול הסיכום של Meta עצמה לכל חשבון, ואם יש פער הוא מופיע באדום למעלה.</p>
   <p><b>מצב:</b> "רץ עכשיו" = דולק והוציא כסף היום או אתמול. "דולק במטא, לא מוציא" = מסומן פעיל אבל לא הוציא יומיים ומעלה (בוסט שנגמר, תקציב שנגמר, מודעה שנעצרה). "כבוי" = מושהה.</p>
   <p><b>לידים ב-Fireberry:</b> לידים מהמקור ששויך לקמפיין, שנכנסו ביום שהקמפיין הוציא כסף או עד 7 ימים אחרי (חלון הייחוס של מטא). ליד נספר לקמפיין אחד בלבד (אם כמה מתאימים, לזה שהוציא כסף הכי קרוב ללידה של הליד). לידים מאותו מקור בימים בלי קמפיין לא נספרים לו.</p>
   <p><b>CTR</b> = קליקים לקישור ÷ חשיפות. <b>קליק ← ליד</b> = לידים ÷ כניסות לדף (או קליקים אם אין נתון כניסות). <b>עלות לליד / לפגישה / לחתימה</b> = הוצאת הקמפיין ÷ המספר.</p>
   <p><b>פגישות:</b> מתוך הלידים בטווח, כמה הגיעו לפגישת אפיון (הגיע וחתם / פולואפ / הגיע ולא חתם). <b>חתימות:</b> כמה חתמו, גם אם זה קרה אחרי הטווח.</p>
   <p><b>ציון:</b> מול הממוצע שלכם מאז ${maDate(maSince())} (לא מול מספר כללי). להגדיל = עד 80% מהעלות הממוצעת לליד עם 5 לידים ומעלה · להשאיר = עד 125% · לתקן = יקר יותר · לעצור = פי 2 מהממוצע, או פי 3 מהממוצע שהוצא בלי אף ליד · מוקדם לשפוט = פחות מ-3 ימים או 1,000 חשיפות. "מעט נתונים" = פחות מ-30 לידים.</p>
   <p><b>נקודת איזון לליד</b> = ${maMoney(MA_SIGN_VALUE)} להסכם ליווי × אחוז הלידים שחותמים. ליד שעולה יותר מזה מפסיד כסף על ההסכם עצמו (לפני רווח מהעסקה).</p>
  </details>`;
}
function maSumTotals(rows) { const s = (k) => rows.reduce((a, x) => a + (+x.c[k] || 0), 0); return { spend: s('spend'), impr: s('impr'), link_clicks: s('link_clicks'), leads: s('leads') }; }
function maSumPrev(rows) { const s = (k) => rows.reduce((a, x) => a + (+(x.c.prev && x.c.prev[k]) || 0), 0); return { spend: s('spend'), impr: s('impr'), link_clicks: s('link_clicks'), leads: s('leads') }; }
function maSaveSrc(id, list) {
  MA.saving = id; render();
  const p = __LIVE.setMetaSources ? __LIVE.setMetaSources(id, list) : __LIVE.setMetaSource(id, list[0] || null);
  p.then(() => { toast('השיוך נשמר'); maLoad(true); }, (err) => toast('השמירה נכשלה: ' + String(err && err.message || err)))
    .finally(() => { MA.saving = ''; if (cur() === 'meta' || cur() === 'marketing') render(); });
}
document.addEventListener('click', (e) => {
  if (cur() !== 'meta' && cur() !== 'marketing') return;
  const r = e.target.closest('[data-ma-range]');
  if (r) { MA.range = r.dataset.maRange; if (MA.range === 'custom' && !MA.from) { MA.from = maShift(maToday(), -13); MA.to = maToday(); } render(); return; }
  if (e.target.closest('[data-ma-cmp]')) { MA.cmpOn = !MA.cmpOn; render(); return; }
  const cm = e.target.closest('[data-ma-cmpm]');
  if (cm) { MA.cmpMode = cm.dataset.maCmpm; render(); return; }
  const a = e.target.closest('[data-ma-acc]');
  if (a) { MA.acc = a.dataset.maAcc; render(); return; }
  const u = e.target.closest('[data-ma-unsrc]');
  if (u && MA.data) { const c = MA.data.campaigns.find((x) => x.id === u.dataset.maUnsrc); if (c) maSaveSrc(c.id, (c.srcs || []).filter((s) => s !== u.dataset.s)); return; }
  if (e.target.closest('select,option,input,summary')) return;
  const o = e.target.closest('[data-ma-open]');
  if (o) { const k = o.dataset.maOpen; if (MA.open[k]) delete MA.open[k]; else MA.open[k] = 1; render(); }
});
document.addEventListener('toggle', (e) => { if (e.target && e.target.classList && e.target.classList.contains('ma-idle')) MA.showOld = e.target.open; }, true);
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || (cur() !== 'meta' && cur() !== 'marketing')) return;
  if (t.dataset && t.dataset.maD) { MA[t.dataset.maD] = t.value; render(); return; }
  if (t.dataset && t.dataset.maSrc && t.value && MA.data) {
    const c = MA.data.campaigns.find((x) => x.id === t.dataset.maSrc); if (!c) return;
    maSaveSrc(c.id, MA.data.v === 2 ? [...new Set([...(c.srcs || []), t.value])] : [t.value]);
  }
});

/* ---- "עלות לחתימה" (Orel 2026-11-23: "take the exact numbers from the Meta campaigns, both the spend and what each result cost").
   Replaces the demo screen (typed-in spend, sample leads). Every shekel is Meta's own spend per campaign, to the agora, for the chosen range;
   leads / meetings / signings are the same Fireberry funnel as the Meta screen. Two bottom lines: lead campaigns only, and all Meta spend. */
function vMarketingLive() {
  if (!isMgr()) return `<div class="nudge">המסך הזה למנהלים בלבד.</div>`;
  maLoad(false);
  const [f, t] = maRange(), D = MA.data;
  const ranges = [['7', '7 ימים'], ['30', '30 יום'], ['month', 'החודש'], ['prev', 'חודש שעבר'], ['all', `מ-${maDate(maSince())}`], ['custom', 'טווח אחר']];
  const head = `<div class="head fade-in"><div><h1>עלות לחתימה</h1><p>${maDate(f)}${f !== t ? ' עד ' + maDate(t) : ''} · ההוצאה בדיוק כמו ב-Meta (לפני מע״מ), לכל קמפיין · לידים, פגישות וחתימות מ-Fireberry</p></div></div>
   <div class="toolbar">${ranges.map(([k, n]) => `<button type="button" class="pill ${MA.range === k ? 'on' : ''}" data-ma-range="${k}">${n}</button>`).join('')}
   ${MA.range === 'custom' ? `<input type="date" class="sel" data-ma-d="from" value="${esc(MA.from || f)}" max="${maToday()}" aria-label="מתאריך"><input type="date" class="sel" data-ma-d="to" value="${esc(MA.to || t)}" max="${maToday()}" aria-label="עד תאריך">` : ''}</div>`;
  if (MA.err) return head + `<div class="nudge">הנתונים לא נטענו (${esc(MA.err)}).</div>`;
  if (!D || MA.key !== f + '|' + t) return head + `<div class="more-note">טוען נתונים מ-Meta…</div>`;
  const m2 = (x) => maMoney(x, 2), per = (a, b) => (b > 0 && a > 0 ? m2(a / b) : '—');
  const C = D.campaigns.filter((c) => +c.spend > 0);
  const L = C.filter((c) => maIsLead(c) && ((c.srcs && c.srcs.length) || c.source)).sort((a, b) => b.spend - a.spend);
  const U = C.filter((c) => maIsLead(c) && !((c.srcs && c.srcs.length) || c.source));
  const O = C.filter((c) => !maIsLead(c));
  const sum = (A, k) => A.reduce((a, c) => a + (+c[k] || 0), 0), crm = (A, k) => A.reduce((a, c) => a + (+(maCrm(c, D)[k]) || 0), 0);
  const total = +D.totals.spend || 0, lSp = sum(L, 'spend'), ld = crm(L, 'leads'), mt = crm(L, 'met'), sg = crm(L, 'signed');
  const row = (c) => { const k = maCrm(c, D); return `<tr><td class="ma-cn"><b>${esc(c.name)}</b><small>${esc(maAccName(c.acc))} · ${esc((c.srcs || []).map((s) => maSrcName(s, D)).join(' + '))}</small></td>
    <td><b>${m2(c.spend)}</b></td><td>${maN(k.leads)}</td><td>${maN(k.met)}</td><td>${maN(k.signed)}</td><td>${per(+c.spend, k.leads)}</td><td>${per(+c.spend, k.met)}</td><td><b>${per(+c.spend, k.signed)}</b></td></tr>`; };
  const grp = (A, label) => A.length ? `<tr class="ma-sub"><td class="ma-cn"><b>${label}</b><small>${A.map((c) => esc(c.name)).join(' · ')}</small></td><td><b>${m2(sum(A, 'spend'))}</b></td><td colspan="6" class="ma-mute ma-nl">אין ליד שאפשר לייחס ב-Fireberry</td></tr>` : '';
  const tbl = `<div class="tbl-wrap fade-in ma-tbl"><table><thead><tr><th>קמפיין</th><th>הוצאה במטא</th><th>לידים</th><th>פגישות שהתקיימו</th><th>חתימות</th><th>עלות לליד</th><th>עלות לפגישה</th><th>עלות לחתימה</th></tr></thead><tbody>
    ${L.map(row).join('')}
    <tr class="ma-tot"><td><b>סה״כ קמפייני לידים (${maN(L.length)})</b></td><td><b>${m2(lSp)}</b></td><td><b>${maN(ld)}</b></td><td><b>${maN(mt)}</b></td><td><b>${maN(sg)}</b></td><td><b>${per(lSp, ld)}</b></td><td><b>${per(lSp, mt)}</b></td><td><b>${per(lSp, sg)}</b></td></tr>
    ${grp(U, 'קמפייני לידים בלי מקור ב-Fireberry')}${grp(O, 'בוסטים, עוקבים ותנועה')}
    <tr class="ma-tot"><td><b>סה״כ כל ההוצאה במטא</b><small class="ma-f">כל ${maN(C.length)} הקמפיינים בכל החשבונות · שווה לסיכום של Meta</small></td><td><b>${m2(total)}</b></td><td>${maN(ld)}</td><td>${maN(mt)}</td><td>${maN(sg)}</td><td>${per(total, ld)}</td><td>${per(total, mt)}</td><td><b>${per(total, sg)}</b></td></tr></tbody></table></div>`;
  const check = Math.abs(sum(C, 'spend') - total) < 0.005 ? '' : `<div class="nudge ma-alert">סכום הקמפיינים (${m2(sum(C, 'spend'))}) שונה מסה״כ ההוצאה (${m2(total)}).</div>`;
  return head + maRecon(D) + (D.v !== 2 ? `<div class="nudge">חסר עדכון מסד הנתונים 0070.</div>` : '') + check + `
   <div class="grid g-3 stagger ma-kpis">${kKpi(m2(total), 'הוצאה כוללת במטא', `קמפייני לידים ${m2(lSp)} · אחר ${m2(total - lSp)}`)}
    ${kKpi(per(lSp, sg), 'עלות לחתימה (קמפייני לידים)', `${m2(lSp)} ÷ ${maN(sg)} חתימות`)}
    ${kKpi(per(total, sg), 'עלות לחתימה (כל ההוצאה)', `${m2(total)} ÷ ${maN(sg)} חתימות`)}</div>
   <h3 class="ma-h">לפי קמפיין <small>הוצאה מדויקת מ-Meta עד האגורה · חתימות נספרות גם אם קרו אחרי הטווח</small></h3>${tbl}
   <p class="more-note">ליד נספר לקמפיין אם נכנס מהמקור ששויך לו ב-Fireberry ביום שהקמפיין הוציא כסף או עד 7 ימים אחרי (כמו חלון הייחוס של מטא). השיוך נעשה במסך "Meta: קמפיינים".</p>`;
}

/* ---- "השוואה לשבוע שעבר" (Orel 2026-11-23): two separate meta_report2 calls, one per week, counted by exactly the same rules as the
   bottom line, so both sides can be checked by hand. Two modes: the last 7 days vs the 7 before them, or this week (Sunday to today)
   vs the same days of last week (Sunday to the same weekday). Respects the account filter. */
MA.cmpOn = false; MA.cmpMode = '7'; MA.cmp = { key: '', a: null, b: null, loading: false, err: '' };
function maCmpRanges() {
  const t = maToday();
  if (MA.cmpMode === 'wk') { const dow = new Date(t + 'T12:00:00Z').getUTCDay(), s = maShift(t, -dow); return [[s, t], [maShift(s, -7), maShift(t, -7)]]; }
  return [[maShift(t, -6), t], [maShift(t, -13), maShift(t, -7)]];
}
function maCmpLoad(force) {
  const [A, B] = maCmpRanges(), k = A.join('|') + '#' + B.join('|');
  if (MA.cmp.loading || (!force && MA.cmp.key === k && MA.cmp.a)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.metaReport) { MA.cmp.err = 'not_live'; return; }
  MA.cmp.loading = true; MA.cmp.err = '';
  Promise.all([__LIVE.metaReport(A[0], A[1]), __LIVE.metaReport(B[0], B[1])])
    .then(([a, b]) => { MA.cmp.a = a; MA.cmp.b = b; MA.cmp.key = k; }, (e) => { MA.cmp.err = String(e && e.message || e); })
    .finally(() => { MA.cmp.loading = false; if (cur() === 'meta') render(); });
}
function maAgg(D) {   // the bottom-line numbers of one report, for the chosen account
  const C = (D.campaigns || []).filter((c) => MA.acc === 'all' || c.acc === MA.acc);
  const L = C.filter((c) => maIsLead(c) && ((c.srcs && c.srcs.length) || c.source));
  const K = MA.acc === 'all' ? D.crmTotals : null, sum = (rows, f) => rows.reduce((a, c) => a + (+f(c) || 0), 0);
  const spend = sum(C, (c) => c.spend), lSpend = sum(L, (c) => c.spend);
  const leads = K ? +K.leads : sum(L, (c) => maCrm(c, D).leads), met = K ? +K.met : sum(L, (c) => maCrm(c, D).met), signed = K ? +K.signed : sum(L, (c) => maCrm(c, D).signed);
  const booked = K ? K.booked : (L.every((c) => maCrm(c, D).booked != null) ? sum(L, (c) => maCrm(c, D).booked) : null);
  return { C, spend, lSpend, other: spend - lSpend, leads, booked, met, signed, px: sum(L, (c) => c.leads), impr: sum(C, (c) => c.impr), ck: sum(C, (c) => c.link_clicks), lck: sum(L, (c) => (+c.landing_views > 0 ? c.landing_views : c.link_clicks)) };
}
function maCmp() {
  const [A, B] = maCmpRanges(), lbl = (r) => `${maDate(r[0])}–${maDate(r[1])}`;
  const modes = `<div class="toolbar ma-cmp-m">${[['7', '7 הימים האחרונים מול 7 שלפניהם'], ['wk', 'השבוע (מיום א׳) מול אותם ימים בשבוע שעבר']].map(([k, n]) => `<button type="button" class="pill ${MA.cmpMode === k ? 'on' : ''}" data-ma-cmpm="${k}">${n}</button>`).join('')}</div>`;
  const top = `<section class="ma-sec card ma-cmp fade-in"><h3 class="ma-h">${ic('trend', 18)} השוואה לשבוע שעבר <small>השבוע ${lbl(A)} מול שבוע שעבר ${lbl(B)}${MA.acc !== 'all' ? ` · חשבון ${esc(maAccName(MA.acc))}` : ''}</small></h3>${modes}`;
  if (MA.cmp.err) return top + `<div class="nudge">ההשוואה לא נטענה (${esc(MA.cmp.err)}).</div></section>`;
  if (!MA.cmp.a || MA.cmp.key !== A.join('|') + '#' + B.join('|')) return top + `<div class="more-note">טוען את שני השבועות…</div></section>`;
  const a = maAgg(MA.cmp.a), b = maAgg(MA.cmp.b);
  const div = (x, y) => (y > 0 ? x / y : null);
  const rows = [
    ['הוצאה כוללת במטא', maMoney(a.spend, 2), maMoney(b.spend, 2), a.spend, b.spend, true, 'כל החשבונות, כל הקמפיינים'],
    ['הוצאה על קמפייני לידים', maMoney(a.lSpend, 2), maMoney(b.lSpend, 2), a.lSpend, b.lSpend, null, ''],
    ['הוצאה על בוסטים, עוקבים ותנועה', maMoney(a.other, 2), maMoney(b.other, 2), a.other, b.other, true, ''],
    ['לידים ב-Fireberry מהקמפיינים', maN(a.leads), maN(b.leads), a.leads, b.leads, false, `מטא דיווחה ${maN(a.px)} מול ${maN(b.px)} (פיקסל)`],
    ['עלות לליד', maPer(a.lSpend, a.leads), maPer(b.lSpend, b.leads), div(a.lSpend, a.leads), div(b.lSpend, b.leads), true, `${maMoney(a.lSpend)} ÷ ${maN(a.leads)} מול ${maMoney(b.lSpend)} ÷ ${maN(b.leads)}`],
    ...(a.booked != null && b.booked != null ? [['פגישות שנקבעו', maN(a.booked), maN(b.booked), a.booked, b.booked, false, 'מתוך הלידים של אותו שבוע'], ['ליד ← פגישה שנקבעה', maPct(a.booked, a.leads), maPct(b.booked, b.leads), div(a.booked, a.leads), div(b.booked, b.leads), false, '']] : []),
    ['פגישות שהתקיימו', maN(a.met), maN(b.met), a.met, b.met, false, `ליד ← פגישה ${maPct(a.met, a.leads)} מול ${maPct(b.met, b.leads)}`],
    ['ליד ← פגישה שהתקיימה', maPct(a.met, a.leads), maPct(b.met, b.leads), div(a.met, a.leads), div(b.met, b.leads), false, `${maN(a.met)}/${maN(a.leads)} מול ${maN(b.met)}/${maN(b.leads)}`],
    ['עלות לפגישה', maPer(a.lSpend, a.met), maPer(b.lSpend, b.met), div(a.lSpend, a.met), div(b.lSpend, b.met), true, ''],
    ['חתימות', maN(a.signed), maN(b.signed), a.signed, b.signed, false, 'מהלידים של אותו שבוע'],
    ['פגישה ← חתימה', maPct(a.signed, a.met), maPct(b.signed, b.met), div(a.signed, a.met), div(b.signed, b.met), false, ''],
    ['קליק ← ליד', maPct(a.leads, a.lck), maPct(b.leads, b.lck), div(a.leads, a.lck), div(b.leads, b.lck), false, `קמפייני לידים: ${maN(a.leads)}/${maN(a.lck)} מול ${maN(b.leads)}/${maN(b.lck)} כניסות לדף`],
    ['CTR (לחצו על הקישור)', maPct(a.ck, a.impr), maPct(b.ck, b.impr), div(a.ck, a.impr), div(b.ck, b.impr), false, `${maN(a.ck)} / ${maN(a.impr)} מול ${maN(b.ck)} / ${maN(b.impr)}`],
    ['עלות לקליק', maPer(a.spend, a.ck), maPer(b.spend, b.ck), div(a.spend, a.ck), div(b.spend, b.ck), true, ''],
  ];
  const tr = ([n, va, vb, x, y, low, sub]) => `<tr><td><b>${n}</b>${sub ? `<small class="ma-f">${sub}</small>` : ''}</td><td><b>${va}</b></td><td>${vb}</td><td>${low === null ? '' : (y > 0 && x != null ? maDelta(x, y, low) : (x > 0 && !(y > 0) ? '<span class="ma-d">חדש</span>' : '—'))}</td></tr>`;
  // per campaign: every campaign that spent in either week
  const bm = {}; b.C.forEach((c) => { bm[c.id] = c; }); const am = {}; a.C.forEach((c) => { am[c.id] = c; });
  const ids = [...new Set([...a.C, ...b.C].filter((c) => +c.spend > 0).map((c) => c.id))];
  const camp = ids.map((id) => { const x = am[id] || {}, y = bm[id] || {}; const xl = am[id] ? maCrm(x, MA.cmp.a).leads : 0, yl = bm[id] ? maCrm(y, MA.cmp.b).leads : 0;
    return { n: x.name || y.name, lead: maIsLead(x.name ? x : y), sa: +x.spend || 0, sb: +y.spend || 0, la: xl, lb: yl, ma: am[id] ? maCrm(x, MA.cmp.a).met : 0, mb: bm[id] ? maCrm(y, MA.cmp.b).met : 0 }; })
    .sort((p, q) => q.sa + q.sb - (p.sa + p.sb));
  const ctr = (r) => `<tr><td class="ma-cn">${esc(r.n || '')}${r.lead ? '' : '<small>בוסט / עוקבים / תנועה</small>'}</td><td>${maMoney(r.sa, 2)}</td><td>${maMoney(r.sb, 2)}</td><td>${r.lead ? `${maN(r.la)} / ${maN(r.lb)}` : '—'}</td><td>${r.lead ? `${maPer(r.sa, r.la)} / ${maPer(r.sb, r.lb)} ${r.la > 0 && r.lb > 0 ? maDelta(r.sa / r.la, r.sb / r.lb, true) : ''}` : '—'}</td><td>${r.lead ? `${maPct(r.ma, r.la)} / ${maPct(r.mb, r.lb)}` : '—'}</td></tr>`;
  const sentence = (() => {
    const p = [], d = (x, y) => (y > 0 ? Math.round((x - y) / y * 100) : null);
    const ds = d(a.spend, b.spend), dl = d(a.leads, b.leads), dc = a.leads > 0 && b.leads > 0 ? d(a.lSpend / a.leads, b.lSpend / b.leads) : null;
    if (ds != null) p.push(`ההוצאה ${ds > 0 ? 'עלתה' : ds < 0 ? 'ירדה' : 'לא השתנתה'}${ds ? ` ב-${Math.abs(ds)}%` : ''} (${maMoney(a.spend)} מול ${maMoney(b.spend)})`);
    if (dl != null) p.push(`הלידים ${dl > 0 ? 'עלו' : dl < 0 ? 'ירדו' : 'לא השתנו'}${dl ? ` ב-${Math.abs(dl)}%` : ''} (${maN(a.leads)} מול ${maN(b.leads)})`);
    else if (a.leads > 0) p.push(`${maN(a.leads)} לידים השבוע, לעומת 0 בשבוע שעבר`);
    if (dc != null && dc) p.push(`ליד ${dc > 0 ? 'התייקר' : 'הוזל'} ב-${Math.abs(dc)}% (${maPer(a.lSpend, a.leads)} מול ${maPer(b.lSpend, b.leads)})`);
    return p.length ? `<div class="ma-bench"><b>בשורה אחת:</b> ${p.join(' · ')}.</div>` : '';
  })();
  return top + sentence + `<div class="tbl-wrap ma-tbl"><table><thead><tr><th></th><th>השבוע<small class="ma-f">${lbl(A)}</small></th><th>שבוע שעבר<small class="ma-f">${lbl(B)}</small></th><th>שינוי</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
   ${camp.length ? `<h3 class="ma-h">לפי קמפיין <small>כל קמפיין שהוציא כסף באחד השבועות · הגבוה ראשון</small></h3><div class="tbl-wrap ma-tbl"><table><thead><tr><th>קמפיין</th><th>הוצאה השבוע</th><th>הוצאה שבוע שעבר</th><th>לידים (השבוע / שעבר)</th><th>עלות לליד (השבוע / שעבר)</th><th>ליד ← פגישה (השבוע / שעבר)</th></tr></thead><tbody>${camp.map(ctr).join('')}</tbody></table></div>` : ''}
   <p class="ma-mute ma-cmp-n">החץ ירוק כשהשינוי טוב (יותר לידים, ליד זול יותר) ואדום כשהוא רע. פגישות וחתימות נספרות מהלידים שנכנסו באותו שבוע, ולכן לשבוע הנוכחי עוד לא היה זמן להגיע לפגישה: ההשוואה שלהן מתייצבת אחרי כמה ימים.</p></section>`;
}
