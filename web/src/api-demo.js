// In-memory demo backend with the same interface as api-supabase.js.
// Used for sales demos and UI tests: built from a business config file, with made-up sample data.
// It mirrors the main server rules (lost reason, required fields, visibility) so the demo behaves honestly.

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const now = () => new Date().toISOString();
const clone = x => JSON.parse(JSON.stringify(x));
const FIRST = ['נועה', 'איתי', 'מיכל', 'יוסי', 'שירה', 'דניאל', 'רוני', 'תמר', 'אבי', 'ליאת', 'עומרי', 'הדס', 'גיל', 'מאיה', 'אלון', 'רותם', 'עדי', 'נתן'];
const LAST = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'פרידמן', 'שפירו', 'דהן', 'אזולאי', 'גולן', 'בן דוד'];

export function demoApi(cfg) {
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const PERMS = ['see_all', 'edit_all', 'assign', 'approve_delete', 'manage_settings', 'manage_users', 'see_finance', 'book_for_others', 'see_reports', 'export'];
  const db = {
    settings: {
      id: 1, business_name: cfg.business.name, short_name: cfg.business.short_name || cfg.business.name, logo_url: cfg.business.logo_url || null,
      colors: { primary: '#1F4E79', accent: '#2E86AB', bg: '#F6F7F9', ...(cfg.business.colors || {}) },
      locale: cfg.business.locale || 'he', timezone: cfg.business.timezone || 'Asia/Jerusalem', currency: cfg.business.currency || 'ILS',
      vat_percent: cfg.business.vat_percent ?? 18, email_from_name: cfg.business.email_from_name || cfg.business.name,
      email_from_address: cfg.business.email_from_address || null, site_url: null,
      require_mfa: cfg.security?.require_mfa ?? true, search_opens_card: cfg.security?.search_opens_card ?? true,
      booking: { slot_minutes: 45, days_ahead: 60, min_notice_hours: 3, work_days: [0, 1, 2, 3, 4], day_start: '09:00', day_end: '18:00', ...(cfg.booking || {}) },
      features: { booking: true, deals: true, targets: true, whatsapp: false, automations: false, call_ai: false, ...(cfg.features || {}) },
    },
    permissions: PERMS.map(k => ({ key: k, label: { see_all: 'רואה את כל הלקוחות', edit_all: 'עורך כל לקוח', assign: 'משייך לקוחות לעובדים',
      approve_delete: 'מאשר מחיקת לקוחות', manage_settings: 'עורך הגדרות מערכת', manage_users: 'מנהל משתמשים ותפקידים',
      see_finance: 'רואה עסקאות וסכומים', book_for_others: 'קובע פגישות ליומן של אחרים', see_reports: 'רואה דוחות חברה', export: 'מייצא נתונים' }[k] })),
    roles: cfg.roles.map((r, i) => ({ key: r.key, label: r.label, permissions: r.permissions || [], receives_leads: !!r.receives_leads, sort: i })),
    stages: cfg.stages.map((s, i) => ({ key: s.key, label: s.label, kind: s.kind || 'open', sort: (i + 1) * 10, color: s.color || '#8899AA', max_days: s.max_days ?? null, active: true })),
    lost_reasons: (cfg.lost_reasons || []).map((r, i) => ({ ...r, sort: i, active: true })),
    sources: (cfg.sources || []).map(s => ({ ...s, active: true })),
    products: (cfg.products || []).map((p, i) => ({ price_includes_vat: false, ...p, sort: i, active: true })),
    custom_fields: (cfg.custom_fields || []).map((f, i) => ({ options: [], required_from_stage: null, section: 'פרטים נוספים', show_in_list: false, ...f, sort: i, active: true })),
    templates: (cfg.templates || []).map(t => ({ subject: null, provider_template_name: null, ...t, label: t.label || t.key, active: true })),
    automations: (cfg.automations || []).map(a => ({ key: a.key, label: a.label || a.key, trigger: a.trigger, stage: a.stage || null, delay_minutes: a.delay_minutes || 0, template_key: a.template, active: false })),
    integrations: (cfg.integrations || []).map(i => ({ key: i.key, provider: i.provider, enabled: false, config: i.config || {} })),
    people: [{ ...cfg.admin, role: 'admin' }, ...(cfg.users || [])].map((u, i) => ({ id: 'u' + i, full_name: u.full_name, email: u.email, phone: null, role: u.role, active: true,
      color: ['#2E86AB', '#E07A5F', '#3D9970', '#9B5DE5', '#F4A261', '#264653'][i % 6] })),
    routing: [], targets: [], leads: [], notes: [], tasks: [], meetings: [], guests: [], activities: [], deals: [], messages: [], delete_requests: [],
    audit: [], booking_links: [],
  };
  const byEmail = e => db.people.find(p => p.email?.toLowerCase() === e?.toLowerCase());
  db.routing = (cfg.routing || []).map((r, i) => ({ id: i + 1, sort: i, source: r.source || null, assign_to_role: r.role || null, assign_to_user: r.user_email ? byEmail(r.user_email)?.id : null, active: true }));
  const month0 = new Date(); month0.setDate(1);
  const mk = month0.toISOString().slice(0, 7);
  db.targets = (cfg.targets || []).map((t, i) => ({ id: i + 1, month: t.month + '-01', user_id: t.user_email ? byEmail(t.user_email)?.id : null, metric: t.metric, value: t.value }));
  if (!db.targets.some(t => t.month === mk + '-01')) db.targets.push({ id: 99, month: mk + '-01', user_id: null, metric: 'new_leads', value: 80 }, { id: 98, month: mk + '-01', user_id: null, metric: 'won', value: 10 });

  const params = new URLSearchParams(location.search);
  let me = (params.get('as') && byEmail(params.get('as'))) || db.people[0];
  const role = () => db.roles.find(r => r.key === me.role);
  const can = p => me.role === 'admin' || role()?.permissions.includes(p);
  const stageOf = k => db.stages.find(s => s.key === k);
  const canSee = l => can('see_all') || [l.owner_id, l.coordinator_id].includes(me.id)
    || db.meetings.some(m => m.lead_id === l.id && m.owner_id === me.id && m.status !== 'cancelled');
  const act = (lead_id, kind, data = {}) => db.activities.push({ id: db.activities.length + 1, lead_id, actor_id: me.id, kind, data, created_at: now() });

  let rr = {};
  function route(source) {
    const rules = db.routing.filter(r => r.active && (!r.source || r.source === source)).sort((a, b) => (!!a.source === !!b.source ? a.sort - b.sort : a.source ? -1 : 1));
    for (const r of rules) {
      if (r.assign_to_user) return r.assign_to_user;
      const pool = db.people.filter(p => p.active && p.role === r.assign_to_role);
      if (pool.length) { rr[r.assign_to_role] = ((rr[r.assign_to_role] ?? -1) + 1) % pool.length; return pool[rr[r.assign_to_role]].id; }
    }
    return null;
  }
  function validate(l) {
    const st = stageOf(l.stage);
    if (st?.kind === 'lost' && !l.lost_reason) throw new Error('חובה לבחור סיבת אובדן');
    if (st?.kind !== 'lost') l.lost_reason = null;
    for (const [k, v] of Object.entries(l.custom || {})) {
      const f = db.custom_fields.find(x => x.key === k);
      if (!f) throw new Error('שדה לא מוכר: ' + k);
      if (v === null || v === '') continue;
      if (f.type === 'number' && typeof v !== 'number') throw new Error(`השדה "${f.label}" חייב להיות מספר`);
      if (f.type === 'select' && !f.options.includes(v)) throw new Error(`ערך לא חוקי בשדה "${f.label}"`);
    }
    if (st && st.kind !== 'lost') {
      const empty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
      const missing = db.custom_fields.filter(f => f.active && f.required_from_stage
        && stageOf(f.required_from_stage)?.sort <= st.sort && empty(l.custom?.[f.key]));
      if (missing.length) throw new Error('חסרים שדות חובה לשלב הזה: ' + missing.map(f => f.label).join(', '));
    }
  }

  // ---- sample data -------------------------------------------------------
  (function seed() {
    const open = db.stages.filter(s => s.kind === 'open'), won = db.stages.find(s => s.kind === 'won'), lost = db.stages.find(s => s.kind === 'lost');
    for (let i = 0; i < 46; i++) {
      const created = new Date(Date.now() - Math.random() * 75 * 864e5);
      const src = rnd(db.sources)?.key || null;
      const st = i % 9 === 0 ? won : i % 7 === 0 ? lost : open[Math.min(open.length - 1, Math.floor(Math.random() * open.length))];
      const custom = {};
      for (const f of db.custom_fields) {
        if (f.type === 'select') custom[f.key] = rnd(f.options);
        else if (f.type === 'multiselect') custom[f.key] = [rnd(f.options)];
        else if (f.type === 'number') custom[f.key] = f.key.includes('age') ? 25 + Math.floor(Math.random() * 40) : 100000 + Math.floor(Math.random() * 9) * 50000;
        else if (f.type === 'bool') custom[f.key] = true;
        else if (f.type === 'text') custom[f.key] = 'רחוב הדוגמה ' + (i + 1);
      }
      const l = { id: uid(), full_name: `${rnd(FIRST)} ${rnd(LAST)}`, phone: '05' + String(Math.floor(1e7 + Math.random() * 9e7)), email: null, source: src,
        stage: st.key, lost_reason: st.kind === 'lost' ? db.lost_reasons[0]?.key : null, owner_id: route(src), coordinator_id: null, custom,
        next_step: i % 3 ? 'לחזור עם הצעה' : null, next_step_at: i % 3 ? new Date(Date.now() + (i % 5 - 1) * 864e5).toISOString() : null,
        stage_changed_at: new Date(created.getTime() + 864e5 * 3).toISOString(), created_at: created.toISOString(), updated_at: created.toISOString(), deleted_at: null };
      db.leads.push(l);
      db.activities.push({ id: db.activities.length + 1, lead_id: l.id, actor_id: null, kind: 'created', data: { source: src }, created_at: l.created_at });
      if (i % 2) db.notes.push({ id: uid(), lead_id: l.id, author_id: l.owner_id, body: rnd(['שיחה ראשונה, מעוניין לשמוע עוד', 'ביקש לחזור אליו בערב', 'שלחתי פרטים בוואטסאפ', 'מתלבט, לחזור בעוד שבוע']), created_at: new Date(created.getTime() + 36e5).toISOString() });
      if (st === won && db.products[0]) db.deals.push({ id: uid(), lead_id: l.id, product_key: db.products.at(-1).key, amount: db.products.at(-1).price, status: 'signed', signed_at: l.stage_changed_at, paid_amount: 0, created_at: l.stage_changed_at });
    }
    db.leads.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const day = new Date(); day.setHours(0, 0, 0, 0);
    for (let i = 0; i < 18; i++) {
      const l = db.leads[i]; const owner = l.owner_id || db.people[0].id;
      const s = new Date(day.getTime() + (Math.floor(i / 3) - 1) * 864e5 + (9 + (i % 3) * 3) * 36e5);
      db.meetings.push({ id: uid(), lead_id: l.id, owner_id: owner, title: 'פגישה - ' + l.full_name, starts_at: s.toISOString(),
        ends_at: new Date(s.getTime() + 45 * 6e4).toISOString(), location: i % 2 ? 'זום' : 'משרד', kind: 'client',
        status: s < new Date() ? (i % 4 ? 'held' : 'no_show') : 'scheduled', booked_via: 'app', created_by: owner, created_at: now() });
    }
    for (let i = 0; i < 6; i++) db.tasks.push({ id: uid(), lead_id: db.leads[i].id, assignee_id: me.id, title: rnd(['להתקשר שוב', 'לשלוח הצעת מחיר', 'לתאם פגישה']), due_at: new Date(Date.now() + (i - 2) * 864e5).toISOString(), done_at: null, created_by: me.id, created_at: now() });
  })();

  const wait = v => new Promise(r => setTimeout(() => r(clone(v)), 60));
  const fail = m => Promise.reject(new Error(m));
  const leadOr404 = id => { const l = db.leads.find(x => x.id === id && !x.deleted_at); if (!l || !canSee(l)) throw new Error('הלקוח לא נמצא'); return l; };

  return {
    kind: 'demo',
    onAuth: () => {},
    branding: () => wait({ business_name: db.settings.business_name, short_name: db.settings.short_name, logo_url: db.settings.logo_url, colors: db.settings.colors, locale: db.settings.locale }),
    session: () => wait({ user: { id: me.id, email: me.email } }),
    signIn: () => wait({}), signOut: () => { location.reload(); }, resetPassword: () => wait({}), setPassword: () => wait({}),
    mfaState: () => wait({ current: 'aal2', next: 'aal2', factor: { id: 'f' } }),
    mfaEnroll: () => wait({ id: 'f', qr: '', secret: 'DEMO' }), mfaVerify: () => wait({}),
    loadConfig: () => wait({
      settings: db.settings, roles: db.roles, permissions: db.permissions, stages: db.stages, lost_reasons: db.lost_reasons, sources: db.sources,
      products: db.products, custom_fields: db.custom_fields, people: db.people, templates: db.templates, automations: db.automations,
      integrations: db.integrations, routing: db.routing,
      me: { user_id: me.id, full_name: me.full_name, role: me.role, role_label: role()?.label, mfa_ok: true,
            permissions: me.role === 'admin' ? PERMS : role()?.permissions || [] } }),

    listLeads: ({ stage, owner, source, from, to, mine } = {}) => wait(db.leads.filter(l => !l.deleted_at && canSee(l)
      && (!stage || l.stage === stage) && (!owner || l.owner_id === owner) && (!source || l.source === source)
      && (!from || l.created_at >= from) && (!to || l.created_at < to) && (!mine || [l.owner_id, l.coordinator_id].includes(me.id)))),
    getLead: async id => {
      const lead = db.leads.find(x => x.id === id && !x.deleted_at);
      if (!lead || !canSee(lead)) return null;
      const by = (arr, k = 'created_at') => arr.filter(x => x.lead_id === id).sort((a, b) => String(b[k]).localeCompare(String(a[k])));
      return wait({ lead, notes: by(db.notes), tasks: by(db.tasks, 'due_at').reverse(), meetings: by(db.meetings, 'starts_at'), activities: by(db.activities),
        deals: by(db.deals).reverse().filter(() => can('see_finance') || lead.owner_id === me.id), messages: by(db.messages) });
    },
    createLead: async row => {
      const l = { id: uid(), email: null, source: null, lost_reason: null, coordinator_id: null, custom: {}, next_step: null, next_step_at: null, ...row,
        created_at: now(), updated_at: now(), stage_changed_at: now(), deleted_at: null };
      l.stage ||= db.stages.filter(s => s.kind === 'open').sort((a, b) => a.sort - b.sort)[0].key;
      if (!l.owner_id) l.owner_id = route(l.source) || me.id;
      l.phone = (l.phone || '').replace(/[^0-9+]/g, '') || null;
      try { validate(l); } catch (e) { return fail(e.message); }
      db.leads.unshift(l); act(l.id, 'created', { source: l.source });
      return wait(l);
    },
    updateLead: async (id, patch) => {
      let l; try { l = leadOr404(id); } catch (e) { return fail(e.message); }
      if (('owner_id' in patch && patch.owner_id !== l.owner_id || 'coordinator_id' in patch && patch.coordinator_id !== l.coordinator_id) && !can('assign')) return fail('אין הרשאה לשנות שיוך');
      const next = { ...l, ...patch, custom: patch.custom ?? l.custom, updated_at: now() };
      try { validate(next); } catch (e) { return fail(e.message); }
      if (next.stage !== l.stage) { next.stage_changed_at = now(); act(id, 'stage', { from: l.stage, to: next.stage, lost_reason: next.lost_reason }); }
      if (next.owner_id !== l.owner_id) act(id, 'assigned', { owner: next.owner_id });
      Object.assign(l, next);
      return wait(l);
    },
    search: q => {
      const d = q.replace(/\D/g, '');
      return wait(db.leads.filter(l => !l.deleted_at && (l.full_name.includes(q.trim()) || (d.length >= 4 && (l.phone || '').includes(d)))).slice(0, 30)
        .map(l => ({ id: l.id, full_name: l.full_name, phone_tail: (l.phone || '').slice(-4), stage: l.stage,
          owner_name: db.people.find(p => p.id === l.owner_id)?.full_name, can_open: db.settings.search_opens_card || canSee(l) })));
    },
    openLead: id => { const l = db.leads.find(x => x.id === id); if (l && db.settings.search_opens_card && !canSee(l)) l.coordinator_id ??= me.id; return wait(true); },
    requestDelete: (lead_id, reason) => { db.delete_requests.push({ id: uid(), lead_id, requested_by: me.id, reason, status: 'pending', created_at: now() }); return wait({}); },
    deleteRequests: () => wait(db.delete_requests.filter(r => r.status === 'pending').map(r => ({ ...r, leads: { full_name: db.leads.find(l => l.id === r.lead_id)?.full_name } }))),
    decideDelete: (id, approve) => {
      if (!can('approve_delete')) return fail('אין הרשאה');
      const r = db.delete_requests.find(x => x.id === id); r.status = approve ? 'approved' : 'rejected';
      if (approve) db.leads.find(l => l.id === r.lead_id).deleted_at = now();
      return wait({});
    },
    addNote: (lead_id, body) => { const n = { id: uid(), lead_id, author_id: me.id, body, created_at: now() }; db.notes.push(n); act(lead_id, 'note'); return wait(n); },
    addTask: row => { const t = { id: uid(), done_at: null, created_by: me.id, created_at: now(), ...row }; db.tasks.push(t); if (t.lead_id) act(t.lead_id, 'task', { title: t.title }); return wait(t); },
    updateTask: (id, patch) => { Object.assign(db.tasks.find(t => t.id === id), patch); return wait({}); },
    myTasks: () => wait(db.tasks.filter(t => t.assignee_id === me.id && !t.done_at).map(t => ({ ...t, leads: t.lead_id ? { full_name: db.leads.find(l => l.id === t.lead_id)?.full_name } : null }))
      .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))),
    meetings: (from, to) => wait(db.meetings.filter(m => m.starts_at >= from && m.starts_at < to)
      .map(m => ({ ...m, leads: m.lead_id ? (({ full_name, phone }) => ({ full_name, phone }))(db.leads.find(l => l.id === m.lead_id) || {}) : null,
                   meeting_guests: db.guests.filter(g => g.meeting_id === m.id) })).sort((a, b) => a.starts_at.localeCompare(b.starts_at))),
    createMeeting: (row, guests = []) => {
      if (row.owner_id !== me.id && !can('book_for_others')) return fail('אין הרשאה לקבוע ביומן של אחרים');
      const m = { id: uid(), kind: 'client', status: 'scheduled', booked_via: 'app', created_by: me.id, created_at: now(), ...row };
      db.meetings.push(m); guests.forEach(user_id => db.guests.push({ meeting_id: m.id, user_id }));
      if (m.lead_id) act(m.lead_id, 'meeting', { starts_at: m.starts_at, owner: m.owner_id });
      return wait(m);
    },
    updateMeeting: (id, patch) => { const m = db.meetings.find(x => x.id === id); if (m.lead_id && patch.status && patch.status !== m.status) act(m.lead_id, 'meeting_' + patch.status); Object.assign(m, patch); return wait({}); },
    addDeal: row => { const d = { id: uid(), status: 'open', paid_amount: 0, signed_at: null, created_at: now(), ...row }; db.deals.push(d); return wait(d); },
    updateDeal: (id, patch) => { const d = db.deals.find(x => x.id === id); Object.assign(d, patch); if (d.status === 'signed' && !d.signed_at) d.signed_at = now(); return wait({}); },
    sendMessage: ({ lead_id, template_key, text }) => {
      const t = db.templates.find(x => x.key === template_key);
      const integ = db.integrations.find(i => i.key === (t?.channel || 'whatsapp'));
      if (!integ?.enabled) return fail('החיבור לוואטסאפ כבוי (בדמו אין שליחה אמיתית)');
      db.messages.push({ id: uid(), lead_id, channel: t?.channel || 'whatsapp', direction: 'out', body: text || t?.body, status: 'test', created_at: now() });
      return wait({ ok: true, status: 'test' });
    },
    dashboard: month => {
      const m0 = month + '-01', m1 = new Date(new Date(m0).setMonth(new Date(m0).getMonth() + 1)).toISOString().slice(0, 10);
      const all = can('see_reports'); const inM = d => d && d.slice(0, 10) >= m0 && d.slice(0, 10) < m1;
      const vis = db.leads.filter(l => !l.deleted_at && (all || [l.owner_id, l.coordinator_id].includes(me.id)));
      const people = db.people.filter(p => p.active && (all || p.id === me.id)).map(p => ({ id: p.id, full_name: p.full_name, role: p.role,
        new_leads: db.leads.filter(l => !l.deleted_at && l.owner_id === p.id && inM(l.created_at)).length,
        meetings_held: db.meetings.filter(x => x.owner_id === p.id && x.status === 'held' && inM(x.starts_at)).length,
        won: db.leads.filter(l => !l.deleted_at && l.owner_id === p.id && stageOf(l.stage)?.kind === 'won' && inM(l.stage_changed_at)).length,
        revenue: db.deals.filter(d => ['signed', 'paid'].includes(d.status) && inM(d.signed_at) && db.leads.find(l => l.id === d.lead_id)?.owner_id === p.id).reduce((s, d) => s + d.amount, 0) }));
      const srcCount = {}; vis.filter(l => inM(l.created_at)).forEach(l => { srcCount[l.source || ''] = (srcCount[l.source || ''] || 0) + 1; });
      return wait({ month, scope: all ? 'company' : 'me',
        totals: { new_leads: vis.filter(l => inM(l.created_at)).length, meetings_held: people.reduce((s, p) => s + p.meetings_held, 0),
                  won: people.reduce((s, p) => s + p.won, 0), revenue: all || can('see_finance') ? people.reduce((s, p) => s + p.revenue, 0) : null },
        by_stage: db.stages.filter(s => s.active).map(s => ({ stage: s.key, label: s.label, kind: s.kind, color: s.color, count: vis.filter(l => l.stage === s.key).length })),
        by_source: Object.entries(srcCount).map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
        people, targets: db.targets.filter(t => t.month === m0 && (all || !t.user_id || t.user_id === me.id)) });
    },
    updateSettings: patch => { if (!can('manage_settings')) return fail('אין הרשאה'); Object.assign(db.settings, patch); return wait({}); },
    cfgSave: (table, row, key = 'key') => {
      const arr = db[table === 'message_templates' ? 'templates' : table === 'routing_rules' ? 'routing' : table === 'profiles' ? 'people' : table];
      const perm = table === 'roles' ? 'manage_users' : 'manage_settings';
      if (!can(perm)) return fail('אין הרשאה');
      const rows = Array.isArray(row) ? row : [row];
      for (const r of rows) { const i = arr.findIndex(x => x[key] === r[key] && r[key] !== undefined); if (i >= 0) Object.assign(arr[i], r); else arr.push({ id: arr.length + 100, active: true, ...r }); }
      return wait(rows);
    },
    cfgInsert(table, row) { return this.cfgSave(table, row, table === 'routing_rules' ? 'id' : 'key'); },
    cfgUpdate(table, value, patch, key = 'key') { return this.cfgSave(table, { ...patch, [key]: value }, key); },
    cfgDelete: (table, value, key = 'key') => {
      const name = table === 'message_templates' ? 'templates' : table === 'routing_rules' ? 'routing' : table;
      db[name] = db[name].filter(x => x[key] !== value); return wait({});
    },
    targets: month => wait(db.targets.filter(t => t.month === month + '-01')),
    saveTarget: row => {
      const i = db.targets.findIndex(t => t.month === row.month && t.user_id === row.user_id && t.metric === row.metric);
      if (i >= 0) db.targets[i].value = row.value; else db.targets.push({ id: db.targets.length + 200, ...row });
      return wait({});
    },
    inviteUser: ({ email, full_name, role }) => { db.people.push({ id: uid(), email, full_name, role, active: true, color: '#888' }); return wait({ ok: true }); },
    setUserRole: (id, roleKey, active) => {
      const p = db.people.find(x => x.id === id);
      if (p.role === 'admin' && (roleKey !== 'admin' || !active) && db.people.filter(x => x.role === 'admin' && x.active).length < 2) return fail('חייב להישאר לפחות מנהל מערכת אחד');
      Object.assign(p, { role: roleKey, active }); return wait({});
    },
    auditLog: () => wait(db.audit),
    myBookingLink: () => { let b = db.booking_links.find(x => x.user_id === me.id); if (!b) db.booking_links.push(b = { token: 'demo-' + me.id, user_id: me.id, title: 'פגישת היכרות', active: true }); return wait(b); },
    bookingInfo: token => { const b = db.booking_links.find(x => x.token === token) || { user_id: db.people[0].id, title: 'פגישת היכרות' };
      return wait({ title: b.title, with: db.people.find(p => p.id === b.user_id)?.full_name, business: db.settings.business_name, colors: db.settings.colors, logo_url: db.settings.logo_url, slot_minutes: db.settings.booking.slot_minutes }); },
    bookingSlots: (token, from, days) => {
      const out = [], s = db.settings.booking;
      for (let i = 0; i < days; i++) {
        const d = new Date(from + 'T00:00:00'); d.setDate(d.getDate() + i);
        if (!s.work_days.includes(d.getDay())) continue;
        const [h0, m0] = s.day_start.split(':').map(Number), [h1] = s.day_end.split(':').map(Number);
        for (let t = h0 * 60 + m0; t + s.slot_minutes <= h1 * 60; t += s.slot_minutes) {
          const x = new Date(d); x.setHours(0, t, 0, 0);
          if (x > new Date(Date.now() + s.min_notice_hours * 36e5)) out.push({ starts_at: x.toISOString() });
        }
      }
      return wait(out);
    },
    book: async (token, name, phone, email, starts_at) => ({ meeting_id: uid(), starts_at }),
  };
}
