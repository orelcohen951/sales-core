-- 0170 work hours (clock in/out): local test (rolled back). psql -d myside_test -f tests/work-hours/work_hours.sql
-- every row of the result must say ok
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text, want text); grant all on r to authenticated;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000000077', 'nona@example.test') on conflict do nothing;
insert into public.profiles(id, full_name, role, active, app_users) values ('00000000-0000-0000-0000-000000000077', 'נונה', 'sales', true, '{nona}')
  on conflict (id) do update set app_users = '{nona}', active = true;
update public.profiles set full_name = 'תמרה' where id = '00000000-0000-0000-0000-00000000000e';
delete from public.work_shifts;

-- Shon (no clock) is refused, gets can=false
select pg_temp.as_('00000000-0000-0000-0000-00000000000d'); set local role authenticated;
insert into r select 'shon_me', public.work_me()->>'can', 'false';
insert into r select 'shon_start', pg_temp.try($q$select public.work_start()::text$q$), 'ERR:forbidden';
insert into r select 'shon_month', pg_temp.try($q$select public.work_month(null)::text$q$), 'ERR:forbidden';
insert into r select 'no_direct_table', pg_temp.try($q$select count(*)::text from public.work_shifts$q$), 'ERR:permission denied for table work_shifts';
reset role;

-- Tamara starts, a second tap does nothing, stops
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'tam_can', public.work_me()->>'can', 'true';
insert into r select 'tam_start', (public.work_start()->'open') is not null, 'true';
insert into r select 'tam_start_twice', (public.work_start()->'open'->>'id') = (public.work_me()->'open'->>'id'), 'true';
insert into r select 'tam_month_forbidden', pg_temp.try($q$select public.work_month(null)::text$q$), 'ERR:forbidden';
insert into r select 'tam_fix_forbidden', pg_temp.try($q$select public.work_add('shiran', now() - interval '2 hours', now() - interval '1 hour')::text$q$), 'ERR:forbidden';
reset role;
-- pretend she started 3h ago
update public.work_shifts set start_at = date_trunc('minute', now()) - interval '3 hours' where persona = 'shiran';
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'tam_stop', public.work_stop(null)->'open', 'null';
insert into r select 'tam_today_min', ((public.work_me()->>'today_min')::int between 179 and 181)::text, 'true';
insert into r select 'tam_stop_again', public.work_stop(null)->'open', 'null';
reset role;

-- forgot to close yesterday: start is refused (open_stale), stop without time refused (need_end), with a time works
insert into public.work_shifts(persona, start_at) values ('dana', date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem' - interval '14 hours');
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'mor_stale', public.work_me()->'open'->>'stale', 'true';
insert into r select 'mor_start_stale', pg_temp.try($q$select public.work_start()::text$q$), 'ERR:open_stale';
insert into r select 'mor_need_end', pg_temp.try($q$select public.work_stop(null)::text$q$), 'ERR:need_end';
insert into r select 'mor_bad_end', pg_temp.try($q$select public.work_stop((select now() - interval '40 hours'))::text$q$), 'ERR:bad_end';
insert into r select 'mor_fix_self', public.work_stop((date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem' - interval '6 hours'))->'open', 'null';
insert into r select 'mor_start_after', (public.work_start()->'open'->>'stale'), 'false';
reset role;
insert into r select 'mor_self_how', (select how || ':' || private.wk_min(start_at, end_at) from public.work_shifts where persona = 'dana' and end_at is not null), 'self:480';

-- Nona sees the month, cannot edit
select pg_temp.as_('00000000-0000-0000-0000-000000000077'); set local role authenticated;
insert into r select 'nona_month_people', jsonb_array_length(public.work_month(null)->'people')::text, '2';
insert into r select 'nona_can_edit', public.work_month(null)->>'can_edit', 'false';
insert into r select 'nona_fix', pg_temp.try($q$select public.work_del(1)::text$q$), 'ERR:forbidden';
insert into r select 'nona_bad_month', pg_temp.try($q$select public.work_month('2026-13')::text$q$), 'ERR:bad_month';
reset role;

-- Orel: add, overlap refused, fix, delete, log kept
select pg_temp.as_('00000000-0000-0000-0000-00000000000b'); set local role authenticated;
insert into r select 'orel_add', (public.work_add('shiran', now() - interval '30 hours', now() - interval '25 hours', 'שכחה')->>'min'), '300';
insert into r select 'orel_overlap', pg_temp.try($q$select public.work_add('shiran', now() - interval '29 hours', now() - interval '27 hours')::text$q$), 'ERR:overlap';
insert into r select 'orel_bad_time', pg_temp.try($q$select public.work_add('shiran', now() - interval '50 hours', now() - interval '30 hours')::text$q$), 'ERR:bad_time';
insert into r select 'orel_bad_person', pg_temp.try($q$select public.work_add('yossi', now() - interval '50 hours', now() - interval '49 hours')::text$q$), 'ERR:bad_person';
insert into r select 'orel_fix', (public.work_fix((select max(id) from (select (x->>'id')::bigint id from jsonb_array_elements(public.work_month(to_char((now() - interval '30 hours') at time zone 'Asia/Jerusalem', 'YYYY-MM'))->'people'->0->'days') d, jsonb_array_elements(d->'shifts') x where x->>'note' = 'שכחה') q), now() - interval '30 hours', now() - interval '26 hours', 'תוקן')->>'min'), '240';
insert into r select 'orel_open_flag', (public.work_month(null)->'people'->1->>'open_n'), '1';
insert into r select 'orel_month_name', (public.work_month(null)->'people'->0->>'name'), 'תמרה';
reset role;
insert into r select 'log_rows', (select string_agg(what, ',' order by id) from public.work_shift_log), 'add,fix';

-- tick: reminder for an open shift once, month summary on the 1st (only when it is the 1st, so just check it runs)
update public.work_shifts set start_at = now() - interval '12 hours' where persona = 'dana' and end_at is null;
insert into r select 'tick_runs', (private.wk_tick() >= 0)::text, 'true';
insert into r select 'tick_reminded', (select (reminded_at is not null)::text from public.work_shifts where persona = 'dana' and end_at is null), 'true';
insert into r select 'remind_to_mor', (select string_agg(array_to_string(personas, ','), ';') from public.auto_alerts where kind = 'hours' and not ('nona' = any(personas))), 'dana';
insert into r select 'tick_again_no_dup', (select count(*)::text from (select private.wk_tick()) x, public.auto_alerts where kind = 'hours' and not ('nona' = any(personas))), '1';

select k, case when v is not distinct from want then 'ok' else 'FAIL got ' || coalesce(v, 'NULL') || ' want ' || want end res from r;
rollback;
