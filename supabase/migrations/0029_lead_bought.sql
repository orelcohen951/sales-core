-- 0029 (Orel 2026-11-18, 8 statuses, stage 3): "חוזה נחתם" = the client bought an apartment. The truth is Fireberry's
-- deal (עסקה) with a purchase date that did not drop (fb_deal_facts.bought_at, left_at empty), the same rule the company
-- dashboard counts closings by. Read-only; returns only clients the caller may see (private.can_see_lead), one row each:
-- [lead id, first purchase day (Israel)].
begin;
create or replace function public.lead_bought() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(q.lead, q.bday) order by q.lead), '[]') into res from (
    select d.lead, to_char(min(d.bought_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') bday
      from public.fb_deal_facts d join public.app_leads l on l.id = d.lead
     where d.bought_at is not null and d.left_at is null and private.can_see_lead(l.rep, l.coord, l.data)
     group by d.lead) q;
  return res;
end $$;
revoke all on function public.lead_bought() from public, anon;
grant execute on function public.lead_bought() to authenticated;
notify pgrst, 'reload schema';
commit;
