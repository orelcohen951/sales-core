/* ---- live: "דשבורד מארק" + "נכסים יד 2" + "לקוחות ומאצ׳ים" (Orel 2026-11-24: "Mark and Snir working together at the highest level")
   Mark (field, second-hand deals + tours, Haifa & Krayot) finds properties, gets the documents, takes clients on 3-4 property
   tours and negotiates after the tour. Snir (financial planner) hands him an abbreviated, read-only client file.
   One board for both (0100): y2_props / y2_docs / y2_clients / y2_matches / y2_tasks / y2_log / y2_cfg, all through RPCs.
   - Match without waiting for the planner: deal type, budget, area, max negative monthly cash flow (y2Fit below).
   - Every property must get a match within cfg.match_days (14) days from the moment it enters: countdown + alert.
   - Every property: pre-tour sheet (sale reason + owner deadline shown big), documents -> AI CMA, written price quote
     (pros / cons), area info (AI web search), negotiation template + drafts, pinui-binui.
   - Mark's dashboard: target pace (month / week), alerts, tasks (postponing one answers with a friendly joke), clients by state
     with days since they came to him, WhatsApp group link per client, tours, and a shared activity feed with Snir.
   Fireberry is never touched. Snir's "לקוחות בליווי" track is read (trkCur) to suggest clients waiting for a match. */
var Y2 = null;
function y2S() { if (!Y2) Y2 = { d: null, busy: false, err: '', at: 0, sel: null, tab: 'info', add: false, f: { q: '', grp: 'all' }, per: 'm', cl: null, share: null, found: null, ai: {}, joke: null, cfg: false, ctab: 'all' }; return Y2; }
var Y2_KIND = [['regular', 'יד 2 רגילה'], ['reno', 'לשיפוץ / השבחה'], ['pb', 'פינוי בינוי'], ['div', 'דירה מחולקת'], ['other', 'אחר']];
var Y2_PST = [['new', 'חדש', ''], ['docs', 'אוסף מסמכים', 'warm'], ['ready', 'מוכן להצגה', 'ok'], ['tour', 'בסיורים', 'ok'], ['nego', 'משא ומתן', 'warm'], ['draft', 'טיוטות חוזה', 'warm'], ['signed', 'נחתם', 'ok'], ['dropped', 'ירד', '']];
var Y2_CST = [['wait_match', 'מחכה למאץ׳', 'warm'], ['matched', 'יש מאץ׳', 'ok'], ['tour', 'בסיור', 'ok'], ['nego', 'במשא ומתן', 'warm'], ['no_match', 'מחכה לעסקה (אין התאמה כרגע)', 'late'], ['closed', 'נסגרה עסקה', 'ok'], ['dropped', 'ירד', '']];
var Y2_MST = [['suggested', 'הצעת המערכת', ''], ['sent', 'נשלח ללקוח', 'warm'], ['tour', 'סיור', 'ok'], ['nego', 'משא ומתן', 'warm'], ['won', 'נסגרה עסקה', 'ok'], ['rejected', 'לא מתאים', '']];
var Y2_CITIES = ['חיפה', 'קריית אתא', 'קריית ביאליק', 'קריית מוצקין', 'קריית ים', 'קריית חיים', 'נשר', 'טירת כרמל', 'אחר'];
// the cash-flow assumptions of the automatic match (shown on the screen): purchase tax + costs on top of the price, the
// rest above the client's equity is a mortgage at this rate and term. A client's own planner numbers always win.
var Y2_COSTS = 0.1, Y2_RATE = 4.8, Y2_YEARS = 25;
var Y2_TOUR_CHK = [['reason', 'למה מוכרים? (לשמוע מהמוכר עצמו)'], ['deadline', 'עד מתי הם חייבים למכור?'], ['state', 'מצב הדירה והשיפוץ הנדרש'], ['build', 'מצב הבניין, ועד בית, מעלית, חניה'],
  ['light', 'אור, כיווני אוויר, רעש'], ['neigh', 'שכנים ואופי הרחוב'], ['rent', 'כמה אפשר להשכיר ולמי'], ['docs', 'מסמכים שחסרים לנו (טאבו, היתר, תשריט)']];
var Y2_NEGO = [['ask', 'מחיר מבוקש', 'n'], ['open', 'הצעת פתיחה שלנו', 'n'], ['target', 'מחיר יעד', 'n'], ['max', 'המקסימום של הלקוח (לא לחשוף)', 'n'],
  ['leverage', 'נקודות מיקוח (חסרונות, שיפוץ, דד-ליין של המוכר)', 't'], ['give', 'מה אפשר לתת (גמישות בתאריכים, תשלום מהיר, ריהוט)', 't'], ['need', 'מה המוכר באמת צריך', 't']];

function y2Lab(a, k) { const x = a.find((r) => r[0] === k); return x ? x[1] : (k || '—'); }
function y2Tone(a, k) { const x = a.find((r) => r[0] === k); return x ? x[2] : ''; }
function y2Days(t) { const x = Date.parse(t); return isFinite(x) ? Math.max(0, Math.floor((Date.now() - x) / 864e5)) : null; }
function y2Nis(v) { return v == null || v === '' || !isFinite(+v) ? '—' : '₪' + Math.round(+v).toLocaleString('he-IL'); }
function y2Date(t) { if (!t) return '—'; const d = new Date(t); return isNaN(d) ? '—' : d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }); }
function y2When(t) { if (!t) return '—'; const d = new Date(t); return isNaN(d) ? '—' : d.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function y2IsMark() { return !!(ME && ME.role === 'field'); }   // Mark + Shon (0204): the same field board
function y2First() { return ME ? String(ME.name || '').split(' ')[0] : ''; }
function y2Err(e) { const m = String((e && e.message) || e || ''); if (/y2_missing:/.test(m)) { toast('אי אפשר עדיין: חסרים פרטי חובה בנכס (' + m.split('y2_missing:')[1].trim().slice(0, 160) + '). ממלאים בלשונית "פרטים"'); return; } toast(/forbidden|42501/.test(m) ? 'אין הרשאה לפעולה הזו' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : /date/.test(m) ? 'תאריך לא תקין' : 'השמירה נכשלה: ' + m.slice(0, 120)); }
function y2Load(force, bg) {
  const Y = y2S(); if (Y.busy || (!force && Y.d && Date.now() - Y.at < 60000)) return;
  if (bg && typeof y2Typing === 'function' && y2Typing()) return;   // Orel 2/12: never refresh over what Mark is typing
  if (typeof __LIVE === 'undefined' || !__LIVE.y2Board) { Y.err = 'לא זמין'; return; }
  Y.busy = true;
  __LIVE.y2Board().then((d) => { Y.d = d; Y.err = ''; Y.at = Date.now(); }, (e) => { Y.err = String((e && e.message) || e); Y.at = Date.now(); })
    .finally(() => { Y.busy = false; if (['y2dash', 'y2props', 'y2clients', 'client', 'cal'].includes(cur()) && !(bg && typeof y2Typing === 'function' && y2Typing())) rerender(); });
}
function y2Wait() {
  const Y = y2S(); if (!Y.d && !Y.err) y2Load();
  if (Y.err && !Y.d) return `<div class="nudge">הלוח של יד 2 לא נטען (${esc(/forbidden|42501/.test(Y.err) ? 'אין הרשאה' : Y.err)}).</div>`;
  if (!Y.d) return '<div class="more-note">טוען את הלוח של יד 2…</div>';
  return '';
}
async function y2Do(fn, args, msg) {
  try { const r = await __LIVE.y2Rpc(fn, args); if (msg) toast(msg); y2Load(true); return r; } catch (e) { y2Err(e); throw e; }
}
// ---------------------------------------------------------------- data helpers
function y2P(id) { const D = y2S().d; return D && D.props.find((p) => p.id === id); }
function y2C(lead) { const D = y2S().d; return D && D.clients.find((c) => c.lead === lead); }
function y2Ms(o) { const D = y2S().d; return D ? D.matches.filter((m) => (!o.prop || m.prop_id === o.prop) && (!o.lead || m.lead === o.lead)) : []; }
function y2MatchDays() { const D = y2S().d; return (D && D.cfg && D.cfg.match_days) || 14; }
function y2Open(p) { return !['signed', 'dropped'].includes(p.status); }
function y2Matched(p) { return y2Ms({ prop: p.id }).some((m) => ['sent', 'tour', 'nego', 'won'].includes(m.status)); }
// days left to find a match (null once it has one, or when the property is closed)
function y2Left(p) { if (!y2Open(p) || y2Matched(p)) return null; return y2MatchDays() - (y2Days(p.created_at) || 0); }
function y2Kinds(c) {
  if (c.kinds && c.kinds.length) return c.kinds;
  const q = Array.isArray(c.qCls) ? c.qCls : [], k = [];
  if (q.includes('y2')) k.push('regular', 'reno'); if (q.includes('pb')) k.push('pb'); if (q.includes('div')) k.push('div');
  return k;
}
function y2Budget(c) { return +c.budget || +c.qBudget || 0; }
function y2Equity(c) { return +c.equity || +c.qEquity || 0; }
// monthly cash flow of a property for a client (rent minus the mortgage payment), with the assumptions above
function y2Flow(c, p) {
  if (!(+p.price > 0) || !(+p.rent > 0)) return null;
  const eq = y2Equity(c), loan = Math.max(0, +p.price * (1 + Y2_COSTS) - eq);
  const r = Y2_RATE / 100 / 12, n = Y2_YEARS * 12, pay = loan > 0 ? loan * r / (1 - Math.pow(1 + r, -n)) : 0;
  return Math.round(+p.rent - pay);
}
// the automatic match: hard rules (deal type, budget, max negative cash flow) and a 0-100 score with the reasons
function y2Fit(c, p) {
  const why = [], bad = []; let s = 0;
  const ks = y2Kinds(c);
  if (ks.length) { if (ks.includes(p.kind)) { s += 25; why.push('סוג עסקה מתאים'); } else bad.push('סוג עסקה אחר (' + y2Lab(Y2_KIND, p.kind) + ')'); } else { s += 12; why.push('סוג עסקה לא הוגדר'); }
  const B = y2Budget(c), pr = +p.price || 0;
  if (B && pr) { if (pr <= B) { s += 25; why.push('בתקציב'); } else if (pr <= B * 1.05) { s += 12; why.push('עד 5% מעל התקציב'); } else bad.push('מעל התקציב'); } else { s += 8; why.push(B ? 'אין מחיר לנכס' : 'אין תקציב'); }
  const A = String(c.area || '').trim();
  if (A) { const hit = [p.city, p.hood].filter(Boolean).some((x) => A.includes(String(x).trim()) || String(x).includes(A)); if (hit) { s += 25; why.push('באזור שביקש'); } else bad.push('אזור אחר'); } else { s += 15; why.push('כל אזור'); }
  const f = y2Flow(c, p);
  if (c.max_neg != null && c.max_neg !== '' && f != null) { if (f >= -(+c.max_neg)) { s += 20; why.push(f >= 0 ? 'תזרים חיובי' : 'תזרים שלילי בגבול שלו'); } else bad.push('תזרים שלילי ' + y2Nis(-f) + ' מעל המקסימום'); }
  else { s += 8; why.push(f == null ? 'אין שכירות לחישוב תזרים' : 'לא הוגדר תזרים שלילי מקסימלי'); }
  if (c.rooms_min && p.rooms) { if (+p.rooms >= +c.rooms_min) s += 5; else bad.push('פחות חדרים'); } else s += 3;
  if (p.cma && +p.cma.value_high > 0 && pr && pr < +p.cma.value_high) { s += 2; why.push('מתחת לשווי ב-CMA'); }
  return { s: bad.length ? Math.min(s, 35) : Math.min(100, s), ok: !bad.length, why, bad, flow: f };
}
function y2Best(c, n) {
  const D = y2S().d; if (!D) return [];
  return D.props.filter((p) => y2Open(p)).map((p) => ({ p, f: y2Fit(c, p) })).filter((x) => x.f.ok).sort((a, b) => b.f.s - a.f.s).slice(0, n || 50);
}
function y2Clients(st) { const D = y2S().d; return D ? D.clients.filter((c) => !st || (Array.isArray(st) ? st.includes(c.status) : c.status === st)) : []; }
function y2ActiveClients() { return y2Clients(['wait_match', 'matched', 'tour', 'nego', 'no_match']); }
// ---------------------------------------------------------------- shared bits
function y2Chip(a, k) { return `<span class="chip ${y2Tone(a, k)}">${esc(y2Lab(a, k))}</span>`; }
function y2DaysPill(d, warn, late, title) { if (d == null) return ''; const t = d > late ? 'late' : d > warn ? 'warm' : 'ok'; return `<span class="y2-days ${t}" title="${esc(title || '')}">${d}<small>ימים</small></span>`; }
function y2Countdown(p) {
  const L = y2Left(p); if (L == null) return y2Matched(p) ? '<span class="chip ok">✓ יש מאץ׳</span>' : '';
  const tot = y2MatchDays(), pct = Math.max(0, Math.min(100, Math.round((tot - L) / tot * 100))), t = L < 0 ? 'late' : L <= 3 ? 'warm' : 'ok';
  return `<div class="y2-cd ${t}"><div class="y2-cd-t">${L < 0 ? `עבר הזמן למאץ׳ ב-${-L} ימים` : L === 0 ? 'היום היום האחרון למאץ׳' : `נשארו ${L} ימים למאץ׳`}</div><div class="y2-cd-b"><i style="width:${pct}%"></i></div></div>`;
}
function y2Deadline(p, big) {
  if (!p.owner_deadline && !p.sale_reason) return '';
  const dl = p.owner_deadline ? Math.ceil((Date.parse(p.owner_deadline) - Date.parse(TODAY_ISO)) / 864e5) : null, t = dl == null ? '' : dl < 0 ? 'late' : dl <= 14 ? 'warm' : '';
  return `<div class="y2-why ${big ? 'big' : ''} ${t}">${p.sale_reason ? `<div><small>סיבת המכירה</small><b>${esc(p.sale_reason)}</b></div>` : ''}${p.owner_deadline ? `<div><small>הדד-ליין של בעל הדירה</small><b>${esc(p.owner_deadline.split('-').reverse().join('.'))}${dl != null ? ` · ${dl < 0 ? 'עבר' : dl === 0 ? 'היום' : 'עוד ' + dl + ' ימים'}` : ''}</b></div>` : ''}</div>`;
}
function y2WaPhone(ph) { return 'https://wa.me/972' + String(ph || '').replace(/\D/g, '').replace(/^972/, '').replace(/^0/, ''); }
function y2WaBtns(c) {
  if (!c.phone) return '';
  const first = String(c.name || '').split(' ')[0];
  if (c.wa_link) {
    const msg = `היי ${first}, כאן מארק מ-My Side 🏠 פתחתי לנו קבוצה כדי שנוכל לשתף נכסים, סיורים ומסמכים במקום אחד: ${c.wa_link}`;
    return `<a class="btn sm glass" target="_blank" rel="noopener" href="${esc(c.wa_link)}">${ic('chat', 14)}לקבוצה</a><a class="btn sm glass" target="_blank" rel="noopener" href="${esc(y2WaPhone(c.phone) + '?text=' + encodeURIComponent(msg))}">${ic('users', 14)}הזמנת הלקוח לקבוצה</a>`;
  }
  return `<button type="button" class="btn sm glass" data-y2="wagrp" data-id="${esc(c.lead)}">${ic('chat', 14)}פתיחת קבוצה עם הלקוח</button>`;
}
function y2LeadLink(c) { return (isMgr() || (ME && ME.id === 'yossi')) && S.leads.some((l) => l.id === c.lead) ? `<a href="#client-${esc(c.lead)}" class="y2-lk">${esc(c.name || 'ללא שם')}</a>` : `<b>${esc(c.name || 'ללא שם')}</b>`; }
// ---------------------------------------------------------------- the dashboard (Mark; managers see it as "דשבורד מארק")
function y2Per(per) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  if (per === 'w') { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); const e = new Date(d); e.setDate(e.getDate() + 7); return { a: d, b: e, frac: Math.min(1, (now - d) / (e - d)), n: 'השבוע' }; }
  const a = new Date(y, m, 1), b = new Date(y, m + 1, 1); return { a, b, frac: Math.min(1, (now - a) / (b - a)), n: 'החודש' };
}
function y2Metric(k, P) {
  const D = y2S().d, inP = (t) => { const x = Date.parse(t); return isFinite(x) && x >= +P.a && x < +P.b && x <= Date.now(); };
  if (k === 'tours') return D.matches.filter((m) => m.tour_at && inP(m.tour_at) && m.status !== 'rejected').length;
  if (k === 'sent') return D.matches.filter((m) => m.status !== 'suggested' && inP(m.status === 'sent' ? m.status_at : m.created_at)).length;
  if (k === 'props') return D.props.filter((p) => inP(p.created_at)).length;
  if (k === 'deals') return D.matches.filter((m) => m.status === 'won' && inP(m.status_at)).length;
  return 0;
}
var Y2_MET = [['tours', 'סיורים שהתקיימו', 'סיורים'], ['sent', 'נכסים שהוצגו ללקוחות', 'הצגות'], ['props', 'נכסים חדשים שאיתרת', 'נכסים'], ['deals', 'עסקאות שנסגרו', 'עסקאות']];
function y2Tiles(per) {
  const D = y2S().d, P = y2Per(per), T = (D.cfg && D.cfg.targets) || {}, days = (P.b - P.a) / 864e5;
  return `<div class="grid g-4 stagger y2-tiles">${Y2_MET.map(([k, n]) => {
    const v = y2Metric(k, P), mt = +T[k] || 0, tg = mt ? (per === 'w' ? Math.max(1, Math.round(mt * 7 / 30)) : mt) : 0, exp = tg ? tg * P.frac : null, ps = tg ? paceState(v, exp) : null;
    return uiTile({ title: n + ' ' + P.n, value: v, raw: v, target: tg || null, pace: tg ? Math.round(P.frac * 100) : null, tone: ps ? ps.cls : '', chip: ps ? `${ps.i} ${ps.t}` : (tg ? '' : 'יעד עוד לא הוגדר'), chipTone: ps ? ps.chg : 'flat',
      details: tg ? `צריך להיות היום על ${Math.round(exp * 10) / 10} · ${per === 'w' ? 'יעד שבועי מחושב מהחודשי' : 'יעד חודשי'}` : (days ? '' : '') });
  }).join('')}</div>`;
}
function y2Alerts() {
  const D = y2S().d, A = [], now = Date.now(), soon = now + 864e5 * 1.5;
  D.tasks.filter((t) => !t.done_at && t.owner === 'mark' && Date.parse(t.due) < now).forEach((t) => A.push(['late', `משימה באיחור: ${t.title}`, 'task', t.id]));
  D.props.filter(y2Open).forEach((p) => { const L = y2Left(p); if (L != null && L <= 3) A.push([L < 0 ? 'late' : 'warm', `${p.title || p.street || 'נכס'}: ${L < 0 ? 'עבר הזמן למאץ׳' : `נשארו ${L} ימים למאץ׳`}`, 'prop', p.id]); });
  D.props.filter(y2Open).forEach((p) => { if (!p.owner_deadline) return; const dl = Math.ceil((Date.parse(p.owner_deadline) - Date.parse(TODAY_ISO)) / 864e5); if (dl >= 0 && dl <= 7) A.push(['warm', `${p.title || 'נכס'}: הדד-ליין של בעל הדירה בעוד ${dl} ימים`, 'prop', p.id]); });
  D.matches.filter((m) => m.tour_at && Date.parse(m.tour_at) > now && Date.parse(m.tour_at) < soon).forEach((m) => { const c = y2C(m.lead), p = y2P(m.prop_id); A.push(['ok', `סיור ${y2When(m.tour_at)}: ${c ? c.name : ''} · ${p ? (p.title || p.street) : ''}`, 'prop', m.prop_id]); });
  D.clients.filter((c) => y2Days(c.shared_at) <= 2 && c.status === 'wait_match').forEach((c) => A.push(['ok', `לקוח חדש משניר: ${c.name}`, 'client', c.lead]));
  y2Clients('wait_match').filter((c) => y2Days(c.shared_at) > 14 && !y2Best(c, 1).length).forEach((c) => A.push(['late', `${c.name} מחכה ${y2Days(c.shared_at)} ימים ואין לו נכס מתאים`, 'client', c.lead]));
  y2Unread().forEach((g) => { const c = y2C(g.ref); A.unshift(['ok', `💬 ${g.by_name || ''}: ${String(g.text).slice(0, 80)}${c ? ' (' + c.name + ')' : ''}`, 'client', g.ref]); });
  if (typeof y2PlusAlerts === 'function') A.push(...y2PlusAlerts());
  if (!A.length) return `<div class="card y2-alerts calm">${ic('check', 16)} אין התראות פתוחות. יום טוב לאתר נכס חדש 🏠</div>`;
  return `<div class="card y2-alerts"><h3>${ic('bolt', 16)} התראות <span class="k-n">${A.length}</span></h3>${A.slice(0, 12).map(([t, x, k, id]) => `<button type="button" class="y2-al ${t}" data-y2="go" data-k="${k}" data-id="${esc(id)}">${esc(x)}</button>`).join('')}</div>`;
}
function y2TaskRow(t) {
  const late = !t.done_at && Date.parse(t.due) < Date.now(), c = t.lead && y2C(t.lead), p = t.prop_id && y2P(t.prop_id);
  return `<div class="y2-task ${t.done_at ? 'done' : ''} ${late ? 'late' : ''}">
    <button type="button" class="y2-tick" data-y2="tdone" data-id="${t.id}" data-v="${t.done_at ? 0 : 1}" aria-label="${t.done_at ? 'החזרה' : 'בוצע'}">${t.done_at ? '✓' : ''}</button>
    <div class="y2-task-b"><b>${esc(t.title)}</b><small>${y2When(t.due)}${c ? ' · ' + esc(c.name) : ''}${p ? ' · ' + esc(p.title || p.street || '') : ''}${t.owner === 'yossi' ? ' · לשניר' : ''}${t.postponed ? ` · <span class="y2-pp">נדחתה ${t.postponed} ${t.postponed === 1 ? 'פעם' : 'פעמים'}</span>` : ''}</small></div>
    ${t.done_at ? '' : `<details class="y2-pmenu"><summary class="btn sm glass">דחייה</summary><div><button type="button" data-y2="tpost" data-id="${t.id}" data-h="2">שעתיים</button><button type="button" data-y2="tpost" data-id="${t.id}" data-h="tom">מחר בבוקר</button><button type="button" data-y2="tpost" data-id="${t.id}" data-h="168">שבוע</button></div></details>`}
  </div>`;
}
function y2Tasks(owner) {
  const D = y2S().d, open = D.tasks.filter((t) => !t.done_at && (!owner || t.owner === owner)).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  const done = D.tasks.filter((t) => t.done_at && (!owner || t.owner === owner) && y2Days(t.done_at) <= 2);
  return `<div class="card y2-tasks"><div class="y2-h"><h3>${ic('tasks', 16)} משימות</h3><button type="button" class="btn sm" data-y2="tnew">${ic('plus', 14)}משימה</button></div>
    ${Y2.tnew ? `<div class="y2-form y2-tform"><input class="inp" id="y2-t-title" maxlength="200" placeholder="מה צריך לעשות?"><input class="inp" type="datetime-local" id="y2-t-due" value="${esc(new Date(Date.now() + 36e5 * 2 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16))}">
      <select class="sel" id="y2-t-lead"><option value="">בלי לקוח</option>${y2ActiveClients().map((c) => `<option value="${esc(c.lead)}">${esc(c.name)}</option>`).join('')}</select>
      ${y2IsMark() ? '' : `<select class="sel" id="y2-t-owner"><option value="mark">למארק</option><option value="yossi">לשניר</option></select>`}
      <button type="button" class="btn primary" data-y2="tsave">שמירה</button><button type="button" class="btn" data-y2="tcancel">ביטול</button></div>` : ''}
    ${open.length ? open.slice(0, 30).map(y2TaskRow).join('') : '<div class="more-note">אין משימות פתוחות 🎉</div>'}
    ${done.length ? `<details class="y2-dn"><summary>בוצעו ביומיים האחרונים (${done.length})</summary>${done.map(y2TaskRow).join('')}</details>` : ''}</div>`;
}
function y2ClientRow(c, opt) {
  const d = y2Days(c.shared_at), best = y2Best(c, 3);
  return `<div class="y2-cl">
    <div class="y2-cl-h">${y2DaysPill(d, 14, 30, 'ימים מאז שהלקוח הגיע למארק')}<div class="y2-cl-n">${y2LeadLink(c)}<small>${y2Chip(Y2_CST, c.status)} · תקציב ${y2Nis(y2Budget(c))}${c.area ? ' · ' + esc(c.area) : ''}${c.max_neg != null ? ' · תזרים שלילי עד ' + y2Nis(c.max_neg) : ''}</small></div></div>
    ${c.character ? `<div class="y2-char">“${esc(c.character)}”</div>` : ''}
    ${opt && opt.best !== false ? (best.length ? `<div class="y2-best">${best.map((x) => `<button type="button" class="y2-bp" data-y2="open" data-id="${x.p.id}">${esc(x.p.title || x.p.street || 'נכס')} <b>${x.f.s}%</b></button>`).join('')}</div>` : '<div class="y2-best none">אין כרגע נכס שעובר את כל התנאים</div>') : ''}
    <div class="y2-acts">${y2WaBtns(c)}<button type="button" class="btn sm glass" data-y2="cl" data-id="${esc(c.lead)}">${ic('kanban', 14)}התיק והמאצ׳ים</button></div></div>`;
}
function y2Buckets() {
  const Y = y2S(), D = Y.d, B = [
    ['deals', 'עסקאות', D.clients.filter((c) => c.status === 'nego' || y2Ms({ lead: c.lead }).some((m) => m.status === 'nego'))],
    ['all', 'כל הלקוחות', y2ActiveClients()],
    ['wait', 'מחכה למאץ׳', y2Clients('wait_match')],
    ['nomatch', 'מחכה לעסקה', y2Clients('no_match')],
  ], cur0 = B.find((b) => b[0] === Y.ctab) || B[1];
  return `<div class="card y2-buck"><div class="y2-h"><h3>${ic('users', 16)} הלקוחות שלי</h3><div class="seg" role="tablist">${B.map(([k, n, L]) => `<button type="button" class="${k === cur0[0] ? 'on' : ''}" data-y2="ctab" data-k="${k}">${n} <b>${L.length}</b></button>`).join('')}</div></div>
    ${cur0[2].length ? cur0[2].sort((a, b) => Date.parse(a.shared_at) - Date.parse(b.shared_at)).map((c) => y2ClientRow(c)).join('') : `<div class="more-note">${cur0[0] === 'nomatch' ? 'אין לקוחות שמחכים לעסקה. לקוח בלי התאמה עובר לכאן מהתיק שלו.' : 'אין לקוחות כאן כרגע.'}</div>`}</div>`;
}
function y2Tours() {
  const D = y2S().d, now = Date.now(), L = D.matches.filter((m) => m.tour_at && Date.parse(m.tour_at) > now - 36e5 * 3).sort((a, b) => Date.parse(a.tour_at) - Date.parse(b.tour_at));
  return `<div class="card y2-tours"><h3>${ic('cal', 16)} סיורים קרובים</h3>${L.length ? L.slice(0, 10).map((m) => { const c = y2C(m.lead), p = y2P(m.prop_id); return `<button type="button" class="y2-tour" data-y2="open" data-id="${m.prop_id}"><b>${y2When(m.tour_at)}</b><span>${esc(c ? c.name : '')} · ${esc(p ? (p.title || p.street || '') : '')}</span>${p ? y2Deadline(p) : ''}</button>`; }).join('') : '<div class="more-note">אין סיורים קבועים. קובעים סיור מתוך ההתאמות של נכס.</div>'}</div>`;
}
function y2Feed() {
  const D = y2S().d;
  return `<details class="card y2-feed"><summary><b>${ic('log', 16)} מה קרה אצל מארק ושניר</b> <small>(${D.log.length})</small></summary>${D.log.slice(0, 40).map((g) => `<div class="y2-fl"><small>${y2When(g.at)}</small> ${esc(g.text)} <small>· ${esc(g.by_name || '')}</small></div>`).join('')}</details>`;
}
function y2CfgCard() {
  const D = y2S().d; if (!D.mgr) return '';
  const T = D.cfg.targets || {};
  return `<details class="card y2-cfg" ${Y2.cfg ? 'open' : ''}><summary data-y2="cfgt"><b>${ic('gear', 16)} הגדרות מארק (מנהלים)</b> <small>יעדים חודשיים, ימים למאץ׳, משפטי הדחייה</small></summary>
    <div class="y2-form">${Y2_MET.map(([k, n]) => `<label>${n} בחודש <input class="inp" type="number" min="0" max="500" data-y2c="t.${k}" value="${esc(T[k] || '')}" placeholder="אין יעד"></label>`).join('')}
    <label>ימים למצוא מאץ׳ לנכס <input class="inp" type="number" min="1" max="90" data-y2c="match_days" value="${esc(D.cfg.match_days)}"></label>
    <label class="wide">משפטים כשמארק דוחה משימה (שורה לכל משפט) <textarea class="inp" rows="6" data-y2c="jokes">${esc((D.cfg.jokes || []).join('\n'))}</textarea></label>
    <div class="y2-acts"><button type="button" class="btn primary" data-y2="cfgsave">שמירת ההגדרות</button></div></div></details>`;
}
function vY2Dash() {
  const w = y2Wait(); if (w) return w;
  const Y = y2S(), D = Y.d, h = new Date().getHours(), hi = h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : 'ערב טוב';
  const props = D.props.filter(y2Open), noMatch = props.filter((p) => y2Left(p) != null);
  return `<div class="head fade-in"><div><h1>${y2IsMark() ? `${hi} ${esc(y2First())} 👋` : 'דשבורד מארק'}</h1><p>${y2IsMark() ? 'הנכסים, הלקוחות שקיבלת משניר, הסיורים והמשימות שלך במקום אחד.' : 'מה שמארק רואה: יד 2 וסיורים בחיפה והקריות, מסונכרן עם שניר.'}</p></div>
    <div class="acts"><button type="button" class="btn primary" data-y2="padd">${ic('plus')}נכס חדש</button><a class="btn" href="#y2props">${ic('building')}נכסים</a><a class="btn" href="#cal">${ic('cal')}יומן</a><button type="button" class="btn" data-y2="reload" aria-label="רענון">${ic('log')}</button></div></div>
   <div class="y2-per"><div class="seg">${[['m', 'חודשי'], ['w', 'שבועי']].map(([k, n]) => `<button type="button" class="${Y.per === k ? 'on' : ''}" data-y2="per" data-k="${k}">${n}</button>`).join('')}</div>
     <small>${props.length} נכסים פעילים · ${noMatch.length} עוד בלי מאץ׳ · ${y2ActiveClients().length} לקוחות אצלך</small></div>
   ${Y.field ? y2FieldForm() : y2FieldBtn()}
   ${y2Tiles(Y.per)}
   <div class="y2-grid"><div class="y2-col">${y2DebriefCard()}${y2Alerts()}${y2Buckets()}</div><div class="y2-col">${y2Tasks(y2IsMark() ? 'mark' : '')}${y2Tours()}</div></div>
   ${y2Feed()}${y2CfgCard()}${y2ListsCard()}${y2JokeBox()}`;
}
function y2JokeBox() { const j = y2S().joke; if (!j) return ''; return `<div class="y2-joke" role="status"><div class="y2-joke-e">😜</div><div><b>${esc(j.t)}</b><small>${esc(j.s)}</small></div><button type="button" class="btn sm" data-y2="jokex">סגור, אני על זה</button></div>`; }
function y2JokeFor(n) {
  const D = y2S().d, J = (D && D.cfg && Array.isArray(D.cfg.jokes) && D.cfg.jokes.filter(Boolean)) || [];
  if (!J.length) return 'נדחתה. רק אל תשכח אותה 😉';
  y2S().ji = ((y2S().ji == null ? Math.floor(Math.random() * J.length) : y2S().ji) + 1) % J.length;
  return J[y2S().ji];
}
// ---------------------------------------------------------------- the properties board
var Y2_GRP = [['wait', 'מחכה למאץ׳', ['new', 'docs', 'ready']], ['tour', 'בסיורים', ['tour']], ['nego', 'משא ומתן וטיוטות', ['nego', 'draft']], ['signed', 'נחתם', ['signed']]];
function y2Card(p) {
  const ms = y2Ms({ prop: p.id }), best = y2ActiveClients().map((c) => y2Fit(c, p)).filter((f) => f.ok).length, sqm = +p.sqm > 0 && +p.price > 0 ? Math.round(p.price / p.sqm) : null;
  return `<button type="button" class="y2-card" data-y2="open" data-id="${p.id}">
    <div class="y2-card-h"><b>${esc(p.title || p.street || 'נכס ללא שם')}</b>${y2Chip(Y2_PST, p.status)}</div>
    <small>${esc([p.city, p.hood, p.street && p.title ? p.street : ''].filter(Boolean).join(' · ') || 'אין כתובת')}</small>
    <div class="y2-card-n"><b>${y2Nis(p.price)}</b>${p.rooms ? `<span>${esc(p.rooms)} חד׳</span>` : ''}${p.sqm ? `<span>${esc(p.sqm)} מ״ר</span>` : ''}${sqm ? `<span>${y2Nis(sqm)} למ״ר</span>` : ''}</div>
    <div class="y2-card-t"><span class="chip">${esc(y2Lab(Y2_KIND, p.kind))}</span>${p.pinui ? '<span class="chip warm">פינוי בינוי</span>' : y2PbChip(p)}${p.loc ? '<span class="chip">📍</span>' : ''}${p.docs.length ? `<span class="chip">${ic('doc', 12)} ${p.docs.length}</span>` : ''}${p.cma ? '<span class="chip ok">CMA</span>' : ''}${typeof y2MissChip === 'function' ? y2MissChip(p) : ''}${typeof y2YieldChip === 'function' ? y2YieldChip(p) + y2PbStaleChip(p) : ''}<span class="chip ${best ? 'ok' : ''}">${best} לקוחות מתאימים</span>${ms.filter((m) => m.status !== 'rejected' && m.status !== 'suggested').length ? `<span class="chip warm">${ms.filter((m) => m.status !== 'rejected' && m.status !== 'suggested').length} בתהליך</span>` : ''}</div>
    ${y2Deadline(p)}${y2Countdown(p)}</button>`;
}
function y2AddForm() {
  return `<div class="card y2-add"><h3>${ic('plus', 16)} נכס חדש</h3><div class="y2-form" data-y2form="new">
    <label>שם קצר <input class="inp" data-f="title" maxlength="120" placeholder="3 חד׳ בהדר, משופצת"></label>
    <label>עיר <select class="sel" data-f="city">${Y2_CITIES.map((c) => `<option>${c}</option>`).join('')}</select></label>
    <label>שכונה <input class="inp" data-f="hood" maxlength="80"></label><label>רחוב ומספר <input class="inp" data-f="street" maxlength="120"></label>
    <label>מחיר מבוקש ₪ <input class="inp" type="number" data-f="price" min="0"></label><label>שכירות צפויה בחודש ₪ <input class="inp" type="number" data-f="rent" min="0"></label>
    <label>חדרים <input class="inp" type="number" step="0.5" data-f="rooms" min="0"></label><label>מ״ר <input class="inp" type="number" data-f="sqm" min="0"></label>
    <label>סוג עסקה <select class="sel" data-f="kind">${Y2_KIND.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
    <label>מקור <select class="sel" data-f="source"><option value="broker">מתווך</option><option value="private">מוכר פרטי</option><option value="other">אחר</option></select></label>
    <label>איש קשר (שם וטלפון) <input class="inp" data-f="contact" maxlength="200"></label>
    <label class="wide y2-hot">סיבת המכירה <input class="inp" data-f="sale_reason" maxlength="500" placeholder="ירושה, מעבר דירה, גירושין, צריכים כסף לדירה אחרת…"></label>
    <label class="y2-hot">הדד-ליין של בעל הדירה <input class="inp" type="date" data-f="owner_deadline"></label>
    <div class="y2-acts wide"><button type="button" class="btn primary" data-y2="psave" data-id="">שמירה והתחלת ספירת 14 הימים</button><button type="button" class="btn" data-y2="pcancel">ביטול</button></div></div></div>`;
}
function vY2Props() {
  const w = y2Wait(); if (w) return w;
  const Y = y2S(); if (Y.sel && y2P(Y.sel)) return y2Page(y2P(Y.sel));
  const D = Y.d, q = Y.f.q.trim(), L = D.props.filter((p) => p.status !== 'dropped' && (!q || [p.title, p.city, p.hood, p.street, p.contact].join(' ').includes(q)) && (!Y.f.miss || (y2Open(p) && y2Missing(p).length)));
  const open = D.props.filter(y2Open), wait = open.filter((p) => y2Left(p) != null), over = wait.filter((p) => y2Left(p) < 0), dl = open.filter((p) => p.owner_deadline && (Date.parse(p.owner_deadline) - Date.parse(TODAY_ISO)) / 864e5 <= 14);
  return `<div class="head fade-in"><div><h1>נכסים יד 2</h1><p>לוח העסקאות של מארק ושניר: כל נכס שנכנס צריך למצוא מאץ׳ תוך ${y2MatchDays()} ימים. לחיצה על נכס פותחת את התיק שלו.</p></div>
    <div class="acts"><button type="button" class="btn primary" data-y2="padd">${ic('plus')}נכס חדש</button><button type="button" class="btn" data-y2f="open">📍 נכס מהשטח</button><a class="btn" href="#y2clients">${ic('users')}לקוחות ומאצ׳ים</a><button type="button" class="btn" data-y2="reload">${ic('log')}רענון</button></div></div>
   <div class="grid g-4 stagger">${kKpi(open.length, 'נכסים פעילים', `${D.props.filter((p) => p.status === 'signed').length} נחתמו`)}${kKpi(wait.length, 'מחכים למאץ׳', `${over.length} עברו את ${y2MatchDays()} הימים`)}${kKpi(dl.length, 'דד-ליין של מוכר בשבועיים', 'הזדמנות למשא ומתן')}${kKpi(y2Clients('wait_match').length, 'לקוחות מחכים לנכס', `${y2Clients('no_match').length} בלי התאמה כרגע`)}</div>
   ${Y.field ? y2FieldForm() : ''}${Y.add ? y2AddForm() : ''}
   <div class="y2-bar"><input class="inp" type="search" data-y2q placeholder="חיפוש לפי שם, עיר, רחוב, איש קשר" value="${esc(Y.f.q)}">${typeof y2MissFilterBtn === 'function' ? y2MissFilterBtn() : ''}</div>
   <div class="y2-board">${Y2_GRP.map(([k, n, st]) => { const G = L.filter((p) => st.includes(p.status)).sort((a, b) => (y2Left(a) ?? 999) - (y2Left(b) ?? 999)); return `<div class="y2-bcol"><div class="y2-bcol-h"><b>${n}</b><span class="k-n">${G.length}</span></div>${G.length ? G.map(y2Card).join('') : '<div class="more-note">אין נכסים</div>'}</div>`; }).join('')}</div>${y2ListsCard()}`;
}
// ---------------------------------------------------------------- one property
var Y2_TABS = [['info', 'פרטים'], ['tour', 'לפני סיור'], ['docs', 'מסמכים ו-CMA'], ['quote', 'הצעת מחיר'], ['area', 'האזור'], ['nego', 'משא ומתן'], ['match', 'התאמות ללקוחות']];
function y2In(f, v, o) { o = o || {}; return `<label class="${o.wide ? 'wide' : ''} ${o.hot ? 'y2-hot' : ''}">${o.n}${o.t === 'ta' ? `<textarea class="inp" rows="${o.rows || 3}" data-f="${f}" maxlength="${o.max || 3000}">${esc(v || '')}</textarea>` : o.t === 'sel' ? `<select class="sel" data-f="${f}">${o.opts.map(([k, n]) => `<option value="${esc(k)}" ${String(v || '') === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : `<input class="inp" ${o.t ? `type="${o.t}"` : ''} ${o.step ? `step="${o.step}"` : ''} data-f="${f}" value="${esc(v == null ? '' : v)}" maxlength="${o.max || 200}">`}</label>`; }
function y2Page(p) {
  const Y = y2S(), tab = Y.tab;
  return `<div class="head fade-in"><div><button type="button" class="btn sm glass" data-y2="back">→ כל הנכסים</button><h1>${esc(p.title || p.street || 'נכס')}</h1><p>${esc([p.city, p.hood, p.street].filter(Boolean).join(' · '))} · ${y2Nis(p.price)} · נכנס ${y2Date(p.created_at)} ע״י ${esc(p.by_name || '')}</p></div>
    <div class="acts">${typeof y2ShareBtn === 'function' ? y2ShareBtn(p, null) : ''}${y2Chip(Y2_PST, p.status)}<select class="sel" data-y2s="pstatus" data-id="${p.id}" aria-label="סטטוס הנכס">${Y2_PST.map(([k, n]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
   <div class="y2-top">${y2Deadline(p, true)}${y2Countdown(p)}</div>${tab !== 'info' && typeof y2MissBox === 'function' && y2Missing(p).length ? y2MissBox(p, 0) : ''}
   <div class="seg y2-tabs" role="tablist">${Y2_TABS.map(([k, n]) => `<button type="button" role="tab" class="${k === tab ? 'on' : ''}" data-y2="tab" data-k="${k}">${n}${k === 'docs' && p.docs.length ? ` (${p.docs.length})` : ''}</button>`).join('')}</div>
   <div class="card y2-pane">${({ info: y2TInfo, tour: y2TTour, docs: y2TDocs, quote: y2TQuote, area: y2TArea, nego: y2TNego, match: y2TMatch }[tab] || y2TInfo)(p)}</div>${typeof y2SharePanel === 'function' ? y2SharePanel(p) : ''}`;
}
function y2SaveBtn(p, label) { return `<div class="y2-acts wide"><button type="button" class="btn primary" data-y2="psave" data-id="${p.id}">${label || 'שמירה'}</button></div>`; }
function y2TInfo(p) {
  const pb = !p.pinui && y2PbHit(p);
  const pbOld = typeof y2PbStale === 'function' ? y2PbStale(p) : null;
  return `${typeof y2MissBox === 'function' ? y2MissBox(p, 1) : ''}${pbOld != null ? `<div class="nudge">🏗️ מידע פינוי בינוי עודכן לאחרונה לפני ${pbOld} ימים. לבדוק סטטוס תכנוני ואחוז חתימות, לעדכן ולשמור (התאריך מתעדכן לבד).</div>` : ''}<div class="y2-acts y2-seller">${y2SellerBtns(p)}</div>${pb ? `<div class="nudge ok">לפי רשימת פינוי בינוי: ${esc(y2PbLabel(pb))}${pb.note ? ' · ' + esc(pb.note) : ''}</div>` : ''}<div class="y2-form" data-y2form="${p.id}">${y2In('title', p.title, { n: 'שם קצר' })}${y2In('city', p.city, { n: 'עיר', t: 'sel', opts: Y2_CITIES.map((c) => [c, c]) })}${y2In('hood', p.hood, { n: 'שכונה' })}${y2In('street', p.street, { n: 'רחוב ומספר' })}
    ${y2In('price', p.price, { n: 'מחיר מבוקש ₪', t: 'number' })}${y2In('rent', p.rent, { n: 'שכירות צפויה ₪ לחודש', t: 'number' })}${y2In('rooms', p.rooms, { n: 'חדרים', t: 'number', step: '0.5' })}${y2In('sqm', p.sqm, { n: 'מ״ר', t: 'number' })}${y2In('floor', p.floor, { n: 'קומה' })}
    ${y2In('kind', p.kind, { n: 'סוג עסקה', t: 'sel', opts: Y2_KIND })}${y2In('source', p.source, { n: 'מקור', t: 'sel', opts: [['', '—'], ['broker', 'מתווך'], ['private', 'מוכר פרטי'], ['other', 'אחר']] })}${y2In('contact', p.contact, { n: 'איש קשר (שם וטלפון)' })}
    ${y2In('sale_reason', p.sale_reason, { n: 'סיבת המכירה', wide: 1, hot: 1, max: 500 })}${y2In('owner_deadline', p.owner_deadline, { n: 'הדד-ליין של בעל הדירה', t: 'date', hot: 1 })}
    ${y2In('pinui', p.pinui, { n: 'פינוי בינוי / תמ״א (מה ידוע ובאיזה שלב)', wide: 1, max: 300 })}${y2In('note', p.note, { n: 'הערות', t: 'ta', wide: 1, max: 2000 })}${typeof y2YieldBox === 'function' ? `<div class="wide" data-y2yield>${y2YieldBox(y2YieldOf(p))}</div>` : ''}${typeof y2SpecForm === 'function' ? y2SpecForm(p) : ''}${y2SaveBtn(p, 'שמירת כל הפרטים')}</div>`;
}
function y2TTour(p) {
  const T = p.tour || {}, chk = T.chk || {};
  return `<div class="y2-pre"><div class="y2-acts y2-seller">${y2SellerBtns(p)}</div>${y2Deadline(p, true) || '<div class="nudge">עוד לא נכתבו סיבת המכירה והדד-ליין של בעל הדירה. אלה שני הדברים הכי חשובים למשא ומתן: ממלאים אותם בלשונית "פרטים".</div>'}
    <div class="y2-pre-n"><span>${y2Nis(p.price)}</span>${p.rooms ? `<span>${esc(p.rooms)} חד׳</span>` : ''}${p.sqm ? `<span>${esc(p.sqm)} מ״ר</span>` : ''}${p.floor ? `<span>קומה ${esc(p.floor)}</span>` : ''}${p.rent ? `<span>שכירות ${y2Nis(p.rent)}</span>` : ''}</div>
    <h3>מה לבדוק בסיור</h3><div class="y2-chk">${Y2_TOUR_CHK.map(([k, n]) => `<label><input type="checkbox" data-y2t="${k}" data-id="${p.id}" ${chk[k] ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div>
    <div class="y2-form" data-y2form="${p.id}"><label class="wide">סיכום הסיור (מה הלקוח אמר, מה ראינו) <textarea class="inp" rows="4" data-tour="notes" maxlength="3000">${esc(T.notes || '')}</textarea></label>${y2SaveBtn(p, 'שמירת הסיכום')}</div></div>`;
}
function y2TDocs(p) {
  const A = y2S().ai[p.id + ':cma'], C = p.cma;
  return `<div class="y2-docs"><div class="y2-h"><h3>מסמכים</h3><label class="btn sm">${ic('upload', 14)}העלאת מסמכים<input type="file" multiple hidden data-y2up="${p.id}" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.xls,.xlsx,.txt,.csv"></label></div>
    ${p.docs.length ? p.docs.map((d) => `<div class="y2-doc">${ic('doc', 14)}<button type="button" class="linkbtn" data-y2="dopen" data-p="${esc(d.path)}">${esc(d.name)}</button>${typeof y2SlotChip === 'function' ? y2SlotChip(d) : ''}<small>${d.size ? Math.round(d.size / 1024) + 'KB · ' : ''}${y2Date(d.at)} · ${esc(d.by || '')}</small><button type="button" class="linkbtn y2-x" data-y2="ddel" data-id="${d.id}" data-p="${esc(d.path)}" aria-label="מחיקה">${ic('x', 13)}</button></div>`).join('') : '<div class="more-note">עוד אין מסמכים. נסח טאבו, היתר, תשריט, מודעה, עסקאות השוואה או שומה: כל מה שמארק מקבל מהמוכר.</div>'}
    <div class="y2-h"><h3>סיכום CMA אוטומטי</h3><button type="button" class="btn sm ${C ? 'glass' : 'primary'}" data-y2="cma" data-id="${p.id}" ${p.docs.length ? '' : 'disabled'}>${ic('spark', 14)}${A && A.busy ? 'קורא את המסמכים…' : C ? 'הפקה מחדש' : 'הפקת CMA מהמסמכים'}</button></div>
    ${A && A.err ? `<div class="nudge">${esc(A.err)}</div>` : ''}${C ? y2CmaView(C) : '<div class="more-note">המערכת קוראת את המסמכים ומסכמת: טווח שווי, מחיר למ״ר, עסקאות השוואה, יתרונות, חסרונות, סיכונים ומה חסר. רשימת הבדיקות של שניר תיכנס לכאן כשתגיע.</div>'}</div>`;
}
function y2CmaView(C) {
  const li = (a) => (a || []).length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<small>—</small>';
  return `<div class="y2-cma"><p>${esc(C.summary || '')}</p>
    <div class="y2-pre-n"><span>שווי: ${C.value_low ? y2Nis(C.value_low) + ' עד ' + y2Nis(C.value_high) : 'אין בסיס במסמכים'}</span>${C.price_sqm ? `<span>${y2Nis(C.price_sqm)} למ״ר</span>` : ''}${C.rent_est ? `<span>שכירות ${y2Nis(C.rent_est)}</span>` : ''}</div>
    ${C.offer_hint ? `<div class="y2-why"><div><small>נקודת פתיחה למשא ומתן</small><b>${esc(C.offer_hint)}</b></div></div>` : ''}
    <div class="y2-3"><div><h4>יתרונות</h4>${li(C.pros)}</div><div><h4>חסרונות</h4>${li(C.cons)}</div><div><h4>סיכונים</h4>${li(C.risks)}</div></div>
    ${(C.comps || []).length ? `<h4>עסקאות השוואה מהמסמכים</h4><div class="tbl-wrap"><table><thead><tr><th>תיאור</th><th>מחיר</th><th>מ״ר</th><th>תאריך</th><th>מקור</th></tr></thead><tbody>${C.comps.map((c) => `<tr><td>${esc(c.desc)}</td><td>${y2Nis(c.price)}</td><td>${esc(c.sqm || '—')}</td><td>${esc(c.date || '—')}</td><td><small>${esc(c.src || '')}</small></td></tr>`).join('')}</tbody></table></div>` : ''}
    ${(C.facts || []).length ? `<h4>עובדות מפתח</h4>${C.facts.map((f) => `<div class="y2-fl"><b>${esc(f.k)}:</b> ${esc(f.v)} <small>(${esc(f.src)})</small></div>`).join('')}` : ''}
    ${(C.missing || []).length ? `<h4>מה חסר כדי לסגור</h4>${li(C.missing)}` : ''}<small class="y2-src">הופק ${y2When(C.at)} מתוך ${C.n || ''} מסמכים · נבדק מול המסמכים בלבד</small></div>`;
}
function y2TQuote(p) {
  const C = p.cma || {};
  return `<div class="y2-form" data-y2form="${p.id}"><p class="wide sub">הצעת המחיר הכתובה שמארק מכין מראש לכל נכס, והיא נשלחת ללקוח לפני הסיור או אחריו.</p>
    ${y2In('pros', p.pros, { n: 'יתרונות (שורה לכל יתרון)', t: 'ta', rows: 5 })}${y2In('cons', p.cons, { n: 'חסרונות (שורה לכל חיסרון)', t: 'ta', rows: 5 })}
    <div class="y2-acts wide">${(C.pros || C.cons) ? `<button type="button" class="btn sm glass" data-y2="qfill" data-id="${p.id}">${ic('spark', 14)}למלא יתרונות וחסרונות מה-CMA</button>` : ''}<button type="button" class="btn sm glass" data-y2="qgen" data-id="${p.id}">${ic('doc', 14)}לכתוב הצעה מהפרטים</button></div>
    ${y2In('quote', p.quote, { n: 'ההצעה הכתובה ללקוח', t: 'ta', rows: 12, wide: 1, max: 6000 })}
    <div class="y2-acts wide"><button type="button" class="btn primary" data-y2="psave" data-id="${p.id}">שמירה</button>${p.quote ? `<button type="button" class="btn glass" data-y2="qcopy" data-id="${p.id}">${ic('copy', 14)}העתקה</button>` : ''}</div></div>`;
}
function y2QuoteText(p) {
  const L = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean), sqm = +p.sqm > 0 && +p.price > 0 ? Math.round(p.price / p.sqm) : null;
  return [`הצעת נכס: ${p.title || ''}`, `${[p.street, p.hood, p.city].filter(Boolean).join(', ')}`, '',
    `מחיר מבוקש: ${y2Nis(p.price)}${sqm ? ` (${y2Nis(sqm)} למ״ר)` : ''}`, p.rooms || p.sqm ? `${p.rooms ? p.rooms + ' חדרים' : ''}${p.sqm ? ' · ' + p.sqm + ' מ״ר' : ''}${p.floor ? ' · קומה ' + p.floor : ''}` : '', p.rent ? `שכירות צפויה: ${y2Nis(p.rent)} בחודש (תשואה ברוטו ${(p.rent * 12 / p.price * 100).toFixed(1)}%)` : '',
    p.cma && p.cma.value_low ? `שווי לפי ה-CMA: ${y2Nis(p.cma.value_low)} עד ${y2Nis(p.cma.value_high)}` : '', '',
    L(p.pros).length ? 'יתרונות:\n' + L(p.pros).map((x) => '✔ ' + x).join('\n') : '', L(p.cons).length ? '\nחסרונות שחשוב לדעת:\n' + L(p.cons).map((x) => '✖ ' + x).join('\n') : '',
    y2PbText(p) ? `\nפינוי בינוי / התחדשות: ${y2PbText(p)}` : '', '\nמארק · My Side'].filter((x) => x !== '').join('\n');
}
function y2TArea(p) {
  const A = p.area || {}, R = y2S().ai[p.id + ':area'];
  const F = [['prices', 'מחירים באזור'], ['anchors', 'עוגנים (קניונים, תעסוקה, בתי חולים, טכניון, נמל)'], ['schools', 'בתי ספר וחינוך'], ['roads', 'כבישים, תחבורה ונגישות'], ['renewal', 'התחדשות עירונית ברחוב ובשכונה'], ['potential', 'פוטנציאל'], ['minus', 'חסרונות האזור']];
  return `<div class="y2-form" data-y2form="${p.id}"><div class="y2-acts wide"><button type="button" class="btn sm ${A.at ? 'glass' : 'primary'}" data-y2="areaai" data-id="${p.id}">${ic('spark', 14)}${R && R.busy ? 'מחפש ברשת…' : 'למלא אוטומטית מהרשת'}</button><small>חיפוש עם מקור לכל פרט. מה שכבר נכתב לא נמחק.</small></div>
    ${R && R.err ? `<div class="nudge wide">${esc(R.err)}</div>` : ''}
    ${F.map(([k, n]) => `<label class="wide">${n}<textarea class="inp" rows="3" data-area="${k}" maxlength="2500">${esc(A[k] || '')}</textarea></label>`).join('')}
    ${A.sources && A.sources.length ? `<details class="wide"><summary>מקורות (${A.sources.length})</summary>${A.sources.map((s) => `<div class="y2-fl"><a href="${esc(/^https?:\/\//.test(s.url) ? s.url : '#')}" target="_blank" rel="noopener">${esc(s.label || s.url)}</a></div>`).join('')}</details>` : ''}${y2SaveBtn(p)}</div>`;
}
function y2TNego(p) {
  const N = p.nego || {}, drafts = Array.isArray(N.drafts) ? N.drafts : [];
  return `<div class="y2-form" data-y2form="${p.id}"><p class="wide sub">המשא ומתן מתחיל אחרי שיוצאים מהדלת. התבנית מכינה את מארק מראש, והטיוטות נשמרות לפי הסדר.</p>
    ${y2Deadline(p, true) ? `<div class="wide">${y2Deadline(p, true)}</div>` : ''}
    ${Y2_NEGO.map(([k, n, t]) => `<label class="${t === 't' ? 'wide' : ''}">${n}${t === 't' ? `<textarea class="inp" rows="3" data-nego="${k}" maxlength="1500">${esc(N[k] || '')}</textarea>` : `<input class="inp" type="number" data-nego="${k}" value="${esc(N[k] || '')}">`}</label>`).join('')}
    ${N.ask && N.open ? `<div class="wide y2-gap">פער בין המבוקש להצעת הפתיחה: <b>${y2Nis(N.ask - N.open)}</b> (${Math.round((N.ask - N.open) / N.ask * 100)}%)${N.max ? ` · מרווח עד המקסימום: <b>${y2Nis(N.max - N.open)}</b>` : ''}</div>` : ''}
    <div class="y2-acts wide"><button type="button" class="btn primary" data-y2="psave" data-id="${p.id}">שמירת התבנית</button><button type="button" class="btn sm glass" data-y2="nscript" data-id="${p.id}">${ic('spark', 14)}תסריט לשיחה עם המוכר</button></div>
    <h3 class="wide">טיוטות (${drafts.length})</h3>
    <label class="wide">טיוטה חדשה (הצעה, תנאים, מה סוכם) <textarea class="inp" rows="4" id="y2-draft" maxlength="3000"></textarea></label>
    <div class="y2-acts wide"><button type="button" class="btn" data-y2="dadd" data-id="${p.id}">${ic('plus', 14)}הוספת טיוטה</button></div>
    ${drafts.slice().reverse().map((d, i) => `<div class="wide y2-draft"><small>טיוטה ${drafts.length - i} · ${y2When(d.at)} · ${esc(d.by || '')}</small><div>${esc(d.text).replace(/\n/g, '<br>')}</div></div>`).join('')}</div>`;
}
function y2Script(p) {
  const N = p.nego || {}, lev = String(N.leverage || p.cons || '').split('\n').filter(Boolean).slice(0, 3);
  return [`פתיחה: "תודה שהראית לנו את הדירה. ללקוח שלי הדירה מעניינת, ויש לו מימון מסודר וליווי מלא, אז אפשר לסגור מהר."`,
    p.sale_reason ? `להראות שהבנו את הצורך: "הבנתי ש${p.sale_reason}. אנחנו יכולים להתאים את עצמנו כדי שזה יהיה לך נוח."` : '',
    p.owner_deadline ? `הזמן לטובתנו: הדד-ליין שלו ${p.owner_deadline.split('-').reverse().join('.')}. להציע חתימה לפני התאריך הזה תמורת מחיר.` : '',
    lev.length ? `נקודות מיקוח: ${lev.join(' · ')}` : '',
    N.open ? `ההצעה: "אנחנו יכולים להגיע ל-${y2Nis(N.open)}, ולהתקדם לחוזה כבר השבוע."` : '',
    N.give ? `מה אפשר לתת: ${N.give}` : '',
    N.target ? `יעד: לסגור סביב ${y2Nis(N.target)}${N.max ? `. לא לעבור את ${y2Nis(N.max)} (לא לחשוף).` : ''}` : '',
    `סיום: "תחשוב על זה עד מחר, אני חוזר אליך בשעה שתבחר."`].filter(Boolean).join('\n');
}
function y2TMatch(p) {
  const C = y2ActiveClients().map((c) => ({ c, f: y2Fit(c, p), m: y2Ms({ prop: p.id, lead: c.lead })[0] })).sort((a, b) => (b.m ? 1 : 0) - (a.m ? 1 : 0) || b.f.s - a.f.s);
  return `<p class="sub">ההתאמה מחושבת לבד, בלי לחכות למתכנן: סוג עסקה, תקציב, אזור ותזרים שלילי מקסימלי. תזרים = שכירות פחות משכנתא (${Math.round(Y2_COSTS * 100)}% מס רכישה ועלויות, ${Y2_RATE}% ל-${Y2_YEARS} שנה, מעל ההון העצמי של הלקוח).</p>
   ${C.length ? C.map(({ c, f, m }) => `<div class="y2-mrow ${f.ok ? '' : 'no'}"><div class="y2-score" style="--s:${f.s}"><b>${f.s}%</b></div>
     <div class="y2-mrow-b">${y2LeadLink(c)} <small>${y2Nis(y2Budget(c))}${c.area ? ' · ' + esc(c.area) : ''}${f.flow != null ? ` · תזרים ${f.flow >= 0 ? '+' : '−'}${y2Nis(Math.abs(f.flow))}` : ''}</small>
       <small class="y2-why2">${f.why.map((x) => '✓ ' + esc(x)).join(' · ')}${f.bad.length ? ' · ' + f.bad.map((x) => '✖ ' + esc(x)).join(' · ') : ''}</small>
       ${c.character ? `<small class="y2-char">“${esc(c.character)}”</small>` : ''}</div>
     <div class="y2-mrow-a">${typeof y2ShareBtn === 'function' ? y2ShareBtn(p, c) : ''}${m ? `<select class="sel" data-y2s="mstatus" data-p="${p.id}" data-l="${esc(c.lead)}">${Y2_MST.map(([k, n]) => `<option value="${k}" ${k === m.status ? 'selected' : ''}>${n}</option>`).join('')}</select>` : `<button type="button" class="btn sm ${f.ok ? 'primary' : 'glass'}" data-y2="msend" data-p="${p.id}" data-l="${esc(c.lead)}" data-s="${f.s}">הצעה ללקוח</button>`}
       <label class="y2-tourat">סיור <input class="inp" type="datetime-local" data-y2tour data-p="${p.id}" data-l="${esc(c.lead)}" value="${m && m.tour_at ? esc(new Date(Date.parse(m.tour_at) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16)) : ''}"></label></div></div>`).join('') : '<div class="more-note">עוד אין לקוחות אצל מארק. שניר מעביר לקוח ממסך "לקוחות ומאצ׳ים" או מכרטיס הלקוח.</div>'}`;
}
// ---------------------------------------------------------------- clients + matches
function y2ShareForm() {
  const Y = y2S(), A = Y.share; if (!A) return '';
  const l = A.lead && S.leads.find((x) => x.id === A.lead), qa = Object.assign({}, (l && l.q && l.q.a) || {}, y2FromPlan(l)), ks = A.kinds || (qa.cls ? y2Kinds({ qCls: qa.cls }) : []);
  return `<div class="card y2-add"><h3>${ic('users', 16)} ${A.edit ? 'עדכון התיק אצל מארק' : 'העברת לקוח למארק'}</h3>
   ${A.lead ? `<div class="y2-fl">לקוח: <b>${esc(A.name || (l && l.name) || '')}</b>${A.edit ? '' : ' <button type="button" class="linkbtn" data-y2="sunpick">החלפה</button>'}</div>` : `<label>חיפוש לקוח <input class="inp" data-y2find maxlength="60" placeholder="שם הלקוח" value="${esc(A.q || '')}"></label>
     ${Y.found ? `<div class="sup-found">${Y.found.length ? Y.found.map((c) => `<button type="button" class="chip" data-y2="spick" data-id="${esc(c.id)}" data-n="${esc(c.name || '')}" ${c.shared ? 'disabled' : ''}>${esc(c.name || 'ללא שם')}${c.shared ? ' · כבר אצל מארק' : ''}</button>`).join('') : '<small>לא נמצאו לקוחות</small>'}</div>` : ''}`}
   <div class="y2-form" data-y2form="share"><div class="wide"><small>סוג עסקה</small><div class="y2-kinds">${Y2_KIND.filter((k) => k[0] !== 'other').map(([k, n]) => `<label><input type="checkbox" data-kind="${k}" ${ks.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>
    <label>תקציב לנכס ₪ (כולל משכנתא) <input class="inp" type="number" data-f="budget" value="${esc(A.budget != null ? A.budget : (qa.budget || ''))}"></label>
    <label>הון עצמי ₪ <input class="inp" type="number" data-f="equity" value="${esc(A.equity != null ? A.equity : (qa.equity || ''))}"></label>
    <label>אזור <input class="inp" data-f="area" maxlength="200" placeholder="חיפה, קריית ביאליק…" value="${esc(A.area || '')}"></label>
    <label>תזרים שלילי מקסימלי ₪ לחודש <input class="inp" type="number" data-f="max_neg" min="0" value="${esc(A.max_neg != null ? A.max_neg : (qa.maxNeg != null ? qa.maxNeg : ''))}" placeholder="0 = רק תזרים חיובי"></label>
    ${qa.plan ? `<small class="wide sub">התקציב, ההון העצמי והתזרים מולאו מתוכנית העסקה של שניר "${esc(qa.plan)}". אפשר לשנות.</small>` : ''}
    <label>מינימום חדרים <input class="inp" type="number" step="0.5" data-f="rooms_min" value="${esc(A.rooms_min || '')}"></label>
    <label class="wide y2-hot">תיאור הלקוח (אופי) <textarea class="inp" rows="3" data-f="character" maxlength="1500" placeholder="איך הלקוח מקבל החלטות, ממה הוא חושש, מה חשוב לו, איך לדבר איתו">${esc(A.character || '')}</textarea></label>
    <label class="wide">הערה למארק <textarea class="inp" rows="2" data-f="note" maxlength="1500">${esc(A.note || '')}</textarea></label>
    <div class="y2-acts wide"><button type="button" class="btn primary" data-y2="ssave" ${A.lead ? '' : 'disabled'}>${A.edit ? 'שמירה' : 'העברה למארק'}</button><button type="button" class="btn" data-y2="scancel">ביטול</button></div></div></div>`;
}
// Orel 2026-11-24: budget and max negative cash flow come from Snir's planning: the newest yad-2 deal plan in the planner's record
function y2FromPlan(l) {
  try { const D = l && l.fp && Array.isArray(l.fp.deals) ? l.fp.deals.filter((d) => d && d.kind === 'y2' && d.F) : []; const d = D[D.length - 1]; if (!d || typeof fprY2Outs !== 'function') return {};
    const o = fprY2Outs(d.F), out = { plan: d.name || 'יד 2' };
    if (+o.price > 0) out.budget = Math.round(+o.price); if (+o.equity > 0) out.equity = Math.round(+o.equity);
    if (isFinite(+o.cfM)) out.maxNeg = Math.max(0, Math.round(-(+o.cfM)));
    return out; } catch (_) { return {}; }
}
// clients in Snir's yad-2 track who wait for a property and are not at Mark yet (the planner's full lead is needed: Snir / managers)
function y2Suggest() {
  const D = y2S().d; if (!D.share || typeof trkCur !== 'function') return [];
  const have = new Set(D.clients.map((c) => c.lead));
  return S.leads.filter((l) => { if (have.has(l.id)) return false; try { const c = trkCur(l); return c && c.t === 't2' && c.st === 'tour'; } catch (_) { return false; } }).slice(0, 30);
}
function y2ClientPage(c) {
  const ms = y2Ms({ lead: c.lead }), best = y2Best(c, 8), D = y2S().d;
  return `<div class="head fade-in"><div><button type="button" class="btn sm glass" data-y2="clx">→ כל הלקוחות</button><h1>${esc(c.name || '')}</h1><p>אצל מארק ${y2Days(c.shared_at)} ימים · הועבר ע״י ${esc(c.shared_by || '')} ב-${y2Date(c.shared_at)}</p></div>
    <div class="acts"><select class="sel" data-y2s="cstatus" data-id="${esc(c.lead)}" aria-label="מצב הלקוח">${Y2_CST.map(([k, n]) => `<option value="${k}" ${k === c.status ? 'selected' : ''}>${n}</option>`).join('')}</select>${D.share ? `<button type="button" class="btn" data-y2="sedit" data-id="${esc(c.lead)}">עדכון הקריטריונים</button>` : ''}</div></div>
   ${y2ShareForm()}
   <div class="y2-grid"><div class="y2-col"><div class="card"><h3>התיק המקוצר (צפייה בלבד)</h3>
     <div class="y2-kv"><span>טלפון</span><b>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</b><span>סוג עסקה</span><b>${y2Kinds(c).map((k) => esc(y2Lab(Y2_KIND, k))).join(', ') || '—'}</b><span>תקציב</span><b>${y2Budget(c) ? y2Nis(y2Budget(c)) : "—"}</b><span>הון עצמי</span><b>${y2Equity(c) ? y2Nis(y2Equity(c)) : "—"}</b>
     <span>אזור</span><b>${esc(c.area || 'כל אזור')}</b><span>תזרים שלילי מקסימלי</span><b>${c.max_neg != null ? y2Nis(c.max_neg) : '—'}</b><span>מטרה (WANTED)</span><b>${esc(c.goal || '—')}</b>
     <span>טווח השקעה</span><b>${esc({ 3: 'עד 3 שנים', 7: '3 עד 7 שנים', 10: 'יותר מ-7 שנים' }[c.qHorizon] || '—')}</b><span>מצב נכס</span><b>${esc({ new: 'חדש או משופץ', light: 'שיפוץ קל', full: 'אפשר שיפוץ מלא', any: 'לא משנה' }[c.qCond] || '—')}</b></div>
     ${c.character ? `<div class="y2-char big">“${esc(c.character)}”</div>` : ''}${c.note ? `<div class="y2-fl"><small>הערה משניר:</small> ${esc(c.note)}</div>` : ''}</div>
     <div class="card"><h3>${ic('chat', 16)} קבוצת ווטסאפ עם הלקוח</h3><div class="y2-acts">${y2WaBtns(c)}</div>
       <div class="y2-form" data-y2form="wa"><label class="wide">קישור הזמנה לקבוצה (מדביקים פעם אחת) <input class="inp" data-f="wa_link" placeholder="https://chat.whatsapp.com/…" value="${esc(c.wa_link || '')}"></label><div class="y2-acts wide"><button type="button" class="btn sm" data-y2="wasave" data-id="${esc(c.lead)}">שמירת הקישור</button></div></div>
       <small class="sub">פותחים קבוצה בווטסאפ בטלפון, מעתיקים את קישור ההזמנה לכאן, ו"הזמנת הלקוח לקבוצה" שולח לו אותו. כשהמספר השני של בולדוג יהיה מוכן, הקבוצה תיפתח לבד.</small></div>${y2Chat(c)}</div>
    <div class="y2-col"><div class="card"><h3>${ic('target', 16)} נכסים מתאימים עכשיו</h3>${best.length ? best.map(({ p, f }) => `<button type="button" class="y2-mrow btnrow" data-y2="open" data-id="${p.id}"><div class="y2-score" style="--s:${f.s}"><b>${f.s}%</b></div><div class="y2-mrow-b"><b>${esc(p.title || p.street || 'נכס')}</b><small>${esc(p.city || '')} · ${y2Nis(p.price)}${f.flow != null ? ` · תזרים ${f.flow >= 0 ? '+' : '−'}${y2Nis(Math.abs(f.flow))}` : ''}</small><small class="y2-why2">${f.why.map(esc).join(' · ')}</small></div></button>`).join('') : `<div class="nudge">אין כרגע נכס שעובר את כל התנאים. ${c.status !== 'no_match' ? `<button type="button" class="linkbtn" data-y2s2="no_match" data-id="${esc(c.lead)}">להעביר ל"מחכה לעסקה"</button>` : ''}</div>`}</div>
     ${y2TourPlan(c)}
     <div class="card"><h3>הנכסים שהוצגו ללקוח</h3>${ms.length ? ms.map((m) => { const p = y2P(m.prop_id); return `<div class="y2-fl">${y2Chip(Y2_MST, m.status)} <button type="button" class="linkbtn" data-y2="open" data-id="${m.prop_id}">${esc(p ? (p.title || p.street) : 'נכס')}</button>${m.tour_at ? ` · סיור ${y2When(m.tour_at)}` : ''}</div>`; }).join('') : '<small>עוד לא הוצגו נכסים</small>'}</div></div></div>`;
}
function vY2Clients() {
  const w = y2Wait(); if (w) return w;
  const Y = y2S(), D = Y.d; if (Y.cl && y2C(Y.cl)) return y2ClientPage(y2C(Y.cl));
  const sug = y2Suggest(), act = y2ActiveClients();
  return `<div class="head fade-in"><div><h1>לקוחות ומאצ׳ים</h1><p>הלקוחות ששניר העביר למארק, עם התיק המקוצר ותיאור האופי, והנכסים שמתאימים לכל אחד לפי סוג עסקה, תקציב, אזור ותזרים.</p></div>
    <div class="acts">${D.share && !Y.share ? `<button type="button" class="btn primary" data-y2="snew">${ic('plus')}העברת לקוח למארק</button>` : ''}<a class="btn" href="#y2props">${ic('building')}נכסים</a></div></div>
   ${y2ShareForm()}
   ${sug.length ? `<div class="card y2-sug"><h3>${ic('spark', 16)} ממתינים לסיור / למאץ׳ אצל שניר ועוד לא אצל מארק <span class="k-n">${sug.length}</span></h3><div class="sup-found">${sug.map((l) => `<button type="button" class="chip" data-y2="spick" data-id="${esc(l.id)}" data-n="${esc(l.name || '')}">${esc(l.name || 'ללא שם')} · העברה</button>`).join('')}</div></div>` : ''}
   ${y2Agenda()}${D.share ? y2Tasks('yossi').replace('משימות</h3>', 'משימות לשניר מול מארק</h3>') : ''}
   <div class="grid g-4 stagger">${Y2_CST.slice(0, 5).map(([k, n]) => kKpi(y2Clients(k).length, n, '')).join('')}</div>
   <div class="card y2-buck">${act.length ? act.sort((a, b) => Date.parse(a.shared_at) - Date.parse(b.shared_at)).map((c) => y2ClientRow(c)).join('') : '<div class="more-note">עוד אין לקוחות אצל מארק.</div>'}</div>`;
}
// ---------------------------------------------------------------- the client card (Snir / managers): a short section
function y2CcSec(l) {
  const Y = y2S(); if (!Y.d || !Y.d.share || !l) return '';
  const c = y2C(l.id);
  if (!c) return `<div class="y2-cc"><b>יד 2 · מארק</b> <small>הלקוח עוד לא אצל מארק</small> <button type="button" class="btn sm" data-y2="spick" data-id="${esc(l.id)}" data-n="${esc(l.name || '')}" data-go="1">העברה למארק</button></div>`;
  const ms = y2Ms({ lead: l.id }), best = y2Best(c, 1)[0];
  return `<div class="y2-cc"><b>יד 2 · מארק</b> ${y2Chip(Y2_CST, c.status)} <small>${y2Days(c.shared_at)} ימים אצל מארק · ${ms.filter((m) => m.status !== 'suggested' && m.status !== 'rejected').length} נכסים הוצגו${best ? ` · הכי מתאים: ${esc(best.p.title || best.p.street || '')} ${best.f.s}%` : ''}</small> <a class="btn sm glass" href="#y2clients" data-y2="clgo" data-id="${esc(l.id)}">לתיק אצל מארק</a></div>`;
}
// ---------------------------------------------------------------- reading forms, actions
function y2Form(key) {
  const box = document.querySelector(`[data-y2form="${key}"]`), o = {}; if (!box) return o;
  box.querySelectorAll('[data-f]').forEach((el) => { o[el.dataset.f] = el.value; });
  return o;
}
async function y2Files(p) {
  const out = []; let tot = 0;
  for (const d of p.docs.slice(0, 12)) {
    const m = (d.mime || '').toLowerCase(); if (!/pdf|image\/(png|jpeg|webp)|text/.test(m)) continue;
    if ((d.size || 0) > 17e6 || tot + (d.size || 0) > 20e6) continue;
    const b = await __LIVE.y2DocBlob(d.path); tot += b.size;
    if (/text/.test(m)) { out.push({ type: 'text', name: d.name, text: await b.text() }); continue; }
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
    out.push(/pdf/.test(m) ? { type: 'pdf', name: d.name, data } : { type: 'image', name: d.name, media: m, data });
  }
  return out;
}
function y2AiErr(e) { const m = String((e && e.message) || e || ''); return /not_configured/.test(m) ? 'ה-AI עוד לא מחובר בשרת.' : /rate/.test(m) ? 'הגעתם למגבלת השימוש לשעה. נסו שוב בעוד כמה דקות.' : /unauthorized|419/.test(m) ? 'אין הרשאה (צריך כניסה עם אימות דו-שלבי).' : /no_files/.test(m) ? 'אין מסמכים שאפשר לקרוא (PDF, תמונה או טקסט).' : /y2ai_404/.test(m) ? 'שירות ה-AI של יד 2 עוד לא הועלה לשרת.' : 'הקריאה נכשלה: ' + m.slice(0, 100); }
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2]'); if (!b) return;
  const Y = y2S(), k = b.dataset.y2, id = b.dataset.id;
  if (k === 'reload') { y2Load(true); toast('מרענן…'); return; }
  if (k === 'per') { Y.per = b.dataset.k; render(); return; }
  if (k === 'ctab') { Y.ctab = b.dataset.k; render(); return; }
  if (k === 'go') { Y.keep = true; if (b.dataset.k === 'prop') { Y.sel = id; Y.tab = 'info'; location.hash = 'y2props'; render(); } else if (b.dataset.k === 'client') { Y.cl = id; location.hash = 'y2clients'; render(); } else if (b.dataset.k === 'miss') { Y.sel = null; Y.f.miss = true; location.hash = 'y2props'; render(); } else { const el = document.querySelector('.y2-tasks'); el && el.scrollIntoView({ behavior: 'smooth' }); } return; }
  if (k === 'padd') { Y.keep = true; Y.add = true; Y.sel = null; if (cur() !== 'y2props') location.hash = 'y2props'; render(); setTimeout(() => { const el = document.querySelector('[data-y2form="new"] [data-f="title"]'); el && el.focus(); }, 60); return; }
  if (k === 'pcancel') { Y.add = false; render(); return; }
  if (k === 'open') { Y.sel = id; Y.keep = true; Y.tab = 'info'; Y.cl = null; if (cur() !== 'y2props') location.hash = 'y2props'; render(); window.scrollTo({ top: 0 }); return; }
  if (k === 'back') { Y.sel = null; render(); return; }
  if (k === 'tab') { Y.tab = b.dataset.k; render(); return; }
  if (k === 'psave') {
    const key = id || 'new', o = y2Form(key), p = id && y2P(id);
    if (p) { const box = document.querySelector(`[data-y2form="${id}"]`);
      if (box && box.querySelector('[data-area]')) { const A = Object.assign({}, p.area || {}); box.querySelectorAll('[data-area]').forEach((el) => { A[el.dataset.area] = el.value; }); o.area = A; }
      if (box && box.querySelector('[data-nego]')) { const N = Object.assign({}, p.nego || {}); box.querySelectorAll('[data-nego]').forEach((el) => { N[el.dataset.nego] = el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value; }); o.nego = N; }
      if (box && box.querySelector('[data-tour]')) { const T = Object.assign({}, p.tour || {}); box.querySelectorAll('[data-tour]').forEach((el) => { T[el.dataset.tour] = el.value; }); o.tour = T; } }
    if (!p && !String(o.title || o.street || '').trim()) { toast('כתבו שם קצר או רחוב לנכס'); return; }
    if (p) o.id = p.id;
    const sp = p && typeof y2SpecCollect === 'function' ? y2SpecCollect(p, o.kind) : null; if (sp && sp.err) return;
    b.disabled = true;
    if (sp && sp.spec) { try { await __LIVE.y2Rpc('y2_prop_spec', { p_id: p.id, p_spec: sp.spec }); p.spec = sp.spec; } catch (er) { y2Err(er); b.disabled = false; return; } }
    try { const nid = await y2Do('y2_prop_save', { p: o }, p ? 'נשמר' : 'הנכס נשמר. הספירה ל-' + y2MatchDays() + ' ימים התחילה'); if (!p) { Y.add = false; Y.sel = nid; Y.tab = 'info'; if (typeof y2DraftClear === 'function') y2DraftClear('new'); } else { const fb = document.querySelector(`[data-y2form="${p.id}"]`); fb && fb.removeAttribute('data-y2dirty'); } } catch (_) { b.disabled = false; }
    return;
  }
  if (k === 'ddel') { if (!confirm('למחוק את המסמך?')) return; try { await __LIVE.y2Rpc('y2_doc_del', { p_id: id }); try { await __LIVE.y2DocRemove(b.dataset.p); } catch (_) {} toast('המסמך נמחק'); y2Load(true); } catch (er) { y2Err(er); } return; }
  if (k === 'dopen') { const w = window.open('', '_blank'); try { const u = await __LIVE.y2DocUrl(b.dataset.p); if (w) w.location = u; else location.href = u; } catch (er) { if (w) w.close(); y2Err(er); } return; }
  if (k === 'cma') {
    const p = y2P(id); if (!p) return; const key = id + ':cma'; if (Y.ai[key] && Y.ai[key].busy) return;
    Y.ai[key] = { busy: true }; render();
    try { const parts = await y2Files(p); if (!parts.length) throw new Error('no_files');
      const out = await __LIVE.y2Ai({ mode: 'cma', prop: p, parts, checklist: (Y.d.cfg && Y.d.cfg.cma_list) || '' });
      out.at = new Date().toISOString(); out.n = parts.length;
      await __LIVE.y2Rpc('y2_prop_save', { p: { id, cma: out } }); Y.ai[key] = null; toast('ה-CMA מוכן'); y2Load(true);
    } catch (er) { Y.ai[key] = { err: y2AiErr(er) }; render(); }
    return;
  }
  if (k === 'areaai') {
    const p = y2P(id); if (!p) return; const key = id + ':area'; if (Y.ai[key] && Y.ai[key].busy) return;
    Y.ai[key] = { busy: true }; render();
    try { const o = await __LIVE.y2Ai({ mode: 'area', prop: p }), A = Object.assign({}, p.area || {}), put = (f, v) => { if (v && !String(A[f] || '').trim()) A[f] = v; };
      const ln = (a, f) => (a || []).map(f).filter(Boolean).join('\n');
      put('prices', [o.prices && o.prices.avg_sqm ? 'ממוצע ' + y2Nis(o.prices.avg_sqm) + ' למ״ר' : '', o.prices && o.prices.trend, o.prices && o.prices.rent ? 'שכירות: ' + o.prices.rent : ''].filter(Boolean).join(' · '));
      put('anchors', ln(o.anchors, (x) => x.name + (x.dist ? ' (' + x.dist + ')' : ''))); put('schools', ln(o.schools, (x) => x.name + (x.dist ? ' (' + x.dist + ')' : '') + (x.note ? ' · ' + x.note : '')));
      put('roads', ln(o.transport, (x) => x.name + (x.dist ? ' (' + x.dist + ')' : ''))); put('renewal', ln(o.renewal, (x) => x.what + (x.status ? ' · ' + x.status : '')));
      put('potential', (o.potential || []).join('\n')); put('minus', (o.minus || []).join('\n'));
      A.sources = o.sources || []; A.summary = o.summary || ''; A.at = new Date().toISOString();
      await __LIVE.y2Rpc('y2_prop_save', { p: { id, area: A } }); Y.ai[key] = null; toast('האזור מולא, עם מקורות'); y2Load(true);
    } catch (er) { Y.ai[key] = { err: y2AiErr(er) }; render(); }
    return;
  }
  if (k === 'qfill') { const p = y2P(id), C = (p && p.cma) || {}, box = document.querySelector(`[data-y2form="${id}"]`); if (!box) return;
    const pr = box.querySelector('[data-f="pros"]'), co = box.querySelector('[data-f="cons"]');
    if (pr && !pr.value.trim()) pr.value = (C.pros || []).join('\n'); if (co && !co.value.trim()) co.value = (C.cons || []).concat(C.risks || []).join('\n'); toast('מולא מה-CMA. עוברים, מתקנים ושומרים'); return; }
  if (k === 'qgen') { const p = y2P(id), box = document.querySelector(`[data-y2form="${id}"]`); if (!p || !box) return; const o = y2Form(id); const q = box.querySelector('[data-f="quote"]');
    if (q.value.trim() && !confirm('להחליף את ההצעה הכתובה בטיוטה חדשה מהפרטים?')) return; q.value = y2QuoteText(Object.assign({}, p, o)); toast('טיוטה מוכנה. עוברים ושומרים'); return; }
  if (k === 'qcopy') { const p = y2P(id); try { await navigator.clipboard.writeText(p.quote || ''); toast('ההצעה הועתקה'); } catch (_) { toast('לא הצלחתי להעתיק'); } return; }
  if (k === 'nscript') { const p = y2P(id); if (!p) return; const t = y2Script(p), el = document.getElementById('y2-draft'); if (el) { el.value = t; el.focus(); } toast('התסריט בתיבת הטיוטה. אפשר לערוך ולשמור כטיוטה'); return; }
  if (k === 'dadd') { const p = y2P(id), el = document.getElementById('y2-draft'), t = el && el.value.trim(); if (!p || !t) { toast('כתבו את הטיוטה'); return; }
    const N = Object.assign({}, p.nego || {}); N.drafts = (Array.isArray(N.drafts) ? N.drafts : []).concat([{ at: new Date().toISOString(), by: ME ? ME.name : '', text: t }]).slice(-40);
    try { await y2Do('y2_prop_save', { p: { id, nego: N } }, 'הטיוטה נשמרה'); } catch (_) {} return; }
  if (k === 'msend') { try { await y2Do('y2_match_save', { p_prop: b.dataset.p, p_lead: b.dataset.l, p: { status: 'sent', score: +b.dataset.s || null } }, 'סומן: הנכס הוצע ללקוח');
      const c = y2C(b.dataset.l); if (c && c.status === 'wait_match') await __LIVE.y2Rpc('y2_client_save', { p_lead: c.lead, p: { status: 'matched' } }); } catch (_) {} return; }
  // tasks
  if (k === 'tnew') { Y.tnew = true; render(); setTimeout(() => { const el = document.getElementById('y2-t-title'); el && el.focus(); }, 50); return; }
  if (k === 'tcancel') { Y.tnew = false; render(); return; }
  if (k === 'tsave') { const t = $('#y2-t-title').value.trim(), d = $('#y2-t-due').value; if (!t || !d) { toast('כתבו משימה ומועד'); return; }
    const ow = document.getElementById('y2-t-owner');
    try { await y2Do('y2_task_save', { p: { title: t, due: new Date(d).toISOString(), lead: $('#y2-t-lead').value, owner: ow ? ow.value : 'mark' } }, 'המשימה נשמרה'); Y.tnew = false; } catch (_) {} return; }
  if (k === 'tdone') { try { await y2Do('y2_task_done', { p_id: id, p_done: b.dataset.v === '1' }, b.dataset.v === '1' ? 'יפה! ✓' : 'הוחזרה'); } catch (_) {} return; }
  if (k === 'tpost') {
    const h = b.dataset.h; let d; if (h === 'tom') { d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); } else d = new Date(Date.now() + (+h) * 36e5);
    try { const n = await __LIVE.y2Rpc('y2_task_postpone', { p_id: id, p_due: d.toISOString() });
      Y.joke = { t: y2JokeFor(n), s: `המשימה נדחתה ל${y2When(d.toISOString())}${n > 1 ? ` · זו הדחייה ה-${n} שלה` : ''}` }; y2Load(true); render();
      clearTimeout(Y.jt); Y.jt = setTimeout(() => { Y.joke = null; if (['y2dash'].includes(cur())) render(); }, 9000);
    } catch (er) { y2Err(er); } return;
  }
  if (k === 'jokex') { Y.joke = null; render(); return; }
  // config (managers)
  if (k === 'cfgt') { e.preventDefault(); Y.cfg = !Y.cfg; render(); return; }
  if (k === 'cfgsave') { const T = {}; let md = null, J = null;
    document.querySelectorAll('[data-y2c]').forEach((el) => { const f = el.dataset.y2c; if (f.startsWith('t.')) { if (+el.value > 0) T[f.slice(2)] = +el.value; } else if (f === 'match_days') md = +el.value || null; else if (f === 'jokes') J = el.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30); });
    try { await y2Do('y2_cfg_set', { p: { targets: T, match_days: md, jokes: J } }, 'ההגדרות נשמרו'); } catch (_) {} return; }
  // clients
  if (k === 'cl' || k === 'clgo') { Y.cl = id; Y.keep = true; Y.share = null; if (cur() !== 'y2clients') location.hash = 'y2clients'; else render(); window.scrollTo({ top: 0 }); return; }
  if (k === 'clx') { Y.cl = null; Y.share = null; render(); return; }
  if (k === 'snew') { Y.share = { q: '' }; Y.found = null; render(); return; }
  if (k === 'scancel') { Y.share = null; render(); return; }
  if (k === 'spick') { Y.keep = true; Y.share = { lead: id, name: b.dataset.n }; Y.found = null; if (b.dataset.go || cur() !== 'y2clients') { Y.cl = null; location.hash = 'y2clients'; } render(); window.scrollTo({ top: 0 }); return; }
  if (k === 'sunpick') { Y.share = { q: '' }; render(); return; }
  if (k === 'sedit') { const c = y2C(id); Y.share = Object.assign({ edit: 1 }, c); render(); return; }
  if (k === 'ssave') { const A = Y.share; if (!A || !A.lead) return; const o = y2Form('share');
    o.kinds = [...document.querySelectorAll('[data-y2form="share"] [data-kind]')].filter((x) => x.checked).map((x) => x.dataset.kind);
    b.disabled = true;
    try { await y2Do('y2_client_save', { p_lead: A.lead, p: o }, A.edit ? 'התיק עודכן' : 'הלקוח הועבר למארק ✓');
      const l = S.leads.find((x) => x.id === A.lead);
      if (!A.edit && l && typeof trkMove === 'function') { try { const c = trkCur(l); if (!c || c.t !== 't2' || c.st !== 'tour') trkMove(l, 't2', 'tour'); } catch (_) {} }
      Y.cl = A.lead; Y.share = null; } catch (_) { b.disabled = false; } return; }
  if (k === 'wagrp') { Y.keep = true; const c = y2C(id); Y.cl = id; if (cur() !== 'y2clients') location.hash = 'y2clients'; render();
    toast('פותחים קבוצה בווטסאפ בטלפון, ומדביקים כאן את קישור ההזמנה'); setTimeout(() => { const el = document.querySelector('[data-y2form="wa"] [data-f="wa_link"]'); el && el.focus(); }, 80); return; }
  if (k === 'wasave') { const v = y2Form('wa').wa_link.trim(); if (v && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(v)) { toast('זה לא נראה כמו קישור הזמנה של ווטסאפ (https://chat.whatsapp.com/…)'); return; }
    try { await y2Do('y2_client_save', { p_lead: id, p: { wa_link: v } }, 'הקישור נשמר'); } catch (_) {} return; }
});
document.addEventListener('click', async (e) => {   // "להעביר ל'מחכה לעסקה'" link
  const b = e.target.closest && e.target.closest('[data-y2s2]'); if (!b) return;
  try { await y2Do('y2_client_save', { p_lead: b.dataset.id, p: { status: b.dataset.y2s2 } }, 'עודכן'); } catch (_) {}
});
document.addEventListener('change', async (e) => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.y2s === 'pstatus') { try { await y2Do('y2_prop_save', { p: { id: t.dataset.id, status: t.value } }, 'הסטטוס עודכן'); } catch (_) {} return; }
  if (t.dataset.y2s === 'cstatus') { try { await y2Do('y2_client_save', { p_lead: t.dataset.id, p: { status: t.value } }, 'עודכן'); } catch (_) {} return; }
  if (t.dataset.y2s === 'mstatus') { try { await y2Do('y2_match_save', { p_prop: t.dataset.p, p_lead: t.dataset.l, p: { status: t.value } }, 'עודכן');
      const map = { tour: 'tour', nego: 'nego', won: 'closed' }; if (map[t.value]) await __LIVE.y2Rpc('y2_client_save', { p_lead: t.dataset.l, p: { status: map[t.value] } });
      const pm = { tour: 'tour', nego: 'nego', won: 'signed' }, p = y2P(t.dataset.p); if (pm[t.value] && p && Y2_PST.findIndex((x) => x[0] === p.status) < Y2_PST.findIndex((x) => x[0] === pm[t.value])) await __LIVE.y2Rpc('y2_prop_save', { p: { id: p.id, status: pm[t.value] } });
      y2Load(true); } catch (_) {} return; }
  if (t.dataset.y2tour != null && t.matches('[data-y2tour]')) { const v = t.value; try { await y2Do('y2_match_save', { p_prop: t.dataset.p, p_lead: t.dataset.l, p: v ? { tour_at: new Date(v).toISOString(), status: 'tour' } : { tour_at: '' } }, v ? 'הסיור נקבע' : 'הסיור בוטל'); if (v) await __LIVE.y2Rpc('y2_client_save', { p_lead: t.dataset.l, p: { status: 'tour' } }); } catch (_) {} return; }
  if (t.dataset.y2t) { const p = y2P(t.dataset.id); if (!p) return; const T = Object.assign({}, p.tour || {}); T.chk = Object.assign({}, T.chk || {}); T.chk[t.dataset.y2t] = t.checked ? 1 : 0;
    try { await __LIVE.y2Rpc('y2_prop_save', { p: { id: p.id, tour: T } }); p.tour = T; } catch (er) { y2Err(er); } return; }
  if (t.dataset.y2up) { const pid = t.dataset.y2up, fs = [...(t.files || [])]; if (!fs.length) return; let n = 0;
    toast('מעלה ' + fs.length + ' מסמכים…');
    for (const f of fs) { if (f.size > 25e6) { toast(f.name + ': גדול מ-25MB'); continue; }
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'bin', path = pid + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + ext;
      try { await __LIVE.y2Upload(path, f); await __LIVE.y2Rpc('y2_doc_add', { p_prop: pid, p_name: f.name.slice(0, 160), p_mime: f.type || '', p_size: f.size, p_path: path }); n++; } catch (er) { y2Err(er); } }
    if (n) { toast(n + ' מסמכים הועלו. אפשר להפיק CMA'); y2Load(true); } return; }
});
var y2QT = null;
document.addEventListener('input', (e) => {
  const t = e.target; if (!t || !t.matches) return;
  if (t.matches('[data-y2q]')) { y2S().f.q = t.value; clearTimeout(y2QT); y2QT = setTimeout(() => rerender(), 250); return; }
  if (t.matches('[data-y2find]')) { const Y = y2S(); Y.share.q = t.value; clearTimeout(y2QT);
    y2QT = setTimeout(() => { __LIVE.y2Find(t.value.trim()).then((r) => { Y.found = r; const pos = t.selectionStart; render(); const n = document.querySelector('[data-y2find]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } }, y2Err); }, 300); }
});
// leaving the screens closes an open property / client page next time; a fresh board every 2 minutes while a screen is open
setInterval(() => { try { if (ME && ['y2dash', 'y2props', 'y2clients'].includes(cur()) && !document.querySelector('#view input:focus,#view textarea:focus,#view select:focus,#view [data-y2dirty]')) y2Load(true, true); } catch (_) {} }, 120000);
// Snir / managers: load the board once so the client card can show the "יד 2 · מארק" line
function y2CcWarm() { try { if (ME && (isMgr() || ME.id === 'yossi') && !y2S().d && !y2S().busy && !y2S().err) y2Load(); } catch (_) {} }
(function () {
  const add = (role, after, item) => { const v = VIEWS[role]; if (!v || v.some((x) => x.id === item.id)) return; const i = v.findIndex((x) => x.id === after); v.splice(i >= 0 ? i + 1 : v.length, 0, item); };
  add('manager', 'trk', { id: 'y2dash', name: 'דשבורד מארק', ic: 'home', grp: 'עוד' });
  add('manager', 'y2dash', { id: 'y2props', name: 'נכסים יד 2', ic: 'building', grp: 'עוד' });
  add('manager', 'y2props', { id: 'y2clients', name: 'לקוחות ומאצ׳ים', ic: 'users', grp: 'עוד' });
  // Snir: the screens exist for sellers; only the planner's menu (seller_fp in nav-groups.js) lists them, and the server lets only him in
  add('seller', 'cal', { id: 'y2props', name: 'נכסים יד 2', ic: 'building', grp: 'ראשי' });
  add('seller', 'y2props', { id: 'y2clients', name: 'לקוחות ומאצ׳ים', ic: 'users', grp: 'ראשי' });
  // coming to a screen from another screen opens its list (a property / client page stays open only while you are on it)
  window.addEventListener('hashchange', (e) => { if (!Y2) return; const was = String(e.oldURL || '').split('#')[1] || '', now = location.hash.slice(1);
    if (now === 'y2props' && was !== 'y2props' && !Y2.keep) { Y2.sel = null; } if (now === 'y2clients' && was !== 'y2clients' && !Y2.keep) { Y2.cl = null; } Y2.keep = false; }, true);
  // a menu click on a screen opens its list, not the property / client that was open last
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('#nav a[href], .bnav a[href], a[href="#y2props"], a[href="#y2clients"]'); if (!a || !Y2) return;
    const h = a.getAttribute('href'); if (h === '#y2props' && !a.dataset.y2) { Y2.sel = null; Y2.add = false; } if (h === '#y2clients' && !a.dataset.y2) { Y2.cl = null; } }, true);
})();

// ================================================================ upgrades (Orel 2026-11-24 "be creative, the highest level of sync")
// 1. "איך היה הסיור?": after a tour time passes Mark answers in one tap. "אהב" moves the deal to negotiation and hands the
//    client to Snir with a task (the client talks to Snir next, Orel's flow); "לראות שוב" books Mark a task; "לא מתאים" closes it.
function y2Debriefs() { const D = y2S().d, now = Date.now(); return D.matches.filter((m) => m.tour_at && Date.parse(m.tour_at) < now && Date.parse(m.tour_at) > now - 864e5 * 21 && m.status === 'tour' && !m.debrief); }
function y2DebriefCard() {
  const L = y2Debriefs(); if (!L.length) return '';
  return `<div class="card y2-deb"><h3>${ic('chat', 16)} איך היה הסיור? <span class="k-n">${L.length}</span></h3><small class="sub">לחיצה אחת מעדכנת את מארק, את שניר ואת הלוח.</small>
   ${L.map((m) => { const c = y2C(m.lead), p = y2P(m.prop_id); return `<div class="y2-deb-r"><div><b>${esc(c ? c.name : '')}</b> · ${esc(p ? (p.title || p.street || '') : '')} <small>${y2When(m.tour_at)}</small></div>
     <input class="inp" maxlength="300" placeholder="מה הלקוח אמר? (לא חובה)" data-deb-t="${m.id}">
     <div class="y2-acts"><button type="button" class="btn sm primary" data-y2d="love" data-m="${m.id}">😍 אהב, לשניר ולמשא ומתן</button><button type="button" class="btn sm glass" data-y2d="again" data-m="${m.id}">🔁 רוצה לראות שוב</button><button type="button" class="btn sm glass" data-y2d="no" data-m="${m.id}">👎 לא מתאים</button></div></div>`; }).join('')}</div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2d]'); if (!b) return;
  const D = y2S().d, m = D.matches.find((x) => x.id === b.dataset.m); if (!m) return;
  const c = y2C(m.lead), p = y2P(m.prop_id), k = b.dataset.y2d, el = document.querySelector(`[data-deb-t="${m.id}"]`), said = el ? el.value.trim() : '';
  const nm = c ? c.name : '', pn = p ? (p.title || p.street || 'הנכס') : 'הנכס', soon = (h) => new Date(Date.now() + h * 36e5).toISOString();
  b.disabled = true;
  try {
    await __LIVE.y2Rpc('y2_match_save', { p_prop: m.prop_id, p_lead: m.lead, p: { status: k === 'love' ? 'nego' : k === 'no' ? 'rejected' : 'tour', debrief: { k, said, at: new Date().toISOString(), by: ME ? ME.name : '' }, note: said || null } });
    if (k === 'love') {
      await __LIVE.y2Rpc('y2_client_save', { p_lead: m.lead, p: { status: 'nego' } });
      if (p && ['new', 'docs', 'ready', 'tour'].includes(p.status)) await __LIVE.y2Rpc('y2_prop_save', { p: { id: p.id, status: 'nego' } });
      await __LIVE.y2Rpc('y2_msg', { p_lead: m.lead, p_text: `אחרי הסיור: ${nm} אהב את ${pn}.${said ? ' הוא אמר: ' + said : ''} עובר אליך לשיחה, ואני מתחיל משא ומתן מול המוכר.` });
      toast('מעולה! שניר קיבל הודעה, והנכס עבר למשא ומתן 🎯');
    } else if (k === 'again') {
      toast('סומן: רוצה לראות שוב. אם צריך, פתחו משימה לתאם סיור חוזר');   // Orel 2026-11-25: no automatic tasks
    } else {
      const left = D.matches.filter((x) => x.lead === m.lead && x.id !== m.id && ['sent', 'tour', 'nego'].includes(x.status)).length;
      if (!left && c) await __LIVE.y2Rpc('y2_client_save', { p_lead: m.lead, p: { status: 'wait_match' } });
      if (said) await __LIVE.y2Rpc('y2_msg', { p_lead: m.lead, p_text: `${pn} לא התאים ל${nm}: ${said}` });
      toast(left ? 'סומן. נשארו לו נכסים אחרים בתהליך' : 'סומן. הלקוח חזר ל"מחכה למאץ׳"');
    }
    y2Load(true);
  } catch (er) { b.disabled = false; y2Err(er); }
});

// 2. a tour day: up to 4 properties for one client, one after another, with a WhatsApp itinerary to the client and a tour sheet
function y2TourPlan(c) {
  const Y = y2S(), sel = Y.tp && Y.tp.lead === c.lead ? Y.tp : (Y.tp = { lead: c.lead, ids: [], date: '', time: '10:00', gap: 30 });
  const cand = [...new Map(y2Best(c, 8).map((x) => [x.p.id, x]).concat(y2Ms({ lead: c.lead }).filter((m) => m.status !== 'rejected').map((m) => [m.prop_id, { p: y2P(m.prop_id), f: y2Fit(c, y2P(m.prop_id) || {}) }]))).values()].filter((x) => x.p);
  if (!cand.length) return '';
  return `<div class="card y2-tp"><h3>${ic('cal', 16)} תכנון יום סיורים <small>(עד 4 נכסים, שעה וחצי עד שעתיים)</small></h3>
   <div class="y2-tp-l">${cand.map(({ p, f }) => `<label><input type="checkbox" data-tp="${p.id}" ${sel.ids.includes(p.id) ? 'checked' : ''}> <b>${esc(p.title || p.street || 'נכס')}</b> <small>${esc(p.city || '')} · ${y2Nis(p.price)} · ${f.s}%</small></label>`).join('')}</div>
   <div class="y2-form"><label>תאריך <input class="inp" type="date" data-tpf="date" min="${TODAY_ISO}" value="${esc(sel.date)}"></label><label>שעת התחלה <input class="inp" type="time" data-tpf="time" value="${esc(sel.time)}"></label>
    <label>דקות בין נכס לנכס <input class="inp" type="number" min="15" max="90" step="5" data-tpf="gap" value="${esc(sel.gap)}"></label>
    <div class="y2-acts wide"><button type="button" class="btn primary" data-y2="tpgo" data-id="${esc(c.lead)}">קביעת הסיורים + הודעה ללקוח</button><button type="button" class="btn glass" data-y2="cmp" data-id="${esc(c.lead)}">${ic('doc', 14)}דף השוואה ללקוח (PDF)</button></div></div></div>`;
}
document.addEventListener('change', (e) => { const t = e.target, Y = Y2; if (!t || !t.dataset || !Y || !Y.tp) return;
  if (t.dataset.tp) { const ids = Y.tp.ids.filter((x) => x !== t.dataset.tp); if (t.checked) { if (ids.length >= 4) { t.checked = false; toast('עד 4 נכסים בסיור אחד'); return; } ids.push(t.dataset.tp); } Y.tp.ids = ids; }
  if (t.dataset.tpf) Y.tp[t.dataset.tpf] = t.dataset.tpf === 'gap' ? +t.value || 30 : t.value; });
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2="tpgo"],[data-y2="cmp"]'); if (!b) return;
  const Y = y2S(), c = y2C(b.dataset.id), T = Y.tp; if (!c || !T) return;
  const ids = T.ids.length ? T.ids : (b.dataset.y2 === 'cmp' ? y2Best(c, 4).map((x) => x.p.id) : []);
  if (!ids.length) { toast('סמנו נכסים'); return; }
  if (b.dataset.y2 === 'cmp') { y2Compare(c, ids.map(y2P).filter(Boolean)); return; }
  if (!T.date || !T.time) { toast('בחרו תאריך ושעה'); return; }
  const t0 = new Date(T.date + 'T' + T.time), stops = [];
  b.disabled = true;
  try {
    for (let i = 0; i < ids.length; i++) { const p = y2P(ids[i]), at = new Date(+t0 + i * (T.gap || 30) * 6e4); stops.push([at, p]);
      await __LIVE.y2Rpc('y2_match_save', { p_prop: p.id, p_lead: c.lead, p: { status: 'tour', tour_at: at.toISOString() } }); }
    await __LIVE.y2Rpc('y2_client_save', { p_lead: c.lead, p: { status: 'tour' } });
    await __LIVE.y2Rpc('y2_msg', { p_lead: c.lead, p_text: `קבעתי ל${c.name} יום סיורים ב-${t0.toLocaleDateString('he-IL')}: ${stops.length} נכסים, מ-${T.time}.` });
    const first = String(c.name || '').split(' ')[0], hhmm = (d) => d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    const msg = `היי ${first}, כאן מארק מ-My Side 🏠\nקבענו סיור ב-${t0.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' })}:\n` + stops.map(([d, p], i) => `${i + 1}. ${hhmm(d)} · ${[p.street, p.hood, p.city].filter(Boolean).join(', ') || p.title}`).join('\n') + `\nנקודת מפגש בכתובת הראשונה. נתראה!`;
    Y.tp = null; y2Load(true); toast('הסיורים נקבעו');
    if (c.phone) window.open((c.wa_link ? y2WaPhone(c.phone) : y2WaPhone(c.phone)) + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  } catch (er) { b.disabled = false; y2Err(er); }
});
// 3. the comparison sheet the client gets after the tour: the properties side by side, with HIS monthly cash flow
function y2Compare(c, P) {
  const row = (n, f) => `<tr><th>${n}</th>${P.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`, L = (s) => String(s || '').split('\n').filter(Boolean).map((x) => '• ' + esc(x)).join('<br>') || '—';
  const doc = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>השוואת נכסים</title><style>body{font-family:Arial,sans-serif;color:#0a2430;margin:28px}h1{font-size:22px;margin:0}p.s{color:#4d6670;margin:4px 0 18px}
   table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #d5e0e4;padding:8px;vertical-align:top;text-align:start}thead th{background:#0f5a70;color:#fff;font-size:14px}tbody th{background:#f2f8fa;width:140px}
   .n{margin-top:18px;font-size:11px;color:#6b7c85}</style></head><body><h1>השוואת נכסים · ${esc(c.name || '')}</h1><p class="s">הוכן ע״י מארק · My Side · ${new Date().toLocaleDateString('he-IL')}</p>
   <table><thead><tr><th></th>${P.map((p) => `<th>${esc(p.title || p.street || 'נכס')}</th>`).join('')}</tr></thead><tbody>
   ${row('כתובת', (p) => esc([p.street, p.hood, p.city].filter(Boolean).join(', ') || '—'))}${row('מחיר מבוקש', (p) => y2Nis(p.price))}${row('חדרים / מ״ר', (p) => `${esc(p.rooms || '—')} / ${esc(p.sqm || '—')}`)}
   ${row('מחיר למ״ר', (p) => +p.sqm > 0 && +p.price > 0 ? y2Nis(p.price / p.sqm) : '—')}${row('שכירות צפויה', (p) => y2Nis(p.rent))}${row('תשואה ברוטו', (p) => +p.rent > 0 && +p.price > 0 ? (p.rent * 12 / p.price * 100).toFixed(1) + '%' : '—')}
   ${row('תזרים חודשי משוער שלך', (p) => { const f = y2Flow(c, p); return f == null ? '—' : (f >= 0 ? '+' : '−') + y2Nis(Math.abs(f)); })}${row('שווי לפי CMA', (p) => p.cma && p.cma.value_low ? y2Nis(p.cma.value_low) + ' עד ' + y2Nis(p.cma.value_high) : '—')}
   ${row('יתרונות', (p) => L(p.pros))}${row('חסרונות', (p) => L(p.cons))}${row('התחדשות עירונית', (p) => esc(y2PbText(p) || '—'))}</tbody></table>
   <p class="n">התזרים מחושב לפי ההון העצמי שלך, ${Math.round(Y2_COSTS * 100)}% מס רכישה ועלויות ומשכנתא ${Y2_RATE}% ל-${Y2_YEARS} שנה, להמחשה בלבד. המספרים הסופיים נבנים עם שניר בתכנון הפיננסי. אין באמור ייעוץ השקעות.</p></body></html>`;
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px'; document.body.appendChild(fr); fr.srcdoc = doc;
  fr.onload = () => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { toast('ההדפסה לא נפתחה'); } setTimeout(() => fr.remove(), 60000); };
}
// 4. a conversation between Snir and Mark on each client (and an alert to the other one)
function y2Seen(lead, set) { try { const m = JSON.parse(localStorage.getItem('myside-y2seen') || '{}'); if (set) { m[lead] = Date.now(); localStorage.setItem('myside-y2seen', JSON.stringify(m)); } return m[lead] || 0; } catch (_) { return 0; } }
function y2Unread() { const D = y2S().d; if (!D || !D.msgs) return []; const me = ME ? ME.name : ''; const by = new Map();
  D.msgs.forEach((g) => { if (g.by_name !== me && !String(me).includes(String(g.by_name || '~').split(' ')[0]) && Date.parse(g.at) > y2Seen(g.ref)) by.set(g.ref, g); }); return [...by.values()]; }
function y2Chat(c) {
  const D = y2S().d, L = (D.msgs || []).filter((g) => g.ref === c.lead); y2Seen(c.lead, true);
  return `<div class="card y2-chat"><h3>${ic('chat', 16)} שניר ↔ מארק על ${esc(String(c.name || '').split(' ')[0])}</h3>
   <div class="y2-chat-l">${L.length ? L.map((g) => `<div class="y2-msg ${ME && g.by_name && String(ME.name).includes(String(g.by_name).split(' ')[0]) ? 'me' : ''}"><small>${esc(g.by_name || '')} · ${y2When(g.at)}</small><div>${esc(g.text)}</div></div>`).join('') : '<small class="sub">עוד אין הודעות. כאן משאירים אחד לשני עדכון על הלקוח, במקום טלפון.</small>'}</div>
   <div class="y2-chat-f"><input class="inp" id="y2-msg" maxlength="400" placeholder="${y2IsMark() ? 'עדכון לשניר…' : 'עדכון למארק…'}"><button type="button" class="btn primary" data-y2="msg" data-id="${esc(c.lead)}">שליחה</button></div></div>`;
}
document.addEventListener('click', async (e) => { const b = e.target.closest && e.target.closest('[data-y2="msg"]'); if (!b) return; const el = document.getElementById('y2-msg'), t = el && el.value.trim(); if (!t) return;
  b.disabled = true; try { await __LIVE.y2Rpc('y2_msg', { p_lead: b.dataset.id, p_text: t }); el.value = ''; y2Load(true); toast('נשלח'); } catch (er) { y2Err(er); } b.disabled = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.id === 'y2-msg') { e.preventDefault(); const b = document.querySelector('[data-y2="msg"]'); b && b.click(); } });
// 5. the weekly Mark-Snir sync: an agenda that writes itself, and Snir's own tasks from Mark
function y2Agenda() {
  const D = y2S().d, wk = Date.now() + 7 * 864e5, now = Date.now(), A = [];
  y2Clients('wait_match').filter((c) => y2Days(c.shared_at) >= 7).forEach((c) => A.push(`${c.name}: מחכה ${y2Days(c.shared_at)} ימים${y2Best(c, 1).length ? '' : ', ואין לו נכס מתאים. לשקול לשנות קריטריונים'}`));
  y2Clients('no_match').forEach((c) => A.push(`${c.name}: מחכה לעסקה. מה צריך לשנות (תקציב, אזור, סוג)?`));
  D.props.filter((p) => { const L = y2Left(p); return L != null && L <= 3; }).forEach((p) => A.push(`${p.title || p.street}: ${y2Left(p) < 0 ? 'עבר' : 'נגמר עוד ' + y2Left(p) + ' ימים'} הזמן למאץ׳ (${y2ActiveClients().filter((c) => y2Fit(c, p).ok).length} לקוחות מתאימים)`));
  D.matches.filter((m) => m.status === 'nego').forEach((m) => { const c = y2C(m.lead), p = y2P(m.prop_id); A.push(`משא ומתן: ${c ? c.name : ''} · ${p ? (p.title || p.street) : ''}${p && p.owner_deadline ? ` · דד-ליין מוכר ${p.owner_deadline.split('-').reverse().join('.')}` : ''}`); });
  const tours = D.matches.filter((m) => m.tour_at && Date.parse(m.tour_at) > now && Date.parse(m.tour_at) < wk).length;
  if (tours) A.push(`${tours} סיורים קבועים בשבוע הקרוב`);
  return `<details class="card y2-ag"><summary><b>${ic('log', 16)} סדר יום לישיבת מארק-שניר</b> <small>(${A.length} נושאים, נבנה לבד)</small></summary>${A.length ? `<ol>${A.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><button type="button" class="btn sm glass" data-y2="agcopy">${ic('copy', 14)}העתקה</button>` : '<small>אין נושאים פתוחים. 👌</small>'}</details>`;
}
document.addEventListener('click', async (e) => { const b = e.target.closest && e.target.closest('[data-y2="agcopy"]'); if (!b) return; const t = [...document.querySelectorAll('.y2-ag li')].map((x, i) => `${i + 1}. ${x.textContent}`).join('\n');
  try { await navigator.clipboard.writeText('סדר יום מארק-שניר\n' + t); toast('הועתק'); } catch (_) { toast('לא הצלחתי להעתיק'); } });
