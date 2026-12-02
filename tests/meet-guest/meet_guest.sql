-- 0163 meet_guest: local test (rolled back). psql -d myside_test -f tests/meet-guest/meet_guest.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text); grant all on r to authenticated;
create temp table v(k text, x text); grant all on v to authenticated;
update public.gcal_cfg set on_ = true, copy_to = '{orel}' where id = 1;
-- Orel (b) and Mor (c, dana) connected
insert into public.gcal_acct(user_id, email, refresh_token) values
  ('00000000-0000-0000-0000-00000000000b', 'o@x.com', 't1'), ('00000000-0000-0000-0000-00000000000c', 'm@x.com', 't2')
  on conflict (user_id) do nothing;
insert into public.app_leads(id, data) values ('T-GU1', '{"id":"T-GU1","name":"בדיקה אורח","phone":"0501234567","stage":"meeting","coord":"shiran"}')
  on conflict (id) do update set data = excluded.data;
insert into v values ('d', ((now() at time zone 'Asia/Jerusalem')::date + 3)::text);
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into v select 'id', public.meet_book('T-GU1', '301', 'dana', (select x::date from v where k = 'd'), '15:00', 90, false)->>'id';
reset role;
insert into r select 'no_guest_rows', (select count(*)::text || ':' || count(*) filter (where body ? 'attendees')::text from private.gcal_want() where meet_id = (select x::uuid from v where k='id'));
-- stranger
select pg_temp.as_('00000000-0000-0000-0000-000000000010');
set local role authenticated;
insert into r select 'other_forbidden', pg_temp.try(format($q$select public.meet_guest(%L, 'a@b.com')::text$q$, (select x from v where k='id')));
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'bad_email', pg_temp.try(format($q$select public.meet_guest(%L, 'not-an-email')::text$q$, (select x from v where k='id')));
insert into r select 'set', pg_temp.try(format($q$select public.meet_guest(%L, '  Client@Gmail.com ')::text$q$, (select x from v where k='id')));
reset role;
insert into r select 'carrier', (select string_agg(p.app_users[1] || ':' || coalesce(w.body->'attendees'->0->>'email', '-') || ':' || (w.body->>'description' like '%טלפון%')::text, ',' order by p.app_users[1])
  from private.gcal_want() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
insert into r select 'summary', (select w.body->>'summary' from private.gcal_want() w where w.meet_id = (select x::uuid from v where k='id') and w.body ? 'attendees');
-- Mor disconnected -> Orel's copy carries it
update public.gcal_acct set err = 'revoked' where user_id = '00000000-0000-0000-0000-00000000000c';
insert into r select 'carrier_orel', (select string_agg(p.app_users[1] || ':' || coalesce(w.body->'attendees'->0->>'email', '-'), ',') from private.gcal_want() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
update public.gcal_acct set err = null where user_id = '00000000-0000-0000-0000-00000000000c';
-- clear -> attendees [] on the carrier only
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'clear', pg_temp.try(format($q$select public.meet_guest(%L, '')::text$q$, (select x from v where k='id')));
reset role;
insert into r select 'cleared', (select string_agg(p.app_users[1] || ':' || coalesce((w.body->'attendees')::text, '-'), ',' order by p.app_users[1]) from private.gcal_want() w join public.profiles p on p.id = w.user_id where w.meet_id = (select x::uuid from v where k='id'));
select * from r;
rollback;
