/* בלי "צעד הבא" (Orel 2026-11-24: "לגבי משימה צעד הבא - בוא נבטל את זה. וניתן להם לקבוע משימות בעצם זה יותר נקי").
   The demo showed every lead's l.next as its main task ("הצעד הבא" / "פעולה הבאה"), mostly written by the statuses
   and the automations. The screens now show only real tasks (l.tasks), which the team sets with a date and hour.
   l.next stays in the data (stages, the calendar and the automations still read it), it is just not a task any more.
   A client request that only an automation wrote there becomes a task (live.js nxToTask, and the database: 0090). */
// the lead's nearest open task: day, then hour (a task with no hour = start of the day); null = none
function nxT(l) {
  let best = null, bd = 0, bt = '';
  (l && l.tasks || []).forEach((t) => {
    if (!t || t.done) return;
    const d = tkD(t), h = tkT(t);
    if (!best || d < bd || (d === bd && h < bt)) { best = t; bd = d; bt = h; }
  });
  return best;
}
// the leads table's "משימה הבאה" cell
function nxCell(l) {
  const t = nxT(l); if (!t) return '<span style="color:var(--ink-3)">אין משימה</span>';
  const d = tkD(t);
  return `<span class="chip ${tkLate(t) ? 'late' : d === 0 ? 'warm' : ''}">${tkWhen(t)}</span> ${esc(t.text)}${typeof tkOwnName === 'function' && tkOwnName(l, t) ? ` <small style="color:var(--ink-3)">· ${esc(tkOwnName(l, t))}</small>` : ''}`;
}
// the pipeline card's line: only a task for today or late
function nxMeta(l) {
  const t = nxT(l); if (!t || tkD(t) > 0) return '';
  return `<div class="t-meta"><span class="chip ${tkLate(t) ? 'late' : 'warm'}">${tkWhen(t)}</span>${esc(t.text)}</div>`;
}
