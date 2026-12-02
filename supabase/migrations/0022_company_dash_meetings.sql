-- 0022: company_dash() also returns 'mp', the type-301 meetings since 1.5.26 with status, seller and coordinator,
-- so the data screen ("נתונים") counts meetings exactly like the dashboard tiles (Fireberry's widgets) and per person.
-- Same function otherwise (copied from 0019, unchanged); still managers with 2FA only.
create or replace function public.company_dash() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := private.il_day(now());
  m0 date := date_trunc('month', private.il_day(now()))::date;
  mp date := (date_trunc('month', private.il_day(now())) - interval '1 month')::date;
  y0 date := date_trunc('year', private.il_day(now()))::date;
  d0 date := date '2026-05-01';
  res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  with
  nm as (select id, coalesce(data->>'name', '') name from public.app_leads),
  ld as (select f.lead id, private.il_day(f.created_at) d from public.fb_lead_facts f where f.status is not null and f.status <> '' and f.created_at is not null),
  mt as (select m.fb_id id, m.lead, m.status, private.il_day(m.created_at) dc, private.il_day(m.start_at) ds from public.fb_meet_dash m where m.atype = '301'),
  dl as (select d.deal_id id, d.lead, d.dtype, d.process, private.il_day(d.created_at) dc, private.il_day(d.bought_at) db,
                (select x.status from public.fb_meet_dash x where x.fb_id = d.meet_id) mst
           from public.fb_deal_facts d),
  ev as (
    select 'leads' k, id, id lead, d from ld
    union all select 'm_set', id, lead, dc from mt
    union all select 'm_held', id, lead, ds from mt where status in ('9', '8', '10')
    union all select 'm_future', id, lead, ds from mt where status = '3'
    union all select 'agr', id, lead, dc from dl where mst = '9' and dtype in ('1', '2')
    union all select 'fp', id, lead, dc from dl where mst = '9' and dtype = '3'
    union all select 'y1', id, lead, db from dl where dtype = '1' and process in ('5', '11')
    union all select 'y2', id, lead, db from dl where dtype = '2' and process in ('5', '11')
    -- for the history: every apartment bought, whatever stage the deal reached since (a June deal is "קיבל מפתח" by now), except dropped deals
    union all select 'y1all', id, lead, db from dl where dtype = '1' and coalesce(process, '') not in ('7', '12')
    union all select 'y2all', id, lead, db from dl where dtype = '2' and coalesce(process, '') not in ('7', '12')
    union all select 'drafts', id, lead, dc from dl where process in ('4', '10')
    union all select 'inproc', id, lead, dc from dl where process in ('1', '3', '9', '10')
  ),
  tile as (
    select case when k in ('drafts', 'inproc') or d >= m0 then k else k || '_prev' end tk,
           e.lead, e.d, n.name
      from ev e left join nm n on n.id = e.lead
     where k not in ('y1all', 'y2all')
       and ((k in ('drafts', 'inproc') and d >= y0 and d < (y0 + interval '1 year')::date)
         or (k not in ('drafts', 'inproc') and d >= mp and d < (m0 + interval '1 month')::date))
  )
  select jsonb_build_object(
    'at', now(), 'today', today, 'month', m0, 'prevMonth', mp, 'from', d0,
    'tiles', coalesce((select jsonb_object_agg(tk, x) from (
        select tk, jsonb_build_object('n', count(*), 'rows', jsonb_agg(jsonb_build_array(lead, name, d) order by d desc)) x from tile group by tk) q), '{}'),
    'days', coalesce((select jsonb_object_agg(k, x) from (
        select k, jsonb_object_agg(d, c) x from (select k, d, count(*) c from ev where d >= d0 and d <= today and k not in ('m_future', 'drafts', 'inproc') group by k, d) a group by k) q), '{}'),
    'targets', coalesce((select jsonb_object_agg(metric, jsonb_build_object('v', monthly, 'at', updated_at)) from public.company_targets), '{}'),
    -- every "פגישת אפיון ראשונית" since 1.5.26: [created day, meeting day, status, seller, coordinator], for the data screen
    'mp', coalesce((select jsonb_agg(jsonb_build_array(m.dc, m.ds, m.status, x.seller, x.coord) order by m.dc)
                      from (select fb_id, status, private.il_day(created_at) dc, private.il_day(start_at) ds from public.fb_meet_dash where atype = '301') m
                      left join public.fb_meet_facts x on lower(x.fb_id) = m.fb_id
                     where m.dc >= d0 or m.ds >= d0), '[]'),
    'synced', jsonb_build_object('leads', (select max(synced_at) from public.fb_lead_facts), 'meets', (select max(synced_at) from public.fb_meet_dash),
                                 'deals', (select max(synced_at) from public.fb_deal_facts))
  ) into res;
  return res;
end $$;
