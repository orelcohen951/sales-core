-- AI call review: Voice Center's transcript (aiData.transcript, pushed with every recorded call) -> our own Claude.
--   * Voice Center only turns speech into text. The summary, the client note and (after Orel approves the criteria)
--     the score are made by our edge function call-ai with our Anthropic key.
--   * After each call the AI writes a summary note into the client's notes (app_leads.data.notes, ch 'ai').
--     Our system only: nothing is written to Fireberry or to Voice Center.
--   * Full analysis (summary, score, quotes, talk share) is MANAGERS ONLY (RLS + 2FA through private.is_manager()).
--     The client note follows the lead's own visibility, like every other note on the card.
begin;

create table if not exists public.vc_call_ai(
  call_id      text not null,
  cdr_type     int  not null,
  at           timestamptz not null,               -- call start (copied from vc_calls)
  persona      text,                               -- team member on the call
  lead_id      text,                               -- client (app_leads.id) the call matched by phone
  duration     int not null default 0,
  status       text not null default 'queued' check (status in ('queued','done','skipped','error')),
  tries        int  not null default 0,
  summary      text,                               -- the note text written to the client card
  outcome      text,                               -- continue / warm / not_relevant / other (as the AI read the call)
  rep_share    numeric,                            -- share of talk time of the team member, 0..1 (from transcript timing)
  result       jsonb,                              -- full AI output: facts, next step, criteria (later), flags
  score        int check (score between 0 and 100),-- null until the criteria are approved
  rubric       text,                               -- criteria version used for score
  model        text,
  note_written boolean not null default false,
  error        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (call_id, cdr_type)
);
create index if not exists vc_call_ai_status on public.vc_call_ai(status, at);
create index if not exists vc_call_ai_persona_at on public.vc_call_ai(persona, at);
create index if not exists vc_call_ai_lead on public.vc_call_ai(lead_id);

alter table public.vc_call_ai enable row level security;
alter table public.vc_call_ai force row level security;
revoke all on public.vc_call_ai from public, anon, authenticated;
grant select on public.vc_call_ai to authenticated;
grant select, insert, update on public.vc_call_ai to service_role;
drop policy if exists vc_call_ai_read on public.vc_call_ai;
create policy vc_call_ai_read on public.vc_call_ai for select to authenticated using (private.is_manager());
drop trigger if exists audit_vc_call_ai on public.vc_call_ai;
create trigger audit_vc_call_ai after update on public.vc_call_ai
  for each row when (old.score is distinct from new.score) execute function private.audit_write();

-- ---------------------------------------------------------------- service role only (edge function call-ai)
-- Calls ready for the AI: answered, a team member on the line, a real transcript, at least 30 seconds of talk,
-- from p_since on. Queues them and returns up to p_n with their transcript (oldest first; failed ones up to 3 tries).
create or replace function public.ca_next(p_since timestamptz, p_n int default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.vc_call_ai(call_id, cdr_type, at, persona, lead_id, duration)
  select c.call_id, c.cdr_type, c.at, c.persona, c.lead_id, c.duration
    from public.vc_calls c
   where c.at >= p_since and c.answered and c.persona is not null and c.duration >= 30
     and jsonb_typeof(c.ai -> 'transcript') = 'array' and jsonb_array_length(c.ai -> 'transcript') >= 4
  on conflict (call_id, cdr_type) do nothing;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'call_id', a.call_id, 'cdr_type', a.cdr_type, 'at', a.at, 'persona', a.persona, 'lead_id', c.lead_id,
             'duration', c.duration, 'direction', c.direction, 'rep_name', c.rep_name,
             'lead_name', l.data ->> 'name', 'lead_stage', l.data ->> 'stage',
             'transcript', c.ai -> 'transcript') order by a.at)
      from (select * from public.vc_call_ai x
             where x.at >= p_since and (x.status = 'queued' or (x.status = 'error' and x.tries < 3))
             order by x.at limit least(greatest(coalesce(p_n, 5), 1), 20)) a
      join public.vc_calls c on c.call_id = a.call_id and c.cdr_type = a.cdr_type
      left join public.app_leads l on l.id = c.lead_id), '[]'::jsonb);
end $$;
revoke all on function public.ca_next(timestamptz, int) from public, anon, authenticated;
grant execute on function public.ca_next(timestamptz, int) to service_role;

-- Store one AI result. With a summary and a matched client, adds ONE note to the client's card
-- (key tv 'ai:<call id>', so a re-run never adds a second note; Fireberry's sync keeps notes without fbId).
create or replace function public.ca_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.vc_call_ai; tag text; note jsonb; wrote boolean := false;
begin
  select * into a from public.vc_call_ai where call_id = p->>'call_id' and cdr_type = (p->>'cdr_type')::int for update;
  if a.call_id is null then raise exception 'unknown call'; end if;
  if p->>'status' not in ('done','skipped','error') then raise exception 'bad status'; end if;
  update public.vc_call_ai set
    status = p->>'status', tries = tries + 1,
    summary = coalesce(nullif(left(p->>'summary', 4000), ''), summary),
    outcome = coalesce(nullif(p->>'outcome', ''), outcome),
    rep_share = coalesce(nullif(p->>'rep_share', '')::numeric, rep_share),
    result = coalesce(p->'result', result),
    score = coalesce(nullif(p->>'score', '')::int, score), rubric = coalesce(nullif(p->>'rubric', ''), rubric),
    model = coalesce(nullif(p->>'model', ''), model), error = left(p->>'error', 500), updated_at = now()
  where call_id = a.call_id and cdr_type = a.cdr_type;

  if p->>'status' = 'done' and a.lead_id is not null and coalesce(p->>'summary', '') <> '' and not a.note_written then
    tag := 'ai:' || a.call_id || ':' || a.cdr_type;
    note := jsonb_build_object(
      'ch', 'ai', 'tv', tag, 'auto', 1, 'call', a.call_id,
      'at', to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      't', to_char(a.at at time zone 'Asia/Jerusalem', 'DD.MM.YYYY HH24:MI'),
      'p', a.persona,
      'x', 'סיכום AI של שיחה: ' || left(p->>'summary', 4000));
    update public.app_leads l
       set data = jsonb_set(l.data, '{notes}', (
             select coalesce(jsonb_agg(n order by coalesce(n->>'at', '9999'), o), '[]'::jsonb) from (
               select n, o from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) with ordinality e(n, o)
               union all select note, 1000000) q(n, o)))
     where l.id = a.lead_id
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) x where x->>'tv' = tag);
    wrote := found;
    update public.vc_call_ai set note_written = true where call_id = a.call_id and cdr_type = a.cdr_type;
  end if;
  return jsonb_build_object('ok', true, 'note', wrote);
end $$;
revoke all on function public.ca_save(jsonb) from public, anon, authenticated;
grant execute on function public.ca_save(jsonb) to service_role;

-- ---------------------------------------------------------------- managers (2FA): the review screen
create or replace function public.ca_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'managers only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.call_id, 'ty', a.cdr_type, 'at', a.at, 'who', a.persona, 'lead', a.lead_id,
             'name', l.data ->> 'name', 'dur', a.duration, 'st', a.status, 'sum', a.summary, 'out', a.outcome,
             'share', a.rep_share, 'score', a.score, 'r', a.result, 'err', a.error) order by a.at desc)
      from public.vc_call_ai a left join public.app_leads l on l.id = a.lead_id
     where (a.at at time zone 'Asia/Jerusalem')::date between p_from and p_to), '[]'::jsonb);
end $$;
revoke all on function public.ca_list(date, date) from public, anon;
grant execute on function public.ca_list(date, date) to authenticated;

-- cron secret for the call-ai schedule (generated inside the database, same pattern as fb_cron_secret)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ca_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ca_cron_secret', 'call-ai schedule');
  end if;
end $$;
create or replace function public.ca_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'ca_cron_secret'), false)
$$;
revoke all on function public.ca_check_cron(text) from public, anon, authenticated;
grant execute on function public.ca_check_cron(text) to service_role;

notify pgrst, 'reload schema';
commit;

-- ---- schedule (Supabase only; run after the pilot calls were checked by hand)
-- select cron.schedule('call-ai', '*/5 * * * *', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/call-ai',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='ca_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 55000) $job$);
