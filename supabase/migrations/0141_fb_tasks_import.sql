-- 0141: ייבוא כל המשימות מפיירברי למערכת (אוראל 26/11: "תסנכרן גם את המשימות של כולם... אל תפספס אף אחד" / "אנחנו מסיימים לעבוד עם פיירברי").
-- Fireberry stays read-only. The fireberry-final function (part "tasks", apply true) sends every task that sits
-- on a client that exists here; this function adds it to that client's tasks:
--   * task id "fb-<fireberry task id>", so a second run never doubles anything
--   * a task already here (same id) keeps the app's copy (the team may have moved it or marked it done); only "done in
--     Fireberry" is carried over to a copy still open
--   * no doubles: same text on the client + same day (or both open) = already there, skipped
--   * who = by = the person it is for ("מבצע"), so nobody gets a flood of "new task for you" notifications
--   * a task already done in Fireberry comes as {lid, n: note} (Orel's choice): it joins the client's notes (history) once,
--     by fbId "task-<id>", so login stays light (notes load only when the card opens)
-- Tasks the team opened in the app are not touched. A copy of every client's tasks before the import: private.tasks_backup_20261126.
begin;

create table if not exists private.tasks_backup_20261126 as
  select id, data->'tasks' as tasks, now() as at from public.app_leads
   where jsonb_typeof(data->'tasks') = 'array' and jsonb_array_length(data->'tasks') > 0;

create or replace function private.task_norm(x text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(coalesce(x, '')), '[\s\.\,\-!?]+', ' ', 'g'))
$$;

create or replace function public.fb_apply_tasks(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g record; cur jsonb; cn jsonb; t jsonb; o jsonb; ins int := 0; upd int := 0; kept int := 0; nolead int := 0; hist int := 0; histkept int := 0; dup int := 0; changed boolean;
begin
  if jsonb_typeof(p) <> 'array' then return jsonb_build_object('error', 'bad_input'); end if;
  for g in
    select x->>'lid' lid,
           coalesce(jsonb_agg(x->'t' order by x->'t'->>'at') filter (where jsonb_typeof(x->'t') = 'object' and coalesce(x->'t'->>'id', '') ~ '^fb-[a-z0-9-]{1,64}$'), '[]'::jsonb) ts,
           coalesce(jsonb_agg(x->'n' order by x->'n'->>'at') filter (where jsonb_typeof(x->'n') = 'object' and coalesce(x->'n'->>'fbId', '') ~ '^task-[a-z0-9-]{1,64}$'), '[]'::jsonb) ns
      from jsonb_array_elements(p) x
     where coalesce(x->>'lid', '') ~ '^FB-[A-Z0-9-]{1,64}$'
     group by x->>'lid'
  loop
    select case when jsonb_typeof(l.data->'tasks') = 'array' then l.data->'tasks' else '[]'::jsonb end,
           case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end into cur, cn
      from public.app_leads l where l.id = g.lid for update;
    if not found then nolead := nolead + jsonb_array_length(g.ts) + jsonb_array_length(g.ns); continue; end if;
    changed := false;
    for t in select * from jsonb_array_elements(g.ns) loop
      if exists (select 1 from jsonb_array_elements(cn) e where e->>'fbId' = t->>'fbId') then histkept := histkept + 1;
      else cn := cn || jsonb_build_array(t); hist := hist + 1; changed := true; end if;
    end loop;
    for t in select * from jsonb_array_elements(g.ts) loop
      select e into o from jsonb_array_elements(cur) e where e->>'id' = t->>'id' limit 1;
      -- no doubles (Orel 26/11 "תדאג שלא יהיו משימות כפולות"): same text on this client and the same day, or both still
      -- open, is the same task (a task the team already typed here, or the same task twice in Fireberry)
      if o is null and exists (select 1 from jsonb_array_elements(cur) e
           where private.task_norm(e->>'text') = private.task_norm(t->>'text')
             and (left(coalesce(e->>'at', ''), 10) = left(coalesce(t->>'at', ''), 10)
                  or (coalesce(e->>'done', 'false') <> 'true' and coalesce(t->>'done', 'false') <> 'true'))) then
        dup := dup + 1;
      elsif o is null then
        cur := cur || jsonb_build_array(t); ins := ins + 1; changed := true;
      elsif coalesce(t->>'done', 'false') = 'true' and coalesce(o->>'done', 'false') <> 'true' then
        cur := (select jsonb_agg(case when e->>'id' = t->>'id'
                   then e || jsonb_build_object('done', true, 'doneAt', t->'doneAt', 'doneBy', t->'doneBy') else e end order by i)
                  from jsonb_array_elements(cur) with ordinality z(e, i));
        upd := upd + 1; changed := true;
      else
        kept := kept + 1;
      end if;
    end loop;
    if changed then
      update public.app_leads l set data = jsonb_set(jsonb_set(l.data, '{tasks}', cur), '{notes}', cn) where l.id = g.lid;
    end if;
  end loop;
  return jsonb_build_object('inserted', ins, 'doneUpdated', upd, 'alreadyHere', kept, 'history', hist, 'historyHere', histkept, 'duplicates', dup, 'noLead', nolead);
end $$;
revoke all on function public.fb_apply_tasks(jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply_tasks(jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
