// ---- live: העלאת קבצים ללקוח בסקירה (Orel 2026-11-30, 0174). Appended by build-live.mjs: var/function only.
// "תדאג שאפשר לעלות תמונה לסקירה ב2 אופציות - גם העלאת קבצים וגם בגרירה" (he typed סגירה, meant סקירה).
// Client card > סקירה > notes card, under "קבצים מפיירברי": box "קבצים שהועלו". Two ways in: a click opens the file picker
// (on a phone: camera / gallery), or drag files from the computer onto the box. Images, PDF, Word, Excel; 25 MB each.
// Files go to the PRIVATE bucket lead-files; previews are downloaded with the user's own login (blob:, CSP has no remote img-src).
// state through a function: live/*.js run after the first render, a top-level var would still be undefined then
var DPHS = null;
function dphS() { if (!DPHS) DPHS = { d: {}, busy: {}, up: {}, url: {}, open: {} }; return DPHS; }
var DPH_DOC = 'application/vnd.openxmlformats-officedocument.';
function dphTypes() { return ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf', 'application/msword', DPH_DOC + 'wordprocessingml.document', 'application/vnd.ms-excel', DPH_DOC + 'spreadsheetml.sheet']; }
function dphOk() { return typeof __LIVE !== 'undefined' && !!__LIVE.dphList; }
function dphKey(o) { return o.alert != null ? 'a' + o.alert : 'l' + o.lead; }
function dphMime(f) {
  const t = String(f.type || '').toLowerCase(), ext = String(f.name || '').toLowerCase().split('.').pop();
  if (t === 'image/jpg') return 'image/jpeg';
  if (dphTypes().includes(t)) return t;
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', pdf: 'application/pdf', doc: 'application/msword', docx: DPH_DOC + 'wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: DPH_DOC + 'spreadsheetml.sheet' }[ext] || '';
}
function dphShowsImg(m) { return /^image\/(jpeg|png|webp|gif)$/.test(m); }
function dphLoad(k, o, force) {
  if (!dphOk() || dphS().busy[k] || (dphS().d[k] && !force)) return;
  dphS().busy[k] = true;
  __LIVE.dphList(o.lead || null, o.alert != null ? o.alert : null)
    .then((r) => { dphS().d[k] = r || { items: [] }; }, () => { dphS().d[k] = { items: [], err: 1 }; })
    .finally(() => { dphS().busy[k] = false; dphPaint(k); });
}
function dphThumbs(items) {
  items.forEach((x) => {
    if (!dphShowsImg(x.m) || dphS().url[x.p]) return;
    dphS().url[x.p] = 'loading';
    __LIVE.dphBlob(x.p).then((b) => { dphS().url[x.p] = URL.createObjectURL(b); document.querySelectorAll(`img[data-dphp="${CSS.escape(x.p)}"]`).forEach((im) => { im.src = dphS().url[x.p]; im.hidden = false; }); }, () => { dphS().url[x.p] = 'err'; });
  });
}
function dphInner(k) {
  const D = dphS().d[k], up = dphS().up[k];
  if (!D) return '';
  if (!D.can) return '';
  const items = D.items || [];
  const tiles = items.map((x) => {
    const img = dphShowsImg(x.m), u = dphS().url[x.p];
    return `<div class="dph-t"><button type="button" class="dph-open" data-dph="open" data-p="${esc(x.p)}" data-n="${esc(x.n)}" title="${esc(x.n)}">
        ${img ? `<img alt="" data-dphp="${esc(x.p)}"${u && u !== 'loading' && u !== 'err' ? ` src="${u}"` : ' hidden'}>` : ''}<span class="dph-ic">${x.m === 'application/pdf' ? '📄' : /sheet|excel/.test(x.m) ? '📊' : /word/.test(x.m) ? '📝' : '🖼️'}</span></button>
      <small><span class="dph-n" title="${esc(x.n)}">${esc(x.n)}</span><span>${x.by ? esc(x.by) : ''}${x.at ? `${x.by ? ' · ' : ''}${esc(new Date(x.at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }))}` : ''}</span></small>
      ${x.mine || isMgr() ? `<button type="button" class="dph-x" data-dph="del" data-id="${esc(x.id)}" data-k="${esc(k)}" aria-label="הסרת ${esc(x.n)}" title="הסרה">×</button>` : ''}</div>`;
  }).join('');
  return `<div class="dph-h"><b>📤 קבצים שהועלו</b>${items.length ? `<span class="chip">${items.length}</span>` : ''}</div>
    ${tiles ? `<div class="dph-g">${tiles}</div>` : ''}
    <div class="dph-drop${up ? ' busy' : ''}" tabindex="0" role="button" aria-label="העלאת קובץ ללקוח: בחירת קובץ או גרירה" data-dph="pick" data-dphk="${esc(k)}">
      ${up ? `<b>מעלה ${up.done + 1} מתוך ${up.n}…</b>` : `<b>${ic('upload', 18)} גררו לכאן קבצים או <u>בחרו קובץ</u></b><small>תמונה, PDF, Word או Excel · עד 25MB · אפשר כמה ביחד</small>`}
    </div>`;
}
function dphPaint(k) {
  const D = dphS().d[k];
  document.querySelectorAll(`.dph[data-dphbox="${CSS.escape(k)}"]`).forEach((c) => {
    const h = dphInner(k); c.innerHTML = h; c.hidden = !h; });
  if (D && D.items) dphThumbs(D.items);
}
// o = { lead }: client card, סקירה tab
function dphBox(o) {
  if (!dphOk() || !o || (o.lead == null && o.alert == null)) return '';
  const k = dphKey(o); dphLoad(k, o);
  const D = dphS().d[k]; if (D && D.items) setTimeout(() => dphThumbs(D.items), 0);
  const h = dphInner(k);
  return `<div class="dph" data-dphbox="${esc(k)}"${h ? '' : ' hidden'}>${h}</div>`;
}
function dphErr(e) {
  const m = String((e && e.message) || e || '');
  return /forbidden|42501|row-level|security|Unauthorized|403/i.test(m) ? 'אין הרשאה להעלות כאן' : /too_big|exceeded|size/i.test(m) ? 'הקובץ גדול מ-25MB' : /bad_type|mime/i.test(m) ? 'סוג קובץ לא נתמך' : /rate/.test(m) ? 'יותר מדי העלאות בשעה האחרונה' : /fetch|network/i.test(m) ? 'אין חיבור לשרת. נסו שוב.' : 'ההעלאה נכשלה: ' + m.slice(0, 80);
}
async function dphUpload(k, files) {
  const D = dphS().d[k];
  if (!D || !D.can || !D.lead) { toast('רגע, עוד טוען…'); return; }
  if (dphS().up[k]) return;
  const ok = [], bad = [];
  [...(files || [])].forEach((f) => { const m = dphMime(f); if (!m) bad.push(f.name + ' (סוג קובץ לא נתמך)'); else if (f.size > 26214400) bad.push(f.name + ' (מעל 25MB)'); else if (f.size > 0) ok.push([f, m]); });
  if (bad.length) toast('לא הועלו: ' + bad.join(', '));
  if (!ok.length) return;
  dphS().up[k] = { n: ok.length, done: 0 }; dphPaint(k);
  let n = 0;
  for (const [f, m] of ok) {
    try {
      const s = await __LIVE.dphSlot(D.lead, f.name, m, f.size);
      await __LIVE.dphPut(s.path, f, m);
      await __LIVE.dphDone(s.id);
      n++;
    } catch (er) { toast(dphErr(er)); }
    dphS().up[k].done++; dphPaint(k);
  }
  delete dphS().up[k];
  if (n) toast(n === 1 ? 'הקובץ נשמר ✓' : `${n} קבצים נשמרו ✓`);
  // the same client may be open in both places (card + collections): reload every key of this client
  Object.keys(dphS().d).forEach((kk) => { if (kk === k || (dphS().d[kk] && dphS().d[kk].lead === D.lead)) { dphLoad(kk, kk[0] === 'a' ? { alert: +kk.slice(1) } : { lead: kk.slice(1) }, true); } });
}
// way 1: the file picker. One input that lives outside the screen (the card / list re-render every few seconds, and a
// re-render while the picker is open would detach an input inside the box and its "change" would be lost).
function dphPicker() {
  let i = document.getElementById('dphFile');
  if (!i) {
    i = document.createElement('input'); i.type = 'file'; i.id = 'dphFile'; i.multiple = true; i.hidden = true;
    i.accept = 'image/*,.heic,.heif,.pdf,.doc,.docx,.xls,.xlsx';
    i.addEventListener('change', () => { const fs = [...(i.files || [])], k = i.dataset.k; i.value = ''; if (k && fs.length) dphUpload(k, fs); });
    document.body.appendChild(i);
  }
  return i;
}
function dphPick(k) { if (dphS().up[k]) return; const i = dphPicker(); i.dataset.k = k; i.click(); }
// way 2: drag files from the computer onto the box
var dphOver = null;
function dphHasFile(e) { return !!(e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files')); }
function dphZone(e) { return e.target && e.target.closest ? e.target.closest('.dph') : null; }
document.addEventListener('dragover', (e) => {
  if (!dphHasFile(e)) return; const z = dphZone(e); if (!z) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  const d = z.querySelector('.dph-drop'); if (d && dphOver !== d) { if (dphOver) dphOver.classList.remove('over'); dphOver = d; d.classList.add('over'); }
});
document.addEventListener('dragleave', (e) => { if (dphOver && !(dphOver.closest('.dph') || dphOver).contains(e.relatedTarget)) { dphOver.classList.remove('over'); dphOver = null; } });
document.addEventListener('drop', (e) => {
  if (!dphHasFile(e)) return; const z = dphZone(e); if (!z) return;
  e.preventDefault(); if (dphOver) { dphOver.classList.remove('over'); dphOver = null; }
  const d = z.querySelector('.dph-drop'); if (!d || dphS().up[d.dataset.dphk]) return;
  dphUpload(d.dataset.dphk, e.dataTransfer.files);
});
// keyboard: Enter / Space on the box opens the picker
document.addEventListener('keydown', (e) => {
  const d = e.target && e.target.closest && e.target.closest('.dph-drop'); if (!d || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault(); dphPick(d.dataset.dphk);
});
document.addEventListener('click', async (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-dph]'); if (!b) return;
  const a = b.dataset.dph;
  if (a === 'pick') { dphPick(b.dataset.dphk); return; }
  if (a === 'open') {
    e.preventDefault(); const w = window.open('', '_blank');
    try { const u = dphS().url[b.dataset.p] && !/^(loading|err)$/.test(dphS().url[b.dataset.p]) ? dphS().url[b.dataset.p] : URL.createObjectURL(await __LIVE.dphBlob(b.dataset.p)); if (w) w.location = u; else location.href = u; }
    catch (er) { if (w) w.close(); toast('לא הצלחתי לפתוח את הקובץ'); }
    return;
  }
  if (a === 'del') {
    if (!confirm('להסיר את הקובץ מהכרטיס? (נשמר ביומן)')) return;
    try { await __LIVE.dphDel(b.dataset.id); toast('הוסר'); const k = b.dataset.k, D = dphS().d[k]; Object.keys(dphS().d).forEach((kk) => { if (kk === k || (D && dphS().d[kk] && dphS().d[kk].lead === D.lead)) dphLoad(kk, kk[0] === 'a' ? { alert: +kk.slice(1) } : { lead: kk.slice(1) }, true); }); }
    catch (er) { toast(dphErr(er)); }
  }
});
