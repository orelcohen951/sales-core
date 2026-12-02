-- Same engine, different business: proves nothing is hard-wired to one company.
-- Run against: node tools/new-business.mjs local businesses/example-realestate.json
\set ON_ERROR_STOP 1
begin;
create schema t;
create function t.ok(cond boolean, name text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAIL: %', name; end if; end $$;
create function t.throws(stmt text, expect text, name text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if position(expect in sqlerrm) > 0 then return; end if; raise exception 'FAIL: % (%)', name, sqlerrm; end;
  raise exception 'FAIL: % (no error)', name;
end $$;
create table t.n(c int default 0); insert into t.n values (0);
grant usage on schema t to authenticated; grant all on t.n to authenticated; grant execute on all functions in schema t to authenticated;

select t.ok((select count(*) from public.roles) = 7, '7 roles from config');
select t.ok((select string_agg(key, ',' order by sort) from public.stages where active) = 'new,no_answer,followup,meeting_set,meeting_held,signed,searching,deal_closed,lost', 'pipeline from config');
select t.ok((select business_name from public.settings) = 'ליווי משקיעים דוגמה', 'branding from config');

insert into public.leads(full_name, phone, source) values ('משקיע', '0541234567', 'podcast');
select t.ok((select p.role from public.leads l join public.profiles p on p.id = l.owner_id where l.full_name = 'משקיע') = 'coordinator', 'routing to coordinator role');
select t.throws($$update public.leads set custom = '{"areas":["צפון","ירח"]}' where full_name = 'משקיע'$$, 'ערך לא חוקי', 'multiselect rejects unknown option');
update public.leads set custom = '{"areas":["צפון"],"track":"יד שנייה"}' where full_name = 'משקיע';
select t.throws($$update public.leads set stage = 'signed' where full_name = 'משקיע'$$, 'הון עצמי', 'equity required from meeting_held onward');
update public.leads set stage = 'meeting_set' where full_name = 'משקיע';
select t.ok(true, 'earlier stage does not need equity');
update public.leads set stage = 'signed', custom = custom || '{"equity": 450000}' where full_name = 'משקיע';
select t.throws($$update public.leads set stage = 'deal_closed' where full_name = 'משקיע'$$, 'כתובת הנכס', 'property address required to close');
select 'generic: 9 tests passed' as result;
rollback;
