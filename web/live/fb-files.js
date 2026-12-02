// ---- live: קבצים מפיירברי בכרטיס לקוח (Orel 2026-11-30, 0171 + edge fn fb-files). Appended by build-live.mjs: var/function only.
// "תמשוך קבצים מהפיירברי - רק ללקוחות של שניר. שים אותם בסקירה בהערות אופציה להוריד את הקבצים שלו".
// In the client card, סקירה tab, inside the notes card: "קבצים מפיירברי" with one download button per file.
// The files sit in the PRIVATE bucket fb-files; a click makes a 60-second signed link with the user's own login.
// Shown to whoever may open the card (0157), never to Mark / Nona (0165 limited roles: the RPC answers an empty list).
var FBF = { lists: {}, loading: {} };
function fbfOk() { return typeof __LIVE !== 'undefined' && !!__LIVE.fbFiles; }
function fbfSize(b) { b = +b || 0; return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function fbfWhen(t) { try { return new Date(t).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }); } catch (_) { return ''; } }
function fbfIcon(t) { t = String(t || '').toLowerCase(); return t === 'pdf' ? '📄' : ['jpg', 'jpeg', 'png', 'heic', 'jfif', 'webp', 'gif'].includes(t) ? '🖼️' : ['mp4', 'mov'].includes(t) ? '🎬' : ['xlsx', 'xls', 'csv'].includes(t) ? '📊' : '📎'; }
function fbfInner(id) {
  const L = FBF.lists[id] || [];
  if (!L.length) return '';
  return `<div class="fbf-h"><b>📎 קבצים מפיירברי</b><span class="chip">${L.length}</span></div>
   <div class="fbf-l">${L.map((f) => `<div class="fbf-i"><span class="fbf-ic">${fbfIcon(f.t)}</span><span class="fbf-n" title="${esc(f.n)}">${esc(f.n)}</span><small>${f.at ? esc(fbfWhen(f.at)) + ' · ' : ''}<bdi dir="ltr">${fbfSize(f.b)}</bdi></small><button type="button" class="btn sm glass" data-fbf="dl" data-p="${esc(f.p)}" data-n="${esc(f.n)}">הורדה</button></div>`).join('')}</div>`;
}
function fbfBox(l) {
  if (!fbfOk() || !l) return '';
  fbfLoad(l.id);
  const inner = fbfInner(l.id);
  return `<div class="fbf" data-id="${esc(l.id)}"${inner ? '' : ' hidden'}>${inner}</div>`;
}
function fbfLoad(id) {
  if (!fbfOk() || FBF.loading[id] || FBF.lists[id]) return;
  FBF.loading[id] = true;
  __LIVE.fbFiles(id).then((r) => { FBF.lists[id] = Array.isArray(r) ? r : []; }, () => { FBF.lists[id] = []; })
    .finally(() => { FBF.loading[id] = false;
      document.querySelectorAll(`.fbf[data-id="${CSS.escape(id)}"]`).forEach((c) => { const h = fbfInner(id); c.innerHTML = h; c.hidden = !h; }); });
}
document.addEventListener('click', async (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-fbf="dl"]');
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  try { const u = await __LIVE.fbFileUrl(b.dataset.p, b.dataset.n); const a = document.createElement('a'); a.href = u; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  catch (er) { if (typeof toast === 'function') toast('לא הצלחתי להוריד את הקובץ'); }
  finally { b.disabled = false; }
});
