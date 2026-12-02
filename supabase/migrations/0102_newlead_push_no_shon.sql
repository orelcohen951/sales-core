-- 0102: Shon no longer gets the new-lead push (Orel 2026-11-25: "תוריד לשון את ההתראה על ליד חדש").
-- New-lead pushes go to Orel and Tamara only. Nothing else changes.
begin;
update public.push_config set newlead_to = array['orel', 'shiran'] where id = 1;
commit;
select rr_to, newlead_to from public.push_config where id = 1;
