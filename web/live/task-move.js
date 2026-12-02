/* שינוי תאריך למשימה קיימת (Orel 2026-11-26: "המשימות לא עוברות לשבוע הבא - של תמרה").
   A task's date could only be set when it was added; a late task could only be marked done and opened again.
   Now the date chip of an open task (client card and tasks screen) is a button: it opens a date + hour next to it,
   "שמירה" moves the task (t.at, t.d) and leaves a note on the client. Only that task moves (a copy for
   someone else, t.grp, keeps its own date). The open editor survives the 30 s redraw (TKM_ + tkDraft). */
var TKM_ = null;   // {l: lead id, t: task id} of the open editor
function tkMvOpen(lid, tid) { return !!(TKM_ && TKM_.l === lid && TKM_.t === tid); }
// the chip (or, when open, the editor) for task t of lead lid; cls = the chip's classes
function tkMvChip(lid, t, cls) {
  if (!t) return '';
  if (t.main || t.id === 'main' || t.done) return `<span class="${cls}">${tkWhen(t)}</span>`;
  if (!tkMvOpen(lid, t.id)) return `<button type="button" class="${cls} tk-mv" data-x="tkmv" data-id="${esc(lid)}" data-t="${esc(t.id)}" title="שינוי תאריך" aria-label="שינוי תאריך המשימה">${tkWhen(t)} ✎</button>`;
  const k = 'mv-' + lid + '-' + t.id, dr = tkDraft()[k] || {}, d0 = (t.at && String(t.at).slice(0, 10)) || TODAY_ISO;
  const date = dr.date || (d0 < TODAY_ISO ? TODAY_ISO : d0), time = dr.time != null ? dr.time : (tkT(t) || '10:00');
  return `<span class="tk-mvf"><input type="date" id="nt-date-${k}" class="sel" min="${TODAY_ISO}" value="${date}" aria-label="תאריך חדש"><input type="time" id="nt-time-${k}" class="sel" step="300" value="${time}" aria-label="שעה חדשה"><button type="button" class="btn sm dark" data-x="tkmvok" data-id="${esc(lid)}" data-t="${esc(t.id)}">שמירה</button><button type="button" class="btn sm glass" data-x="tkmvx">ביטול</button></span>`;
}
function tkMvRedraw(lid) { render(); const dw = document.getElementById('drawer'); if (dw && dw.classList.contains('open') && typeof openLead === 'function') openLead(lid); }
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('[data-x="tkmv"],[data-x="tkmvok"],[data-x="tkmvx"]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const x = b.dataset.x, lid = b.dataset.id, tid = b.dataset.t;
  if (x === 'tkmvx') { const o = TKM_; TKM_ = null; if (o) tkDraftClear('mv-' + o.l + '-' + o.t); tkMvRedraw(o ? o.l : null); return; }
  if (x === 'tkmv') { TKM_ = { l: lid, t: tid }; tkMvRedraw(lid); return; }
  const l = S.leads.find((q) => q.id === lid), t = l && (l.tasks || []).find((q) => q && q.id === tid);
  if (!t) { TKM_ = null; toast('המשימה לא נמצאה'); return; }
  const r = tkRead('mv-' + lid + '-' + tid); if (!r) return;
  const was = tkWhen(t);
  t.at = r.at; t.d = r.d;
  l.notes = l.notes || [];
  l.notes.push({ t: 'עכשיו', x: `משימה הועברה: ${t.text} (${was} ← ${tkWhen(t)})`, at: new Date().toISOString() });
  tkDraftClear('mv-' + lid + '-' + tid); TKM_ = null; tkDirty();
  save(); tkMvRedraw(lid);
  toast('המשימה הועברה ל' + tkWhen(t));
}, true);
