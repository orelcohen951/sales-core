// Team calendar (week view) + the meeting dialog used everywhere (new / move).
import { h, clear, select, field, input, modal, toast, errMsg, fmtDay, fmtTime, toLocalInput, fromLocalInput, confirmBox } from '../ui.js';
import { app, can, me, person, personName, go } from '../app.js';

let weekStart = null, who = 'all';

function startOfWeek(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - x.getDay()); return x; }

export async function calendarView(view) {
  weekStart ||= startOfWeek(new Date());
  const end = new Date(weekStart); end.setDate(end.getDate() + 7);
  const all = await app.api.meetings(weekStart.toISOString(), end.toISOString());
  const meets = all.filter(m => m.status !== 'cancelled' && (who === 'all' || m.owner_id === who || m.meeting_guests?.some(g => g.user_id === who)));
  const days = [...Array(7)].map((_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return d; });
  const today = new Date().toDateString();
  const shift = n => { weekStart = new Date(weekStart); weekStart.setDate(weekStart.getDate() + n * 7); calendarView(view); };

  clear(view, h('div', { class: 'page-head' }, h('h1', null, 'יומן'),
      h('div', { class: 'seg' }, h('button', { onclick: () => shift(-1), 'aria-label': 'שבוע קודם' }, '→'), h('button', { onclick: () => { weekStart = startOfWeek(new Date()); calendarView(view); } }, 'היום'), h('button', { onclick: () => shift(1), 'aria-label': 'שבוע הבא' }, '←')),
      select([['all', 'כל הצוות'], [me().user_id, 'רק אני'], ...app.cfg.people.filter(p => p.active && p.id !== me().user_id).map(p => [p.id, p.full_name])], who,
        { 'aria-label': 'של מי', onchange: e => { who = e.target.value; calendarView(view); } }),
      h('button', { class: 'btn primary', onclick: () => meetingDialog({}).then(m => m && calendarView(view)) }, '+ פגישה')),
    h('div', { class: 'week' }, days.map(d => {
      const list = meets.filter(m => new Date(m.starts_at).toDateString() === d.toDateString());
      return h('section', { class: 'day' + (d.toDateString() === today ? ' today' : '') }, h('header', null, fmtDay(d)),
        list.length ? list.map(m => h('button', { class: 'meet st-' + m.status, style: { '--c': person(m.owner_id)?.color || '#888' }, onclick: () => meetingDetail(m, () => calendarView(view)) },
          h('b', null, `${fmtTime(m.starts_at)}–${fmtTime(m.ends_at)}`), h('span', null, m.leads?.full_name || m.title), h('small', null, personName(m.owner_id)))) : h('p', { class: 'muted' }, '—'));
    })));
}

async function meetingDetail(m, after) {
  const actions = [{ label: 'סגירה' }];
  if (m.lead_id) actions.push({ label: 'לכרטיס', run: () => { go('#/lead/' + m.lead_id); } });
  if (m.status === 'scheduled') actions.push(
    { label: 'התקיימה', run: () => app.api.updateMeeting(m.id, { status: 'held' }).then(after) },
    { label: 'הזזה', run: () => meetingDialog({ meeting: m }).then(x => x && after()) },
    { label: 'ביטול פגישה', danger: true, run: async () => { if (await confirmBox('ביטול', 'לבטל את הפגישה?', 'ביטול פגישה', true)) await app.api.updateMeeting(m.id, { status: 'cancelled' }); after(); } });
  await modal(m.title, h('div', null, h('p', null, `${fmtDay(m.starts_at)} ${fmtTime(m.starts_at)}–${fmtTime(m.ends_at)}`),
    h('p', null, 'עם: ' + personName(m.owner_id)), m.location ? h('p', null, 'מיקום: ' + m.location) : null,
    m.meeting_guests?.length ? h('p', null, 'משתתפים: ' + m.meeting_guests.map(g => personName(g.user_id)).join(', ')) : null), actions);
}

// New meeting ({lead_id, lead_name}) or move ({meeting}).
export async function meetingDialog({ lead_id, lead_name, meeting }) {
  const slot = app.cfg.settings.booking?.slot_minutes || 45;
  const startDefault = new Date(); startDefault.setMinutes(0, 0, 0); startDefault.setHours(startDefault.getHours() + 1);
  const v = { owner_id: meeting?.owner_id || me().user_id, start: toLocalInput(meeting?.starts_at || startDefault),
    minutes: meeting ? Math.round((new Date(meeting.ends_at) - new Date(meeting.starts_at)) / 6e4) : slot,
    location: meeting?.location || '', kind: meeting?.kind || (lead_id ? 'client' : 'internal'), title: meeting?.title || '', guests: [] };
  const warn = h('p', { class: 'warn', role: 'status' });
  const check = async () => {
    const s = fromLocalInput(v.start), e = new Date(s.getTime() + v.minutes * 6e4);
    const day0 = new Date(s); day0.setHours(0, 0, 0, 0); const day1 = new Date(day0); day1.setDate(day1.getDate() + 1);
    const busy = (await app.api.meetings(day0.toISOString(), day1.toISOString()))
      .filter(m => m.id !== meeting?.id && m.status !== 'cancelled' && m.owner_id === v.owner_id && new Date(m.starts_at) < e && new Date(m.ends_at) > s);
    warn.textContent = busy.length ? `שימו לב: ${personName(v.owner_id)} תפוס/ה בשעה הזו (${busy.map(b => b.leads?.full_name || b.title).join(', ')}). אפשר לקבוע בכל זאת.` : '';
  };
  const people = app.cfg.people.filter(p => p.active);
  const body = h('div', { class: 'form-grid' },
    lead_name ? h('p', { class: 'full' }, 'לקוח: ', h('b', null, lead_name)) : null,
    !meeting && !lead_id ? field('כותרת', input({ value: v.title, placeholder: 'למשל: ישיבת צוות', oninput: e => { v.title = e.target.value; } })) : null,
    field('ביומן של', can('book_for_others') && !meeting ? select(people.map(p => [p.id, p.full_name]), v.owner_id, { onchange: e => { v.owner_id = e.target.value; check(); } })
      : h('div', { class: 'ro' }, personName(v.owner_id))),
    field('מתי', input({ type: 'datetime-local', value: v.start, step: 300, onchange: e => { v.start = e.target.value; check(); } })),
    field('משך (דקות)', input({ type: 'number', value: v.minutes, min: 5, step: 5, onchange: e => { v.minutes = Number(e.target.value) || slot; check(); } })),
    field('מיקום / קישור', input({ value: v.location, onchange: e => { v.location = e.target.value; } })),
    !meeting ? field('משתתפים נוספים', h('select', { multiple: true, size: Math.min(5, people.length), onchange: e => { v.guests = [...e.target.selectedOptions].map(o => o.value); } },
      people.map(p => h('option', { value: p.id }, p.full_name)))) : null,
    h('div', { class: 'full' }, warn));
  check();
  return modal(meeting ? 'הזזת פגישה' : 'פגישה חדשה', body, [{ label: 'ביטול' }, { label: meeting ? 'הזזה' : 'קביעה', primary: true, run: async () => {
    const s = fromLocalInput(v.start), e = new Date(s.getTime() + v.minutes * 6e4);
    if (meeting) { await app.api.updateMeeting(meeting.id, { starts_at: s.toISOString(), ends_at: e.toISOString(), location: v.location || null }); toast('הפגישה הוזזה'); return true; }
    const m = await app.api.createMeeting({ lead_id: lead_id || null, owner_id: v.owner_id, kind: v.kind,
      title: lead_name ? `פגישה - ${lead_name}` : (v.title || 'פגישה פנימית'), starts_at: s.toISOString(), ends_at: e.toISOString(), location: v.location || null },
      v.guests.filter(g => g !== v.owner_id));
    toast('הפגישה נקבעה'); return m;
  } }]);
}
