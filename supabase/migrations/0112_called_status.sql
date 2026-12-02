-- סטטוס חדש "בוצעה שיחה ראשונית" (Orel 2026-11-25): לקוחות שהמערכת העבירה לבד ל"פולואפ" כי שיחה נענתה
-- עוברים לסטטוס החדש, כמו שהכלל עושה מהיום. רק במערכת שלנו, Fireberry לא נכתב. רק מי שהסטטוס האחרון שלו נקבע
-- ע"י הכלל האוטומטי ו-Fireberry לא זז מאז (אחרת המסך כבר מציג את Fireberry).
with x as (
  select a.id,
         (select n->>'x' from jsonb_array_elements(a.data->'notes') n
           where jsonb_typeof(n) = 'object' and n->>'x' like 'סטטוס:%' order by n->>'at' desc limit 1) ln
    from public.app_leads a
   where a.data->>'ss' = 'follow'
     and a.data->>'ssFb' = coalesce(nullif(a.data->'fb'->>'status', ''), a.data->>'stage')
)
update public.app_leads a
   set data = a.data || jsonb_build_object(
         'ss', 'called',
         'notes', coalesce(a.data->'notes', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
           't', to_char(now() at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'),
           'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'x', 'סטטוס: בוצעה שיחה ראשונית (אוטומטי: הסטטוס החדש, השיחה נענתה)')))
  from x
 where x.id = a.id and x.ln like '%אוטומטי: שיחה נענתה%'
returning a.id;
