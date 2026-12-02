-- 0101: every new lead goes to Tamara only (Orel 2026-11-25: "מעכשיו כל ליד חדש שנכנס עובר רק לתמרה, לא לשון").
-- The automatic turn from 0095 (lead_rr_on_push) stays as is; only its turn order changes: rr_to = {shiran} (Tamara).
-- Existing leads are not touched. Fireberry is never written. Shon stays in newlead_to (still hears new-lead pushes).
begin;
alter table public.push_config alter column rr_to set default '{shiran}';
update public.push_config set rr_to = array['shiran'], rr_i = 0 where id = 1;
commit;
select rr_on, rr_to, rr_i, newlead_to from public.push_config where id = 1;
