-- 0059: managers can delete data records, with a confirmation in the app and a recycle bin to undo (Orel 2026-11-22:
-- "שמנהלים יכולים למחוק כל דבר במערכת, אבל לקבל אישור לפני. חוץ מהעמודות. אני מתכוון רק לדאטה").
--
-- Who: private.is_manager() = admin / manager only (Orel, Or). The office role (0058, Tohar) and everyone else get nothing.
-- What: a whole client / lead, and inside a client: a note, a task, the meeting, an agreement (+ its PowerDoc tracking rows).
--       Data rows only: no table, column, field or structure can be removed from here.
-- Undo: every delete is copied first to public.app_trash; public.mgr_restore(id) puts it back.
-- Fireberry: nothing is ever written to Fireberry. A deleted mirrored record is remembered in private.del_marks, and the
--       guard trigger keeps it from coming back on the next sync (or from a browser that still had it open):
--         lead     -> a re-insert of that id is skipped
--         note     -> a note with that Fireberry id / same content is dropped from the list
--         task / agreement -> the element with that id is dropped
--         meeting  -> the meeting with that Fireberry id is dropped (a NEW meeting from Fireberry still arrives)
--       Fireberry's own statistics tables (fb_lead_facts etc.) are a mirror of Fireberry and are not changed.
-- Restoring a lead does not fire "new lead" push or the welcome WhatsApp (myside.restore flag).
-- Notes: a non-manager save can no longer drop stored notes (only managers delete notes; the system's own "auto" notes
--        keep working as before).
begin;

create table if not exists public.app_trash (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('lead', 'note', 'task', 'meet', 'contract')),
  lead_id text not null,
  label text,
  data jsonb not null,
  extra jsonb,
  deleted_by uuid default auth.uid(),
  deleted_by_name text,
  deleted_at timestamptz not null default now(),
  restored_at timestamptz,
  restored_by uuid
);
create index if not exists app_trash_at on public.app_trash (deleted_at desc);
alter table public.app_trash enable row level security;
alter table public.app_trash force row level security;
revoke all on public.app_trash from public, anon, authenticated;
grant select on public.app_trash to authenticated;
drop policy if exists app_trash_read on public.app_trash;
create policy app_trash_read on public.app_trash for select to authenticated using ((select private.is_manager()));

create table if not exists private.del_marks (
  lead_id text not null, kind text not null, k text not null, at timestamptz not null default now(),
  primary key (lead_id, kind, k)
);
revoke all on private.del_marks from public, anon, authenticated;

create or replace function private.meet_key(m jsonb) returns text language sql immutable set search_path = '' as $$
  select case when m is null or jsonb_typeof(m) <> 'object' then null
              when coalesce(m->>'fbId', '') <> '' then 'f:' || (m->>'fbId') else 'x:' || md5(m::text) end
$$;
create or replace function private.my_name() returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)) from public.profiles p where p.id = auth.uid()
$$;

-- ---------------------------------------------------------------- guard: deleted things stay deleted
create or replace function private.app_leads_del_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a jsonb;
begin
  -- a non-manager save never drops a stored note (the system's own "auto" notes are managed by the app as before)
  if tg_op = 'UPDATE' and auth.uid() is not null and not private.is_manager()
     and jsonb_typeof(old.data->'notes') = 'array' and jsonb_array_length(old.data->'notes') > 0 then
    a := case when jsonb_typeof(new.data->'notes') = 'array' then new.data->'notes' else '[]'::jsonb end;
    new.data := jsonb_set(new.data, '{notes}', coalesce((
      with o as (select n, i, private.note_key(n) k, row_number() over (partition by private.note_key(n) order by i) r
                   from jsonb_array_elements(old.data->'notes') with ordinality x(n, i)),
           c as (select n, i, private.note_key(n) k, row_number() over (partition by private.note_key(n) order by i) r
                   from jsonb_array_elements(a) with ordinality y(n, i))
      select jsonb_agg(n order by g, i) from (
        select coalesce(c.n, o.n) n, 0 g, o.i from o left join c on c.k = o.k and c.r = o.r
         where c.n is not null or not (jsonb_typeof(o.n) = 'object' and o.n ? 'auto')
        union all
        select c.n, 1, c.i from c where not exists (select 1 from o where o.k = c.k and o.r = c.r)
      ) m), '[]'::jsonb));
  end if;

  if not exists (select 1 from private.del_marks d where d.lead_id = new.id) then return new; end if;
  if tg_op = 'INSERT' and exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'lead') then
    return null;   -- a deleted lead does not come back (Fireberry sync, a browser that still had it)
  end if;
  if jsonb_typeof(new.data->'notes') = 'array' then
    new.data := jsonb_set(new.data, '{notes}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(new.data->'notes') with ordinality x(n, i)
      where not exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'note' and d.k = private.note_key(n))), '[]'::jsonb));
  end if;
  if jsonb_typeof(new.data->'cnotes') = 'array' then
    new.data := jsonb_set(new.data, '{cnotes}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(new.data->'cnotes') with ordinality x(n, i)
      where not exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'cnote' and d.k = md5(n::text))), '[]'::jsonb));
  end if;
  if jsonb_typeof(new.data->'tasks') = 'array' then
    new.data := jsonb_set(new.data, '{tasks}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(new.data->'tasks') with ordinality x(n, i)
      where not exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'task' and d.k = coalesce(n->>'id', md5(n::text)))), '[]'::jsonb));
  end if;
  if jsonb_typeof(new.data->'contracts') = 'array' then
    new.data := jsonb_set(new.data, '{contracts}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(new.data->'contracts') with ordinality x(n, i)
      where not exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'contract' and d.k = coalesce(n->>'id', md5(n::text)))), '[]'::jsonb));
  end if;
  if exists (select 1 from private.del_marks d where d.lead_id = new.id and d.kind = 'meet' and d.k = private.meet_key(new.data->'meet')) then
    new.data := new.data - 'meet' - 'mst';
  end if;
  return new;
end $$;
-- BEFORE triggers run by name: after keep_esign / keep_notes / stamp
drop trigger if exists app_leads_zz_del_guard on public.app_leads;
create trigger app_leads_zz_del_guard before insert or update on public.app_leads
  for each row execute function private.app_leads_del_guard();

-- every lead a person deletes (this RPC or the app's own manager delete) is copied to the bin and remembered first.
-- Fireberry's own "dropped" path runs without a user (auth.uid() null) and keeps its separate backup (backup.fb_removed).
create or replace function private.app_leads_on_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return old; end if;
  insert into public.app_trash(kind, lead_id, label, data, deleted_by_name)
  values ('lead', old.id, left(coalesce(nullif(old.data->>'name', ''), old.id), 120), old.data, private.my_name());
  insert into private.del_marks(lead_id, kind, k) values (old.id, 'lead', '') on conflict do nothing;
  begin perform private.aw_stop(old.id, null, null, false, 'הלקוח נמחק'); exception when others then null; end;
  return old;
end $$;
drop trigger if exists app_leads_on_delete on public.app_leads;
create trigger app_leads_on_delete before delete on public.app_leads
  for each row execute function private.app_leads_on_delete();

-- restoring a lead is not a new lead: no push, no welcome WhatsApp
create or replace function private.aw_on_lead()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare st text := coalesce(new.data->>'stage', ''); ost text; t timestamptz;
begin
  if current_setting('myside.restore', true) = '1' then return null; end if;
  if not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  if tg_op = 'INSERT' then
    if new.id like 'FB-%' and st = 'new' then
      t := coalesce(private.fb_ts(new.data->'fb'->>'createdAt'), private.fb_ts(new.data->>'createdAt'));
      perform private.aw_enroll('newlead', new.id, '{}', t);
    end if;
    return null;
  end if;
  ost := coalesce(old.data->>'stage', '');
  if st = ost then return null; end if;
  if st not in ('new', 'noanswer') then perform private.aw_stop(new.id, null, '{newlead}', false, 'הסטטוס השתנה'); end if;
  if st not in ('new', 'noanswer', 'follow') then perform private.aw_stop(new.id, null, '{noans}', false, 'הסטטוס השתנה'); end if;
  if st in ('lost', 'invalid', 'lostmeet') then perform private.aw_stop(new.id, null, null, false, 'לא רלוונטי'); end if;
  if st = 'won' then
    perform private.aw_stop(new.id, null, '{newlead,noans,noshow,nosign}', false, 'נחתם ליווי');
    -- the stage just moved (now); a signing date older than 7 days means an old client re-synced: don't welcome again
    t := private.fb_ts(new.data->'fb'->>'signedAt');
    if t is null or t > now() - interval '7 days' then perform private.aw_enroll('signed', new.id, '{}', now()); end if;
  end if;
  return null;
end $function$;

create or replace function private.push_on_lead()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare t timestamptz; src text; nm text; how text;
begin
  if current_setting('myside.restore', true) = '1' then return null; end if;
  if new.id like 'FB-%' then
    t := coalesce(private.fb_ts(new.data->'fb'->>'createdAt'), private.fb_ts(new.data->>'createdAt'));
    if t is null or t < now() - interval '2 hours' then return null; end if;
    how := coalesce(nullif(new.data->'fb'->>'srcName', ''), nullif(new.data->>'source', ''), 'Fireberry');
  elsif new.id like 'WA-%' then
    how := 'פנה בווטסאפ';
  elsif auth.uid() is not null then
    how := 'נוסף ידנית במערכת';
  else
    return null;
  end if;
  nm := coalesce(nullif(btrim(left(new.data->>'name', 60)), ''), 'ליד חדש');
  insert into public.push_queue(kind, lead_id, title, body, url)
  values ('newlead', new.id, '🆕 ליד חדש: ' || nm, 'מקור: ' || left(how, 80), '/#client-' || new.id);
  perform private.push_fire();
  return null;
exception when others then
  raise warning 'push_on_lead: %', sqlerrm;
  return null;
end $function$;

-- ---------------------------------------------------------------- delete
-- p_kind: lead | note | task | meet | contract.  p_key: task / contract -> its id, note -> private.note_key(note) (or
-- p_item = the note itself, as the browser has it), meet -> ignored.  p_extra (note only): the matching card note
-- (cnotes element) to remove with it.
create or replace function public.mgr_delete(p_kind text, p_lead text, p_key text default null, p_item jsonb default null, p_extra jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d jsonb; el jsonb; nm text; ex jsonb; mk text; cn jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select l.data into d from public.app_leads l where l.id = p_lead for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  nm := left(coalesce(nullif(d->>'name', ''), p_lead), 80);

  if p_kind = 'lead' then
    delete from public.app_leads where id = p_lead;   -- app_leads_on_delete copies it to the bin + remembers it
    return jsonb_build_object('ok', true, 'kind', 'lead');
  end if;

  if p_kind = 'note' then
    -- a stored note (by key or as the browser has it) and / or its copy in the notes card (cnotes)
    if p_key is not null or p_item is not null then
      select n into el from jsonb_array_elements(coalesce(d->'notes', '[]')) n
       where private.note_key(n) = p_key or n = p_item or (coalesce(p_item->>'fbId', '') <> '' and n->>'fbId' = p_item->>'fbId') limit 1;
    end if;
    if p_extra is not null and jsonb_typeof(d->'cnotes') = 'array' then
      select n into cn from jsonb_array_elements(d->'cnotes') n where n = p_extra limit 1;
    end if;
    if el is null and cn is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if el is not null then insert into private.del_marks(lead_id, kind, k) values (p_lead, 'note', private.note_key(el)) on conflict do nothing; end if;
    if cn is not null then insert into private.del_marks(lead_id, kind, k) values (p_lead, 'cnote', md5(cn::text)) on conflict do nothing; end if;
    insert into public.app_trash(kind, lead_id, label, data, extra, deleted_by_name)
    values ('note', p_lead, nm || ': ' || left(coalesce(el->>'x', cn->>'text', ''), 80), coalesce(el, 'null'::jsonb),
            case when cn is not null then jsonb_build_object('cnote', cn) end, private.my_name());
  elsif p_kind = 'task' then
    select n into el from jsonb_array_elements(coalesce(d->'tasks', '[]')) n where n->>'id' = p_key limit 1;
    if el is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    insert into private.del_marks(lead_id, kind, k) values (p_lead, 'task', p_key) on conflict do nothing;
    insert into public.app_trash(kind, lead_id, label, data, deleted_by_name)
    values ('task', p_lead, nm || ': ' || left(coalesce(el->>'text', ''), 80), el, private.my_name());
  elsif p_kind = 'meet' then
    el := d->'meet';
    if el is null or jsonb_typeof(el) <> 'object' then raise exception 'not_found' using errcode = 'P0002'; end if;
    insert into private.del_marks(lead_id, kind, k) values (p_lead, 'meet', private.meet_key(el)) on conflict do nothing;
    insert into public.app_trash(kind, lead_id, label, data, deleted_by_name)
    values ('meet', p_lead, nm || ': ' || coalesce(el->>'date', '') || ' ' || coalesce(el->>'time', ''),
            jsonb_build_object('meet', el, 'mst', d->'mst'), private.my_name());
  elsif p_kind = 'contract' then
    select n into el from jsonb_array_elements(coalesce(d->'contracts', '[]')) n where n->>'id' = p_key limit 1;
    if el is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    select jsonb_agg(to_jsonb(r)) into ex from public.es_requests r where r.lead_id = p_lead and r.cid = p_key;
    delete from public.es_requests r where r.lead_id = p_lead and r.cid = p_key;   -- the copy in PowerDoc itself stays as it is
    insert into private.del_marks(lead_id, kind, k) values (p_lead, 'contract', p_key) on conflict do nothing;
    insert into public.app_trash(kind, lead_id, label, data, extra, deleted_by_name)
    values ('contract', p_lead, nm || ': ' || left(coalesce(el->>'title', ''), 80), el, case when ex is not null then jsonb_build_object('es', ex) end, private.my_name());
  else
    raise exception 'bad_kind' using errcode = '22023';
  end if;

  update public.app_leads set data = data where id = p_lead;   -- the guard trigger removes what was just marked
  return jsonb_build_object('ok', true, 'kind', p_kind, 'data', (select l.data from public.app_leads l where l.id = p_lead));
end $$;

-- ---------------------------------------------------------------- restore
create or replace function public.mgr_restore(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.app_trash; d jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into t from public.app_trash where id = p_id and restored_at is null for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  if t.kind = 'lead' then
    delete from private.del_marks where lead_id = t.lead_id and kind = 'lead';
    if exists (select 1 from public.app_leads where id = t.lead_id) then raise exception 'exists' using errcode = '23505'; end if;
    perform set_config('myside.restore', '1', true);
    insert into public.app_leads(id, data) values (t.lead_id, t.data);
    perform set_config('myside.restore', '', true);
  else
    select l.data into d from public.app_leads l where l.id = t.lead_id for update;
    if not found then raise exception 'lead_gone' using errcode = 'P0002'; end if;
    if t.kind = 'note' then
      if jsonb_typeof(t.data) = 'object' then
        delete from private.del_marks where lead_id = t.lead_id and kind = 'note' and k = private.note_key(t.data);
        d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(t.data));
      end if;
      if t.extra ? 'cnote' then
        delete from private.del_marks where lead_id = t.lead_id and kind = 'cnote' and k = md5((t.extra->'cnote')::text);
        d := jsonb_set(d, '{cnotes}', coalesce(d->'cnotes', '[]') || jsonb_build_array(t.extra->'cnote'));
      end if;
    elsif t.kind = 'task' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'task' and k = coalesce(t.data->>'id', md5(t.data::text));
      d := jsonb_set(d, '{tasks}', coalesce(d->'tasks', '[]') || jsonb_build_array(t.data));
    elsif t.kind = 'meet' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'meet' and k = private.meet_key(t.data->'meet');
      if d->'meet' is null or jsonb_typeof(d->'meet') <> 'object' then
        d := d || jsonb_build_object('meet', t.data->'meet') || case when t.data->'mst' is not null and jsonb_typeof(t.data->'mst') <> 'null' then jsonb_build_object('mst', t.data->'mst') else '{}'::jsonb end;
      end if;
    elsif t.kind = 'contract' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'contract' and k = coalesce(t.data->>'id', md5(t.data::text));
      if t.extra ? 'es' then
        insert into public.es_requests select * from jsonb_populate_recordset(null::public.es_requests, t.extra->'es') on conflict do nothing;
      end if;
      d := jsonb_set(d, '{contracts}', jsonb_build_array(t.data) || coalesce(d->'contracts', '[]'));
    end if;
    update public.app_leads set data = d where id = t.lead_id;
  end if;
  update public.app_trash set restored_at = now(), restored_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true, 'kind', t.kind, 'lead', t.lead_id,
                            'data', (select l.data from public.app_leads l where l.id = t.lead_id));
end $$;

revoke all on function public.mgr_delete(text, text, text, jsonb, jsonb) from public, anon;
revoke all on function public.mgr_restore(bigint) from public, anon;
grant execute on function public.mgr_delete(text, text, text, jsonb, jsonb) to authenticated;
grant execute on function public.mgr_restore(bigint) to authenticated;
revoke all on function private.app_leads_del_guard() from public, anon, authenticated;
revoke all on function private.app_leads_on_delete() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
