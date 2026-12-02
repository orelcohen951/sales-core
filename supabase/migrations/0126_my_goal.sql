-- 0126 (Orel 2026-11-25): "היעד שלי" replaces "השכר שלי" for the team, no money at all.
-- Mor's target is כניסות לליווי and Snir's is closings, both counted company-wide (Orel 23/11, same as the home tiles and the
-- managers' team table). company_dash_rows is managers only and returns names, so the team gets COUNTS ONLY here,
-- with exactly the same definitions as company_dash_rows 'agr' and 'y1all' + 'y2all'. Read-only, nothing is written.
create or replace function public.my_goal(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  with dl as (select d.dtype, d.process, private.il_day(d.created_at) dc, private.il_day(d.bought_at) db,
                     (select x.status from private.meet_dash_all x where x.fb_id = d.meet_id) mst
                from public.fb_deal_facts d)
  select jsonb_build_object(
    'agr',   (select count(*) from dl where mst = '9' and dtype in ('1', '2') and dc >= p_from and dc < p_to),
    'deals', (select count(*) from dl where dtype in ('1', '2') and coalesce(process, '') not in ('7', '12') and db >= p_from and db < p_to))
  into res;
  return res;
end $$;
revoke all on function public.my_goal(date, date) from public, anon;
grant execute on function public.my_goal(date, date) to authenticated;
