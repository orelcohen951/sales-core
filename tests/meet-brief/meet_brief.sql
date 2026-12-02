-- 0148 pre-meeting brief: local test (rolled back). psql -d myside_test -f tests/meet-brief/meet_brief.sql
-- needs a net.http_post stub (tests/meet-brief/net_shim.sql) since the local shim has no pg_net.
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create temp table r(k text, v text);
grant all on r to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
insert into public.notif_prefs(user_id, q_on) select id, false from public.profiles on conflict do nothing;

-- client LA (Mor's): questionnaire, notes (one AI call summary by Tamara), WhatsApp, a meeting in 40 minutes
update public.app_leads set data = data || jsonb_build_object('phone', '054-111-2233',
  'q', jsonb_build_object('a', jsonb_build_object('equity_r', '250_500', 'hh_income', '15_25', 'loans', 'none', 'apts_r', '0', 'goal', 'cash'), 'at', '20.11.2026'),
  'notes', jsonb_build_array(jsonb_build_object('t', '20.11.2026 10:00', 'p', 'shiran', 'ch', 'ai', 'x', 'סיכום AI של שיחה: רוצה דירה מניבה, חושש מריבית'),
                             jsonb_build_object('t', '21.11.2026', 'p', 'dana', 'x', ''))) where id = 'LA';
insert into public.wa_messages(msg_id, at, direction, client_phone, body, agent) values
  ('w1', now() - interval '2 days', 'in', '541112233', 'היי, מתי הפגישה?', ''),
  ('w2', now() - interval '2 days' + interval '1 minute', 'out', '541112233', 'ביום חמישי ב-10', 'תמרה');
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, created_by)
values ('LA', '301', 'dana', 'shiran', now() + interval '40 minutes', now() + interval '100 minutes', '00000000-0000-0000-0000-00000000000e');

-- OFF: Mor cannot, Orel (manager) can
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'off_mor_me', pg_temp.try($q$select public.mb_me()->>'can'$q$);
insert into r select 'off_mor_req', left(pg_temp.try($q$select public.mb_request('LA')::text$q$), 13);
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000b'); set local role authenticated;
insert into r select 'off_orel_me', pg_temp.try($q$select public.mb_me()->>'can'$q$);
insert into r select 'off_orel_req', pg_temp.try($q$select (public.mb_request('LA')->>'ok')$q$);
insert into r select 'off_orel_busy', pg_temp.try($q$select (public.mb_request('LA')->>'busy')$q$);
insert into r select 'off_orel_get', pg_temp.try($q$select public.mb_get('LA')->>'st'$q$);
reset role;
insert into r select 'btn_meet_linked', (select (atype = '301' and owner = 'dana' and meet_at is not null)::text from public.meet_brief where src = 'btn');
insert into r select 'kick_called', (select (count(*) > 0)::text from net.calls);
insert into r select 'off_tick_queues', private.mb_tick()::text;

-- the function's bundle
create temp table nx as select public.mb_next() j;
insert into r select 'next_name', (select j->'lead'->>'name' <> '' from nx)::text;
insert into r select 'next_q', (select j->'q'->'a'->>'goal' from nx);
insert into r select 'next_notes', (select jsonb_array_length(j->'notes')::text from nx);
insert into r select 'next_note_who', (select j->'notes'->0->>'who' from nx);
insert into r select 'next_wa', (select jsonb_array_length(j->'wa')::text from nx);
insert into r select 'next_wa_who', (select j->'wa'->1->>'who' from nx);
insert into r select 'next_meets', (select (jsonb_array_length(j->'meets') >= 1)::text from nx);
insert into r select 'next_status_run', (select status from public.meet_brief where id = (select (j->>'id')::bigint from nx));
insert into r select 'next_empty', coalesce(public.mb_next()::text, 'null');
select public.mb_save(jsonb_build_object('id', (select j->>'id' from nx), 'status', 'done', 'brief', '{"headline":"x"}'::jsonb, 'n', '{"q":1}'::jsonb));
insert into r select 'btn_no_notif', (select count(*)::text from public.auto_alerts where kind = 'brief');

-- ON: the schedule queues Mor's meeting once and notifies her when done
update public.mb_cfg set on_ = true;
insert into r select 'on_tick', private.mb_tick()::text;
insert into r select 'on_tick_again', private.mb_tick()::text;
create temp table nx2 as select public.mb_next() j;
insert into r select 'auto_src', (select j->>'src' from nx2);
select public.mb_save(jsonb_build_object('id', (select j->>'id' from nx2), 'status', 'done', 'brief', '{"headline":"y"}'::jsonb));
insert into r select 'auto_notif_to', (select personas::text from public.auto_alerts where kind = 'brief');
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'on_mor_me', pg_temp.try($q$select public.mb_me()->>'can'$q$);
insert into r select 'on_mor_get', pg_temp.try($q$select public.mb_get('LA')->'brief'->>'headline'$q$);
insert into r select 'on_mor_other', left(pg_temp.try($q$select public.mb_get('LB')::text$q$), 13);
insert into r select 'mor_no_next', left(pg_temp.try($q$select public.mb_next()::text$q$), 30);
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e'); set local role authenticated;
insert into r select 'on_tamara_me', pg_temp.try($q$select public.mb_me()->>'can'$q$);
reset role;

select k, v from r;
rollback;
