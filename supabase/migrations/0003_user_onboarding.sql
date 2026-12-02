-- New users: every auth user gets a profile automatically, INACTIVE until an admin activates it.
-- An invited person who signs in before activation sees nothing (all policies require active=true).
begin;

alter table public.profiles add column if not exists email text;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name, email, role, active)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
          new.email, 'sales', false)
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Who am I (works even before activation, so the app can show "waiting for approval").
create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role, 'active', p.active,
                            'mfa', private.is_mfa())
  from public.profiles p where p.id = auth.uid()
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

commit;
