-- 0201 work_in / work_out: local test (rolled back). psql -d myside_test -f tests/work-hours/work_in_out.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text, want text); grant all on r to authenticated;
delete from public.work_shifts; delete from public.work_shift_log;
create temp table d0 as select private.wk_day(now()) t; grant select on d0 to authenticated;

select pg_temp.as_('00000000-0000-0000-0000-00000000000d'); set local role authenticated;
insert into r select 'shon_forbidden', pg_temp.try($q$select public.work_in((select t - 1 from d0), '09:00')::text$q$), 'ERR:forbidden';
reset role;

select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'out_without_in', pg_temp.try($q$select public.work_out('17:00')::text$q$), 'ERR:no_open';
insert into r select 'in_future_day', pg_temp.try($q$select public.work_in((select t + 1 from d0), '09:00')::text$q$), 'ERR:bad_day';
insert into r select 'in_old_day', pg_temp.try($q$select public.work_in((select t - 91 from d0), '09:00')::text$q$), 'ERR:bad_day';
-- entry alone (yesterday 09:00): open row, nothing counted yet
insert into r select 'in_open', (public.work_in((select t - 1 from d0), '09:00')->'open'->>'start') is not null, 'true';
insert into r select 'in_twice', pg_temp.try($q$select public.work_in((select t - 1 from d0), '10:00')::text$q$), 'ERR:open_exists';
insert into r select 'out_before_in_is_next_day_too_long', pg_temp.try($q$select public.work_out('08:00')::text$q$), 'ERR:bad_time';
-- exit 17:30 -> 8:30 computed
insert into r select 'out_total', (select x->>'min' from jsonb_array_elements(public.work_out('17:30')->'recent') x where (x->>'d')::date = (select t - 1 from d0)), '510';
insert into r select 'closed', (public.work_me()->>'open') is null, 'true';
-- entry inside an existing row
insert into r select 'in_overlap', pg_temp.try($q$select public.work_in((select t - 1 from d0), '12:00')::text$q$), 'ERR:overlap';
-- night shift 3 days ago 22:00 -> 01:00
select public.work_in((select t - 3 from d0), '22:00');
insert into r select 'night', (select x->>'min' from jsonb_array_elements(public.work_out('01:00')->'recent') x where (x->>'d')::date = (select t - 3 from d0)), '180';
-- second row same day later (18:00 -> 20:00 yesterday) is fine
select public.work_in((select t - 1 from d0), '18:00');
insert into r select 'second_row', (select sum((x->>'min')::int)::text from jsonb_array_elements(public.work_out('20:00')->'recent') x where (x->>'d')::date = (select t - 1 from d0)), '630';
-- an entry whose exit would overlap a later row
select public.work_in((select t - 1 from d0), '17:45');
insert into r select 'out_overlap', pg_temp.try($q$select public.work_out('19:00')::text$q$), 'ERR:overlap';
reset role;
-- Mor does not see / close Tamara's open row
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'mor_no_open', pg_temp.try($q$select public.work_out('19:00')::text$q$), 'ERR:no_open';
reset role;
-- today: an entry in the future is refused
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
select public.work_unreport((public.work_me()->'open'->>'id')::bigint);
insert into r select 'in_future_time', pg_temp.try(format($q$select public.work_in(%L, %L)::text$q$, private.wk_day(now() + interval '2 hours'), to_char((now() + interval '2 hours') at time zone 'Asia/Jerusalem', 'HH24:MI'))), 'ERR:future';
reset role;
insert into r select 'log', (select string_agg(what, ',' order by id) from public.work_shift_log), 'add,fix,add,fix,add,fix,add,del';
insert into r select 'how_self', (select string_agg(distinct how, ',') from public.work_shifts), 'self';

select k, case when v is not distinct from want then 'ok' else 'FAIL got ' || coalesce(v, 'NULL') || ' want ' || want end res from r;
rollback;
