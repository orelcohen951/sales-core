-- אוראל 25/11: "כן אני רוצה שיכנס ישר למוכר" + "גם לשלי" -> כל פגישה שנקבעת במערכת נכנסת אוטומטית ליומן Google של המוכר, וגם ליומן של אוראל.
-- 0120 (2026-11-25): meetings booked in OUR system (app_meets, 0068) go straight into Google Calendar:
--   the seller's own calendar (owner persona) + the calendars of gcal_cfg.copy_to (now: Orel, every meeting).
-- Rules:
--   1. Each person connects their own Google once (button in the bell popup -> Google consent -> Edge Function gcal).
--      The refresh token lives only here (no grants, only service_role functions read it). Scope: calendar.events only.
--   2. The database decides everything (gcal_claim): which event to create / change / delete in whose calendar.
--      The Edge Function only talks to Google and reports back (gcal_done). Fireberry is never touched.
--   3. Changes: a meeting cancelled here -> its events are deleted. Moved / renamed / other seller -> events updated,
--      or deleted from a calendar that should no longer have it.
--   4. No duplicates: Fireberry already puts ITS appointments in the seller's Google. If the same client has a Fireberry
--      appointment within 30 minutes of ours, held by that same person, we do not add ours to that person's calendar
--      (and remove it if we already did). Each event has a fixed id (ms + meeting id), so a retry never makes a second one.
--   5. Off switch: gcal_cfg.on_ = false stops all syncing (nothing is deleted from calendars).
begin;

-- 0083 / 0084 let meet_book book for Orel and Or, but the table still accepted only Mor, Shon, Snir: align it
-- (another thread fixes the same thing: only touch it if the current check still refuses Orel or Or, so neither overwrites the other)
do $$ declare c text; begin
  select pg_get_constraintdef(oid) into c from pg_constraint where conrelid = 'public.app_meets'::regclass and conname = 'app_meets_owner_check';
  if c is null or position('''orel''' in c) = 0 or position('''or''' in c) = 0 then
    alter table public.app_meets drop constraint if exists app_meets_owner_check;
    alter table public.app_meets add constraint app_meets_owner_check check (owner in ('dana', 'michal', 'yossi', 'orel', 'or'));
  end if;
end $$;

create table if not exists public.gcal_cfg(
  id         int primary key default 1 check (id = 1),
  on_        boolean not null default true,
  copy_to    text[] not null default '{orel}',      -- personas whose calendar gets EVERY meeting (Orel 2026-11-25 "גם לשלי")
  updated_at timestamptz not null default now()
);
insert into public.gcal_cfg(id) values (1) on conflict (id) do nothing;

create table if not exists public.gcal_acct(        -- one Google calendar per team member
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  email        text,
  refresh_token text not null,
  cal_id       text not null default 'primary',
  connected_at timestamptz not null default now(),
  ok_at        timestamptz,
  err          text,                                 -- 'revoked' = must connect again
  err_at       timestamptz
);
create table if not exists public.gcal_state(       -- one-time OAuth "state" (15 minutes)
  nonce      text primary key,
  user_id    uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists public.gcal_ev(          -- which meeting is in whose calendar
  meet_id     uuid not null,                         -- app_meets.id (no FK: the event must be removable even if the row goes)
  user_id     uuid not null,
  ev_id       text,
  hash        text,
  gone        boolean not null default false,
  lease_until timestamptz,
  tries       int not null default 0,
  err         text,
  done_at     timestamptz,
  primary key (meet_id, user_id)
);
create table if not exists public.gcal_revoke(      -- tokens of people who disconnected: the worker revokes them at Google
  id    bigint generated always as identity primary key,
  token text not null,
  at    timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['gcal_cfg', 'gcal_acct', 'gcal_state', 'gcal_ev', 'gcal_revoke'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
drop trigger if exists audit_gcal_cfg on public.gcal_cfg;
create trigger audit_gcal_cfg after insert or update or delete on public.gcal_cfg for each row execute function private.audit_write();

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'gcal_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'gcal_cron_secret', 'gcal calls');
  end if;
end $$;

-- personas that hold meetings (meet_book owners) + the copy-to list
create or replace function private.gcal_can(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = u and p.active
                 and p.app_users && (array['dana', 'michal', 'yossi', 'orel', 'or'] || (select c.copy_to from public.gcal_cfg c where c.id = 1)))
$$;

-- ---------------------------------------------------------------- for the team member (browser)
create or replace function public.gcal_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.gcal_acct; can boolean; team jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  can := private.gcal_can(auth.uid());
  select * into a from public.gcal_acct where user_id = auth.uid();
  if private.is_manager() then
    select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), p.app_users[1]), 'on', x.user_id is not null, 'err', x.err)
                     order by x.user_id is null, p.full_name) into team
      from public.profiles p left join public.gcal_acct x on x.user_id = p.id
     where p.active and private.gcal_can(p.id);
  end if;
  return jsonb_build_object('can', can, 'on', (select on_ from public.gcal_cfg where id = 1),
    'connected', a.user_id is not null, 'email', a.email, 'err', a.err, 'ok_at', a.ok_at,
    'n', (select count(*) from public.gcal_ev e join public.app_meets m on m.id = e.meet_id
           where e.user_id = auth.uid() and not e.gone and e.ev_id is not null and m.status = 'set' and m.start_at > now()),
    'team', team);
end $$;

-- called by the Edge Function with the user's own token: a one-time state for Google's consent screen
create or replace function public.gcal_start() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare n text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.gcal_can(auth.uid()) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.gcal_state where created_at < now() - interval '15 minutes';
  if (select count(*) from public.gcal_state where user_id = auth.uid()) >= 5 then raise exception 'rate_limited' using errcode = '54000'; end if;
  n := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.gcal_state(nonce, user_id) values (n, auth.uid());
  return n;
end $$;

create or replace function public.gcal_disconnect() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare t text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.gcal_acct where user_id = auth.uid() returning refresh_token into t;
  if t is not null then insert into public.gcal_revoke(token) values (t); end if;
  delete from public.gcal_ev where user_id = auth.uid();   -- the events stay in the calendar; we just stop syncing
  return t is not null;
end $$;

-- ---------------------------------------------------------------- for the Edge Function (service_role only)
create or replace function public.gcal_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'gcal_cron_secret'), false)
$$;

create or replace function public.gcal_take_state(p_nonce text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid;
begin
  delete from public.gcal_state where nonce = p_nonce and created_at > now() - interval '15 minutes' returning user_id into u;
  if u is null or not private.gcal_can(u) then return null; end if;
  return u;
end $$;

create or replace function public.gcal_save(p_user uuid, p_email text, p_token text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare old text;
begin
  if p_token is null or length(p_token) < 10 or not private.gcal_can(p_user) then return false; end if;
  select refresh_token into old from public.gcal_acct where user_id = p_user;
  if old is not null and old <> p_token then insert into public.gcal_revoke(token) values (old); end if;
  insert into public.gcal_acct(user_id, email, refresh_token) values (p_user, left(p_email, 200), p_token)
  on conflict (user_id) do update set email = excluded.email, refresh_token = excluded.refresh_token,
    connected_at = now(), err = null, err_at = null;
  -- a new connection (maybe another Google account): everything of this person is written again
  delete from public.gcal_ev where user_id = p_user;
  return true;
end $$;

-- what the calendars should hold now
create or replace function private.gcal_want() returns table(meet_id uuid, user_id uuid, body jsonb)
language sql stable security definer set search_path = '' as $$
  select m.id, p.id, jsonb_build_object(
      'summary', left(coalesce(m.subject, 'פגישה') || case when m.owner = any(p.app_users) then '' else ' · ' ||
        case m.owner when 'dana' then 'מור' when 'michal' then 'שון' when 'yossi' then 'שניר' when 'orel' then 'אוראל' when 'or' then 'אור' else m.owner end end, 250),
      'location', case when m.zoom then 'זום' else 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7' end,
      'description', concat_ws(E'\n',
        'לקוח: ' || nullif(l.data->>'name', ''),
        'טלפון: ' || nullif(l.data->>'phone', ''),
        'כרטיס במערכת: https://myside-live.pages.dev/#client-' || m.lead_id,
        'נוצר אוטומטית ממערכת My Side. שינוי או ביטול: רק במערכת.'),
      'start', jsonb_build_object('dateTime', to_char(m.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'), 'timeZone', 'Asia/Jerusalem'),
      'end', jsonb_build_object('dateTime', to_char(m.end_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'), 'timeZone', 'Asia/Jerusalem'),
      'status', 'confirmed',
      'extendedProperties', jsonb_build_object('private', jsonb_build_object('myside', m.id::text)))
  from public.app_meets m
  join public.app_leads l on l.id = m.lead_id
  cross join public.gcal_cfg c
  join public.profiles p on p.active and (m.owner = any(p.app_users) or p.app_users && c.copy_to)
  join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
  where c.id = 1 and m.status = 'set' and m.end_at > now() - interval '1 day'
    and not exists (select 1 from public.fb_meet_dash f
                    where f.lead = m.lead_id and f.owner = any(p.app_users) and coalesce(f.status, '') <> '2'
                      and coalesce(f.subject, '') !~* '^\s*cancell?ed'
                      and f.start_at between m.start_at - interval '30 minutes' and m.start_at + interval '30 minutes')
$$;

create or replace function public.gcal_claim() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare items jsonb; accts jsonb; rv jsonb;
begin
  -- tokens of people who disconnected (revoked at Google by the worker; removed here once handed out)
  with d as (delete from public.gcal_revoke r where r.id in (select id from public.gcal_revoke order by id limit 20) returning r.token)
  select coalesce(jsonb_agg(d.token), '[]') into rv from d;
  if not (select on_ from public.gcal_cfg where id = 1) then
    return jsonb_build_object('on', false, 'items', '[]'::jsonb, 'accts', '{}'::jsonb, 'revoke', rv);
  end if;

  with w as (select x.*, md5(x.body::text) hash from private.gcal_want() x),
  put as (   -- missing, or changed since we wrote it
    select w.meet_id, w.user_id, 'put' op, e.ev_id, w.body, w.hash
    from w left join public.gcal_ev e on e.meet_id = w.meet_id and e.user_id = w.user_id
    where (e.meet_id is null or e.gone or e.hash is distinct from w.hash)
      and (e.lease_until is null or e.lease_until < now()) and coalesce(e.tries, 0) < 8),
  del as (   -- in a calendar where it should no longer be: cancelled, gone, other seller, or Fireberry has it there
    select e.meet_id, e.user_id, 'del' op, e.ev_id, null::jsonb body, null::text hash
    from public.gcal_ev e
    left join public.app_meets m on m.id = e.meet_id
    where not e.gone and e.ev_id is not null
      and (e.lease_until is null or e.lease_until < now()) and e.tries < 8
      and exists (select 1 from public.gcal_acct a where a.user_id = e.user_id and a.err is distinct from 'revoked')
      and (m.id is null or m.status <> 'set' or m.end_at > now() - interval '1 day')   -- old meetings are left as they are
      and not exists (select 1 from w where w.meet_id = e.meet_id and w.user_id = e.user_id)),
  pick as (select * from put union all select * from del limit 40),
  lease as (
    insert into public.gcal_ev(meet_id, user_id, lease_until)
    select meet_id, user_id, now() + interval '2 minutes' from pick
    on conflict (meet_id, user_id) do update set lease_until = excluded.lease_until
    returning 1)   -- runs even though nothing reads it (a data-modifying WITH always runs once)
  select coalesce(jsonb_agg(jsonb_build_object('meet', p.meet_id, 'user', p.user_id, 'op', p.op,
           'ev', coalesce(p.ev_id, 'ms' || replace(p.meet_id::text, '-', '')), 'body', p.body, 'hash', p.hash)), '[]')
    into items
    from pick p;

  select coalesce(jsonb_object_agg(a.user_id, jsonb_build_object('tok', a.refresh_token, 'cal', a.cal_id)), '{}') into accts
    from public.gcal_acct a
   where a.user_id in (select (i->>'user')::uuid from jsonb_array_elements(items) i);
  return jsonb_build_object('on', true, 'items', items, 'accts', accts, 'revoke', rv);
end $$;

-- p: [{meet, user, op, ok, ev, hash, err, revoked}]
create or replace function public.gcal_done(p jsonb) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if (r->>'revoked')::boolean then
      update public.gcal_acct set err = 'revoked', err_at = now() where user_id = (r->>'user')::uuid;
      update public.gcal_ev set lease_until = null where user_id = (r->>'user')::uuid;
    elsif (r->>'ok')::boolean then
      update public.gcal_ev set ev_id = r->>'ev', hash = case when r->>'op' = 'put' then r->>'hash' end, gone = (r->>'op' = 'del'),
             lease_until = null, tries = 0, err = null, done_at = now()
       where meet_id = (r->>'meet')::uuid and user_id = (r->>'user')::uuid;
      update public.gcal_acct set ok_at = now(), err = null, err_at = null where user_id = (r->>'user')::uuid;
    else
      update public.gcal_ev set tries = tries + 1, err = left(r->>'err', 300),
             lease_until = now() + make_interval(mins => least(power(2, tries + 1)::int, 120))
       where meet_id = (r->>'meet')::uuid and user_id = (r->>'user')::uuid;
      update public.gcal_acct set err = left(r->>'err', 120), err_at = now() where user_id = (r->>'user')::uuid and err is distinct from 'revoked';
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- wake the worker now (Supabase: pg_net; locally there is none and the 2-minute schedule picks it up)
create or replace function private.gcal_fire() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  if not exists (select 1 from public.gcal_acct) or not (select on_ from public.gcal_cfg where id = 1) then return; end if;
  execute $x$ select net.http_post(
      url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/gcal',
      headers := jsonb_build_object('content-type', 'application/json',
                 'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'gcal_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 20000) $x$;
exception when others then
  raise warning 'gcal_fire: %', sqlerrm;   -- never block a booking because of the calendar
end $$;
create or replace function private.gcal_on_meet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.gcal_fire();
  return null;
end $$;
drop trigger if exists app_meets_gcal on public.app_meets;
create trigger app_meets_gcal after insert or update on public.app_meets
  for each statement execute function private.gcal_on_meet();

revoke all on function private.gcal_can(uuid), private.gcal_want(), private.gcal_fire(), private.gcal_on_meet() from public, anon, authenticated;
revoke all on function public.gcal_me(), public.gcal_start(), public.gcal_disconnect(), public.gcal_check_cron(text), public.gcal_take_state(text),
  public.gcal_save(uuid, text, text), public.gcal_claim(), public.gcal_done(jsonb) from public, anon, authenticated;
grant execute on function public.gcal_me(), public.gcal_start(), public.gcal_disconnect() to authenticated;
grant execute on function public.gcal_check_cron(text), public.gcal_take_state(text), public.gcal_save(uuid, text, text),
  public.gcal_claim(), public.gcal_done(jsonb) to service_role;

-- the safety net: every 2 minutes (moved meetings, Fireberry duplicates that show up later, retries)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule('gcal') where exists (select 1 from cron.job where jobname = 'gcal');
    perform cron.schedule('gcal', '*/2 * * * *', $job$ select private.gcal_fire() $job$);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

-- check: should return true
select (select on_ from public.gcal_cfg) and (select copy_to from public.gcal_cfg) = '{orel}'
   and exists (select 1 from vault.secrets where name = 'gcal_cron_secret') as ok;
