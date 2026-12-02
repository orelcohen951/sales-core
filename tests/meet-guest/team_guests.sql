-- 0166 team_meet_guests: local test (rolled back). psql -d myside_test -f tests/meet-guest/team_guests.sql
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
  ('00000000-0000-0000-0000-00000000000b', 'o@x.com', 't1'), ('00000000-0000-0000-0000-00000000000c', 'm@x.com', 't2')
  on conflict (user_id) do nothing;
-- Mor (c, dana) books a team meeting with Orel
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into v select 'id', public.team_meet_book('team', 'ישיבה עם ספק', (now() at time zone 'Asia/Jerusalem')::date + 2, '10:00', 60, '{dana,orel}', false, null)->>'id';
reset role;
insert into r select 'no_guest', (select count(*)::text || ':' || count(*) filter (where body ? 'attendees')::text from private.gcal_want_team() where meet_id = (select x::uuid from v where k='id'));
select pg_temp.as_('00000000-0000-0000-0000-000000000010');
set local role authenticated;
insert into r select 'other_forbidden', pg_temp.try(format($q$select public.team_meet_guests(%L, '{a@b.com}')::text$q$, (select x from v where k='id')));
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'bad', pg_temp.try(format($q$select public.team_meet_guests(%L, '{ok@x.com,bad@}')::text$q$, (select x from v where k='id')));
insert into r select 'set', pg_temp.try(format($q$select public.team_meet_guests(%L, '{ Sup@Vendor.co.il ,b@x.com,b@x.com,""}')::text$q$, (select x from v where k='id')));
insert into r select 'list', (select (public.team_meet_list(current_date, current_date + 5)->0->10)::text);
reset role;
insert into r select 'carrier', (select string_agg(p.app_users[1] || ':' || coalesce((w.body->'attendees')::text, '-') || ':' || (w.body->>'description' like '%פנימית%')::text, ' | ' order by p.app_users[1]) from private.gcal_want_team() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'clear', pg_temp.try(format($q$select public.team_meet_guests(%L, '{}')::text$q$, (select x from v where k='id')));
reset role;
insert into r select 'cleared', (select string_agg(p.app_users[1] || ':' || coalesce((w.body->'attendees')::text, '-'), ' | ' order by p.app_users[1]) from private.gcal_want_team() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
select * from r;
rollback;
