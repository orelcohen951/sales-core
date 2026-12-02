-- 0130 internal meetings: local test (rolled back). psql -d myside_test -f tests/team-meets/team_meets.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
update public.profiles set app_users = '{tohar}' where id = '00000000-0000-0000-0000-00000000000a' and app_users = '{}';
-- Google accounts for Orel (b), Mor (c), Shon (d), Tohar (a)
insert into public.gcal_acct(user_id, refresh_token) values
 ('00000000-0000-0000-0000-00000000000b', 'tok_orel_xxxxx'), ('00000000-0000-0000-0000-00000000000c', 'tok_mor_xxxxxx'),
 ('00000000-0000-0000-0000-00000000000d', 'tok_shon_xxxxx'), ('00000000-0000-0000-0000-00000000000a', 'tok_tohar_xxxx');
create temp table r(k text, v text);
grant all on r to authenticated;

create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
-- Orel books a team meeting with Tohar + Mor tomorrow 10:00-11:00
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into r select 'book', pg_temp.try($q$select public.team_meet_book('team', 'ישיבת צוות שבועית', (now() at time zone 'Asia/Jerusalem')::date + 1, '10:00', 60, array['orel', 'tohar', 'dana'], false, 'יעדים')::text$q$);
insert into r select 'bad_who', pg_temp.try($q$select public.team_meet_book('team', '', current_date + 1, '10:00', 60, array['x'], false, null)::text$q$);
insert into r select 'bad_kind', pg_temp.try($q$select public.team_meet_book('zzz', '', current_date + 1, '10:00', 60, array['dana'], false, null)::text$q$);
insert into r select 'dup_who', pg_temp.try($q$select public.team_meet_book('team', '', current_date + 1, '10:00', 60, array['dana','dana'], false, null)::text$q$);
insert into r select 'past', pg_temp.try($q$select public.team_meet_book('team', '', current_date - 1, '10:00', 60, array['dana'], false, null)::text$q$);
insert into r select 'notitle', pg_temp.try($q$select (public.team_meet_book('training', '  ', current_date + 2, '12:00', 30, array['michal','shiran'], true, null))->>'title'$q$);
insert into r select 'list', pg_temp.try($q$select jsonb_array_length(public.team_meet_list(current_date, current_date + 7))::text$q$);
insert into r select 'direct_read', pg_temp.try($q$select count(*)::text from public.app_team_meets$q$);
reset role;
-- Mor (dana) cannot get a client meeting at that time; Snir can
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'mor_busy', pg_temp.try($q$select public.meet_book((select id from public.app_leads limit 1), '301', 'dana', (now() at time zone 'Asia/Jerusalem')::date + 1, '10:30', 60, false)::text$q$);
insert into r select 'mor_cancel_forbidden', pg_temp.try($q$select public.team_meet_cancel((select (x->>0)::uuid from jsonb_array_elements(public.team_meet_list(current_date, current_date + 7)) x limit 1))::text$q$);
reset role;
-- KPIs never see them; Google gets them for participants only
insert into r select 'facts_all', (select count(*) from private.meet_facts_all where fb_id like 'app-%' and start_at > now())::text;
insert into r select 'want_team', (select string_agg(p.app_users[1], ',' order by p.app_users[1]) from private.gcal_want_team() w join public.profiles p on p.id = w.user_id);
insert into r select 'claim_items', (select count(*) from jsonb_array_elements(public.gcal_claim()->'items') i where i->>'op' = 'put')::text;
-- cancel by Orel -> del
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into r select 'cancel', pg_temp.try($q$select public.team_meet_cancel((select (x->>0)::uuid from jsonb_array_elements(public.team_meet_list(current_date, current_date + 7)) x where x->>4 = 'ישיבת צוות שבועית'))::text$q$);
reset role;
update public.gcal_ev set ev_id = 'ms' || replace(meet_id::text, '-', ''), lease_until = null, hash = 'x';
insert into r select 'claim_del', (select count(*) from jsonb_array_elements(public.gcal_claim()->'items') i where i->>'op' = 'del')::text;
insert into r select 'snir_free', pg_temp.try($q$select 1$q$);
select k, v from r;
rollback;
