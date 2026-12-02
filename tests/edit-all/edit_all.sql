-- 0169 Tamara edits all: local test (rolled back). psql -d myside_test -f tests/edit-all/edit_all.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
create temp table r(k text, v text, want text); grant all on r to authenticated;
create temp table v(k text, x text); grant all on v to authenticated;
update public.auto_config set mode = 'shadow' where id = 1;
-- an admin client (rep orel) and a client of Mor (rep dana); neither is Tamara's
insert into public.app_leads(id, data) values
  ('T-EA1', '{"id":"T-EA1","name":"לקוח של מנהל","phone":"0501111111","stage":"new","rep":"orel","ss":"new","tasks":[]}'),
  ('T-EA2', '{"id":"T-EA2","name":"לקוח של מור","phone":"0502222222","stage":"meeting","rep":"dana","coord":"michal"}')
  on conflict (id) do update set data = excluded.data;
insert into v values ('d', ((now() at time zone 'Asia/Jerusalem')::date + 3)::text);
-- Orel (b, manager) books a meeting with Or on Mor's client
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into v select 'm', public.meet_book('T-EA2', '301', 'or', (select x::date from v where k = 'd'), '15:00', 120, false)->>'id';
reset role;

-- Tamara (e)
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
insert into r select 'tamara_list_before', (select count(*)::text from public.app_leads where id in ('T-EA1', 'T-EA2')), '0';
insert into r select 'save_status', pg_temp.try($q$select (public.lead_save_ext('T-EA1', '{"ss":"noans","stage":"contact","rep":"shiran","coord":"shiran","fb":{"x":1}}'::jsonb))->>'id'$q$), 'T-EA1';
insert into r select 'save_task', pg_temp.try($q$select (public.lead_save_ext('T-EA1', '{"tasks":[{"id":"t1","text":"להתקשר","who":"shiran","by":"shiran","d":"2026-12-01"}]}'::jsonb))->>'tw'$q$), '["shiran"]';
insert into r select 'tamara_list_after_task', (select count(*)::text from public.app_leads where id = 'T-EA1'), '1';
insert into r select 'tamara_list_mor_still_hidden', (select count(*)::text from public.app_leads where id = 'T-EA2'), '0';
insert into r select 'move_any', pg_temp.try(format($q$select (public.meet_move(%L, %L::date + 1, '11:00', 60, 'dana'))->>'owner'$q$, (select x from v where k='m'), (select x from v where k='d'))), 'dana';
insert into r select 'guest_any', pg_temp.try(format($q$select (public.meet_guest(%L, 'a@b.co'))::text is not null$q$, (select x from v where k='m'))), 'true';
insert into r select 'cancel_any', pg_temp.try(format($q$select public.meet_cancel(%L)::text$q$, (select x from v where k='m'))), 'true';
insert into r select 'book_any', pg_temp.try($q$select (public.meet_book('T-EA1', '301', 'or', current_date + 4, '10:00', 60, false)->>'id') is not null$q$), 'true';
insert into r select 'del_strip', pg_temp.try($q$select (public.lead_save_ext('T-EA1', '{}'::jsonb, array['rep','ss']))->>'id'$q$), 'T-EA1';
reset role;
insert into r select 'kept_rep_coord_fb', (select coalesce(data->>'rep','-') || '/' || coalesce(data->>'coord','-') || '/' || coalesce(data->>'fb','-') from public.app_leads where id = 'T-EA1'), 'orel/-/-';
insert into r select 'status_saved', (select coalesce(data->>'ss','-') || '/' || (data->>'stage') from public.app_leads where id = 'T-EA1'), '-/contact';
insert into r select 'orel_notified', (select (count(*) > 0)::text from public.auto_alerts where lead_id = 'T-EA1' and kind = 'leadedit'), 'true';

-- Mor (c) and Snir (f): no lead_save_ext, no moving Or's meetings that are not theirs
select pg_temp.as_('00000000-0000-0000-0000-00000000000b');
set local role authenticated;
insert into v select 'm2', public.meet_book('T-EA2', '301', 'or', (select x::date from v where k = 'd') + 2, '15:00', 60, false)->>'id';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000c');
set local role authenticated;
insert into r select 'mor_save_ext', left(pg_temp.try($q$select public.lead_save_ext('T-EA1', '{"ss":"x"}'::jsonb)::text$q$), 13), 'ERR:forbidden';
insert into r select 'mor_can_see_admin', (select count(*)::text from public.app_leads where id = 'T-EA1'), '0';
reset role;
select pg_temp.as_('00000000-0000-0000-0000-00000000000f');
set local role authenticated;
insert into r select 'snir_move_or', left(pg_temp.try(format($q$select public.meet_move(%L, %L::date + 3, '11:00', 60)::text$q$, (select x from v where k='m2'), (select x from v where k='d'))), 13), 'ERR:forbidden';
reset role;
select k, v, want, case when want is null or v = want then 'ok' else 'FAIL' end res from r order by res desc, k;
rollback;
