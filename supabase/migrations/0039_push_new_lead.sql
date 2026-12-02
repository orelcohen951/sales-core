-- 0039 (Orel 2026-11-19): "an alert to my phone every moment a new lead enters the system, only for me for now".
-- Real phone (OS) push notifications, Web Push standard (RFC 8030/8291/8292): works from the home-screen app on iPhone
-- (iOS 16.4+), and in Chrome/Edge/Firefox on Android and desktop. Nothing goes through a third-party push service of ours:
-- the browser's own push service (Apple / Google / Mozilla) delivers an end-to-end encrypted message.
--
-- Pieces:
--   push_subs     one row per device that said "yes" (endpoint + its public keys). Written only through push_subscribe.
--   push_queue    what has to be sent. Filled by the lead trigger and by push_test.
--   push_config   who hears about new leads: newlead_to = personas (default '{orel}' = only Orel, as he asked).
--   private.push_keys  the VAPID key pair. Generated ONCE by the Edge Function push-send itself and stored here; nobody
--                 types it, sees it or copies it. Only the public half leaves the database (push_status).
-- New lead = a row inserted into app_leads that is:
--   FB-*  a Fireberry lead created in the last 2 hours (a re-sync of an old lead never alerts),
--   WA-*  a new WhatsApp lead (wa_ingest, unknown number wrote to the Bulldog number),
--   other a lead a person added by hand in the system.
-- Sending: the trigger calls the Edge Function push-send at once (pg_net, x-sync-secret = vault 'push_cron_secret');
-- a 1-minute schedule is the safety net (retries, first key generation). More than 3 waiting leads -> one summary push.
-- Items older than 30 minutes are dropped, never sent late. A device that the push service says is gone is removed.
begin;

-- ---------------------------------------------------------------- tables
create table if not exists public.push_config(
  id          int primary key default 1 check (id = 1),
  newlead_to  text[] not null default '{orel}',
  updated_at  timestamptz not null default now()
);
insert into public.push_config(id) values (1) on conflict do nothing;

create table if not exists public.push_subs(
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique check (length(endpoint) between 20 and 1000),
  p256dh      text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth        text not null check (auth ~ '^[A-Za-z0-9_-]{16,30}$'),
  ua          text not null default '',
  created_at  timestamptz not null default now(),
  last_ok     timestamptz,
  last_err    text,
  fails       int not null default 0
);
create index if not exists push_subs_user on public.push_subs(user_id);

create table if not exists public.push_queue(
  id          bigserial primary key,
  kind        text not null check (kind in ('newlead', 'test')),
  to_user     uuid,                                  -- test: this user only; newlead: null = push_config.newlead_to
  lead_id     text,
  title       text not null,
  body        text not null default '',
  url         text not null default '/',
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  tries       int not null default 0,
  done_at     timestamptz,
  result      jsonb
);
create index if not exists push_queue_open on public.push_queue(id) where done_at is null;

create table if not exists private.push_keys(
  id          int primary key default 1 check (id = 1),
  pub         text not null check (pub ~ '^[A-Za-z0-9_-]{86,88}$'),   -- uncompressed P-256 point, base64url
  priv        jsonb not null,                                          -- private JWK (ES256)
  created_at  timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['push_config', 'push_subs', 'push_queue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on private.push_keys from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function private.push_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_personas() && (select c.newlead_to from public.push_config c where c.id = 1)
$$;

-- only the browsers' own push services (so the Edge Function can never be pointed at another address)
create or replace function private.push_endpoint_ok(e text) returns boolean
language sql immutable set search_path = '' as $$
  select e ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.microsoft\.com)(:443)?/[^\s]+$'
$$;

-- wake the sender now (Supabase: pg_net + vault; locally there is no pg_net, the queue row simply waits)
create or replace function private.push_fire() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  execute $x$ select net.http_post(
      url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/push-send',
      headers := jsonb_build_object('content-type', 'application/json',
                 'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 20000) $x$;
exception when others then
  raise warning 'push_fire: %', sqlerrm;   -- never block a lead insert because of a push
end $$;

-- ---------------------------------------------------------------- the trigger: a new lead entered
create or replace function private.push_on_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t timestamptz; src text; nm text; how text;
begin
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
end $$;
drop trigger if exists app_leads_push on public.app_leads;
create trigger app_leads_push after insert on public.app_leads for each row execute function private.push_on_lead();

-- ---------------------------------------------------------------- app RPCs (2FA, only the people in push_config)
create or replace function public.push_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.push_me_allowed() then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true,
    'key', (select k.pub from private.push_keys k where k.id = 1),
    'devices', (select count(*) from public.push_subs s where s.user_id = auth.uid()));
end $$;

create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.push_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.push_endpoint_ok(p_endpoint) then raise exception 'bad_endpoint' using errcode = '22023'; end if;
  if (select count(*) from public.push_subs s where s.user_id = auth.uid() and s.endpoint <> p_endpoint) >= 10 then
    raise exception 'too_many_devices' using errcode = '22023';
  end if;
  insert into public.push_subs(user_id, endpoint, p256dh, auth, ua)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_ua, ''), 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
                                       ua = excluded.ua, fails = 0, last_err = null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.push_subs s where s.endpoint = p_endpoint and s.user_id = auth.uid();
  get diagnostics n = row_count;
  return jsonb_build_object('removed', n);
end $$;

create or replace function public.push_test() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.push_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from public.push_queue q where q.kind = 'test' and q.to_user = auth.uid()
        and q.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'rate_limited' using errcode = '22023';
  end if;
  insert into public.push_queue(kind, to_user, title, body, url)
  values ('test', auth.uid(), '🔔 בדיקה: התראות My Side', 'מעכשיו תקבל כאן התראה על כל ליד חדש', '/#newleads');
  perform private.push_fire();
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- Edge Function push-send (service role only)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_cron_secret', 'push-send calls');
  end if;
end $$;

create or replace function public.push_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'), false)
$$;

create or replace function public.push_keys_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('pub', k.pub, 'priv', k.priv) from private.push_keys k where k.id = 1)
$$;

-- first call only: once a key pair exists it is never replaced from here (that would cut off every device)
create or replace function public.push_keys_set(p_pub text, p_priv jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.push_keys(id, pub, priv) values (1, p_pub, p_priv) on conflict (id) do nothing;
  return public.push_keys_get();
end $$;

-- hands the waiting pushes to the sender, each with the devices it goes to
create or replace function public.push_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ids bigint[]; to_p text[] := (select c.newlead_to from public.push_config c where c.id = 1);
        lead_subs jsonb; res jsonb := '[]'; nl jsonb; n int;
begin
  -- late = dropped, never sent
  update public.push_queue q set done_at = now(), result = '{"dropped":"late"}'
   where q.done_at is null and q.created_at < now() - interval '30 minutes';
  with c as (
    select q.id from public.push_queue q
     where q.done_at is null and (q.claimed_at is null or (q.claimed_at < now() - interval '2 minutes' and q.tries < 3))
     order by q.id for update skip locked limit 50),
  u as (update public.push_queue q set claimed_at = now(), tries = q.tries + 1 from c where q.id = c.id returning q.id)
  select coalesce(array_agg(u.id order by u.id), '{}') into ids from u;
  if cardinality(ids) = 0 then return jsonb_build_object('items', res); end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
    into lead_subs
    from public.push_subs s join public.profiles p on p.id = s.user_id
   where p.active and p.app_users && to_p;

  -- new leads: one push each, or one summary when more than 3 are waiting (a burst must not flood the phone)
  select count(*) into n from public.push_queue q where q.id = any(ids) and q.kind = 'newlead';
  if n > 3 then
    res := res || jsonb_build_array(jsonb_build_object(
      'qids', (select jsonb_agg(q.id) from public.push_queue q where q.id = any(ids) and q.kind = 'newlead'),
      'title', '🆕 ' || n || ' לידים חדשים נכנסו', 'body', 'לחץ כדי לפתוח את רשימת הלידים החדשים',
      'url', '/#newleads', 'tag', 'newlead-many', 'subs', lead_subs));
  elsif n > 0 then
    select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
             'url', q.url, 'tag', 'lead-' || coalesce(q.lead_id, q.id::text), 'subs', lead_subs) order by q.id), '[]')
      into nl from public.push_queue q where q.id = any(ids) and q.kind = 'newlead';
    res := res || nl;
  end if;
  -- tests: only to the person who pressed "בדיקה"
  select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
           'url', q.url, 'tag', 'test-' || q.id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                      from public.push_subs s where s.user_id = q.to_user))), '[]')
    into nl from public.push_queue q where q.id = any(ids) and q.kind = 'test';
  res := res || nl;
  return jsonb_build_object('items', res);
end $$;

-- the sender reports: [{qids:[..], sent:[{sub, status, err?}]}]
create or replace function public.push_done(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare it jsonb; r jsonb; st int; gone int := 0; ok int := 0; bad int := 0;
begin
  for it in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    for r in select * from jsonb_array_elements(coalesce(it->'sent', '[]')) loop
      st := coalesce((r->>'status')::int, 0);
      if st between 200 and 299 then
        update public.push_subs s set last_ok = now(), fails = 0, last_err = null where s.id = (r->>'sub')::bigint; ok := ok + 1;
      elsif st in (404, 410) then
        delete from public.push_subs s where s.id = (r->>'sub')::bigint; gone := gone + 1;
      else
        update public.push_subs s set fails = s.fails + 1, last_err = left(st || ' ' || coalesce(r->>'err', ''), 200)
         where s.id = (r->>'sub')::bigint; bad := bad + 1;
      end if;
    end loop;
    update public.push_queue q set done_at = now(), result = it->'sent'
     where q.id in (select (x #>> '{}')::bigint from jsonb_array_elements(coalesce(it->'qids', '[]')) x);
  end loop;
  return jsonb_build_object('ok', ok, 'gone', gone, 'failed', bad);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function private.push_me_allowed(), private.push_endpoint_ok(text), private.push_fire(), private.push_on_lead()
  from public, anon, authenticated;
revoke all on function public.push_status(), public.push_subscribe(text, text, text, text), public.push_unsubscribe(text),
  public.push_test(), public.push_check_cron(text), public.push_keys_get(), public.push_keys_set(text, jsonb),
  public.push_claim(), public.push_done(jsonb) from public, anon;
revoke all on function public.push_check_cron(text), public.push_keys_get(), public.push_keys_set(text, jsonb),
  public.push_claim(), public.push_done(jsonb) from authenticated;
grant execute on function public.push_status(), public.push_subscribe(text, text, text, text), public.push_unsubscribe(text),
  public.push_test() to authenticated;
grant execute on function public.push_check_cron(text), public.push_keys_get(), public.push_keys_set(text, jsonb),
  public.push_claim(), public.push_done(jsonb) to service_role;

commit;

-- ---- after the Edge Function push-send is deployed (Verify JWT OFF): the 1-minute safety net (+ makes the key pair)
-- select cron.schedule('push-send', '* * * * *', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/push-send',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='push_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 20000) $job$);
