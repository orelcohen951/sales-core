-- 0149 lead agent: local test (rolled back). psql -d myside_test -f tests/lead-agent/lead_agent.sql
-- every row of the result must say ok
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create temp table r(k text, v text, want text);
grant all on r to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create function pg_temp.msg(id text, ph text, dir text, body text, at timestamptz default now(), agent text default '') returns jsonb language sql as $$
  select public.wa_ingest(jsonb_build_array(jsonb_build_object('msg_id', id, 'phone', ph, 'direction', dir, 'body', body, 'at', at, 'name', 'דנה לוי', 'agent', agent))) $$;
create function pg_temp.due() returns void language sql as $$ update public.la_runs set due_at = now() - interval '1 second' where status = 'wait' $$;
select set_config('myside.la_open', '1', true);
update public.push_config set rr_to = '{shiran}' where id = 1;

-- 1. off: nothing recorded
select pg_temp.msg('t1', '0521111111', 'in', 'היי, ראיתי את הפרסומת');
insert into r select 'off_no_run', (select count(*) from public.la_runs)::text, '0';
insert into r select 'off_lead_made', (select count(*) from public.app_leads where id = 'WA-521111111')::text, '1';

-- 2. draft: a new WhatsApp lead writes twice -> one waiting run, pushed back
update public.la_config set mode = 'draft' where id = 1;
select pg_temp.msg('t2', '0521111111', 'in', 'מה אתם עושים בעצם?');
select pg_temp.msg('t3', '0521111111', 'in', 'ואיפה המשרד?');
insert into r select 'draft_one_run', (select count(*) from public.la_runs where lead_id = 'WA-521111111' and status = 'wait')::text, '1';
insert into r select 'draft_last_msg', (select in_msg from public.la_runs where lead_id = 'WA-521111111'), 't3';
insert into r select 'draft_debounce', (select (due_at > now() + interval '80 seconds')::text from public.la_runs where lead_id = 'WA-521111111'), 'true';
insert into r select 'not_due_yet', (select jsonb_array_length(public.la_claim()->'items'))::text, '0';

-- 3. an active client and a chat a person already answered: no run
select pg_temp.msg('t4', '0522222222', 'in', 'שלום');
update public.la_runs set status = 'skip' where lead_id = 'WA-522222222';
update public.app_leads set data = data || '{"ss":"booked"}' where id = 'WA-522222222';
select pg_temp.msg('t5', '0522222222', 'in', 'מתי הפגישה?');
insert into r select 'client_skipped', (select count(*) from public.la_runs where lead_id = 'WA-522222222' and status = 'wait')::text, '0';
select pg_temp.msg('t6', '0523333333', 'in', 'היי');
update public.la_runs set status = 'skip' where lead_id = 'WA-523333333';
select pg_temp.msg('t7', '0523333333', 'out', 'היי, כאן תמרה', now(), 'תמרה');
select pg_temp.msg('t8', '0523333333', 'out', 'הודעה אוטומטית', now(), 'API');
select pg_temp.msg('t9', '0523333333', 'in', 'אשמח');
insert into r select 'human_skipped', (select count(*) from public.la_runs where lead_id = 'WA-523333333' and status = 'wait')::text, '0';
insert into r select 'fit_human', private.la_fit('WA-523333333', '523333333'), 'skip:human';

-- 4. claim: payload has the conversation, the questions, all FAQ rows (draft), no booking link
select pg_temp.due();
create temp table c as select public.la_claim() j;
insert into r select 'claim_one', (select jsonb_array_length(j->'items')::text from c), '1';
insert into r select 'claim_convo', (select (j->'items'->0->'convo'->-1->>'text') from c), 'ואיפה המשרד?';
insert into r select 'claim_faq_draft', (select jsonb_array_length(j->'items'->0->'faq')::text from c), '7';
insert into r select 'claim_no_link', (select (not (j->'items'->0 ? 'book_url'))::text from c), 'true';
insert into r select 'claim_coord', (select j->'items'->0->>'coord' from c), 'shiran';
insert into r select 'claim_first', (select j->'items'->0->>'first' from c), 'דנה';
insert into r select 'claim_q4', (select jsonb_array_length(j->'items'->0->'questions')::text from c), '4';

-- 5. draft result: kept as draft, lead untouched, no alert, no state
create temp table before as select data from public.app_leads where id = 'WA-521111111';
select public.la_done((select (j->'items'->0->>'id')::bigint from c),
  '{"ok":true,"reply":"היי דנה! המשרד שלנו בראשון לציון. מה המטרה שלך?","intent":"question","answers":{"goal":""},"summary":"שאלה מה אנחנו עושים","handoff":true,"faq_ids":[1,3]}');
insert into r select 'draft_status', (select status from public.la_runs where lead_id = 'WA-521111111' order by id desc limit 1), 'draft';
insert into r select 'draft_faq_ids', (select faq_ids::text from public.la_runs where lead_id = 'WA-521111111' order by id desc limit 1), '{1,3}';
insert into r select 'draft_lead_same', ((select data from public.app_leads where id = 'WA-521111111') = (select data from before))::text, 'true';
insert into r select 'draft_no_alert', (select count(*) from public.auto_alerts where lead_id = 'WA-521111111')::text, '0';
insert into r select 'draft_no_state', (select count(*) from public.la_state)::text, '0';

-- 6. the app: managers read, only the admin switches off<->draft, live never from the app, FAQ approval admin only
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');   -- Tamara (coordinator)
set local role authenticated;
insert into r select 'coord_admin_forbidden', pg_temp.try($q$select public.la_admin()::text$q$), 'ERR:forbidden';
insert into r select 'coord_sees_own_draft', pg_temp.try($q$select public.la_lead('WA-521111111')->>'st'$q$), 'draft';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000f');   -- Snir (finance): not his lead
set local role authenticated;
insert into r select 'other_no_draft', pg_temp.try($q$select public.la_lead('WA-521111111')::text$q$), 'null';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');   -- manager
set local role authenticated;
insert into r select 'mgr_admin_runs', pg_temp.try($q$select (jsonb_array_length(public.la_admin()->'runs') > 0)::text$q$), 'true';
insert into r select 'mgr_mode_forbidden', pg_temp.try($q$select public.la_set_mode('off')::text$q$), 'ERR:forbidden';
insert into r select 'mgr_approve_forbidden', pg_temp.try($q$select public.la_faq_save('{"id":1,"q":"מה זה מיי סייד? מה אתם עושים?","a":"x x","ok":true}')::text$q$), 'ERR:forbidden';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000a');   -- admin (Orel)
set local role authenticated;
insert into r select 'admin_no_live', pg_temp.try($q$select public.la_set_mode('live')::text$q$), 'ERR:bad_mode';
insert into r select 'admin_approve', pg_temp.try($q$select public.la_faq_save('{"id":3,"q":"איפה המשרד? איפה הפגישה?","a":"המשרד שלנו בדוד סחרוב 3, ראשון לציון, קומה 7.","ok":true}')->>'ok'$q$), 'true';
insert into r select 'admin_questions', pg_temp.try($q$select public.la_questions_save('[{"k":"goal","q":"מה המטרה שלך?"}]', true)->>'ok'$q$), 'true';
insert into r select 'admin_bad_questions', pg_temp.try($q$select public.la_questions_save('[{"k":"X!","q":"?"}]', true)::text$q$), 'ERR:bad_questions';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into r select 'mgr_edit_unapproves', pg_temp.try($q$select public.la_faq_save('{"id":3,"q":"איפה המשרד? איפה הפגישה?","a":"ראשון לציון"}')->>'ok'$q$), 'true';
reset role;
insert into r select 'edit_lost_approval', (select approved::text from public.la_faq where id = 3), 'false';
update public.la_faq set approved = true where id = 3;
select set_config('request.jwt.claims', '', true);

-- 7. live: approved FAQ only, send, record as the agent (not a person), hand over to Tamara
update public.la_config set mode = 'live' where id = 1;
select pg_temp.msg('t10', '0521111111', 'in', 'יש לי 400 אלף, רוצה דירה ראשונה. אשמח לדבר');
select pg_temp.due();
drop table c; create temp table c as select public.la_claim() j;
insert into r select 'live_faq_only_ok', (select jsonb_array_length(j->'items'->0->'faq')::text from c), '1';
create temp table d as select public.la_done((select (j->'items'->0->>'id')::bigint from c),
  '{"ok":true,"reply":"מעולה! תמרה תתקשר אלייך בקרוב","intent":"wants_meeting","answers":{"goal":"דירה ראשונה","capital":"400 אלף"},"summary":"רוצה דירה ראשונה, 400 אלף הון","handoff":true}') j;
insert into r select 'live_send', (select j->>'send' from d), 'true';
insert into r select 'live_phone', (select j->>'phone' from d), '521111111';
select public.la_sent((select (j->'items'->0->>'id')::bigint from c), true, 'bd-1', null);
insert into r select 'live_sent', (select status from public.la_runs where lead_id = 'WA-521111111' order by id desc limit 1), 'sent';
insert into r select 'live_wa_logged', (select agent from public.wa_messages where msg_id = 'api:bd-1'), 'סוכן My Side';
insert into r select 'live_state', (select status || ':' || (answers->>'capital') || ':' || replies from public.la_state where lead_id = 'WA-521111111'), 'handed:400 אלף:1';
insert into r select 'live_note', (select (data->'notes'->-1->>'x') like 'סוכן ווטסאפ: רוצה דירה ראשונה%הון עצמי: 400 אלף%' from public.app_leads where id = 'WA-521111111')::text, 'true';
insert into r select 'live_alert', (select array_to_string(personas, ',') from public.auto_alerts where lead_id = 'WA-521111111' order by id desc limit 1), 'shiran';
insert into r select 'live_push', (select count(*) from public.push_queue where lead_id = 'WA-521111111' and title like '🤖%')::text, '1';
insert into r select 'own_msg_not_human', private.la_fit('WA-521111111', '521111111'), 'skip:handed';
select pg_temp.msg('t11', '0521111111', 'in', 'תודה!');
insert into r select 'after_handoff_no_run', (select count(*) from public.la_runs where lead_id = 'WA-521111111' and status = 'wait')::text, '0';

-- 8. live: our own message does not count as a person; opt-out stops the agent
select pg_temp.msg('t12', '0524444444', 'in', 'היי');
select pg_temp.due();
drop table c; create temp table c as select public.la_claim() j;
select public.la_done((select (j->'items'->0->>'id')::bigint from c), '{"ok":true,"reply":"היי! מה המטרה שלך בהשקעה?","intent":"other","answers":{}}');
select public.la_sent((select (j->'items'->0->>'id')::bigint from c), true, 'bd-2', null);
insert into r select 'agent_not_human', private.la_fit('WA-524444444', '524444444'), 'new';
select pg_temp.msg('t13', '0524444444', 'in', 'הסר');
select pg_temp.due();
drop table c; create temp table c as select public.la_claim() j;
-- the automations engine (0036) already saves "הסר" as an opt-out the moment it arrives: the agent then stays silent
insert into r select 'optout_saved', (select count(*) from public.auto_optout where phone = '524444444')::text, '1';
insert into r select 'optout_silent', (select count(*) from public.la_runs where lead_id = 'WA-524444444' and status = 'wait')::text, '0';
insert into r select 'optout_fit', private.la_fit('WA-524444444', '524444444'), 'skip:optout';

-- 9. the 24h window and the daily cap
select pg_temp.msg('t14', '0525555555', 'in', 'היי', now() - interval '2 days');
update public.la_runs set due_at = now() - interval '1 second' where lead_id = 'WA-525555555';
drop table c; create temp table c as select public.la_claim() j;
insert into r select 'window_skip', (select skip_why from public.la_runs where lead_id = 'WA-525555555'), 'window';

-- 10. revive: a follow-up lead answers -> kind revive; hand-over brings it back to Tamara as a new lead
insert into public.app_leads(id, data) values ('FB-9', '{"id":"FB-9","name":"יוסי כהן","phone":"0526666666","ss":"follow","stage":"follow","coord":"omer","notes":[]}');
insert into public.auto_runs(flow, lead_id, phone, mode) values ('follow6m', 'FB-9', '526666666', 'live');
select pg_temp.msg('t15', '0526666666', 'in', 'נשמע מעניין, אפשר לשמוע עוד?');
insert into r select 'revive_kind', (select kind from public.la_runs where lead_id = 'FB-9'), 'revive';
select pg_temp.due();
drop table c; create temp table c as select public.la_claim() j;
select public.la_done((select (j->'items'->0->>'id')::bigint from c), '{"ok":true,"reply":"בשמחה! תמרה תחזור אלייך","intent":"wants_meeting","answers":{},"summary":"מתעניין שוב","handoff":true}');
select public.la_sent((select (j->'items'->0->>'id')::bigint from c), true, 'bd-3', null);
insert into r select 'revive_back', (select data->>'ss' || ':' || (data->>'coord') || ':' || (data->'rev'->>'why') from public.app_leads where id = 'FB-9'), 'new:shiran:agent';

-- 11. off again: nothing claimed
update public.la_config set mode = 'off' where id = 1;
insert into r select 'off_claim', public.la_claim()->>'mode', 'off';

select case when v is not distinct from want then 'ok  ' else 'FAIL' end, k, v, want from r;
rollback;
