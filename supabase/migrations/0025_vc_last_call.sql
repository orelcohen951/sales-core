-- 2026-11-17: "how long since each person last made a phone call" (Orel). Manager-only (aal2 via is_manager).
-- Per persona: start time of the last OUTGOING call (any outcome, answered or not), the last answered call, the last incoming call.
-- Voice Center pushes a call when it ENDS, so a call in progress shows up only after hang-up.
begin;
create or replace function public.vc_last_calls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('who', persona, 'out', last_out, 'ans', last_ans, 'inc', last_in, 'outToday', out_today) order by persona), '[]') into res
  from (
    select c.persona,
           max(c.at) filter (where c.direction = 'out' and c.cdr_type not in (9)) last_out,
           max(c.at) filter (where c.direction = 'out' and c.cdr_type not in (9) and c.answered) last_ans,
           max(c.at) filter (where c.direction = 'in') last_in,
           count(*) filter (where c.direction = 'out' and c.cdr_type not in (9)
                              and c.at >= (date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem')) out_today
    from public.vc_calls c
    where c.persona is not null and c.at > now() - interval '30 days'
    group by c.persona
  ) x;
  return res;
end $$;
revoke all on function public.vc_last_calls() from public, anon;
grant execute on function public.vc_last_calls() to authenticated;
notify pgrst, 'reload schema';
commit;
