-- Voice Center (Voicenter) calls -> live app. One-way and READ-ONLY on the Voice Center side.
-- Two ways in, same table, same key:
--   * voicenter-cdr  (push): Voice Center POSTs every finished call to our URL ("CDR Notification").
--   * voicenter-sync (pull): Call Log API (https://api.voicenter.com/hub/cdr/) for history, catch-up and recount.
-- A call is one CDR row: (call id, cdr type). Click2Call has two legs with the same call id, so the type is part of the key.
-- Nothing here can write to Voice Center. The Voice Center code lives only in Supabase secrets (VOICENTER_CODE).
begin;

-- ---------------------------------------------------------------- helpers
-- Israeli phone -> national number without leading 0 ("972501234567", "050-1234567" -> "501234567"). Not a phone -> null.
create or replace function private.vc_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case when d ~ '^[0-9]{8,10}$' then d end
  from (select regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '^(00)?972', ''), '^0+', '') d) x
$$;

-- Voice Center call type name -> id (Call Log API ids). Push sends names, pull sends both.
create or replace function private.vc_type_id(n text) returns int
language sql immutable set search_path = '' as $$
  select case lower(trim(coalesce(n, '')))
    when 'incoming call' then 1 when 'cc' then 2 when 'extension outgoing' then 4 when 'queue' then 8
    when 'click2call leg1' then 9 when 'click2call leg2' then 10 when 'voicemail' then 11 when 'callference' then 12
    when 'xfercdr' then 13 when 'productivecall leg1' then 14 when 'productivecall leg2' then 15 when 'scrubber' then 16
    when 'click 2 ivr' then 17 when 'click 2 ivr incoming' then 18 when 'click 2 queue incoming' then 19 when 'faxcdr' then 20
    when 'attended cdr leg1' then 21 when 'attended cdr leg2' then 22 when 'auto forward' then 23 end
$$;

create or replace function private.vc_direction(t int) returns text
language sql immutable set search_path = '' as $$
  select case when t in (1, 8, 11, 18, 19) then 'in' when t in (4, 9, 10, 14, 15, 17, 21, 22) then 'out' else 'other' end
$$;

create index if not exists app_leads_vc_phone on public.app_leads (private.vc_phone(data ->> 'phone'));

-- ---------------------------------------------------------------- config (one row)
create table if not exists public.vc_sync_config(
  id          int primary key default 1 check (id = 1),
  enabled     boolean not null default false,    -- pull sync (catch-up every 5 min). Push is accepted whenever the key matches.
  user_map    jsonb not null default '{}',       -- {"<RepresentativeCode or RepresentativeName>": "<persona id>"}
  cursor_at   timestamptz,                       -- newest call time pulled
  backfill    jsonb not null default '{}',       -- {"since":"YYYY-MM-DD","next":"YYYY-MM-DD","done":bool}
  discovered  jsonb,                             -- reps / departments / types seen (names only)
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
insert into public.vc_sync_config(id) values (1) on conflict (id) do nothing;
alter table public.vc_sync_config enable row level security;
alter table public.vc_sync_config force row level security;
revoke all on public.vc_sync_config from public, anon, authenticated;
grant select on public.vc_sync_config to authenticated;
grant select on public.vc_sync_config to service_role;
drop policy if exists vc_sync_config_read on public.vc_sync_config;
create policy vc_sync_config_read on public.vc_sync_config for select to authenticated using (private.is_admin());
drop trigger if exists audit_vc_sync_config on public.vc_sync_config;
create trigger audit_vc_sync_config after insert or update or delete on public.vc_sync_config
  for each row execute function private.audit_write();

-- ---------------------------------------------------------------- calls
create table if not exists public.vc_calls(
  call_id      text not null check (call_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  cdr_type     int  not null,                   -- 0 = unknown type name (kept in type_name)
  at           timestamptz not null,            -- call start (true UTC)
  type_name    text,
  direction    text not null default 'other' check (direction in ('in','out','other')),
  dial_status  text,                            -- ANSWER / NOANSWER / BUSY / CANCEL / ABANDONE ...
  answered     boolean generated always as (dial_status = 'ANSWER') stored,
  caller       text,
  target       text,
  client_phone text,                            -- normalized (private.vc_phone) number of the client side
  did          text,
  duration     int not null default 0,          -- talk seconds (no ringing)
  ring_time    int not null default 0,
  rep_name     text,
  rep_code     text,
  extension    text,
  queue        text,
  department   text,
  record_url   text,
  price        int,                             -- agorot
  original_id  text,                            -- OriginalIvrUniqueID (transferred calls)
  ai           jsonb,                           -- aiData (summary / transcript) when the account has Voice Center AI
  lead_id      text,                            -- matched app_leads.id by phone (most recently updated lead)
  persona      text,                            -- matched app persona by user_map
  via          text not null check (via in ('push','pull')),   -- first way it arrived
  seen_push    boolean not null default false,
  seen_pull    boolean not null default false,
  first_seen   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (call_id, cdr_type)
);
create index if not exists vc_calls_at on public.vc_calls(at);
create index if not exists vc_calls_lead on public.vc_calls(lead_id);
create index if not exists vc_calls_phone on public.vc_calls(client_phone);
create index if not exists vc_calls_persona_at on public.vc_calls(persona, at);

alter table public.vc_calls enable row level security;
alter table public.vc_calls force row level security;
revoke all on public.vc_calls from public, anon, authenticated;
grant select on public.vc_calls to authenticated;         -- read only, through the policy below. Nobody in the app writes calls.
grant select on public.vc_calls to service_role;
drop policy if exists vc_calls_read on public.vc_calls;
create policy vc_calls_read on public.vc_calls for select to authenticated using (
  private.is_allowed() and (
       private.is_manager()
    or persona = any(private.my_personas())
    or exists (select 1 from public.app_leads l where l.id = vc_calls.lead_id and private.can_see_lead(l.rep, l.coord, l.data))
  )
);

-- reconciliation: Voice Center's own count per Israel day (TOTAL_HITS) next to ours
create table if not exists public.vc_recon(
  day        date primary key,
  vc_total   int not null,
  db_total   int not null,
  checked_at timestamptz not null default now()
);
alter table public.vc_recon enable row level security;
alter table public.vc_recon force row level security;
revoke all on public.vc_recon from public, anon, authenticated;
grant select on public.vc_recon to authenticated;
grant select on public.vc_recon to service_role;
drop policy if exists vc_recon_read on public.vc_recon;
create policy vc_recon_read on public.vc_recon for select to authenticated using (private.is_manager());

-- ---------------------------------------------------------------- service role only (edge functions)
-- p_rows: array of normalized calls (keys = vc_calls columns). Upsert by (call_id, cdr_type).
-- A later copy fills what an earlier one lacked (push has ai, pull has rep code etc.); it never blanks a value.
create or replace function public.vc_ingest(p_rows jsonb, p_via text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; ins int := 0; upd int := 0; bad int := 0; umap jsonb; t int; ph text; lid text; per text; existed boolean;
begin
  if p_via not in ('push','pull') or jsonb_typeof(p_rows) <> 'array' then raise exception 'bad input'; end if;
  select user_map into umap from public.vc_sync_config where id = 1;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(r->>'call_id', '') !~ '^[A-Za-z0-9_.:-]{1,80}$' or (r->>'at') is null then bad := bad + 1; continue; end if;
    t := coalesce(nullif(r->>'cdr_type', '')::int, private.vc_type_id(r->>'type_name'), 0);
    ph := coalesce(case when private.vc_direction(t) = 'out' then private.vc_phone(r->>'target') else private.vc_phone(r->>'caller') end,
                   private.vc_phone(r->>'target'), private.vc_phone(r->>'caller'));
    select l.id into lid from public.app_leads l where ph is not null and private.vc_phone(l.data->>'phone') = ph order by l.updated_at desc limit 1;
    per := coalesce(umap ->> nullif(r->>'rep_code', ''), umap ->> nullif(r->>'rep_name', ''));
    if per is not null and not private.is_persona(per) then per := null; end if;
    existed := exists (select 1 from public.vc_calls c where c.call_id = r->>'call_id' and c.cdr_type = t);
    insert into public.vc_calls as c(call_id, cdr_type, at, type_name, direction, dial_status, caller, target, client_phone, did,
        duration, ring_time, rep_name, rep_code, extension, queue, department, record_url, price, original_id, ai, lead_id, persona,
        via, seen_push, seen_pull)
      values (r->>'call_id', t, (r->>'at')::timestamptz, nullif(r->>'type_name',''), private.vc_direction(t), nullif(r->>'dial_status',''),
        nullif(r->>'caller',''), nullif(r->>'target',''), ph, nullif(r->>'did',''),
        coalesce(nullif(r->>'duration','')::int, 0), coalesce(nullif(r->>'ring_time','')::int, 0),
        nullif(r->>'rep_name',''), nullif(r->>'rep_code',''), nullif(r->>'extension',''), nullif(r->>'queue',''), nullif(r->>'department',''),
        nullif(r->>'record_url',''), nullif(r->>'price','')::int, nullif(r->>'original_id',''),
        case when jsonb_typeof(r->'ai') = 'object' then r->'ai' end, lid, per, p_via, p_via = 'push', p_via = 'pull')
    on conflict (call_id, cdr_type) do update set
      at = case when p_via = 'pull' then excluded.at else c.at end,            -- the Call Log time (UTC epoch) wins
      type_name = coalesce(excluded.type_name, c.type_name), dial_status = coalesce(excluded.dial_status, c.dial_status),
      caller = coalesce(excluded.caller, c.caller), target = coalesce(excluded.target, c.target),
      client_phone = coalesce(excluded.client_phone, c.client_phone), did = coalesce(excluded.did, c.did),
      duration = greatest(excluded.duration, c.duration), ring_time = greatest(excluded.ring_time, c.ring_time),
      rep_name = coalesce(excluded.rep_name, c.rep_name), rep_code = coalesce(excluded.rep_code, c.rep_code),
      extension = coalesce(excluded.extension, c.extension), queue = coalesce(excluded.queue, c.queue),
      department = coalesce(excluded.department, c.department), record_url = coalesce(excluded.record_url, c.record_url),
      price = coalesce(excluded.price, c.price), original_id = coalesce(excluded.original_id, c.original_id),
      ai = coalesce(excluded.ai, c.ai), lead_id = coalesce(excluded.lead_id, c.lead_id), persona = coalesce(excluded.persona, c.persona),
      seen_push = c.seen_push or excluded.seen_push, seen_pull = c.seen_pull or excluded.seen_pull, updated_at = now();
    if existed then upd := upd + 1; else ins := ins + 1; end if;
  end loop;
  return jsonb_build_object('inserted', ins, 'updated', upd, 'bad', bad);
end $$;
revoke all on function public.vc_ingest(jsonb, text) from public, anon, authenticated;
grant execute on function public.vc_ingest(jsonb, text) to service_role;

-- re-match calls to leads / personas (after new leads arrive from Fireberry or the user map changed)
create or replace function public.vc_rematch() returns int
language plpgsql security definer set search_path = '' as $$
declare n int; umap jsonb;
begin
  select user_map into umap from public.vc_sync_config where id = 1;
  update public.vc_calls c set
    lead_id = coalesce((select l.id from public.app_leads l where private.vc_phone(l.data->>'phone') = c.client_phone order by l.updated_at desc limit 1), c.lead_id),
    persona = coalesce(case when private.is_persona(coalesce(umap ->> c.rep_code, umap ->> c.rep_name)) then coalesce(umap ->> c.rep_code, umap ->> c.rep_name) end, c.persona)
  where c.client_phone is not null or c.rep_name is not null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.vc_rematch() from public, anon, authenticated;
grant execute on function public.vc_rematch() to service_role;

create or replace function public.vc_save_state(p_cursor timestamptz, p_backfill jsonb, p_discovered jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.vc_sync_config set cursor_at = greatest(coalesce(p_cursor, cursor_at), coalesce(cursor_at, p_cursor)),
    backfill = coalesce(p_backfill, backfill), discovered = coalesce(p_discovered, discovered) where id = 1
$$;
revoke all on function public.vc_save_state(timestamptz, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.vc_save_state(timestamptz, jsonb, jsonb) to service_role;

-- our count for one Israel calendar day, stored next to Voice Center's count
create or replace function public.vc_save_recon(p_day date, p_vc_total int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  select count(*) into n from public.vc_calls
    where at >= (p_day::timestamp at time zone 'Asia/Jerusalem') and at < ((p_day + 1)::timestamp at time zone 'Asia/Jerusalem');
  insert into public.vc_recon(day, vc_total, db_total, checked_at) values (p_day, p_vc_total, n, now())
    on conflict (day) do update set vc_total = excluded.vc_total, db_total = excluded.db_total, checked_at = now();
  return n;
end $$;
revoke all on function public.vc_save_recon(date, int) from public, anon, authenticated;
grant execute on function public.vc_save_recon(date, int) to service_role;

-- ---------------------------------------------------------------- admin
create or replace function public.vc_can_run() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_admin() $$;
revoke all on function public.vc_can_run() from public, anon;
grant execute on function public.vc_can_run() to authenticated;

create or replace function public.admin_vc_config(p_enabled boolean, p_user_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text;
begin
  if not private.is_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_user_map) <> 'object' then raise exception 'bad config'; end if;
  for k, v in select * from jsonb_each_text(p_user_map) loop
    if length(k) > 120 or not private.is_persona(v) then raise exception 'unknown persona %', v; end if;
  end loop;
  update public.vc_sync_config set enabled = p_enabled, user_map = p_user_map, updated_at = now(), updated_by = auth.uid() where id = 1;
end $$;
revoke all on function public.admin_vc_config(boolean, jsonb) from public, anon;
grant execute on function public.admin_vc_config(boolean, jsonb) to authenticated;

-- ---------------------------------------------------------------- metrics (managers: everyone; others: their own persona)
-- per persona per Israel day: outgoing dials, answered outgoing, talk seconds, incoming, missed incoming, distinct leads reached
create or replace function public.vc_metrics(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'bad range'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('day', d, 'who', who, 'dials', dials, 'answered', ans, 'talk', talk,
           'incoming', inc, 'missed', missed, 'leads', leads) order by d, who), '[]') into res
  from (
    select to_char(c.at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') d,
           coalesce(c.persona, 'x:' || coalesce(c.rep_name, '')) who,
           count(*) filter (where c.direction = 'out' and c.cdr_type not in (9)) dials,
           count(*) filter (where c.direction = 'out' and c.cdr_type not in (9) and c.answered) ans,
           coalesce(sum(c.duration) filter (where c.answered and c.cdr_type not in (9)), 0) talk,
           count(*) filter (where c.direction = 'in') inc,
           count(*) filter (where c.direction = 'in' and not c.answered) missed,
           count(distinct c.lead_id) filter (where c.answered) leads
    from public.vc_calls c
    where c.at >= (p_from::timestamp at time zone 'Asia/Jerusalem') and c.at < ((p_to + 1)::timestamp at time zone 'Asia/Jerusalem')
      and (private.is_manager() or c.persona = any(private.my_personas()))
    group by 1, 2
  ) x;
  return res;
end $$;
revoke all on function public.vc_metrics(date, date) from public, anon;
grant execute on function public.vc_metrics(date, date) to authenticated;

-- ---------------------------------------------------------------- push key (generated inside the database, kept in vault)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'vc_hook_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'vc_hook_key', 'voicenter-cdr URL key');
  end if;
end $$;
create or replace function public.vc_check_hook(k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(k) = 48 and k = (select decrypted_secret from vault.decrypted_secrets where name = 'vc_hook_key'), false)
$$;
revoke all on function public.vc_check_hook(text) from public, anon, authenticated;
grant execute on function public.vc_check_hook(text) to service_role;

notify pgrst, 'reload schema';
commit;

-- the address to give Voice Center (shown only to whoever runs this in the SQL editor)
select 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/voicenter-cdr?k=' || decrypted_secret as voicenter_cdr_url
from vault.decrypted_secrets where name = 'vc_hook_key';

-- ---- cron (Supabase only, run after the recount matched 100%): own secret in vault, same pattern as fb_cron_secret
-- do $$ begin if not exists (select 1 from vault.secrets where name = 'vc_cron_secret') then
--   perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'vc_cron_secret', 'voicenter-sync schedule'); end if; end $$;
-- create or replace function public.vc_check_cron(s text) returns boolean language sql stable security definer set search_path = '' as $f$
--   select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'vc_cron_secret'), false) $f$;
-- revoke all on function public.vc_check_cron(text) from public, anon, authenticated; grant execute on function public.vc_check_cron(text) to service_role;
-- select cron.schedule('voicenter-sync', '*/5 * * * *', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/voicenter-sync',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='vc_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 55000) $job$);
