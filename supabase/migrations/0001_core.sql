-- Sales Core: generic white-label sales CRM — core schema.
-- Nothing here is business-specific. Every business-specific thing (name, colors,
-- roles, pipeline stages, lost reasons, sources, products, custom fields,
-- templates, integrations) lives in configuration tables and is seeded per business.
--
-- Security principles
--   * Deny by default: RLS enabled AND forced on every table; anon gets nothing
--     except two narrow SECURITY DEFINER RPCs (branding for the login screen, public booking).
--   * Every data access requires an active profile, and 2FA (aal2) unless the
--     business explicitly turned require_mfa off.
--   * Permissions come from the role's permission list, never from user names.
--   * Audit log is append-only.

begin;

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, anon;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ===========================================================================
-- 1. CONFIGURATION (seeded per business, edited from the Settings screen)
-- ===========================================================================

create table public.settings (
  id                 int primary key default 1 check (id = 1),
  business_name      text not null default 'העסק שלי',
  short_name         text not null default 'CRM',
  logo_url           text,
  colors             jsonb not null default '{"primary":"#1F4E79","accent":"#2E86AB","bg":"#F6F7F9"}',
  locale             text not null default 'he' check (locale in ('he','en')),
  timezone           text not null default 'Asia/Jerusalem',
  currency           text not null default 'ILS',
  vat_percent        numeric not null default 18,
  email_from_name    text,
  email_from_address text,
  site_url           text,
  require_mfa        boolean not null default true,
  search_opens_card  boolean not null default true,   -- anyone may open a card found via search (audited)
  booking            jsonb not null default '{"slot_minutes":45,"days_ahead":60,"min_notice_hours":3,"work_days":[0,1,2,3,4],"day_start":"09:00","day_end":"18:00"}',
  features           jsonb not null default '{"booking":true,"deals":true,"targets":true,"whatsapp":false,"automations":false,"call_ai":false}',
  updated_at         timestamptz not null default now()
);
insert into public.settings default values;

-- Permission catalog (fixed by the code). Roles are lists of these.
create table public.permissions (
  key   text primary key,
  label text not null
);
insert into public.permissions(key, label) values
  ('see_all',         'רואה את כל הלקוחות'),
  ('edit_all',        'עורך כל לקוח'),
  ('assign',          'משייך לקוחות לעובדים'),
  ('approve_delete',  'מאשר מחיקת לקוחות'),
  ('manage_settings', 'עורך הגדרות מערכת'),
  ('manage_users',    'מנהל משתמשים ותפקידים'),
  ('see_finance',     'רואה עסקאות וסכומים'),
  ('book_for_others', 'קובע פגישות ליומן של אחרים'),
  ('see_reports',     'רואה דוחות חברה'),
  ('export',          'מייצא נתונים');

create table public.roles (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  label       text not null,
  permissions text[] not null default '{}',
  receives_leads boolean not null default false,  -- can be picked by lead routing
  sort        int not null default 0
);

create table public.stages (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label      text not null,
  kind       text not null default 'open' check (kind in ('open','won','lost')),
  sort       int not null,
  color      text not null default '#8899AA',
  max_days   int,                     -- optional SLA: days a lead may sit in this stage
  active     boolean not null default true
);

create table public.lost_reasons (
  key text primary key, label text not null, sort int not null default 0, active boolean not null default true
);

create table public.sources (
  key text primary key, label text not null, active boolean not null default true
);

create table public.products (
  key text primary key, label text not null, price numeric not null default 0 check (price >= 0),
  price_includes_vat boolean not null default false, active boolean not null default true, sort int not null default 0
);

create table public.custom_fields (
  key            text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label          text not null,
  type           text not null check (type in ('text','textarea','number','date','select','multiselect','bool','phone','email','url')),
  options        jsonb not null default '[]',     -- for select/multiselect: ["a","b"]
  required_from_stage text references public.stages(key) on update cascade on delete set null,
  section        text not null default 'פרטים נוספים',
  sort           int not null default 0,
  show_in_list   boolean not null default false,
  active         boolean not null default true
);

create table public.routing_rules (
  id             bigint generated always as identity primary key,
  sort           int not null default 0,
  source         text references public.sources(key) on delete cascade,   -- null = any source
  assign_to_role text references public.roles(key) on update cascade on delete cascade,
  assign_to_user uuid,                                                     -- fixed user (FK added below)
  active         boolean not null default true,
  check (assign_to_role is not null or assign_to_user is not null)
);

create table public.message_templates (
  key        text primary key,
  channel    text not null check (channel in ('whatsapp','email','sms')),
  label      text not null,
  subject    text,
  body       text not null,
  provider_template_name text,          -- e.g. approved WhatsApp template name
  active     boolean not null default true
);

create table public.automations (
  key           text primary key,
  label         text not null,
  trigger       text not null check (trigger in ('lead_created','stage_entered','meeting_booked','meeting_reminder','no_activity')),
  stage         text references public.stages(key) on update cascade on delete cascade,
  delay_minutes int not null default 0 check (delay_minutes >= 0),
  template_key  text references public.message_templates(key) on update cascade,
  active        boolean not null default false    -- every automation starts OFF
);

-- Integration switches + NON-secret config only. Secrets live in Edge Function secrets.
create table public.integrations (
  key      text primary key,            -- whatsapp | email | calendar | telephony | esign | crm_sync | ads | ai
  provider text not null,               -- e.g. meta_cloud, resend, google, none
  enabled  boolean not null default false,
  config   jsonb not null default '{}',
  check (not (config ?| array['api_key','token','secret','password','access_token','service_role']))
);

-- ===========================================================================
-- 2. PEOPLE
-- ===========================================================================

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  email       text,
  phone       text,
  role        text not null references public.roles(key) on update cascade,
  active      boolean not null default true,
  color       text not null default '#2E86AB',
  created_at  timestamptz not null default now()
);
alter table public.routing_rules
  add constraint routing_rules_user_fk foreign key (assign_to_user) references public.profiles(id) on delete cascade;

create table public.targets (
  id      bigint generated always as identity primary key,
  month   date not null check (extract(day from month) = 1),
  user_id uuid references public.profiles(id) on delete cascade,  -- null = company target
  metric  text not null check (metric in ('new_leads','meetings_held','won','revenue')),
  value   numeric not null check (value >= 0),
  unique nulls not distinct (month, user_id, metric)
);

-- ===========================================================================
-- 3. WORK DATA
-- ===========================================================================

create table public.leads (
  id               uuid primary key default gen_random_uuid(),
  full_name        text not null check (length(trim(full_name)) > 0),
  phone            text,
  email            text,
  source           text references public.sources(key) on update cascade,
  stage            text not null references public.stages(key) on update cascade,
  lost_reason      text references public.lost_reasons(key) on update cascade,
  owner_id         uuid references public.profiles(id),
  coordinator_id   uuid references public.profiles(id),
  custom           jsonb not null default '{}' check (jsonb_typeof(custom) = 'object'),
  next_step        text,
  next_step_at     timestamptz,
  stage_changed_at timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index on public.leads(owner_id);
create index on public.leads(coordinator_id);
create index on public.leads(stage);
create index on public.leads(created_at);
create index on public.leads(phone);

create table public.lead_access (            -- card opened via search (audited grant)
  lead_id uuid references public.leads(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  granted_at timestamptz not null default now(),
  primary key (lead_id, user_id)
);

create table public.notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads(id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles(id),
  body       text not null check (length(body) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index on public.notes(lead_id);

create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid references public.leads(id) on delete cascade,
  assignee_id uuid not null references public.profiles(id),
  title       text not null,
  due_at      timestamptz,
  done_at     timestamptz,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.tasks(assignee_id) where done_at is null;

create table public.meetings (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid references public.leads(id) on delete cascade,
  owner_id   uuid not null references public.profiles(id),
  title      text not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  location   text,
  kind       text not null default 'client' check (kind in ('client','internal')),
  status     text not null default 'scheduled' check (status in ('scheduled','held','no_show','cancelled')),
  booked_via text not null default 'app' check (booked_via in ('app','public','import')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index on public.meetings(owner_id, starts_at);
create index on public.meetings(lead_id);

create table public.meeting_guests (
  meeting_id uuid references public.meetings(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  primary key (meeting_id, user_id)
);

create table public.deals (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads(id) on delete cascade,
  product_key text not null references public.products(key) on update cascade,
  amount      numeric not null check (amount >= 0),
  status      text not null default 'open' check (status in ('open','signed','paid','cancelled')),
  signed_at   timestamptz,
  paid_amount numeric not null default 0 check (paid_amount >= 0),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.deals(lead_id);

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid references public.leads(id) on delete cascade,
  channel     text not null check (channel in ('whatsapp','email','sms')),
  direction   text not null check (direction in ('in','out')),
  body        text,
  template_key text,
  status      text not null default 'queued' check (status in ('queued','sent','delivered','read','failed','received','test')),
  provider_id text,
  error       text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index on public.messages(lead_id, created_at);

create table public.automation_queue (
  id             bigint generated always as identity primary key,
  automation_key text not null references public.automations(key) on delete cascade,
  lead_id        uuid not null references public.leads(id) on delete cascade,
  meeting_id     uuid references public.meetings(id) on delete cascade,
  run_at         timestamptz not null,
  done_at        timestamptz,
  result         text,
  unique (automation_key, lead_id, meeting_id)
);
create index on public.automation_queue(run_at) where done_at is null;

create table public.activities (
  id         bigint generated always as identity primary key,
  lead_id    uuid not null references public.leads(id) on delete cascade,
  actor_id   uuid,
  kind       text not null,
  data       jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.activities(lead_id, created_at);

create table public.delete_requests (
  id           uuid primary key default gen_random_uuid(),
  lead_id      uuid not null references public.leads(id) on delete cascade,
  requested_by uuid not null default auth.uid() references public.profiles(id),
  reason       text not null,
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);

create table public.booking_links (
  token     text primary key default encode(gen_random_bytes(18), 'hex'),
  user_id   uuid not null references public.profiles(id) on delete cascade,
  title     text not null default 'פגישת היכרות',
  active    boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid,
  action     text not null,
  table_name text,
  row_id     text,
  details    jsonb not null default '{}'
);

create table private.rr_state (          -- round-robin pointer per role
  role_key text primary key,
  last_user uuid
);

commit;
