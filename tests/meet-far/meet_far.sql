-- 0153: book / move up to 5 months ahead (rolled back). psql -d myside_test -f tests/meet-far/meet_far.sql
begin;
\set ON_ERROR_STOP 1
create function pg_temp.as_(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2', 'role', 'authenticated')::text, true) $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ declare g text; begin execute q into g; return coalesce(g, 'null'); exception when others then return 'ERR:' || sqlerrm; end $$;
grant execute on function pg_temp.try(text) to authenticated;
update public.auto_config set mode = 'shadow' where id = 1;
insert into public.app_leads(id, data) values ('T-FAR1', '{"id":"T-FAR1","name":"בדיקה רחוק","phone":"0501234567","stage":"meeting","coord":"shiran"}'),
  ('T-FAR2', '{"id":"T-FAR2","name":"בדיקה רחוק 2","phone":"0501234568","stage":"meeting","coord":"shiran"}')
  on conflict (id) do update set data = excluded.data;
create temp table r(k text, v text); grant all on r to authenticated;
create temp table x(d0 date); insert into x values ((now() at time zone 'Asia/Jerusalem')::date); grant all on x to authenticated;
select pg_temp.as_('00000000-0000-0000-0000-00000000000e');
set local role authenticated;
-- 4 months + a bit (~125 days): was bad_time before (60 days), now ok
insert into r select 'book_4m', pg_temp.try(format($q$select public.meet_book('T-FAR1','301','dana',%L,'11:00',120,false)->>'id'$q$, (select d0 + 125 from x)));
-- past 5 months + 2 days: still refused
insert into r select 'book_6m', pg_temp.try(format($q$select public.meet_book('T-FAR2','301','dana',%L,'11:00',120,false)->>'id'$q$, (select d0 + 190 from x)));
-- move the 4-month one to ~5 months (150 days)
insert into r select 'move_5m', pg_temp.try(format($q$select public.meet_move(%L::uuid,%L,'12:00',120,'dana',false)::text$q$, (select v from r where k = 'book_4m'), (select d0 + 150 from x)));
insert into r select 'move_6m', pg_temp.try(format($q$select public.meet_move(%L::uuid,%L,'12:00',120,'dana',false)::text$q$, (select v from r where k = 'book_4m'), (select d0 + 190 from x)));
reset role;
select k, v,
  case k when 'book_4m' then v !~ '^ERR' when 'book_6m' then v like 'ERR:bad_time%' when 'move_5m' then v !~ '^ERR' when 'move_6m' then v like 'ERR:bad_time%' end as pass
from r order by k;
rollback;
