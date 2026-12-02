// Client card: details, stage, owner, custom fields, timeline, notes, tasks, meetings, deals, messages, delete request.
import { h, clear, chip, select, field, input, modal, toast, errMsg, fmtDT, fmtDate, fmtMoney, timeAgo, toLocalInput, fromLocalInput, confirmBox } from '../ui.js';
import { app, can, me, stage, openStages, person, personName, sourceLabel, lostLabel, activeFields, feature, missingFor, go } from '../app.js';
import { customInput, displayValue, requiredHint } from './fields.js';
import { meetingDialog } from './calendar.js';

export async function cardView(view, id) {
  const data = await app.api.getLead(id);
  if (!data) { clear(view, h('div', { class: 'empty' }, 'הלקוח לא נמצא או שאין לך גישה אליו', h('a', { class: 'btn', href: '#/leads' }, 'חזרה לרשימה'))); return; }
  const { lead } = data;
  const reload = () => cardView(view, id);
  const save = async (patch, msg = 'נשמר') => {
    try { Object.assign(lead, await app.api.updateLead(id, patch)); toast(msg); return true; }
    catch (e) { toast(errMsg(e), 'err'); reload(); return false; }
  };

  // ---- header ----
  const st = stage(lead.stage);
  const head = h('div', { class: 'card-head' },
    h('button', { class: 'icon back', 'aria-label': 'חזרה', onclick: () => history.length > 1 ? history.back() : go('#/leads') }, '→'),
    h('div', { class: 'title' },
      h('h1', { contenteditable: 'true', spellcheck: 'false', 'aria-label': 'שם הלקוח', onblur: e => {
        const n = e.target.textContent.trim(); if (n && n !== lead.full_name) save({ full_name: n }, 'השם עודכן'); else e.target.textContent = lead.full_name;
      }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } }, lead.full_name),
      h('div', { class: 'sub' }, chip(st?.label || lead.stage, st?.color), lead.lost_reason ? h('span', { class: 'muted' }, ' · ' + lostLabel(lead.lost_reason)) : null,
        h('span', { class: 'muted' }, ` · נכנס ${fmtDate(lead.created_at)} · ${sourceLabel(lead.source)}`))),
    h('div', { class: 'actions' },
      lead.phone ? h('a', { class: 'btn', href: 'tel:' + lead.phone }, 'חיוג') : null,
      lead.phone ? h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: 'https://wa.me/' + waNum(lead.phone) }, 'וואטסאפ') : null,
      h('button', { class: 'btn', onclick: () => meetingDialog({ lead_id: id, lead_name: lead.full_name }).then(m => m && reload()) }, 'קביעת פגישה'),
      h('button', { class: 'btn ghost', onclick: () => deleteRequest(lead) }, 'בקשת מחיקה')));

  // ---- stage stepper ----
  const stepper = h('div', { class: 'stepper', role: 'group', 'aria-label': 'שלב' }, openStages().map(s =>
    h('button', { class: 'step' + (s.key === lead.stage ? ' on' : '') + (s.kind !== 'open' ? ' ' + s.kind : ''), style: { '--c': s.color },
      onclick: () => changeStage(lead, s.key, save).then(okd => okd && reload()) }, s.label)));

  // ---- details ----
  const people = app.cfg.people.filter(p => p.active);
  const details = h('section', { class: 'box' }, h('h2', null, 'פרטים'),
    h('div', { class: 'form-grid' },
      field('טלפון', input({ type: 'tel', dir: 'ltr', value: lead.phone || '', onchange: e => save({ phone: e.target.value || null }) })),
      field('מייל', input({ type: 'email', dir: 'ltr', value: lead.email || '', onchange: e => save({ email: e.target.value || null }) })),
      field('מקור', select([['', '—'], ...app.cfg.sources.map(s => [s.key, s.label])], lead.source || '', { onchange: e => save({ source: e.target.value || null }) })),
      field('אחראי', can('assign') ? select([['', 'לא משויך'], ...people.map(p => [p.id, p.full_name])], lead.owner_id || '', { onchange: e => save({ owner_id: e.target.value || null }, 'השיוך עודכן') })
        : h('div', { class: 'ro' }, personName(lead.owner_id))),
      field('מתאם/ת', can('assign') ? select([['', '—'], ...people.map(p => [p.id, p.full_name])], lead.coordinator_id || '', { onchange: e => save({ coordinator_id: e.target.value || null }, 'השיוך עודכן') })
        : h('div', { class: 'ro' }, lead.coordinator_id ? personName(lead.coordinator_id) : '—')),
      field('צעד הבא', input({ value: lead.next_step || '', placeholder: 'מה הדבר הבא שצריך לקרות?', onchange: e => save({ next_step: e.target.value || null }) })),
      field('מתי', input({ type: 'datetime-local', value: lead.next_step_at ? toLocalInput(lead.next_step_at) : '', onchange: e => save({ next_step_at: e.target.value ? fromLocalInput(e.target.value).toISOString() : null }) }))));

  // ---- custom fields by section ----
  const sections = {};
  for (const f of activeFields()) (sections[f.section] ||= []).push(f);
  const missingNow = new Set(missingFor(lead, lead.stage).map(f => f.key));
  const customBoxes = Object.entries(sections).map(([sec, fields]) => h('section', { class: 'box' }, h('h2', null, sec),
    h('div', { class: 'form-grid' }, fields.map(f => field(f.label + (missingNow.has(f.key) ? ' ⚠' : ''),
      customInput(f, lead.custom?.[f.key], (k, v) => save({ custom: { ...lead.custom, [k]: v } })), requiredHint(f))))));

  // ---- right column: tabs ----
  const tabs = [['timeline', 'ציר זמן'], ['tasks', `משימות (${data.tasks.filter(t => !t.done_at).length})`], ['meetings', `פגישות (${data.meetings.length})`]];
  if (feature('deals') && (can('see_finance') || lead.owner_id === me().user_id)) tabs.push(['deals', 'עסקאות']);
  if (feature('whatsapp')) tabs.push(['messages', 'הודעות']);
  const pane = h('div', { class: 'tab-pane' });
  const tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l], i) => h('button', { role: 'tab', class: i ? '' : 'on', onclick: e => {
    tabBar.querySelectorAll('button').forEach(b => b.classList.remove('on')); e.target.classList.add('on'); show(k);
  } }, l)));
  const show = k => ({ timeline, tasks, meetings, deals, messages })[k]();

  function timeline() {
    const noteIn = h('textarea', { rows: 2, placeholder: 'הערה חדשה…', 'aria-label': 'הערה חדשה' });
    const items = [
      ...data.notes.map(n => ({ at: n.created_at, el: h('div', { class: 'tl note' }, h('div', { class: 'tl-h' }, h('b', null, personName(n.author_id)), h('small', null, timeAgo(n.created_at))), h('p', null, n.body)) })),
      ...data.activities.filter(a => a.kind !== 'note').map(a => ({ at: a.created_at, el: h('div', { class: 'tl act' }, h('small', null, `${actText(a)} · ${a.actor_id ? personName(a.actor_id) : 'מערכת'} · ${timeAgo(a.created_at)}`)) })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    clear(pane, h('form', { class: 'note-form', onsubmit: async e => {
      e.preventDefault(); if (!noteIn.value.trim()) return;
      try { await app.api.addNote(id, noteIn.value.trim()); reload(); } catch (er) { toast(errMsg(er), 'err'); }
    } }, noteIn, h('button', { class: 'btn primary' }, 'הוספה')), items.length ? items.map(i => i.el) : h('p', { class: 'muted' }, 'עוד אין פעילות'));
  }
  function tasks() {
    const t = input({ placeholder: 'משימה חדשה…', 'aria-label': 'משימה חדשה' });
    const due = input({ type: 'datetime-local', 'aria-label': 'עד מתי' });
    const who = select(app.cfg.people.filter(p => p.active).map(p => [p.id, p.full_name]), me().user_id, { 'aria-label': 'למי' });
    clear(pane, h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault(); if (!t.value.trim()) return;
      try { await app.api.addTask({ lead_id: id, title: t.value.trim(), assignee_id: who.value, due_at: due.value ? fromLocalInput(due.value).toISOString() : null }); reload(); }
      catch (er) { toast(errMsg(er), 'err'); }
    } }, t, due, who, h('button', { class: 'btn primary' }, 'הוספה')),
    data.tasks.length ? h('ul', { class: 'tasks' }, data.tasks.map(x => taskRow(x, reload))) : h('p', { class: 'muted' }, 'אין משימות'));
  }
  function meetings() {
    clear(pane, h('button', { class: 'btn', onclick: () => meetingDialog({ lead_id: id, lead_name: lead.full_name }).then(m => m && reload()) }, '+ פגישה'),
      data.meetings.length ? h('ul', { class: 'meet-list' }, data.meetings.map(m => h('li', { class: 'st-' + m.status },
        h('b', null, fmtDT(m.starts_at)), ` · ${personName(m.owner_id)} · ${m.location || ''}`, h('span', { class: 'badge' }, meetStatus[m.status]),
        m.status === 'scheduled' ? h('span', { class: 'row-actions' },
          h('button', { class: 'link', onclick: () => app.api.updateMeeting(m.id, { status: 'held' }).then(reload) }, 'התקיימה'),
          h('button', { class: 'link', onclick: () => app.api.updateMeeting(m.id, { status: 'no_show' }).then(reload) }, 'לא הגיע'),
          h('button', { class: 'link', onclick: () => meetingDialog({ meeting: m }).then(x => x && reload()) }, 'הזזה'),
          h('button', { class: 'link danger', onclick: async () => { if (await confirmBox('ביטול פגישה', 'לבטל את הפגישה?', 'ביטול פגישה', true)) app.api.updateMeeting(m.id, { status: 'cancelled' }).then(reload); } }, 'ביטול')) : null))) : h('p', { class: 'muted' }, 'אין פגישות'));
  }
  function deals() {
    const cur = app.cfg.settings.currency;
    const prod = select(app.cfg.products.filter(p => p.active).map(p => [p.key, `${p.label} (${fmtMoney(p.price, cur)})`]), '', { 'aria-label': 'מוצר' });
    const amt = input({ type: 'number', placeholder: 'סכום', 'aria-label': 'סכום' });
    prod.onchange = () => { amt.value = app.cfg.products.find(p => p.key === prod.value)?.price ?? ''; };
    prod.onchange();
    const total = data.deals.filter(d => d.status !== 'cancelled').reduce((s, d) => s + Number(d.amount), 0);
    const paid = data.deals.filter(d => d.status !== 'cancelled').reduce((s, d) => s + Number(d.paid_amount), 0);
    clear(pane, app.cfg.products.length ? h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault();
      try { await app.api.addDeal({ lead_id: id, product_key: prod.value, amount: Number(amt.value) || 0 }); reload(); } catch (er) { toast(errMsg(er), 'err'); }
    } }, prod, amt, h('button', { class: 'btn primary' }, 'הוספת מוצר')) : h('p', { class: 'muted' }, 'אין מוצרים בהגדרות'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['מוצר', 'סכום', 'סטטוס', 'שולם', ''].map(x => h('th', null, x)))),
      h('tbody', null, data.deals.map(d => h('tr', null,
        h('td', null, app.cfg.products.find(p => p.key === d.product_key)?.label || d.product_key),
        h('td', { class: 'num' }, fmtMoney(d.amount, cur)),
        h('td', null, select(Object.entries(dealStatus), d.status, { onchange: e => app.api.updateDeal(d.id, { status: e.target.value }).then(reload, er => toast(errMsg(er), 'err')) })),
        h('td', null, h('input', { type: 'number', value: d.paid_amount, class: 'w-num', onchange: e => app.api.updateDeal(d.id, { paid_amount: Number(e.target.value) || 0 }).then(reload, er => toast(errMsg(er), 'err')) })),
        h('td', null, d.signed_at ? 'נחתם ' + fmtDate(d.signed_at) : ''))))),
    h('p', { class: 'sum' }, `סה״כ ${fmtMoney(total, cur)} · שולם ${fmtMoney(paid, cur)} · יתרה ${fmtMoney(total - paid, cur)}`));
  }
  function messages() {
    const tpls = app.cfg.templates.filter(t => t.active);
    const tpl = select([['', 'הודעה חופשית'], ...tpls.map(t => [t.key, `${t.label} (${t.channel})`])], '', { 'aria-label': 'תבנית' });
    const txt = h('textarea', { rows: 3, placeholder: 'טקסט ההודעה…' });
    tpl.onchange = () => { txt.value = tpls.find(t => t.key === tpl.value)?.body || ''; txt.disabled = !!tpl.value; };
    clear(pane, h('form', { class: 'note-form', onsubmit: async e => {
      e.preventDefault();
      try { const r = await app.api.sendMessage({ lead_id: id, template_key: tpl.value || undefined, text: tpl.value ? undefined : txt.value });
        toast(r.status === 'test' ? 'נשלח במצב בדיקה (למספר הבדיקה)' : 'נשלח'); reload(); } catch (er) { toast(errMsg(er), 'err'); }
    } }, tpl, txt, h('button', { class: 'btn primary' }, 'שליחה')),
    h('ul', { class: 'msgs' }, data.messages.map(m => h('li', { class: m.direction }, h('p', null, m.body), h('small', null, `${m.channel} · ${m.status} · ${timeAgo(m.created_at)}`, m.error ? ' · ' + m.error : '')))));
  }

  clear(view, head, stepper, h('div', { class: 'card-cols' }, h('div', { class: 'col' }, details, customBoxes), h('div', { class: 'col' }, h('section', { class: 'box' }, tabBar, pane))));
  timeline();
}

export async function changeStage(lead, key, save) {
  if (key === lead.stage) return false;
  const st = stage(key);
  if (st.kind === 'lost') {
    const r = await modal('סיבת אובדן', select([['', 'בחרו סיבה…'], ...app.cfg.lost_reasons.filter(x => x.active).map(x => [x.key, x.label])], '', { id: 'lost-pick' }),
      [{ label: 'ביטול' }, { label: 'שמירה', primary: true, run: () => { const v = document.getElementById('lost-pick').value; if (!v) throw new Error('בחרו סיבה'); return v; } }]);
    if (!r) return false;
    return save({ stage: key, lost_reason: r }, `הועבר ל"${st.label}"`);
  }
  const missing = missingFor(lead, key);
  if (missing.length) {
    const vals = {};
    const ok = await modal(`שדות חובה לשלב "${st.label}"`, h('div', { class: 'form-grid' }, missing.map(f => field(f.label, customInput(f, null, (k, v) => { vals[k] = v; })))),
      [{ label: 'ביטול' }, { label: 'שמירה', primary: true, value: true }]);
    if (!ok) return false;
    return save({ stage: key, custom: { ...lead.custom, ...vals } }, `הועבר ל"${st.label}"`);
  }
  return save({ stage: key }, `הועבר ל"${st.label}"`);
}

async function deleteRequest(lead) {
  const reason = input({ placeholder: 'למה למחוק? (כפילות, פרטים שגויים…)' });
  const ok = await modal('בקשת מחיקה', h('div', null, h('p', null, 'הבקשה תגיע למנהל לאישור. הכרטיס לא נמחק עד שמאשרים.'), field('סיבה', reason)),
    [{ label: 'ביטול' }, { label: 'שליחת בקשה', danger: true, run: () => { if (!reason.value.trim()) throw new Error('כתבו סיבה'); return app.api.requestDelete(lead.id, reason.value.trim()); } }]);
  if (ok) toast('הבקשה נשלחה למנהל');
}

export function taskRow(t, after) {
  const late = !t.done_at && t.due_at && new Date(t.due_at) < new Date();
  return h('li', { class: (t.done_at ? 'done' : '') + (late ? ' late' : '') },
    h('label', null, h('input', { type: 'checkbox', checked: !!t.done_at, onchange: e => app.api.updateTask(t.id, { done_at: e.target.checked ? new Date().toISOString() : null }).then(after) }),
      h('span', null, t.title)),
    t.leads?.full_name ? h('a', { href: '#/lead/' + t.lead_id }, t.leads.full_name) : null,
    h('small', null, t.due_at ? fmtDT(t.due_at) : 'ללא תאריך', ' · ', personName(t.assignee_id)));
}

const meetStatus = { scheduled: 'מתוכננת', held: 'התקיימה', no_show: 'לא הגיע', cancelled: 'בוטלה' };
const dealStatus = { open: 'פתוחה', signed: 'נחתמה', paid: 'שולמה', cancelled: 'בוטלה' };
const waNum = p => { const d = p.replace(/\D/g, ''); return d.startsWith('0') ? '972' + d.slice(1) : d; };
function actText(a) {
  const d = a.data || {};
  switch (a.kind) {
    case 'created': return 'נוצר' + (d.source ? ` (${sourceLabel(d.source)})` : '');
    case 'stage': return `שלב: ${stage(d.from)?.label || d.from || ''} ← ${stage(d.to)?.label || d.to}` + (d.lost_reason ? ` (${lostLabel(d.lost_reason)})` : '');
    case 'assigned': return 'שויך ל' + personName(d.owner);
    case 'meeting': return 'נקבעה פגישה ל-' + fmtDT(d.starts_at);
    case 'meeting_moved': return 'פגישה הוזזה ל-' + fmtDT(d.starts_at);
    case 'meeting_held': return 'פגישה התקיימה';
    case 'meeting_no_show': return 'לא הגיע לפגישה';
    case 'meeting_cancelled': return 'פגישה בוטלה';
    case 'task': return 'משימה: ' + (d.title || '');
    case 'reinquiry': return 'פנה שוב' + (d.source ? ` (${sourceLabel(d.source)})` : '');
    default: return a.kind;
  }
}
export { person };
