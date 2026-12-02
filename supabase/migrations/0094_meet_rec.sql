-- 0094 הקלטת פגישות + סיכום AI + סיכום יומי לאור (Orel 2026-11-24, items 2 and 8 of his list):
--   "להוסיף הקלטת פגישות ב-2 הפגישות בדגש על הראשונה" + "מיקרופונים להקלטת פגישה ואחר כך ה-AI יסכם את הפגישה עם נקודות
--   קטנות לאור, שהוא ישלח להם הודעה בצורה מסודרת כל סוף יום למי שנכנס לליווי".
--
-- How it works:
--   1. In the client card the seller presses "הקלטת פגישה" and recording starts at once (Orel 2026-11-24: "הלקוח לא צריך
--      לאשר לנו בקול, פשוט כפתור"). Who started it and when is stored. consent / consent_text stay for a later policy
--      ('yes' = started from the button; 'no' is kept for a refusal if one is ever recorded).
--   2. The browser uploads the audio in parts every minute to the PRIVATE storage bucket 'meet-rec' (<recording id>/<n>),
--      so a closed tab loses at most one minute. Only the person who started the recording can upload, only while it is
--      recording. Nobody can read the audio from the app; only the server (edge function meet-ai).
--   3. The edge function meet-ai (every 2 minutes): audio -> Hebrew transcript (ElevenLabs Scribe, secret ELEVENLABS_API_KEY)
--      -> our Claude -> a point-form summary written as ONE note on the client card ("סיכום AI של פגישה"), like call-ai.
--      Our system only: nothing goes to Fireberry and NOTHING is sent to the client.
--   4. Audio is deleted 30 days after the summary (meet_rec_cfg.keep_days); transcript + summary stay.
--   5. Every evening from 19:00 Israel time: for each client who entered support that day (deal_alerts kind 'agr', not
--      cancelled), the AI writes short bullets for Or + a suggested message. It is shown in the system to Or and the managers
--      (bell popup). Nothing is sent anywhere (meet_rec_cfg.digest_push stays false until Orel approves).
begin;

-- ---------------------------------------------------------------- settings (one row)
create table if not exists public.meet_rec_cfg(
  id          int primary key default 1 check (id = 1),
  keep_days   int  not null default 30 check (keep_days between 1 and 365),   -- audio kept this long after the summary
  digest_hour int  not null default 19 check (digest_hour between 12 and 23),  -- Israel hour the daily digest starts
  digest_to   text[] not null default '{or,orel}',                             -- personas who see the digest (+ managers)
  digest_push boolean not null default false,                                  -- OFF: no push / message until Orel approves
  consent_text text not null default 'לפני שמתחילים: אנחנו מקליטים את הפגישה רק כדי שנוכל לסכם אותה בצורה מדויקת ולא לפספס שום פרט שחשוב לך. ההקלטה נשמרת אצלנו בלבד, לא מועברת לאף אחד ונמחקת אחרי 30 יום. זה בסדר מבחינתך?'
);
insert into public.meet_rec_cfg(id) values (1) on conflict (id) do nothing;
alter table public.meet_rec_cfg enable row level security;
alter table public.meet_rec_cfg force row level security;
revoke all on public.meet_rec_cfg from public, anon, authenticated;

-- ---------------------------------------------------------------- recordings
create table if not exists public.meet_rec(
  id            uuid primary key default gen_random_uuid(),
  lead_id       text not null,
  kind          text not null check (kind in ('first', 'finplan', 'other')),
  by_uid        uuid not null,
  by_persona    text,
  by_name       text not null default '',
  consent       text not null check (consent in ('yes', 'no')),
  consent_at    timestamptz not null default now(),
  consent_text  text not null,
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  secs          int not null default 0,
  parts         int not null default 0,
  mime          text not null default '',
  status        text not null default 'rec' check (status in ('rec', 'queued', 'stt', 'transcribed', 'ai', 'done', 'error', 'refused', 'cancelled')),
  claimed_at    timestamptz,
  tries         int not null default 0,
  transcript    jsonb,                   -- [{s: start sec, e: end sec, sp: speaker, x: text}]
  stt_model     text,
  summary       text,                    -- the note text on the client card
  result        jsonb,                   -- full AI output (facts, agreed, red flags, bullets for Or)
  model         text,
  note_written  boolean not null default false,
  audio_gone_at timestamptz,
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists meet_rec_lead on public.meet_rec(lead_id, started_at desc);
create index if not exists meet_rec_work on public.meet_rec(status, updated_at) where status in ('queued', 'stt', 'transcribed', 'ai', 'error', 'rec');
alter table public.meet_rec enable row level security;
alter table public.meet_rec force row level security;
revoke all on public.meet_rec from public, anon, authenticated;
grant select, insert, update on public.meet_rec to service_role;

-- daily digest for Or: one row per Israel day and client who entered support
create table if not exists public.meet_digest(
  day        date not null,
  lead_id    text not null,
  name       text not null default '',
  rep_name   text not null default '',
  bullets    text not null default '',
  draft      text not null default '',     -- suggested message (Or sends it himself; nothing is sent from here)
  sources    int  not null default 0,      -- how many summaries it was built from (0 = no recording / call summary)
  model      text,
  error      text,
  created_at timestamptz not null default now(),
  primary key (day, lead_id)
);
alter table public.meet_digest enable row level security;
alter table public.meet_digest force row level security;
revoke all on public.meet_digest from public, anon, authenticated;
grant select, insert, update on public.meet_digest to service_role;

-- ---------------------------------------------------------------- private storage bucket for the audio
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('meet-rec', 'meet-rec', false, 26214400, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.mr_can_upload(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and p_name ~ '^[0-9a-f-]{36}/[0-9]{4}$' and exists (
    select 1 from public.meet_rec r
     where r.id::text = split_part(p_name, '/', 1) and r.by_uid = auth.uid() and r.status = 'rec'
       and r.started_at > now() - interval '6 hours')
$$;
revoke all on function private.mr_can_upload(text) from public, anon;
grant execute on function private.mr_can_upload(text) to authenticated;
drop policy if exists meet_rec_upload on storage.objects;
create policy meet_rec_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'meet-rec' and private.mr_can_upload(name));
-- no select / update / delete policy for the app: the audio is read and deleted by the server (service role) only

-- ---------------------------------------------------------------- app (signed-in team member, 2FA)
create or replace function private.mr_lead_ok(p_lead text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_leads l where l.id = p_lead and private.can_see_lead(l.rep, l.coord, l.data))
$$;
revoke all on function private.mr_lead_ok(text) from public, anon, authenticated;

create or replace function public.mr_cfg() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select jsonb_build_object('consent', c.consent_text, 'keep', c.keep_days) from public.meet_rec_cfg c where c.id = 1);
end $$;

-- start a recording (p_consent 'yes') or store a refusal (p_consent 'no', nothing is recorded)
create or replace function public.mr_start(p_lead text, p_kind text, p_consent text, p_mime text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.meet_rec; ct text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.mr_lead_ok(p_lead) then raise exception 'lead not visible' using errcode = '42501'; end if;
  if p_kind not in ('first', 'finplan', 'other') or p_consent not in ('yes', 'no') then raise exception 'bad input'; end if;
  select consent_text into ct from public.meet_rec_cfg where id = 1;
  insert into public.meet_rec(lead_id, kind, by_uid, by_persona, by_name, consent, consent_text, mime, status, ended_at)
  values (p_lead, p_kind, auth.uid(), (private.my_personas())[1], private.my_name(), p_consent, ct,
          left(coalesce(p_mime, ''), 60), case when p_consent = 'yes' then 'rec' else 'refused' end,
          case when p_consent = 'no' then now() end)
  returning * into r;
  return jsonb_build_object('id', r.id, 'status', r.status);
end $$;

-- the browser uploaded part n (0-based): keeps the count so the server knows how many parts to join
create or replace function public.mr_part(p_id uuid, p_n int, p_secs int) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.meet_rec set parts = greatest(parts, p_n + 1), secs = greatest(secs, coalesce(p_secs, 0)), updated_at = now()
   where id = p_id and by_uid = auth.uid() and status = 'rec';
  return jsonb_build_object('ok', found);
end $$;

-- stop: p_cancel = the client asked to stop and delete (the audio is removed by the server, nothing is summarized)
create or replace function public.mr_finish(p_id uuid, p_parts int, p_secs int, p_cancel boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.meet_rec set
    status = case when p_cancel or coalesce(p_parts, 0) = 0 then 'cancelled' else 'queued' end,
    parts = greatest(parts, coalesce(p_parts, 0)), secs = greatest(secs, coalesce(p_secs, 0)),
    ended_at = now(), updated_at = now()
   where id = p_id and (by_uid = auth.uid() or private.is_manager()) and status = 'rec';
  return jsonb_build_object('ok', found);
end $$;

-- the client's recordings (anyone who may see the client). The transcript only to managers and to whoever recorded it.
create or replace function public.mr_list(p_lead text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.mr_lead_ok(p_lead) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'by', r.by_name, 'at', r.started_at, 'secs', r.secs, 'st', r.status,
      'consent', r.consent, 'sum', r.summary, 'err', case when r.status = 'error' then left(r.error, 120) end,
      'tx', (private.is_manager() or r.by_uid = auth.uid()) and r.transcript is not null,
      'mine', r.by_uid = auth.uid()) order by r.started_at desc)
    from public.meet_rec r where r.lead_id = p_lead), '[]'::jsonb);
end $$;

create or replace function public.mr_transcript(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.meet_rec;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.meet_rec where id = p_id;
  if r.id is null or not (private.is_manager() or r.by_uid = auth.uid()) or not private.mr_lead_ok(r.lead_id) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('t', coalesce(r.transcript, '[]'::jsonb), 'r', r.result);
end $$;

-- Or's daily digest: managers and the personas in digest_to
create or replace function private.mr_digest_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_manager() or private.my_personas() && (select digest_to from public.meet_rec_cfg where id = 1)
$$;
revoke all on function private.mr_digest_ok() from public, anon, authenticated;

create or replace function public.mr_digest(p_day date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.mr_digest_ok() then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'day', p_day,
    'hour', (select digest_hour from public.meet_rec_cfg where id = 1),
    'items', coalesce((select jsonb_agg(jsonb_build_object('lead', d.lead_id, 'name', d.name, 'rep', d.rep_name,
              'b', d.bullets, 'm', d.draft, 'n', d.sources, 'err', d.error is not null) order by d.created_at)
      from public.meet_digest d where d.day = p_day), '[]'::jsonb),
    -- clients who entered support that day and still wait for their digest (before the evening hour, or just now)
    'wait', coalesce((select jsonb_agg(a.name order by a.closed_at) from public.deal_alerts a
      where a.kind = 'agr' and private.il_day(a.closed_at) = p_day and a.done_how is distinct from 'cancelled'
        and not exists (select 1 from public.meet_digest d where d.day = p_day and d.lead_id = a.lead_id)), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- server (edge function meet-ai, service role)
-- next piece of work: a recording to transcribe (queued), to summarize (transcribed), a stuck one (claimed > 15 min ago),
-- or a failed one (up to 3 tries). Claims it atomically.
create or replace function public.mr_next() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.meet_rec; step text;
begin
  select * into r from public.meet_rec x
   where (x.status in ('queued', 'transcribed'))
      or (x.status in ('stt', 'ai') and x.claimed_at < now() - interval '15 minutes' and x.tries < 3)
      or (x.status = 'error' and x.tries < 3 and x.updated_at < now() - interval '5 minutes')
   order by x.ended_at nulls last limit 1 for update skip locked;
  if r.id is null then return null; end if;
  step := case when r.transcript is null then 'stt' else 'ai' end;
  update public.meet_rec set status = step, claimed_at = now(), updated_at = now() where id = r.id;
  return jsonb_build_object('id', r.id, 'step', step, 'parts', r.parts, 'mime', r.mime, 'kind', r.kind, 'secs', r.secs,
    'by_persona', r.by_persona, 'by_name', r.by_name, 'lead_id', r.lead_id, 'transcript', r.transcript, 'at', r.started_at,
    'lead_name', (select l.data ->> 'name' from public.app_leads l where l.id = r.lead_id),
    'lead_stage', (select l.data ->> 'stage' from public.app_leads l where l.id = r.lead_id));
end $$;

-- recordings left in 'rec' for 4 hours (tab closed without "סיום"): finish them with the parts that arrived
create or replace function public.mr_reap() returns int
language sql security definer set search_path = '' as $$
  with u as (update public.meet_rec set status = case when parts > 0 then 'queued' else 'cancelled' end,
                    ended_at = coalesce(ended_at, updated_at), updated_at = now()
              where status = 'rec' and updated_at < now() - interval '4 hours' returning 1)
  select count(*)::int from u
$$;

-- store a step's result. 'done' with a summary writes ONE note on the client card (tv 'mr:<id>', never twice).
create or replace function public.mr_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.meet_rec; tag text; note jsonb; wrote boolean := false; kn text;
begin
  select * into r from public.meet_rec where id = (p->>'id')::uuid for update;
  if r.id is null then raise exception 'unknown recording'; end if;
  if p->>'status' not in ('transcribed', 'done', 'error') then raise exception 'bad status'; end if;
  update public.meet_rec set
    status = p->>'status', claimed_at = null,
    tries = case when p->>'status' = 'error' then tries + 1 else tries end,
    transcript = coalesce(p->'transcript', transcript), stt_model = coalesce(nullif(p->>'stt_model', ''), stt_model),
    summary = coalesce(nullif(left(p->>'summary', 6000), ''), summary), result = coalesce(p->'result', result),
    model = coalesce(nullif(p->>'model', ''), model),
    error = case when p->>'status' = 'error' then left(p->>'error', 500) else null end, updated_at = now()
  where id = r.id;

  if p->>'status' = 'done' and coalesce(p->>'summary', '') <> '' and not r.note_written then
    tag := 'mr:' || r.id;
    kn := case r.kind when 'first' then 'פגישה ראשונה' when 'finplan' then 'תכנון פיננסי' else 'פגישה' end;
    note := jsonb_build_object(
      'ch', 'ai', 'tv', tag, 'auto', 1, 'rec', r.id::text,
      'at', to_char(r.started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      't', to_char(r.started_at at time zone 'Asia/Jerusalem', 'DD.MM.YYYY HH24:MI'),
      'p', r.by_persona,
      'x', 'סיכום AI של ' || kn || ' (הקלטה): ' || left(p->>'summary', 6000));
    update public.app_leads l
       set data = jsonb_set(l.data, '{notes}', (
             select coalesce(jsonb_agg(n order by coalesce(n->>'at', '9999'), o), '[]'::jsonb) from (
               select n, o from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) with ordinality e(n, o)
               union all select note, 1000000) q(n, o)))
     where l.id = r.lead_id
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) x where x->>'tv' = tag);
    wrote := found;
    update public.meet_rec set note_written = true where id = r.id;
  end if;
  return jsonb_build_object('ok', true, 'note', wrote);
end $$;

-- audio to delete: cancelled / refused-after-upload, or summarized more than keep_days ago
create or replace function public.mr_audio_old() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'parts', r.parts)), '[]'::jsonb) from (
    select r.id, r.parts from public.meet_rec r
     where r.audio_gone_at is null and r.parts > 0
       and (r.status = 'cancelled' or (r.status = 'done' and r.updated_at < now() - make_interval(days => (select keep_days from public.meet_rec_cfg where id = 1))))
     limit 20) r
$$;
create or replace function public.mr_audio_gone(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.meet_rec set audio_gone_at = now() where id = p_id
$$;

-- digest work: after digest_hour (Israel), clients who entered support today without a digest row, with everything the
-- AI may use: meeting summaries + call summaries (newest first).
create or replace function public.mr_digest_next() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d date := private.il_day(now()); h int;
begin
  select digest_hour into h from public.meet_rec_cfg where id = 1;
  if extract(hour from now() at time zone 'Asia/Jerusalem') < h then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('day', d, 'lead', a.lead_id, 'name', coalesce(nullif(l.data->>'name', ''), a.name),
      'rep', a.rep_name,
      'meets', (select coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'at', r.started_at, 'by', r.by_name, 'sum', r.summary,
                  'or', r.result -> 'or_points') order by r.started_at desc), '[]'::jsonb)
                  from public.meet_rec r where r.lead_id = a.lead_id and r.status = 'done' and r.summary is not null),
      'calls', (select coalesce(jsonb_agg(jsonb_build_object('at', c.at, 'sum', c.summary) order by c.at desc), '[]'::jsonb)
                  from (select * from public.vc_call_ai c where c.lead_id = a.lead_id and c.status = 'done' and c.summary is not null
                        order by c.at desc limit 4) c)))
    from public.deal_alerts a left join public.app_leads l on l.id = a.lead_id
   where a.kind = 'agr' and private.il_day(a.closed_at) = d and a.done_how is distinct from 'cancelled'
     and not exists (select 1 from public.meet_digest x where x.day = d and x.lead_id = a.lead_id)
     -- a recording of today that is still being summarized: wait for it (at most until 23:00)
     and (extract(hour from now() at time zone 'Asia/Jerusalem') >= 23 or not exists (
           select 1 from public.meet_rec r where r.lead_id = a.lead_id and private.il_day(r.started_at) = d
              and r.status in ('rec', 'queued', 'stt', 'transcribed', 'ai')))), '[]'::jsonb);
end $$;

create or replace function public.mr_digest_save(p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.meet_digest(day, lead_id, name, rep_name, bullets, draft, sources, model, error)
  values ((p->>'day')::date, p->>'lead', coalesce(p->>'name', ''), coalesce(p->>'rep', ''), coalesce(p->>'bullets', ''),
          coalesce(p->>'draft', ''), coalesce((p->>'n')::int, 0), p->>'model', p->>'error')
  on conflict (day, lead_id) do update set bullets = excluded.bullets, draft = excluded.draft, sources = excluded.sources,
    model = excluded.model, error = excluded.error, created_at = now()
$$;

-- cron secret (same pattern as ca_cron_secret)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mr_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mr_cron_secret', 'meet-ai schedule');
  end if;
end $$;
create or replace function public.mr_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'mr_cron_secret'), false)
$$;

revoke all on function public.mr_cfg(), public.mr_start(text, text, text, text), public.mr_part(uuid, int, int),
  public.mr_finish(uuid, int, int, boolean), public.mr_list(text), public.mr_transcript(uuid), public.mr_digest(date) from public, anon;
grant execute on function public.mr_cfg(), public.mr_start(text, text, text, text), public.mr_part(uuid, int, int),
  public.mr_finish(uuid, int, int, boolean), public.mr_list(text), public.mr_transcript(uuid), public.mr_digest(date) to authenticated;
revoke all on function public.mr_next(), public.mr_reap(), public.mr_save(jsonb), public.mr_audio_old(), public.mr_audio_gone(uuid),
  public.mr_digest_next(), public.mr_digest_save(jsonb), public.mr_check_cron(text) from public, anon, authenticated;
grant execute on function public.mr_next(), public.mr_reap(), public.mr_save(jsonb), public.mr_audio_old(), public.mr_audio_gone(uuid),
  public.mr_digest_next(), public.mr_digest_save(jsonb), public.mr_check_cron(text) to service_role;

notify pgrst, 'reload schema';
commit;

-- ---- after the Edge Function meet-ai is deployed (Verify JWT OFF) and ELEVENLABS_API_KEY is set: every 2 minutes
-- select cron.schedule('meet-ai', '*/2 * * * *', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/meet-ai',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='mr_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 5000) $job$);
