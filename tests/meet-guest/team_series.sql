-- 0175 team_meet_book_series: local test (rolled back). psql -d myside_test -f tests/meet-guest/team_series.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text); grant all on r to authenticated;
create temp table v(k text, x text); grant all on v to authenticated;
update public.gcal_cfg set on_ = true, copy_to = '{orel}' where id = 1;
insert into public.gcal_acct(user_id, email, refresh_token) values
  ('00000000-0000-0000-0000-00000000000b', 'o@x.com', 't1'), ('00000000-0000-0000-0000-00000000000c', 'm@x.com', 't2') on conflict (user_id) do nothing;
insert into v values ('d', ((now() at time zone 'Asia/Jerusalem')::date + 2)::text);
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'bad_freq', pg_temp.try(format($q$select public.team_meet_book_series('team','x',%L::date,'10:00',60,'{dana,orel}',false,null,'d',%L::date + 30)::text$q$, (select x from v where k='d'), (select x from v where k='d')));
insert into r select 'too_short', pg_temp.try(format($q$select public.team_meet_book_series('team','x',%L::date,'10:00',60,'{dana,orel}',false,null,'w',%L::date + 3)::text$q$, (select x from v where k='d'), (select x from v where k='d')));
insert into v select 'id', public.team_meet_book_series('team', 'ישיבה שבועית', (select x::date from v where k='d'), '10:00', 60, '{dana,orel}', false, null, 'w', (select x::date from v where k='d') + 28)->>'id';
reset role;
insert into r select 'weekly_rows', (select count(*)::text || ' ' || string_agg(to_char(start_at at time zone 'Asia/Jerusalem', 'DD.MM HH24:MI'), ',' order by start_at) from public.app_team_meets where series_id = (select x::uuid from v where k='id'));
set local role authenticated;
insert into r select 'monthly_31', (public.team_meet_book_series('work', 'חודשית', '2026-12-31', '09:00', 30, '{dana}', false, null, 'm', '2027-05-29')->>'count');
reset role;
insert into r select 'gcal_series', (select string_agg(p.app_users[1] || ':' || (w.body->'recurrence')::text, ' | ' order by p.app_users[1]) from private.gcal_want_team() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
insert into r select 'no_occurrence_events', (select count(*)::text from private.gcal_want_team() w join public.app_team_meets m on m.id = w.meet_id where m.series_id = (select x::uuid from v where k='id') and m.id <> m.series_id);
-- cancel the 2nd occurrence -> EXDATE
insert into v select 'o2', id::text from public.app_team_meets where series_id = (select x::uuid from v where k='id') order by start_at offset 1 limit 1;
insert into v select 'o3', id::text from public.app_team_meets where series_id = (select x::uuid from v where k='id') order by start_at offset 2 limit 1;
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'cancel_one', pg_temp.try(format($q$select public.team_meet_cancel(%L)::text$q$, (select x from v where k='o2')));
-- guests on the 3rd occurrence -> whole series, carrier Mor
insert into r select 'guests', pg_temp.try(format($q$select public.team_meet_guests(%L, '{g@x.com}')::text$q$, (select x from v where k='o3')));
reset role;
insert into r select 'after', (select string_agg(p.app_users[1] || ':' || (w.body->'recurrence')::text || ':' || coalesce((w.body->'attendees')::text, '-'), ' | ' order by p.app_users[1]) from private.gcal_want_team() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
insert into r select 'guests_all', (select count(*) filter (where guests = '{g@x.com}')::text || '/' || count(*) from public.app_team_meets where series_id = (select x::uuid from v where k='id'));
select pg_temp.as_('00000000-0000-0000-0000-000000000010');
set local role authenticated;
insert into r select 'cancel_series_other', pg_temp.try(format($q$select public.team_meet_cancel_series(%L)::text$q$, (select x from v where k='id')));
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'cancel_series', pg_temp.try(format($q$select public.team_meet_cancel_series(%L)::text$q$, (select x from v where k='id')));
insert into r select 'list_items', (select string_agg(coalesce(e->>11,'-') || '/' || coalesce(e->>12,'-'), ',') from jsonb_array_elements(public.team_meet_list(current_date, current_date + 40)) e);
reset role;
insert into r select 'gone_from_google', (select count(*)::text from private.gcal_want_team() w where w.meet_id = (select x::uuid from v where k='id'));
select * from r;
rollback;
