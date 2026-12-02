-- 0099 (Orel 2026-11-24): the financial planner's dashboard (Snir). Read-only, nothing is written anywhere.
-- One row per Fireberry deal of type יד 1 / יד 2 (fb_deal_facts, the same table and the same definitions as the company
-- dashboard 0019/0020), so Snir's numbers are exactly the home tile's and the team table's:
--   closing  = a deal with a purchase day (bought_at, Israel day) whose process is not 7 (ירד מליווי) / 12 (ירד מפריסייל)
--              = company_dash_rows 'y1all' + 'y2all'
--   agreement = a deal whose linked meeting is "הגיע וחתם" (status 9), by the deal's creation day = company_dash_rows 'agr'
-- Who may call it: managers, and a persona that sees the financial planning (sees_finplan = Snir).
-- The client's name comes back only when the caller may see that client (can_see_lead); counts are always company-wide.
-- Row: [deal, lead (app id), dtype, process, created day, bought day, owner, meeting status, meeting seller, name]
create or replace function public.fp_dash() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_allowed() or not (private.is_manager() or private.sees_finplan()) then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(q.id, q.lead, q.dtype, q.process, q.dc, q.db, q.owner, q.mst, q.seller, q.name) order by q.dc desc, q.id), '[]') into res from (
    select d.deal_id id, private.lead_alias(d.lead) lead, d.dtype, coalesce(d.process, '') process,
           to_char(private.il_day(d.created_at), 'YYYY-MM-DD') dc, to_char(private.il_day(d.bought_at), 'YYYY-MM-DD') db, d.owner,
           m.status mst, x.seller,
           case when l.id is not null and private.can_see_lead(l.rep, l.coord, l.data) then l.data->>'name' end name
      from public.fb_deal_facts d
      left join public.fb_meet_dash m on m.fb_id = d.meet_id
      left join public.fb_meet_facts x on lower(x.fb_id) = d.meet_id
      left join public.app_leads l on l.id = private.lead_alias(d.lead)
     where d.dtype in ('1', '2')) q;
  return res;
end $$;
revoke all on function public.fp_dash() from public, anon;
grant execute on function public.fp_dash() to authenticated;
