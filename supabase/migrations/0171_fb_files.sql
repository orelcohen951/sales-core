-- 0171 קבצים מפיירברי ללקוחות של שניר: טבלה + תיקייה פרטית. מי שרואה כרטיס לקוח רואה ומוריד (לא מארק/נונה).
-- Orel 2026-11-30: "תמשוך קבצים מהפיירברי - רק ללקוחות של שניר. שים אותם בסקירה בהערות אופציה להוריד".
-- Fireberry keeps record files as notes (object 7, notetype 'file', fields filename/fileurl/filesize). The list was read
-- once from Fireberry (read-only), the files are copied by the fb-files edge function into the PRIVATE bucket 'fb-files'.
-- Access = the same people who may open a client card (0157 team_viewer) minus the limited roles (0165: Mark, Nona).
-- Downloads use short signed URLs made with the user's own login (storage select policy below). Nothing is written to Fireberry.
begin;

create table if not exists public.fb_files (
  note_id    text primary key,                 -- Fireberry note id of the file
  lead_id    text not null,                    -- app_leads.id ('FB-<accountid>')
  name       text not null,
  ftype      text,
  size_mb    numeric,
  fb_created timestamptz,
  url        text not null,                    -- source on c.fireberry.com (used only by the edge function)
  path       text,                             -- object name in bucket fb-files once copied
  bytes      bigint,
  pulled_at  timestamptz,
  err        text,
  added_at   timestamptz not null default now()
);
create index if not exists fb_files_lead on public.fb_files(lead_id);
alter table public.fb_files enable row level security;
revoke all on public.fb_files from public, anon, authenticated;   -- read only through fb_files_of()
grant select, insert, update on public.fb_files to service_role;   -- the fb-files edge function

-- Snir's clients that came from Fireberry (persona yossi = Snir), for the fb-files edge function only
create or replace function public.fb_files_snir_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select l.id from public.app_leads l where l.rep = 'yossi' and l.id like 'FB-%' order by l.id
$$;
revoke all on function public.fb_files_snir_ids() from public, anon, authenticated;
grant execute on function public.fb_files_snir_ids() to service_role;

create or replace function private.fb_files_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.team_viewer() and not private.limited_role()
$$;
revoke all on function private.fb_files_can() from public, anon;
grant execute on function private.fb_files_can() to authenticated;

-- list of a client's copied files (newest first)
create or replace function public.fb_files_of(p_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fb_files_can() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('n', f.name, 't', f.ftype, 'b', f.bytes, 'at', f.fb_created, 'p', f.path)
                                    order by f.fb_created desc nulls last, f.name)
                     from public.fb_files f where f.lead_id = p_id and f.path is not null), '[]'::jsonb);
end $$;
revoke all on function public.fb_files_of(text) from public, anon;
grant execute on function public.fb_files_of(text) to authenticated;

-- private bucket (50 MB per file; the largest found is ~40 MB)
insert into storage.buckets(id, name, public, file_size_limit)
values ('fb-files', 'fb-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- read (signed URL / download) only for card viewers; no insert/update/delete policy: only the edge function (service role) writes
drop policy if exists fb_files_read on storage.objects;
create policy fb_files_read on storage.objects for select to authenticated
  using (bucket_id = 'fb-files' and private.fb_files_can());

commit;

-- check
select (select count(*) from pg_tables where schemaname = 'public' and tablename = 'fb_files') tbl,
       (select public from storage.buckets where id = 'fb-files') bucket_public,
       (select count(*) from pg_policies where schemaname = 'storage' and policyname = 'fb_files_read') policy;
