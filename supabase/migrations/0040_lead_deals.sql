-- 0040 (was 0039; applied in prod 2026-11-19 16:30 UTC) (Orel 2026-11-19, "דשבורד לקוחות בליווי", phase 1 of the financial-planning workstream): every Fireberry deal
-- (עסקה, 1016) of the clients the caller may see, so the dashboard can place each client in its track and stage by itself.
-- READ-ONLY on Fireberry. Returns only clients the caller may see (private.can_see_lead), one row per deal:
-- [lead, deal id, type (1 יד 1 / 2 יד 2 / 3 תכנון פיננסי), process code, process name, project code, project name,
--  created (UTC ISO), last status change (UTC ISO; falls back to modified / created), owner]
begin;
create or replace function public.lead_deals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(d.lead, d.deal_id, d.dtype, d.process,
           (select p.name from public.fb_picklist p where p.field = 'deal_process' and p.value = d.process),
           d.project,
           (select p.name from public.fb_picklist p where p.field = 'deal_project' and p.value = d.project),
           to_char(d.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           to_char(coalesce(d.status_changed_at, d.modified_at, d.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           d.owner) order by d.lead, d.created_at), '[]') into res
    from public.fb_deal_facts d join public.app_leads l on l.id = d.lead
   where private.can_see_lead(l.rep, l.coord, l.data);
  return res;
end $$;
revoke all on function public.lead_deals() from public, anon;
grant execute on function public.lead_deals() to authenticated;
notify pgrst, 'reload schema';
commit;
