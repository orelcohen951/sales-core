-- מחיקת המשימות הפתוחות של שון בלקוחות שתמרה מתאמת (Orel 30/11 "תמחק לתמרה את המשימות של שון")
-- Open tasks with who='omer' (Shon) on clients whose coordinator is Tamara ('shiran'): 25 tasks on 25 clients when
-- checked 30/11 ~12:15 UTC. Done tasks stay (history). Shon's tasks on other clients are not touched.
with t as (
  select l.id, x, ord
  from app_leads l, jsonb_array_elements(l.data->'tasks') with ordinality as e(x, ord)
  where jsonb_typeof(l.data->'tasks') = 'array' and (l.coord = 'shiran' or l.rep = 'shiran')
), bad as (select distinct id from t where x->>'who' = 'omer' and not coalesce((x->>'done')::bool, false)),
fixed as (
  select t.id, coalesce(jsonb_agg(t.x order by t.ord) filter (where not (t.x->>'who' = 'omer' and not coalesce((t.x->>'done')::bool, false))), '[]'::jsonb) tasks
  from t join bad using (id) group by t.id
)
update app_leads l set data = jsonb_set(l.data, '{tasks}', f.tasks)
from fixed f where l.id = f.id
returning l.id, jsonb_array_length(f.tasks) tasks_left;
