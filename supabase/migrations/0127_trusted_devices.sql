-- מכשירים מחוברים: מנהל רואה כל מכשיר שנכנס עם קוד ויכול לנתק אותו (אוראל 26/11)
-- "מכשיר מהימן" (Orel 2026-11-26: "ברגע שבן אדם שם את הקוד מהאפליקציה של גוגל הוא יוכל להיכנס קבוע אוטומטי מבלי לבקש קוד שוב").
-- After one full login (password + Google Authenticator code) the browser keeps its 2FA (aal2) Supabase session for good,
-- until "יציאה" on that device or a manager disconnects it here. Each such session = one trusted device (per browser).
-- Disconnecting deletes the auth session (and its refresh tokens, cascade): the device can no longer refresh, so within at
-- most one hour (access-token lifetime) it is back on the login screen and needs password + code again.
-- Only managers/admins (private.is_manager = active + aal2 + role admin/manager). Every disconnect goes to audit_log.

create or replace function public.mgr_devices()
returns table (session_id uuid, user_id uuid, full_name text, email text, device text, ip text, signed_in_at timestamptz, last_seen timestamptz, is_current boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select s.id, s.user_id, p.full_name, p.email::text, s.user_agent, host(s.ip),
           s.created_at, coalesce((s.refreshed_at at time zone 'UTC'), s.updated_at, s.created_at),
           s.id::text = coalesce(auth.jwt() ->> 'session_id', '')
    from auth.sessions s
    join public.profiles p on p.id = s.user_id
    where s.aal = 'aal2'
    order by p.full_name, coalesce((s.refreshed_at at time zone 'UTC'), s.updated_at, s.created_at) desc;
end $$;

create or replace function public.mgr_revoke_device(sid uuid)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare n int; who uuid;
begin
  if not private.is_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  select s.user_id into who from auth.sessions s where s.id = sid;
  delete from auth.sessions s where s.id = sid;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.audit_log (actor_id, action, table_name, record_id, details)
    values (auth.uid(), 'revoke_device', 'auth.sessions', sid::text, jsonb_build_object('user_id', who));
  end if;
  return n;
end $$;

-- all devices of one person (e.g. phone lost, employee left). Never the manager's own current device.
create or replace function public.mgr_revoke_user_devices(target uuid)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from auth.sessions s
  where s.user_id = target and s.id::text <> coalesce(auth.jwt() ->> 'session_id', '');
  get diagnostics n = row_count;
  insert into public.audit_log (actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'revoke_user_devices', 'auth.sessions', target::text, jsonb_build_object('count', n));
  return n;
end $$;

revoke all on function public.mgr_devices()                 from public, anon;
revoke all on function public.mgr_revoke_device(uuid)       from public, anon;
revoke all on function public.mgr_revoke_user_devices(uuid) from public, anon;
grant execute on function public.mgr_devices()                 to authenticated;
grant execute on function public.mgr_revoke_device(uuid)       to authenticated;
grant execute on function public.mgr_revoke_user_devices(uuid) to authenticated;
