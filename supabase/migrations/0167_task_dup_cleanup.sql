-- ניקוי משימות כפולות (תמרה + מור, 29-30/11): משאיר עותק אחד מכל משימה שנשמרה פעמיים לאותו אדם
-- Orel 30/11 "אצל תמרה זה מקפיץ כל משימה פעמיים". Same lead + same grp + same who = a duplicate copy (the bug never made
-- a real multi-person group: every grp so far is one person twice). Keep ONE: a done copy if any was marked done, else the first.
-- Touches only data->'tasks' of the affected leads (14 leads, 16 extra copies when checked 30/11 ~12:00 UTC).
with t as (
  select l.id, x, ord,
         row_number() over (partition by l.id, x->>'grp', x->>'who'
                            order by coalesce((x->>'done')::bool, false) desc, ord) rn
  from app_leads l, jsonb_array_elements(l.data->'tasks') with ordinality as e(x, ord)
  where jsonb_typeof(l.data->'tasks') = 'array'
), bad as (select distinct id from t where x->>'grp' is not null and rn > 1),
fixed as (
  select t.id, jsonb_agg(t.x order by t.ord) tasks
  from t join bad using (id)
  where t.x->>'grp' is null or t.rn = 1
  group by t.id
)
update app_leads l set data = jsonb_set(l.data, '{tasks}', f.tasks)
from fixed f where l.id = f.id
returning l.id, jsonb_array_length(f.tasks) tasks_left;
