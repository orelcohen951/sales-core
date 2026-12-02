// ---- live: copy buttons in the client card (Orel 2026-11-30: "כפתור העתק ליד הטלפון ופרטי הלקוח, לכל הפרטים שלו")
//  - a small copy icon next to the phone in the header and next to each detail in "פרטי הלקוח" (phone, ID, email, ...)
//  - one "העתקת פרטים" button in the header that copies all the client's filled details as one text (name, phones, email, ...)
// Read only: nothing is saved, nothing is sent. Works on the phone too (clipboard API, with a fallback for older iPhones).
var CCP_F = [['idn', 'ת.ז'], ['email', 'מייל'], ['address', 'כתובת'], ['family', 'מצב משפחתי'], ['job', 'עיסוק'], ['birth', 'תאריך לידה']];
function ccpBtn(attrs, title) { return `<button type="button" class="ccp" ${attrs} title="${title}" aria-label="${title}">${ic('copy', 14)}</button>`; }
function ccpPhones(l) { const p = l.p || {}; return [l.phone, l.phone2, p.phone2].map((x) => String(x || '').trim()).filter((x, i, a) => x && a.indexOf(x) === i); }
function ccpDate(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : v; }
// all filled details of the client; the inputs on screen win (a value typed a moment ago is copied as typed)
function ccpAll(l) {
  const p = l.p || {}, ph = ccpPhones(l), rows = [['שם', l.name]];
  ph.forEach((x, i) => rows.push([i ? 'טלפון נוסף' : 'טלפון', x]));
  for (const [k, lab] of CCP_F) {
    const inp = document.querySelector(`input[data-pf="${k}"][data-id="${l.id}"]`);
    const v = String((inp ? inp.value : p[k]) || '').trim();
    if (v) rows.push([lab, k === 'birth' ? ccpDate(v) : v]);
  }
  return rows.filter((r) => String(r[1] || '').trim()).map(([k, v]) => `${k}: ${String(v).trim()}`).join('\n');
}
function ccpWrite(txt) {
  const old = () => new Promise((ok, no) => {
    const ta = document.createElement('textarea');
    ta.value = txt; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.append(ta); ta.focus(); ta.select(); try { ta.setSelectionRange(0, txt.length); } catch (_) {}
    let r = false; try { r = document.execCommand('copy'); } catch (_) {}
    ta.remove(); r ? ok() : no();
  });
  try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(txt).catch(old); } catch (_) {}
  return old();
}
function ccpDone(b, ok, msg) {
  toast(ok ? msg : 'ההעתקה לא הצליחה. אפשר לסמן ולהעתיק ידנית');
  if (!ok || !b) return;
  b.classList.add('ok'); clearTimeout(b._ccp); b._ccp = setTimeout(() => b.classList.remove('ok'), 1400);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ccp]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const l = S.leads.find((x) => x.id === b.dataset.id); if (!l) return;
  const k = b.dataset.ccp;
  let txt = '', msg = '';
  if (k === 'all') { txt = ccpAll(l); msg = 'כל הפרטים של ' + first(l.name) + ' הועתקו'; }
  else if (k === 'phone') { txt = b.dataset.v || ''; msg = 'הטלפון הועתק'; }
  else {
    const f = CCP_F.find((x) => x[0] === k); if (!f) return;
    const inp = document.querySelector(`input[data-pf="${k}"][data-id="${l.id}"]`);
    txt = String((inp ? inp.value : (l.p || {})[k]) || '').trim(); if (k === 'birth') txt = ccpDate(txt);
    msg = f[1] + ' הועתק';
  }
  if (!txt) { toast('אין מה להעתיק, השדה ריק'); return; }
  ccpWrite(txt).then(() => ccpDone(b, true, msg), () => ccpDone(b, false));
}, true);
// pieces used by client-card.js
function ccpHeadPhone(l) { return ccpPhones(l).slice(0, 1).map((x) => ccpBtn(`data-ccp="phone" data-id="${esc(l.id)}" data-v="${esc(x)}"`, 'העתקת הטלפון')).join(''); }
function ccpAllBtn(l) { return `<button type="button" class="cc-a" data-ccp="all" data-id="${esc(l.id)}" title="מעתיק שם, טלפון, מייל, ת.ז, כתובת ושאר הפרטים">${ic('copy', 18)}<span>העתקת פרטים</span></button>`; }
function ccpIn(l, k, lab, type, ph) { return `<div class="ccp-w">${pfIn(l, k, lab, type, ph)}${ccpBtn(`data-ccp="${k}" data-id="${esc(l.id)}"`, 'העתקת ' + lab)}</div>`; }
function ccpPhoneRows(l) {
  return ccpPhones(l).map((x, i) => `<div><small>${i ? 'טלפון נוסף' : 'טלפון'}</small><b class="ccp-v"><span dir="ltr">${esc(x)}</span>${ccpBtn(`data-ccp="phone" data-id="${esc(l.id)}" data-v="${esc(x)}"`, 'העתקת הטלפון')}</b></div>`).join('') || '<div><small>טלפון</small><b>—</b></div>';
}
