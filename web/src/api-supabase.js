// Data layer backed by Supabase. Every call goes through RLS; the UI never decides security.
import { createClient } from '@supabase/supabase-js';

const LEAD_COLS = 'id,full_name,phone,email,source,stage,lost_reason,owner_id,coordinator_id,custom,next_step,next_step_at,stage_changed_at,created_at,updated_at';

export function supabaseApi({ url, anon }) {
  const sb = createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const ok = ({ data, error }) => { if (error) throw error; return data; };

  return {
    kind: 'supabase',
    onAuth: cb => sb.auth.onAuthStateChange((ev, s) => cb(ev, s)),
    branding: async () => ok(await sb.rpc('public_branding')),
    session: async () => (await sb.auth.getSession()).data.session,
    signIn: async (email, password) => ok(await sb.auth.signInWithPassword({ email, password })),
    signOut: () => sb.auth.signOut(),
    resetPassword: async email => ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })),
    setPassword: async password => ok(await sb.auth.updateUser({ password })),
    mfaState: async () => {
      const aal = ok(await sb.auth.mfa.getAuthenticatorAssuranceLevel());
      const f = ok(await sb.auth.mfa.listFactors());
      return { current: aal.currentLevel, next: aal.nextLevel, factor: (f.totp || []).find(x => x.status === 'verified') };
    },
    mfaEnroll: async () => {
      const f = ok(await sb.auth.mfa.listFactors());
      for (const x of f.all || []) if (x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id });
      const d = ok(await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'app-' + Date.now() }));
      return { id: d.id, qr: d.totp.qr_code, secret: d.totp.secret };
    },
    mfaVerify: async (factorId, code) => ok(await sb.auth.mfa.challengeAndVerify({ factorId, code })),

    loadConfig: async () => {
      const [settings, roles, perms, stages, lost, sources, products, fields, people, access, templates, automations, integrations, rules] =
        await Promise.all([
          sb.from('settings').select('*').single(), sb.from('roles').select('*').order('sort'),
          sb.from('permissions').select('*'), sb.from('stages').select('*').order('sort'),
          sb.from('lost_reasons').select('*').order('sort'), sb.from('sources').select('*').order('label'),
          sb.from('products').select('*').order('sort'), sb.from('custom_fields').select('*').order('sort'),
          sb.from('profiles').select('id,full_name,email,phone,role,active,color').order('full_name'),
          sb.rpc('my_access'), sb.from('message_templates').select('*').order('key'),
          sb.from('automations').select('*').order('key'), sb.from('integrations').select('*').order('key'),
          sb.from('routing_rules').select('*').order('sort')]);
      return {
        settings: ok(settings), roles: ok(roles), permissions: ok(perms), stages: ok(stages), lost_reasons: ok(lost),
        sources: ok(sources), products: ok(products), custom_fields: ok(fields), people: ok(people), me: ok(access),
        templates: ok(templates), automations: ok(automations), integrations: ok(integrations), routing: ok(rules),
      };
    },

    listLeads: async ({ stage, owner, source, from, to, mine, me, limit = 500 } = {}) => {
      let q = sb.from('leads').select(LEAD_COLS).is('deleted_at', null).order('created_at', { ascending: false }).limit(limit);
      if (stage) q = q.eq('stage', stage);
      if (owner) q = q.eq('owner_id', owner);
      if (source) q = q.eq('source', source);
      if (from) q = q.gte('created_at', from);
      if (to) q = q.lt('created_at', to);
      if (mine) q = q.or(`owner_id.eq.${me},coordinator_id.eq.${me}`);
      return ok(await q);
    },
    getLead: async id => {
      const lead = ok(await sb.from('leads').select(LEAD_COLS).eq('id', id).maybeSingle());
      if (!lead) return null;
      const [notes, tasks, meetings, acts, deals, msgs] = await Promise.all([
        sb.from('notes').select('*').eq('lead_id', id).order('created_at', { ascending: false }),
        sb.from('tasks').select('*').eq('lead_id', id).order('due_at', { ascending: true, nullsFirst: false }),
        sb.from('meetings').select('*').eq('lead_id', id).order('starts_at', { ascending: false }),
        sb.from('activities').select('*').eq('lead_id', id).order('created_at', { ascending: false }).limit(200),
        sb.from('deals').select('*').eq('lead_id', id).order('created_at'),
        sb.from('messages').select('*').eq('lead_id', id).order('created_at', { ascending: false }).limit(100)]);
      return { lead, notes: ok(notes), tasks: ok(tasks), meetings: ok(meetings), activities: ok(acts), deals: ok(deals), messages: ok(msgs) };
    },
    createLead: async row => ok(await sb.from('leads').insert(row).select(LEAD_COLS).single()),
    updateLead: async (id, patch) => ok(await sb.from('leads').update(patch).eq('id', id).select(LEAD_COLS).single()),
    search: async q => ok(await sb.rpc('search_leads', { q })),
    openLead: async id => ok(await sb.rpc('open_lead', { p_lead: id })),
    requestDelete: async (lead_id, reason) => ok(await sb.from('delete_requests').insert({ lead_id, reason })),
    deleteRequests: async () => ok(await sb.from('delete_requests').select('*, leads(full_name)').eq('status', 'pending').order('created_at')),
    decideDelete: async (id, approve) => ok(await sb.rpc('decide_delete', { p_request: id, p_approve: approve })),

    addNote: async (lead_id, body) => ok(await sb.from('notes').insert({ lead_id, body }).select().single()),
    addTask: async row => ok(await sb.from('tasks').insert(row).select().single()),
    updateTask: async (id, patch) => ok(await sb.from('tasks').update(patch).eq('id', id)),
    myTasks: async me => ok(await sb.from('tasks').select('*, leads(full_name)').eq('assignee_id', me).is('done_at', null).order('due_at', { nullsFirst: false })),

    meetings: async (from, to) => ok(await sb.from('meetings').select('*, leads(full_name, phone), meeting_guests(user_id)')
      .gte('starts_at', from).lt('starts_at', to).order('starts_at')),
    createMeeting: async (row, guests = []) => {
      const m = ok(await sb.from('meetings').insert(row).select().single());
      if (guests.length) ok(await sb.from('meeting_guests').insert(guests.map(user_id => ({ meeting_id: m.id, user_id }))));
      return m;
    },
    updateMeeting: async (id, patch) => ok(await sb.from('meetings').update(patch).eq('id', id)),

    addDeal: async row => ok(await sb.from('deals').insert(row).select().single()),
    updateDeal: async (id, patch) => ok(await sb.from('deals').update(patch).eq('id', id)),
    sendMessage: async body => { const { data, error } = await sb.functions.invoke('wa-send', { body }); if (error) throw error; return data; },

    dashboard: async month => ok(await sb.rpc('dashboard', { p_month: month + '-01' })),

    // settings (stage 2)
    updateSettings: async patch => ok(await sb.from('settings').update(patch).eq('id', 1)),
    cfgSave: async (table, row, key = 'key') => ok(await sb.from(table).upsert(row, { onConflict: key }).select()),
    cfgInsert: async (table, row) => ok(await sb.from(table).insert(row).select()),
    cfgUpdate: async (table, value, patch, key = 'key') => ok(await sb.from(table).update(patch).eq(key, value).select()),
    cfgDelete: async (table, value, key = 'key') => ok(await sb.from(table).delete().eq(key, value)),
    targets: async month => ok(await sb.from('targets').select('*').eq('month', month + '-01')),
    saveTarget: async row => ok(await sb.from('targets').upsert(row, { onConflict: 'month,user_id,metric' })),
    inviteUser: async body => { const { data, error } = await sb.functions.invoke('invite-user', { body }); if (error) throw error; return data; },
    setUserRole: async (id, role, active) => ok(await sb.rpc('set_user_role', { p_user: id, p_role: role, p_active: active })),
    auditLog: async () => ok(await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(200)),
    myBookingLink: async me => {
      const rows = ok(await sb.from('booking_links').select('*').eq('user_id', me).eq('active', true).limit(1));
      return rows[0] || ok(await sb.from('booking_links').insert({ user_id: me }).select().single());
    },

    // public booking (no login)
    bookingInfo: async token => ok(await sb.rpc('booking_info', { p_token: token })),
    bookingSlots: async (token, from, days) => ok(await sb.rpc('booking_slots', { p_token: token, p_from: from, p_days: days })),
    book: async (token, name, phone, email, starts_at) => ok(await sb.rpc('book_meeting', { p_token: token, p_name: name, p_phone: phone, p_email: email, p_starts_at: starts_at })),
  };
}
