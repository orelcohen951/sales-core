-- 0178/0198 work_report / work_unreport: local test (rolled back). psql -d myside_test -f tests/work-hours/work_report.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text, want text); grant all on r to authenticated;
delete from public.work_shifts; delete from public.work_shift_log;
create temp table ids(k text, id bigint); grant select on ids to authenticated;
create temp table d0 as select private.wk_day(now()) - 1 y, private.wk_day(now()) t; grant select on d0 to authenticated;

select pg_temp.as_('00000000-0000-0000-0000-00000000000d'); set local role authenticated;
insert into r select 'shon_forbidden', pg_temp.try($q$select public.work_report((select y from d0), '09:00', '17:00')::text$q$), 'ERR:forbidden';
reset role;

select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'report_yesterday', (select x->>'min' from jsonb_array_elements(public.work_report((select y from d0), '09:00', '17:30')->'recent') x limit 1), '510';
insert into r select 'overlap', pg_temp.try($q$select public.work_report((select y from d0), '17:00', '19:00')::text$q$), 'ERR:overlap';
insert into r select 'second_ok', jsonb_array_length(public.work_report((select y from d0), '18:00', '20:00')->'recent')::text, '2';
insert into r select 'too_long', pg_temp.try($q$select public.work_report((select y - 1 from d0), '06:00', '23:30')::text$q$), 'ERR:bad_time';
insert into r select 'old_day', pg_temp.try($q$select public.work_report((select t - 91 from d0), '09:00', '10:00')::text$q$), 'ERR:bad_day';
insert into r select 'future_day', pg_temp.try($q$select public.work_report((select t + 1 from d0), '09:00', '10:00')::text$q$), 'ERR:bad_day';
insert into r select 'night', (select x->>'min' from jsonb_array_elements(public.work_report((select t - 3 from d0), '22:00', '01:00')->'recent') x where (x->>'d')::date = (select t - 3 from d0)), '180';
insert into r select 'day_40_back', (select x->>'min' from jsonb_array_elements(public.work_report((select t - 40 from d0), '09:00', '13:00')->'recent') x where (x->>'d')::date = (select t - 40 from d0)), null;
reset role;
insert into ids select 'first', min(id) from public.work_shifts;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'fix_own', (select x->>'min' from jsonb_array_elements(public.work_report((select y from d0), '08:00', '16:00', (select id from ids where k = 'first'))->'recent') x where x->>'id' = (select id::text from ids where k = 'first')), '480';
reset role;
-- Mor cannot touch Tamara's report
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'mor_fix_other', pg_temp.try($q$select public.work_report((select y from d0), '08:00', '16:00', (select id from ids where k = 'first'))::text$q$), 'ERR:not_found';
insert into r select 'mor_del_other', pg_temp.try($q$select public.work_unreport((select id from ids where k = 'first'))::text$q$), 'ERR:not_found';
reset role;
-- 0198: an old-button open row no longer blocks (counts 1 minute) and is not closed by a report
insert into public.work_shifts(persona, start_at) values ('dana', private.wk_ts((select t from d0), '00:05'));
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'open_not_blocking', (public.work_report((select t from d0), '00:10', '00:20')->>'open') is not null, 'true';
reset role;
insert into r select 'mor_two_rows', (select count(*)::text from public.work_shifts where persona = 'dana'), '2';
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
reset role;
insert into ids select 'last', max(id) from public.work_shifts where persona = 'shiran';
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'unreport_40_back', jsonb_array_length(public.work_unreport((select id from ids where k = 'last'))->'recent')::text, '3';
reset role;
insert into r select 'log', (select string_agg(what, ',' order by id) from public.work_shift_log), 'add,add,add,add,fix,add,del';
insert into r select 'how_self', (select string_agg(distinct how, ',') from public.work_shifts where end_at is not null), 'self';

select k, case when v is not distinct from want then 'ok' else 'FAIL got ' || coalesce(v, 'NULL') || ' want ' || want end res from r;
rollback;
