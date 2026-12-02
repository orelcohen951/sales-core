-- 0090: no "next step" on the screens (Orel 2026-11-24: "לגבי משימה צעד הבא - בוא נבטל את זה. וניתן להם לקבוע משימות").
-- The screens show only real tasks (data->'tasks'). data->'next' stays as data, but what a client asked for that only an
-- automation wrote there (Instagram / WhatsApp / "ביקש..." / a new meeting time) becomes an open task, once per text.
-- data->>'_nx' = the last next-step text already turned into a task (the browser sets it too: live.js nxToTask).
create or replace function private.app_leads_nx_task() returns trigger
language plpgsql security definer set search_path to '' as $$
declare tx text := btrim(coalesce(new.data->'next'->>'text', '')); dd int; ty text;
begin
  if tx = '' or coalesce((new.data->>'done')::boolean, false) then return new; end if;
  if tx = coalesce(new.data->>'_nx', '') then return new; end if;
  if tx !~ '(ביקש|באינסטגרם|מאינסטגרם|מווטסאפ|מועד חדש|פגישה חדשה)' then return new; end if;
  if not (new.data->>'_nx') is null or not exists (select 1 from jsonb_array_elements(coalesce(new.data->'tasks', '[]'::jsonb)) t where t->>'text' = tx) then
    dd := greatest(0, coalesce(case when new.data->'next'->>'d' ~ '^-?\d+$' then (new.data->'next'->>'d')::int end, 0));
    ty := coalesce(nullif(new.data->'next'->>'type', ''), 'call');
    if ty not in ('call', 'wa', 'meeting', 'mail') then ty := 'call'; end if;
    new.data := jsonb_set(new.data, '{tasks}', (case when jsonb_typeof(new.data->'tasks') = 'array' then new.data->'tasks' else '[]'::jsonb end)
      || jsonb_build_array(jsonb_build_object('id', 'nx' || substr(md5(new.id || tx || clock_timestamp()::text), 1, 8), 'text', tx, 'type', ty, 'd', dd, 'done', false)));
  end if;
  new.data := jsonb_set(new.data, '{_nx}', to_jsonb(tx));
  return new;
end $$;
drop trigger if exists app_leads_nx_task on public.app_leads;
create trigger app_leads_nx_task before insert or update on public.app_leads for each row execute function private.app_leads_nx_task();
