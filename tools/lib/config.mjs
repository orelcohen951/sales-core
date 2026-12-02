// Business configuration: validation + SQL seed generation.
// A business is described by one JSON file (see businesses/*.json). It must never contain secrets.

export const PERMISSIONS = ['see_all', 'edit_all', 'assign', 'approve_delete', 'manage_settings',
  'manage_users', 'see_finance', 'book_for_others', 'see_reports', 'export'];
export const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'multiselect', 'bool', 'phone', 'email', 'url'];
export const TRIGGERS = ['lead_created', 'stage_entered', 'meeting_booked', 'meeting_reminder', 'no_activity'];
export const CHANNELS = ['whatsapp', 'email', 'sms'];
const KEY = /^[a-z][a-z0-9_]{1,40}$/;
const ROLE_KEY = /^[a-z][a-z0-9_]{1,30}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Anything that looks like a credential is refused: secrets go to Edge Function secrets only.
const SECRET_KEY_NAME = /(api[_-]?key|token|secret|password|passwd|service[_-]?role|private[_-]?key|client[_-]?secret)/i;
const SECRET_VALUE = /(sk-ant-|sk-[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}\.|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}|xox[bp]-)/;

export function findSecrets(obj, path = '$') {
  const hits = [];
  if (Array.isArray(obj)) obj.forEach((v, i) => hits.push(...findSecrets(v, `${path}[${i}]`)));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (SECRET_KEY_NAME.test(k) && v !== '' && v != null && typeof v !== 'boolean') hits.push(`${path}.${k}`);
      hits.push(...findSecrets(v, `${path}.${k}`));
    }
  } else if (typeof obj === 'string' && SECRET_VALUE.test(obj)) hits.push(path);
  return hits;
}

export function validate(cfg) {
  const e = [];
  const need = (cond, msg) => { if (!cond) e.push(msg); };
  const uniq = (arr, name) => {
    const seen = new Set();
    for (const x of arr) { if (seen.has(x.key)) e.push(`${name}: duplicate key "${x.key}"`); seen.add(x.key); }
    return seen;
  };
  need(cfg && typeof cfg === 'object', 'config must be an object');
  if (!cfg || typeof cfg !== 'object') return e;

  for (const p of findSecrets(cfg)) e.push(`secret-looking value at ${p}: secrets never go in the config file`);

  need(typeof cfg.slug === 'string' && /^[a-z0-9][a-z0-9-]{2,40}$/.test(cfg.slug), 'slug: lowercase letters, digits, dashes (3-40)');
  const b = cfg.business || {};
  need(typeof b.name === 'string' && b.name.trim().length > 1, 'business.name is required');
  for (const [k, v] of Object.entries(b.colors || {})) need(COLOR.test(v), `business.colors.${k} must be #RRGGBB`);
  if (b.locale) need(['he', 'en'].includes(b.locale), 'business.locale must be he or en');
  if (b.email_from_address) need(EMAIL.test(b.email_from_address), 'business.email_from_address is not an email');

  const roles = cfg.roles || [];
  need(roles.length > 0, 'roles: at least one role');
  const roleKeys = uniq(roles, 'roles');
  need(roleKeys.has('admin'), 'roles: a role with key "admin" is required');
  for (const r of roles) {
    need(ROLE_KEY.test(r.key || ''), `roles: bad key "${r.key}"`);
    need(!!r.label, `roles.${r.key}: label required`);
    for (const p of r.permissions || []) need(PERMISSIONS.includes(p), `roles.${r.key}: unknown permission "${p}"`);
  }

  const stages = cfg.stages || [];
  const stageKeys = uniq(stages, 'stages');
  for (const s of stages) {
    need(KEY.test(s.key || ''), `stages: bad key "${s.key}"`);
    need(!!s.label, `stages.${s.key}: label required`);
    need(['open', 'won', 'lost', undefined].includes(s.kind), `stages.${s.key}: kind must be open/won/lost`);
    if (s.color) need(COLOR.test(s.color), `stages.${s.key}: color must be #RRGGBB`);
  }
  need(stages.some(s => (s.kind || 'open') === 'open'), 'stages: at least one open stage');
  need(stages.some(s => s.kind === 'won'), 'stages: at least one won stage');
  need(stages.some(s => s.kind === 'lost'), 'stages: at least one lost stage');

  const lr = cfg.lost_reasons || [];
  uniq(lr, 'lost_reasons');
  need(lr.length > 0, 'lost_reasons: at least one (a lost stage requires a reason)');
  const sourceKeys = uniq(cfg.sources || [], 'sources');
  for (const s of cfg.sources || []) need(KEY.test(s.key || ''), `sources: bad key "${s.key}"`);
  uniq(cfg.products || [], 'products');
  for (const p of cfg.products || []) need(typeof p.price === 'number' && p.price >= 0, `products.${p.key}: price must be a number >= 0`);

  uniq(cfg.custom_fields || [], 'custom_fields');
  for (const f of cfg.custom_fields || []) {
    need(KEY.test(f.key || ''), `custom_fields: bad key "${f.key}"`);
    need(FIELD_TYPES.includes(f.type), `custom_fields.${f.key}: type must be one of ${FIELD_TYPES.join(', ')}`);
    if (['select', 'multiselect'].includes(f.type)) need(Array.isArray(f.options) && f.options.length > 0, `custom_fields.${f.key}: options required`);
    if (f.required_from_stage) need(stageKeys.has(f.required_from_stage), `custom_fields.${f.key}: unknown stage "${f.required_from_stage}"`);
  }

  const users = cfg.users || [];
  need(cfg.admin && EMAIL.test(cfg.admin.email || '') && cfg.admin.full_name, 'admin: full_name and email required');
  const emails = new Set([cfg.admin?.email?.toLowerCase()]);
  for (const u of users) {
    need(EMAIL.test(u.email || ''), `users: bad email "${u.email}"`);
    need(roleKeys.has(u.role), `users.${u.email}: unknown role "${u.role}"`);
    need(!emails.has(u.email?.toLowerCase()), `users: duplicate email ${u.email}`);
    emails.add(u.email?.toLowerCase());
  }

  for (const r of cfg.routing || []) {
    need(!!(r.role || r.user_email), 'routing: each rule needs role or user_email');
    if (r.role) need(roleKeys.has(r.role), `routing: unknown role "${r.role}"`);
    if (r.user_email) need(emails.has(r.user_email.toLowerCase()), `routing: unknown user ${r.user_email}`);
    if (r.source) need(sourceKeys.has(r.source), `routing: unknown source "${r.source}"`);
  }

  const tplKeys = uniq(cfg.templates || [], 'templates');
  for (const t of cfg.templates || []) {
    need(CHANNELS.includes(t.channel), `templates.${t.key}: channel must be ${CHANNELS.join('/')}`);
    need(!!t.body, `templates.${t.key}: body required`);
  }
  uniq(cfg.automations || [], 'automations');
  for (const a of cfg.automations || []) {
    need(TRIGGERS.includes(a.trigger), `automations.${a.key}: unknown trigger "${a.trigger}"`);
    need(tplKeys.has(a.template), `automations.${a.key}: unknown template "${a.template}"`);
    if (a.stage) need(stageKeys.has(a.stage), `automations.${a.key}: unknown stage "${a.stage}"`);
  }
  for (const i of cfg.integrations || []) need(!!(i.key && i.provider), 'integrations: key and provider required');
  for (const t of cfg.targets || []) {
    need(['new_leads', 'meetings_held', 'won', 'revenue'].includes(t.metric), `targets: bad metric "${t.metric}"`);
    if (t.user_email) need(emails.has(t.user_email.toLowerCase()), `targets: unknown user ${t.user_email}`);
  }
  return e;
}

// ---------------------------------------------------------------------------
// SQL generation (config only; users are created through the Auth API, see setup)
// ---------------------------------------------------------------------------
const q = v => v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const qj = v => `${q(JSON.stringify(v))}::jsonb`;
const qa = arr => `array[${(arr || []).map(q).join(',')}]::text[]`;
const n = v => (v === null || v === undefined ? 'null' : Number(v));
const bool = (v, d) => (v === undefined ? d : !!v) ? 'true' : 'false';

export function configSql(cfg) {
  const b = cfg.business, out = [];
  out.push('-- Generated by tools/new-business.mjs from the business config. Config only, no users, no data.');
  out.push('begin;');
  out.push(`set local app.bypass_delete_guard = 'off';`);
  const set = {
    business_name: q(b.name), short_name: q(b.short_name || b.name), logo_url: q(b.logo_url),
    locale: q(b.locale || 'he'), timezone: q(b.timezone || 'Asia/Jerusalem'), currency: q(b.currency || 'ILS'),
    vat_percent: n(b.vat_percent ?? 18), email_from_name: q(b.email_from_name || b.name),
    email_from_address: q(b.email_from_address), site_url: q(b.site_url),
    require_mfa: bool(cfg.security?.require_mfa, true), search_opens_card: bool(cfg.security?.search_opens_card, true),
  };
  out.push(`update public.settings set ${Object.entries(set).map(([k, v]) => `${k} = ${v}`).join(', ')}` +
    (b.colors ? `, colors = colors || ${qj(b.colors)}` : '') +
    (cfg.booking ? `, booking = booking || ${qj(cfg.booking)}` : '') +
    (cfg.features ? `, features = features || ${qj(cfg.features)}` : '') + ' where id = 1;');

  out.push('delete from public.automations; delete from public.message_templates; delete from public.routing_rules;',
    'delete from public.custom_fields; delete from public.products; delete from public.sources;',
    'delete from public.lost_reasons; delete from public.integrations; delete from public.targets;');
  out.push('-- stages/roles are upserted (profiles and leads reference them)');

  cfg.roles.forEach((r, i) => out.push(
    `insert into public.roles(key,label,permissions,receives_leads,sort) values (${q(r.key)},${q(r.label)},${qa(r.permissions)},${bool(r.receives_leads, false)},${i}) ` +
    `on conflict (key) do update set label=excluded.label, permissions=excluded.permissions, receives_leads=excluded.receives_leads, sort=excluded.sort;`));
  out.push(`delete from public.roles where key not in (${cfg.roles.map(r => q(r.key)).join(',')}) and not exists (select 1 from public.profiles p where p.role = roles.key);`);

  cfg.stages.forEach((s, i) => out.push(
    `insert into public.stages(key,label,kind,sort,color,max_days,active) values (${q(s.key)},${q(s.label)},${q(s.kind || 'open')},${(i + 1) * 10},${q(s.color || '#8899AA')},${n(s.max_days)},true) ` +
    `on conflict (key) do update set label=excluded.label, kind=excluded.kind, sort=excluded.sort, color=excluded.color, max_days=excluded.max_days, active=true;`));
  out.push(`update public.stages set active = false where key not in (${cfg.stages.map(s => q(s.key)).join(',')});`);

  (cfg.lost_reasons || []).forEach((r, i) => out.push(`insert into public.lost_reasons(key,label,sort) values (${q(r.key)},${q(r.label)},${i});`));
  (cfg.sources || []).forEach(s => out.push(`insert into public.sources(key,label) values (${q(s.key)},${q(s.label)});`));
  (cfg.products || []).forEach((p, i) => out.push(
    `insert into public.products(key,label,price,price_includes_vat,sort) values (${q(p.key)},${q(p.label)},${n(p.price)},${bool(p.price_includes_vat, false)},${i});`));
  (cfg.custom_fields || []).forEach((f, i) => out.push(
    `insert into public.custom_fields(key,label,type,options,required_from_stage,section,sort,show_in_list) values (` +
    `${q(f.key)},${q(f.label)},${q(f.type)},${qj(f.options || [])},${q(f.required_from_stage)},${q(f.section || 'פרטים נוספים')},${i},${bool(f.show_in_list, false)});`));
  (cfg.templates || []).forEach(t => out.push(
    `insert into public.message_templates(key,channel,label,subject,body,provider_template_name) values (` +
    `${q(t.key)},${q(t.channel)},${q(t.label || t.key)},${q(t.subject)},${q(t.body)},${q(t.provider_template_name)});`));
  (cfg.automations || []).forEach(a => out.push(
    `insert into public.automations(key,label,trigger,stage,delay_minutes,template_key,active) values (` +
    `${q(a.key)},${q(a.label || a.key)},${q(a.trigger)},${q(a.stage)},${n(a.delay_minutes || 0)},${q(a.template)},false);`));
  (cfg.integrations || []).forEach(i => out.push(
    `insert into public.integrations(key,provider,enabled,config) values (${q(i.key)},${q(i.provider)},false,${qj(i.config || {})});`));
  out.push('-- every automation and integration starts OFF; turn on from the Settings screen after testing.');
  out.push('commit;');
  return out.join('\n') + '\n';
}

// SQL that needs the users to exist (routing rules by user, targets). Run after users are created.
export function peopleSql(cfg) {
  const out = ['begin;'];
  (cfg.routing || []).forEach((r, i) => out.push(
    `insert into public.routing_rules(sort,source,assign_to_role,assign_to_user) values (${i},${q(r.source)},${q(r.role)},` +
    (r.user_email ? `(select id from public.profiles where lower(email) = lower(${q(r.user_email)}))` : 'null') + ');'));
  (cfg.targets || []).forEach(t => out.push(
    `insert into public.targets(month,user_id,metric,value) values (${q(t.month + '-01')}::date,` +
    (t.user_email ? `(select id from public.profiles where lower(email) = lower(${q(t.user_email)}))` : 'null') +
    `,${q(t.metric)},${n(t.value)});`));
  out.push('commit;');
  return out.join('\n') + '\n';
}

// Local test only: fake auth users + profiles (on Supabase this is done through the Auth admin API).
export function localUsersSql(cfg) {
  const all = [{ ...cfg.admin, role: 'admin' }, ...(cfg.users || [])];
  return ['begin;', ...all.map(u =>
    `with u as (insert into auth.users(email) values (${q(u.email.toLowerCase())}) returning id) ` +
    `insert into public.profiles(id,full_name,email,role) select id,${q(u.full_name)},${q(u.email.toLowerCase())},${q(u.role)} from u;`),
    'commit;'].join('\n') + '\n';
}
