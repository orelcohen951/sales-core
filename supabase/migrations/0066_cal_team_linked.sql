-- 0066 (Orel 2026-11-22, critical): "פגישות היום זה אך ורק פגישות שמקושרות יחד עם לקוח. כל מה שלא מקושר עם לקוח לא נחשב פגישה."
-- cal_team rows get a 10th value: is this appointment linked to a client. It is true even when the viewer may not see
-- which client (the name stays hidden), so a coordinator's "today's meetings" counts the same meetings a manager's does.
-- Unlinked appointments (personal calendar events) stay in the calendar as busy time only and never count as meetings.
begin;

create or replace function public.cal_team(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array(m.fb_id, m.start_at, m.end_at, m.owner, m.coord, m.atype, m.status,
           case when ok then m.lead end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end,
           m.lead is not null) order by m.start_at)
    from public.fb_meet_dash m
    left join public.app_leads l on l.id = m.lead
    cross join lateral (select case when m.lead is null then private.sees_all()
                                    else coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) end as ok) v
    where m.start_at >= a and m.start_at < b and m.owner is not null
      and coalesce(m.subject, '') !~* '^\s*cancell?ed'), '[]'::jsonb);
end $$;
revoke all on function public.cal_team(date, date) from public, anon;
grant execute on function public.cal_team(date, date) to authenticated;

commit;
