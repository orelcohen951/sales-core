/* ---- live: company dashboard + company targets (managers only; company_dash / set_company_target RPCs, 0017) ----
   Tab "תמונת מצב": the same 13 tiles as Fireberry's main dashboard, counted exactly like each Fireberry widget.
   Tab "יעדים וקצב": per metric, this month vs the monthly target (green = above pace, teal = on pace (±10%), red = below; paceState in ui-tile.js), week by week and
   month by month from 2026-05-01, the 6-month average, and where the month stands vs the average at the same day.
   Every number is a count of real Fireberry records (synced every 5 minutes, read-only). Nothing is estimated
   except the "צפי לסוף החודש" line, which says so. All top-level names are var/function (this file runs after the first render). */
var CD = { tab: 'now', dd: null, data: null, loading: false, err: '', metric: 'm_set', gran: 'week', at: 0, open: null, edit: null, saving: false, timer: null };
// tiles exactly as in Fireberry ("ראשי."), same order, titles, subtitles and colors
function cdTiles() { return [
  ['leads', 'לידים החודש', 'נוצר בתאריך: חודש נוכחי', '#3166ff'],
  ['m_set', 'פגישות שנקבעו החודש', 'נוצר בתאריך: חודש נוכחי', '#f8a102'],
  ['m_held', 'פגישות שבוצעו החודש', 'תאריך הפגישה: חודש נוכחי', '#fe996b'],
  ['m_future', 'פגישות עתידיות להחודש', 'תאריך הפגישה: חודש נוכחי', '#ffce93'],
  ['agr', 'הסכמי ליווי החודש', 'נוצר בתאריך: חודש נוכחי', '#68fdff'],
  ['drafts', 'עסקאות בטיוטות', 'נוצר בתאריך: שנה נוכחית', '#6434fc'],
  ['inproc', 'לקוחות בתהליך ליווי', 'נוצר בתאריך: שנה נוכחית', '#9698ed'],
  ['y2', 'עסקאות יד 2- החודש', 'תאריך רכישת דירה: חודש נוכחי', '#34ff34'],
  ['y1', 'עסקאות יד 1- החודש', 'תאריך רכישת דירה: חודש נוכחי', '#34ff34'],
  ['fp', 'תכנון פיננסי החודש', 'נוצר בתאריך: חודש נוכחי', '#68fdff'],
  ['y2_prev', 'עסקאות יד 2- חודש שעבר', 'תאריך רכישת דירה: חודש קודם', '#329a9d'],
  ['y1_prev', 'עסקאות יד 1- חודש שעבר', 'תאריך רכישת דירה: חודש קודם', '#329a9d'],
  ['agr_prev', 'הסכמי ליווי חודש שעבר', 'נוצר בתאריך: חודש קודם', '#329a9d'],
]; }
// what each tile counts (shown under the tile list, so anyone can check it against Fireberry)
function cdDefs() { return {
  leads: 'לקוחות שנוצרו החודש ויש להם סטטוס',
  m_set: 'פגישות מסוג "פגישת אפיון ראשונית" שנוצרו (נקבעו) החודש',
  m_held: 'פגישות אפיון ראשונית שמועדן החודש ובסטטוס הגיע וחתם / פולואפ / הגיע ולא חתם',
  m_future: 'פגישות אפיון ראשונית שמועדן החודש ועדיין בסטטוס נקבעה',
  agr: 'עסקאות יד 1 / יד 2 שנוצרו החודש, שהפגישה המקושרת אליהן בסטטוס הגיע וחתם',
  drafts: 'עסקאות שנוצרו השנה בסטטוס תהליך טיוטת חוזה / עסקה ספציפית',
  inproc: 'עסקאות שנוצרו השנה בסטטוס תהליך ממתין לתכנית כלכלית / ממתין למאץ׳ / מועדפים / עסקה ספציפית',
  y2: 'עסקאות יד 2 שתאריך רכישת הדירה שלהן החודש, בסטטוס סגר עסקה ממתין למפתח / רכש פריסייל',
  y1: 'עסקאות יד 1 שתאריך רכישת הדירה שלהן החודש, בסטטוס סגר עסקה ממתין למפתח / רכש פריסייל',
  fp: 'עסקאות תכנון פיננסי שנוצרו החודש, שהפגישה המקושרת אליהן בסטטוס הגיע וחתם',
}; }
// metrics with targets. hist = the series used for trends (for deals: every apartment bought in the period, whatever stage
// the deal reached since, except deals that dropped; Fireberry's tile only counts deals still "waiting for the key")
// revenue, as Orel defined it (2026-11-17), before VAT: every support agreement = the support fee 5,770,
// every apartment bought (יד 1 + יד 2, not dropped) = the rest of full support: 29,770 - 5,770 already counted at the agreement = 24,000 (Orel, 2026-11-17). Counted by the agreement / purchase date.
var CD_PRICE = { agr: 5770, deal: 24000 }, CD_VAT = 0.18;
function cdMetrics() { return [
  { k: 'leads', name: 'לידים', h: 'leads' },
  { k: 'm_set', name: 'פגישות שנקבעו', h: 'm_set' },
  { k: 'm_held', name: 'פגישות שבוצעו', h: 'm_held' },
  { k: 'agr', name: 'הסכמי ליווי', h: 'agr' },
  { k: 'fp', name: 'תכנון פיננסי', h: 'fp' },
  { k: 'y1', name: 'עסקאות יד 1', h: 'y1all' },
  { k: 'y2', name: 'עסקאות יד 2', h: 'y2all' },
  // all apartments bought (יד 1 + יד 2): its target is the sum of the two targets, so it is not edited on its own
  { k: 'deals', name: 'עסקאות (יד 1 + יד 2)', h: ['y1all', 'y2all'], sumOf: ['y1', 'y2'] },
  // money: target = 6-month average (not stored on the server)
  { k: 'rev', name: 'הכנסות (לפני מע״מ)', h: ['agr', 'y1all', 'y2all'], w: { agr: CD_PRICE.agr, y1all: CD_PRICE.deal, y2all: CD_PRICE.deal }, money: true },
]; }
// a value of a metric as text: ₪ for money
function cdV(m, x) { return x == null ? '—' : m && m.money ? '₪' + Math.round(x).toLocaleString('he-IL') : cdFmt(x); }
function cdShort(m, x) { if (!m || !m.money) return String(Math.round(x * 10) / 10); return x >= 1e6 ? cdR1(x / 1e6) + 'M' : x >= 1000 ? Math.round(x / 1000) + 'K' : String(Math.round(x)); }
function cdVat(x) { return x == null ? null : x * (1 + CD_VAT); }
function cdDataNow() { return (typeof CD !== 'undefined' && CD && CD.data) || (typeof __LIVE !== 'undefined' && __LIVE && __LIVE.cdash) || null; }
// the control room's "חתימות" card: apartments bought this month (יד 1 + יד 2), from the same verified Fireberry deals
function cdSig() {
  const D = cdDataNow(); if (!D || !D.days) return null;
  const Ms = cdMetrics(), c = cdCalc(Ms.find((m) => m.k === 'deals'), D);
  const y1 = cdCalc(Ms.find((m) => m.k === 'y1'), D).cur, y2 = cdCalc(Ms.find((m) => m.k === 'y2'), D).cur;
  const r = cdCalc(Ms.find((m) => m.k === 'rev'), D);
  return { cur: c.cur, pace: c.pace, avg6: c.avg6, prev: c.sameDay.length ? c.sameDay[c.sameDay.length - 1] : 0, y1, y2,
    rev: r.cur, revPace: r.pace, revAvg6: r.avg6, revPrev: r.sameDay.length ? r.sameDay[r.sameDay.length - 1] : 0 };
}
function cdD(s) { return new Date(s + 'T12:00:00Z'); }
function cdIso(d) { return d.toISOString().slice(0, 10); }
function cdAdd(s, n) { const d = cdD(s); d.setUTCDate(d.getUTCDate() + n); return cdIso(d); }
function cdDim(ym) { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function cdMonName(ym) { return ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'][+ym.slice(5, 7) - 1]; }
function cdDM(s) { return +s.slice(8, 10) + '.' + +s.slice(5, 7); }
function cdR1(x) { return Math.round(x * 10) / 10; }
function cdFmt(x) { return x == null ? '—' : (Math.round(x * 10) / 10).toLocaleString('he-IL'); }

// all the numbers for one metric
function cdCalc(m, D) {
  D = D || cdDataNow();
  const H = Array.isArray(m.h) ? m.h : [m.h], days = {}, today = D.today, from = D.from, mon = today.slice(0, 7);
  H.forEach((h) => { const x = (D.days && D.days[h]) || {}; const w = m.w ? m.w[h] : 1; Object.keys(x).forEach((d) => { days[d] = (days[d] || 0) + x[d] * w; }); });
  const sum = (a, b) => { let n = 0; for (let d = a; d <= b; d = cdAdd(d, 1)) n += days[d] || 0; return n; };
  // months from May 2026 to this month
  const months = []; for (let ym = from.slice(0, 7); ym <= mon;) { months.push(ym); const [y, mm] = ym.split('-').map(Number); ym = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`; }
  const M = months.map((ym) => { const a = ym + '-01', b = ym === mon ? today : ym + '-' + cdDim(ym); return { ym, n: sum(a < from ? from : a, b), full: ym !== mon }; });
  const past = M.filter((x) => x.full).slice(-6), avg6 = past.length ? past.reduce((a, x) => a + x.n, 0) / past.length : null;
  // same point in the month: this month so far vs each past month up to the same day of the month
  const dom = +today.slice(8, 10), dimNow = cdDim(mon), cur = M[M.length - 1].n;
  const sameDay = past.map((x) => sum(x.ym + '-01', x.ym + '-' + String(Math.min(dom, cdDim(x.ym))).padStart(2, '0')));
  const avgSame = sameDay.length ? sameDay.reduce((a, b) => a + b, 0) / sameDay.length : null;
  const pace = cur / dom * dimNow;                                    // linear projection to the end of the month
  // a sum metric (deals = יד 1 + יד 2) may have its own target (Orel 2026-11-23: closings target 11); otherwise the sum of its parts
  const tRow = !m.money && D.targets && D.targets[m.k];
  let target = tRow ? +tRow.v : (avg6 == null ? null : Math.round(avg6));
  if (m.sumOf && !tRow) { const Ms = cdMetrics(), ts = m.sumOf.map((k) => cdCalc(Ms.find((x) => x.k === k), D).target); target = ts.some((t) => t == null) ? null : ts.reduce((a, b) => a + b, 0); }
  const due = target == null ? null : target * dom / dimNow;           // where the target says we should be today
  // weeks, Sunday to Saturday (Israel), from the week of 1.5.26
  const W = []; let ws = cdAdd(from, -cdD(from).getUTCDay());
  for (; ws <= today; ws = cdAdd(ws, 7)) { const we = cdAdd(ws, 6), a = ws < from ? from : ws, b = we > today ? today : we; W.push({ ws, we, n: sum(a, b), part: ws < from || we > today }); }
  const fullW = W.filter((w) => !w.part).slice(-26), avgW = fullW.length ? fullW.reduce((a, w) => a + w.n, 0) / fullW.length : null;
  const tW = target == null ? null : target * 7 / (365.25 / 12);
  return { cur, target, custom: !!tRow, sum: !!m.sumOf && !tRow, tAt: tRow && tRow.at, avg6, past, sameDay, avgSame, due, pace, dom, dimNow, M, W, avgW, tW,
    ps: target == null ? null : paceState(cur, due), ok: target == null ? null : !(paceState(cur, due) && paceState(cur, due).k === 'down'), aboveAvg: avgSame == null ? null : cur >= avgSame };
}

function cdLoad() {
  if (CD.loading) return; CD.loading = true; CD.err = '';
  __LIVE.companyDash().then((d) => { CD.data = d; CD.at = Date.now(); }, (e) => { CD.err = String(e && e.message || e); })
    .finally(() => { CD.loading = false; if (cur() === 'targets') render(); });
}

// ---- drill-down: the exact records behind a number (company_dash_rows, same definitions as the count) ----
function cdWho(id) { if (!id) return '—'; const s = String(id); if (s.startsWith('x:')) return esc(s.slice(2)); try { const u = user(s); return esc(u && u.id === s ? u.name : s); } catch (_) { return esc(s); } }
function cdDay(d) { return d ? cdDM(d) + '.' + String(d).slice(2, 4) : '—'; }
function cdKind(key) { return key === 'leads' ? 'L' : /^m_/.test(key) ? 'M' : 'D'; }
function cdMonthEnd(ym) { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; }
// range of a tile, same as company_dash(): this month / last month / this year (drafts, in process)
function cdTileRange(k) { const D = CD.data, m0 = D.month, y0 = D.today.slice(0, 4), mp = D.prevMonth || (+m0.slice(5, 7) === 1 ? `${+y0 - 1}-12-01` : `${y0}-${String(+m0.slice(5, 7) - 1).padStart(2, '0')}-01`);
  if (k === 'drafts' || k === 'inproc') return [y0 + '-01-01', (+y0 + 1) + '-01-01'];
  if (k.endsWith('_prev')) return [mp, m0];
  return [m0, cdMonthEnd(m0.slice(0, 7))]; }
// open: keys = server keys (two for "יד 1 + יד 2"), expect = the number shown, so the list is checked against it
function cdOpen(keys, from, to, title, sub, expect, tile) {
  const dd = CD.dd = { keys, from, to, title, sub, expect, tile, rows: null, err: '', loading: true }; render();
  Promise.all(keys.map((k) => __LIVE.companyDashRows(k, from, to).then((r) => r.map((x) => ({ ...x, key: k })))))
    .then((a) => { dd.rows = [].concat(...a).sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : 0)); }, (e) => { dd.err = String(e && e.message || e); })
    .finally(() => { dd.loading = false; if (CD.dd === dd && (cur() === 'targets' || cur() === 'data')) { render(); const el = document.getElementById('cdDD'); if (el) el.scrollIntoView({ block: 'nearest' }); } });
}
function cdDDView() {
  const dd = CD.dd; if (!dd) return '';
  const kind = cdKind(dd.keys[0]), rows = dd.rows || [];
  const lead = (id) => (id && S.leads.find((l) => l.id === id)) || null;
  const nameCell = (r) => { const l = lead(r.lead); return r.lead ? `<a href="#" data-cd="lead" data-id="${esc(r.lead)}">${esc(l ? l.name : r.name || 'ליד שלא במערכת')}</a>` : 'לא מקושר ללקוח'; };
  const st = (l) => { if (!l) return '—'; const x = (typeof LSTAT !== 'undefined' ? LSTAT : []).find((s) => s.id === l.status); return esc(x ? x.name : (l.status || '—')); };
  const srcN = (l) => { try { return l ? esc(src(l.source).name) : '—'; } catch (_) { return '—'; } };
  let head, body;
  if (kind === 'L') {
    head = '<th>לקוח</th><th>נכנס בתאריך</th><th>טלפון</th><th>מקור</th><th>סטטוס היום</th><th>נציג</th><th>מתאם/ת</th>';
    body = rows.map((r) => { const l = lead(r.lead); return `<tr><td>${nameCell(r)}</td><td>${cdDay(r.d)}</td><td dir="ltr">${l && l.phone ? esc(l.phone) : '—'}</td><td>${srcN(l)}</td><td>${st(l)}</td><td>${l ? cdWho(l.rep) : '—'}</td><td>${l ? cdWho(l.coord) : '—'}</td></tr>`; }).join('');
  } else if (kind === 'M') {
    head = '<th>לקוח</th><th>נקבעה בתאריך</th><th>מועד הפגישה</th><th>סטטוס הפגישה</th><th>מי קבע (מתאם/ת)</th><th>איש מכירות</th><th>מקור הליד</th>';
    body = rows.map((r) => `<tr><td>${nameCell(r)}</td><td>${cdDay(r.cr)}</td><td>${cdDay(r.at)}</td><td>${esc(r.st || '—')}</td><td>${cdWho(r.coord)}</td><td>${cdWho(r.seller)}</td><td>${srcN(lead(r.lead))}</td></tr>`).join('');
  } else {
    const mo = !!dd.money, revOf = (r) => r.key === 'agr' ? CD_PRICE.agr : CD_PRICE.deal;
    head = (mo ? '<th>הכנסה (לפני מע״מ)</th>' : '') + '<th>לקוח</th><th>סוג עסקה</th><th>סטטוס תהליך</th><th>נפתחה</th><th>תאריך רכישת דירה</th><th>סכום עסקה</th><th>אחראי</th>';
    body = rows.map((r) => `<tr>${mo ? `<td>${r.key === 'agr' ? 'הסכם ליווי' : 'סגירה (יתרת ליווי מלא)'} ${fmt(revOf(r))}</td>` : ''}<td>${nameCell(r)}</td><td>${esc(r.ty || '—')}</td><td>${esc(r.st || '—')}</td><td>${cdDay(r.cr)}</td><td>${cdDay(r.at)}</td><td>${r.am == null ? '—' : fmt(+r.am)}</td><td>${cdWho(r.owner)}</td></tr>`).join('');
  }
  const tot = dd.money && dd.rows ? rows.reduce((a, r) => a + (r.key === 'agr' ? CD_PRICE.agr : CD_PRICE.deal), 0) : null;
  const match = tot != null ? (tot === dd.expect ? `<span class="chip ok">✓ סה״כ ${fmt(tot)}, בדיוק כמו המספר</span>` : `<span class="chip late">שימו לב: סה״כ ${fmt(tot)} מול ${fmt(dd.expect)} במספר. לחצו רענון</span>`)
    : dd.rows && dd.expect != null ? (rows.length === dd.expect
    ? `<span class="chip ok">✓ ${rows.length} רשומות, בדיוק כמו המספר</span>` : `<span class="chip late">שימו לב: ${rows.length} רשומות מול ${dd.expect} במספר. לחצו רענון</span>`) : '';
  return `<div class="card cd-list" id="cdDD"><div class="card-head"><div><h3>${esc(dd.title)}${dd.rows ? ' · ' + rows.length : ''}</h3>
      <p class="more-note" style="padding:0;text-align:start">${esc(dd.sub || '')} ${match}</p></div><button class="btn ghost" data-cd="ddclose">סגירה</button></div>
    ${dd.loading ? '<div class="more-note">טוען את הרשומות…</div>' : dd.err ? `<div class="nudge">הרשומות לא נטענו (${esc(dd.err)})</div>`
      : rows.length ? `<div class="tbl-wrap flat"><table class="tight cd-dd"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` : '<div class="more-note">אין רשומות בתקופה הזו</div>'}
    <div class="more-note" style="margin-top:8px">לחיצה על שם הלקוח פותחת את כרטיס הלקוח. הנתונים מ-Fireberry (קריאה בלבד), מסונכרנים כל 5 דקות.</div></div>`;
}

function cdTileView() {
  const D = CD.data, T = D.tiles || {}, defs = cdDefs();
  const tiles = cdTiles().map(([k, name, sub, color]) => { const t = T[k] || { n: 0, rows: [] };
    return `<button type="button" class="cd-tile${CD.dd && CD.dd.tile === k ? ' on' : ''}" data-cd="open" data-v="${k}" aria-expanded="${!!(CD.dd && CD.dd.tile === k)}">
      <span class="cd-n" style="color:${color}">${t.n}</span><span class="cd-name">${name}</span><span class="cd-sub">מספר רשומות</span><span class="cd-when">${sub}</span></button>`; }).join('');
  const list = CD.dd && CD.dd.tile ? cdDDView() : '';
  return `<div class="cd-tiles">${tiles}${cfTile()}</div>${list}
    <div class="more-note" style="margin-top:12px">כל אריח נספר בדיוק כמו הווידג'ט שלו בלוח "ראשי." של Fireberry (אותו אובייקט, אותו שדה תאריך, אותם סינונים). לחיצה על אריח מציגה בדיוק את הרשומות שמאחוריו: מי, מתי, סטטוס ומי מטפל.</div>`;
}

function cdChart(c, m) {
  const week = CD.gran === 'week', rows = week ? c.W : c.M.map((x) => ({ ...x, part: !x.full })), ref = week ? c.tW : c.target, avg = week ? c.avgW : c.avg6;
  if (!rows.length) return '';
  const Wd = 760, H = 250, pl = 10, pr = 40, pt = 18, pb = 34, iw = Wd - pl - pr, ih = H - pt - pb;
  const max = Math.max(4, ...rows.map((r) => r.n), ref || 0, avg || 0) * 1.08, n = rows.length, slot = iw / n, bw = Math.max(4, Math.min(34, slot * .62));
  const y = (v) => pt + ih - v / max * ih;
  const mag = max > 40 ? Math.pow(10, Math.floor(Math.log10(max / 4))) : 1, step = Math.max(1, Math.ceil(max / 4 / mag) * mag);
  let s = `<svg class="chart cd-chart" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="${esc(m.name)} ${week ? 'שבוע אחרי שבוע' : 'חודש אחרי חודש'}">`;
  for (let v = 0; v <= max; v += step) s += `<line x1="${pl}" x2="${Wd - pr}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(10,36,48,.08)" ${v ? 'stroke-dasharray="3 5"' : ''}/><text x="${Wd - pr + 6}" y="${y(v) + 4}" font-size="11" fill="#6f8a92">${cdShort(m, v)}</text>`;
  rows.forEach((r, i) => {
    // RTL: newest on the left, like the rest of the app's charts
    const cx = pl + iw - (i + .5) * slot, h = Math.max(r.n / max * ih, r.n ? 2 : 0);
    const good = ref == null ? null : (r.part ? null : r.n >= ref);
    const fill = good == null ? '#9fc3cf' : good ? 'var(--good)' : 'var(--bad)';
    const lbl = week ? `שבוע ${cdDM(r.ws)}–${cdDM(r.we)}` : `${cdMonName(r.ym)} ${r.ym.slice(0, 4)}`;
    s += `<g class="cd-bar"><rect x="${cx - slot / 2}" y="${pt}" width="${slot}" height="${ih}" fill="transparent"/><rect x="${cx - bw / 2}" y="${y(0) - h}" width="${bw}" height="${h}" rx="4" fill="${fill}" opacity="${r.part ? .55 : 1}"/>
      <title>${lbl}: ${cdV(m, r.n)}${r.part ? ' (תקופה חלקית)' : ''}${ref != null ? ` · יעד ${cdV(m, ref)}` : ''}${avg != null ? ` · ממוצע ${cdV(m, avg)}` : ''}</title></g>`;
    if (!week || n <= 14 || i % 2 === 0) s += `<text x="${cx}" y="${H - 12}" font-size="10.5" fill="#3f5f69" text-anchor="middle">${week ? cdDM(r.ws) : cdMonName(r.ym)}</text>`;
    if (!week || n <= 14) s += `<text x="${cx}" y="${y(0) - h - 5}" font-size="11" font-weight="600" fill="#04161d" text-anchor="middle">${cdShort(m, r.n)}</text>`;
  });
  if (avg != null) s += `<line x1="${pl}" x2="${Wd - pr}" y1="${y(avg)}" y2="${y(avg)}" stroke="#2c5d6b" stroke-width="2"/><text x="${pl + 4}" y="${y(avg) - 5}" font-size="11" fill="#2c5d6b" direction="ltr" text-anchor="start" font-weight="600">ממוצע ${cdShort(m, avg)}</text>`;
  if (ref != null) s += `<line x1="${pl}" x2="${Wd - pr}" y1="${y(ref)}" y2="${y(ref)}" stroke="#04161d" stroke-width="2" stroke-dasharray="6 5"/><text x="${pl + 4}" y="${y(ref) - 5}" font-size="11" fill="#04161d" direction="ltr" text-anchor="start" font-weight="600">יעד ${cdShort(m, ref)}</text>`;
  return s + '</svg>';
}

function cdTargetView() {
  const Ms = cdMetrics(), C = {}; Ms.forEach((m) => { C[m.k] = cdCalc(m); });
  const D = CD.data, mon = D.today.slice(0, 7), mname = cdMonName(mon);
  // simple cards (Orel 2026-11-18: "קל ונעים למראה"): title, big number, "מתוך יעד X" + one thin bar, one status chip.
  // Everything else (pace for today, same-day average, 6-month average, forecast, VAT, target editing) is in the panel of the chosen card.
  const cards = Ms.map((m) => { const c = C[m.k], cls = c.ps ? c.ps.cls : '';
    const pct = c.target ? Math.min(100, c.cur / c.target * 100) : 0, due = c.target ? Math.min(100, c.due / c.target * 100) : null;
    return `<div class="card cd-m cd-s ${CD.metric === m.k ? 'on' : ''}" data-cd="metric" data-v="${m.k}" role="button" tabindex="0" aria-pressed="${CD.metric === m.k}">
      <div class="cd-m-h"><span>${m.name}</span><small>${mname}</small></div>
      <div class="cd-m-v ${cls}">${m.money ? cdV(m, c.cur) : c.cur}</div>
      <div class="cd-m-t">מתוך יעד ${m.money ? cdV(m, c.target) : c.target == null ? '—' : cdFmt(c.target)}</div>
      <div class="cd-bar2" aria-hidden="true"><i class="${cls}" style="width:${pct}%"></i>${due == null ? '' : `<b style="inset-inline-start:${due}%" title="היעד עד היום"></b>`}</div>
      <div class="cd-m-l">${paceChip(c.ps)}</div></div>` + (m.k === 'deals' ? cfCard() : ''); }).join('');
  const cardsWrap = `<style>.cd-ms{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}.cd-s{gap:8px;align-content:start}.cd-s .cd-m-v{font-size:40px}.cd-s .cd-m-t{color:#5b7079}.cd-bar2{position:relative;height:6px;border-radius:99px;background:rgba(10,36,48,.09);overflow:visible}.cd-bar2 i{position:absolute;inset-block:0;inset-inline-start:0;border-radius:99px;background:#9fb6bf}.cd-bar2 i.ok{background:var(--good)}.cd-bar2 i.bad{background:var(--bad)}.cd-bar2 b{position:absolute;top:-3px;width:2px;height:12px;background:#04161d;border-radius:2px;opacity:.55}.cd-s .chip{font-size:12px}.cd-fsplit{display:flex;gap:14px;align-items:baseline}.cd-fsplit small{font-size:14px;color:#5b7079;font-weight:600}.cd-facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px 16px;padding:4px 0 14px;margin-bottom:12px;border-bottom:1px solid rgba(10,36,48,.08)}.cd-facts>div{display:grid;gap:3px;font-size:14px;color:#04161d}.cd-facts>div>span{font-size:12px;color:#5b7079}.cd-facts b{font-size:18px;font-variant-numeric:tabular-nums}.cd-facts input{width:90px;font:inherit;padding:4px 6px;border-radius:8px;border:1px solid rgba(10,36,48,.2);color-scheme:light}</style><div class="cd-ms">${cards}</div>`;
  if (CD.metric === 'falls') return `${cardsWrap}${cfPanel()}${cdBreakdown(Ms, C)}`;
  const m = Ms.find((x) => x.k === CD.metric) || Ms[0], c = C[m.k];
  const tbl = CD.gran === 'week'
    ? c.W.slice().reverse().map((w) => `<tr><td>${cdDM(w.ws)}–${cdDM(w.we)}${w.part ? ' (חלקי)' : ''}</td><td>${cdV(m, w.n)}</td><td>${cdV(m, c.tW)}</td><td>${w.part || c.tW == null ? '—' : w.n >= c.tW ? '✓' : '✗'}</td></tr>`).join('')
    : c.M.slice().reverse().map((x) => `<tr><td>${cdMonName(x.ym)} ${x.ym.slice(0, 4)}${x.full ? '' : ' (עד היום)'}</td><td>${cdV(m, x.n)}</td><td>${cdV(m, c.target)}</td><td>${!x.full || c.target == null ? '—' : x.n >= c.target ? '✓' : '✗'}</td></tr>`).join('');
  const note = m.money ? `<div class="more-note">הכנסות לפני מע״מ: כל הסכם ליווי = ${fmt(CD_PRICE.agr)} (לפי תאריך יצירת העסקה), כל דירה שנקנתה (יד 1 / יד 2, לא כולל עסקאות שירדו) = יתרת ליווי מלא ${fmt(CD_PRICE.deal)} (29,770 פחות 5,770 שכבר נספרו בהסכם) (לפי תאריך רכישת הדירה). כולל מע״מ (${CD_VAT * 100}%): ×${1 + CD_VAT}.</div>` : m.h !== m.k ? `<div class="more-note">במגמות: כל דירה שנקנתה באותה תקופה (לפי תאריך רכישת דירה), גם אם העסקה עברה מאז לשלב הבא (למשל קיבל מפתח). לא כולל עסקאות שירדו מליווי / מפריסייל. אריח Fireberry סופר רק עסקאות שעדיין ממתינות למפתח.</div>` : '';
  const editing = CD.edit === m.k, mn = cdMonName(mon);
  const tgt = editing ? `<label>יעד חודשי <input type="number" min="0" max="100000" step="1" inputmode="numeric" data-cd-in="${m.k}" value="${c.target == null ? '' : c.target}" aria-label="יעד חודשי ל${m.name}"></label> <button class="btn sm" data-cd="save" data-v="${m.k}" ${CD.saving ? 'disabled' : ''}>שמירה</button> ${c.custom ? `<button class="btn sm ghost" data-cd="reset" data-v="${m.k}">ברירת מחדל</button>` : ''} <button class="btn sm ghost" data-cd="cancel">ביטול</button>`
    : `<b>${cdV(m, c.target)}</b> ${m.money ? '(ממוצע 6 חודשים)' : c.sum ? '(יעד יד 1 + יעד יד 2)' : c.custom ? '' : '(ממוצע 6 חודשים)'}${m.money ? '' : ` <button class="linkbtn" data-cd="edit" data-v="${m.k}" aria-label="עריכת היעד של ${m.name}">עריכת יעד</button>`}`;
  const facts = `<div class="cd-facts">
      <div><span>יעד חודשי</span><div>${tgt}</div></div>
      <div><span>היעד עד היום</span><b>${cdV(m, c.due)}</b>${c.ps ? ' ' + paceChip(c.ps) : ''}</div>
      <div><span>ממוצע עד ה-${c.dom} בחודש</span><b>${cdV(m, c.avgSame)}</b>${c.aboveAvg == null ? '' : ` <span class="chip ${c.aboveAvg ? 'ok' : 'late'}">${c.aboveAvg ? '▲ מעל' : '▼ מתחת'}</span>`}</div>
      <div><span>ממוצע חודשי (6 חודשים)</span><b>${cdV(m, c.avg6)}</b></div>
      <div><span>צפי לסוף ${mn}</span><b>${cdV(m, c.pace)}</b></div>
      ${m.money ? `<div><span>כולל מע״מ</span><b>${cdV(m, cdVat(c.cur))}</b> <small>הסכם ${fmt(CD_PRICE.agr)} · סגירה ${fmt(CD_PRICE.deal)}</small></div>` : ''}</div>`;
  return `${cardsWrap}
    <div class="card" style="margin-top:14px">${facts}<div class="card-head"><div><h3>${m.name}: ${CD.gran === 'week' ? 'שבוע אחרי שבוע' : 'חודש אחרי חודש'}</h3>
      <p class="more-note" style="padding:0;text-align:start">מ-1.5.26 · עמודה ירוקה = עמד ביעד, אדומה = לא עמד, בהירה = תקופה חלקית · קו מלא = ממוצע ${CD.gran === 'week' ? 'שבועי (עד 26 שבועות מלאים)' : '6 החודשים המלאים האחרונים'} · קו מקווקו = יעד${CD.gran === 'week' ? ' שבועי (היעד החודשי × 7 ÷ 30.4)' : ''}</p></div>
      <div class="seg"><button type="button" data-cd="gran" data-v="week" class="${CD.gran === 'week' ? 'on' : ''}">שבועי</button><button type="button" data-cd="gran" data-v="month" class="${CD.gran === 'month' ? 'on' : ''}">חודשי</button></div></div>
      ${cdChart(c, m)}${note}
      <details class="k-row"><summary><span class="k-n">${CD.gran === 'week' ? c.W.length : c.M.length}</span><span>המספרים בטבלה</span></summary><div class="tbl-wrap flat"><table class="tight"><thead><tr><th>${CD.gran === 'week' ? 'שבוע' : 'חודש'}</th><th>בפועל</th><th>יעד</th><th>עמד ביעד</th></tr></thead><tbody>${tbl}</tbody></table></div></details></div>
    ${cdBreakdown(Ms, C)}
    <div class="more-note" style="margin-top:10px">מצב הקצב מול "היעד עד היום" (היעד × הימים שעברו ÷ ימי החודש): ירוק = מעל הקצב (יותר מ-10% מעל), טורקיז = בקצב (עד 10% מעל או מתחת), אדום = מתחת לקצב (יותר מ-10% מתחת). "ממוצע עד ה-X בחודש" = כמה היו לנו בממוצע באותה נקודה בחודש ב-6 החודשים האחרונים, כך שרואים אם הקצב מעל או מתחת לממוצע. רק מנהל יכול לשנות יעד.</div>`;
}

// every metric, month by month from 1.5.26, with the 6-month average and the target: the full picture in one table
function cdBreakdown(Ms, C, sel) {
  const months = C[Ms[0].k].M.slice().reverse(), mon = cdDataNow().today.slice(0, 7);
  const head = Ms.map((m) => `<th>${m.name}</th>`).join('');
  const row = (x) => `<tr${x.ym === (sel || mon) ? ' class="cd-now"' : ''}><td>${cdMonName(x.ym)} ${x.ym.slice(0, 4)}${x.full ? '' : ' (עד היום)'}</td>${Ms.map((m) => {
    const c = C[m.k], n = c.M.find((y) => y.ym === x.ym).n, cls = !x.full || c.avg6 == null ? '' : n >= c.avg6 ? 'cd-up' : 'cd-dn';
    const on = CD.dd && CD.dd.cell === m.k + x.ym;
    return `<td class="${cls}"><button type="button" class="cd-cell${on ? ' on' : ''}" data-cd="cell" data-m="${m.k}" data-v="${x.ym}" data-n="${n}" aria-label="${esc(m.name)} ${cdMonName(x.ym)}: ${cdV(m, n)}, הצגת הרשומות">${m.money ? cdShort(m, n) : n}</button></td>`; }).join('')}</tr>`;
  const line = (lbl, f) => `<tr class="cd-sum"><td>${lbl}</td>${Ms.map((m) => `<td>${f(C[m.k], m)}</td>`).join('')}</tr>`;
  return `<div class="card" style="margin-top:14px"><div class="card-head"><div><h3>פירוט חודשי של כל המדדים</h3>
      <p class="more-note" style="padding:0;text-align:start">כל חודש מ-1.5.26, נתוני אמת מפיירברי · ירוק = מעל הממוצע החודשי, אדום = מתחתיו · החודש הנוכחי עד היום</p></div></div>
    <div class="tbl-wrap flat"><table class="tight cd-bd"><thead><tr><th>חודש</th>${head}</tr></thead><tbody>
      ${months.map(row).join('')}
      ${line('ממוצע חודשי (6 חודשים מלאים)', (c, m) => m.money ? cdShort(m, c.avg6) : cdFmt(c.avg6))}
      ${line(`צפי לסוף ${cdMonName(mon)}`, (c, m) => m.money ? cdShort(m, c.pace) : cdFmt(c.pace))}
      ${line('יעד חודשי', (c, m) => c.target == null ? '—' : m.money ? cdShort(m, c.target) : cdFmt(c.target))}
    </tbody></table></div>
    <div class="more-note" style="margin-top:6px">לחיצה על מספר בטבלה מציגה בדיוק את הרשומות שמאחוריו. הכנסות לפני מע״מ, באלפי ₪ (K).</div></div>${CD.dd && !CD.dd.tile ? cdDDView() : ''}`;
}

function vTargets() {
  if (!CD.data && !CD.loading && !CD.err) cdLoad();
  clearInterval(CD.timer); CD.timer = setInterval(() => { if (cur() !== 'targets') { clearInterval(CD.timer); return; } if (CD.edit || document.querySelector('.k-row[open]')) return; cdLoad(); }, 120000);
  const D = CD.data;
  const body = CD.err ? `<div class="nudge">הנתונים לא נטענו (${esc(CD.err)}). רק מנהל עם אימות דו-שלבי רואה את המסך הזה.</div>`
    : !D ? `<div class="more-note">טוען נתוני אמת מפיירברי…</div>` : CD.tab === 'now' ? cdTileView() : cdTargetView();
  return `<div class="head fade-in"><div><h1>לוח בקרה ויעדים</h1><p>נתוני אמת מפיירברי (מסונכרן כל 5 דקות, קריאה בלבד)${CD.at ? ' · נטען ' + new Date(CD.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : ''}</p></div>
     <div class="acts"><button class="btn" data-cd="reload">${ic('log')}רענון</button></div></div>
    <div class="seg" style="margin-bottom:14px"><button type="button" data-cd="tab" data-v="now" class="${CD.tab === 'now' ? 'on' : ''}">תמונת מצב</button><button type="button" data-cd="tab" data-v="goals" class="${CD.tab === 'goals' ? 'on' : ''}">יעדים וקצב</button></div>
    ${body}`;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-cd]'); if (!b || (cur() !== 'targets' && cur() !== 'data')) return;
  const k = b.dataset.cd, v = b.dataset.v;
  if (k === 'lead') { e.preventDefault(); if (S.leads.some((l) => l.id === b.dataset.id)) openLead(b.dataset.id); else toast('הליד הזה לא נמצא במערכת'); return; }
  if (k === 'tab') { CD.tab = v; CD.dd = null; render(); return; }
  if (k === 'open') { if (!v || (CD.dd && CD.dd.tile === v)) { CD.dd = null; render(); return; }
    const t = (CD.data.tiles || {})[v] || { n: 0 }, tl = cdTiles().find((x) => x[0] === v) || [], base = v.replace(/_prev$/, ''), [a, b] = cdTileRange(v);
    cdOpen([base], a, b, tl[1] || v, (cdDefs()[base] || '') + (v.endsWith('_prev') ? ' (בחודש הקודם)' : ''), t.n, v); return; }
  if (k === 'ddclose') { CD.dd = null; render(); return; }
  if (k === 'cell') { const m = cdMetrics().find((x) => x.k === b.dataset.m), ym = v; if (!m) return;
    if (CD.dd && !CD.dd.tile && CD.dd.cell === m.k + ym) { CD.dd = null; render(); return; }
    const DF = cdDataNow().from, from = ym + '-01' < DF ? DF : ym + '-01', H = Array.isArray(m.h) ? m.h : [m.h];
    cdOpen(H, from, cdMonthEnd(ym), `${m.name} · ${cdMonName(ym)} ${ym.slice(0, 4)}`, (cdDefs()[m.k] || '') + (m.money ? `הסכמי ליווי (${fmt(CD_PRICE.agr)} כל אחד) ודירות שנקנו (${fmt(CD_PRICE.deal)} כל אחת), לפני מע״מ.` : H[0].endsWith('all') ? ' במגמות: כל דירה שנקנתה, לא כולל עסקאות שירדו.' : ''), +b.dataset.n);
    CD.dd.cell = m.k + ym; CD.dd.money = !!m.money; return; }
  if (k === 'gran') { CD.gran = v; render(); return; }
  if (k === 'reload') { cdLoad(); cfLoad(); render(); return; }
  if (k === 'tofalls') { CD.tab = 'goals'; CD.metric = 'falls'; CD.dd = null; render(); const el = document.getElementById('cfPanel'); if (el) el.scrollIntoView({ block: 'start' }); return; }
  if (k === 'edit') { e.stopPropagation(); CD.edit = v; CD.metric = v; render(); const i = document.querySelector(`[data-cd-in="${v}"]`); if (i) i.focus(); return; }
  if (k === 'cancel') { e.stopPropagation(); CD.edit = null; render(); return; }
  if (k === 'save' || k === 'reset') { e.stopPropagation(); if (!isMgr()) { toast('רק מנהל יכול לשנות יעד'); return; }
    const i = document.querySelector(`[data-cd-in="${v}"]`), val = k === 'reset' ? null : Number(i && i.value);
    if (k === 'save' && (!i || i.value === '' || !isFinite(val) || val < 0 || val > 100000)) { toast('יעד לא תקין'); return; }
    CD.saving = true; render();
    __LIVE.setCompanyTarget(v, val).then(() => { CD.edit = null; toast(k === 'reset' ? 'היעד חזר לממוצע 6 החודשים' : 'היעד נשמר'); cdLoad(); }, (er) => toast('היעד לא נשמר: ' + (er && er.message || er)))
      .finally(() => { CD.saving = false; render(); });
    return; }
  if (k === 'metric' && !e.target.closest('input,button')) { CD.metric = v; render(); }
});
document.addEventListener('keydown', (e) => {
  if (cur() !== 'targets') return;
  const t = e.target;
  if (t.dataset && t.dataset.cdIn && e.key === 'Enter') { e.preventDefault(); const s = document.querySelector(`[data-cd="save"][data-v="${t.dataset.cdIn}"]`); if (s) s.click(); }
  else if (t.dataset && t.dataset.cd === 'metric' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); CD.metric = t.dataset.v; render(); }
});

// data screen ("נתונים"): the chosen month next to every other month since 1.5.26, same numbers as the dashboard
function cdAnaCompare(sel) {
  const D = cdDataNow(); if (!D || !D.days) return '';
  const Ms = cdMetrics(), C = {}; Ms.forEach((m) => { C[m.k] = cdCalc(m, D); });
  return `<h2 class="sec-t">${sel ? 'החודש שבחרת' : 'החודש הנוכחי'} מול החודשים הקודמים</h2>${cdBreakdown(Ms, C, sel)}`;
}

// ---- home screen header: always the real numbers (Fireberry mirror, synced every 5 minutes), refreshed every 2 minutes ----
// new leads today = leads created today (Israel time) with a status, like the "לידים החודש" tile
// meetings today = "פגישת אפיון ראשונית" meetings whose date is today, not cancelled and not "לתאם מחדש"
// signings (closed) this month = apartments bought this month (יד 1 + יד 2), vs the monthly target from the targets screen
// support agreements this month = the 'agr' metric, vs its monthly target (a tile of its own, Orel 2026-11-17)
function cdHome() {
  // the home screen draws before this file's vars are set (CD_PRICE etc. are still undefined then): no numbers yet, cdHomeFirst redraws
  if (typeof CD_PRICE === 'undefined' || !CD_PRICE) return null;
  const D = cdDataNow(); if (!D || !D.days || !D.today) return null;
  const t = D.today, Ms = cdMetrics(), c = cdCalc(Ms.find((m) => m.k === 'deals'), D);
  const meet = (D.mp || []).filter((x) => x[1] === t && x[2] !== '2' && x[2] !== '11').length;
  const g = cdCalc(Ms.find((m) => m.k === 'agr'), D);   // support agreements this month (Orel: "הסכמי ליווי זה הסכמי ליווי")
  const h = cdCalc(Ms.find((m) => m.k === 'm_held'), D), lm = cdCalc(Ms.find((m) => m.k === 'leads'), D);
  return { newToday: (D.days.leads && D.days.leads[t]) || 0, meetToday: meet, sig: c.cur, sigT: c.target == null ? 0 : c.target,
    agr: g.cur, agrT: g.target == null ? 0 : g.target, held: h.cur, heldT: h.target == null ? 0 : h.target, leadsM: lm.cur };
}
var CD_HOME = { timer: null, busy: false, sig: '' };
function cdHomeRefresh() {
  // managers only. Not gated on __LIVE.cdash any more: when the first load of company_dash failed (cdash null), the
  // home screen fell back to the old 3 tiles forever (Orel 2026-11-17, "זה לא תוקן"). Now it keeps asking until it gets the numbers.
  if (CD_HOME.busy || typeof __LIVE === 'undefined' || !__LIVE || !['admin', 'manager'].includes(__LIVE.profile && __LIVE.profile.role) || document.hidden) return;
  CD_HOME.busy = true;
  __LIVE.companyDash().then((d) => {
    if (!d || !d.days) return;
    const before = JSON.stringify(cdHome());
    __LIVE.cdash = d; if (!CD.edit) { CD.data = d; CD.at = Date.now(); }
    const now = JSON.stringify(cdHome()), a = document.activeElement;
    // redraw only the home screen, only when a number changed, and never under someone's typing
    if (now !== before && cur() === 'home' && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) render();
  }, () => {}).finally(() => { CD_HOME.busy = false; });
}
CD_HOME.timer = setInterval(cdHomeRefresh, 120000);
// no numbers yet at login: try again within seconds, not in 2 minutes
setTimeout(function cdHomeFirst() {
  if (cdHome()) { const a = document.activeElement; if (cur() === 'home' && !document.querySelector('.big4 [data-go="targets"]') && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) render(); return; }
  cdHomeRefresh(); if (!CD_HOME.tries || CD_HOME.tries < 6) { CD_HOME.tries = (CD_HOME.tries || 0) + 1; setTimeout(cdHomeFirst, 10000); } }, 300);
document.addEventListener('visibilitychange', () => { if (!document.hidden) cdHomeRefresh(); });
window.__cdHome = cdHome;   // read by the e2e test

// the support-agreements tile, next to the signings tile on the home screens
function cdAgrTile(HR) { if (!HR) return '';
  return `<button type="button" class="b4" data-go="targets"><b>${HR.agr}<small> מתוך ${HR.agrT}</small></b><span>הסכמי ליווי החודש</span><i class="b4-bar"><em style="width:${Math.min(100, HR.agr / Math.max(1, HR.agrT) * 100)}%"></em></i></button>`; }

// ---- "נשירה מליווי" (Orel 2026-11-18): of the deals that entered support since 1.5.26, how many fell, bought, still in process ----
// Rows from company_dash_falls() (0030): [id, lead, name, type, agreement day, process, outcome, fell day, purchase day, owner, process name].
// Entered support = the same deals as the "הסכמי ליווי" tile (יד 1 / יד 2, linked meeting "הגיע וחתם"), by the agreement (deal created) day.
// Fell = process "ירד מליווי" / "ירד מפריסייל". Bought = "סגר עסקה ממתין למפתח" / "קיבל מפתח" / "רכש פריסייל". The rest = still in process.
// Two percentages, both shown with their definition: fell ÷ all who entered, and fell ÷ those already decided (fell + bought).
var CF = { rows: null, loading: false, err: '', at: 0, k: 'all', open: false, unit: 'pct' };
// Orel 2026-11-18: "נפלו" = entered support and did not reach a deal (apartment bought) within 2 months. So a deal falls when it
// was dropped in Fireberry (ירד מליווי / ירד מפריסייל) OR 2 months have passed since the agreement and it has not bought.
// Deals that have not bought and were not dropped are "בתהליך". r.why: 'drop'.
function cfToday() { const D = cdDataNow(); return (D && D.today) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); }
function cfAdd2m(d) { const [y, m, dd] = d.split('-').map(Number), t = new Date(Date.UTC(y, m + 1, 1)), last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return cdIso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(dd, last)))); }
// Orel 18.11: נפלו = ירדו מליווי בפיירברי (סטטוס תהליך 7 'ירד מליווי'; 12 'ירד מפריסייל' = אותו דבר ביד 1). כל השאר שלא קנו = בתהליך.
var CF_DROP = ['7', '12'];
function cfClassify(rows) { const today = cfToday();
  rows.forEach((r) => { r.o0 = r.o; r.due2m = cfAdd2m(r.d);
    if (r.o0 === 'bought') { r.o = 'bought'; r.why = ''; }
    else if (r.o0 === 'fell' && CF_DROP.includes(String(r.p))) { r.o = 'fell'; r.why = 'drop'; }
    else { r.o = 'open'; r.why = ''; } });
  return rows; }
function cfLoad() {
  if (CF.loading) return; CF.loading = true; CF.err = '';
  __LIVE.companyDashFalls().then((r) => { CF.rows = cfClassify(r.map((x) => ({ id: x[0], lead: x[1], name: x[2], t: x[3], d: x[4], p: x[5], o: x[6], fd: x[7], bd: x[8], owner: x[9], pn: x[10] }))); CF.at = Date.now(); },
    (e) => { CF.err = String(e && e.message || e); })
    .finally(() => { CF.loading = false; if (cur() === 'targets') render(); });
}
function cfPct(a, b) { return b ? Math.round(a / b * 1000) / 10 : null; }
function cfP(x) { return x == null ? '—' : x.toLocaleString('he-IL') + '%'; }
function cfSum(rows) { const n = rows.length, fell = rows.filter((r) => r.o === 'fell').length, bought = rows.filter((r) => r.o === 'bought').length;
  return { n, fell, bought, open: n - fell - bought, pct: cfPct(fell, n), pctDec: cfPct(fell, fell + bought), bPct: cfPct(bought, n), bDec: cfPct(bought, fell + bought) }; }
// one number in the chosen unit: % of everyone who entered, or the count
function cfU(s, kind) { const n = kind === 'b' ? s.bought : s.fell, p = kind === 'b' ? s.bPct : s.pct; return CF.unit === 'num' ? String(n) : cfP(p == null ? null : Math.round(p)); }
function cfUnitSeg() { return `<div class="seg cf-unit" role="group" aria-label="מספר או אחוזים"><button type="button" data-cd="cfu" data-v="pct" class="${CF.unit === 'pct' ? 'on' : ''}">%</button><button type="button" data-cd="cfu" data-v="num" class="${CF.unit === 'num' ? 'on' : ''}">מספר</button></div>`; }
function cfOf(k) { return (CF.rows || []).filter((r) => k === 'all' || r.t === k); }
function cfTypeName(t) { return t === '1' ? 'יד 1' : t === '2' ? 'יד 2' : t; }
// the tile on "תמונת מצב": same look as the Fireberry tiles, opens the tab
function cfTile() {
  if (!CF.rows && !CF.loading && !CF.err) cfLoad();
  const s = CF.rows ? cfSum(CF.rows) : null;
  return `<button type="button" class="cd-tile" data-cd="tofalls" data-v="falls" aria-label="תוצאות הליווי מ-1.5.26: קנו ונפלו, פתיחת הגרף">
    <span class="cd-n">${s ? `<span style="color:#1a9e6a">${s.bought}</span> <small style="font-size:.5em;color:#676767">/</small> <span style="color:#e5484d">${s.fell}</span>` : '…'}</span><span class="cd-name">קנו / נפלו מליווי</span>
    <span class="cd-sub">${s ? `קנו ${cfP(s.bPct)} · נפלו ${cfP(s.pct)} · מתוך ${s.n}` : 'טוען…'}</span><span class="cd-sub" style="font-size:12px">נפלו = ירדו מליווי</span><span class="cd-when">הסכם ליווי: מ-1.5.26</span></button>`;
}
// the metric card in "יעדים וקצב", next to the deals card: % fell of all who entered support, and per יד 1 / יד 2
function cfCard() {
  if (!CF.rows && !CF.loading && !CF.err) cfLoad();
  const on = CD.metric === 'falls', a = CF.rows ? cfSum(cfOf('all')) : null, y1 = CF.rows ? cfSum(cfOf('1')) : null, y2 = CF.rows ? cfSum(cfOf('2')) : null;
  // simple card (positive first): bought % then fell %, one stacked bar, "מתוך N"; the split by יד 1 / יד 2 is in the panel
  const w = (x) => a && a.n ? x / a.n * 100 : 0;
  return `<div class="card cd-m cd-s ${on ? 'on' : ''}" data-cd="metric" data-v="falls" role="button" tabindex="0" aria-pressed="${on}">
    <div class="cd-m-h"><span>תוצאות הליווי</span><small>מ-1.5.26</small></div>
    ${!a ? `<div class="cd-m-l">${CF.err ? 'לא נטען (' + esc(CF.err) + ')' : 'טוען…'}</div>` : `<div class="cd-m-v cd-fsplit"><span style="color:var(--good)">${cfU(a, 'b')}<small> קנו</small></span><span style="color:var(--bad)">${cfU(a, 'f')}<small> נפלו</small></span></div>
    <div class="cd-m-t">מתוך ${a.n} שנכנסו לליווי ${cfUnitSeg()}</div>
    <div class="cd-bar2" aria-hidden="true"><i class="ok" style="width:${w(a.bought)}%"></i><i class="bad" style="inset-inline-start:${100 - w(a.fell)}%;width:${w(a.fell)}%"></i></div>
    <div class="cd-m-l"><span class="chip">${CF.unit === 'num' ? a.open : cfP(Math.round(cfPct(a.open, a.n)))} עדיין בתהליך</span></div>`}</div>`;
}
// bars per agreement month / week: bought (green) + in process (light) + fell (red) stacked, % fell on top
function cfChart(rows) {
  const week = CD.gran === 'week', D = cdDataNow(), today = (D && D.today) || new Date().toISOString().slice(0, 10), from = '2026-05-01';
  const B = [];
  if (week) { for (let ws = cdAdd(from, -cdD(from).getUTCDay()); ws <= today; ws = cdAdd(ws, 7)) B.push({ a: ws, b: cdAdd(ws, 6), lbl: cdDM(ws), full: `שבוע ${cdDM(ws)}–${cdDM(cdAdd(ws, 6))}` }); }
  else { for (let ym = from.slice(0, 7); ym <= today.slice(0, 7);) { B.push({ a: ym + '-01', b: ym + '-' + cdDim(ym), lbl: cdMonName(ym), full: cdMonName(ym) + ' ' + ym.slice(0, 4) }); const [y, m] = ym.split('-').map(Number); ym = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; } }
  B.forEach((x) => { Object.assign(x, cfSum(rows.filter((r) => r.d >= x.a && r.d <= x.b))); });
  const Wd = 760, H = 270, pl = 10, pr = 40, pt = 40, pb = 34, iw = Wd - pl - pr, ih = H - pt - pb;
  const max = Math.max(4, ...B.map((x) => x.n)) * 1.08, n = B.length, slot = iw / n, bw = Math.max(4, Math.min(38, slot * .62)), y = (v) => pt + ih - v / max * ih;
  const step = Math.max(1, Math.ceil(max / 4));
  let s = `<svg class="chart cd-chart" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="תוצאות הליווי ${week ? 'שבוע אחרי שבוע' : 'חודש אחרי חודש'}">`;
  for (let v = 0; v <= max; v += step) s += `<line x1="${pl}" x2="${Wd - pr}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(10,36,48,.08)" ${v ? 'stroke-dasharray="3 5"' : ''}/><text x="${Wd - pr + 6}" y="${y(v) + 4}" font-size="11" fill="#6f8a92">${v}</text>`;
  B.forEach((x, i) => {
    const cx = pl + iw - (i + .5) * slot; let base = y(0);   // RTL: newest on the left, like the other charts
    const seg = (v, fill) => { if (!v) return ''; const h = v / max * ih; base -= h; return `<rect x="${cx - bw / 2}" y="${base}" width="${bw}" height="${h}" fill="${fill}"/>`; };
    s += `<g class="cd-bar"><rect x="${cx - slot / 2}" y="${pt}" width="${slot}" height="${ih}" fill="transparent"/>${seg(x.bought, 'var(--good)')}${seg(x.open, '#a9c2ca')}${seg(x.fell, 'var(--bad)')}
      <title>${x.full}: נכנסו לליווי ${x.n} · קנו ${x.bought} (${cfP(x.bPct)}) · בתהליך ${x.open} · נפלו ${x.fell} (${cfP(x.pct)})</title></g>`;
    if (!week || n <= 14 || i % 2 === 0) s += `<text x="${cx}" y="${H - 12}" font-size="10.5" fill="#3f5f69" text-anchor="middle">${x.lbl}</text>`;
    if (x.n && (!week || n <= 14)) s += `<text x="${cx}" y="${base - 18}" font-size="11" font-weight="700" fill="#14855a" text-anchor="middle">${x.bought ? 'קנו ' + (CF.unit === 'num' ? x.bought : cfP(x.bPct)) : ''}</text><text x="${cx}" y="${base - 5}" font-size="11" font-weight="700" fill="#c4262b" text-anchor="middle">${x.fell ? 'נפלו ' + (CF.unit === 'num' ? x.fell : cfP(x.pct)) : ''}</text>`;
  });
  return { svg: s + '</svg>', B };
}
function cfPanel() {
  if (!CF.rows && !CF.loading && !CF.err) cfLoad();
  if (CF.err) return `<div class="nudge">נתוני הנשירה לא נטענו (${esc(CF.err)}).</div>`;
  if (!CF.rows) return '<div class="more-note">טוען את עסקאות הליווי מפיירברי…</div>';
  const rows = cfOf(CF.k), kn = CF.k === 'all' ? 'יד 1 + יד 2' : cfTypeName(CF.k), C = cfChart(rows), week = CD.gran === 'week';
  const tbl = C.B.slice().reverse().filter((x) => !week || x.n).map((x) => `<tr><td>${x.full}</td><td>${x.n}</td><td>${x.bought}</td><td>${cfP(x.bPct)}</td><td>${x.open}</td><td>${x.fell}</td><td>${cfP(x.pct)}</td><td>${cfP(x.bDec)} / ${cfP(x.pctDec)}</td></tr>`).join('');
  const fell = rows.filter((r) => r.o === 'fell').sort((a, b) => ((b.fd || b.d) < (a.fd || a.d) ? -1 : 1));
  const won = rows.filter((r) => r.o === 'bought').sort((a, b) => ((b.bd || b.d) < (a.bd || a.d) ? -1 : 1));
  const dBuy = (r) => r.bd ? Math.round((cdD(r.bd) - cdD(r.d)) / 864e5) : null, wonD = won.filter((r) => r.bd), avgBuy = wonD.length ? Math.round(wonD.reduce((a, r) => a + dBuy(r), 0) / wonD.length) : null;
  const days = (r) => r.fd ? Math.round((cdD(r.fd) - cdD(r.d)) / 864e5) : null;
  const nameCell = (r) => { const l = r.lead && S.leads.find((x) => x.id === r.lead); return r.lead ? `<a href="#" data-cd="lead" data-id="${esc(r.lead)}">${esc(l ? l.name : r.name || 'ליד שלא במערכת')}</a>` : 'לא מקושר ללקוח'; };
  const why = (r) => esc(r.pn || 'ירד מליווי') + (r.fd ? ' · ' + cdDay(r.fd) : '');
  const list = fell.map((r) => `<tr><td>${nameCell(r)}</td><td>${cfTypeName(r.t)}</td><td>${cdDay(r.d)}</td><td>${why(r)}</td><td>${cdWho(r.owner)}</td></tr>`).join('');
  const nDrop = fell.filter((r) => r.why === 'drop').length, nStuck = fell.length - nDrop;
  const wonList = won.map((r) => `<tr><td>${nameCell(r)}</td><td>${cfTypeName(r.t)}</td><td>${cdDay(r.d)}</td><td>${r.bd ? cdDay(r.bd) : '—'}</td><td>${dBuy(r) == null ? '—' : dBuy(r)}</td><td>${esc(r.pn || r.p || '—')}</td><td>${cdWho(r.owner)}</td></tr>`).join('');
  const withD = fell.filter((r) => r.fd), avgDays = withD.length ? Math.round(withD.reduce((a, r) => a + days(r), 0) / withD.length) : null;
  const sa = cfSum(cfOf('all')), s1 = cfSum(cfOf('1')), s2 = cfSum(cfOf('2'));
  const fx = (lbl, x) => `<div><span>${lbl}</span><div><span class="chip ok">קנו ${cfU(x, 'b')}</span> <span class="chip late">נפלו ${cfU(x, 'f')}</span></div><small>מתוך ${x.n} · בתהליך ${x.open} · קנו ${x.bought} (${cfP(x.bPct)}) · נפלו ${x.fell} (${cfP(x.pct)})</small></div>`;
  const facts = `<div class="cd-facts">${fx('הכל (יד 1 + יד 2)', sa)}${fx('יד 1', s1)}${fx('יד 2', s2)}<div><span>מתוך מי שכבר הוכרע</span><div><b>${cfP(sa.bDec)}</b> קנו · <b>${cfP(sa.pctDec)}</b> נפלו</div><small>${sa.bought + sa.fell} עסקאות שקנו או נפלו</small></div></div>`;
  return `<div class="card" id="cfPanel" style="margin-top:14px">${facts}<div class="card-head"><div><h3>תוצאות הליווי (קנו / נפלו) · ${kn}: ${week ? 'שבוע אחרי שבוע' : 'חודש אחרי חודש'}</h3>
      <p class="more-note" style="padding:0;text-align:start">לפי ${week ? 'שבוע' : 'חודש'} חתימת הסכם הליווי, מ-1.5.26 · ירוק = קנו, אפור = עדיין בתהליך, אדום = נפלו (ירדו מליווי) · מעל כל עמודה: קנו ונפלו</p></div>
      <div class="acts">${cfUnitSeg()}<div class="seg">${[['all', 'הכל'], ['1', 'יד 1'], ['2', 'יד 2']].map(([k, l]) => `<button type="button" data-cd="cfk" data-v="${k}" class="${CF.k === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg"><button type="button" data-cd="gran" data-v="week" class="${week ? 'on' : ''}">שבועי</button><button type="button" data-cd="gran" data-v="month" class="${!week ? 'on' : ''}">חודשי</button></div></div></div>
      ${C.svg}
      <details class="k-row"><summary><span class="k-n">${C.B.filter((x) => !week || x.n).length}</span><span>המספרים בטבלה</span></summary><div class="tbl-wrap flat"><table class="tight cd-bd"><thead><tr><th>${week ? 'שבוע' : 'חודש'} ההסכם</th><th>נכנסו לליווי</th><th>קנו</th><th>% קנו</th><th>בתהליך</th><th>נפלו</th><th>% נפלו</th><th>ממי שהוכרע: קנו / נפלו</th></tr></thead><tbody>${tbl}</tbody></table></div></details></div>
    <div class="card cd-list"><div class="card-head"><div><h3>העסקאות שקנו · ${kn} · ${won.length}</h3>
      <p class="more-note" style="padding:0;text-align:start">${avgBuy == null ? '' : `בממוצע ${avgBuy} ימים מההסכם ועד רכישת הדירה. `}לחיצה על שם פותחת את כרטיס הלקוח.</p></div></div>
      ${won.length ? `<div class="tbl-wrap flat"><table class="tight cd-dd"><thead><tr><th>לקוח</th><th>סוג</th><th>הסכם ליווי</th><th>תאריך רכישת דירה</th><th>ימים עד רכישה</th><th>סטטוס תהליך</th><th>אחראי</th></tr></thead><tbody>${wonList}</tbody></table></div>` : '<div class="more-note">אין עדיין עסקאות שקנו</div>'}</div>
    <div class="card cd-list"><div class="card-head"><div><h3>העסקאות שנפלו · ${kn} · ${fell.length}</h3>
      <p class="more-note" style="padding:0;text-align:start">${nDrop} ירדו מליווי / מפריסייל בפיירברי. לחיצה על שם פותחת את כרטיס הלקוח.</p></div></div>
      ${fell.length ? `<div class="tbl-wrap flat"><table class="tight cd-dd"><thead><tr><th>לקוח</th><th>סוג</th><th>הסכם ליווי</th><th>ירד מליווי</th><th>אחראי</th></tr></thead><tbody>${list}</tbody></table></div>` : '<div class="more-note">אין עסקאות שנפלו</div>'}</div>
    <div class="more-note" style="margin-top:10px;margin-bottom:14px">איך זה נספר: נכנסו לליווי = עסקאות יד 1 / יד 2 בפיירברי שנוצרו מ-1.5.26 והפגישה המקושרת אליהן בסטטוס "הגיע וחתם" (בדיוק כמו אריח "הסכמי ליווי"). קנו = "סגר עסקה ממתין למפתח" / "קיבל מפתח" / "רכש פריסייל". נפלו = מי שסומן בפיירברי "ירד מליווי" (ביד 1: "ירד מפריסייל"). בתהליך = כל השאר שעדיין לא קנו.
      "% נפלו מכל מי שנכנס" = נפלו ÷ כל מי שחתם על הסכם ליווי. "% נפלו ממי שהוכרע" = נפלו ÷ (נפלו + קנו), בלי מי שעדיין בתהליך. נתוני אמת מפיירברי (קריאה בלבד), מסונכרנים כל 5 דקות${CF.at ? ' · נטען ' + new Date(CF.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : ''}.</div>`;
}
document.addEventListener('click', (e) => {
  const u = e.target.closest && e.target.closest('[data-cd="cfu"]'); if (u && (cur() === 'targets')) { e.stopPropagation(); CF.unit = u.dataset.v; render(); return; }
  const b = e.target.closest && e.target.closest('[data-cd="cfk"]'); if (!b || cur() !== 'targets') return;
  CF.k = b.dataset.v; render();
});

