-- Fireberry -> live app leads (one-way, READ-ONLY on the Fireberry side).
-- The edge function fireberry-sync reads Fireberry and writes here with the service role, through
-- fb_upsert_lead only. Nothing in this file can write to Fireberry.
--   * fb_sync_config: one row. Sync is OFF until an admin turns it on (after checklist section ג).
--     Field names, status->stage map, source map and Fireberry user -> persona map live here, so they can be
--     set from the admin page after "בדיקת חיבור" without a code change.
--   * fb_upsert_lead: new lead -> full demo-shaped lead. Existing lead -> only Fireberry fields are refreshed;
--     everything the team did in the app (notes, tasks, stage, next step ...) is kept.
begin;

create table if not exists public.fb_sync_config(
  id           int primary key default 1 check (id = 1),
  enabled      boolean not null default false,
  first_run_max int not null default 10 check (first_run_max between 1 and 500),
  run_max      int not null default 200 check (run_max between 1 and 500),
  fields       jsonb not null default '{"name":"accountname","phone":"telephone1","email":"emailaddress1","status":"statuscode","source":"originatingleadcode","owner":"ownerid","created":"createdon","modified":"modifiedon"}',
  stage_map    jsonb not null default '{}',   -- {"<fireberry status value>": "new|noanswer|follow|contact|qualify|meeting|proposal|won"}
  source_map   jsonb not null default '{}',   -- {"<fireberry source value>": "fb|google|ig|ref|web|webinar"}
  user_map     jsonb not null default '{}',   -- {"<fireberry user id>": "<persona id>"}
  cursor_at    timestamptz,                   -- last Fireberry modifiedon synced
  discovered   jsonb,                         -- result of the last "בדיקת חיבור" (field list, status values, users; no client data)
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);
insert into public.fb_sync_config(id) values (1) on conflict (id) do nothing;

alter table public.fb_sync_config enable row level security;
alter table public.fb_sync_config force row level security;
revoke all on public.fb_sync_config from public, anon, authenticated;
grant select on public.fb_sync_config to authenticated;
grant select on public.fb_sync_config to service_role;
grant select, insert, update on public.sync_runs to service_role;
drop policy if exists fb_sync_config_read on public.fb_sync_config;
create policy fb_sync_config_read on public.fb_sync_config for select to authenticated using (private.is_admin());

drop trigger if exists audit_fb_sync_config on public.fb_sync_config;
create trigger audit_fb_sync_config after insert or update or delete on public.fb_sync_config
  for each row execute function private.audit_write();

-- admin changes settings only through this function (validated)
create or replace function public.admin_fb_config(p_enabled boolean, p_first_run_max int, p_fields jsonb,
                                                  p_stage_map jsonb, p_source_map jsonb, p_user_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text;
begin
  if not private.is_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_fields) <> 'object' or jsonb_typeof(p_stage_map) <> 'object'
     or jsonb_typeof(p_source_map) <> 'object' or jsonb_typeof(p_user_map) <> 'object' then raise exception 'bad config'; end if;
  for k, v in select * from jsonb_each_text(p_fields) loop
    if k not in ('name','phone','email','status','source','owner','rep','coord','created','modified') or v !~ '^[A-Za-z0-9_]{1,64}$' then raise exception 'bad field %', k; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_stage_map) loop
    if v not in ('new','noanswer','follow','contact','qualify','meeting','proposal','won') then raise exception 'bad stage %', v; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_source_map) loop
    if v not in ('fb','google','ig','ref','web','webinar') then raise exception 'bad source %', v; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_user_map) loop
    if not private.is_persona(v) then raise exception 'unknown persona %', v; end if;
  end loop;
  update public.fb_sync_config set enabled = p_enabled, first_run_max = coalesce(p_first_run_max, first_run_max),
    fields = p_fields, stage_map = p_stage_map, source_map = p_source_map, user_map = p_user_map,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
end $$;
revoke all on function public.admin_fb_config(boolean, int, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_fb_config(boolean, int, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- is the caller an admin with 2FA? (the edge function asks this with the caller's own token)
create or replace function public.fb_can_run() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_admin() $$;
revoke all on function public.fb_can_run() from public, anon;
grant execute on function public.fb_can_run() to authenticated;

-- ---------------------------------------------------------------- service role only (edge function)
create or replace function public.fb_upsert_lead(p_id text, p_init jsonb, p_fb jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare existed boolean;
begin
  if p_id !~ '^FB-[A-Za-z0-9-]{1,64}$' then raise exception 'bad id'; end if;
  select true into existed from public.app_leads where id = p_id;
  if existed then
    -- refresh only what Fireberry owns; keep the team's work in the app
    update public.app_leads set data = data || p_fb where id = p_id;
    return 'updated';
  end if;
  insert into public.app_leads(id, data) values (p_id, p_init || p_fb || jsonb_build_object('id', p_id));
  return 'inserted';
end $$;
revoke all on function public.fb_upsert_lead(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fb_upsert_lead(text, jsonb, jsonb) to service_role;

create or replace function public.fb_save_run_state(p_cursor timestamptz, p_discovered jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.fb_sync_config set cursor_at = coalesce(p_cursor, cursor_at), discovered = coalesce(p_discovered, discovered) where id = 1
$$;
revoke all on function public.fb_save_run_state(timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.fb_save_run_state(timestamptz, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
