-- 0034: digital signing of support agreements through PowerDoc (Orel chose PowerDoc, 2026-11-17).
--
-- How it works:
--   * A seller presses "send for signing" on a client card. The edge function `powerdoc` (user JWT, 2FA) calls
--     es_prepare (this file) AS THE USER: it only answers for a lead the user may write, and returns the lead's
--     details + the PowerDoc template linked to the agreement. The function then creates the submission in PowerDoc
--     (PowerDoc sends the link to the client by SMS / email) and records it with es_record (service role).
--   * PowerDoc calls the same function back (Opened / SignedWithToken), with our secret token in a header that is
--     checked against vault 'es_hook_secret'. The signed PDF is stored in the private storage bucket 'esign';
--     es_event (service role) records it and writes ONE note on the client's card.
--   * es_requests is the truth for PowerDoc status. A trigger copies it onto the agreement inside the lead
--     (data.contracts[].pd + status), so a browser holding an older copy can never undo a signature, and nobody
--     can mark an agreement as signed in PowerDoc by editing the lead.
--   * Signed files: only via es_file (the user must be allowed to see the lead), which returns the storage path; the
--     edge function turns it into a 5-minute link.
--   * Nothing here touches Fireberry.
begin;

-- ---------------------------------------------------------------- which PowerDoc template is which agreement
create table if not exists public.es_templates(
  tpl        text primary key check (tpl ~ '^[A-Za-z0-9_:.-]{1,80}$'),   -- the app's agreement id: yad1 / general / p:<project>
  form_id    text not null check (form_id ~ '^[0-9a-fA-F-]{36}$'),        -- PowerDoc signedFormId
  form_name  text not null default '',
  fmap       jsonb not null default '{}'::jsonb check (jsonb_typeof(fmap) = 'object'),  -- "page:area" -> app field key
  hooked     boolean not null default false,                               -- PowerDoc events registered for it
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.es_templates enable row level security;
alter table public.es_templates force row level security;
revoke all on public.es_templates from public, anon, authenticated;

-- ---------------------------------------------------------------- every agreement sent through PowerDoc
create table if not exists public.es_requests(
  sid        text primary key check (sid ~ '^[0-9a-fA-F-]{36}$'),          -- PowerDoc submissionId
  lead_id    text not null,
  cid        text not null check (cid ~ '^[A-Za-z0-9_.-]{1,80}$'),         -- data.contracts[].id
  tpl        text not null,
  title      text not null default '',
  target     text not null check (target in ('WhatsApp','Phone','Email')),
  link       text not null default '',
  status     text not null default 'sent' check (status in ('sent','opened','signed','blocked')),
  sent_by    uuid,
  sent_at    timestamptz not null default now(),
  opened_at  timestamptz,
  signed_at  timestamptz,
  file_path  text,
  audit      jsonb
);
create index if not exists es_requests_cid on public.es_requests(cid, sent_at desc);
create index if not exists es_requests_lead on public.es_requests(lead_id);
alter table public.es_requests enable row level security;
alter table public.es_requests force row level security;
revoke all on public.es_requests from public, anon, authenticated;

-- the PowerDoc state of one agreement, as kept on the lead (latest request wins)
create or replace function private.es_pd(p_cid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'sid', r.sid, 'st', r.status, 'to', r.target,
           'sent', to_char(r.sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'opened', to_char(r.opened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'signed', to_char(r.signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'file', case when r.file_path is not null then 1 end))
    from public.es_requests r where r.cid = p_cid order by r.sent_at desc limit 1
$$;

-- keep data.contracts[].pd equal to es_requests on every write of a lead
create or replace function private.app_leads_keep_esign() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cs jsonb; out_ jsonb := '[]'::jsonb; c jsonb; pd jsonb; il text := 'Asia/Jerusalem';
begin
  cs := new.data->'contracts';
  if cs is null or jsonb_typeof(cs) <> 'array' then return new; end if;
  if not exists (select 1 from public.es_requests r where r.lead_id = new.id) then
    if exists (select 1 from jsonb_array_elements(cs) x where x ? 'pd') then
      -- nobody may invent a PowerDoc state
      new.data := jsonb_set(new.data, '{contracts}', (select coalesce(jsonb_agg(x - 'pd' order by o), '[]'::jsonb) from jsonb_array_elements(cs) with ordinality e(x, o)));
    end if;
    return new;
  end if;
  for c in select x from jsonb_array_elements(cs) with ordinality e(x, o) order by o loop
    pd := case when jsonb_typeof(c) = 'object' and (c->>'id') is not null then private.es_pd(c->>'id') end;
    if pd is null then
      out_ := out_ || jsonb_build_array(case when jsonb_typeof(c) = 'object' then c - 'pd' else c end);
    else
      c := c || jsonb_build_object('pd', pd);
      if pd->>'st' = 'signed' then
        c := c || jsonb_build_object('status', 'signed');
        if coalesce(c->>'signedAt', '') = '' then
          c := c || jsonb_build_object('signedAt', to_char((pd->>'signed')::timestamptz at time zone il, 'DD.MM.YYYY HH24:MI'));
        end if;
      elsif pd->>'st' = 'opened' and coalesce(c->>'status', '') = 'sent' then
        c := c || jsonb_build_object('status', 'viewed', 'viewedAt', to_char((pd->>'opened')::timestamptz at time zone il, 'DD.MM.YYYY HH24:MI'));
      end if;
      out_ := out_ || jsonb_build_array(c);
    end if;
  end loop;
  new.data := jsonb_set(new.data, '{contracts}', out_);
  return new;
end $$;
drop trigger if exists app_leads_keep_esign on public.app_leads;
create trigger app_leads_keep_esign before insert or update on public.app_leads
  for each row execute function private.app_leads_keep_esign();

-- ---------------------------------------------------------------- the seller (2FA, may write the lead)
create or replace function public.es_prepare(p_lead text, p_cid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.app_leads; c jsonb; t public.es_templates;
begin
  select * into l from public.app_leads where id = p_lead;
  if l.id is null or not private.can_write_lead(l.rep, l.coord) then raise exception 'not allowed'; end if;
  select x into c from jsonb_array_elements(case when jsonb_typeof(l.data->'contracts') = 'array' then l.data->'contracts' else '[]'::jsonb end) x
   where x->>'id' = p_cid;
  if c is null then raise exception 'unknown agreement'; end if;
  if c->>'status' = 'signed' then raise exception 'already signed'; end if;
  select * into t from public.es_templates where tpl = c->>'tpl';
  if t.tpl is null then raise exception 'no template'; end if;
  return jsonb_build_object(
    'uid', auth.uid(),
    'lead', jsonb_build_object('id', l.id, 'name', l.data->>'name', 'phone', l.data->>'phone', 'rep', l.rep,
                               'p', coalesce(l.data->'p', '{}'::jsonb)),
    'contract', c - 'pd' - 'sig' - 'sig2',
    'tpl', jsonb_build_object('tpl', t.tpl, 'form_id', t.form_id, 'fmap', t.fmap));
end $$;
revoke all on function public.es_prepare(text, text) from public, anon;
grant execute on function public.es_prepare(text, text) to authenticated;

-- the seller may resend an agreement of a lead they may write: the open request (link + channel)
create or replace function public.es_open(p_lead text, p_cid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.app_leads; r public.es_requests;
begin
  select * into l from public.app_leads where id = p_lead;
  if l.id is null or not private.can_write_lead(l.rep, l.coord) then raise exception 'not allowed'; end if;
  select * into r from public.es_requests where lead_id = p_lead and cid = p_cid and status in ('sent','opened') order by sent_at desc limit 1;
  if r.sid is null then return null; end if;
  return jsonb_build_object('sid', r.sid, 'link', r.link, 'target', r.target, 'title', r.title);
end $$;
revoke all on function public.es_open(text, text) from public, anon;
grant execute on function public.es_open(text, text) to authenticated;

-- signed file: anyone who may see the lead
create or replace function public.es_file(p_lead text, p_cid text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare l public.app_leads; f text;
begin
  select * into l from public.app_leads where id = p_lead;
  if l.id is null or not private.can_see_lead(l.rep, l.coord, l.data) then raise exception 'not allowed'; end if;
  select file_path into f from public.es_requests where lead_id = p_lead and cid = p_cid and file_path is not null order by signed_at desc limit 1;
  if f is null then raise exception 'no file'; end if;
  return f;
end $$;
revoke all on function public.es_file(text, text) from public, anon;
grant execute on function public.es_file(text, text) to authenticated;

-- ---------------------------------------------------------------- managers: link agreements to PowerDoc templates
create or replace function public.es_templates_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'managers only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('tpl', tpl, 'form_id', form_id, 'form_name', form_name, 'fmap', fmap, 'hooked', hooked) order by tpl)
                     from public.es_templates), '[]'::jsonb);
end $$;
revoke all on function public.es_templates_list() from public, anon;
grant execute on function public.es_templates_list() to authenticated;

create or replace function public.es_template_set(p_tpl text, p_form text, p_name text, p_fmap jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'managers only'; end if;
  if p_form is null or p_form = '' then delete from public.es_templates where tpl = p_tpl; return; end if;
  if jsonb_typeof(coalesce(p_fmap, '{}'::jsonb)) <> 'object'
     or exists (select 1 from jsonb_each(coalesce(p_fmap, '{}'::jsonb)) e
                 where e.key !~ '^\d{1,3}:\d{1,6}$' or jsonb_typeof(e.value) <> 'string' or (e.value #>> '{}') !~ '^[A-Za-z0-9_]{1,40}$') then
    raise exception 'bad field map';
  end if;
  insert into public.es_templates(tpl, form_id, form_name, fmap, hooked, updated_at, updated_by)
  values (p_tpl, p_form, left(coalesce(p_name, ''), 200), coalesce(p_fmap, '{}'::jsonb), false, now(), auth.uid())
  on conflict (tpl) do update set form_id = excluded.form_id, form_name = excluded.form_name, fmap = excluded.fmap,
    hooked = case when public.es_templates.form_id = excluded.form_id then public.es_templates.hooked else false end,
    updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.es_template_set(text, text, text, jsonb) from public, anon;
grant execute on function public.es_template_set(text, text, text, jsonb) to authenticated;

create or replace function public.es_is_manager() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_manager() $$;
revoke all on function public.es_is_manager() from public, anon;
grant execute on function public.es_is_manager() to authenticated;

-- which agreements can be sent through PowerDoc (any active user with 2FA; ids only)
create or replace function public.es_linked() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when private.is_allowed() then coalesce((select array_agg(tpl order by tpl) from public.es_templates where hooked), '{}') else '{}' end
$$;
revoke all on function public.es_linked() from public, anon;
grant execute on function public.es_linked() to authenticated;

-- ---------------------------------------------------------------- service role (the edge function)
create or replace function public.es_hooked(p_tpl text) returns void
language sql security definer set search_path = '' as $$ update public.es_templates set hooked = true where tpl = p_tpl $$;
revoke all on function public.es_hooked(text) from public, anon, authenticated;
grant execute on function public.es_hooked(text) to service_role;

create or replace function private.es_note(p_lead text, p_tag text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare note jsonb := jsonb_build_object('ch', 'sign', 'auto', 'חוזים', 'tv', p_tag,
  'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  't', to_char(now() at time zone 'Asia/Jerusalem', 'DD.MM.YYYY HH24:MI'), 'x', p_text);
begin
  update public.app_leads l
     set data = jsonb_set(l.data, '{notes}', (case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) || jsonb_build_array(note))
   where l.id = p_lead
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) x where x->>'tv' = p_tag);
end $$;

create or replace function public.es_record(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.es_requests(sid, lead_id, cid, tpl, title, target, link, sent_by)
  values (p->>'sid', p->>'lead_id', p->>'cid', p->>'tpl', left(coalesce(p->>'title', ''), 200), p->>'target', left(coalesce(p->>'link', ''), 500), nullif(p->>'uid', '')::uuid);
  perform private.es_note(p->>'lead_id', 'es:' || (p->>'sid') || ':sent',
    'נשלח לחתימה דיגיטלית ב-PowerDoc: ' || coalesce(p->>'title', '') || case p->>'target' when 'Email' then ' (במייל)' when 'WhatsApp' then ' (בוואטסאפ מבולדוג)' else ' (ב-SMS)' end);
  update public.app_leads set data = data where id = p->>'lead_id';   -- refresh data.contracts[].pd
end $$;
revoke all on function public.es_record(jsonb) from public, anon, authenticated;
grant execute on function public.es_record(jsonb) to service_role;

-- a PowerDoc event: opened / signed (with the stored file) / blocked. Returns the request (or null if unknown).
create or replace function public.es_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.es_requests; ev text := lower(coalesce(p->>'event', ''));
begin
  select * into r from public.es_requests where sid = p->>'sid' for update;
  if r.sid is null then return null; end if;
  if ev in ('opened', 'reopened') then
    if r.status = 'sent' then
      update public.es_requests set status = 'opened', opened_at = now() where sid = r.sid;
      perform private.es_note(r.lead_id, 'es:' || r.sid || ':opened', 'הלקוח פתח את ההסכם ב-PowerDoc: ' || r.title);
    end if;
  elsif ev in ('signedwithtoken', 'signedwithfile', 'signednofile') then
    if r.status <> 'signed' or (r.file_path is null and p ? 'file_path') then
      update public.es_requests set status = 'signed', signed_at = coalesce(signed_at, now()),
             opened_at = coalesce(opened_at, now()), file_path = coalesce(nullif(p->>'file_path', ''), file_path),
             audit = coalesce(p->'audit', audit) where sid = r.sid;
      perform private.es_note(r.lead_id, 'es:' || r.sid || ':signed', 'ההסכם נחתם דיגיטלית ב-PowerDoc: ' || r.title || ' (העותק החתום שמור בכרטיס)');
    end if;
  elsif ev = 'blocked' then
    if r.status <> 'signed' then update public.es_requests set status = 'blocked' where sid = r.sid; end if;
  else
    return to_jsonb(r);
  end if;
  update public.app_leads set data = data where id = r.lead_id;   -- refresh data.contracts[].pd
  select * into r from public.es_requests where sid = r.sid;
  return to_jsonb(r);
end $$;
revoke all on function public.es_event(jsonb) from public, anon, authenticated;
grant execute on function public.es_event(jsonb) to service_role;

-- webhook secret (generated inside the database; PowerDoc returns it in the "token" header)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'es_hook_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'es_hook_secret', 'PowerDoc callback token');
  end if;
end $$;
create or replace function public.es_hook_secret() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'es_hook_secret'
$$;
revoke all on function public.es_hook_secret() from public, anon, authenticated;
grant execute on function public.es_hook_secret() to service_role;

notify pgrst, 'reload schema';
commit;
