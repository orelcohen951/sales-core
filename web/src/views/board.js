// Pipeline board: one column per stage, drag a card to move it (same rules as the card: lost reason, required fields).
import { h, clear, toast, errMsg } from '../ui.js';
import { app, can, me, openStages, person, personName, go } from '../app.js';
import { changeStage } from './card.js';

let scope = null, showClosed = false;
const daysIn = d => { const n = Math.floor((Date.now() - new Date(d)) / 864e5); return n < 1 ? 'נכנס לשלב היום' : n === 1 ? 'יום אחד בשלב' : `${n} ימים בשלב`; };

export async function boardView(view) {
  if (scope === null) scope = can('see_all') ? 'all' : 'mine';
  const rows = await app.api.listLeads({ mine: scope === 'mine', me: me().user_id, limit: 1000 });
  const stages = openStages().filter(s => showClosed || s.kind === 'open');
  const byStage = Object.fromEntries(stages.map(s => [s.key, []]));
  rows.forEach(r => byStage[r.stage]?.push(r));

  const card = r => h('div', { class: 'bcard', draggable: 'true', tabindex: 0, dataset: { id: r.id },
    ondragstart: e => { e.dataTransfer.setData('text/plain', r.id); e.dataTransfer.effectAllowed = 'move'; },
    onclick: () => go('#/lead/' + r.id), onkeydown: e => { if (e.key === 'Enter') go('#/lead/' + r.id); } },
    h('b', null, r.full_name), h('small', null, h('span', { class: 'dot', style: { background: person(r.owner_id)?.color || '#ccc' } }), personName(r.owner_id)),
    r.next_step ? h('small', { class: 'muted' }, r.next_step) : null, h('small', { class: 'muted' }, daysIn(r.stage_changed_at)));

  const cols = stages.map(s => {
    const list = h('div', { class: 'bcol-body' }, byStage[s.key].slice(0, 150).map(card));
    return h('section', { class: 'bcol', style: { '--c': s.color },
      ondragover: e => { e.preventDefault(); e.currentTarget.classList.add('over'); },
      ondragleave: e => e.currentTarget.classList.remove('over'),
      ondrop: async e => {
        e.preventDefault(); e.currentTarget.classList.remove('over');
        const lead = rows.find(x => x.id === e.dataTransfer.getData('text/plain'));
        if (!lead || lead.stage === s.key) return;
        const moved = await changeStage(lead, s.key, async (patch, msg) => {
          try { Object.assign(lead, await app.api.updateLead(lead.id, patch)); toast(msg); return true; } catch (er) { toast(errMsg(er), 'err'); return false; }
        });
        if (moved) boardView(view);
      } },
      h('header', null, h('span', null, s.label), h('span', { class: 'n' }, byStage[s.key].length)), list);
  });
  clear(view, h('div', { class: 'page-head' }, h('h1', null, 'לוח שלבים'),
    can('see_all') ? h('div', { class: 'seg' }, ['mine', 'all'].map(k => h('button', { class: scope === k ? 'on' : '', onclick: () => { scope = k; boardView(view); } }, k === 'mine' ? 'שלי' : 'כולם'))) : null,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: showClosed, onchange: e => { showClosed = e.target.checked; boardView(view); } }), 'להציג גם סגורים')),
    h('p', { class: 'hint' }, 'גוררים כרטיס לעמודה אחרת כדי להעביר שלב.'),
    h('div', { class: 'board' }, cols));
}
