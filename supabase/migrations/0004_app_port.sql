-- Port of the full demo app (MySide-Sales.html) to the live system.
-- The demo keeps one state object S in the browser. Here it is split so the server can enforce access:
--   app_leads  : one row per lead/client (S.leads[i]) -- row level security by the lead's rep / coordinator
--   app_state  : the other top-level keys of S (pay model, targets, calendar, projects, ...)
--   app_events : real activity events (S.events) -- append-only
-- Each login is mapped to one or more app personas (the demo's USERS ids). Shon has two (seller + coordinator).
-- Sample data only until checklist section ג passes.
begin;

-- ---------------------------------------------------------------- personas
create table if not exists public.app_personas(
  id           text primary key,
  app_role     text not null check (app_role in ('manager','seller','coord')),
  sees_finplan boolean not null default false   -- the demo lets Snir (yossi) see every lead in financial planning
);
insert into public.app_personas(id, app_role, sees_finplan) values
  ('orel','manager',false), ('or','manager',false),
  ('dana','seller',false), ('yossi','seller',true), ('michal','seller',false),
  ('shiran','coord',false), ('omer','coord',false)
on conflict (id) do nothing;
alter table public.app_personas enable row level security;
alter table public.app_personas force row level security;
revoke all on public.app_personas from public, anon, authenticated;

alter table public.profiles add column if not exists app_users text[] not null default '{}';

create or replace function private.my_personas() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.app_users from public.profiles p where p.id = auth.uid() and p.active), '{}'::text[])
$$;

create or replace function private.sees_finplan() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_personas a where a.id = any(private.my_personas()) and a.sees_finplan)
$$;

create or replace function private.can_see_lead(rep text, coord text, d jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.is_manager()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
    or (private.sees_finplan() and (d ? 'fp' or d ->> 'stage' in ('meeting','proposal','won')))
  )
$$;

create or replace function private.is_persona(x text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_personas a where a.id = x)
$$;

-- a lead may only be written so that the writer still owns it (or by a manager)
create or replace function private.can_write_lead(rep text, coord text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.is_manager()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
  )
$$;

-- ---------------------------------------------------------------- leads
create table if not exists public.app_leads(
  id         text primary key check (id ~ '^[A-Za-z0-9_.-]{1,80}$'),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 2000000),
  rep        text generated always as (data ->> 'rep') stored,
  coord      text generated always as (data ->> 'coord') stored,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create index if not exists app_leads_rep on public.app_leads(rep);
create index if not exists app_leads_coord on public.app_leads(coord);

create or replace function private.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists app_leads_stamp on public.app_leads;
create trigger app_leads_stamp before insert or update on public.app_leads
  for each row execute function private.stamp();

alter table public.app_leads enable row level security;
alter table public.app_leads force row level security;
revoke all on public.app_leads from public, anon, authenticated;
grant select, delete on public.app_leads to authenticated;
grant insert (id, data) on public.app_leads to authenticated;
grant update (data) on public.app_leads to authenticated;

drop policy if exists app_leads_read on public.app_leads;
create policy app_leads_read on public.app_leads for select to authenticated
  using (private.can_see_lead(rep, coord, data));
drop policy if exists app_leads_insert on public.app_leads;
create policy app_leads_insert on public.app_leads for insert to authenticated
  with check (private.can_write_lead(data ->> 'rep', data ->> 'coord'));
drop policy if exists app_leads_update on public.app_leads;
create policy app_leads_update on public.app_leads for update to authenticated
  using (private.can_see_lead(rep, coord, data))
  with check (private.can_see_lead(data ->> 'rep', data ->> 'coord', data));
drop policy if exists app_leads_delete on public.app_leads;
create policy app_leads_delete on public.app_leads for delete to authenticated
  using (private.is_manager());

drop trigger if exists audit_app_leads on public.app_leads;
create trigger audit_app_leads after insert or update or delete on public.app_leads
  for each row execute function private.audit_write();

-- ---------------------------------------------------------------- other state keys
create table if not exists public.app_state(
  key        text primary key check (key ~ '^[A-Za-z0-9_]{1,40}$'),
  data       jsonb not null check (pg_column_size(data) < 8000000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
drop trigger if exists app_state_stamp on public.app_state;
create trigger app_state_stamp before insert or update on public.app_state
  for each row execute function private.stamp();

-- keys that sellers and coordinators change while working; every other key (pay model, targets,
-- automations, questionnaire, contract templates, ...) can only be changed by a manager
create or replace function private.state_key_shared(k text) returns boolean
language sql immutable set search_path = '' as $$
  select k = any(array['notifs','cal','gcal','interest','planHist','lqHist','autoRuns','aiSorted','live','tour',
                       'pj','pjSc','projects2','objections','dormant','referrals'])
$$;

alter table public.app_state enable row level security;
alter table public.app_state force row level security;
revoke all on public.app_state from public, anon, authenticated;
grant select on public.app_state to authenticated;
grant insert (key, data) on public.app_state to authenticated;
grant update (data) on public.app_state to authenticated;
grant delete on public.app_state to authenticated;

drop policy if exists app_state_read on public.app_state;
create policy app_state_read on public.app_state for select to authenticated
  using (private.is_allowed());
drop policy if exists app_state_insert on public.app_state;
create policy app_state_insert on public.app_state for insert to authenticated
  with check (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)));
drop policy if exists app_state_update on public.app_state;
create policy app_state_update on public.app_state for update to authenticated
  using (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)))
  with check (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)));
drop policy if exists app_state_delete on public.app_state;
create policy app_state_delete on public.app_state for delete to authenticated
  using (private.is_manager());

drop trigger if exists audit_app_state on public.app_state;
create trigger audit_app_state after insert or update or delete on public.app_state
  for each row execute function private.audit_write();

-- ---------------------------------------------------------------- events (append-only)
create table if not exists public.app_events(
  id         bigint generated always as identity primary key,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 4000),
  u          text generated always as (data ->> 'u') stored,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid()
);
alter table public.app_events enable row level security;
alter table public.app_events force row level security;
revoke all on public.app_events from public, anon, authenticated;
grant select, delete on public.app_events to authenticated;
grant insert (data) on public.app_events to authenticated;

drop policy if exists app_events_read on public.app_events;
create policy app_events_read on public.app_events for select to authenticated
  using (private.is_allowed());
drop policy if exists app_events_insert on public.app_events;
create policy app_events_insert on public.app_events for insert to authenticated
  with check (private.is_allowed() and created_by = auth.uid()
              and private.is_persona(data ->> 'u'));
drop policy if exists app_events_delete on public.app_events;
create policy app_events_delete on public.app_events for delete to authenticated
  using (private.is_manager());

drop trigger if exists audit_app_events on public.app_events;
create trigger audit_app_events after insert or delete on public.app_events
  for each row execute function private.audit_write();

-- ---------------------------------------------------------------- who am I (now with personas)
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role, 'active', p.active,
                            'mfa', private.is_mfa(), 'app_users', p.app_users)
  from public.profiles p where p.id = auth.uid()
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- ---------------------------------------------------------------- admin: map a login to personas
create or replace function public.admin_set_personas(target uuid, personas text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.app_role; bad text;
begin
  if not private.is_admin() then raise exception 'not allowed'; end if;
  select role into r from public.profiles where id = target;
  if r is null then raise exception 'no such user'; end if;
  select x into bad from unnest(personas) x where not exists (select 1 from public.app_personas a where a.id = x) limit 1;
  if bad is not null then raise exception 'unknown persona %', bad; end if;
  if r not in ('admin','manager') and exists (select 1 from public.app_personas a where a.id = any(personas) and a.app_role = 'manager')
    then raise exception 'manager persona needs a manager login'; end if;
  if exists (select 1 from public.profiles p where p.id <> target and p.active and p.app_users && personas)
    then raise exception 'persona already belongs to another user'; end if;
  update public.profiles set app_users = personas where id = target;
end $$;
revoke all on function public.admin_set_personas(uuid, text[]) from public, anon;
grant execute on function public.admin_set_personas(uuid, text[]) to authenticated;

grant execute on all functions in schema private to authenticated;

commit;
