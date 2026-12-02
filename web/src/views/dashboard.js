// Dashboard: month totals vs targets, pipeline by stage, sources, people. Scope = company (see_reports) or me.
import { h, clear, select, fmtMoney, monthKey } from '../ui.js';
import { app, can, me, personName, sourceLabel } from '../app.js';

let month = null;
const METRICS = [['new_leads', 'לידים חדשים'], ['meetings_held', 'פגישות שהתקיימו'], ['won', 'נסגרו'], ['revenue', 'הכנסות']];

export async function dashboardView(view) {
  month ||= monthKey();
  const d = await app.api.dashboard(month);
  const cur = app.cfg.settings.currency;
  const company = d.scope === 'company';
  const target = (metric, user = null) => d.targets.find(t => t.metric === metric && (t.user_id ?? null) === user)?.value;
  const months = []; for (let i = 0; i < 12; i++) { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - i); months.push(monthKey(x)); }

  const tiles = METRICS.filter(([k]) => k !== 'revenue' || d.totals.revenue !== null).map(([k, l]) => {
    const val = Number(d.totals[k] || 0), tg = target(k, company ? null : me().user_id) ?? (company ? null : target(k));
    const pct = tg ? Math.min(100, Math.round(val / tg * 100)) : null;
    return h('div', { class: 'tile' }, h('small', null, l), h('b', null, k === 'revenue' ? fmtMoney(val, cur) : val),
      tg ? h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: pct + '%' } })) : null,
      tg ? h('small', { class: 'muted' }, `יעד ${k === 'revenue' ? fmtMoney(tg, cur) : tg} · ${pct}%`) : null);
  });
  const maxStage = Math.max(1, ...d.by_stage.map(s => s.count));
  const maxSrc = Math.max(1, ...d.by_source.map(s => s.count));
  clear(view,
    h('div', { class: 'page-head' }, h('h1', null, `שלום ${me().full_name.split(' ')[0]}`),
      select(months.map(m => [m, m.split('-').reverse().join('/')]), month, { 'aria-label': 'חודש', onchange: e => { month = e.target.value; dashboardView(view); } }),
      h('span', { class: 'muted' }, company ? 'נתוני החברה' : 'הנתונים שלי')),
    h('div', { class: 'tiles' }, tiles),
    h('div', { class: 'cols2' },
      h('section', { class: 'box' }, h('h2', null, 'לקוחות לפי שלב (עכשיו)'), h('div', { class: 'hbars' }, d.by_stage.map(s =>
        h('a', { class: 'hbar', href: '#/leads' }, h('span', null, s.label), h('i', { style: { width: (s.count / maxStage * 100) + '%', background: s.color } }), h('b', null, s.count))))),
      h('section', { class: 'box' }, h('h2', null, 'מקורות הלידים החודש'), d.by_source.length ? h('div', { class: 'hbars' }, d.by_source.map(s =>
        h('div', { class: 'hbar' }, h('span', null, sourceLabel(s.source) || 'לא ידוע'), h('i', { style: { width: (s.count / maxSrc * 100) + '%' } }), h('b', null, s.count)))) : h('p', { class: 'muted' }, 'אין לידים החודש'))),
    company && d.people.length ? h('section', { class: 'box' }, h('h2', null, 'צוות'), h('table', { class: 'grid small' },
      h('thead', null, h('tr', null, h('th', null, 'עובד'), METRICS.filter(([k]) => k !== 'revenue' || d.totals.revenue !== null).map(([, l]) => h('th', null, l)))),
      h('tbody', null, d.people.map(p => h('tr', null, h('td', null, p.full_name),
        METRICS.filter(([k]) => k !== 'revenue' || d.totals.revenue !== null).map(([k]) => {
          const tg = target(k, p.id); const val = Number(p[k] || 0);
          return h('td', { class: 'num' }, k === 'revenue' ? fmtMoney(val, cur) : val, tg ? h('small', { class: 'muted' }, ` / ${k === 'revenue' ? fmtMoney(tg, cur) : tg}`) : null);
        })))))) : null);
}
