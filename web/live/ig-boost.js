/* ---- "בוסטים ועוקבים" on the Meta screen (Orel 2026-11-23: "how do we know the followers are relevant to the boost? build it, tidy and
   not too complicated, nice to the eye, so we see everything clearly").
   Data: ig_boosts(from, to) RPC (0074), managers only. Followers of @or__damri are photographed once a day by meta-sync (mode 'follows').
   Meta does not say which follower came from which boost, so: followers above a normal day (the average of days with almost no boost
   spend) are credited to the boosts that ran that day, split by spend. Until there are 3 such days the screen says so and shows raw numbers.
   Appended inside the demo scope by build-live.mjs: var/function only. */
var IGB = { on: true, key: '', data: null, loading: false, err: '' };
function igbLoad(f, t) {
  const k = f + '|' + t;
  if (IGB.loading || (IGB.key === k && IGB.data)) return;
  if (typeof __LIVE === 'undefined' || !__LIVE || !__LIVE.igBoosts) { IGB.err = 'not_live'; return; }
  IGB.loading = true; IGB.err = '';
  __LIVE.igBoosts(f, t).then((d) => { IGB.data = d; IGB.key = k; }, (e) => { IGB.err = String(e && e.message || e); })
    .finally(() => { IGB.loading = false; if (cur() === 'meta') render(); });
}
function igbTile(v, l, sub, cls) { return `<div class="igb-t ${cls || ''}"><b>${v}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ''}</div>`; }
function igbSec(f, t) {
  if (!IGB.on) return '';
  igbLoad(f, t);
  const top = `<section class="ma-sec card igb fade-in"><div class="igb-h"><h3 class="ma-h">${ic('users', 18)} בוסטים ועוקבים <small>אינסטגרם <bdi dir="ltr">@or__damri</bdi> · ${maDate(f)}${f !== t ? '–' + maDate(t) : ''}</small></h3>
    <button type="button" class="pill" data-igb-off>הסתר</button></div>`;
  if (IGB.err) return top + `<div class="nudge">הנתונים לא נטענו (${esc(IGB.err)}).</div></section>`;
  const D = IGB.data;
  if (!D || IGB.key !== f + '|' + t) return top + `<div class="more-note">טוען…</div></section>`;
  const B = D.boosts || [], base = D.baseline, sum = (k) => B.reduce((a, x) => a + (+x[k] || 0), 0);
  const msgs = sum('msgs'), reach = sum('reach'), fol = sum('followers'), sp = +D.spend || 0;
  const measured = +D.tracked_days > 0, gotBase = base != null;
  const gainTxt = D.gained != null ? (D.gained >= 0 ? '+' : '') + maN(D.gained) : '—';
  const tiles = `<div class="igb-tiles">
    ${igbTile(maN(D.followers_now), 'עוקבים עכשיו', measured ? `${gainTxt} בטווח` : 'נמדד מהיום, כל יום ב-23:55')}
    ${igbTile(maMoney(sp), 'הוצאה על בוסטים', `${maN(B.length)} בוסטים · חשיפה ל-${maN(reach)}`)}
    ${igbTile(gotBase && measured ? maN(Math.round(fol)) : '—', 'עוקבים שהבוסטים הביאו', gotBase ? `מעל יום רגיל (${maN(base)} ביום)` : 'צריך עוד ימים למדידה', 'hi')}
    ${igbTile(gotBase && fol >= 1 ? maPer(sp, fol) : '—', 'עלות לעוקב', gotBase && fol >= 1 ? maDiv(maMoney(sp), maN(Math.round(fol))) : '')}
    ${igbTile(maN(msgs), 'פניות בהודעות', msgs ? `${maPer(sp, msgs)} לפנייה · לפי מטא` : 'לפי מטא')}
    ${igbTile(maN(D.ig_leads), 'לידים מאינסטגרם במערכת', 'כרטיסי IG שנפתחו בטווח')}
  </div>`;
  const days = (D.days || []).filter((d) => +d.spend > 0 || d.new != null);
  const mx = Math.max(1, ...days.map((d) => +d.spend || 0)), mf = Math.max(1, ...days.map((d) => Math.abs(+d.new || 0)));
  const chart = days.length > 1 ? `<div class="igb-days" role="img" aria-label="הוצאה ועוקבים חדשים לפי יום">${days.map((d) => `<div class="igb-d" title="${maDate(d.day)}: ${maMoney(d.spend)}${d.new != null ? ` · ${d.new} עוקבים חדשים` : ''}">
      <i class="igb-f" style="height:${d.new != null ? Math.max(2, Math.abs(d.new) / mf * 46) : 0}px"></i><i class="igb-s" style="height:${Math.max(2, (+d.spend || 0) / mx * 46)}px"></i><small>${maDate(d.day)}</small></div>`).join('')}</div>
    <p class="igb-leg"><span class="igb-k s"></span> הוצאה ביום <span class="igb-k f"></span> עוקבים חדשים ביום${measured ? '' : ' (יתחילו להופיע מחר)'}</p>` : '';
  const row = (x) => `<li class="igb-b"><div class="igb-bn"><b>${esc(x.name || '')}</b><small>${x.personal ? 'חשבון אישי של אור' : 'חשבון החברה'} · ${maDate(x.first)}${x.last && x.last !== x.first ? '–' + maDate(x.last) : ''}</small></div>
    <div class="igb-bk"><span><b>${maMoney(x.spend)}</b>הוצאה</span><span><b>${maN(x.reach)}</b>חשיפה</span>
    <span><b>${maN(x.msgs)}</b>פניות${x.cpmsg ? `<small>${maMoney(x.cpmsg)} לפנייה</small>` : ''}</span>
    <span class="hi"><b>${gotBase && measured ? maN(x.followers) : '—'}</b>עוקבים${x.cpf ? `<small>${maMoney(x.cpf)} לעוקב</small>` : ''}</span></div></li>`;
  const list = B.length ? `<ul class="igb-list">${B.map(row).join('')}</ul>` : `<div class="more-note">לא רצו בוסטים בטווח הזה.</div>`;
  const how = `<details class="igb-how"><summary>איך יודעים שהעוקבים באו מהבוסט?</summary>
    <p>מטא לא מגלה מאיזה בוסט הגיע כל עוקב. לכן כל יום נשמר מספר העוקבים של @or__damri, ונבדק כמה עוקבים מצטרפים ביום רגיל, בלי בוסט (ממוצע הימים שבהם הוצאו פחות מ-20 ₪). עוקבים מעל המספר הזה ביום שרץ בו בוסט נזקפים לבוסט, ואם רצו כמה, הם מתחלקים לפי ההוצאה.</p>
    <p><b>האם הם רלוונטיים?</b> עוקב שווה משהו רק אם הוא פונה. לכן ליד כל בוסט מופיעות גם הפניות בהודעות (לפי מטא), ולמעלה מספר הלידים מאינסטגרם שנפתחו במערכת. בוסט שמביא עוקבים בלי פניות, מביא קהל שלא מתעניין בהשקעה.</p>
    <p>המדידה התחילה ב-23/11/26, אז בימים הראשונים יש מעט נתונים. ${gotBase ? `יום רגיל עכשיו = ${maN(base)} עוקבים, לפי ${maN(D.baseline_days)} ימים.` : 'צריך לפחות 3 ימים עם מעט הוצאה כדי לדעת מה זה יום רגיל.'}</p></details>`;
  return top + tiles + chart + list + how + `</section>`;
}
document.addEventListener('click', (e) => {
  if (cur() !== 'meta') return;
  if (e.target.closest('[data-igb-off]')) { IGB.on = false; render(); return; }
  if (e.target.closest('[data-igb-on]')) { IGB.on = true; render(); }
});
