-- Orel 2026-11-15: only a manager may delete a project in "פרויקטים ודירות".
-- Projects live in app_state key 'pj' ({projects:[...], log, shares}). Sellers must keep writing that key
-- (quick tours, logs, share links), so the rule is enforced on the content: a non-manager write to 'pj'
-- may add or change projects but may not drop any project id that was there before.
-- Every write to app_state is already recorded in audit_log (trigger audit_app_state).
begin;

create or replace function private.pj_no_delete_unless_manager() returns trigger
language plpgsql security definer set search_path = '' as $$
declare gone text;
begin
  -- only app users (PostgREST role 'authenticated'/'anon') are limited; server-side maintenance is not
  if new.key <> 'pj' or coalesce(current_setting('role', true), 'none') not in ('authenticated', 'anon')
     or private.is_manager() then return new; end if;
  select o.id into gone
  from jsonb_array_elements(coalesce(old.data -> 'projects', '[]'::jsonb)) as e(p),
       lateral (select e.p ->> 'id' as id) o
  where o.id is not null
    and not exists (select 1 from jsonb_array_elements(coalesce(new.data -> 'projects', '[]'::jsonb)) n(p)
                    where n.p ->> 'id' = o.id)
  limit 1;
  if gone is not null then
    raise exception 'only a manager can delete a project (%)', gone using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists app_state_pj_delete_guard on public.app_state;
create trigger app_state_pj_delete_guard before update on public.app_state
  for each row execute function private.pj_no_delete_unless_manager();

commit;
