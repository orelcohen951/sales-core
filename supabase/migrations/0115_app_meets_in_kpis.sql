-- 0115 (Orel 2026-11-25): "בר הרמבם / ליאור / משה דבש - תבדוק למה הם לא מופיעים במערכת שתמרה קבעה אותם ... תעשה סנכרון בכל מה שקבעו פגישה".
-- Meetings booked in our system (app_meets, 0068) were saved and attributed to the coordinator who booked them, but every
-- count screen (מדדי צוות, my dashboard, company dashboard + its tables, control-room month) read only the Fireberry mirror,
-- so a meeting Tamara booked here (Lior Rafael) was missing from "כל הפגישות שקבעה".
-- Fix, read-only on Fireberry (nothing is written to Fireberry or to the mirror tables):
--   private.meet_facts_all = fb_meet_facts + app_meets, private.meet_dash_all = fb_meet_dash + app_meets,
--   in the same columns (app rows get id 'app-<uuid>', status 3 נקבעה / 2 בוטלה, seller = owner, coordinator = who booked).
--   An app meeting is left out when Fireberry already has the same meeting (same client, or the same seller with no client,
--   within an hour), so nothing is counted twice.
-- The five count functions are patched IN PLACE from their live definition (only the two table names change), so any
-- later edit another thread made to them is kept. NOTE for later migrations: redefining these functions from an older file
-- (0016 / 0019 / 0020 / 0022 / 0026 / 0030) would drop app meetings again; read from private.meet_*_all instead.
begin;

create or replace view private.meet_facts_all as
  select f.fb_id, f.lead, f.start_at, f.status, f.mst, f.seller, f.coord, f.conf, f.first_seen, f.synced_at, f.created_at, f.created_by,
         f.modified_at, f.reason_nobuy, f.reason_cancel, f.follow_at, false as from_app
    from public.fb_meet_facts f
  union all
  select 'app-' || a.id::text, a.lead_id, a.start_at, case when a.status = 'cancel' then '2' else '3' end, null::text, a.owner, a.coord, null::text,
         a.created_at, null::timestamptz, a.created_at, a.coord, coalesce(a.cancelled_at, a.created_at), null::text, null::text, null::timestamptz, true
    from public.app_meets a
   where not exists (select 1 from public.fb_meet_facts f where f.lead = a.lead_id
                       and f.start_at > a.start_at - interval '1 hour' and f.start_at < a.start_at + interval '1 hour');

create or replace view private.meet_dash_all as
  select d.fb_id, d.atype, d.status, d.start_at, d.created_at, d.modified_at, d.lead, d.otc, d.synced_at, d.owner, d.coord, d.end_at, d.subject,
         false as from_app
    from public.fb_meet_dash d
  union all
  select 'app-' || a.id::text, a.atype, case when a.status = 'cancel' then '2' else '3' end, a.start_at, a.created_at, coalesce(a.cancelled_at, a.created_at),
         a.lead_id, null::text, null::timestamptz, a.owner, a.coord, a.end_at, a.subject, true
    from public.app_meets a
   where not exists (select 1 from public.fb_meet_dash d where (d.lead = a.lead_id or (d.lead is null and d.owner = a.owner))
                       and d.start_at > a.start_at - interval '1 hour' and d.start_at < a.start_at + interval '1 hour');

revoke all on private.meet_facts_all, private.meet_dash_all from public, anon, authenticated;

do $$
declare fn text; def text; n int;
begin
  foreach fn in array array['mgr_kpis', 'my_kpis', 'company_dash', 'company_dash_rows', 'center_month'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = fn;
    if def is null then raise exception 'missing function %', fn; end if;
    n := (select count(*) from regexp_matches(def, 'public\.fb_meet_(facts|dash)', 'g'));
    if n = 0 then raise notice '% already patched', fn; continue; end if;
    def := replace(replace(def, 'public.fb_meet_facts', 'private.meet_facts_all'), 'public.fb_meet_dash', 'private.meet_dash_all');
    execute def;
  end loop;
end $$;

-- check: no count function reads the Fireberry-only tables any more
select jsonb_build_object('ok', not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
         where s.nspname = 'public' and p.proname in ('mgr_kpis', 'my_kpis', 'company_dash', 'company_dash_rows', 'center_month')
           and pg_get_functiondef(p.oid) ~ 'public\.fb_meet_(facts|dash)'),
       'app_rows', (select count(*) from private.meet_facts_all where from_app)) as result;

commit;
