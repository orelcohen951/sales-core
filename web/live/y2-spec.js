/* ---- live: Mark's property spec (Orel 2026-12-02: "לכל הנכסים להוסיף … שזה יהיה סופר מקצועי וברמה סופר מדויקת. אל תפספס כלום")
   On top of y2.js / y2-field.js + 0199 (y2_props.spec, private.y2_missing, the status / match gates, y2_prop_spec).
   Every property: photos / videos (required), apartment video (required), property condition (required), expected renovation,
   land registry extract (נסח טאבו), arnona.
   פינוי בינוי: apartment video (required), compound (required), planning status (required), % signatures, developer, more tenants
   + phone, more developers, the pinui contract, additions (sqm, balcony, parking, storage), last update date, planning links (many).
   דירה מחולקת: 2 / 3 units (required), rent + video per unit (required; unit 3 only when 3 units), management company renovation
   estimate, expected rent after renovation.
   Files live in y2_docs; the file-name prefix is the slot (media_ video_ tabu_ arn_ pbk_ mgr_ u1v_ u2v_ u3v_). An untagged image or
   video (field-mode photos, the docs tab) counts as "תמונות / סרטונים". y2Missing() mirrors private.y2_missing() exactly. */
var Y2_COND = [['', '— בחרו —'], ['new', 'חדש / כמו חדש'], ['reno', 'משופץ'], ['good', 'שמור, מוכן למגורים'], ['light', 'דורש שיפוץ קל (צבע, תיקונים)'],
  ['mid', 'דורש שיפוץ בינוני (מטבח / אמבטיה)'], ['heavy', 'דורש שיפוץ כבד (כולל תשתיות)'], ['shell', 'מצב שלד / לא ראוי למגורים']];
var Y2_PLAN = [['', '— בחרו —'], ['idea', 'רעיון / התארגנות דיירים'], ['decl', 'מתחם מוכרז'], ['dev', 'בחירת יזם'], ['sign', 'החתמת דיירים'], ['prep', 'הכנת תכנית'],
  ['submit', 'הוגשה לוועדה'], ['dep', 'הופקדה'], ['valid', 'תכנית מאושרת (מתן תוקף)'], ['permit', 'היתר בנייה'], ['evac', 'פינוי / בביצוע'], ['other', 'אחר (פירוט בהערה)']];
var Y2_SLOT = {
  media: { n: 'תמונות / סרטונים של הנכס', acc: 'image/*,video/*', vid: 0, many: 1 },
  video: { n: 'סרטון דירה', acc: 'video/*', vid: 1, many: 1 },
  tabu: { n: 'נסח טאבו', acc: '.pdf,image/*', vid: 0, many: 1 },
  arn: { n: 'חשבון ארנונה', acc: '.pdf,image/*', vid: 0, many: 1 },
  pbk: { n: 'חוזה פינוי בינוי', acc: '.pdf,image/*,.doc,.docx', vid: 0, many: 1 },
  mgr: { n: 'הערכת שיפוץ מחברת הניהול', acc: '.pdf,image/*,.doc,.docx,.xls,.xlsx', vid: 0, many: 1 },
  u1v: { n: 'סרטון יחידה 1', acc: 'video/*', vid: 1, many: 1 },
  u2v: { n: 'סרטון יחידה 2', acc: 'video/*', vid: 1, many: 1 },
  u3v: { n: 'סרטון יחידה 3', acc: 'video/*', vid: 1, many: 1 }
};
var Y2_VMIME = { mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', qt: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
var Y2_VID_MAX = 500 * 1048576, Y2_FILE_MAX = 25 * 1048576;

function y2Slot(d) { const m = String((d && d.path) || '').split('/')[1]; const x = m && m.match(/^([a-z0-9]+)_/); return x ? x[1] : ''; }
function y2SlotDocs(p, s) { return (p.docs || []).filter((d) => y2Slot(d) === s); }
function y2HasMedia(p) { return (p.docs || []).some((d) => { const s = y2Slot(d); return s === 'media' || (!s && /^(image|video)\//.test(d.mime || '')); }); }
function y2Sp(p) { return (p && p.spec && typeof p.spec === 'object') ? p.spec : {}; }
function y2Num(v) { const s = String(v == null ? '' : v).trim(); return /^[0-9]+(\.[0-9]+)?$/.test(s) && +s > 0; }
function y2Units(s) { const u = String((s.div && s.div.units) || ''); return u === '3' ? 3 : u === '2' ? 2 : 0; }
// [label, kind of item ('f' field / 'v' file), the field path or slot] in the same order as private.y2_missing()
function y2Missing(p, kind, spec) {
  const s = spec || y2Sp(p), k = kind || p.kind, o = [];
  if (!y2HasMedia(p)) o.push(['תמונות / סרטונים של הנכס', 'v', 'media']);
  if (!y2SlotDocs(p, 'video').length) o.push(['סרטון דירה', 'v', 'video']);
  if (!String(s.cond || '').trim()) o.push(['מצב הנכס', 'f', 'cond']);
  if (k === 'pb') {
    if (!String((s.pb && s.pb.compound) || '').trim()) o.push(['מתחם פינוי בינוי', 'f', 'pb.compound']);
    if (!String((s.pb && s.pb.plan) || '').trim()) o.push(['סטטוס תכנוני', 'f', 'pb.plan']);
  } else if (k === 'div') {
    let n = y2Units(s); if (!n) { o.push(['כמה יחידות (2 או 3)', 'f', 'div.units']); n = 2; }
    for (let i = 1; i <= n; i++) {
      if (!y2Num(s.div && s.div['r' + i])) o.push(['שכירות יחידה ' + i, 'f', 'div.r' + i]);
      if (!y2SlotDocs(p, 'u' + i + 'v').length) o.push(['סרטון יחידה ' + i, 'v', 'u' + i + 'v']);
    }
  }
  return o;
}
function y2MissChip(p) { const m = y2Missing(p); return m.length ? `<span class="chip late" title="${esc(m.map((x) => x[0]).join(', '))}">חסרים ${m.length} פריטי חובה</span>` : '<span class="chip ok">פרטי חובה ✓</span>'; }
function y2MissBox(p, full, kind) {
  const m = y2Missing(p, kind);
  if (!m.length) return `<div class="y2-miss ok" data-y2miss="${p.id}">✓ כל פרטי החובה מולאו. אפשר להעביר ל"מוכן להצגה" ולשלוח ללקוחות.</div>`;
  return `<div class="y2-miss" data-y2miss="${p.id}" role="status"><b>חסרים ${m.length} פריטי חובה</b>${full ? '' : ' · ממלאים בלשונית "פרטים"'}<div class="y2-miss-l">${m.map((x) => `<span>${esc(x[0])}</span>`).join('')}</div><small>עד שהכול מלא, הנכס לא עובר ל"מוכן להצגה" ולא נשלח ללקוחות.</small></div>`;
}
function y2MissRefresh(p) { document.querySelectorAll(`[data-y2miss="${p.id}"]`).forEach((el) => { el.outerHTML = y2MissBox(p, el.dataset.full === '1' || !!el.closest('[data-y2spec]')); }); }

// ---------------------------------------------------------------- the form
function y2Get(o, path) { return path.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), o); }
function y2Set(o, path, v) { const ks = path.split('.'); let a = o; ks.slice(0, -1).forEach((k) => { if (!a[k] || typeof a[k] !== 'object' || Array.isArray(a[k])) a[k] = {}; a = a[k]; }); if (v === undefined) delete a[ks[ks.length - 1]]; else a[ks[ks.length - 1]] = v; }
function y2SpIn(s, path, o) {
  o = o || {}; const v = y2Get(s, path), req = o.req ? ' <i class="y2-req">*</i>' : '', cls = [o.wide ? 'wide' : '', o.req ? 'y2-reqf' : ''].join(' ');
  const attrs = `data-sp="${path}" ${o.req ? 'data-req="1"' : ''} ${o.t === 'number' ? 'data-num="1"' : ''}`;
  if (o.t === 'sel') return `<label class="${cls}"><span>${o.n}${req}</span><select class="sel" ${attrs}>${o.opts.map(([k, n]) => `<option value="${esc(k)}" ${String(v == null ? '' : v) === String(k) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  if (o.t === 'ta') return `<label class="${cls}"><span>${o.n}${req}</span><textarea class="inp" rows="${o.rows || 2}" maxlength="${o.max || 1500}" ${attrs} placeholder="${esc(o.ph || '')}">${esc(v || '')}</textarea></label>`;
  return `<label class="${cls}"><span>${o.n}${req}</span><input class="inp" ${o.t ? `type="${o.t}"` : ''} ${o.t === 'number' ? `inputmode="decimal" min="${o.min || 0}" ${o.maxv ? `max="${o.maxv}"` : ''} step="${o.step || 'any'}"` : ''} ${o.list ? `list="${o.list}"` : ''} maxlength="${o.max || 200}" ${attrs} value="${esc(v == null ? '' : v)}" placeholder="${esc(o.ph || '')}"></label>`;
}
function y2SlotBox(p, slot, req, note) {
  const S = Y2_SLOT[slot], D = slot === 'media' ? (p.docs || []).filter((d) => { const s = y2Slot(d); return s === 'media' || (!s && /^(image|video)\//.test(d.mime || '')); }) : y2SlotDocs(p, slot), ok = D.length > 0;
  return `<div class="y2-slot ${req ? (ok ? 'ok' : 'need') : ''}" data-y2slotbox="${p.id}:${slot}">
    <div class="y2-slot-h"><b>${esc(S.n)}${req ? ' <i class="y2-req">*</i>' : ''}</b>${req ? `<span class="chip ${ok ? 'ok' : 'late'}">${ok ? '✓ הועלה' : 'חובה, חסר'}</span>` : ''}
      <label class="btn sm">${ic('upload', 14)}${S.vid ? 'העלאת סרטון' : slot === 'media' ? 'העלאת תמונות / סרטונים' : 'העלאת קובץ'}<input type="file" hidden ${S.many ? 'multiple' : ''} accept="${S.acc}" data-y2slot="${slot}" data-id="${p.id}"></label></div>
    ${note ? `<small class="y2-slot-n">${esc(note)}</small>` : ''}
    ${D.length ? `<div class="y2-slot-l">${D.map((d) => `<div class="y2-doc">${/^video\//.test(d.mime || '') ? '🎬' : /^image\//.test(d.mime || '') ? '🖼️' : ic('doc', 14)}<button type="button" class="linkbtn" data-y2="dopen" data-p="${esc(d.path)}">${esc(d.name)}</button><small>${d.size ? (d.size > 1048576 ? (d.size / 1048576).toFixed(1) + 'MB' : Math.round(d.size / 1024) + 'KB') + ' · ' : ''}${y2Date(d.at)}${d.by ? ' · ' + esc(d.by) : ''}</small><button type="button" class="linkbtn y2-x" data-y2sdel="${d.id}" data-p="${esc(d.path)}" data-id="${p.id}" aria-label="מחיקה">${ic('x', 13)}</button></div>`).join('')}</div>` : ''}
    ${slot === 'tabu' && typeof y2TabuBox === 'function' ? y2TabuBox(p) : ''}
    <div class="y2-slot-st" aria-live="polite"></div></div>`;
}
function y2RowList(name, rows, cols, addLabel) {
  const R = (Array.isArray(rows) && rows.length ? rows : [{}]);
  return `<div class="wide y2-rows" data-sprows="${name}"><div class="y2-rows-l">${R.map((r) => y2RowHtml(name, r, cols)).join('')}</div><button type="button" class="btn sm glass" data-y2sp="add" data-k="${name}">${ic('plus', 13)}${addLabel}</button></div>`;
}
var Y2_ROWCOLS = {
  tenants: [['name', 'שם הדייר', 'text', 80], ['phone', 'טלפון', 'tel', 30], ['note', 'הערה (קומה, חתם / לא חתם)', 'text', 160]],
  devs: [['name', 'שם היזם', 'text', 80], ['phone', 'איש קשר / טלפון', 'text', 80], ['note', 'הערה (הצעה, שלב, מה הוא מציע)', 'text', 200]],
  links: [['url', 'קישור (https://…)', 'url', 600], ['note', 'מה יש בקישור (תב״ע, מנהל התכנון, אתר העירייה…)', 'text', 160]]
};
function y2RowHtml(name, r, cols) {
  cols = cols || Y2_ROWCOLS[name]; r = typeof r === 'string' ? { url: r } : (r || {});
  return `<div class="y2-row" data-sprow="${name}">${cols.map(([k, n, t, mx]) => `<input class="inp" type="${t}" ${t === 'tel' ? 'inputmode="tel"' : ''} data-rk="${k}" maxlength="${mx}" placeholder="${esc(n)}" aria-label="${esc(n)}" value="${esc(r[k] || '')}">`).join('')}${name === 'links' && r.url && /^https?:\/\//.test(r.url) ? `<a class="btn sm glass" href="${esc(r.url)}" target="_blank" rel="noopener">פתיחה</a>` : ''}<button type="button" class="linkbtn y2-x" data-y2sp="rm" aria-label="הסרת שורה">${ic('x', 13)}</button></div>`;
}
function y2SpecForm(p) {
  const hit = typeof y2PbHit === 'function' ? y2PbHit(p) : null, s0 = y2Sp(p);
  // a street on the pinui-binui list fills the compound name by itself (Mark can change it)
  const s = hit && hit.name && !(s0.pb && s0.pb.compound) ? Object.assign({}, s0, { pb: Object.assign({}, s0.pb || {}, { compound: hit.name }) }) : s0;
  const pb = s.pb || {}, n3 = y2Units(s) === 3;
  const pbNames = typeof y2PbList === 'function' ? [...new Set(y2PbList().map((r) => r.name).filter(Boolean))] : [];
  return `<div class="wide y2-spec" data-y2spec="${p.id}">
   <datalist id="y2pbnames-${p.id}">${pbNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
   <section class="y2-sec"><h3>פרטי חובה לכל נכס</h3><p class="y2-sec-p">שדה עם <i class="y2-req">*</i> הוא חובה. בלי כל פרטי החובה הנכס לא עובר ל"מוכן להצגה" ולא נשלח ללקוחות.</p>
    <div class="y2-sgrid">
     ${y2SpIn(s, 'cond', { n: 'מצב הנכס', t: 'sel', opts: Y2_COND, req: 1 })}${y2SpIn(s, 'cond_note', { n: 'פירוט המצב (מה ראינו בפועל)', wide: 0, max: 500, ph: 'רטיבות בחדר רחצה, חלונות ישנים, חשמל הוחלף ב-2019…' })}
     ${y2SpIn(s, 'reno.desc', { n: 'שיפוץ צפוי (מה צריך לעשות)', t: 'ta', wide: 1, max: 1500, ph: 'מטבח, אמבטיה, ריצוף, חלונות, חשמל, אינסטלציה…' })}
     ${y2SpIn(s, 'reno.cost', { n: 'עלות שיפוץ משוערת ₪', t: 'number' })}${y2SpIn(s, 'reno.weeks', { n: 'משך שיפוץ משוער (שבועות)', t: 'number', step: '1' })}
     ${y2SpIn(s, 'arnona', { n: 'ארנונה ₪', t: 'number' })}${y2SpIn(s, 'arnona_per', { n: 'ארנונה לתקופה', t: 'sel', opts: [['m', 'לחודש'], ['2m', 'לחודשיים (חשבון דו-חודשי)']] })}
     ${y2SpIn(s, 'tabu_date', { n: 'תאריך הפקת נסח הטאבו', t: 'date' })}${y2SpIn(s, 'tabu_note', { n: 'מה עולה בנסח (משכנתא, עיקול, הערת אזהרה, צמידות…)', max: 400 })}
    </div>
    <div class="y2-slots">${y2SlotBox(p, 'media', 1, 'תמונות מכל החדרים, הבניין והרחוב. תמונות מהשטח שכבר הועלו נספרות כאן.')}${y2SlotBox(p, 'video', 1, 'סרטון סיור מלא בדירה, חדר אחרי חדר.')}${y2SlotBox(p, 'tabu', 0)}${y2SlotBox(p, 'arn', 0)}</div>
   </section>
   <section class="y2-sec y2-k" data-y2kind="pb" ${p.kind === 'pb' ? '' : 'hidden'}><h3>פינוי בינוי</h3>
    <div class="y2-sgrid">
     ${y2SpIn(s, 'pb.compound', { n: 'מתחם פינוי בינוי', req: 1, list: 'y2pbnames-' + p.id, max: 160, ph: hit ? '' : 'שם המתחם / התכנית' })}${y2SpIn(s, 'pb.plan', { n: 'סטטוס תכנוני', t: 'sel', opts: Y2_PLAN, req: 1 })}
     ${y2SpIn(s, 'pb.plan_note', { n: 'פירוט הסטטוס (מספר תכנית, תאריך ועדה…)', max: 400 })}${y2SpIn(s, 'pb.signed', { n: 'אחוז חתימות %', t: 'number', maxv: 100 })}
     ${y2SpIn(s, 'pb.dev', { n: 'יזם', max: 120 })}${y2SpIn(s, 'pb.dev_contact', { n: 'איש קשר אצל היזם / טלפון', max: 120 })}
     <div class="wide y2-sub"><b>תוספות לדירה החדשה</b></div>
     ${y2SpIn(s, 'pb.add.sqm', { n: 'תוספת מטרים (מ״ר)', t: 'number' })}${y2SpIn(s, 'pb.add.balcony', { n: 'מרפסת (מ״ר)', t: 'number' })}
     ${y2SpIn(s, 'pb.add.parking', { n: 'חניה (מספר חניות)', t: 'number', step: '1' })}${y2SpIn(s, 'pb.add.storage', { n: 'מחסן', t: 'sel', opts: [['', '—'], ['yes', 'כן'], ['no', 'לא']] })}
     ${y2SpIn(s, 'pb.add.note', { n: 'תוספות נוספות / הערות', wide: 1, max: 400 })}
     <div class="wide y2-sub"><b>עוד דיירים במתחם + מספר</b></div>${y2RowList('tenants', pb.tenants, null, 'עוד דייר')}
     <div class="wide y2-sub"><b>עוד יזם</b><small>יזמים נוספים שמתחרים על המתחם או מעורבים בו</small></div>${y2RowList('devs', pb.devs, null, 'עוד יזם')}
     <div class="wide y2-sub"><b>קישורים למידע תכנוני עדכני</b><small>כמה קישורים שצריך: מנהל התכנון, אתר העירייה, תב״ע, כתבות</small></div>${y2RowList('links', pb.links, null, 'עוד קישור')}
     ${y2SpIn(s, 'pb.updated', { n: 'תאריך עדכון אחרון של המידע', t: 'date' })}
    </div>
    <div class="y2-slots">${y2SlotBox(p, 'video', 1, 'אותו סרטון דירה מהחלק הכללי: חובה גם בפינוי בינוי.')}${y2SlotBox(p, 'pbk', 0)}</div>
   </section>
   <section class="y2-sec y2-k" data-y2kind="div" ${p.kind === 'div' ? '' : 'hidden'}><h3>דירה מחולקת</h3>
    <div class="y2-sgrid">${y2SpIn(s, 'div.units', { n: 'כמה יחידות', t: 'sel', opts: [['', '— בחרו —'], ['2', '2 יחידות'], ['3', '3 יחידות']], req: 1 })}</div>
    ${[1, 2, 3].map((i) => `<div class="y2-unit" ${i === 3 ? `data-y2u3 ${n3 ? '' : 'hidden'}` : ''}><h4>יחידה ${i}</h4><div class="y2-sgrid">${y2SpIn(s, 'div.r' + i, { n: `שכירות יחידה ${i} ₪ לחודש`, t: 'number', req: 1 })}${y2SpIn(s, 'div.d' + i, { n: 'תיאור היחידה (חדרים, מ״ר, כניסה נפרדת)', max: 200 })}</div>${y2SlotBox(p, 'u' + i + 'v', 1)}</div>`).join('')}
    <div class="y2-sgrid">
     ${y2SpIn(s, 'div.mgr_cost', { n: 'הערכה לשיפוץ מחברת ניהול ₪', t: 'number' })}${y2SpIn(s, 'div.mgr_co', { n: 'שם חברת הניהול', max: 120 })}
     ${y2SpIn(s, 'div.mgr_note', { n: 'מה כולל השיפוץ לפי חברת הניהול', t: 'ta', wide: 1, max: 1500 })}
     ${y2SpIn(s, 'div.rent_after', { n: 'שכירות צפויה אחרי שיפוץ ₪ לחודש (סה״כ)', t: 'number' })}
    </div>
    <div class="y2-slots">${y2SlotBox(p, 'mgr', 0)}</div>
   </section>
  </div>`;
}

// ---------------------------------------------------------------- collect + validate (called by y2.js before saving "פרטים")
function y2SpecCollect(p, kind) {
  const box = document.querySelector(`[data-y2spec="${p.id}"]`); if (!box) return null;
  const s = JSON.parse(JSON.stringify(y2Sp(p))), bad = [];
  box.querySelectorAll('[data-sp]').forEach((el) => {
    let v = el.value.trim(); el.closest('label') && el.closest('label').classList.remove('y2-miss-f');
    if (el.dataset.num) { if (v === '') v = undefined; else if (!isFinite(+v) || +v < 0) { bad.push(el); v = undefined; } else { v = +v; if (el.max && v > +el.max) { bad.push(el); } } }
    else if (v === '') v = undefined;
    y2Set(s, el.dataset.sp, v);
  });
  const lists = {};
  box.querySelectorAll('[data-sprows]').forEach((L) => {
    const name = L.dataset.sprows; lists[name] = [];
    L.querySelectorAll('[data-sprow]').forEach((R) => {
      const r = {}; R.querySelectorAll('[data-rk]').forEach((i) => { const v = i.value.trim(); if (v) r[i.dataset.rk] = v; i.classList.remove('y2-bad'); });
      if (!Object.keys(r).length) return;
      if (name === 'links') { if (r.url && /^www\./i.test(r.url)) r.url = 'https://' + r.url; if (!r.url || !/^https?:\/\/[^\s]+\.[^\s]+/i.test(r.url)) { bad.push(R.querySelector('[data-rk="url"]')); return; } }
      lists[name].push(r);
    });
  });
  s.pb = s.pb || {}; s.pb.tenants = lists.tenants || []; s.pb.devs = lists.devs || []; s.pb.links = lists.links || [];
  if (!s.pb.tenants.length) delete s.pb.tenants; if (!s.pb.devs.length) delete s.pb.devs; if (!s.pb.links.length) delete s.pb.links;
  const prune = (o) => { Object.keys(o).forEach((k) => { const v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) { prune(v); if (!Object.keys(v).length) delete o[k]; } }); return o; };
  prune(s);
  if (bad.length) { bad.forEach((el) => { el.classList.add('y2-bad'); }); bad[0].focus(); toast('יש ערך לא תקין (מספר שלילי, אחוז מעל 100 או קישור לא תקין). תקנו ונסו שוב'); return { err: 1 }; }
  const miss = y2Missing(p, kind || p.kind, s).filter((x) => x[1] === 'f');
  if (miss.length) {
    miss.forEach((x) => { const el = box.querySelector(`[data-sp="${x[2]}"]`); const lb = el && el.closest('label'); if (lb) lb.classList.add('y2-miss-f'); });
    const first = box.querySelector('.y2-miss-f select, .y2-miss-f input'); if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); first.focus({ preventScroll: true }); }
    toast('חסרים שדות חובה: ' + miss.map((x) => x[0]).join(', ')); return { err: 1 };
  }
  return { spec: s };
}

// ---------------------------------------------------------------- uploads straight into a slot (no full redraw, so nothing typed is lost)
function y2SlotRedraw(p, slot) {
  document.querySelectorAll(`[data-y2slotbox="${p.id}:${slot}"]`).forEach((el) => { const req = el.classList.contains('ok') || el.classList.contains('need'), note = el.querySelector('.y2-slot-n'); el.outerHTML = y2SlotBox(p, slot, req, note ? note.textContent : ''); });
  if (slot !== 'media') document.querySelectorAll(`[data-y2slotbox="${p.id}:media"]`).forEach((el) => { const note = el.querySelector('.y2-slot-n'); el.outerHTML = y2SlotBox(p, 'media', 1, note ? note.textContent : ''); });
  y2MissRefresh(p);
}
function y2UpErr(er, f) {
  const m = String((er && er.message) || er || '');
  if (/maximum allowed size|too large|413|exceeded/i.test(m)) return f.name + ': הקובץ גדול ממגבלת השרת. צלמו סרטון קצר יותר (עד דקה-שתיים) או ברזולוציה נמוכה יותר ונסו שוב';
  if (/mime|content type|not supported|invalid_mime/i.test(m)) return f.name + ': סוג הקובץ לא נתמך כאן';
  return f.name + ': ההעלאה נכשלה (' + m.slice(0, 80) + ')';
}
async function y2SlotUp(pid, slot, files) {
  const p = y2P(pid), S = Y2_SLOT[slot]; if (!p || !S) return;
  const st = () => document.querySelector(`[data-y2slotbox="${pid}:${slot}"] .y2-slot-st`);
  let n = 0;
  for (const f0 of files) {
    const ext = (f0.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'bin';
    const type = f0.type || Y2_VMIME[ext] || '', isVid = /^video\//.test(type);
    if (S.vid && !isVid) { toast(f0.name + ': כאן מעלים סרטון בלבד'); continue; }
    if (f0.size > (isVid ? Y2_VID_MAX : Y2_FILE_MAX)) { toast(f0.name + (isVid ? ': סרטון מעל 500MB. צלמו קצר יותר' : ': קובץ מעל 25MB')); continue; }
    const f = f0.type ? f0 : new File([f0], f0.name, { type: type || 'application/octet-stream' });
    const path = pid + '/' + slot + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + ext;
    const el = st(); if (el) el.textContent = `מעלה ${f.name} (${(f.size / 1048576).toFixed(1)}MB)…${isVid ? ' סרטון יכול לקחת כדקה, אל תסגרו את המסך' : ''}`;
    try {
      await __LIVE.y2Upload(path, f);
      const id = await __LIVE.y2Rpc('y2_doc_add', { p_prop: pid, p_name: (f.name || slot + '.' + ext).slice(0, 160), p_mime: f.type || '', p_size: f.size, p_path: path });
      p.docs = (p.docs || []).concat([{ id, name: (f.name || slot).slice(0, 160), mime: f.type || '', size: f.size, path, at: new Date().toISOString(), by: (ME && ME.name) || '' }]); n++;
    } catch (er) { toast(y2UpErr(er, f)); }
  }
  y2SlotRedraw(p, slot);
  if (n) toast(n === 1 ? S.n + ': הועלה' : n + ' קבצים הועלו ל' + S.n);
}

// ---------------------------------------------------------------- events
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.y2slot) { const fs = [...(t.files || [])]; t.value = ''; if (fs.length) y2SlotUp(t.dataset.id, t.dataset.y2slot, fs); return; }
  // the deal type shows / hides its section right away (nothing typed is lost)
  if (t.matches && t.matches('[data-y2form] [data-f="kind"]')) { const f = t.closest('[data-y2form]'), sp = f && f.querySelector('[data-y2spec]'); if (sp) sp.querySelectorAll('[data-y2kind]').forEach((x) => { x.hidden = x.dataset.y2kind !== t.value; }); const p = f && y2P(f.dataset.y2form); if (p) document.querySelectorAll(`[data-y2miss="${p.id}"]`).forEach((el) => { el.outerHTML = y2MissBox(p, 1, t.value); }); return; }
  if (t.matches && t.matches('[data-sp="div.units"]')) { const u = t.closest('[data-y2spec]').querySelector('[data-y2u3]'); if (u) u.hidden = t.value !== '3'; return; }
}, true);
// status / match gates on the screen (the server enforces the same, 0199)
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.y2s === 'pstatus') {
    const p = y2P(t.dataset.id); if (!p) return;
    if (['ready', 'tour', 'nego', 'draft', 'signed'].includes(t.value) && ['new', 'docs'].includes(p.status)) {
      const m = y2Missing(p), to = y2Lab(Y2_PST, t.value); if (m.length) { e.stopImmediatePropagation(); t.value = p.status; toast('אי אפשר להעביר ל"' + to + '" עדיין. חסר: ' + m.map((x) => x[0]).join(', ')); } }
    return;
  }
  if (t.dataset.y2s === 'mstatus') {
    const p = y2P(t.dataset.p), mt = p && y2Ms({ prop: p.id, lead: t.dataset.l })[0], old = mt ? mt.status : 'suggested';
    if (p && ['sent', 'tour', 'nego', 'won'].includes(t.value) && ['suggested', 'rejected'].includes(old)) {
      const m = y2Missing(p); if (m.length) { e.stopImmediatePropagation(); t.value = old; toast('אי אפשר לשלוח את הנכס ללקוח עדיין. חסר: ' + m.map((x) => x[0]).join(', ')); } }
  }
}, true);
document.addEventListener('input', (e) => {
  const t = e.target; if (!t || !t.closest) return;
  const sp = t.closest('[data-y2spec]'); if (!sp) { const f = t.closest('[data-y2form]'); if (f && f.dataset.y2form !== 'new' && f.dataset.y2form !== 'field') f.setAttribute('data-y2dirty', '1'); return; }
  const f = t.closest('[data-y2form]'); if (f) f.setAttribute('data-y2dirty', '1');
  const lb = t.closest('label'); if (lb) lb.classList.remove('y2-miss-f'); t.classList.remove('y2-bad');
  // any change in the pinui section moves "תאריך עדכון אחרון" to today (unless it was set by hand)
  const pbSec = t.closest('[data-y2kind="pb"]'), upd = pbSec && pbSec.querySelector('[data-sp="pb.updated"]');
  if (upd && t !== upd && !upd.dataset.hand) upd.value = TODAY_ISO;
  if (t === upd) upd.dataset.hand = '1';
}, true);
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-y2sp],[data-y2sdel]'); if (!b) return;
  if (b.dataset.y2sp === 'add') { const L = b.closest('[data-sprows]').querySelector('.y2-rows-l'); L.insertAdjacentHTML('beforeend', y2RowHtml(b.dataset.k, {})); const i = L.lastElementChild.querySelector('input'); i && i.focus(); const f = b.closest('[data-y2form]'); f && f.setAttribute('data-y2dirty', '1'); return; }
  if (b.dataset.y2sp === 'rm') { const R = b.closest('[data-sprow]'), L = R.parentElement; const f = b.closest('[data-y2form]'); f && f.setAttribute('data-y2dirty', '1');
    if (L.children.length > 1) R.remove(); else R.querySelectorAll('input').forEach((i) => { i.value = ''; }); return; }
  if (b.dataset.y2sdel) {
    if (!confirm('למחוק את הקובץ?')) return;
    const p = y2P(b.dataset.id); b.disabled = true;
    try { await __LIVE.y2Rpc('y2_doc_del', { p_id: b.dataset.y2sdel }); try { await __LIVE.y2DocRemove(b.dataset.p); } catch (_) {}
      if (p) { const d = p.docs.find((x) => x.id === b.dataset.y2sdel), slot = d ? (y2Slot(d) || 'media') : 'media'; p.docs = p.docs.filter((x) => x.id !== b.dataset.y2sdel); y2SlotRedraw(p, slot); }
      toast('הקובץ נמחק'); } catch (er) { b.disabled = false; y2Err(er); }
  }
});
// the docs tab: say which slot a file belongs to
function y2SlotChip(d) { const s = y2Slot(d); return s && Y2_SLOT[s] ? `<span class="chip">${esc(Y2_SLOT[s].n)}</span>` : ''; }
