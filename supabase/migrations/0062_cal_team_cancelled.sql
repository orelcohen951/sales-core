-- 0062 (2026-11-22): team calendar, events a personal calendar cancelled.
-- Google-calendar events that were cancelled reach Fireberry with the subject "CANCELLED" but often keep an open status.
-- They are not busy time, so cal_team leaves them out (about 150 since 15/11). Nothing else changes.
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
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end) order by m.start_at)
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
