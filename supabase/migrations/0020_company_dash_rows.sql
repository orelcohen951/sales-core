-- 0020: the records behind each number of the company dashboard (drill-down), managers only with 2FA.
-- company_dash_rows(key, from, to) returns every record that company_dash() counts for that key in [from, to),
-- with the same definitions (kept identical; a security test checks that each tile's count equals its row count).
-- Keys: leads, m_set, m_held, m_future, agr, fp, y1, y2, y1all, y2all, drafts, inproc.
-- Each row: lead (app lead id), name, d (the date the key counts by), plus the record's own facts:
--   meetings: meeting status, seller, coordinator, created day, meeting day
--   deals: deal type, process, owner, created day, purchase day, amount (סכום עסקה)
create or replace function public.company_dash_rows(p_key text, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key not in ('leads', 'm_set', 'm_held', 'm_future', 'agr', 'fp', 'y1', 'y2', 'y1all', 'y2all', 'drafts', 'inproc') then raise exception 'key'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  with
  ld as (select f.lead id, private.il_day(f.created_at) d from public.fb_lead_facts f
          where f.status is not null and f.status <> '' and f.created_at is not null),
  mt as (select m.fb_id id, m.lead, m.status, private.il_day(m.created_at) dc, private.il_day(m.start_at) ds, x.seller, x.coord
           from public.fb_meet_dash m left join public.fb_meet_facts x on lower(x.fb_id) = m.fb_id where m.atype = '301'),
  dl as (select d.deal_id id, d.lead, d.dtype, d.process, d.owner, d.amount, private.il_day(d.created_at) dc, private.il_day(d.bought_at) db,
                (select x.status from public.fb_meet_dash x where x.fb_id = d.meet_id) mst
           from public.fb_deal_facts d),
  ev as (
    select 'leads' k, id, id lead, d, 'L' kind from ld
    union all select 'm_set', id, lead, dc, 'M' from mt
    union all select 'm_held', id, lead, ds, 'M' from mt where status in ('9', '8', '10')
    union all select 'm_future', id, lead, ds, 'M' from mt where status = '3'
    union all select 'agr', id, lead, dc, 'D' from dl where mst = '9' and dtype in ('1', '2')
    union all select 'fp', id, lead, dc, 'D' from dl where mst = '9' and dtype = '3'
    union all select 'y1', id, lead, db, 'D' from dl where dtype = '1' and process in ('5', '11')
    union all select 'y2', id, lead, db, 'D' from dl where dtype = '2' and process in ('5', '11')
    union all select 'y1all', id, lead, db, 'D' from dl where dtype = '1' and coalesce(process, '') not in ('7', '12')
    union all select 'y2all', id, lead, db, 'D' from dl where dtype = '2' and coalesce(process, '') not in ('7', '12')
    union all select 'drafts', id, lead, dc, 'D' from dl where process in ('4', '10')
    union all select 'inproc', id, lead, dc, 'D' from dl where process in ('1', '3', '9', '10')
  ),
  pk as (select field, value, name from public.fb_picklist)
  select coalesce(jsonb_agg(r order by (r->>'d') desc, r->>'id'), '[]') into res from (
    select case e.kind
      when 'L' then jsonb_build_object('id', e.id, 'lead', e.lead, 'd', e.d)
      when 'M' then jsonb_build_object('id', e.id, 'lead', e.lead, 'd', e.d, 'st', coalesce((select name from pk where field = 'meet_status' and value = m.status), m.status),
                                       'seller', m.seller, 'coord', m.coord, 'cr', m.dc, 'at', m.ds)
      else jsonb_build_object('id', e.id, 'lead', e.lead, 'd', e.d, 'st', coalesce((select name from pk where field = 'deal_process' and value = x.process), x.process),
                              'ty', coalesce((select name from pk where field = 'deal_type' and value = x.dtype), x.dtype), 'owner', x.owner,
                              'cr', x.dc, 'at', x.db, 'am', x.amount)
      end || jsonb_build_object('name', n.data->>'name') r
      from ev e left join mt m on e.kind = 'M' and m.id = e.id left join dl x on e.kind = 'D' and x.id = e.id
      left join public.app_leads n on n.id = e.lead
     where e.k = p_key and e.d >= p_from and e.d < p_to) q;
  return res;
end $$;
revoke all on function public.company_dash_rows(text, date, date) from public, anon;
grant execute on function public.company_dash_rows(text, date, date) to authenticated;
