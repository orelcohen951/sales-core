-- 0056 (Orel 2026-11-21): "השכר שלי" for the team on real data. Coordinators' pay (Orel's Excel "חישוב שכר מתאמים")
-- includes their working hours. Orel: no daily report. The month's hours start at the planned 166 and the person can update
-- the number by hand whenever they want (a manager can too); the forecast follows it.
-- Who sees what: a manager reads and writes every row; a team member reads and writes only the rows of their own
-- personas, and only for the current or the previous month (a paid month cannot be changed later by the employee).
-- No direct table access: two security-definer RPCs (2FA + active profile enforced by private.is_allowed / is_manager).
begin;

create table if not exists public.pay_hours(
  persona    text not null references public.app_personas(id),
  month      text not null check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  hours      numeric(6,2) not null check (hours >= 0 and hours <= 400),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (persona, month)
);
alter table public.pay_hours enable row level security;
alter table public.pay_hours force row level security;
revoke all on public.pay_hours from public, anon, authenticated;

drop trigger if exists audit_pay_hours on public.pay_hours;
create trigger audit_pay_hours after insert or update or delete on public.pay_hours
  for each row execute function private.audit_write();

-- {persona: hours} for one month ('YYYY-MM'): everyone for a manager, only my own personas otherwise
create or replace function public.pay_hours_get(p_month text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(h.persona, h.hours) from public.pay_hours h
                   where h.month = p_month and (private.is_manager() or h.persona = any(private.my_personas()))), '{}');
end $$;

-- one month's hours; p_hours null removes the row (back to the planned 166)
create or replace function public.pay_hours_set(p_persona text, p_month text, p_hours numeric) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare cur text := to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM');
        prev text := to_char((now() at time zone 'Asia/Jerusalem') - interval '1 month', 'YYYY-MM');
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.app_personas where id = p_persona and app_role in ('coord', 'seller')) then raise exception 'unknown persona'; end if;
  if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'month'; end if;
  if not private.is_manager() then
    if not (p_persona = any(private.my_personas())) then raise exception 'forbidden' using errcode = '42501'; end if;
    if p_month not in (cur, prev) then raise exception 'month'; end if;
  end if;
  if p_hours is null then delete from public.pay_hours where persona = p_persona and month = p_month; return; end if;
  if p_hours < 0 or p_hours > 400 then raise exception 'hours'; end if;
  insert into public.pay_hours(persona, month, hours) values (p_persona, p_month, p_hours)
  on conflict (persona, month) do update set hours = excluded.hours, updated_at = now(), updated_by = auth.uid();
end $$;

revoke all on function public.pay_hours_get(text) from public, anon;
revoke all on function public.pay_hours_set(text, text, numeric) from public, anon;
grant execute on function public.pay_hours_get(text) to authenticated;
grant execute on function public.pay_hours_set(text, text, numeric) to authenticated;

commit;
notify pgrst, 'reload schema';
