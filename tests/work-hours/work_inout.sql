-- 0183 כניסה / יציאה כמה פעמים ביום: local test (rolled back). psql -d myside_test -f tests/work-hours/work_inout.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create temp table r(k text, v text, want text); grant all on r to authenticated;
delete from public.work_shifts; delete from public.work_shift_log;
-- Tamara (shiran): in, out, in again the same day, out again; one open at a time; second tap is harmless
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'in1_open', (public.work_start()->'open' is not null)::text, 'true';
insert into r select 'in1_tap_again', (select count(*)::text from (select public.work_start()) x), '1';
reset role;
update public.work_shifts set start_at = date_trunc('minute', now()) - interval '3 hours';                      -- she came in 3 hours ago
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'out1_today', public.work_stop(null)->>'today_min', '180';
insert into r select 'out1_closed', coalesce(jsonb_typeof(public.work_me()->'open'), 'null'), 'null';
insert into r select 'in2_open', (public.work_start()->'open' is not null)::text, 'true';
reset role;
update public.work_shifts set start_at = date_trunc('minute', now()) - interval '1 hour' where end_at is null;  -- back after a break, 1 hour ago
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'out2_today', public.work_stop(null)->>'today_min', '240';
insert into r select 'recent_n', jsonb_array_length(public.work_me()->'recent')::text, '2';
reset role;
insert into r select 'rows_btn', (select count(*)::text from public.work_shifts where persona = 'shiran' and how = 'btn'), '2';
insert into r select 'tick_text', (select (prosrc like '%לא נלחצה יציאה%')::text from pg_proc where oid = 'private.wk_tick()'::regprocedure), 'true';
select k, case when v is not distinct from want then 'ok' else 'FAIL got ' || coalesce(v, 'null') || ' want ' || want end res from r order by 1;
rollback;
