-- Security tests that run INSIDE the Supabase SQL editor.
-- Everything (sample users, sample clients, test results) runs in one transaction and is ROLLED BACK at the end.
-- Nothing stays in the database. Sample data only.
begin;

create function pg_temp.t(n int, name text, r text, uid text, aal text, q text, expected text, keep boolean default false) returns void
language plpgsql as $f$
declare got text;
begin
  perform set_config('request.jwt.claims',
    case when uid is null then '' else json_build_object('sub', uid, 'aal', aal, 'role', r)::text end, true);
  if r <> 'postgres' then execute format('set local role %I', r); end if;
  begin
    execute q into got;
    got := coalesce(got, '');
    if not keep then raise exception using errcode = 'P0099', message = got; end if;  -- undo this test's changes
  exception when sqlstate 'P0099' then
    got := sqlerrm;
  when others then
    got := 'ERROR';
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into pg_temp.results values (n, name, got = expected, got, expected);
end $f$;

create temp table results(n int, name text, ok boolean, got text, expected text);

-- sample data
-- Sample data only (fake names). Never real clients.
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@example.test'),
 ('00000000-0000-0000-0000-00000000000b','manager@example.test'),
 ('00000000-0000-0000-0000-00000000000c','sales1@example.test'),
 ('00000000-0000-0000-0000-00000000000d','sales2@example.test'),
 ('00000000-0000-0000-0000-00000000000e','coord@example.test'),
 ('00000000-0000-0000-0000-00000000000f','finance@example.test'),
 ('00000000-0000-0000-0000-000000000010','left@example.test');

insert into public.profiles(id, full_name, role, active) values
 ('00000000-0000-0000-0000-00000000000a','Admin Test','admin',true),
 ('00000000-0000-0000-0000-00000000000b','Manager Test','manager',true),
 ('00000000-0000-0000-0000-00000000000c','Sales One','sales',true),
 ('00000000-0000-0000-0000-00000000000d','Sales Two','sales',true),
 ('00000000-0000-0000-0000-00000000000e','Coordinator','coordinator',true),
 ('00000000-0000-0000-0000-00000000000f','Finance','finance',true),
 ('00000000-0000-0000-0000-000000000010','Former Employee','sales',false)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, active = excluded.active;

insert into public.clients(id, fireberry_id, owner_id, full_name, phone) values
 ('10000000-0000-0000-0000-000000000001','FB-1','00000000-0000-0000-0000-00000000000c','Client A (sales1)','050-0000001'),
 ('10000000-0000-0000-0000-000000000002','FB-2','00000000-0000-0000-0000-00000000000d','Client B (sales2)','050-0000002'),
 ('10000000-0000-0000-0000-000000000003','FB-3','00000000-0000-0000-0000-00000000000d','Client C (sales2, coord meeting)','050-0000003'),
 ('10000000-0000-0000-0000-000000000004','FB-4','00000000-0000-0000-0000-000000000010','Client D (former employee)','050-0000004');

insert into public.client_financials(client_id, monthly_income, equity) values
 ('10000000-0000-0000-0000-000000000001', 25000, 400000),
 ('10000000-0000-0000-0000-000000000003', 18000, 250000);

insert into public.meetings(fireberry_id, client_id, owner_id, status) values
 ('FBM-1','10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-00000000000e','נקבעה');

insert into public.deals(fireberry_id, client_id, owner_id, product, amount, status) values
 ('FBD-1','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000d','מקדמה',5770,'שולם');

-- ---- app port (0004): personas + sample leads/state. Sample data only.
update public.profiles set app_users = '{orel}'   where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set app_users = '{dana}'   where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set app_users = '{michal,omer}' where id = '00000000-0000-0000-0000-00000000000d';
update public.profiles set app_users = '{shiran}' where id = '00000000-0000-0000-0000-00000000000e';
update public.profiles set app_users = '{yossi}'  where id = '00000000-0000-0000-0000-00000000000f';
insert into public.app_leads(id, data) values
 ('LA', '{"id":"LA","name":"Lead A","rep":"dana","coord":"shiran","stage":"new"}'),
 ('LB', '{"id":"LB","name":"Lead B","rep":"yossi","coord":"shiran","stage":"contact"}'),
 ('LC', '{"id":"LC","name":"Lead C","rep":"dana","coord":"shiran","stage":"meeting"}'),
 ('LD', '{"id":"LD","name":"Lead D","rep":"or","coord":"orel","stage":"new","fp":{"x":1}}'),
 ('LE', '{"id":"LE","name":"Lead E","rep":"michal","coord":"omer","stage":"contact"}')
on conflict (id) do nothing;
insert into public.app_state(key, data) values ('pay','{"coord":{"hourly":45}}'), ('cal','[]') on conflict (key) do nothing;
insert into public.app_state(key, data) values ('pj','{"projects":[{"id":"kg1"},{"id":"p2"}]}') on conflict (key) do update set data = excluded.data; -- rolled back at the end

-- tests
select pg_temp.t(1, $q$משתמש לא מחובר לא רואה אף לקוח$q$, 'anon', null, null, $q$select count(*) from public.clients$q$, $q$ERROR$q$);
select pg_temp.t(2, $q$משתמש לא מחובר לא יכול לפתוח כרטיס$q$, 'anon', null, null, $q$select public.open_client('10000000-0000-0000-0000-000000000001')$q$, $q$ERROR$q$);
select pg_temp.t(3, $q$מחובר בלי אימות דו-שלבי רואה 0 לקוחות$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal1$q$, $q$select count(*) from public.clients$q$, $q$0$q$);
select pg_temp.t(4, $q$מחובר בלי אימות דו-שלבי לא יכול לייצא$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal1$q$, $q$select count(*) from public.export_clients()$q$, $q$ERROR$q$);
select pg_temp.t(5, $q$איש מכירות רואה רק את הלקוחות שלו$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select count(*) from public.clients$q$, $q$1$q$);
select pg_temp.t(6, $q$איש מכירות לא רואה לקוח של עמית$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select count(*) from public.clients where id = '10000000-0000-0000-0000-000000000002'$q$, $q$0$q$);
select pg_temp.t(7, $q$איש מכירות לא יכול לפתוח כרטיס של עמית$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select public.open_client('10000000-0000-0000-0000-000000000002')$q$, $q$ERROR$q$);
select pg_temp.t(8, $q$מתאמת רואה רק לקוח שקבעה לו פגישה$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000e$q$, $q$aal2$q$, $q$select count(*) from public.clients$q$, $q$1$q$);
select pg_temp.t(9, $q$מתאמת לא רואה נתונים פיננסיים$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000e$q$, $q$aal2$q$, $q$select public.get_client_financials('10000000-0000-0000-0000-000000000003')$q$, $q$ERROR$q$);
select pg_temp.t(10, $q$מנהל רואה את כל הלקוחות$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal2$q$, $q$select count(*) from public.clients$q$, $q$4$q$);
select pg_temp.t(11, $q$כספים רואה רק לקוחות עם עסקה$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000f$q$, $q$aal2$q$, $q$select count(*) from public.clients$q$, $q$1$q$);
select pg_temp.t(12, $q$עובד שעזב (מושבת) רואה 0$q$, 'authenticated', $q$00000000-0000-0000-0000-000000000010$q$, $q$aal2$q$, $q$select count(*) from public.clients$q$, $q$0$q$);
select pg_temp.t(13, $q$עובד שעזב לא יכול לפתוח כרטיס$q$, 'authenticated', $q$00000000-0000-0000-0000-000000000010$q$, $q$aal2$q$, $q$select public.open_client('10000000-0000-0000-0000-000000000001')$q$, $q$ERROR$q$);
select pg_temp.t(14, $q$אין גישה ישירה לטבלה הפיננסית (גם למנהל)$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal2$q$, $q$select count(*) from public.client_financials$q$, $q$ERROR$q$);
select pg_temp.t(15, $q$בעלים רואה פיננסי של הלקוח שלו$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select (public.get_client_financials('10000000-0000-0000-0000-000000000001')->>'equity')$q$, $q$400000$q$);
select pg_temp.t(16, $q$איש מכירות לא יכול לייצא$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select count(*) from public.export_clients()$q$, $q$ERROR$q$);
select pg_temp.t(17, $q$מנהל יכול לייצא$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal2$q$, $q$select count(*) from public.export_clients()$q$, $q$4$q$);
select pg_temp.t(18, $q$משתמש לא יכול לשנות לקוח (Fireberry הוא המקור)$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$update public.clients set full_name='x' where id='10000000-0000-0000-0000-000000000001'$q$, $q$ERROR$q$);
select pg_temp.t(19, $q$משתמש לא יכול למחוק לקוח$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal2$q$, $q$delete from public.clients where id='10000000-0000-0000-0000-000000000001'$q$, $q$ERROR$q$);
select pg_temp.t(20, $q$משתמש לא יכול להוסיף לקוח$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000b$q$, $q$aal2$q$, $q$insert into public.clients(fireberry_id, full_name) values ('X','x')$q$, $q$ERROR$q$);
select pg_temp.t(21, $q$משתמש לא יכול לקדם את עצמו למנהל$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$update public.profiles set role='admin' where id='00000000-0000-0000-0000-00000000000c'$q$, $q$ERROR$q$);
select pg_temp.t(22, $q$איש מכירות לא יכול להפעיל פעולת אדמין$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select public.admin_set_user('00000000-0000-0000-0000-00000000000c','admin',true)$q$, $q$ERROR$q$);
select pg_temp.t(23, $q$אדמין לא יכול להשבית את עצמו$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000a$q$, $q$aal2$q$, $q$select public.admin_set_user('00000000-0000-0000-0000-00000000000a','admin',false)$q$, $q$ERROR$q$);
select pg_temp.t(25, $q$איש מכירות יכול לרשום הערה ללקוח שלו$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$insert into public.activities(client_id, kind, body) values ('10000000-0000-0000-0000-000000000001','note','שיחה טובה') returning 'ok'$q$, $q$ok$q$);
select pg_temp.t(26, $q$איש מכירות לא יכול לרשום הערה ללקוח של עמית$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$insert into public.activities(client_id, kind, body) values ('10000000-0000-0000-0000-000000000002','note','x')$q$, $q$ERROR$q$);
select pg_temp.t(27, $q$לא ניתן להתחזות לכותב אחר$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$insert into public.activities(client_id, author_id, kind, body) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000d','note','x')$q$, $q$ERROR$q$);
select pg_temp.t(29, $q$איש מכירות לא רואה את יומן הביקורת$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000c$q$, $q$aal2$q$, $q$select count(*) from public.audit_log$q$, $q$0$q$);
select pg_temp.t(30, $q$אף אחד לא יכול למחוק מיומן הביקורת (גם לא אדמין)$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000a$q$, $q$aal2$q$, $q$delete from public.audit_log$q$, $q$ERROR$q$);
select pg_temp.t(31, $q$יומן הביקורת לא ניתן לעריכה גם ברמת השרת$q$, 'postgres', null, null, $q$update public.audit_log set action='x'$q$, $q$ERROR$q$);
select pg_temp.t(32, $q$אין גישה לטבלת הסנכרון$q$, 'authenticated', $q$00000000-0000-0000-0000-00000000000a$q$, $q$aal2$q$, $q$select count(*) from public.sync_runs$q$, $q$ERROR$q$);

-- ---- full app port (0004)
select pg_temp.t(100, $q$לא מחובר לא רואה לידים במערכת$q$, 'anon', null, null, $q$select count(*) from public.app_leads$q$, $q$ERROR$q$);
select pg_temp.t(101, $q$בלי אימות דו-שלבי רואים 0 לידים$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal1', $q$select count(*) from public.app_leads$q$, $q$0$q$);
select pg_temp.t(102, $q$מור רואה רק את הלידים שלה (2)$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$select string_agg(id, ',' order by id) from public.app_leads$q$, $q$LA,LC$q$);
select pg_temp.t(103, $q$שון רואה לידים בשני התפקידים שלו$q$, 'authenticated', '00000000-0000-0000-0000-00000000000d', 'aal2', $q$select string_agg(id, ',' order by id) from public.app_leads$q$, $q$LE$q$);
select pg_temp.t(104, $q$תמרה רואה רק לידים שהיא מתאמת$q$, 'authenticated', '00000000-0000-0000-0000-00000000000e', 'aal2', $q$select string_agg(id, ',' order by id) from public.app_leads$q$, $q$LA,LB,LC$q$);
select pg_temp.t(105, $q$מנהל רואה את כל הלידים$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$select count(*) from public.app_leads$q$, $q$5$q$);
select pg_temp.t(106, $q$שניר רואה את שלו + לידים לליווי פיננסי$q$, 'authenticated', '00000000-0000-0000-0000-00000000000f', 'aal2', $q$select string_agg(id, ',' order by id) from public.app_leads$q$, $q$LB,LC,LD$q$);
select pg_temp.t(107, $q$עובד מושבת רואה 0 לידים$q$, 'authenticated', '00000000-0000-0000-0000-000000000010', 'aal2', $q$select count(*) from public.app_leads$q$, $q$0$q$);
select pg_temp.t(108, $q$אי אפשר לערוך ליד של עמית$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_leads set data = data || '{"name":"x"}' where id = 'LE' returning 1) select count(*) from u$q$, $q$0$q$);
select pg_temp.t(109, $q$אפשר לערוך ליד שלי$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_leads set data = data || '{"stage":"contact"}' where id = 'LA' returning 1) select count(*) from u$q$, $q$1$q$);
select pg_temp.t(110, $q$אי אפשר להעביר ליד שלי לזר כדי להסתיר אותו$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$update public.app_leads set data = data || '{"rep":"michal","coord":"omer"}' where id = 'LA'$q$, $q$ERROR$q$);
select pg_temp.t(111, $q$אי אפשר ליצור ליד בשם איש מכירות אחר$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_leads(id, data) values ('LX', '{"rep":"michal","coord":"omer"}')$q$, $q$ERROR$q$);
select pg_temp.t(112, $q$מתאמת יכולה ליצור ליד שהיא מתאמת$q$, 'authenticated', '00000000-0000-0000-0000-00000000000e', 'aal2', $q$insert into public.app_leads(id, data) values ('LY', '{"rep":"dana","coord":"shiran"}') returning 'ok'$q$, $q$ok$q$);
select pg_temp.t(113, $q$מזהה ליד לא תקין נחסם$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$insert into public.app_leads(id, data) values ('x''; drop table x', '{}')$q$, $q$ERROR$q$);
select pg_temp.t(114, $q$אי אפשר לזייף מי עדכן$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_leads(id, data, updated_by) values ('LZ', '{"rep":"dana"}', '00000000-0000-0000-0000-00000000000b')$q$, $q$ERROR$q$);
select pg_temp.t(115, $q$איש מכירות לא יכול למחוק ליד$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with d as (delete from public.app_leads where id = 'LA' returning 1) select count(*) from d$q$, $q$0$q$);
select pg_temp.t(116, $q$מנהל יכול למחוק ליד$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$with d as (delete from public.app_leads where id = 'LA' returning 1) select count(*) from d$q$, $q$1$q$);
select pg_temp.t(118, $q$איש מכירות לא יכול לשנות את מודל השכר$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_state set data = '{}' where key = 'pay' returning 1) select count(*) from u$q$, $q$0$q$);
select pg_temp.t(119, $q$איש מכירות לא יכול ליצור מפתח הגדרות$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_state(key, data) values ('targets', '{}')$q$, $q$ERROR$q$);
select pg_temp.t(120, $q$איש מכירות יכול לעדכן את היומן המשותף$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_state set data = '[1]' where key = 'cal' returning 1) select count(*) from u$q$, $q$1$q$);
select pg_temp.t(121, $q$מנהל יכול לשנות את מודל השכר$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$with u as (update public.app_state set data = '{}' where key = 'pay' returning 1) select count(*) from u$q$, $q$1$q$);
select pg_temp.t(122, $q$איש מכירות לא יכול למחוק הגדרות$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with d as (delete from public.app_state where key = 'cal' returning 1) select count(*) from d$q$, $q$0$q$);
select pg_temp.t(123, $q$בלי אימות דו-שלבי אין גישה להגדרות$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal1', $q$select count(*) from public.app_state$q$, $q$0$q$);
select pg_temp.t(133, $q$איש מכירות לא יכול למחוק פרויקט$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$update public.app_state set data = jsonb_set(data, '{projects}', '[{"id":"kg1"}]') where key = 'pj'$q$, $q$ERROR$q$);
select pg_temp.t(134, $q$איש מכירות יכול להוסיף פרויקט (סיור מהיר)$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_state set data = jsonb_set(data, '{projects}', (data->'projects') || '[{"id":"p3"}]') where key = 'pj' returning 1) select count(*) from u$q$, $q$1$q$);
select pg_temp.t(135, $q$מנהל יכול למחוק פרויקט$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$with u as (update public.app_state set data = jsonb_set(data, '{projects}', '[{"id":"kg1"}]') where key = 'pj' returning 1) select count(*) from u$q$, $q$1$q$);
select pg_temp.t(124, $q$אפשר לרשום אירוע פעילות$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_events(data) values ('{"t":"meet","u":"dana","d":"2026-11-15"}') returning 'ok'$q$, $q$ok$q$);
select pg_temp.t(125, $q$אי אפשר לרשום אירוע למשתמש שלא קיים$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_events(data) values ('{"t":"meet","u":"hacker"}')$q$, $q$ERROR$q$);
select pg_temp.t(126, $q$אי אפשר לזייף מי רשם אירוע$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$insert into public.app_events(data, created_by) values ('{"u":"dana"}', '00000000-0000-0000-0000-00000000000b')$q$, $q$ERROR$q$);
select pg_temp.t(127, $q$אי אפשר לערוך אירוע$q$, 'authenticated', '00000000-0000-0000-0000-00000000000b', 'aal2', $q$update public.app_events set data = '{}'$q$, $q$ERROR$q$);
select pg_temp.t(128, $q$משתמש לא יכול לשייך לעצמו תפקיד במערכת$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$update public.profiles set app_users = '{orel}' where id = '00000000-0000-0000-0000-00000000000c'$q$, $q$ERROR$q$);
select pg_temp.t(129, $q$איש מכירות לא יכול לשייך תפקידים$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$select public.admin_set_personas('00000000-0000-0000-0000-00000000000c', '{orel}')$q$, $q$ERROR$q$);
select pg_temp.t(130, $q$אדמין לא יכול לתת תפקיד מנהל לאיש מכירות$q$, 'authenticated', '00000000-0000-0000-0000-00000000000a', 'aal2', $q$select public.admin_set_personas('00000000-0000-0000-0000-00000000000c', '{or}')$q$, $q$ERROR$q$);
select pg_temp.t(131, $q$אותו תפקיד לא ניתן לשני משתמשים$q$, 'authenticated', '00000000-0000-0000-0000-00000000000a', 'aal2', $q$select public.admin_set_personas('00000000-0000-0000-0000-00000000000c', '{shiran}')$q$, $q$ERROR$q$);
select pg_temp.t(132, $q$אדמין יכול לשייך תפקיד תקין$q$, 'authenticated', '00000000-0000-0000-0000-00000000000a', 'aal2', $q$select public.admin_set_personas('00000000-0000-0000-0000-000000000010', '{}'); select 'ok'$q$, $q$ok$q$);
select pg_temp.t(190, $q$שינוי בליד נרשם ביומן הביקורת$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$with u as (update public.app_leads set data = data || '{"stage":"follow"}' where id = 'LA' returning 1) select count(*) from u$q$, '1', true);
select pg_temp.t(191, $q$השינוי מופיע ביומן$q$, 'postgres', null, null, $q$select (count(*)>=1)::text from public.audit_log where table_name='app_leads' and record_id='LA' and action='update'$q$, 'true');

select pg_temp.t(28, $q$פתיחת כרטיס נרשמת ביומן$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$select public.open_client('10000000-0000-0000-0000-000000000001')::text is not null$q$, 'true', true);
select pg_temp.t(281, $q$הצפייה מופיעה ביומן$q$, 'postgres', null, null, $q$select (count(*)>=1)::text from public.audit_log where action='view' and record_id='10000000-0000-0000-0000-000000000001' and actor_id='00000000-0000-0000-0000-00000000000c'$q$, 'true');
select pg_temp.t(24, $q$השבתת עובד (פעולת אדמין)$q$, 'authenticated', '00000000-0000-0000-0000-00000000000a', 'aal2', $q$select public.admin_set_user('00000000-0000-0000-0000-00000000000c','sales',false)::text$q$, '', true);
select pg_temp.t(241, $q$עובד שהושבת חסום מיד$q$, 'authenticated', '00000000-0000-0000-0000-00000000000c', 'aal2', $q$select count(*) from public.clients$q$, '0');

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000ff','new@example.test');
select pg_temp.t(33, $q$משתמש חדש נוצר כלא-פעיל ולא רואה כלום$q$, 'authenticated', '00000000-0000-0000-0000-0000000000ff', 'aal2', $q$select (public.my_profile()->>'active') || '/' || (select count(*) from public.clients)$q$, 'false/0');

-- one result row (the SQL editor shows only the last result)
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary,
       coalesce(string_agg(n || '. ' || name || ' (got ' || got || ')', ' | ') filter (where not ok), 'none') as failures
from pg_temp.results;
rollback;
