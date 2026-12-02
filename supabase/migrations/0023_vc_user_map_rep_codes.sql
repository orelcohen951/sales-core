-- 2026-11-17 (APPLIED in Supabase via SQL editor): Voice Center CDR push sends Tamara's line as "תמרה  אוחנה" (two spaces),
-- which did not match the user map, so her pushed calls from ~10:40 were unassigned. Map by rep code too (stable), then re-match.
-- Check after: 17/11 Tamara 69 calls, talk 7,085 s = 1:58:05 (Voice Center 70 / 1:58:05); Snir 19 / 1:06:32; Shon 54 / 0:42:16.
update public.vc_sync_config
   set user_map = user_map || '{"1012":"shiran","1021":"yossi","תמרה  אוחנה":"shiran"}'::jsonb, updated_at = now()
 where id = 1;
select public.vc_rematch();

-- 2026-11-17 17:58 (APPLIED, Orel approved): Mor's line also arrives as "מור  ארץ קדושה" (two spaces, rep code 1011) since 17:12.
update public.vc_sync_config
   set user_map = user_map || '{"1011":"dana","מור  ארץ קדושה":"dana"}'::jsonb, updated_at = now()
 where id = 1;
select public.vc_rematch();
