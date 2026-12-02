-- 0052 (Orel 2026-11-20): "החזרה לחיים" screen. Read-only helper for managers: per lead, the last outgoing call,
-- the last answered call and how many outgoing calls Voice Center has (history starts 2026-11-01).
-- Nothing is written anywhere; Fireberry is not touched. Managers only (private.is_manager includes 2FA + active).
create or replace function public.revive_calls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(x.lead_id, jsonb_build_array(x.last_out, x.last_ans, x.n_out, x.last_in)), '{}') into res
  from (
    select c.lead_id,
           max(c.at) filter (where c.direction = 'out') last_out,
           max(c.at) filter (where c.answered and c.duration > 0) last_ans,
           count(*) filter (where c.direction = 'out') n_out,
           max(c.at) filter (where c.direction = 'in') last_in
    from public.vc_calls c
    where c.lead_id is not null and c.cdr_type not in (9) and c.direction in ('in', 'out')
    group by c.lead_id
  ) x;
  return jsonb_build_object('since', '2026-11-01', 'now', now(), 'calls', res);
end $$;
revoke all on function public.revive_calls() from public, anon;
grant execute on function public.revive_calls() to authenticated;

notify pgrst, 'reload schema';
