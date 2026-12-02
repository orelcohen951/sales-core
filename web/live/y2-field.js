/* Mark's board, the rest of Orel's spec (Orel 2026-11-25: "שיהיה אצלו הכל מהכל"). Works on top of y2.js (same data, same RPCs) + 0125.
   1. Field mode (phone): a property from the street in ~30 seconds: address, price, rooms, seller phone, sale reason (one tap),
      owner deadline, photos straight from the camera, and the phone's location (saved as a Google Maps point).
   2. Snir's CMA checklist: one item per line; the AI CMA checks every item (y2-ai already reads cfg.cma_list).
   3. Pinui-binui list: upload Shon / Snir's Excel (or CSV) once; every property on a street in the list is flagged by itself
      (board card, property page, quote, comparison sheet for the client). Columns are recognised by their Hebrew headers.
   4. Calendar: Mark's tours and the board's tasks (Mark's and Snir's) show in the calendar ("יומן").
   5. Task alerts: at a task's time its owner gets a reminder on screen (and a phone notification when the app is in the background).
   No task is ever opened automatically (Orel 2026-11-25). */

// ---------------------------------------------------------------- pinui-binui list
function y2Nrm(s) { return String(s == null ? '' : s).replace(/["'״׳`.,]/g, ' ').replace(/^\s*(רח(וב)?|שד(רות)?)\s+/, '').replace(/\s+/g, ' ').trim(); }
function y2StNum(st) { const m = String(st || '').match(/^(.*?)(\d+)/); return m ? { s: y2Nrm(m[1]), n: +m[2] } : { s: y2Nrm(st), n: null }; }
function y2PbList() { const D = y2S().d; return (D && D.cfg && Array.isArray(D.cfg.pinui) && D.cfg.pinui) || []; }
function y2PbHit(p) {
  const L = y2PbList(); if (!L.length || !p || !p.street) return null;
  const a = y2StNum(p.street); if (!a.s) return null;
  const city = y2Nrm(p.city === 'אחר' ? '' : p.city);
  return L.find((r) => {
    const rc = y2Nrm(r.city); if (rc && city && !(rc.includes(city) || city.includes(rc))) return false;
    const rs = y2Nrm(r.street); if (!rs || !(a.s === rs || a.s.includes(rs) || rs.includes(a.s))) return false;
    if (a.n != null && (r.from || r.to)) { const f = +r.from || 0, t = +r.to || +r.from || 99999; return a.n >= f && a.n <= t; }
    return true;
  }) || null;
}
function y2PbLabel(h) { return h ? `${h.name || 'מתחם התחדשות'}${h.stage ? ' · ' + h.stage : ''}` : ''; }
// what the property's pinui text is: what Mark wrote, else what the list says
function y2PbText(p) { if (p && p.pinui) return p.pinui; const h = y2PbHit(p); return h ? y2PbLabel(h) + ' (מרשימת פינוי בינוי)' : ''; }
function y2PbChip(p) {
  if (!p || p.pinui) return '';
  const h = y2PbHit(p); return h ? `<span class="chip warm" title="${esc(y2PbLabel(h))}">פינוי בינוי · מהרשימה</span>` : '';
}
// Excel rows (first row = headers) -> [{city, street, from, to, name, stage, note}]
var Y2_PBCOL = [['to', /^עד|עד מס|to\b/i], ['from', /מס(פר)?(י)? ?(ה)?בית|^מס(פר)?$|^מ-?$|^מבית|from|מספרים|בתים/i], ['city', /עיר|ישוב|יישוב|city|רשות/i],
  ['street', /רחוב|כתובת|street|address/i], ['name', /מתחם|שם|פרויקט|תוכנית|תכנית|project|name/i], ['stage', /שלב|סטטוס|status|מצב|stage/i], ['note', /הער|note|יזם|developer/i]];
function y2PbParse(rows) {
  const hi = rows.findIndex((r) => Array.isArray(r) && r.some((c) => /רחוב|כתובת|street/i.test(String(c || ''))));
  if (hi < 0) return { err: 'לא מצאתי עמודת "רחוב" או "כתובת" בשורת הכותרות' };
  const H = rows[hi].map((c) => String(c || '').trim()), map = {};
  H.forEach((h, i) => { if (!h) return; const k = Y2_PBCOL.find(([key, re]) => map[key] == null && re.test(h)); if (k) map[k[0]] = i; });
  const out = [];
  rows.slice(hi + 1).forEach((r) => {
    if (!Array.isArray(r)) return; const g = (k) => (map[k] == null ? '' : String(r[map[k]] == null ? '' : r[map[k]]).trim());
    let street = g('street'), from = g('from'), to = g('to'), city = g('city');
    if (!street) return;
    if (!from) { const m = street.match(/(\d+)\s*[-–־]\s*(\d+)|(\d+)/); if (m) { from = m[1] || m[3]; to = to || m[2] || ''; street = street.slice(0, m.index).trim() || street; } }
    const nums = String(from).match(/\d+/g); if (nums && nums.length > 1 && !to) { from = String(Math.min(...nums.map(Number))); to = String(Math.max(...nums.map(Number))); }
    else if (nums) from = nums[0];
    if (!city) { const c = Y2_CITIES.find((x) => x !== 'אחר' && street.includes(x)); if (c) { city = c; street = street.replace(c, '').replace(/[,\s]+$/, '').trim(); } }
    out.push({ city: city.slice(0, 60), street: street.slice(0, 120), from: from ? +from : null, to: to ? +(String(to).match(/\d+/) || [0])[0] || null : null,
      name: g('name').slice(0, 120), stage: g('stage').slice(0, 80), note: g('note').slice(0, 200) });
  });
  if (!out.length) return { err: 'הקובץ נקרא אבל לא נמצאו בו שורות עם רחוב' };
  return { rows: out.slice(0, 5000), cols: Object.keys(map) };
}
async function y2PbRead(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name) || !window.XLSX) {
    if (!/\.csv$/i.test(file.name)) throw new Error('קורא האקסל לא נטען. שמרו את הקובץ כ-CSV ונסו שוב');
    const txt = new TextDecoder('utf-8').decode(buf);
    return txt.split(/\r?\n/).map((l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"')));
  }
  const wb = XLSX.read(buf, { type: 'array' });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
}

// ---------------------------------------------------------------- the lists card (managers + Snir)
function y2ListsCard() {
  const D = y2S().d; if (!D || !D.share) return '';
  const C = D.cfg || {}, M = C.pinui_meta || {}, L = y2PbList(), Y = y2S(), prev = Y.pbPrev;
  const hits = D.props.filter((p) => y2Open(p) && !p.pinui && y2PbHit(p)).length;
  return `<details class="card y2-cfg y2-lists" ${Y.lists ? 'open' : ''}><summary data-y2f="lists"><b>${ic('gear', 16)} רשימות של שניר: צ׳קליסט CMA ופינוי בינוי</b>
      <small>${C.cma_list ? 'צ׳קליסט מוגדר' : 'אין צ׳קליסט'} · ${L.length ? L.length + ' שורות פינוי בינוי' : 'אין רשימת פינוי בינוי'}</small></summary>
    <div class="y2-form">
      <label class="wide">הצ׳קליסט של שניר ל-CMA (סעיף בכל שורה). ה-AI יבדוק כל סעיף מול המסמכים ויכתוב מה חסר
        <textarea class="inp" rows="6" maxlength="3000" data-y2cma placeholder="נסח טאבו עדכני (עד חודש)\nהיתר בנייה ותשריט\nהערות אזהרה ושעבודים\n…">${esc(C.cma_list || '')}</textarea></label>
      <div class="y2-acts wide"><button type="button" class="btn primary" data-y2f="cmasave">שמירת הצ׳קליסט</button></div>
      <div class="wide y2-pb">
        <b>רשימת פינוי בינוי</b>
        <small>${L.length ? `${L.length} שורות${M.file ? ' · ' + esc(M.file) : ''}${M.at ? ' · עודכן ' + y2Date(M.at) : ''}${M.by ? ' · ' + esc(M.by) : ''} · ${hits} נכסים פעילים מסומנים לבד` : 'מעלים את האקסל מהשון / שניר פעם אחת. צריכה להיות שורת כותרות עם "רחוב" (ואם יש: עיר, מספרי בתים, שם המתחם, שלב).'}</small>
        <label class="btn sm">${ic('upload', 14)}${L.length ? 'החלפת הרשימה' : 'העלאת אקסל / CSV'}<input type="file" hidden accept=".xlsx,.xls,.csv" data-y2pb></label>
        ${prev ? (prev.err ? `<div class="nudge">${esc(prev.err)}</div>` : `<div class="y2-pbprev"><small>נקראו ${prev.rows.length} שורות מ-${esc(prev.file)}. ככה זה נראה:</small>
          ${prev.rows.slice(0, 4).map((r) => `<div>· ${esc([r.street, r.from ? r.from + (r.to && r.to !== r.from ? '-' + r.to : '') : '', r.city].filter(Boolean).join(' '))}${r.name ? ' · ' + esc(r.name) : ''}${r.stage ? ' · ' + esc(r.stage) : ''}</div>`).join('')}
          <div class="y2-acts"><button type="button" class="btn primary" data-y2f="pbsave">שמירת הרשימה</button><button type="button" class="btn" data-y2f="pbx">ביטול</button></div></div>`) : ''}
      </div></div></details>`;
}

// ---------------------------------------------------------------- field mode (phone)
var Y2_WHY = ['ירושה', 'מעבר דירה', 'גירושין', 'צריכים כסף', 'משפרים דיור', 'עוזבים את הארץ'];
function y2FieldBtn() {
  if (!y2IsMark() && !isMgr()) return '';
  return `<button type="button" class="y2-fbtn" data-y2f="open">${ic('plus', 22)}<span><b>נכס מהשטח</b><small>כתובת, מחיר, טלפון, תמונות ומיקום. חצי דקה.</small></span></button>`;
}
function y2FieldForm() {
  const F = y2S().fld || {};
  return `<div class="card y2-field" data-y2form="field"><div class="y2-h"><h3>${ic('plus', 16)} נכס מהשטח</h3><button type="button" class="ibtn" data-y2f="close" aria-label="סגירה">${ic('x')}</button></div>
    <div class="y2-fgrid">
      <label class="wide">רחוב ומספר <input class="inp" data-f="street" maxlength="120" autocomplete="off" enterkeyhint="next" placeholder="הרצל 12"></label>
      <label>עיר <select class="sel" data-f="city">${Y2_CITIES.map((c) => `<option>${c}</option>`).join('')}</select></label>
      <label>חדרים <input class="inp" type="number" inputmode="decimal" step="0.5" min="0" data-f="rooms"></label>
      <label>מחיר מבוקש ₪ <input class="inp" type="number" inputmode="numeric" min="0" data-f="price"></label>
      <label>קומה <input class="inp" data-f="floor" maxlength="20" inputmode="numeric"></label>
      <label class="wide">טלפון של המוכר / המתווך <input class="inp" type="tel" inputmode="tel" data-f="contact" maxlength="200" placeholder="שם ומספר"></label>
      <div class="wide"><small>מי מוכר</small><div class="seg y2-src">${[['private', 'פרטי'], ['broker', 'מתווך']].map(([k, n]) => `<button type="button" class="${(F.source || 'private') === k ? 'on' : ''}" data-y2f="src" data-k="${k}">${n}</button>`).join('')}</div></div>
      <div class="wide y2-hot"><small>למה מוכרים? (לחיצה אחת)</small><div class="y2-why">${Y2_WHY.map((w) => `<button type="button" class="chip ${F.why === w ? 'ok' : ''}" data-y2f="why" data-k="${esc(w)}">${w}</button>`).join('')}</div>
        <input class="inp" data-f="sale_reason" maxlength="500" placeholder="או כתבו במילים שלכם" value="${esc(F.why && !Y2_WHY.includes(F.why) ? F.why : '')}"></div>
      <label class="y2-hot">עד מתי בעל הדירה צריך למכור <input class="inp" type="date" data-f="owner_deadline"></label>
      <div class="wide y2-facts">
        <label class="btn">${ic('upload', 16)}תמונות${F.files && F.files.length ? ` (${F.files.length})` : ''}<input type="file" hidden accept="image/*" capture="environment" multiple data-y2fph></label>
        <label class="btn">${ic('upload', 16)}מסמכים<input type="file" hidden multiple accept=".pdf,image/*" data-y2fdoc></label>
        <button type="button" class="btn ${F.loc ? 'glass' : ''}" data-y2f="loc">${F.loc ? '📍 המיקום נשמר' : '📍 המיקום שלי'}</button>
      </div>
      ${F.locErr ? `<div class="wide nudge">${esc(F.locErr)}</div>` : ''}
      <div class="y2-acts wide"><button type="button" class="btn primary y2-fsave" data-y2f="save">שמירה והתחלת ספירת ${y2MatchDays()} הימים</button></div>
    </div></div>`;
}
function y2MapUrl(loc) { return loc ? 'https://www.google.com/maps?q=' + encodeURIComponent(loc) : ''; }
function y2LocLink(p) { return p && p.loc ? `<a class="btn sm glass" href="${esc(y2MapUrl(p.loc))}" target="_blank" rel="noopener">📍 במפה</a>` : ''; }
// call / WhatsApp the seller straight from the property (the first phone number written in "איש קשר")
function y2SellerPhone(p) { const m = String((p && p.contact) || '').replace(/[\s-]/g, '').match(/(\+?972|0)5\d{8}|0\d{8}/); return m ? m[0] : ''; }
function y2SellerBtns(p) {
  const ph = y2SellerPhone(p); if (!ph) return y2LocLink(p);
  const intl = '972' + ph.replace(/^\+?972/, '').replace(/^0/, '');
  return `<a class="btn sm" href="tel:${esc(ph)}">${ic('phone', 14)}חיוג למוכר</a><a class="btn sm glass" href="https://wa.me/${intl}" target="_blank" rel="noopener">${ic('chat', 14)}וואטסאפ למוכר</a>${y2LocLink(p)}`;
}
async function y2UpFiles(pid, fs) {
  let n = 0;
  for (const f of fs) {
    if (f.size > 25e6) { toast(f.name + ': גדול מ-25MB'); continue; }
    const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'bin', path = pid + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + ext;
    try { await __LIVE.y2Upload(path, f); await __LIVE.y2Rpc('y2_doc_add', { p_prop: pid, p_name: (f.name || 'תמונה.' + ext).slice(0, 160), p_mime: f.type || '', p_size: f.size, p_path: path }); n++; } catch (er) { y2Err(er); }
  }
  return n;
}
async function y2FieldSave(btn) {
  const Y = y2S(), F = Y.fld || {}, box = document.querySelector('[data-y2form="field"]'); if (!box) return;
  const v = (k) => { const el = box.querySelector(`[data-f="${k}"]`); return el ? el.value.trim() : ''; };
  const street = v('street'); if (!street) { toast('כתבו רחוב ומספר'); return; }
  const rooms = v('rooms'), why = v('sale_reason') || F.why || '';
  const o = { title: (rooms ? rooms + ' חד׳ ' : '') + street, city: v('city'), street, price: v('price'), rooms, floor: v('floor'), contact: v('contact'),
    source: F.source || 'private', sale_reason: why, owner_deadline: v('owner_deadline') };
  Object.keys(o).forEach((k) => { if (o[k] === '') delete o[k]; });
  btn.disabled = true; btn.textContent = 'שומר…';
  try {
    const nid = await __LIVE.y2Rpc('y2_prop_save', { p: o });
    if (F.loc) { try { await __LIVE.y2Rpc('y2_prop_loc', { p_id: nid, p_loc: F.loc }); } catch (_) {} }
    const files = (F.files || []).concat(F.docs || []); const n = files.length ? await y2UpFiles(nid, files) : 0;
    Y.fld = null; Y.field = false; Y.sel = nid; Y.tab = 'info'; Y.keep = true; if (typeof y2DraftClear === 'function') y2DraftClear('field');
    toast(`הנכס נשמר${n ? ` עם ${n} קבצים` : ''}. הספירה ל-${y2MatchDays()} ימים התחילה`);
    y2Load(true); if (cur() !== 'y2props') location.hash = 'y2props'; else rerender();
  } catch (er) { y2Err(er); btn.disabled = false; btn.textContent = 'שמירה'; }
}
// keep what was typed while the form re-draws (one-tap chips re-render it)
function y2FieldKeep() { const box = document.querySelector('[data-y2form="field"]'), Y = y2S(); if (!box || !Y.fld) return; Y.fld.vals = {}; box.querySelectorAll('[data-f]').forEach((el) => { Y.fld.vals[el.dataset.f] = el.value; }); }
function y2FieldFill() { const box = document.querySelector('[data-y2form="field"]'), Y = y2S(); if (!box || !Y.fld || !Y.fld.vals) return; Object.entries(Y.fld.vals).forEach(([k, val]) => { const el = box.querySelector(`[data-f="${k}"]`); if (el && val != null) el.value = val; }); }
function y2FieldDraw() { y2FieldKeep(); rerender(); setTimeout(y2FieldFill, 0); }

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2f]'); if (!b) return;
  const Y = y2S(), k = b.dataset.y2f;
  if (k === 'lists') { Y.lists = !Y.lists; return; }
  if (k === 'open') { Y.field = true; Y.fld = { source: 'private' }; rerender(); setTimeout(() => { const n = document.querySelector('[data-y2form="field"] [data-f="street"]'); if (n) { n.focus(); n.scrollIntoView({ block: 'center' }); } }, 30); return; }
  if (k === 'close') { Y.field = false; Y.fld = null; rerender(); return; }
  if (k === 'src') { Y.fld = Y.fld || {}; Y.fld.source = b.dataset.k; y2FieldDraw(); return; }
  if (k === 'why') { Y.fld = Y.fld || {}; Y.fld.why = Y.fld.why === b.dataset.k ? '' : b.dataset.k; y2FieldDraw(); return; }
  if (k === 'loc') {
    if (!navigator.geolocation) { Y.fld.locErr = 'הטלפון לא נותן מיקום'; y2FieldDraw(); return; }
    b.disabled = true; b.textContent = 'מאתר…';
    navigator.geolocation.getCurrentPosition((pos) => { Y.fld.loc = pos.coords.latitude.toFixed(6) + ',' + pos.coords.longitude.toFixed(6); Y.fld.locErr = ''; y2FieldDraw(); },
      () => { Y.fld.locErr = 'לא קיבלתי מיקום. צריך לאשר לאתר גישה למיקום בטלפון'; y2FieldDraw(); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    return;
  }
  if (k === 'save') { y2FieldSave(b); return; }
  if (k === 'cmasave') { const t = document.querySelector('[data-y2cma]'); if (!t) return; try { await y2Do('y2_cfg_set', { p: { cma_list: t.value.trim() } }, 'הצ׳קליסט נשמר. ה-CMA הבא יבדוק כל סעיף'); } catch (_) {} return; }
  if (k === 'pbx') { Y.pbPrev = null; rerender(); return; }
  if (k === 'pbsave') { const P = Y.pbPrev; if (!P || !P.rows) return; b.disabled = true;
    try { await y2Do('y2_cfg_set', { p: { pinui: P.rows, pinui_file: P.file } }, `רשימת פינוי בינוי נשמרה (${P.rows.length} שורות)`); Y.pbPrev = null; } catch (_) { b.disabled = false; } return; }
});
document.addEventListener('change', async (e) => {
  const t = e.target; if (!t || !t.dataset) return; const Y = y2S();
  if (t.dataset.y2pb != null && t.matches('[data-y2pb]')) { const f = t.files && t.files[0]; if (!f) return; Y.lists = true;
    try { const r = y2PbParse(await y2PbRead(f)); Y.pbPrev = Object.assign({ file: f.name }, r); } catch (er) { Y.pbPrev = { err: String((er && er.message) || er) }; }
    rerender(); return; }
  if (t.dataset.y2fph != null && t.matches('[data-y2fph]')) { Y.fld = Y.fld || {}; Y.fld.files = (Y.fld.files || []).concat([...(t.files || [])]).slice(0, 12); y2FieldDraw(); return; }
  if (t.dataset.y2fdoc != null && t.matches('[data-y2fdoc]')) { Y.fld = Y.fld || {}; Y.fld.docs = (Y.fld.docs || []).concat([...(t.files || [])]).slice(0, 12); toast((Y.fld.docs.length) + ' מסמכים יעלו עם השמירה'); return; }
});

// ---------------------------------------------------------------- calendar: tours + the board's tasks
function y2CalWho() { return !!(typeof ME !== 'undefined' && ME && (['mark', 'yossi'].includes(ME.id) || ME.role === 'field' || isMgr() || ME.role === 'office')); }
var Y2EC_ = null;
function y2IlDT(t) { const s = new Date(t).toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }); return [s.slice(0, 10), s.slice(11, 16)]; }
function y2Events() {
  try {
    if (!y2CalWho()) return [];
    const Y = y2S(); if (!Y.d) { if (!Y.busy && !Y.err) y2Load(); return []; }
    if (Y2EC_ && Y2EC_.d === Y.d) return Y2EC_.v;
    const out = [];
    Y.d.matches.forEach((m) => { if (!m.tour_at || m.status === 'rejected') return; const [d, h] = y2IlDT(m.tour_at), c = y2C(m.lead), p = y2P(m.prop_id);
      out.push({ id: 'y2m' + m.prop_id + '_' + m.lead, date: d, time: h, dur: 45, who: 'mark', t: [c && c.name, p && (p.title || p.street)].filter(Boolean).join(' · '), k: 'tour', ttl: false }); });
    Y.d.tasks.forEach((t) => { if (t.done_at || !t.due) return; const [d, h] = y2IlDT(t.due);
      out.push({ id: 'y2t' + t.id, date: d, time: h, dur: 20, who: t.owner === 'yossi' ? 'yossi' : 'mark', t: t.title, k: 'task', ttl: false }); });
    Y2EC_ = { d: Y.d, v: out }; return out;
  } catch (_) { return []; }
}

// ---------------------------------------------------------------- task alerts at their time (owner only)
function y2Remind() {
  if (typeof ME === 'undefined' || !ME || !(['mark', 'yossi'].includes(ME.id) || ME.role === 'field')) return;
  if (typeof VA !== 'undefined' && VA && VA.on) return;
  const Y = y2S(); if (!Y.d) { if (!Y.busy && !Y.err) y2Load(); return; }
  if (Date.now() - Y.at > 5 * 6e4) y2Load(true, true);
  let seen; try { seen = JSON.parse(localStorage.getItem('y2Rem') || '{}'); } catch (_) { seen = {}; }
  const now = Date.now(), due = Y.d.tasks.filter((t) => !t.done_at && t.owner === ME.id && Date.parse(t.due) <= now && now - Date.parse(t.due) <= 2 * 36e5 && !seen[t.id + '_' + t.due]);
  if (!due.length) return;
  if (typeof nfOn === 'function' && !nfOn('y2')) return;   // 0138: turned off in ההתראות שלי
  due.forEach((t) => { seen[t.id + '_' + t.due] = now; });
  Object.keys(seen).forEach((k) => { if (seen[k] < now - 3 * 864e5) delete seen[k]; });
  try { localStorage.setItem('y2Rem', JSON.stringify(seen)); } catch (_) {}
  const t = due[0], c = t.lead && y2C(t.lead), msg = due.length > 1 ? `⏰ ${due.length} משימות לעכשיו · ${t.title} ועוד` : `⏰ עכשיו: ${t.title}${c ? ' · ' + c.name : ''}`;
  let b = document.getElementById('y2RemBox');
  if (!b) { b = document.createElement('div'); b.id = 'y2RemBox'; b.className = 'tk-rem y2-rem'; b.setAttribute('role', 'alert'); document.body.appendChild(b); }
  b.innerHTML = `<span>${esc(msg)}</span><a class="btn sm dark" href="#${ME.role === 'field' ? 'y2dash' : 'y2clients'}" data-y2rx="1">למשימות</a><button type="button" class="ibtn" data-y2rx="1" aria-label="סגירה">${ic('x')}</button>`;
  b.classList.add('show');
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { try { new Notification('My Side · משימה', { body: msg.replace('⏰ ', ''), tag: 'y2' + t.id }); } catch (_) {} }
}
document.addEventListener('click', (e) => { const g = e.target.closest && e.target.closest('[data-y2rx]'); if (!g) return; const b = document.getElementById('y2RemBox'); if (b) b.classList.remove('show'); });
setInterval(() => { try { y2Remind(); } catch (_) {} }, 30e3);
