-- 0182 brief for every client meeting: local test (rolled back). psql -d myside_test -f tests/meet-brief/meet_brief_all.sql
begin;
\set ON_ERROR_STOP 1
create temp table r(k text, v text);
insert into public.notif_prefs(user_id, q_on) select id, false from public.profiles on conflict do nothing;
update public.mb_cfg set on_ = true;
delete from public.app_meets; delete from public.fb_meet_dash; delete from public.meet_brief;

-- LC (בר מיירה case): set in the app; its Fireberry copy came back with no client and no type, same owner + time
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, subject, created_by)
values ('LC', '301', 'dana', 'shiran', now() + interval '30 minutes', now() + interval '150 minutes', 'פגישת אפיון כללית', '00000000-0000-0000-0000-00000000000e');
insert into public.fb_meet_dash(fb_id, status, start_at, owner, subject) values ('fbC', '3', now() + interval '30 minutes', 'dana', 'פגישת אפיון כללית');
-- LB: app meeting + its Fireberry copy WITH the client -> one brief
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, created_by)
values ('LB', '307', 'yossi', 'shiran', now() + interval '20 minutes', now() + interval '80 minutes', '00000000-0000-0000-0000-00000000000e');
insert into public.fb_meet_dash(fb_id, atype, status, start_at, owner, lead) values ('fbB', '307', '3', now() + interval '20 minutes', 'yossi', 'LB');
-- LD: Fireberry only, Or, no type, a signing
insert into public.fb_meet_dash(fb_id, status, start_at, owner, lead, subject) values ('fbD', '3', now() + interval '50 minutes', 'or', 'LD', 'חתימה לקריית גת');
-- LE: Fireberry, outside owner name -> the client's seller (michal) gets the notification
insert into public.fb_meet_dash(fb_id, status, start_at, owner, lead) values ('fbE', '3', now() + interval '40 minutes', 'x:עידו גולדנברג', 'LE');
-- a calendar item with no client -> nothing
insert into public.fb_meet_dash(fb_id, status, start_at, owner, subject) values ('fbX', '3', now() + interval '10 minutes', 'yossi', 'שיעור תורה');
-- LA: app meeting whose Fireberry copy was cancelled -> nothing
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, created_by)
values ('LA', '301', 'dana', 'shiran', now() + interval '45 minutes', now() + interval '105 minutes', '00000000-0000-0000-0000-00000000000e');
insert into public.fb_meet_dash(fb_id, status, start_at, owner) values ('fbA', '2', now() + interval '45 minutes', 'dana');
-- (another meeting of Mor at +30 is not hidden by it: LC above)
-- LB later meeting in 3 hours: not yet
insert into public.fb_meet_dash(fb_id, atype, status, start_at, owner, lead) values ('fbB2', '302', '3', now() + interval '3 hours', 'yossi', 'LB');

insert into r select 'dash_hides_app_LC', (select (count(*) = 0)::text from private.meet_dash_all where private.lead_alias(lead) = 'LC');
insert into r select 'tick', private.mb_tick()::text;
insert into r select 'tick_again', private.mb_tick()::text;
insert into r select 'leads', (select string_agg(lead_id || ':' || coalesce(owner, '-') || ':' || coalesce(atype, '-'), ' ' order by lead_id) from public.meet_brief);
insert into r select 'LC_from_app', (select (meet_key like 'app-%')::text from public.meet_brief where lead_id = 'LC');
insert into r select 'LD_subj', (select subj from public.meet_brief where lead_id = 'LD');

-- run all four: subject reaches the function, notifications go to the meeting owner (LE: the seller)
create temp table done(j jsonb);
do $$ declare j jsonb; begin loop j := public.mb_next(); exit when j is null; insert into done values (j);
  perform public.mb_save(jsonb_build_object('id', j->>'id', 'status', 'done', 'brief', '{"headline":"x"}'::jsonb)); end loop; end $$;
insert into r select 'next_LD_subj', (select j->>'subj' from done where j->'lead'->>'id' = 'LD');
insert into r select 'notif_to', (select string_agg(personas::text, ' ' order by personas::text) from public.auto_alerts where kind = 'brief');

-- the button links the client's next meeting even when only the app knows it (LC)
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000b', 'aal', 'aal2', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.mb_request('LC');
reset role;
insert into r select 'btn_LC_meet', (select (meet_at is not null and owner = 'dana' and atype = '301')::text from public.meet_brief where lead_id = 'LC' and src = 'btn');
select k, v from r;
rollback;
