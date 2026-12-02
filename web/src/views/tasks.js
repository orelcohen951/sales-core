// My open tasks, overdue first.
import { h, clear, input, toast, errMsg, fromLocalInput } from '../ui.js';
import { app, me } from '../app.js';
import { taskRow } from './card.js';

export async function tasksView(view) {
  const rows = await app.api.myTasks(me().user_id);
  const late = rows.filter(t => t.due_at && new Date(t.due_at) < new Date());
  const t = input({ placeholder: 'משימה חדשה (לא קשורה ללקוח)…', 'aria-label': 'משימה חדשה' });
  const due = input({ type: 'datetime-local', 'aria-label': 'עד מתי' });
  clear(view, h('div', { class: 'page-head' }, h('h1', null, 'המשימות שלי'), h('span', { class: 'count' }, `${rows.length} פתוחות · ${late.length} באיחור`)),
    h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault(); if (!t.value.trim()) return;
      try { await app.api.addTask({ title: t.value.trim(), assignee_id: me().user_id, due_at: due.value ? fromLocalInput(due.value).toISOString() : null }); tasksView(view); }
      catch (er) { toast(errMsg(er), 'err'); }
    } }, t, due, h('button', { class: 'btn primary' }, 'הוספה')),
    rows.length ? h('ul', { class: 'tasks big' }, rows.map(x => taskRow(x, () => tasksView(view)))) : h('div', { class: 'empty' }, 'אין משימות פתוחות 🎉'));
}
