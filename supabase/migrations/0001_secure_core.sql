-- My Side live system: secure core schema
-- Principles:
--   * Fireberry is the source of truth. Synced tables are written ONLY by the sync job (service role).
--   * Deny by default: RLS is enabled AND forced on every table; anon has no access at all.
--   * Every data access requires: active user + 2FA session (aal2).
--   * Users see only their own clients; managers/admins see all; finance sees clients with a deal.
--   * Sensitive financial data is reachable only through an audited function.
--   * Audit log is append-only: nobody (including admins via the API) can edit or delete it.

begin;

-- ---------------------------------------------------------------------------
-- Schemas: "private" holds helpers that must NOT be exposed through the API.
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- Remove default grants Supabase gives to API roles on new objects in public.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Roles inside the app
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('admin', 'manager', 'sales', 'coordinator', 'finance');

create table public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  full_name         text not null,
  role              public.app_role not null default 'sales',
  active            boolean not null default true,
  fireberry_user_id text unique,
  created_at        timestamptz not null default now(),
  deactivated_at    timestamptz
);

-- ---------------------------------------------------------------------------
-- Synced from Fireberry (read-only for users)
-- ---------------------------------------------------------------------------
create table public.clients (
  id                    uuid primary key default gen_random_uuid(),
  fireberry_id          text not null unique,
  owner_id              uuid references public.profiles(id),
  full_name             text not null,
  phone                 text,
  email                 text,
  lead_stage            text,
  process_status        text,
  source                text,
  city                  text,
  fireberry_created_at  timestamptz,
  fireberry_updated_at  timestamptz,
  synced_at             timestamptz not null default now()
);
create index on public.clients(owner_id);

-- Sensitive: never selectable directly. Access only via public.get_client_financials().
create table public.client_financials (
  client_id          uuid primary key references public.clients(id) on delete cascade,
  monthly_income     numeric,
  equity             numeric,
  mortgage_approval  numeric,
  notes              text,
  synced_at          timestamptz not null default now()
);

create table public.meetings (
  id            uuid primary key default gen_random_uuid(),
  fireberry_id  text not null unique,
  client_id     uuid not null references public.clients(id) on delete cascade,
  owner_id      uuid references public.profiles(id),
  starts_at     timestamptz,
  status        text,
  kind          text,
  synced_at     timestamptz not null default now()
);
create index on public.meetings(client_id);
create index on public.meetings(owner_id);

create table public.deals (
  id            uuid primary key default gen_random_uuid(),
  fireberry_id  text not null unique,
  client_id     uuid not null references public.clients(id) on delete cascade,
  owner_id      uuid references public.profiles(id),
  product       text,
  amount        numeric,
  status        text,
  synced_at     timestamptz not null default now()
);
create index on public.deals(client_id);

-- ---------------------------------------------------------------------------
-- Local work layer (the only thing users write)
-- ---------------------------------------------------------------------------
create table public.activities (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients(id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles(id),
  kind        text not null check (kind in ('note','call','next_step','task')),
  body        text not null check (length(body) <= 4000),
  due_at      timestamptz,
  done        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index on public.activities(client_id);

-- ---------------------------------------------------------------------------
-- Audit log (append-only) and sync bookkeeping
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  action      text not null,
  table_name  text,
  record_id   text,
  details     jsonb
);
create index on public.audit_log(at);
create index on public.audit_log(actor_id);

create table public.sync_runs (
  id          bigint generated always as identity primary key,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  object      text,
  fetched     int,
  upserted    int,
  error       text
);

-- ---------------------------------------------------------------------------
-- Helper functions (private, security definer, fixed search_path)
-- ---------------------------------------------------------------------------
create or replace function private.is_mfa() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

create or replace function private.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.active
$$;

-- "Allowed to touch data at all": logged in, active, and 2FA verified.
create or replace function private.is_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and private.is_mfa()
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.active)
$$;

create or replace function private.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_role() in ('admin','manager')
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_role() = 'admin'
$$;

create or replace function private.can_see_client(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.my_role() in ('admin','manager')
    or exists (select 1 from public.clients c where c.id = cid and c.owner_id = auth.uid())
    or exists (select 1 from public.meetings m where m.client_id = cid and m.owner_id = auth.uid())
    or (private.my_role() = 'finance' and exists (select 1 from public.deals d where d.client_id = cid))
  )
$$;

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security: enable + force everywhere
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.clients           enable row level security;
alter table public.client_financials enable row level security;
alter table public.meetings          enable row level security;
alter table public.deals             enable row level security;
alter table public.activities        enable row level security;
alter table public.audit_log         enable row level security;
alter table public.sync_runs         enable row level security;

alter table public.profiles          force row level security;
alter table public.clients           force row level security;
alter table public.client_financials force row level security;
alter table public.meetings          force row level security;
alter table public.deals             force row level security;
alter table public.activities        force row level security;
alter table public.audit_log         force row level security;
alter table public.sync_runs         force row level security;

-- API roles: nothing by default
revoke all on all tables in schema public from anon, authenticated;

-- authenticated: read-only on synced data, controlled writes on activities
grant select on public.profiles, public.clients, public.meetings, public.deals to authenticated;
grant select, insert on public.activities to authenticated;
grant update (done, body, due_at) on public.activities to authenticated;
grant select on public.audit_log to authenticated;  -- policy limits it to admins
-- client_financials and sync_runs: no grant at all to authenticated

create policy profiles_read on public.profiles for select to authenticated
  using (private.is_allowed() and (id = auth.uid() or private.is_manager()));

create policy clients_read on public.clients for select to authenticated
  using (private.can_see_client(id));

create policy meetings_read on public.meetings for select to authenticated
  using (private.can_see_client(client_id));

create policy deals_read on public.deals for select to authenticated
  using (private.can_see_client(client_id));

create policy activities_read on public.activities for select to authenticated
  using (private.can_see_client(client_id));

create policy activities_insert on public.activities for insert to authenticated
  with check (private.can_see_client(client_id) and author_id = auth.uid());

create policy activities_update_own on public.activities for update to authenticated
  using (author_id = auth.uid() and private.can_see_client(client_id))
  with check (author_id = auth.uid());

create policy audit_admin_read on public.audit_log for select to authenticated
  using (private.is_admin());

-- ---------------------------------------------------------------------------
-- Audit triggers on every write
-- ---------------------------------------------------------------------------
create or replace function private.audit_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rid text;
begin
  rid := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'), (to_jsonb(new) ->> 'client_id'));
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, rid,
          case when tg_op = 'UPDATE'
               then jsonb_build_object('changed',
                    (select jsonb_object_agg(k, v) from jsonb_each(to_jsonb(new)) as n(k, v)
                     where to_jsonb(old) -> k is distinct from v))
               else null end);
  return coalesce(new, old);
end $$;

create trigger audit_profiles   after insert or update or delete on public.profiles          for each row execute function private.audit_write();
create trigger audit_clients    after insert or update or delete on public.clients           for each row execute function private.audit_write();
create trigger audit_financials after insert or update or delete on public.client_financials for each row execute function private.audit_write();
create trigger audit_meetings   after insert or update or delete on public.meetings          for each row execute function private.audit_write();
create trigger audit_deals      after insert or update or delete on public.deals             for each row execute function private.audit_write();
create trigger audit_activities after insert or update or delete on public.activities        for each row execute function private.audit_write();

-- Append-only: block UPDATE/DELETE/TRUNCATE on audit_log for everyone except a superuser
create or replace function private.audit_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_no_update before update or delete on public.audit_log
  for each row execute function private.audit_immutable();
create trigger audit_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_immutable();

-- ---------------------------------------------------------------------------
-- Audited RPCs (the only way to reach sensitive data / exports / admin actions)
-- ---------------------------------------------------------------------------
create or replace function public.open_client(cid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if not private.can_see_client(cid) then
    insert into public.audit_log(actor_id, action, table_name, record_id) values (auth.uid(), 'denied_view', 'clients', cid::text);
    raise exception 'not allowed';
  end if;
  select to_jsonb(c) into result from public.clients c where c.id = cid;
  insert into public.audit_log(actor_id, action, table_name, record_id) values (auth.uid(), 'view', 'clients', cid::text);
  return result;
end $$;

create or replace function public.get_client_financials(cid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  -- financial data: owner of the client, manager/admin, or finance. Not meeting-only coordinators.
  if not (private.is_allowed() and (
          private.my_role() in ('admin','manager','finance')
       or exists (select 1 from public.clients c where c.id = cid and c.owner_id = auth.uid()))) then
    insert into public.audit_log(actor_id, action, table_name, record_id) values (auth.uid(), 'denied_view', 'client_financials', cid::text);
    raise exception 'not allowed';
  end if;
  select to_jsonb(f) - 'client_id' into result from public.client_financials f where f.client_id = cid;
  insert into public.audit_log(actor_id, action, table_name, record_id) values (auth.uid(), 'view_financials', 'client_financials', cid::text);
  return result;
end $$;

-- Export: managers/admins only, capped, always logged.
create or replace function public.export_clients(max_rows int default 500) returns setof public.clients
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_manager() then
    insert into public.audit_log(actor_id, action, table_name) values (auth.uid(), 'denied_export', 'clients');
    raise exception 'export allowed for managers only';
  end if;
  if max_rows > 2000 then max_rows := 2000; end if;
  select count(*) into n from public.clients;
  insert into public.audit_log(actor_id, action, table_name, details)
  values (auth.uid(), 'export', 'clients', jsonb_build_object('rows', least(n, max_rows)));
  return query select * from public.clients order by full_name limit max_rows;
end $$;

-- Admin: change role / deactivate (instant revoke: every policy checks active=true)
create or replace function public.admin_set_user(target uuid, new_role public.app_role, is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  if target = auth.uid() and (not is_active or new_role <> 'admin') then
    raise exception 'admins cannot demote or deactivate themselves';
  end if;
  update public.profiles
     set role = new_role,
         active = is_active,
         deactivated_at = case when is_active then null else now() end
   where id = target;
end $$;

revoke all on function public.open_client(uuid)                from public, anon;
revoke all on function public.get_client_financials(uuid)      from public, anon;
revoke all on function public.export_clients(int)              from public, anon;
revoke all on function public.admin_set_user(uuid, public.app_role, boolean) from public, anon;
grant execute on function public.open_client(uuid)             to authenticated;
grant execute on function public.get_client_financials(uuid)   to authenticated;
grant execute on function public.export_clients(int)           to authenticated;
grant execute on function public.admin_set_user(uuid, public.app_role, boolean) to authenticated;

commit;
