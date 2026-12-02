-- 0148b תדריך לפני פגישה: תיקון אחרי בדיקה על לקוח אמיתי (Orel 2026-11-27).
-- 1. Fireberry system notes ("Admin Admin: תאריך שיחה ... השתנה מ: ... ל: ...", a bare phone number) are left out of the brief:
--    on a real client they took most of the 40 newest notes and pushed out Tamara's AI call summaries. Up to 60 real notes now.
-- 2. The function also gets the earlier questionnaire lists, so an answer to a removed question (e.g. "decide") shows in Hebrew.
-- Only mb_next changes. Nothing is sent, mb_cfg stays as it is.
begin;

-- takes ONE waiting brief and returns everything the AI may read about the client
create or replace function public.mb_next() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.meet_brief; d jsonb; ph text;
begin
  select * into b from public.meet_brief where status = 'queued' order by (src = 'btn') desc, created_at limit 1 for update skip locked;
  if b.id is null then return null; end if;
  update public.meet_brief set status = 'run', tries = tries + 1 where id = b.id;
  select l.data into d from public.app_leads l where l.id = b.lead_id;
  ph := private.vc_phone(d->>'phone');
  return jsonb_build_object(
    'id', b.id, 'src', b.src, 'meet_at', b.meet_at, 'atype', b.atype, 'owner', b.owner, 'owner_name', private.mb_pname(b.owner),
    'lead', jsonb_build_object('id', b.lead_id, 'name', d->>'name', 'stage', d->>'stage', 'source', d->>'source', 'goal', d->>'goal',
       'budget', d->'budget', 'family', d->>'family', 'job', d->>'job', 'address', d->>'address', 'birth', d->>'birth',
       'rep', private.mb_pname(d->>'rep'), 'coord', private.mb_pname(d->>'coord'),
       'signed', exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d->'contracts') = 'array' then d->'contracts' else '[]' end) x where x->>'status' = 'signed'),
       'flight', d->'flight', 'want', d->'want'),
    'q', d->'q',
    'qs', (select s.data from public.app_state s where s.key = 'qs'),
    -- earlier questionnaire versions: old answers (a question removed since) still get their Hebrew question + answer
    'qs_more', (select coalesce(jsonb_agg(q), '[]') from public.app_state s, jsonb_array_elements(s.data) q
                 where s.key in ('qs_emo2', 'qs_fillout', 'qs_old') and jsonb_typeof(s.data) = 'array'),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('t', n->>'t', 'at', n->>'at', 'who', private.mb_pname(n->>'p'), 'ch', n->>'ch',
                      'x', left(n->>'x', 3000)) order by o), '[]')
                from (select n, o from jsonb_array_elements(case when jsonb_typeof(d->'notes') = 'array' then d->'notes' else '[]' end) with ordinality e(n, o)
                       where coalesce(btrim(n->>'x'), '') <> ''
                         -- Fireberry system lines ("X: סטטוס השתנה מ:... ל:...", a bare phone number) say nothing about the client
                         and n->>'x' !~ '^[^:\n]{1,40}:\s*[^\n]*השתנה מ:[^\n]*$'
                         and n->>'x' !~ '^[^:\n]{1,40}:\s*\+?[0-9][0-9 -]{7,14}\s*$'
                       order by o desc limit 60) q),
    'wa', case when ph is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('at', w.at, 'dir', w.direction,
                      'who', case when w.direction = 'in' then 'הלקוח' else coalesce(nullif(w.agent, ''), 'My Side') end,
                      'x', case when w.kind = 'text' then left(w.body, 800) else '[' || w.kind || '] ' || left(w.body, 300) end) order by w.at), '[]')
                from (select * from public.wa_messages w where w.client_phone = ph order by w.at desc limit 60) w) end,
    'meets', (select coalesce(jsonb_agg(jsonb_build_object('at', m.start_at, 'atype', m.atype, 'st', m.status, 'with', private.mb_pname(m.owner),
                      'coord', private.mb_pname(m.coord)) order by m.start_at), '[]')
                from (select * from private.meet_dash_all m where private.lead_alias(m.lead) = b.lead_id order by m.start_at desc limit 10) m));
end $$;

revoke all on function public.mb_next() from public, anon, authenticated;
grant execute on function public.mb_next() to service_role;
notify pgrst, 'reload schema';
commit;

select jsonb_build_object('on', (select on_ from public.mb_cfg where id = 1), 'fn', exists (select 1 from pg_proc where proname = 'mb_next')) as result;
