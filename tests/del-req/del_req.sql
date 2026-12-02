-- 0160 lead_del_request / lead_del_return: local test (rolled back). psql -d myside_test -f tests/del-req/del_req.sql
-- every row of the result must say ok
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.anon() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text, want text); grant all on r to authenticated;
insert into public.app_leads(id, data) values
  ('T-DR1', '{"id":"T-DR1","name":"בדיקה מחיקה","rep":"dana","coord":"shiran","stage":"new"}'),
  ('T-DR2', '{"id":"T-DR2","name":"בדיקה שתיים","rep":"dana","stage":"new"}')
  on conflict (id) do update set data = excluded.data;

-- someone who cannot change the client is refused
select pg_temp.as_('00000000-0000-0000-0000-000000000010'); set local role authenticated;
insert into r select 'other_forbidden', pg_temp.try($q$select public.lead_del_request('T-DR1', 'x')::text$q$), 'ERR:forbidden';
reset role;
-- the seller asks
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
insert into r select 'req_ok', public.lead_del_request('T-DR1', '  ליד   כפול  ')->>'ok', 'true';
insert into r select 'req_again', public.lead_del_request('T-DR1', 'שוב')->>'already', 'true';
insert into r select 'team_cannot_return', pg_temp.try($q$select public.lead_del_return('T-DR1')::text$q$), 'ERR:forbidden';
reset role;
insert into r select 'owner_orel', (select rep || '/' || coord from public.app_leads where id = 'T-DR1'), 'orel/orel';
insert into r select 'why_trim', (select data->'delreq'->>'why' from public.app_leads where id = 'T-DR1'), 'ליד כפול';
insert into r select 'by', (select data->'delreq'->>'byP' || '/' || (data->'delreq'->>'prevRep') || '/' || (data->'delreq'->>'prevCoord') from public.app_leads where id = 'T-DR1'), 'dana/dana/shiran';
insert into r select 'note', (select (data->'notes'->-1->>'x') like 'בקשת מחיקה מ%ליד כפול%' from public.app_leads where id = 'T-DR1')::text, 'true';
insert into r select 'bell_orel_only', (select string_agg(array_to_string(personas, ','), ';') from public.auto_alerts where lead_id = 'T-DR1' and kind = 'delreq'), 'orel';
insert into r select 'push_queued', (select count(*)::text from public.push_queue where lead_id = 'T-DR1' and nk = 'delreq'), '1';
-- the Fireberry sync (no user) brings the same people as before: the client stays with Orel
select pg_temp.anon();
update public.app_leads set data = data || '{"rep":"dana","coord":"shiran","stage":"contact"}' where id = 'T-DR1';
insert into r select 'sync_same_keeps', (select rep || '/' || coord || '/' || (data ? 'delreq')::text || '/' || (data->>'stage') from public.app_leads where id = 'T-DR1'), 'orel/orel/true/contact';
-- a browser save cannot drop the request or move the client
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
update public.app_leads set data = (data - 'delreq') || '{"rep":"dana"}' where id = 'T-DR1';
insert into r select 'save_keeps', (select rep || '/' || (data ? 'delreq')::text from public.app_leads where id = 'T-DR1'), 'orel/true';
-- a lead without a coordinator keeps coord empty
select pg_temp.as_('00000000-0000-0000-0000-00000000000c'); set local role authenticated;
select public.lead_del_request('T-DR2', null);
reset role;
insert into r select 'no_coord', (select rep || '/' || coalesce(coord, '-') || '/' || coalesce(data->'delreq'->>'why', '-') from public.app_leads where id = 'T-DR2'), 'orel/-/-';
-- Fireberry changes the seller after the request: Fireberry wins, request dropped
select pg_temp.anon();
update public.app_leads set data = data || '{"rep":"yossi"}' where id = 'T-DR2';
insert into r select 'fb_change_wins', (select rep || '/' || (data ? 'delreq')::text from public.app_leads where id = 'T-DR2'), 'yossi/false';
-- Orel gives T-DR1 back
select pg_temp.as_('00000000-0000-0000-0000-00000000000b'); set local role authenticated;
insert into r select 'return_ok', public.lead_del_return('T-DR1')->>'ok', 'true';
insert into r select 'return_none', pg_temp.try($q$select public.lead_del_return('T-DR1')::text$q$), 'ERR:no_request';
reset role;
insert into r select 'back_to_people', (select rep || '/' || coord || '/' || (data ? 'delreq')::text from public.app_leads where id = 'T-DR1'), 'dana/shiran/false';
insert into r select 'requester_told', (select string_agg(array_to_string(personas, ','), ';') from public.auto_alerts where lead_id = 'T-DR1' and kind = 'delreq' and body like '↩️%'), 'dana';
-- an insert never carries a request
insert into public.app_leads(id, data) values ('T-DR3', '{"id":"T-DR3","rep":"dana","delreq":{"x":1}}');
insert into r select 'insert_strips', (select (data ? 'delreq')::text from public.app_leads where id = 'T-DR3'), 'false';

select k, case when v is not distinct from want then 'ok' else 'FAIL got ' || coalesce(v, 'null') || ' want ' || want end res from r;
rollback;
