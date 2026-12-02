-- 0110: המערכת לא פותחת משימות לבד, וכל אחד בצוות יכול לפתוח משימה לחבר צוות אחר (Orel 2026-11-25:
-- "תפסיק לפתוח משימות לבד לאנשים תן להם הם שיעשו את זה" / "כל האוטומטיות" / "ושהם יוכלו לעשות משימה אחד לשני").
-- Existing tasks stay as they are. Fireberry is not touched.
--
-- 1. The 0090 trigger (a client request in "next" -> a task) stops.
-- 2. The questionnaire (q_take) and any other server writer: a NEW task without "by" (nobody on the team set it) whose id
--    is one the automations use (q<number> = questionnaire, nx... = client request) is dropped before it is saved.
-- 3. Automation steps of type "task" (auto_claim -> auto_alerts kind 'task') no longer reach the bell.
-- 4. A task can be for someone else on the team (task.who = their persona). data.tw = everyone a task on this client was
--    given to (kept by a trigger), and that person can open the client card and mark the task done (RLS read + update).

-- 1
drop trigger if exists app_leads_nx_task on public.app_leads;

-- 2 + 4 (one BEFORE trigger, runs after the others by name)
create or replace function private.app_leads_tasks_own()
returns trigger language plpgsql security definer set search_path to '' as $$
declare nt jsonb; ot jsonb;
begin
  nt := case when jsonb_typeof(new.data->'tasks') = 'array' then new.data->'tasks' else '[]'::jsonb end;
  ot := case when tg_op = 'UPDATE' and jsonb_typeof(old.data->'tasks') = 'array' then old.data->'tasks' else '[]'::jsonb end;
  if jsonb_array_length(nt) > 0 then
    nt := coalesce((select jsonb_agg(t order by i) from jsonb_array_elements(nt) with ordinality x(t, i)
      where not (
        jsonb_typeof(t) = 'object' and coalesce(t->>'by', '') = ''
        and coalesce(t->>'id', '') ~ '^(q[0-9]+|nx.*)$'
        and not exists (select 1 from jsonb_array_elements(ot) o where o->>'id' = t->>'id'))), '[]'::jsonb);
    if jsonb_typeof(new.data->'tasks') = 'array' and nt is distinct from new.data->'tasks' then
      new.data := jsonb_set(new.data, '{tasks}', nt);
    end if;
  end if;
  -- who got a task on this client (open or done, so marking it done keeps their access to save it)
  new.data := case when exists (select 1 from jsonb_array_elements(nt) t where coalesce(t->>'who', '') <> '')
    then jsonb_set(new.data, '{tw}', (select jsonb_agg(distinct t->>'who') from jsonb_array_elements(nt) t where coalesce(t->>'who', '') <> ''))
    else new.data - 'tw' end;
  return new;
end $$;
drop trigger if exists app_leads_zx_tasks_own on public.app_leads;
create trigger app_leads_zx_tasks_own before insert or update on public.app_leads
  for each row execute function private.app_leads_tasks_own();

-- 3
create or replace function private.auto_alerts_no_task()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.kind = 'task' then return null; end if;
  return new;
end $$;
drop trigger if exists auto_alerts_no_task on public.auto_alerts;
create trigger auto_alerts_no_task before insert on public.auto_alerts
  for each row execute function private.auto_alerts_no_task();

-- 4: the person a task is for can read and save that client
create or replace function private.can_see_lead(rep text, coord text, d jsonb)
returns boolean language sql stable security definer set search_path to '' as $$
  select private.is_allowed() and (
       private.sees_all()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
    or (private.sees_finplan() and (d ? 'fp' or d ->> 'stage' in ('meeting','proposal','won')))
    or (jsonb_typeof(d -> 'tw') = 'array' and (d -> 'tw') ?| private.my_personas())
  )
$$;
alter policy app_leads_read on public.app_leads using (
  (select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or (jsonb_typeof(data -> 'tw') = 'array' and (data -> 'tw') ?| (select private.my_personas())::text[])
  ));
alter policy app_leads_update on public.app_leads using (
  (select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or (jsonb_typeof(data -> 'tw') = 'array' and (data -> 'tw') ?| (select private.my_personas())::text[])
  ));
