/* ---- live: Mark's board, round 2 (Orel 2026-12-02: "תעשה את הai שקורא, חישוב תשואה אוטומטי, תזכורת למארק, ודף נכס ללקוח בלחיצה,
   סינון ומונה של נכסים שחסרים בהם"). On top of y2.js / y2-field.js / y2-spec.js + 0200 + Edge Functions y2-ai (mode tabu) and y2-share.
   1. Filter + counter: "חסרים פרטי חובה (N)" on the board, an alert with the count on Mark's dashboard.
   2. Yield, by itself: gross on the price, on the whole investment (price + purchase tax/costs + renovation) and, for a divided
      apartment, after the management company's renovation. Live while typing, on the card, and on the client's page.
   3. Reminder: a pinui-binui property whose "תאריך עדכון אחרון" is 30+ days old: chip + dashboard alert (+ daily phone
      notification from the server, 0200 y2_pb_tick).
   4. AI tabu reader: reads the uploaded נסח טאבו and fills the date + what stands out; the full reading is kept on the property.
   5. Client page in one click: a personal link (no seller phone, sale reason, deadline, negotiation or tabu owners), sent from the
      official WhatsApp line (test mode = to Orel only, like the personal PDF), with "opened" tracking. */
var Y2_PB_DAYS = 30;

// ---------------------------------------------------------------- 1. filter + counter
function y2MissProps() { const D = y2S().d; return D ? D.props.filter((p) => y2Open(p) && y2Missing(p).length) : []; }
function y2MissFilterBtn() {
  const Y = y2S(), n = y2MissProps().length;
  return `<button type="button" class="btn sm ${Y.f.miss ? 'primary' : 'glass'} y2-missbtn" data-y2plus="missf" aria-pressed="${Y.f.miss ? 'true' : 'false'}">${Y.f.miss ? '✓ ' : ''}חסרים פרטי חובה <span class="k-n">${n}</span></button>`;
}

// ---------------------------------------------------------------- 2. yield
function y2Pct(x) { return x == null || !isFinite(x) ? '—' : (Math.round(x * 1000) / 10).toFixed(1) + '%'; }
// v: {price, rent, kind, spec}; returns null when there is no price
function y2Yield(v) {
  const price = +v.price || 0; if (!price) return null;
  const s = v.spec || {}, dv = s.div || {}, n = y2Units(s);
  const units = v.kind === 'div' && n ? [1, 2, 3].slice(0, n).map((i) => +dv['r' + i] || 0) : [];
  const rentNow = units.length && units.every((x) => x > 0) ? units.reduce((a, b) => a + b, 0) : (+v.rent || 0);
  const reno = (+(s.reno && s.reno.cost) || 0), mgr = v.kind === 'div' ? (+dv.mgr_cost || 0) : 0, renoAll = Math.max(reno, mgr);
  const costs = Math.round(price * Y2_COSTS), total = price + costs + renoAll;
  const after = v.kind === 'div' ? (+dv.rent_after || 0) : 0;
  return { price, rentNow, units, reno: renoAll, costs, total, after,
    gross: rentNow ? rentNow * 12 / price : null, onAll: rentNow ? rentNow * 12 / total : null, afterAll: after ? after * 12 / total : null };
}
function y2YieldOf(p) { return y2Yield({ price: p.price, rent: p.rent, kind: p.kind, spec: y2Sp(p) }); }
function y2YieldChip(p) { const y = y2YieldOf(p), v = y && (y.afterAll || y.gross); return v ? `<span class="chip ok" title="תשואה ברוטו${y.afterAll ? ' אחרי שיפוץ' : ''}">תשואה ${y2Pct(v)}</span>` : ''; }
function y2YieldBox(y) {
  if (!y) return '<div class="y2-yield empty">כדי לחשב תשואה צריך מחיר מבוקש ושכירות (או שכירות לכל יחידה בדירה מחולקת).</div>';
  const row = (n, v, sub) => `<div class="y2-yv"><b>${v}</b><span>${n}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `<div class="y2-yield"><div class="y2-yh"><b>📈 תשואה (חישוב אוטומטי)</b><small>מתעדכן תוך כדי הקלדה</small></div><div class="y2-yrow">
    ${row('ברוטו על המחיר', y2Pct(y.gross), y.rentNow ? `${y2Nis(y.rentNow)} לחודש${y.units.length ? ' (' + y.units.length + ' יחידות)' : ''}` : 'אין שכירות')}
    ${row('על כל ההשקעה', y2Pct(y.onAll), `מחיר + ${Math.round(Y2_COSTS * 100)}% מסים ועלויות${y.reno ? ' + שיפוץ ' + y2Nis(y.reno) : ''} = ${y2Nis(y.total)}`)}
    ${y.after ? row('אחרי שיפוץ', y2Pct(y.afterAll), `שכירות צפויה ${y2Nis(y.after)} לחודש`) : ''}</div>
    <small class="y2-ynote">ברוטו, לפני ארנונה, ועד, ביטוח ותחזוקה. הנחת עלויות: ${Math.round(Y2_COSTS * 100)}% מס רכישה ועלויות עסקה.</small></div>`;
}
// what is typed now (the form), not only what was saved
function y2YieldLive(pid) {
  const p = y2P(pid), f = document.querySelector(`[data-y2form="${pid}"]`); if (!p || !f) return;
  const g = (sel) => { const el = f.querySelector(sel); return el ? el.value : ''; };
  const spec = JSON.parse(JSON.stringify(y2Sp(p)));
  f.querySelectorAll('[data-sp]').forEach((el) => { const v = el.value.trim(); y2Set(spec, el.dataset.sp, v === '' ? undefined : (el.dataset.num ? +v : v)); });
  const box = f.querySelector('[data-y2yield]'); if (box) box.innerHTML = y2YieldBox(y2Yield({ price: g('[data-f="price"]'), rent: g('[data-f="rent"]'), kind: g('[data-f="kind"]') || p.kind, spec }));
}

// ---------------------------------------------------------------- 3. pinui-binui 30 days
function y2PbAge(p) {
  if (!p || p.kind !== 'pb' || !y2Open(p)) return null;
  const u = (y2Sp(p).pb || {}).updated, d = /^\d{4}-\d{2}-\d{2}$/.test(u || '') ? Date.parse(u) : Date.parse(p.created_at);
  return isFinite(d) ? Math.floor((Date.parse(TODAY_ISO) - d) / 864e5) : null;
}
function y2PbStale(p) { const a = y2PbAge(p); return a != null && a >= Y2_PB_DAYS ? a : null; }
function y2PbStaleChip(p) { const a = y2PbStale(p); return a != null ? `<span class="chip late" title="תאריך עדכון אחרון של מידע פינוי בינוי">פינוי בינוי: לעדכן (${a} ימים)</span>` : ''; }
function y2PlusAlerts() {
  const D = y2S().d; if (!D) return [];
  const A = [], miss = y2MissProps();
  if (miss.length) A.push(['warm', `${miss.length} נכסים חסרים פרטי חובה (סרטון, מצב נכס…). אי אפשר להציג אותם ללקוחות עד שמשלימים`, 'miss', '']);
  D.props.forEach((p) => { const a = y2PbStale(p); if (a != null) A.push(['late', `${p.title || p.street || 'נכס'}: מידע פינוי בינוי לא עודכן ${a} ימים. לבדוק סטטוס וחתימות ולעדכן`, 'prop', p.id]); });
  return A;
}

// ---------------------------------------------------------------- 4. AI tabu reader
async function y2TabuParts(p) {
  const out = []; let tot = 0;
  for (const d of y2SlotDocs(p, 'tabu').slice(0, 4)) {
    const m = (d.mime || '').toLowerCase(); if (!/pdf|image\/(png|jpeg|webp)/.test(m)) continue;
    if ((d.size || 0) > 17e6 || tot + (d.size || 0) > 20e6) continue;
    const b = await __LIVE.y2DocBlob(d.path); tot += b.size;
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
    out.push(/pdf/.test(m) ? { type: 'pdf', name: d.name, data } : { type: 'image', name: d.name, media: m, data });
  }
  return out;
}
function y2TabuBox(p) {
  const T = y2Sp(p).tabu_ai, A = y2S().ai[p.id + ':tabu'], has = y2SlotDocs(p, 'tabu').length;
  const L = (a, f) => (a || []).length ? `<ul>${a.map((x) => `<li>${f(x)}</li>`).join('')}</ul>` : '<small>אין</small>';
  const head = `<button type="button" class="btn sm ${T ? 'glass' : 'primary'}" data-y2plus="tabu" data-id="${p.id}" ${has && !(A && A.busy) ? '' : 'disabled'}>${ic('spark', 13)}${A && A.busy ? 'קורא את הנסח…' : T ? 'קריאה מחדש ב-AI' : 'קריאת הנסח ב-AI'}</button>`;
  if (!T) return `<div class="y2-tabu">${head}${A && A.err ? `<div class="nudge">${esc(A.err)}</div>` : ''}${has ? '' : '<small>מעלים נסח (PDF או צילום) וה-AI ממלא לבד: בעלים, משכנתאות, עיקולים, הערות אזהרה והצמדות.</small>'}</div>`;
  const f = T.red_flags || [];
  return `<div class="y2-tabu">${head}${A && A.err ? `<div class="nudge">${esc(A.err)}</div>` : ''}
    <div class="y2-tabu-r ${f.length ? 'warn' : 'ok'}"><b>${f.length ? '⚠️ ' + f.length + ' דברים לבדוק' : '✓ לא נמצאו דגלים אדומים'}</b><p>${esc(T.summary || '')}</p>${f.length ? `<ul>${f.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>
    <details><summary>כל מה שעולה בנסח</summary><div class="y2-tabu-d">
      <div><b>גוש / חלקה / תת חלקה:</b> ${esc([T.gush, T.helka, T.sub_helka].map((x) => x || '—').join(' / '))}</div>
      <div><b>תאריך הנסח:</b> ${esc(T.extract_date || '—')} · <b>זכות:</b> ${esc(T.rights || '—')} · <b>שטח רשום:</b> ${T.area_sqm ? esc(T.area_sqm) + ' מ״ר' : '—'}</div>
      <div><b>בעלים</b>${L(T.owners, (x) => esc(x.name) + (x.share ? ' · ' + esc(x.share) : ''))}</div>
      <div><b>משכנתאות</b>${L(T.mortgages, (x) => esc(x.to) + (x.amount ? ' · ' + y2Nis(x.amount) : '') + (x.date ? ' · ' + esc(x.date) : ''))}</div>
      <div><b>עיקולים</b>${L(T.liens, (x) => esc(x.what) + (x.date ? ' · ' + esc(x.date) : ''))}</div>
      <div><b>הערות אזהרה</b>${L(T.warnings, (x) => esc(x.favor) + (x.date ? ' · ' + esc(x.date) : '') + (x.note ? ' · ' + esc(x.note) : ''))}</div>
      <div><b>הצמדות</b>${L(T.attachments, (x) => esc(x.what) + (x.note ? ' · ' + esc(x.note) : ''))}</div>
      <div><b>רישומים נוספים</b>${L(T.other, (x) => esc(x.what))}</div>
      <small>נקרא ב-${y2Date(T.at)} מ-${esc(String(T.n || 1))} קבצים. לבדוק מול הנסח עצמו לפני חתימה.</small></div></details></div>`;
}

// ---------------------------------------------------------------- 5. client page
var Y2_SH = null;   // {pid, lead, busy, link, token, err, list}
function y2ShareBtn(p, c) { return `<button type="button" class="btn sm glass" data-y2plus="shopen" data-id="${p.id}" data-l="${esc(c ? c.lead : '')}" title="דף נכס אישי ללקוח: סרטון, תמונות, מצב, שיפוץ ותשואה">🔗 דף נכס</button>`; }
function y2SharePanel(p) {
  const S = Y2_SH; if (!S || S.pid !== p.id) return '';
  const miss = y2Missing(p), cl = y2ActiveClients(), c = S.lead && y2C(S.lead);
  const L = (S.list || []).map((x) => `<div class="y2-shl"><span>${esc(x.name || 'קישור כללי')}</span><small>${y2Date(x.at)} · ${esc(x.by || '')}${x.sent ? ' · נשלח בוואטסאפ' : ''}</small><span class="chip ${x.views ? 'ok' : ''}">${x.views ? '👀 נפתח ' + x.views + (x.views === 1 ? ' פעם' : ' פעמים') : 'עוד לא נפתח'}</span></div>`).join('');
  return `<div class="card y2-share" data-y2share="${p.id}"><div class="y2-h"><h3>🔗 דף נכס ללקוח</h3><button type="button" class="linkbtn" data-y2plus="shclose" aria-label="סגירה">${ic('x', 14)}</button></div>
    ${miss.length ? `<div class="nudge">אי אפשר עדיין: חסרים פרטי חובה (${esc(miss.map((x) => x[0]).join(', '))}).</div>` : `
    <p class="sub">הלקוח רואה: סרטון, תמונות, מחיר, חדרים, מצב הנכס, שיפוץ צפוי, ארנונה, תשואה${p.kind === 'pb' ? ', מידע פינוי בינוי' : p.kind === 'div' ? ', היחידות והשכירות' : ''}. לא רואה: טלפון המוכר, סיבת המכירה, הדד-ליין, המשא ומתן והנסח.</p>
    <div class="y2-shf"><label>ללקוח <select class="sel" data-y2shlead><option value="">קישור כללי (בלי לקוח)</option>${cl.map((x) => `<option value="${esc(x.lead)}" ${x.lead === S.lead ? 'selected' : ''}>${esc(x.name || x.lead)}</option>`).join('')}</select></label>
      <button type="button" class="btn primary" data-y2plus="shmake" data-id="${p.id}" ${S.busy ? 'disabled' : ''}>${S.busy === 'make' ? 'יוצר…' : 'יצירת הדף'}</button></div>
    ${S.link ? `<div class="y2-shout"><input class="inp" readonly value="${esc(S.link)}" data-y2shlink aria-label="הקישור"><div class="y2-acts">
      <a class="btn sm glass" href="${esc(S.link)}" target="_blank" rel="noopener">פתיחה</a><button type="button" class="btn sm glass" data-y2plus="shcopy">העתקה</button>
      ${S.tlead ? `<button type="button" class="btn sm brand" data-y2plus="shwa" ${S.busy ? 'disabled' : ''}>${S.busy === 'wa' ? 'שולח…' : 'שליחה בוואטסאפ מהקו הרשמי'}</button>` : ''}
      ${S.tlead && c && c.phone ? `<a class="btn sm glass" target="_blank" rel="noopener" href="${esc(y2WaPhone(c.phone) + '?text=' + encodeURIComponent('היי ' + String(c.name || '').split(' ')[0] + ', מצאתי נכס שיכול להתאים לך: ' + (p.title || p.street || '') + '\n' + S.link))}">וואטסאפ רגיל</a>` : ''}</div>
      ${S.mode === 'test' ? '<small class="y2-test">🧪 מצב בדיקה: וואטסאפ מהקו הרשמי נשלח רק לאוראל עד שהוא מאשר.</small>' : ''}${S.waMsg ? `<div class="nudge ${S.waOk ? 'ok' : ''}">${esc(S.waMsg)}</div>` : ''}</div>` : ''}`}
    ${S.err ? `<div class="nudge">${esc(S.err)}</div>` : ''}
    ${L ? `<div class="y2-shlist"><b>דפים שנשלחו על הנכס</b>${L}</div>` : ''}</div>`;
}
function y2KindName(k) { return y2Lab(Y2_KIND, k); }
async function y2SnapBuild(p) {
  const s = y2Sp(p), DAYS = 30 * 86400, isImg = (d) => /^image\/(png|jpe?g|webp|gif)/.test(d.mime || ''), isVid = (d) => /^video\//.test(d.mime || '');
  const pics = (p.docs || []).filter((d) => { const k = y2Slot(d); return (k === 'media' || !k) && isImg(d); }).slice(0, 40);
  const vids = (p.docs || []).filter((d) => { const k = y2Slot(d); return (k === 'video' || k === 'media' || /^u[123]v$/.test(k) || !k) && isVid(d); }).slice(0, 12);
  const urls = await __LIVE.y2DocUrls(pics.concat(vids).map((d) => d.path), DAYS);
  const vLab = (d) => { const k = y2Slot(d); return k === 'video' ? 'סרטון הדירה' : /^u[123]v$/.test(k) ? 'יחידה ' + k[1] : 'סרטון'; };
  const y = y2YieldOf(p), pb = s.pb || {}, dv = s.div || {};
  return {
    v: 1, title: p.title || [p.rooms ? p.rooms + ' חד׳' : '', p.street].filter(Boolean).join(' ') || 'נכס', city: p.city || '', hood: p.hood || '', street: p.street || '',
    price: +p.price || null, rooms: +p.rooms || null, sqm: +p.sqm || null, floor: p.floor || '', rent: +p.rent || null, kind: p.kind, kindName: y2KindName(p.kind),
    cond: y2Lab(Y2_COND, s.cond), condNote: s.cond_note || '', reno: s.reno ? { desc: s.reno.desc || '', cost: +s.reno.cost || null, weeks: +s.reno.weeks || null } : null,
    arnona: +s.arnona || null, arnonaPer: s.arnona_per === '2m' ? 'לחודשיים' : 'לחודש',
    yield: y ? { gross: y.gross, onAll: y.onAll, afterAll: y.afterAll, rentNow: y.rentNow, total: y.total, reno: y.reno, after: y.after, costsPct: Y2_COSTS } : null,
    pb: p.kind === 'pb' ? { compound: pb.compound || '', plan: y2Lab(Y2_PLAN, pb.plan), planNote: pb.plan_note || '', signed: pb.signed != null ? +pb.signed : null, dev: pb.dev || '',
      add: pb.add || null, updated: pb.updated || '', links: (pb.links || []).filter((l) => /^https?:\/\//.test(l.url || '')).slice(0, 12) } : null,
    div: p.kind === 'div' ? { units: y2Units(s), u: [1, 2, 3].slice(0, y2Units(s)).map((i) => ({ rent: +dv['r' + i] || null, desc: dv['d' + i] || '' })), rentAfter: +dv.rent_after || null, mgrCost: +dv.mgr_cost || null, mgrNote: dv.mgr_note || '' } : null,
    pros: p.pros || '', cons: p.cons || '', area: (p.area && p.area.summary) || '',
    pics: pics.map((d, i) => ({ u: urls[i] })).filter((x) => x.u), vids: vids.map((d, i) => ({ u: urls[pics.length + i], n: vLab(d), mime: d.mime })).filter((x) => x.u),
    agent: (ME && ME.name) || '', at: new Date().toISOString()
  };
}
async function y2ShareList(pid) { try { const data = await __LIVE.y2Rpc('y2_share_list', { p_prop: pid }); if (Y2_SH && Y2_SH.pid === pid) { Y2_SH.list = Array.isArray(data) ? data : []; render(); } } catch (_) {} }
function y2ShareErr(m) {
  m = String(m || '');
  return /rate_limited/.test(m) ? 'יותר מדי שליחות בדקה. נסו שוב עוד רגע.' : /no_phone/.test(m) ? 'אין ללקוח מספר טלפון בכרטיס.' : /off/.test(m) ? 'השליחה מהקו הרשמי כבויה כרגע.'
    : /window_closed/.test(m) ? 'עבר יותר מ-24 שעות מההודעה האחרונה של הלקוח, אז וואטסאפ לא מאפשר הודעה חופשית מהקו הרשמי. שלחו ב"וואטסאפ רגיל" או קודם "פתיחת שיחה".'
    : /not_on_whatsapp/.test(m) ? 'למספר הזה אין וואטסאפ.' : /y2share_404/.test(m) ? 'שירות השליחה עוד לא הועלה לשרת.' : /y2_missing/.test(m) ? 'חסרים פרטי חובה בנכס.' : 'הפעולה נכשלה: ' + m.slice(0, 100);
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2plus]'); if (!b) return;
  const Y = y2S(), k = b.dataset.y2plus;
  if (k === 'missf') { Y.f.miss = !Y.f.miss; render(); return; }
  if (k === 'shopen') { const p = y2P(b.dataset.id); if (!p) return; Y2_SH = { pid: p.id, lead: b.dataset.l || '', list: [] }; if (Y.sel !== p.id) { Y.sel = p.id; Y.tab = 'match'; } render(); y2ShareList(p.id);
    setTimeout(() => { const el = document.querySelector('[data-y2share]'); el && el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); return; }
  if (k === 'shclose') { Y2_SH = null; render(); return; }
  if (k === 'shcopy') { const el = document.querySelector('[data-y2shlink]'); if (!el) return; try { await navigator.clipboard.writeText(el.value); toast('הקישור הועתק'); } catch (_) { el.select(); toast('סמנו והעתיקו'); } return; }
  if (k === 'shmake') {
    const p = y2P(b.dataset.id), S = Y2_SH; if (!p || !S) return;
    const m = y2Missing(p); if (m.length) { toast('חסרים פרטי חובה: ' + m.map((x) => x[0]).join(', ')); return; }
    S.busy = 'make'; S.err = ''; S.waMsg = ''; render();
    try {
      const snap = await y2SnapBuild(p);
      const r = await __LIVE.y2Rpc('y2_share_make', { p_prop: p.id, p_lead: S.lead || '', p_snap: snap });
      S.token = r.token; S.tlead = S.lead; S.link = location.origin + '/prop?t=' + r.token;
      if (S.lead) { try { const md = await __LIVE.y2ShareWa({ token: r.token, act: 'mode' }); S.mode = md.mode; } catch (_) {} }
      toast('הדף מוכן. הקישור בתוקף 30 יום'); y2ShareList(p.id);
    } catch (er) { S.err = y2ShareErr(er && er.message); }
    S.busy = ''; render(); return;
  }
  if (k === 'shwa') {
    const S = Y2_SH; if (!S || !S.token) return;
    S.busy = 'wa'; S.waMsg = ''; render();
    try { const r = await __LIVE.y2ShareWa({ token: S.token }); S.mode = r.mode; S.waOk = !!r.ok; S.waMsg = r.ok ? (r.mode === 'test' ? 'נשלח לאוראל (מצב בדיקה), לא ללקוח.' : 'נשלח ללקוח מהקו הרשמי ✓') : y2ShareErr(r.wa || r.error); if (r.ok) y2ShareList(S.pid); }
    catch (er) { S.waOk = false; S.waMsg = y2ShareErr(er && er.message); }
    S.busy = ''; render(); return;
  }
  if (k === 'tabu') {
    const p = y2P(b.dataset.id); if (!p) return; const key = p.id + ':tabu'; if (Y.ai[key] && Y.ai[key].busy) return;
    Y.ai[key] = { busy: true }; y2SlotRedraw(p, 'tabu');
    try {
      const parts = await y2TabuParts(p); if (!parts.length) throw new Error('no_files');
      const out = await __LIVE.y2Ai({ mode: 'tabu', prop: p, parts }); out.at = new Date().toISOString(); out.n = parts.length;
      const spec = JSON.parse(JSON.stringify(y2Sp(p))); spec.tabu_ai = out;
      const fill = (sp, v) => { if (!v) return; const el = document.querySelector(`[data-y2spec="${p.id}"] [data-sp="${sp}"]`); if (el && !el.value.trim()) { el.value = v; const f = el.closest('[data-y2form]'); f && f.setAttribute('data-y2dirty', '1'); } if (!y2Get(spec, sp)) y2Set(spec, sp, v); };
      fill('tabu_date', /^\d{4}-\d{2}-\d{2}$/.test(out.extract_date || '') ? out.extract_date : '');
      fill('tabu_note', (out.red_flags || []).length ? out.red_flags.join(' · ').slice(0, 400) : 'נסח נקי לפי קריאת AI');
      await __LIVE.y2Rpc('y2_prop_spec', { p_id: p.id, p_spec: spec }); p.spec = spec; Y.ai[key] = null; toast('הנסח נקרא ✓');
    } catch (er) { Y.ai[key] = { err: y2AiErr(er) }; }
    y2SlotRedraw(p, 'tabu'); return;
  }
});
document.addEventListener('change', (e) => { const t = e.target; if (t && t.matches && t.matches('[data-y2shlead]') && Y2_SH) { Y2_SH.lead = t.value; Y2_SH.link = ''; Y2_SH.token = ''; Y2_SH.waMsg = ''; render(); } });
document.addEventListener('input', (e) => {
  const t = e.target; if (!t || !t.closest) return; const f = t.closest('[data-y2form]'); if (!f || !f.querySelector('[data-y2yield]')) return;
  if (t.matches('[data-f="price"],[data-f="rent"],[data-f="kind"],[data-sp^="reno."],[data-sp^="div."]')) y2YieldLive(f.dataset.y2form);
}, true);
document.addEventListener('change', (e) => { const t = e.target; if (!t || !t.closest) return; const f = t.closest('[data-y2form]'); if (f && f.querySelector('[data-y2yield]') && t.matches('[data-f="kind"],[data-sp="div.units"]')) y2YieldLive(f.dataset.y2form); });
// leaving the property closes the share panel
window.addEventListener('hashchange', () => { if (Y2_SH && cur() !== 'y2props') Y2_SH = null; });

// ---------------------------------------------------------------- 6. never wipe what Mark is typing
// Orel 2026-12-02 ("מארק רושם נכס וזה מרענן את המערכת אז זה מאפס לו את הנכס שהוא מעלה באמצע"): the board refreshes itself
// every 2 minutes (and the task reminder every 5) and that redraw emptied the "נכס חדש" / "נכס מהשטח" forms, which never
// counted as "typing" (e.g. while Mark is in the camera taking the video, nothing is focused). Now:
//   1. a background refresh waits while anything in a y2 form differs from what was loaded, a form for a new property is
//      open, photos are picked, or a file is uploading (also blocks the automatic reload to a new version, app-ver.js);
//   2. the new-property and field forms are kept as a draft on the phone itself, so even a closed tab or a reload brings
//      back what was typed ("שוחזר מה שהקלדת"); the draft is cleared on save or on "ביטול".
var Y2_DRAFT_K = 'myside-y2-draft-', Y2_UPN = 0;
function y2FormChanged(root) {
  for (const el of root.querySelectorAll('input, textarea, select')) {
    const t = (el.type || '').toLowerCase();
    if (['hidden', 'button', 'submit', 'search', 'file'].includes(t) || el.disabled || el.readOnly) continue;
    if (t === 'checkbox' || t === 'radio') { if (el.checked !== el.defaultChecked) return true; continue; }
    if (el.tagName === 'SELECT') { const o = [...el.options], di = o.findIndex((x) => x.defaultSelected); if (o.length && el.selectedIndex !== (di < 0 ? 0 : di)) return true; continue; }
    if (el.value !== el.defaultValue) return true;
  }
  return false;
}
function y2Typing() {
  const Y = y2S(), V = document.getElementById('view');
  if (Y2_UPN > 0 || Y.add || Y.field) return true;
  if (Y2_SH && Y2_SH.busy) return true;
  if (!V) return false;
  if (V.querySelector('[data-y2dirty], [data-y2form] input:focus, [data-y2form] textarea:focus, [data-y2form] select:focus')) return true;
  return [...V.querySelectorAll('[data-y2form]')].some(y2FormChanged);
}
function y2DraftGet(k) { try { const d = JSON.parse(localStorage.getItem(Y2_DRAFT_K + k) || 'null'); return d && Date.now() - d.at < 14 * 864e5 ? d : null; } catch (_) { return null; } }
function y2DraftClear(k) { try { localStorage.removeItem(Y2_DRAFT_K + k); } catch (_) {} }
function y2DraftSave(k) {
  const box = document.querySelector(`[data-y2form="${k}"]`); if (!box) return;
  const v = {}; let any = false;
  box.querySelectorAll('[data-f]').forEach((el) => { if ((el.type || '') === 'file') return; v[el.dataset.f] = el.value; if (el.tagName !== 'SELECT' && el.value.trim()) any = true; });
  try { if (any) localStorage.setItem(Y2_DRAFT_K + k, JSON.stringify({ v, at: Date.now() })); else localStorage.removeItem(Y2_DRAFT_K + k); } catch (_) {}
}
function y2DraftFill(k) {
  const box = document.querySelector(`[data-y2form="${k}"]:not([data-y2drafted])`); if (!box) return;
  box.setAttribute('data-y2drafted', '1');
  const d = y2DraftGet(k); if (!d) return;
  let n = 0;
  Object.entries(d.v || {}).forEach(([f, val]) => { const el = box.querySelector(`[data-f="${f}"]`); if (!el || val == null || el.value === val || (el.tagName !== 'SELECT' && el.value.trim())) return; el.value = val; n++; });
  if (k === 'field') { const Y = y2S(); if (Y.fld) Y.fld.vals = Object.assign({}, Y.fld.vals || {}, d.v); }
  if (n && !box.querySelector('.y2-drafted')) box.insertAdjacentHTML('afterbegin', `<div class="nudge ok y2-drafted wide">↺ שוחזר מה שהקלדת (${y2Date(new Date(d.at).toISOString())} ${new Date(d.at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}). אפשר להמשיך מאיפה שהפסקת.</div>`);
}
document.addEventListener('input', (e) => { const f = e.target && e.target.closest && e.target.closest('[data-y2form="new"], [data-y2form="field"]'); if (f) y2DraftSave(f.dataset.y2form); }, true);
document.addEventListener('change', (e) => { const f = e.target && e.target.closest && e.target.closest('[data-y2form="new"], [data-y2form="field"]'); if (f) y2DraftSave(f.dataset.y2form); }, true);
// the forms are drawn by render(); fill them from the draft right after they appear
try { new MutationObserver(() => { const Y = Y2; if (!Y || !(Y.add || Y.field)) return; if (Y.add) y2DraftFill('new'); if (Y.field) y2DraftFill('field'); }).observe(document.body, { childList: true, subtree: true }); } catch (_) {}
// cancel / close = the draft is not wanted any more (saving clears it in y2.js / y2-field.js)
document.addEventListener('click', (e) => { const b = e.target && e.target.closest && e.target.closest('[data-y2="pcancel"], [data-y2f="close"]'); if (b) y2DraftClear(b.dataset.y2 === 'pcancel' ? 'new' : 'field'); }, true);
// an upload in progress also counts (a long video from the phone)
(function () { const w = (fn) => async function (...a) { Y2_UPN++; try { return await fn.apply(this, a); } finally { Y2_UPN = Math.max(0, Y2_UPN - 1); } }; y2SlotUp = w(y2SlotUp); y2UpFiles = w(y2UpFiles); })();
// for the automatic tests (live/test/y2-keep.cjs) only: read-only checks + the two background refreshes
try { window.__y2keep = { typing: () => y2Typing(), bg: () => y2Load(true, true), remind: () => { y2S().at = 0; y2Remind(); }, av: () => (typeof avDirty === 'function' ? avDirty() : null) }; } catch (_) {}
