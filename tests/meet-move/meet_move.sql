-- 0140 meet_move: local test (rolled back). psql -d myside_test -f tests/meet-move/meet_move.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text); grant all on r to authenticated;
create temp table v(k text, x text); grant all on v to authenticated;
update public.auto_config set mode = 'shadow' where id = 1;
-- a client with a phone that the coordinator (shiran, e) can see
insert into public.app_leads(id, data) values ('T-MV1', '{"id":"T-MV1","name":"בדיקה הזזה","phone":"0501234567","stage":"meeting","coord":"shiran"}')
  on conflict (id) do update set data = excluded.data;
insert into v values ('d', ((now() at time zone 'Asia/Jerusalem')::date + 3)::text);

select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into v select 'id', public.meet_book('T-MV1', '301', 'or', (select x::date from v where k = 'd'), '15:00', 120, false)->>'id';
reset role;
insert into r select 'queued_at_book', (select string_agg(q.n || ':' || q.status, ',' order by q.n) from public.auto_queue q join public.auto_runs ru on ru.id = q.run_id where ru.ctx->>'key' = 'm:' || (select x from v where k = 'id'));
-- someone who cannot see the client / is not allowed
select pg_temp.as_('00000000-0000-0000-0000-000000000010');
set local role authenticated;
insert into r select 'other_forbidden', pg_temp.try(format($q$select public.meet_move(%L, %L, '17:00', 60)::text$q$, (select x from v where k='id'), (select x from v where k='d')));
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'bad_time', pg_temp.try(format($q$select public.meet_move(%L, %L, '17:10', 60)::text$q$, (select x from v where k='id'), (select x from v where k='d')));
insert into r select 'past', pg_temp.try(format($q$select public.meet_move(%L, current_date - 1, '17:00', 60)::text$q$, (select x from v where k='id')));
insert into r select 'same', pg_temp.try(format($q$select public.meet_move(%L, %L, '15:00', 120)::text$q$, (select x from v where k='id'), (select x from v where k='d')));
insert into r select 'bad_owner', pg_temp.try(format($q$select public.meet_move(%L, %L, '17:00', 60, 'zzz')::text$q$, (select x from v where k='id'), (select x from v where k='d')));
insert into r select 'move', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 1, '11:30', 90))->>'notified'$q$, (select x from v where k='id'), (select x from v where k='d')));
reset role;
update public.auto_queue q set status = 'sent' from public.auto_runs ru where ru.id = q.run_id and ru.ctx->>'key' = 'm:' || (select x from v where k = 'id') and q.n = 1;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'move_notify', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 1, '12:00', 90, null, true))->>'notified'$q$, (select x from v where k='id'), (select x from v where k='d')));
reset role;
insert into r select 'row', (select to_char(start_at at time zone 'Asia/Jerusalem', 'HH24:MI') || '-' || to_char(end_at at time zone 'Asia/Jerusalem', 'HH24:MI') || ' ' || owner || ' ' || status from public.app_meets where id = (select x::uuid from v where k='id'));
insert into r select 'reminder_due', (select string_agg(to_char(q.due_at at time zone 'Asia/Jerusalem', 'HH24:MI') || ' ' || ((q.due_at - m.start_at) = interval '-1 day')::text, ',') from public.auto_queue q join public.auto_runs ru on ru.id = q.run_id join public.app_meets m on 'm:' || m.id = ru.ctx->>'key' where m.id = (select x::uuid from v where k='id') and q.n = 3 and q.status = 'wait');
insert into r select 'details_rows', (select string_agg(q.n || ':' || q.status || ':' || coalesce(q.note,''), ',' order by q.id) from public.auto_queue q join public.auto_runs ru on ru.id = q.run_id where ru.ctx->>'key' = 'm:' || (select x from v where k = 'id') and q.n in (1, 2));
insert into r select 'ctx_meet_at', (select (ru.ctx->>'meet_at')::timestamptz = m.start_at from public.auto_runs ru join public.app_meets m on 'm:' || m.id = ru.ctx->>'key' where m.id = (select x::uuid from v where k='id'))::text;
-- Mor (dana) busy check: before 0202 a meeting of Mor at the target time blocked the move to Mor; after 0202 (2/12, doubles for all) it succeeds
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, status, subject, created_by)
  values ('T-MV1', '301', 'dana', 'shiran', ((select x::date from v where k='d') + 5 || ' 10:00')::timestamp at time zone 'Asia/Jerusalem', ((select x::date from v where k='d') + 5 || ' 12:00')::timestamp at time zone 'Asia/Jerusalem', 'cancel', 'x', '00000000-0000-0000-0000-00000000000c');
update public.app_meets set status = 'set' where subject = 'x' and owner = 'dana' and lead_id = 'T-MV1';
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'busy_mor', pg_temp.try(format($q$select public.meet_move(%L, %L::date + 5, '11:00', 60, 'dana')::text$q$, (select x from v where k='id'), (select x from v where k='d')));
insert into r select 'over_or_ok', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 5, '11:00', 60))->>'owner'$q$, (select x from v where k='id'), (select x from v where k='d')));
-- moving within itself (overlapping its own old time) is fine for Mor too
insert into r select 'self_overlap_mor', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 6, '10:00', 60, 'dana'))->>'owner'$q$, (select x from v where k='id'), (select x from v where k='d')));
insert into r select 'self_overlap_mor2', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 6, '10:30', 60, 'dana'))->>'owner'$q$, (select x from v where k='id'), (select x from v where k='d')));
-- cancelled meeting cannot be moved
select public.meet_cancel((select x::uuid from v where k='id'));
insert into r select 'cancelled', pg_temp.try(format($q$select public.meet_move(%L, %L::date + 7, '10:00', 60)::text$q$, (select x from v where k='id'), (select x from v where k='d')));
reset role;
insert into r select 'anon_grant', has_function_privilege('anon', 'public.meet_move(uuid,date,text,integer,text,boolean)', 'execute')::text;
select k, v from r;
rollback;
