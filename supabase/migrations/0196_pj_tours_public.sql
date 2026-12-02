-- 0196 סיור ריאליסטי (בלנדר) לכל הדגמים: תיקייה ציבורית לקבצי הסיורים שנאפו מראש (קריאה בלבד, העלאה רק מלוח הבקרה של Supabase).
-- Orel 2026-12-01 ("תכניס את בלנדר לכל הסיורי תלת מימד", card: bake here for every existing type).
-- Every apartment type of the real projects is baked in Blender ahead of time (tools/tour-bake/pipeline.sh) and its files
-- (apartment.glb, lm_arch/ceil/furn.webp, sky.jpg, meta.json) go to pj-tours/<project>-<type>/ by drag-and-drop in the dashboard.
-- The app reads them through the public URL (web/live/pj-bake.js, PJB_READY). No insert/update policy: the app cannot write here.
-- Undo: delete from storage.buckets where id = 'pj-tours';  (after emptying it in the dashboard)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pj-tours', 'pj-tours', true, 26214400, null)
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;
