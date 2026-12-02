-- 0185 כל הצוות יכול לשנות את השם של לקוח בכרטיס הלקוח (גם לקוח שלא שלו). לוחצים Run.
-- Orel 2026-12-01: "תעשה בבקשה שכולם יוכלו לשנות את השם של הלקוח".
--
-- Who: every team member who can open client cards (private.team_viewer(): everyone except Mark 'field' and Nona 'collect'),
--      and anyone on their OWN client (rep / coord: can_write_lead), so Mark and Nona can still rename their own.
-- What:
--   1. public.lead_rename(id, name): changes only data.name (2-80 chars, extra spaces removed). Nothing else on the client.
--      Every rename is written to audit_log ('lead_rename', from / to). A rename on someone else's client also sends Orel
--      the usual 0165 'leadedit' notification ("שינה/תה: שם").
--   2. Fireberry is never written. The sync (every 30 s, data || fireberry) would bring the old name back the next time the
--      client changes in Fireberry, so a BEFORE trigger keeps the name from the app: data.fbx.name = the Fireberry name when it
--      was renamed here. While Fireberry still sends that same name, the app name stays. If someone renames the client in
--      Fireberry itself (a different name), Fireberry wins, like the owner hand-over rule (0064).
-- Nothing is sent to clients. Google Calendar events already created keep their old title.
begin;

-- ---------------------------------------------------------------- 1. keep a name changed in the app
create or replace function private.app_leads_name_keep()
returns trigger language plpgsql security definer set search_path to '' as $$
declare o text := old.data ->> 'name'; n text := new.data ->> 'name'; k text := old.data -> 'fbx' ->> 'name'; fx jsonb;
begin
  fx := case when jsonb_typeof(new.data -> 'fbx') = 'object' then new.data -> 'fbx' else '{}'::jsonb end;
  if auth.uid() is null then
    -- the Fireberry sync (or another server job)
    if k is not null and n is distinct from o then
      if n = k then
        new.data := jsonb_set(new.data, '{name}', to_jsonb(o));          -- Fireberry sent its old name again: the app name stays
      else
        new.data := jsonb_set(new.data, '{fbx}', fx - 'name');           -- renamed in Fireberry: Fireberry wins
      end if;
    end if;
    return new;
  end if;
  -- a person (the app's save, or lead_rename): keep the remembered Fireberry name even if the screen's copy did not have it
  if k is not null and fx ->> 'name' is distinct from k then
    new.data := jsonb_set(new.data, '{fbx}', fx || jsonb_build_object('name', k));
  elsif k is null and n is distinct from o and old.id like 'FB-%' and o is not null then
    new.data := jsonb_set(new.data, '{fbx}', fx || jsonb_build_object('name', o));
  end if;
  return new;
end $$;

drop trigger if exists app_leads_b3_name on public.app_leads;
create trigger app_leads_b3_name before update on public.app_leads
  for each row execute function private.app_leads_name_keep();

-- ---------------------------------------------------------------- 2. rename a client
create or replace function public.lead_rename(p_id text, p_name text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); d jsonb; was text; at timestamptz;
begin
  if char_length(nm) < 2 or char_length(nm) > 80 then raise exception 'bad_name' using errcode = '22023'; end if;
  select l.data into d from public.app_leads l where l.id = p_id for update;
  if d is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not coalesce(private.team_viewer() or private.can_write_lead(d ->> 'rep', d ->> 'coord'), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  was := d ->> 'name';
  if was is not distinct from nm then return jsonb_build_object('id', p_id, 'name', nm, 'same', true); end if;
  update public.app_leads l set data = jsonb_set(l.data, '{name}', to_jsonb(nm)) where l.id = p_id
  returning l.updated_at into at;
  insert into public.audit_log(at, actor_id, action, table_name, record_id, details)
  values (now(), auth.uid(), 'lead_rename', 'app_leads', p_id,
          jsonb_build_object('from', was, 'to', nm, 'personas', to_jsonb(private.my_personas())));
  return jsonb_build_object('id', p_id, 'name', nm, 'updated_at', at);
end $$;
revoke all on function public.lead_rename(text, text) from public, anon;
grant execute on function public.lead_rename(text, text) to authenticated;
revoke all on function private.app_leads_name_keep() from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';

-- check (all should be true)
select exists (select 1 from pg_proc where proname = 'lead_rename' and pronamespace = 'public'::regnamespace) as rename_ok,
       exists (select 1 from pg_trigger where tgname = 'app_leads_b3_name') as trigger_ok;
