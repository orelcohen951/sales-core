-- 0138 notifications center: local test (rolled back). psql -d myside_test -f tests/notif/notif.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
update public.profiles set app_users = '{tohar}' where id = '00000000-0000-0000-0000-00000000000a' and app_users = '{}';
-- daytime for quiet hours: no row = 21-08 quiet; make everyone non-quiet by explicit rows only where needed
create temp table r(k text, v text);
grant all on r to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;

-- defaults per role
insert into r select 'def_mor_pre', private.nf_on('dana', 'pre')::text;
insert into r select 'def_mor_newlead', private.nf_on('dana', 'newlead')::text;
insert into r select 'def_tamara_newlead', private.nf_on('shiran', 'newlead')::text;
insert into r select 'def_shon_michal_stale', private.nf_on('michal', 'stale')::text;
insert into r select 'def_orel_wa', private.nf_on('orel', 'wa')::text;
insert into r select 'def_orel_pre', private.nf_on('orel', 'pre')::text;
insert into r select 'def_tohar_deal', private.nf_on('tohar', 'deal')::text;
insert into r select 'role_orel', private.nf_urole('00000000-0000-0000-0000-00000000000b');
insert into r select 'role_shon', private.nf_urole('00000000-0000-0000-0000-00000000000d');

-- quiet hours off for everyone in the test (make phone rows)
insert into public.notif_prefs(user_id, q_on) select id, false from public.profiles on conflict do nothing;

-- Mor turns off "before meeting" herself; cannot edit Tamara
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'mor_get_role', pg_temp.try($q$select public.notif_get(null)->>'role'$q$);
insert into r select 'mor_set', pg_temp.try($q$select (public.notif_set(null, '{"rec":false,"bogus":true}', 15, null, null, null))->'on'->>'rec'$q$);
insert into r select 'mor_other', pg_temp.try($q$select public.notif_set('00000000-0000-0000-0000-00000000000e', '{"wa":false}', null, null, null, null)::text$q$);
insert into r select 'mor_get_other', pg_temp.try($q$select public.notif_get('00000000-0000-0000-0000-00000000000e')::text$q$);
insert into r select 'mor_team_null', pg_temp.try($q$select coalesce(public.notif_get(null)->>'team', 'none')$q$);
reset role;
insert into r select 'mor_bogus_dropped', (select (prefs ? 'bogus')::text from public.notif_prefs where user_id = '00000000-0000-0000-0000-00000000000c');
-- Orel (admin) sees the team
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into r select 'orel_team', pg_temp.try($q$select jsonb_array_length(public.notif_get(null)->'team')::text$q$);
insert into r select 'orel_edit_tamara', pg_temp.try($q$select (public.notif_set('00000000-0000-0000-0000-00000000000e', '{"wa":false}', null, null, null, null))->'on'->>'wa'$q$);
reset role;

-- existing push: a new lead goes to newlead_to filtered (orel, shiran on)
insert into public.push_queue(kind, lead_id, title, body, url) values ('newlead', null, '🆕 ליד חדש: בדיקה', 'x', '/');
insert into r select 'newlead_to', (select array_to_string(to_personas, ',') from public.push_queue order by id desc limit 1);
-- Tamara turns newlead off -> only orel
update public.notif_prefs set prefs = prefs || '{"newlead":false}' where user_id = '00000000-0000-0000-0000-00000000000e';
insert into public.push_queue(kind, lead_id, title, body, url) values ('newlead', null, '🆕 ליד חדש: בדיקה2', 'x', '/');
insert into r select 'newlead_to2', (select array_to_string(to_personas, ',') from public.push_queue order by id desc limit 1);
-- esign to orel + dana: both on by default
insert into public.push_queue(kind, title, body, url, to_personas) values ('deal', '✍️ הסכם נחתם: x', 'x', '/', '{orel,dana,shiran}');
insert into r select 'esign_nk_to', (select nk || ':' || array_to_string(to_personas, ',') from public.push_queue order by id desc limit 1);
-- quiet hours on for Orel now -> dropped from phone
update public.notif_prefs set q_on = true, q_from = 0, q_to = 0 where user_id = '00000000-0000-0000-0000-00000000000b';
insert into r select 'quiet_same_hours', private.nf_quiet('orel')::text;
update public.notif_prefs set q_from = extract(hour from now() at time zone 'Asia/Jerusalem')::int, q_to = (extract(hour from now() at time zone 'Asia/Jerusalem')::int + 1) % 24 where user_id = '00000000-0000-0000-0000-00000000000b';
insert into r select 'quiet_now', private.nf_quiet('orel')::text;
insert into public.push_queue(kind, title, body, url, to_personas) values ('deal', '🧾 נסגר ליווי: x', 'x', '/', '{orel}');
insert into r select 'quiet_dropped', (select coalesce(result->>'dropped', 'sent') from public.push_queue order by id desc limit 1);
update public.notif_prefs set q_on = false where user_id = '00000000-0000-0000-0000-00000000000b';

-- a client meeting for Mor in 12 minutes (her pre = 15) + one for Shon (michal) starting now
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, created_by, created_at)
select (select id from public.app_leads order by id limit 1), '301', 'dana', 'shiran', now() + interval '12 minutes', now() + interval '72 minutes', '00000000-0000-0000-0000-00000000000e', now() - interval '1 day';
insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, created_by)
select (select id from public.app_leads order by id offset 1 limit 1), '301', 'michal', 'shiran', now() + interval '30 seconds', now() + interval '60 minutes', '00000000-0000-0000-0000-00000000000e';
-- internal meeting in 20 min for Tohar + Mor
insert into public.app_team_meets(kind, title, who, start_at, end_at, created_by) values ('team', 'ישיבה', '{tohar,dana}', now() + interval '20 minutes', now() + interval '50 minutes', '00000000-0000-0000-0000-00000000000b');
-- a task for Mor from Tamara, due 5 minutes ago today (Israel time)
update public.app_leads set data = jsonb_set(data, '{tasks}', coalesce(data->'tasks', '[]') || jsonb_build_array(jsonb_build_object(
  'id', 'tt1', 'text', 'להתקשר', 'who', 'dana', 'by', 'shiran',
  'at', to_char(now() at time zone 'Asia/Jerusalem' - interval '5 minutes', 'YYYY-MM-DD"T"HH24:MI'))))
 where id = (select id from public.app_leads order by id limit 1);
insert into r select 'task_new_alert', (select count(*) from public.auto_alerts where kind = 'task_new' and personas = '{dana}')::text;
insert into r select 'nf_tasks_row', (select count(*) from public.nf_tasks where tid = 'tt1' and who = 'dana')::text;
-- same tasks saved again: no second alert
update public.app_leads set data = data || '{"x":1}' where id = (select id from public.app_leads order by id limit 1);
insert into r select 'task_new_once', (select count(*) from public.auto_alerts where kind = 'task_new')::text;

-- a new lead 35 minutes ago with no call -> stale to its coordinator + Orel
update public.app_leads set data = data || '{"coord":"shiran"}' where id = (select id from public.app_leads order by id offset 2 limit 1);
update public.notif_prefs set prefs = prefs - 'newlead' where user_id = '00000000-0000-0000-0000-00000000000e';
insert into public.push_queue(kind, lead_id, title, body, url, created_at) select 'newlead', id, '🆕 ליד חדש: ישן', 'x', '/', now() - interval '35 minutes' from public.app_leads order by id offset 2 limit 1;
-- a summary ready for Mor
insert into public.meet_rec(lead_id, kind, by_uid, by_persona, consent, consent_text, status)
select id, 'first', '00000000-0000-0000-0000-00000000000c', 'dana', 'yes', 'x', 'ai' from public.app_leads order by id limit 1;
update public.meet_rec set status = 'done' where by_persona = 'dana';
insert into r select 'sum', (select string_agg(array_to_string(personas, ','), ';') from public.auto_alerts where kind = 'sum');
insert into r select 'tick1', private.nf_tick()::text;
insert into r select 'tick2_dedupe', private.nf_tick()::text;
insert into r select 'kinds', (select string_agg(kind || ':' || array_to_string(personas, ','), ' ' order by kind, id) from public.auto_alerts where kind in ('pre', 'rec', 'team', 'task_at', 'booked', 'stale'));
insert into r select 'pre_body', (select body from public.auto_alerts where kind = 'pre' limit 1);
insert into r select 'push_rows', (select count(*) from public.push_queue where nk in ('pre', 'rec', 'team', 'task_at', 'booked', 'task_new') and done_at is null)::text;

-- the bell: Mor sees her items, not Tamara's; mgr does not see routed kinds he was not routed
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'bell_mor', pg_temp.try($q$select string_agg(x->>'kind', ',' order by x->>'kind') from jsonb_array_elements(public.auto_my_alerts(now() - interval '1 hour')->'items') x$q$);
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into r select 'bell_orel', pg_temp.try($q$select coalesce(string_agg(x->>'kind', ',' order by x->>'kind'), '') from jsonb_array_elements(public.auto_my_alerts(now() - interval '1 hour')->'items') x$q$);
insert into r select 'push_status', pg_temp.try($q$select public.push_status()->>'allowed'$q$);
reset role;
-- claim: newlead rows go to their own personas
insert into r select 'claim', (select jsonb_array_length(public.push_claim()->'items'))::text;

select k, v from r;
rollback;
