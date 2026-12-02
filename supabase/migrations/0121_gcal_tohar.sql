-- יומן Google: גם טוהר מקבלת כל פגישה שנקבעת במערכת ליומן שלה (כמו אוראל). לוחצים Run.
-- Orel 2026-11-26: "אני רוצה גם את טוהר" -> gcal_cfg.copy_to = {orel, tohar}.
-- Tohar connects her own Google once from the bell (the box shows for her because gcal_can reads copy_to).
update public.gcal_cfg set copy_to = array['orel', 'tohar'] where id = 1;

-- check: copy_to now has tohar, and Tohar has an active profile (should be true / true)
select (select copy_to from public.gcal_cfg where id = 1) = array['orel', 'tohar'] as copy_ok,
       exists (select 1 from public.profiles p where p.active and 'tohar' = any(p.app_users)) as tohar_profile_ok;
