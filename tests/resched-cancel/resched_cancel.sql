-- 0173 local test (rolled back). psql -d myside_test -f tests/resched-cancel/resched_cancel.sql
begin;
\set ON_ERROR_STOP 1
insert into public.app_leads(id, data) values ('T-RC1', '{"id":"T-RC1","name":"ביטול","phone":"0503333333","stage":"meeting","coord":"shiran"}');
insert into public.app_meets(id, lead_id, atype, owner, coord, start_at, end_at, status, subject, created_by)
  values ('11111111-2222-3333-4444-555555555555', 'T-RC1', '301', 'dana', 'shiran', now() + interval '2 days', now() + interval '2 days 2 hours', 'set', 'x', '00000000-0000-0000-0000-00000000000e');
insert into private.fb_meet_native(fb_id, meet_id) values ('abc-fb', '11111111-2222-3333-4444-555555555555');
-- FB sync style write: meeting without mId
update public.app_leads set data = data || '{"meet":{"fbId":"ABC-FB","date":"2026-12-02","fbStatus":"3"}}' where id = 'T-RC1';
select 'mid_restored' k, (data->'meet'->>'mId') = '11111111-2222-3333-4444-555555555555' ok from public.app_leads where id = 'T-RC1'
union all select 'rs_meet_fb', private.rs_meet_id('fb:abc-fb', 'T-RC1', null) = '11111111-2222-3333-4444-555555555555'
union all select 'rs_meet_m', private.rs_meet_id('m:11111111-2222-3333-4444-555555555555', 'T-RC1', null) is not null
union all select 'rs_meet_start', private.rs_meet_id('fb:zzz', 'T-RC1', (select start_at from public.app_meets where lead_id='T-RC1')) is not null
union all select 'rs_meet_none', private.rs_meet_id('fb:zzz', 'T-RC1', now()) is null;
rollback;
