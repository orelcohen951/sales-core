-- 0174 העלאת קבצים ללקוח בסקירה (בחירת קובץ או גרירה). תיקייה פרטית. רואים ומעלים מי שיכול לפתוח כרטיס לקוח (לא מארק/נונה).
-- Orel 2026-11-30: "תדאג שאפשר לעלות תמונה לסקירה ב2 אופציות - גם העלאת קבצים וגם בגרירה".
-- Client card > סקירה > notes card, under "קבצים מפיירברי" (0171). Files go to the PRIVATE bucket 'lead-files'.
-- Access = the same people who may open a client card (0157 team_viewer) minus the limited roles (0165: Mark, Nona), like 0171.
-- Upload in 3 steps so the object name never carries the client id (some ids have characters that are not safe in a path):
--   lf_slot(lead, name, mime, bytes) -> a row + object path '<uuid>.<ext>' that only the same user may upload, once, within 30 min;
--   the browser uploads the file to that path; lf_done(id) checks the object is there and shows the file.
-- Remove = soft delete (lf_del: the uploader or a manager), the file stays in the bucket. Nothing is written to Fireberry.
begin;

create table if not exists public.lead_files (
  id       uuid primary key default gen_random_uuid(),
  lead_id  text not null,
  path     text not null unique,                     -- object name in bucket lead-files
  name     text not null,
  mime     text not null,
  bytes    bigint not null check (bytes > 0 and bytes <= 26214400),
  by_id    uuid not null,
  by_name  text not null default '',
  at       timestamptz not null default now(),
  done_at  timestamptz,                              -- upload confirmed
  del_at   timestamptz,
  del_by   uuid
);
create index if not exists lead_files_lead on public.lead_files(lead_id) where del_at is null;
alter table public.lead_files enable row level security;    -- no policies: only the RPCs below
revoke all on public.lead_files from public, anon, authenticated;

create or replace function private.lf_can(p_lead text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.team_viewer() and not private.limited_role() and p_lead is not null
     and exists (select 1 from public.app_leads l where l.id = p_lead)
$$;
revoke all on function private.lf_can(text) from public, anon;
grant execute on function private.lf_can(text) to authenticated;

-- storage: insert only into a slot this user opened in the last 30 minutes and did not fill yet; read only by who may see the client
create or replace function private.lf_up_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lead_files p where p.path = p_name and p.by_id = auth.uid() and p.done_at is null
                    and p.del_at is null and p.at > now() - interval '30 minutes' and private.lf_can(p.lead_id))
$$;
create or replace function private.lf_read_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lead_files p where p.path = p_name and p.del_at is null and private.lf_can(p.lead_id))
$$;
revoke all on function private.lf_up_ok(text), private.lf_read_ok(text) from public, anon;
grant execute on function private.lf_up_ok(text), private.lf_read_ok(text) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('lead-files', 'lead-files', false, 26214400,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf', 'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists lead_files_upload on storage.objects;
create policy lead_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'lead-files' and private.lf_up_ok(name));
drop policy if exists lead_files_read on storage.objects;
create policy lead_files_read on storage.objects for select to authenticated
  using (bucket_id = 'lead-files' and private.lf_read_ok(name));
-- no update / delete policy: files are never overwritten or removed from the app

-- list of a client's uploaded files (newest first); p_alert = a closed deal id (0043), kept for later use. Answers the client id too.
create or replace function public.lf_list(p_lead text default null, p_alert bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare lid text := p_lead;
begin
  if lid is null and p_alert is not null then lid := (select a.lead_id from public.deal_alerts a where a.id = p_alert); end if;
  if not private.lf_can(lid) then return jsonb_build_object('lead', null, 'can', false, 'items', '[]'::jsonb); end if;
  return jsonb_build_object('lead', lid, 'can', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'p', p.path, 'n', p.name, 'm', p.mime, 'b', p.bytes, 'by', p.by_name, 'at', p.at,
                                        'mine', p.by_id = auth.uid()) order by p.at desc)
      from public.lead_files p where p.lead_id = lid and p.done_at is not null and p.del_at is null), '[]'::jsonb));
end $$;

create or replace function public.lf_slot(p_lead text, p_name text, p_mime text, p_bytes bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare nid uuid := gen_random_uuid(); ext text; pth text; nm text;
begin
  if not private.lf_can(p_lead) then raise exception 'forbidden' using errcode = '42501'; end if;
  ext := case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'image/heic' then 'heic'
                     when 'image/heif' then 'heif' when 'image/gif' then 'gif' when 'application/pdf' then 'pdf' when 'application/msword' then 'doc'
                     when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx' when 'application/vnd.ms-excel' then 'xls'
                     when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'xlsx' end;
  if ext is null then raise exception 'bad_type' using errcode = '22023'; end if;
  if p_bytes is null or p_bytes <= 0 or p_bytes > 26214400 then raise exception 'too_big' using errcode = '22023'; end if;
  if (select count(*) from public.lead_files p where p.by_id = auth.uid() and p.at > now() - interval '1 hour') >= 60 then
    raise exception 'rate' using errcode = '22023'; end if;
  pth := nid::text || '.' || ext;
  nm := coalesce((select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()), 'משתמש');
  insert into public.lead_files(id, lead_id, path, name, mime, bytes, by_id, by_name)
  values (nid, p_lead, pth, left(coalesce(nullif(btrim(p_name), ''), 'קובץ.' || ext), 160), p_mime, p_bytes, auth.uid(), nm);
  return jsonb_build_object('id', nid, 'path', pth);
end $$;

create or replace function public.lf_done(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lead_files;
begin
  select * into r from public.lead_files p where p.id = p_id and p.by_id = auth.uid() and p.del_at is null;
  if r.id is null or not private.lf_can(r.lead_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'lead-files' and o.name = r.path) then
    raise exception 'not_uploaded' using errcode = '22023'; end if;
  update public.lead_files set done_at = coalesce(done_at, now()) where id = p_id;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'lead_file_add', 'lead_files', p_id::text, jsonb_build_object('lead', r.lead_id, 'name', r.name, 'bytes', r.bytes));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lf_del(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lead_files;
begin
  select * into r from public.lead_files p where p.id = p_id and p.del_at is null;
  if r.id is null or not private.lf_can(r.lead_id) or not (r.by_id = auth.uid() or private.is_manager()) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  update public.lead_files set del_at = now(), del_by = auth.uid() where id = p_id;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'lead_file_del', 'lead_files', p_id::text, jsonb_build_object('lead', r.lead_id, 'name', r.name));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.lf_list(text, bigint), public.lf_slot(text, text, text, bigint), public.lf_done(uuid), public.lf_del(uuid) from public, anon;
grant execute on function public.lf_list(text, bigint), public.lf_slot(text, text, text, bigint), public.lf_done(uuid), public.lf_del(uuid) to authenticated;

commit;

-- check
select (select count(*) from pg_tables where schemaname = 'public' and tablename = 'lead_files') tbl,
       (select public from storage.buckets where id = 'lead-files') bucket_public,
       (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'lead_files_%') policies,
       (select count(*) from pg_proc where proname in ('lf_list', 'lf_slot', 'lf_done', 'lf_del')) fns;
