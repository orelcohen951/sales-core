// ---- live: weekly campaign report on the Meta screen (Orel 2026-11-27, agent 5; 0150 + edge fn campaign-weekly)
// Read only: cost per signing for every Meta campaign and Or's Instagram as one channel, with the rule-based
// recommendation from the database (private.kwk_rec). Shows the last saved weekly report (with Claude's summary) when
// there is one, otherwise the live numbers for the last 7 days (no AI). Managers only. Nothing here changes Meta.
var KWK = { on: false, list: null, prev: null, err: '', loading: false, show: 'last' };
var KWK_CHIP = { up: 'ok', restart: 'ok', hold: '', down: 'late', little: 'cold', off: 'cold', map: 'warm' };
var KWK_ORD = { down: 0, up: 1, restart: 2, map: 3, hold: 4, little: 5, off: 6 };
function kwkLoad() {
  if (KWK.loading || KWK.list || KWK.err) return;
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.kwkList) { KWK.err = 'not_live'; return; }
  KWK.loading = true;
  Promise.all([__LIVE.kwkList(4), __LIVE.kwkPreview(null)]).then(([l, p]) => { KWK.list = l || { reports: [] }; KWK.prev = p; },
    (e) => { KWK.err = String(e && e.message || e); }).finally(() => { KWK.loading = false; if (cur() === 'meta') render(); });
}
function kwkPer(sp, n) { return n > 0 ? maMoney(sp / n) : '—'; }
function kwkUnit(u, ai) {
  const r = u.rec || {}, w = u.w || {}, q = u.q || {}, line = ai && (ai.units || []).find((x) => String(x.id) === String(u.id));
  return `<li class="kwk-u ${esc(r.k || '')}"><div class="kwk-uh"><b>${esc(u.name || u.id)}</b>${u.acc ? ` <small class="ma-mute">${esc(maAccName(u.acc))}</small>` : u.camps ? ` <small class="ma-mute">${maN(u.camps)} קמפיינים</small>` : ''}
    <span class="chip ${KWK_CHIP[r.k] || ''}">${esc(r.t || '')}</span></div>
    <p>${esc(r.why || '')}</p>${line ? `<p class="kwk-ai">${esc(line.line)}</p>` : ''}
    <div class="kwk-n"><span>השבוע: ${maMoney(+w.spend || 0)} · ${maN(w.leads || 0)} לידים · ${maN(w.met || 0)} הגיעו</span>
    <span>90 יום: ${maMoney(+q.spend || 0)} · ${maN(q.leads || 0)} לידים · ${maN(q.met || 0)} הגיעו · ${maN(q.signed || 0)} חתמו · <b>${kwkPer(+q.spend, q.signed)} לחתימה</b></span></div></li>`;
}
function kwkSec() {
  if (!isMgr()) return '';
  kwkLoad();
  const last = KWK.list && KWK.list.reports && KWK.list.reports[0];
  const useLast = KWK.show === 'last' && last;
  const D = useLast ? last.data : KWK.prev, ai = useLast && last.ai && !last.ai.error ? last.ai : null;
  const cfg = KWK.list && KWK.list.config;
  const head = `<div class="ma-fb-h"><h3>${ic('coin', 18)} דוח שבועי: עלות לחתימה לכל קמפיין</h3>
    <div class="toolbar">${last ? `<button type="button" class="pill ${KWK.show === 'last' ? 'on' : ''}" data-kwk-show="last">הדוח של ${maDate(last.to)}</button>` : ''}
    <button type="button" class="pill ${!useLast ? 'on' : ''}" data-kwk-show="live">7 הימים האחרונים</button></div></div>`;
  if (KWK.err) return `<div class="card ma-fb kwk">${head}<div class="nudge">הדוח לא נטען (${esc(KWK.err)}). אם כתוב שהפונקציה לא קיימת: עדכון מסד הנתונים 0150 עוד לא הורץ.</div></div>`;
  if (!D) return `<div class="card ma-fb kwk">${head}<div class="more-note">מחשב…</div></div>`;
  const B = D.bench || {}, T = (D.totals || {}).w || {};
  const units = (D.units || []).filter((u) => +((u.q || {}).spend) > 0).sort((a, b) => (KWK_ORD[a.rec && a.rec.k] ?? 9) - (KWK_ORD[b.rec && b.rec.k] ?? 9) || (+b.w.spend - +a.w.spend));
  return `<details class="card ma-fb kwk" ${KWK.on ? 'open' : ''} data-kwk-open><summary>${head}</summary>
    <p class="ma-mute">${maDate(D.from)} עד ${maDate(D.to)}${useLast ? ' · נשמר ' + kWhen(last.at) : ' · חישוב חי, בלי סיכום AI'}${cfg && !cfg.enabled ? ' · הדוח האוטומטי של יום ראשון כבוי' : ''}</p>
    ${ai && ai.summary && ai.summary.length ? `<ul class="kwk-sum">${ai.summary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <div class="ma-bench">השבוע: ${maMoney(+T.spend || 0)} במטא · ${maN(T.leads || 0)} לידים מקמפיינים ומאינסטגרם (${maN(T.allLeads || 0)} לידים בסך הכל, מתוכם ${maN(T.appOnly || 0)} שנפתחו רק אצלנו)<br>
      ממוצע 90 יום (כל מטא): ${maMoney(+B.spend || 0)} · ${maN(B.met || 0)} הגיעו לפגישה · ${maN(B.signed || 0)} חתמו · <b>${kwkPer(+B.spend, B.signed)} לחתימה</b> · ${kwkPer(+B.spend, B.met)} לפגישה</div>
    <ul class="kwk-l">${units.map((u) => kwkUnit(u, ai)).join('')}</ul>
    ${ai && ai.watch && ai.watch.length ? `<p class="kwk-w"><b>לבדוק:</b> ${ai.watch.map(esc).join(' · ')}</p>` : ''}
    <details class="ma-defs"><summary><b>איך זה מחושב</b></summary>${(D.notes || []).map((n) => `<p>${esc(n)}</p>`).join('')}
      <p>להגדיל = עד ${Math.round((D.th && D.th.up || 0.8) * 100)}% מהעלות הממוצעת לחתימה עם ${(D.th && D.th.minSign) || 2} חתימות ומעלה ב-90 יום, או פגישות זולות עם חתימה. להקטין = עלות לחתימה פי ${(D.th && D.th.down) || 1.5} מהממוצע ומעלה, או הוצאה של פי ${(D.th && D.th.down) || 1.5} מעלות פגישה ממוצעת ב-28 יום בלי אף פגישה. מוקדם לשפוט = הוצאה של פחות מחצי פגישה ממוצעת ב-90 יום.</p>
      <p>הדוח רק קורא נתונים. הוא לא משנה שום דבר במטא ולא שולח שום הודעה.</p></details>
  </details>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-kwk-show]');
  if (b) { e.preventDefault(); KWK.show = b.dataset.kwkShow; KWK.on = true; render(); }
});
document.addEventListener('toggle', (e) => { if (e.target && e.target.matches && e.target.matches('[data-kwk-open]')) KWK.on = e.target.open; }, true);
