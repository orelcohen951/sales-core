-- Analytics screens ("נתונים והמרות", "איכות לידים לפי מקור") read real Fireberry facts, not demo-era events.
-- One compact snapshot per load, managers only. Days are Israel calendar days.
--   L: [created day, source index, flags, enrolled day, closed day, dropped day]
--      flags: 1 contacted, 2 meeting, 4 arrived, 8 enrolled (נרשם לליווי), 16 closed (סגר דירה), 32 dropped (נפל מליווי), 64 invalid, 128 not relevant
--      enrolled day = signing date: first move to 53/51/52 (or a meeting marked signed); Fireberry's sale date field is empty
--   M: [meeting day, Fireberry meeting status, seller, coordinator]  (meetings linked to a client)
begin;

create or replace function public.fb_analytics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), lf as (
    select f.lead, f.status, f.created_at, coalesce(s.n, f.source, 'לא ידוע') sname,
      (select min(m.start_at) from public.fb_meet_facts m where m.lead = f.lead and m.status = '9') meet9,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead) had_meet,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead and m.status in ('1','9','10')) held,
      (select min(g.at) filter (where g.to_status in ('51','52','53')) from public.fb_status_log g where g.lead = f.lead) g_enr,
      (select min(g.at) filter (where g.to_status = '51') from public.fb_status_log g where g.lead = f.lead) g_close,
      (select min(g.at) filter (where g.to_status = '52') from public.fb_status_log g where g.lead = f.lead) g_drop,
      f.status_changed_at, f.sale_at, f.arrived_at
    from public.fb_lead_facts f left join src s on s.v = f.source
  ), lx as (
    select *,
      (status in ('51','52','53') or sale_at is not null or meet9 is not null) enr,
      to_char(created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') cday
    from lf
  ), names as (
    select sname, (row_number() over (order by count(*) desc) - 1)::int i from lx group by sname
  )
  select jsonb_build_object(
    'at', now(),
    'S', (select jsonb_agg(sname order by i) from names),
    'L', (select jsonb_agg(jsonb_build_array(
            lx.cday, n.i,
            (case when lx.status is distinct from '6' and lx.status is distinct from '50' then 1 else 0 end)
            | (case when lx.had_meet or lx.status in ('9','51','52','53') or lx.enr then 2 else 0 end)
            | (case when lx.arrived_at is not null or lx.held or lx.enr then 4 else 0 end)
            | (case when lx.enr then 8 else 0 end)
            | (case when lx.status = '51' then 16 else 0 end)
            | (case when lx.status = '52' then 32 else 0 end)
            | (case when lx.status = '50' then 64 else 0 end)
            | (case when lx.status = '10' then 128 else 0 end),
            case when lx.enr then to_char(coalesce(lx.sale_at, least(lx.g_enr, lx.meet9), lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '51' then to_char(coalesce(lx.g_close, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '52' then to_char(coalesce(lx.g_drop, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end))
          from lx join names n using (sname) where lx.cday is not null),
    'M', (select jsonb_agg(jsonb_build_array(to_char(m.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD'), m.status, m.seller, m.coord))
          from public.fb_meet_facts m where m.start_at is not null)
  ) into res;
  return res;
end $$;
revoke all on function public.fb_analytics() from public, anon;
grant execute on function public.fb_analytics() to authenticated;

notify pgrst, 'reload schema';
commit;
