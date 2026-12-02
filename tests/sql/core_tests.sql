-- Security + logic tests. Run against a local DB built with:
--   node tools/new-business.mjs local businesses/example-clinic.json
-- then: psql -d salescore_example_clinic -f tests/sql/core_tests.sql
-- Every test runs inside a transaction that is rolled back at the end.
\set ON_ERROR_STOP 1
begin;
create schema t;
create table t.results(n serial, name text, pass boolean);
grant usage on schema t to authenticated, anon;
grant all on t.results to authenticated, anon;
grant usage on sequence t.results_n_seq to authenticated, anon;

create function t.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  insert into t.results(name, pass) values (name, coalesce(cond, false));
  if not coalesce(cond, false) then raise exception 'FAIL: %', name; end if;
end $$;
-- run statement, expect an error whose message contains `expect`
create function t.throws(stmt text, expect text, name text) returns void language plpgsql as $$
begin
  begin execute stmt;
  exception when others then
    if position(expect in sqlerrm) > 0 then insert into t.results(name, pass) values (name, true); return; end if;
    raise exception 'FAIL: % (wrong error: %)', name, sqlerrm;
  end;
  raise exception 'FAIL: % (no error)', name;
end $$;
create function t.uid(mail text) returns uuid language sql as $$ select id from public.profiles where email = mail $$;
create function t.as(mail text, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.uid(mail), 'aal', aal, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function t.anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon'; end $$;
create function t.reset() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Routing: round robin among the role in the default rule, source rule wins
-- ---------------------------------------------------------------------------
insert into public.leads(full_name, phone, source) values ('ליד 1', '050-111-1111', 'facebook'), ('ליד 2', '0502222222', 'facebook'), ('ליד 3', '0503333333', 'facebook');
select t.ok((select count(distinct owner_id) from public.leads where full_name in ('ליד 1','ליד 2')) = 2, 'round robin spreads leads across consultants');
select t.ok((select bool_and(p.role = 'consultant') from public.leads l join public.profiles p on p.id = l.owner_id where l.full_name like 'ליד %'), 'default rule routes to consultant role');
insert into public.leads(full_name, phone, source) values ('ממליץ', '0504444444', 'referral');
select t.ok((select p.role from public.leads l join public.profiles p on p.id = l.owner_id where l.full_name = 'ממליץ') = 'reception', 'source-specific rule routes referral to reception');
select t.ok((select phone from public.leads where full_name = 'ליד 1') = '0501111111', 'phone normalised to digits');
select t.ok((select stage from public.leads where full_name = 'ליד 1') = 'new', 'first open stage is the default');
select t.ok((select count(*) from public.activities a join public.leads l on l.id = a.lead_id where l.full_name = 'ליד 1' and a.kind = 'created') = 1, 'created activity written');

-- ---------------------------------------------------------------------------
-- Visibility
-- ---------------------------------------------------------------------------
create temp table ids as select
  (select id from public.leads where full_name = 'ליד 1') as l1,
  (select owner_id from public.leads where full_name = 'ליד 1') as o1,
  (select email from public.profiles where id = (select owner_id from public.leads where full_name = 'ליד 1')) as o1mail,
  (select email from public.profiles p where p.role = 'consultant' and p.id <> (select owner_id from public.leads where full_name = 'ליד 1') limit 1) as othermail;
grant select on ids to authenticated, anon;

select t.as((select o1mail from ids));
select t.ok((select count(*) from public.leads where id = (select l1 from ids)) = 1, 'owner sees own lead');
select t.reset();
select t.as((select othermail from ids));
select t.ok((select count(*) from public.leads where id = (select l1 from ids)) = 0, 'other consultant does NOT see the lead');
select t.ok((select count(*) from public.search_leads('ליד 1')) = 1, 'but can FIND it via search');
select t.ok((select phone_tail from public.search_leads('ליד 1')) = '1111', 'search shows only last 4 phone digits');
select t.ok(public.open_lead((select l1 from ids)), 'open from search allowed (search_opens_card)');
select t.ok((select count(*) from public.leads where id = (select l1 from ids)) = 1, 'after opening, card is visible');
select t.reset();
select t.ok((select count(*) from public.audit_log where action = 'open_from_search') = 1, 'opening from search is audited');

select t.as('manager@example.com');
select t.ok((select count(*) from public.leads) = 4, 'manager (see_all) sees every lead');
select t.reset();

-- 2FA required
select t.as('manager@example.com', 'aal1');
select t.ok((select count(*) from public.leads) = 0, 'no 2FA session -> sees nothing');
select t.reset();
-- inactive user
update public.profiles set active = false where email = 'c2@example.com';
select t.as('c2@example.com');
select t.ok((select count(*) from public.leads) = 0, 'deactivated user sees nothing');
select t.ok((select count(*) from public.settings) = 0, 'deactivated user cannot read settings');
select t.reset();
update public.profiles set active = true where email = 'c2@example.com';

-- anon
select t.anon();
select t.throws('select * from public.leads', 'permission denied', 'anon cannot read leads');
select t.ok((public.public_branding() ->> 'business_name') = 'קליניקת דוגמה', 'anon gets login branding only');
select t.reset();

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
select t.as((select o1mail from ids));
select t.throws(format('update public.leads set owner_id = %L where id = %L', t.uid('reception@example.com'), (select l1 from ids)), 'אין הרשאה לשנות שיוך', 'consultant cannot reassign');
select t.throws(format('update public.leads set deleted_at = now() where id = %L', (select l1 from ids)), 'מחיקה רק דרך בקשת מחיקה', 'cannot soft-delete directly');
select t.throws('delete from public.leads', 'permission denied', 'no hard delete');
select t.throws(format('update public.leads set stage = %L where id = %L', 'lost', (select l1 from ids)), 'סיבת אובדן', 'lost stage requires a lost reason');
update public.leads set stage = 'lost', lost_reason = 'price' where id = (select l1 from ids);
select t.ok((select stage from public.leads where id = (select l1 from ids)) = 'lost', 'lost with reason works');
update public.leads set stage = 'booked' where id = (select l1 from ids);
select t.ok((select lost_reason from public.leads where id = (select l1 from ids)) is null, 'leaving lost clears the reason');
update public.settings set business_name = 'x';
select t.ok(not exists (select 1 from public.settings where business_name = 'x'), 'consultant cannot change settings (row untouched)');
select t.reset();

-- Custom fields
select t.as((select o1mail from ids));
select t.throws(format('update public.leads set custom = %L where id = %L', '{"age":"abc"}', (select l1 from ids)), 'חייב להיות מספר', 'number field rejects text');
select t.throws(format('update public.leads set custom = %L where id = %L', '{"treatment":"שיניים"}', (select l1 from ids)), 'ערך לא חוקי', 'select field rejects unknown option');
select t.throws(format('update public.leads set custom = %L where id = %L', '{"nope":1}', (select l1 from ids)), 'שדה לא מוכר', 'unknown field rejected');
update public.leads set custom = '{"age": 34, "treatment": "לייזר"}' where id = (select l1 from ids);
select t.throws(format('update public.leads set stage = %L where id = %L', 'won', (select l1 from ids)), 'חסרים שדות חובה', 'required-from-stage field enforced on stage move');
update public.leads set stage = 'won', custom = custom || '{"health_ok": true}' where id = (select l1 from ids);
select t.ok((select stage from public.leads where id = (select l1 from ids)) = 'won', 'stage move allowed once required field filled');
select t.reset();

-- Delete request flow
select t.as((select o1mail from ids));
insert into public.delete_requests(lead_id, reason) values ((select l1 from ids), 'כפילות');
select t.throws(format('select public.decide_delete(%L, true)', (select id from public.delete_requests limit 1)), 'אין הרשאה', 'consultant cannot approve delete');
select t.reset();
select t.as('manager@example.com');
select public.decide_delete((select id from public.delete_requests limit 1), true);
select t.ok((select count(*) from public.leads where id = (select l1 from ids)) = 0, 'approved delete hides the lead');
select t.reset();
select t.ok((select deleted_at is not null from public.leads where id = (select l1 from ids)), 'lead is soft-deleted, not destroyed');

-- Settings editable by admin; audited
select t.as('admin@example.com');
update public.stages set label = 'פנייה חדשה!' where key = 'new';
select t.ok((select label from public.stages where key = 'new') = 'פנייה חדשה!', 'admin edits stages');
select t.throws('update public.audit_log set action = ''x''', 'permission denied', 'audit log cannot be edited');
select t.throws(format('select public.set_user_role(%L, %L, true)', t.uid('admin@example.com'), 'consultant'), 'לפחות מנהל מערכת אחד', 'cannot demote the last admin');
select t.reset();
select t.ok((select count(*) from public.audit_log where table_name = 'stages' and action = 'update') >= 1, 'settings change audited');

-- Integrations refuse secrets in config
select t.throws('insert into public.integrations(key, provider, config) values (''x'', ''y'', ''{"api_key":"abc"}'')', 'integrations_config_check', 'integration config refuses secrets');

-- Deals: only finance/owner
insert into public.leads(full_name, phone, source) values ('עסקה', '0505555555', 'facebook');
insert into public.deals(lead_id, product_key, amount, status) select id, 'package_5', 3500, 'signed' from public.leads where full_name = 'עסקה';
select t.as((select email from public.profiles where id = (select owner_id from public.leads where full_name = 'עסקה')));
select t.ok((select count(*) from public.deals) = 1, 'owner sees own deal');
select t.reset();
select t.as('reception@example.com');
select t.ok((select count(*) from public.deals) = 0, 'reception (see_all, no see_finance) does not see deal amounts');
select t.reset();
select t.as('manager@example.com');
select t.ok((public.dashboard(date_trunc('month', now())::date) -> 'totals' ->> 'revenue')::numeric = 3500, 'dashboard revenue for manager');
select t.reset();

-- ---------------------------------------------------------------------------
-- Public booking
-- ---------------------------------------------------------------------------
insert into public.booking_links(token, user_id) values ('tok123', t.uid('c1@example.com'));
update public.settings set booking = booking || '{"work_days":[0,1,2,3,4,5,6],"min_notice_hours":0,"day_start":"00:00","day_end":"23:59"}';
select t.anon();
select t.ok((public.booking_info('tok123') ->> 'with') = 'יועצת א', 'booking page info for anon');
select t.ok((select count(*) from public.booking_slots('tok123', current_date + 1, 1)) > 0, 'free slots listed');
create temp table slot as select min(starts_at) s from public.booking_slots('tok123', current_date + 1, 1);
select public.book_meeting('tok123', 'לקוחה חדשה', '052-777-7777', null, (select s from slot));
select t.throws(format('select public.book_meeting(%L, %L, %L, null, %L)', 'tok123', 'אחרת', '0528888888', (select s from slot)), 'כבר לא פנויה', 'same slot cannot be booked twice');
select t.ok(not exists (select 1 from public.booking_slots('tok123', current_date + 1, 1) x where x.starts_at = (select s from slot)), 'booked slot no longer offered');
select t.reset();
select t.ok((select owner_id from public.leads where phone = '0527777777') = t.uid('c1@example.com'), 'booked lead belongs to the link owner');
select t.ok((select count(*) from public.automation_queue) = 0, 'automations are OFF by default: nothing queued');

-- Automation queue when switched on
update public.automations set active = true;
insert into public.leads(full_name, phone, source) values ('אוטו', '0509999999', 'google');
select t.ok((select count(*) from public.automation_queue q join public.leads l on l.id = q.lead_id where l.full_name = 'אוטו') = 1, 'lead_created automation queued when on');
insert into public.meetings(lead_id, owner_id, title, starts_at, ends_at)
  select id, owner_id, 'ייעוץ', now() + interval '3 days', now() + interval '3 days 30 minutes' from public.leads where full_name = 'אוטו';
select t.ok((select q.run_at from public.automation_queue q where q.automation_key = 'remind_day_before') between now() + interval '1 day 23 hours' and now() + interval '2 days 1 hour', 'reminder queued 24h before meeting');
update public.meetings set status = 'cancelled' where title = 'ייעוץ';
select t.ok((select result from public.automation_queue where automation_key = 'remind_day_before') = 'cancelled', 'cancelling meeting cancels reminder');

select format('%s tests passed', count(*)) as result from t.results where pass;
rollback;
