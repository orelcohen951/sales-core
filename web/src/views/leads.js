// Leads list: mine / everyone, new leads by month, filters, custom columns. Plus the "new lead" dialog.
import { h, clear, chip, select, field, input, modal, toast, fmtDate, monthKey, timeAgo } from '../ui.js';
import { app, can, me, stage, person, personName, sourceLabel, openStages, activeFields, go } from '../app.js';
import { customInput, displayValue } from './fields.js';

const state = { scope: null, month: '', stage: '', source: '', owner: '', q: '' };

export async function leadsView(view) {
  if (state.scope === null) state.scope = can('see_all') ? 'all' : 'mine';
  const cols = activeFields().filter(f => f.show_in_list);
  const body = h('div', { class: 'list-wrap' });
  const months = [];
  for (let i = 0; i < 12; i++) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(monthKey(d)); }

  const bar = h('div', { class: 'filters' },
    can('see_all') ? h('div', { class: 'seg' },
      ['mine', 'all'].map(k => h('button', { class: state.scope === k ? 'on' : '', onclick: () => { state.scope = k; leadsView(view); } }, k === 'mine' ? 'שלי' : 'כולם'))) : null,
    select([['', 'כל התקופות'], ...months.map(m => [m, 'לידים חדשים ' + m.split('-').reverse().join('/')])], state.month,
      { 'aria-label': 'חודש', onchange: e => { state.month = e.target.value; leadsView(view); } }),
    select([['', 'כל השלבים'], ...openStages().map(s => [s.key, s.label])], state.stage, { 'aria-label': 'שלב', onchange: e => { state.stage = e.target.value; leadsView(view); } }),
    select([['', 'כל המקורות'], ...app.cfg.sources.map(s => [s.key, s.label])], state.source, { 'aria-label': 'מקור', onchange: e => { state.source = e.target.value; leadsView(view); } }),
    can('see_all') ? select([['', 'כל העובדים'], ...app.cfg.people.filter(p => p.active).map(p => [p.id, p.full_name])], state.owner,
      { 'aria-label': 'עובד', onchange: e => { state.owner = e.target.value; leadsView(view); } }) : null,
    h('input', { type: 'search', placeholder: 'סינון ברשימה…', value: state.q, 'aria-label': 'סינון', oninput: e => { state.q = e.target.value; paint(); } }));

  clear(view, h('div', { class: 'page-head' }, h('h1', null, 'לקוחות'), h('span', { class: 'count' })), bar, body);

  let from, to;
  if (state.month) { const [y, m] = state.month.split('-').map(Number); from = new Date(Date.UTC(y, m - 1, 1)).toISOString(); to = new Date(Date.UTC(y, m, 1)).toISOString(); }
  const rows = await app.api.listLeads({ stage: state.stage, source: state.source, owner: state.owner, from, to, mine: state.scope === 'mine', me: me().user_id });

  function paint() {
    const q = state.q.trim();
    const shown = q ? rows.filter(r => r.full_name.includes(q) || (r.phone || '').includes(q.replace(/\D/g, '') || '¤')) : rows;
    view.querySelector('.count').textContent = `${shown.length} לקוחות`;
    if (!shown.length) { clear(body, h('div', { class: 'empty' }, 'אין לקוחות להצגה', h('button', { class: 'btn primary', onclick: () => newLeadDialog() }, '+ ליד חדש'))); return; }
    const sla = r => { const s = stage(r.stage); return s?.max_days && (Date.now() - new Date(r.stage_changed_at)) / 864e5 > s.max_days; };
    clear(body, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, 'שם'), h('th', null, 'טלפון'), h('th', null, 'שלב'), h('th', null, 'אחראי'), h('th', { class: 'hide-sm' }, 'מקור'),
        cols.map(f => h('th', { class: 'hide-sm' }, f.label)), h('th', { class: 'hide-sm' }, 'צעד הבא'), h('th', null, 'נכנס'))),
      h('tbody', null, shown.map(r => h('tr', { tabindex: 0, onclick: () => go('#/lead/' + r.id), onkeydown: e => { if (e.key === 'Enter') go('#/lead/' + r.id); } },
        h('td', null, h('b', null, r.full_name)),
        h('td', { dir: 'ltr', class: 'num' }, r.phone || ''),
        h('td', null, chip(stage(r.stage)?.label || r.stage, stage(r.stage)?.color), sla(r) ? h('span', { class: 'late', title: 'עבר את הזמן המקסימלי בשלב' }, '⏱') : null),
        h('td', null, h('span', { class: 'dot', style: { background: person(r.owner_id)?.color || '#ccc' } }), personName(r.owner_id)),
        h('td', { class: 'hide-sm' }, sourceLabel(r.source)),
        cols.map(f => h('td', { class: 'hide-sm' }, displayValue(f, r.custom?.[f.key]))),
        h('td', { class: 'hide-sm' + (r.next_step_at && new Date(r.next_step_at) < new Date() ? ' overdue' : '') }, r.next_step ? `${r.next_step} · ${fmtDate(r.next_step_at)}` : ''),
        h('td', { title: fmtDate(r.created_at) }, timeAgo(r.created_at)))))));
  }
  paint();
}

export async function newLeadDialog(prefill = {}) {
  const v = { full_name: '', phone: '', email: '', source: '', owner_id: '', custom: {}, ...prefill };
  const firstStage = openStages().find(s => s.kind === 'open');
  const startFields = activeFields().filter(f => !f.required_from_stage || f.required_from_stage === firstStage?.key);
  const body = h('div', { class: 'form-grid' },
    field('שם מלא *', input({ value: v.full_name, oninput: e => { v.full_name = e.target.value; } })),
    field('טלפון', input({ type: 'tel', dir: 'ltr', value: v.phone, oninput: e => { v.phone = e.target.value; } })),
    field('מייל', input({ type: 'email', dir: 'ltr', value: v.email, oninput: e => { v.email = e.target.value; } })),
    field('מקור', select([['', '—'], ...app.cfg.sources.filter(s => s.active).map(s => [s.key, s.label])], v.source, { onchange: e => { v.source = e.target.value; } })),
    can('assign') ? field('אחראי', select([['', 'לפי חוקי החלוקה'], ...app.cfg.people.filter(p => p.active).map(p => [p.id, p.full_name])], v.owner_id,
      { onchange: e => { v.owner_id = e.target.value; } })) : null,
    startFields.slice(0, 6).map(f => field(f.label, customInput(f, v.custom[f.key], (k, val) => { v.custom[k] = val; }))));
  const created = await modal('ליד חדש', body, [{ label: 'ביטול' }, { label: 'שמירה', primary: true, run: async () => {
    if (v.full_name.trim().length < 2) throw new Error('חסר שם');
    if (!v.phone && !v.email) throw new Error('צריך טלפון או מייל');
    const custom = Object.fromEntries(Object.entries(v.custom).filter(([, x]) => x !== null && x !== '' && !(Array.isArray(x) && !x.length)));
    return app.api.createLead({ full_name: v.full_name.trim(), phone: v.phone || null, email: v.email || null, source: v.source || null,
      owner_id: v.owner_id || (can('assign') ? null : undefined), custom });
  } }]);
  if (created?.id) { toast('הליד נוצר'); go('#/lead/' + created.id); }
}
