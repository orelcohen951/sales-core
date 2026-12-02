-- 0138 (Orel 2026-11-26): "אני רוצה שנעשה למערכת התראות. סוגי התראות רלוונטיות וכל אחד יחליט מה להדליק ומה לכבות -
-- נגיד תזכורת לפני פגישה, תזכורת להקליט פגישה וכו". The list + role defaults were sent to Orel and approved ("פצצה", "תעלה את זה").
--
-- 1. notif_prefs: one row per user (a missing key = the default of the user's role). Quiet hours: no PHONE push between
--    q_from and q_to (Israel time); the in-app bell still gets everything.
-- 2. Every push in push_queue is filtered on insert (trigger nf_route): only personas who have that kind ON, and not in
--    their quiet hours. Nothing about WHO is a candidate changes for the existing kinds, except the approved defaults:
--    esign -> also Tohar + the seller who sent it; closed deal -> also the seller (Snir ON by default, Mor OFF).
-- 3. New kinds, made by private.nf_tick() every minute (pg_cron 'notif-tick'): before a meeting (15/30/60 min, per user),
--    record reminder at the meeting's start, tomorrow's meetings at 20:00, new lead with no call after 30 minutes,
--    a task at its time, overdue tasks at 09:00, a new meeting booked for you, internal team meeting reminder.
--    Triggers: a task someone else gave you (app_leads), meeting summary ready (meet_rec).
--    Each goes to the bell (auto_alerts) + phone (push_queue), once (notif_sent key).
-- Rules kept: only meetings linked to a client are client meetings (internal ones = kind 'team', never counted, nothing
-- here counts anything); Fireberry is read only (fb_meet_dash / meet_dash_all are only read).
begin;

-- ---------------------------------------------------------------- prefs
create table if not exists public.notif_prefs(
  user_id    uuid primary key,
  prefs      jsonb not null default '{}' check (jsonb_typeof(prefs) = 'object' and pg_column_size(prefs) < 4000),
  pre_min    int not null default 30 check (pre_min in (15, 30, 60)),
  q_on       boolean not null default true,
  q_from     int not null default 21 check (q_from between 0 and 23),
  q_to       int not null default 8 check (q_to between 0 and 23),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.notif_prefs enable row level security;
alter table public.notif_prefs force row level security;
revoke all on public.notif_prefs from public, anon, authenticated;

-- one row per notification already sent (never twice)
create table if not exists public.notif_sent(
  key text primary key,
  at  timestamptz not null default now()
);
create index if not exists notif_sent_at on public.notif_sent(at);
alter table public.notif_sent enable row level security;
alter table public.notif_sent force row level security;
revoke all on public.notif_sent from public, anon, authenticated;

alter table public.push_queue add column if not exists nk text;

-- small copy of every task that has a date (kept by the app_leads trigger below), so the minute run never reads whole cards
create table if not exists public.nf_tasks(
  lead_id text not null,
  tid     text not null,
  who     text,
  at      text not null,
  tx      text not null default '',
  primary key (lead_id, tid)
);
create index if not exists nf_tasks_at on public.nf_tasks(at);
alter table public.nf_tasks enable row level security;
alter table public.nf_tasks force row level security;
revoke all on public.nf_tasks from public, anon, authenticated;
create or replace function private.nf_task_rows(lid text, d jsonb)
returns table(lead_id text, tid text, who text, at text, tx text)
language sql immutable set search_path = '' as $$
  select lid, coalesce(nullif(t->>'id', ''), md5(t::text)),
         nullif(case when t->>'who' = 'michal' then 'omer' when coalesce(t->>'who', '') <> '' then t->>'who'
                     when t->>'by' = 'michal' then 'omer' else t->>'by' end, ''),
         left(t->>'at', 16), left(coalesce(t->>'text', ''), 80)
    from jsonb_array_elements(case when jsonb_typeof(d->'tasks') = 'array' then d->'tasks' else '[]' end) t
   where coalesce(t->>'done', 'false') <> 'true' and coalesce(t->>'at', '') ~ '^\d{4}-\d{2}-\d{2}'
$$;

-- the kinds the server knows (the screen has the names). 'other' = always on.
create or replace function private.nf_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['newlead', 'assign', 'stale', 'wa', 'q', 'rs', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'team',
               'task_at', 'task_new', 'overdue', 'esign', 'deal', 'gantt', 'y2']
$$;

-- role of a persona (Shon = omer + michal)
create or replace function private.nf_prole(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p in ('orel', 'or') then 'mgr' when p in ('shiran', 'omer', 'michal') then 'coord' when p = 'dana' then 'sales'
              when p = 'yossi' then 'planner' when p = 'tohar' then 'office' when p = 'mark' then 'y2' else 'other' end
$$;
create or replace function private.nf_urole(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when exists (select 1 from unnest(p.app_users) x where private.nf_prole(x) = 'mgr') then 'mgr'
                              when 'michal' = any(p.app_users) then 'coord_s'   -- Shon: coordinator who also holds meetings
                              else coalesce((select private.nf_prole(x) from unnest(p.app_users) x where private.nf_prole(x) <> 'other' limit 1), 'other') end
                     from public.profiles p where p.id = uid), 'other')
$$;

-- approved defaults per role (Orel 26/11)
create or replace function private.nf_def(r text, k text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when k not in (select unnest(private.nf_kinds())) then true
    when r = 'mgr'     then k not in ('wa')
    when r = 'coord'   then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale')
    when r = 'coord_s' then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw')
    when r = 'sales'   then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue')
    when r = 'planner' then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue', 'deal')
    when r = 'office'  then k in ('deal', 'esign', 'gantt', 'task_at', 'task_new', 'overdue', 'team')
    when r = 'y2'      then k in ('y2', 'pre', 'task_at', 'task_new', 'overdue')
    else k in ('task_at', 'task_new', 'overdue') end
$$;

create or replace function private.nf_on_uid(uid uuid, k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when jsonb_typeof(n.prefs -> k) = 'boolean' then (n.prefs ->> k)::boolean end
                     from public.notif_prefs n where n.user_id = uid),
                  private.nf_def(private.nf_urole(uid), k))
$$;
-- persona -> its active user
create or replace function private.nf_uid(p text) returns uuid
language sql stable security definer set search_path = '' as $$
  select pr.id from public.profiles pr where pr.active and p = any(pr.app_users) order by pr.id limit 1
$$;
create or replace function private.nf_on(p text, k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.nf_on_uid(private.nf_uid(p), k), false)
$$;
create or replace function private.nf_quiet(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select n.q_on and case when n.q_from = n.q_to then false
                                         when n.q_from < n.q_to then h >= n.q_from and h < n.q_to
                                         else h >= n.q_from or h < n.q_to end
                     from public.notif_prefs n,
                          lateral (select extract(hour from now() at time zone 'Asia/Jerusalem')::int h) x
                    where n.user_id = private.nf_uid(p)),
                  -- no row yet = the default quiet hours 21:00-08:00
                  (select h >= 21 or h < 8 from (select extract(hour from now() at time zone 'Asia/Jerusalem')::int h) x))
$$;
create or replace function private.nf_pre(p text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select n.pre_min from public.notif_prefs n where n.user_id = private.nf_uid(p)), 30)
$$;
-- managers who have kind k on (team-wide kinds)
create or replace function private.nf_mgrs(k text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x), '{}') from unnest(array['orel', 'or']) x where private.nf_on(x, k)
$$;

-- ---------------------------------------------------------------- existing pushes: kind guess + filter on insert
create or replace function private.nf_guess(kind text, title text, url text) returns text
language sql immutable set search_path = '' as $$
  select case when kind = 'newlead' then 'newlead'
              when title like '📋%הועבר%' or title like '📋%הועברו%' then 'assign'
              when title like '✍️%' then 'esign'
              when title like '🧾%' then 'deal'
              when title like '📅 מבקש%' then 'rs'
              when title like '📝%' then 'q'
              when coalesce(url, '') like '/#gantt%' then 'gantt'
              else 'other' end
$$;

create or replace function private.nf_route() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cand text[]; keep text[];
begin
  if new.kind = 'test' then return new; end if;
  new.nk := coalesce(new.nk, private.nf_guess(new.kind, new.title, new.url));
  cand := case when new.kind = 'newlead' then coalesce(new.to_personas, (select c.newlead_to from public.push_config c where c.id = 1))
               else coalesce(new.to_personas, '{}') end;
  keep := array(select distinct x from unnest(coalesce(cand, '{}')) x
                 where x is not null and x <> '' and private.nf_on(x, new.nk) and not private.nf_quiet(x));
  new.to_personas := keep;
  if cardinality(keep) = 0 then new.done_at := now(); new.result := '{"dropped":"prefs"}'; end if;
  return new;
exception when others then
  raise warning 'nf_route: %', sqlerrm;   -- never block the producer
  return new;
end $$;
drop trigger if exists nf_route on public.push_queue;
create trigger nf_route before insert on public.push_queue for each row execute function private.nf_route();

-- approved defaults for the existing kinds: signatures also to Tohar + the sender; closed deals also to the seller
update public.push_config set esign_to = array(select distinct x from unnest(esign_to || array['tohar']) x), esign_rep = true,
                              deal_rep = true
 where id = 1;

-- everybody may turn phone push on (each person's kinds decide what arrives)
create or replace function private.push_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed()
$$;

-- push_status: + 'any' (the switch text no longer depends on the old lists)
create or replace function public.push_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[];
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  me := private.my_personas();
  return jsonb_build_object('allowed', true,
    'key', (select k.pub from private.push_keys k where k.id = 1),
    'devices', (select count(*) from public.push_subs s where s.user_id = auth.uid()),
    'leads', private.nf_on_uid(auth.uid(), 'newlead') and me && (select c.newlead_to from public.push_config c where c.id = 1),
    'deals', true, 'center', true);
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
  values ('test', auth.uid(), '🔔 בדיקה: התראות My Side', 'מעכשיו יגיעו לכאן ההתראות שבחרת ב"ההתראות שלי" (בפעמון)', '/');
  perform private.push_fire();
  return jsonb_build_object('ok', true);
end $$;

-- push_claim: new leads go to the personas the trigger kept (was: the whole newlead_to list)
create or replace function public.push_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ids bigint[]; res jsonb := '[]'; nl jsonb; n int; allp text[];
begin
  update public.push_queue q set done_at = now(), result = '{"dropped":"late"}'
   where q.done_at is null and q.created_at < now() - case when q.kind = 'deal' and coalesce(q.nk, '') not in ('pre', 'rec', 'team', 'task_at', 'stale', 'tmrw', 'overdue')
                                                          then interval '24 hours' else interval '30 minutes' end;   -- a reminder late is no reminder
  with c as (
    select q.id from public.push_queue q
     where q.done_at is null and (q.claimed_at is null or (q.claimed_at < now() - interval '2 minutes' and q.tries < 3))
     order by q.id for update skip locked limit 50),
  u as (update public.push_queue q set claimed_at = now(), tries = q.tries + 1 from c where q.id = c.id returning q.id)
  select coalesce(array_agg(u.id order by u.id), '{}') into ids from u;
  if cardinality(ids) = 0 then return jsonb_build_object('items', res); end if;

  select count(*) into n from public.push_queue q where q.id = any(ids) and q.kind = 'newlead';
  if n > 3 then
    allp := array(select distinct x from public.push_queue q, unnest(coalesce(q.to_personas, '{}')) x where q.id = any(ids) and q.kind = 'newlead');
    res := res || jsonb_build_array(jsonb_build_object(
      'qids', (select jsonb_agg(q.id) from public.push_queue q where q.id = any(ids) and q.kind = 'newlead'),
      'title', '🆕 ' || n || ' לידים חדשים נכנסו', 'body', 'לחץ כדי לפתוח את רשימת הלידים החדשים',
      'url', '/#newleads', 'tag', 'newlead-many',
      'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                 from public.push_subs s join public.profiles p on p.id = s.user_id where p.active and p.app_users && allp)));
  end if;
  -- one push per row, to the personas written on it (new leads when 3 or fewer, deals and every other kind)
  select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
           'url', q.url, 'tag', case when q.kind = 'newlead' then 'lead-' || coalesce(q.lead_id, q.id::text) else 'deal-' || q.id end,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                      from public.push_subs s join public.profiles p on p.id = s.user_id
                     where p.active and p.app_users && coalesce(q.to_personas, '{}'))) order by q.id), '[]')
    into nl from public.push_queue q where q.id = any(ids) and (q.kind = 'deal' or (q.kind = 'newlead' and n <= 3));
  res := res || nl;
  select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
           'url', q.url, 'tag', 'test-' || q.id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                      from public.push_subs s where s.user_id = q.to_user))), '[]')
    into nl from public.push_queue q where q.id = any(ids) and q.kind = 'test';
  res := res || nl;
  return jsonb_build_object('items', res);
end $$;

-- ---------------------------------------------------------------- the bell: old alert kinds follow the switches too
create or replace function public.auto_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[] := private.my_personas(); mgr boolean := private.sees_all(); res jsonb; uid uuid := auth.uid();
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'lead', a.lead_id, 'kind', a.kind, 'body', a.body) order by a.at), '[]') into res
    from (select * from public.auto_alerts a
           where a.at > greatest(coalesce(p_since, now()), now() - interval '1 day')
             and case when a.kind = any(private.nf_kinds()) then a.personas && me      -- 0138 kinds: routed by name
                      else (mgr or a.personas && me) end
             and private.nf_on_uid(uid, case a.kind when 'reply' then 'wa' else a.kind end)
           order by a.at limit 50) a;
  return jsonb_build_object('now', now(), 'items', res);
end $$;

-- ---------------------------------------------------------------- sending one notification
-- to: candidate personas; only those with kind k on get it. Bell always (when on), phone unless quiet hours.
create or replace function private.nf_send(k text, p_key text, p_to text[], p_lead text, p_title text, p_body text, p_url text)
returns int
language plpgsql security definer set search_path = '' as $$
declare keep text[]; rc int;
begin
  keep := array(select distinct x from unnest(coalesce(p_to, '{}')) x where x is not null and x <> '' and x not like 'x:%' and private.nf_on(x, k));
  if cardinality(keep) = 0 then return 0; end if;
  insert into public.notif_sent(key) values (left(p_key, 300)) on conflict do nothing;
  get diagnostics rc = row_count;
  if rc = 0 then return 0; end if;
  insert into public.auto_alerts(personas, lead_id, kind, body) values (keep, p_lead, k, left(p_title || coalesce(' · ' || nullif(p_body, ''), ''), 400));
  insert into public.push_queue(kind, lead_id, title, body, url, to_personas, nk)
  values ('deal', p_lead, left(p_title, 120), left(coalesce(p_body, ''), 300), coalesce(p_url, '/'), keep, k);
  return 1;
end $$;

create or replace function private.nf_hm(t timestamptz) returns text
language sql stable set search_path = '' as $$ select to_char(t at time zone 'Asia/Jerusalem', 'HH24:MI') $$;
create or replace function private.nf_tname(a text) returns text
language sql immutable set search_path = '' as $$
  select case a when '301' then 'פגישת אפיון' when '307' then 'פגישת תכנון פיננסי' when '302' then 'פגישה' when '305' then 'פגישה' else 'פגישה' end
$$;

-- ---------------------------------------------------------------- every minute
create or replace function private.nf_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; il timestamp := now() at time zone 'Asia/Jerusalem'; today date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  delete from public.notif_sent where at < now() - interval '10 days';

  -- client meetings coming up: before-meeting (per user 15/30/60) and record reminder at the start
  for r in
    select m.fb_id, m.start_at, m.atype, m.owner, l.id lid, coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח') nm
      from private.meet_dash_all m join public.app_leads l on l.id = private.lead_alias(m.lead)
     where m.status = '3' and m.lead is not null and m.owner is not null
       and m.start_at > now() - interval '10 minutes' and m.start_at < now() + interval '61 minutes'
  loop
    if r.start_at > now() and r.start_at <= now() + make_interval(mins => private.nf_pre(r.owner)) then
      n := n + private.nf_send('pre', 'pre:' || r.fb_id || ':' || r.owner || ':' || r.start_at, array[r.owner], r.lid,
             '⏰ בעוד ' || greatest(1, ceil(extract(epoch from r.start_at - now()) / 60))::int || ' דק׳: ' || private.nf_tname(r.atype) || ' עם ' || r.nm,
             'ב־' || private.nf_hm(r.start_at), '/#client-' || r.lid);
    end if;
    if r.start_at <= now() + interval '1 minute'
       and not exists (select 1 from public.meet_rec x where x.lead_id = r.lid and x.started_at > now() - interval '40 minutes') then
      n := n + private.nf_send('rec', 'rec:' || r.fb_id || ':' || r.owner || ':' || r.start_at, array[r.owner], r.lid,
             '🎙️ הפגישה עם ' || r.nm || ' מתחילה: להקליט', 'בכרטיס הלקוח: "הקלטת פגישה"', '/#client-' || r.lid);
    end if;
  end loop;

  -- internal team meetings: reminder only (never a client meeting, never counted)
  for r in
    select t.id, t.title, t.start_at, x who from public.app_team_meets t, unnest(t.who) x
     where t.status = 'set' and t.start_at > now() and t.start_at < now() + interval '61 minutes'
  loop
    if r.start_at <= now() + make_interval(mins => private.nf_pre(r.who)) then
      n := n + private.nf_send('team', 'team:' || r.id || ':' || r.who || ':' || r.start_at, array[r.who], null,
             '👥 בעוד ' || greatest(1, ceil(extract(epoch from r.start_at - now()) / 60))::int || ' דק׳: ' || left(r.title, 60), 'פגישת צוות ב־' || private.nf_hm(r.start_at), '/#calendar');
    end if;
  end loop;

  -- a meeting newly booked for you by someone else (system or Fireberry), in the last 20 minutes
  for r in
    select m.fb_id, m.start_at, m.atype, m.owner, m.coord, l.id lid, coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח') nm
      from private.meet_dash_all m join public.app_leads l on l.id = private.lead_alias(m.lead)
     where m.status = '3' and m.lead is not null and m.owner is not null and m.start_at > now()
       and m.created_at > now() - interval '20 minutes' and coalesce(m.coord, '') <> m.owner
  loop
    n := n + private.nf_send('booked', 'bk:' || r.lid || ':' || r.owner || ':' || to_char(r.start_at, 'YYYYMMDDHH24MI'), array[r.owner], r.lid,
           '📆 נקבעה לך ' || private.nf_tname(r.atype) || ': ' || r.nm,
           to_char(r.start_at at time zone 'Asia/Jerusalem', 'DD.MM') || ' ב־' || private.nf_hm(r.start_at), '/#client-' || r.lid);
  end loop;

  -- 20:00: tomorrow's meetings, one per person
  if extract(hour from il) = 20 then
    for r in
      select m.owner, count(*) c, string_agg(private.nf_hm(m.start_at) || ' ' || coalesce(nullif(btrim(left(l.data->>'name', 30)), ''), 'לקוח'), ' · ' order by m.start_at) lst
        from private.meet_dash_all m join public.app_leads l on l.id = private.lead_alias(m.lead)
       where m.status = '3' and m.lead is not null and m.owner is not null
         and (m.start_at at time zone 'Asia/Jerusalem')::date = today + 1
       group by m.owner
    loop
      n := n + private.nf_send('tmrw', 'tmrw:' || (today + 1) || ':' || r.owner, array[r.owner], null,
             '🗓️ מחר יש לך ' || case when r.c = 1 then 'פגישה אחת' else r.c || ' פגישות' end, left(r.lst, 280), '/#calendar');
    end loop;
  end if;

  -- a new lead with no call 30 minutes after it entered -> its coordinator/seller + managers
  for r in
    select q.id qid, q.lead_id, q.created_at, l.rep, l.coord, coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'ליד') nm
      from public.push_queue q join public.app_leads l on l.id = q.lead_id
     where q.kind = 'newlead' and q.title like '🆕%' and q.created_at < now() - interval '30 minutes' and q.created_at > now() - interval '45 minutes'
       and not exists (select 1 from public.vc_calls c where c.lead_id = q.lead_id and c.at >= q.created_at - interval '10 minutes')
  loop
    n := n + private.nf_send('stale', 'stale:' || r.lead_id || ':' || r.qid, array[r.coord, r.rep] || private.nf_mgrs('stale'), r.lead_id,
           '⚠️ ליד בלי שיחה כבר 30 דק׳: ' || r.nm, 'נכנס ב־' || private.nf_hm(r.created_at), '/#client-' || r.lead_id);
  end loop;

  -- tasks at their time (hour set, today, not done), to whoever the task is for
  for r in
    select t.lead_id lid, t.tid, t.at, t.tx, t.who, coalesce(nullif(btrim(left(l.data->>'name', 40)), ''), 'לקוח') nm
      from public.nf_tasks t join public.app_leads l on l.id = t.lead_id
     where t.who is not null and t.at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
       and t.at <= to_char(il, 'YYYY-MM-DD"T"HH24:MI') and t.at > to_char(il - interval '15 minutes', 'YYYY-MM-DD"T"HH24:MI')
  loop
    n := n + private.nf_send('task_at', 'tk:' || r.lid || ':' || r.tid || ':' || r.at || ':' || r.who, array[r.who], r.lid,
           '⏰ משימה ' || substr(r.at, 12, 5) || ': ' || r.tx, r.nm, '/#client-' || r.lid);
  end loop;

  -- 09:00: overdue tasks, one summary per person
  if extract(hour from il) = 9 then
    for r in
      select t.who, count(*) c from public.nf_tasks t
       where t.who is not null and left(t.at, 10) < to_char(today, 'YYYY-MM-DD') group by t.who
    loop
      n := n + private.nf_send('overdue', 'od:' || today || ':' || r.who, array[r.who], null,
             '📌 ' || case when r.c = 1 then 'משימה אחת באיחור' else r.c || ' משימות באיחור' end, 'במסך המשימות', '/#tasks');
    end loop;
  end if;

  if n > 0 then perform private.push_fire(); end if;
  return n;
end $$;

-- ---------------------------------------------------------------- triggers: a task someone else gave you, summary ready
create or replace function private.nf_on_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if tg_op = 'UPDATE' and (new.data->'tasks') is not distinct from (old.data->'tasks') then return null; end if;
  delete from public.nf_tasks t where t.lead_id = new.id;
  insert into public.nf_tasks(lead_id, tid, who, at, tx) select * from private.nf_task_rows(new.id, new.data) on conflict do nothing;
  for r in
    select t->>'id' tid, t->>'who' who, t->>'by' by_, left(coalesce(t->>'text', ''), 80) tx, coalesce(t->>'at', '') at
      from jsonb_array_elements(case when jsonb_typeof(new.data->'tasks') = 'array' then new.data->'tasks' else '[]' end) t
     where coalesce(t->>'who', '') <> '' and coalesce(t->>'by', '') <> ''
       and (case when t->>'who' = 'michal' then 'omer' else t->>'who' end) <> (case when t->>'by' = 'michal' then 'omer' else t->>'by' end)
       and coalesce(t->>'done', 'false') not in ('true')
       and (tg_op = 'INSERT' or not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old.data->'tasks') = 'array' then old.data->'tasks' else '[]' end) o
                                              where o->>'id' = t->>'id' and coalesce(o->>'who', '') = coalesce(t->>'who', '')))
  loop
    n := n + private.nf_send('task_new', 'tn:' || new.id || ':' || coalesce(r.tid, '') || ':' || r.who, array[case when r.who = 'michal' then 'omer' else r.who end], new.id,
           '📌 משימה חדשה בשבילך: ' || r.tx,
           coalesce((select p.full_name from public.profiles p where p.active and r.by_ = any(p.app_users) limit 1), '') ||
           case when r.at ~ '^\d{4}-\d{2}-\d{2}' then ' · ל־' || to_char(left(r.at, 10)::date, 'DD.MM') || case when r.at ~ 'T\d{2}:\d{2}' then ' ' || substr(r.at, 12, 5) else '' end else '' end
           || ' · ' || coalesce(nullif(btrim(left(new.data->>'name', 40)), ''), 'לקוח'),
           '/#client-' || new.id);
  end loop;
  if n > 0 then perform private.push_fire(); end if;
  return null;
exception when others then
  raise warning 'nf_on_tasks: %', sqlerrm;
  return null;
end $$;
drop trigger if exists nf_tasks on public.app_leads;
create trigger nf_tasks after insert or update of data on public.app_leads for each row execute function private.nf_on_tasks();
-- the tasks that exist today
insert into public.nf_tasks(lead_id, tid, who, at, tx)
select r.* from public.app_leads l, private.nf_task_rows(l.id, l.data) r
 where jsonb_typeof(l.data->'tasks') = 'array' and jsonb_array_length(l.data->'tasks') > 0
on conflict do nothing;

create or replace function private.nf_on_rec() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  if new.status <> 'done' or old.status = 'done' then return null; end if;
  select coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח') into nm from public.app_leads l where l.id = new.lead_id;
  if private.nf_send('sum', 'sum:' || new.id, array[new.by_persona] || private.nf_mgrs('sum'), new.lead_id,
       '📝 סיכום הפגישה מוכן: ' || coalesce(nm, 'לקוח'), 'הסיכום נמצא בכרטיס הלקוח', '/#client-' || new.lead_id) > 0 then
    perform private.push_fire();
  end if;
  return null;
exception when others then
  raise warning 'nf_on_rec: %', sqlerrm;
  return null;
end $$;
drop trigger if exists nf_rec on public.meet_rec;
create trigger nf_rec after update of status on public.meet_rec for each row execute function private.nf_on_rec();

-- ---------------------------------------------------------------- the screen
-- notif_get(null) = mine; a manager may pass another user's id. Read only.
create or replace function public.notif_get(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := coalesce(p_user, auth.uid()); n public.notif_prefs; r text; on_ jsonb := '{}'; k text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if uid <> auth.uid() and not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid) then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into n from public.notif_prefs x where x.user_id = uid;
  r := private.nf_urole(uid);
  foreach k in array private.nf_kinds() loop
    on_ := on_ || jsonb_build_object(k, private.nf_on_uid(uid, k));
  end loop;
  return jsonb_build_object('user', uid, 'role', r, 'on', on_,
    'def', (select jsonb_object_agg(x, private.nf_def(r, x)) from unnest(private.nf_kinds()) x),
    'pre_min', coalesce(n.pre_min, 30), 'q_on', coalesce(n.q_on, true), 'q_from', coalesce(n.q_from, 21), 'q_to', coalesce(n.q_to, 8),
    'newlead_list', (select c.newlead_to from public.push_config c where c.id = 1)
                      && coalesce((select p.app_users from public.profiles p where p.id = uid), '{}'),
    'devices', (select count(*) from public.push_subs s where s.user_id = uid),
    'team', case when private.is_manager() then (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email, ''), 'role', private.nf_urole(p.id),
               'devices', (select count(*) from public.push_subs s where s.user_id = p.id),
               'on', (select count(*) from unnest(private.nf_kinds()) x where private.nf_on_uid(p.id, x)))
             order by p.full_name), '[]')
        from public.profiles p where p.active and cardinality(p.app_users) > 0) end);
end $$;

create or replace function public.notif_set(p_user uuid, p_prefs jsonb, p_pre int, p_q_on boolean, p_q_from int, p_q_to int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := coalesce(p_user, auth.uid()); clean jsonb := '{}'; k text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if uid <> auth.uid() and not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.active) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_prefs is not null and jsonb_typeof(p_prefs) <> 'object' then raise exception 'bad_prefs' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(p_prefs, '{}')) loop
    if k = any(private.nf_kinds()) and jsonb_typeof(p_prefs -> k) = 'boolean' then clean := clean || jsonb_build_object(k, p_prefs -> k); end if;
  end loop;
  if p_pre is not null and p_pre not in (15, 30, 60) then raise exception 'bad_pre' using errcode = '22023'; end if;
  if (p_q_from is not null and (p_q_from < 0 or p_q_from > 23)) or (p_q_to is not null and (p_q_to < 0 or p_q_to > 23)) then
    raise exception 'bad_quiet' using errcode = '22023';
  end if;
  insert into public.notif_prefs as n(user_id, prefs, pre_min, q_on, q_from, q_to, updated_at, updated_by)
  values (uid, clean, coalesce(p_pre, 30), coalesce(p_q_on, true), coalesce(p_q_from, 21), coalesce(p_q_to, 8), now(), auth.uid())
  on conflict (user_id) do update set prefs = n.prefs || clean, pre_min = coalesce(p_pre, n.pre_min), q_on = coalesce(p_q_on, n.q_on),
        q_from = coalesce(p_q_from, n.q_from), q_to = coalesce(p_q_to, n.q_to), updated_at = now(), updated_by = auth.uid();
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'notif_prefs', uid::text, jsonb_build_object('prefs', clean, 'pre', p_pre, 'q_on', p_q_on, 'q_from', p_q_from, 'q_to', p_q_to));
  return public.notif_get(uid);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function private.nf_kinds(), private.nf_prole(text), private.nf_urole(uuid), private.nf_def(text, text), private.nf_on_uid(uuid, text),
  private.nf_uid(text), private.nf_on(text, text), private.nf_quiet(text), private.nf_pre(text), private.nf_mgrs(text),
  private.nf_guess(text, text, text), private.nf_route(), private.nf_send(text, text, text[], text, text, text, text), private.nf_hm(timestamptz),
  private.nf_tname(text), private.nf_task_rows(text, jsonb), private.nf_tick(), private.nf_on_tasks(), private.nf_on_rec() from public, anon, authenticated;
revoke all on function public.notif_get(uuid), public.notif_set(uuid, jsonb, int, boolean, int, int), public.push_status(), public.push_test(),
  public.auto_my_alerts(timestamptz) from public, anon;
grant execute on function public.notif_get(uuid), public.notif_set(uuid, jsonb, int, boolean, int, int), public.push_status(), public.push_test(),
  public.auto_my_alerts(timestamptz) to authenticated;
revoke all on function public.push_claim() from public, anon, authenticated;
grant execute on function public.push_claim() to service_role;

-- ---------------------------------------------------------------- every minute
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'notif-tick';
    perform cron.schedule('notif-tick', '* * * * *', $job$ select private.nf_tick() $job$);
  end if;
end $$;

commit;

select jsonb_build_object(
  'trigger', exists (select 1 from pg_trigger where tgname = 'nf_route'),
  'tasks_trigger', exists (select 1 from pg_trigger where tgname = 'nf_tasks'),
  'cron', exists (select 1 from cron.job where jobname = 'notif-tick'),
  'esign_to', (select esign_to from public.push_config where id = 1),
  'tick', private.nf_tick()) as result;
