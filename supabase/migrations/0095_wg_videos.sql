-- 0095 (Orel 2026-11-24, list item 13): videos into the client's support WhatsApp group.
-- When the support group opens (0047/0048: support agreement signed digitally), a short sequence of Or's videos goes
-- into that group from the Bulldog number. Video 1 goes 12 hours before the financial planning meeting with Snir
-- (activity type 307, from Fireberry or booked in the system); the next ones go 7, 21 and 45 days after that meeting, at 10:00 (Orel 2026-11-24).
-- Rules:
--   * OFF by default (wg_config.vids_on = false). Only an admin turns it on. It sends only when the group engine is in
--     test or live mode, and only into a group opened in the same mode (test = the test group with Orel only).
--   * A video goes once per client, ever. The meeting moves = the times move with it. Cancelled / "לתאם מחדש" = the
--     videos tied to that meeting wait for the next planning meeting.
--   * Sending hours as everywhere (Sun-Thu 08:30-21:00, Fri until 13:00). Video 1 that falls in quiet hours goes at the
--     last open half-hour before it (usually the evening before, ~20:30); if there is none in the 24h before, at the next
--     open time, and never after the meeting started.
--   * Text in a group is not under WhatsApp's 24h rule for one-to-one chats, so no Meta template is needed.
--   * Fireberry is never written. The sender is the auto-wa Edge Function (same 1-minute run as the groups).
begin;

alter table public.wg_config add column if not exists vids_on boolean not null default false;
alter table public.wg_config add column if not exists vids_at timestamptz;
alter table public.wg_config add column if not exists vids_by uuid;

create table if not exists public.gv_steps(
  n        int primary key check (n between 1 and 12),
  on_      boolean not null default true,
  anchor   text not null default 'meet' check (anchor in ('meet', 'group')),   -- relative to the planning meeting / group opening
  wait_min int not null check (wait_min between -10080 and 86400),
  hour_    int check (hour_ between 8 and 20),     -- optional: on that day, at this hour (Israel time) instead of the exact minute
  title    text not null default '',
  url      text not null default '',
  body     text not null default '',
  updated_at timestamptz not null default now(), updated_by uuid
);

create table if not exists public.gv_queue(
  id         bigserial primary key,
  lead_id    text not null,
  n          int not null,
  meet       text,                     -- fb_id, or 'm:<uuid>' for a meeting booked in the system
  meet_at    timestamptz,
  due_at     timestamptz not null,
  status     text not null default 'wait' check (status in ('wait', 'sending', 'sent', 'skipped', 'failed')),
  mode       text,
  body       text not null default '',
  note       text not null default '',
  msg_id     text,
  tries      int not null default 0,
  claimed_at timestamptz,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists gv_queue_due on public.gv_queue(due_at) where status = 'wait';
create index if not exists gv_queue_lead on public.gv_queue(lead_id, n);
create unique index if not exists gv_queue_once on public.gv_queue(lead_id, n) where status in ('sent', 'sending');

do $$ declare t text; begin
  foreach t in array array['gv_steps', 'gv_queue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.gv_queue_id_seq from public, anon, authenticated;

-- the sequence Orel asked Claude to propose (2026-11-24), texts in Or's voice
insert into public.gv_steps(n, anchor, wait_min, hour_, title, url, body) values
 (1, 'meet', -720, null, 'ככה השכירות תשלם לכם את המשכנתא', 'https://youtu.be/YJNZJs5K0TA',
'היי {first}, כאן אור 🩵
לקראת הפגישה עם שניר (יום {meet_wday} {meet_day} ב-{meet_time}), זו בעיניי הפגישה הכי חשובה בכל התהליך.
לפני שבוחרים נכס, בונים אסטרטגיה.

הכנתי לכם סרטון קצר (10 דקות) שיעזור להגיע לפגישה עם הראש במקום הנכון 👇
{url}

נתראה,
אור דמרי, MySide'),
 (2, 'meet', 10080, 10, 'לפני שאתם קונים דירה, אתם חייבים לראות את זה', 'https://youtu.be/BpKtRoLAT9s',
'בוקר טוב {first} 🩵
אחרי שבניתם עם שניר את התכנית, השלב הבא הוא להבין איזו עסקה מתאימה לכם.

בסרטון הזה אני מפרק את 4 סוגי העסקאות שאנחנו עובדים איתם במיי סייד 👇
{url}

תכתבו לנו כאן איזה סוג הכי דיבר אליכם, זה עוזר לנו לכוון.
אור'),
 (3, 'meet', 30240, 10, '10 שלבים שחובה לעשות בקניית דירה', 'https://youtu.be/7JI_ZEXrJEw',
'{first}, שאלה שאני שומע הרבה: "מה בעצם קורה מעכשיו ועד המפתח?"

הטעות הכי גדולה שאני רואה היא לדלג על שלבים.
בפרק הזה פירקתי את כל התהליך ל-10 שלבים ברורים. אתם לא תצטרכו לדלג על אף אחד, אנחנו איתכם בכל אחד מהם 👇
{url}

אור דמרי, MySide'),
 (4, 'meet', 64800, 10, 'איך משקיעי נדל״ן באמת משתמשים בכסף של הבנק', 'https://youtu.be/y5R2o4P4nyk',
'שאלה למחשבה 💡
כסף שיושב בבנק ולא עושה כלום, בעצם עולה לכם כסף.

בפרק הזה אני מסביר איך עובדים נכון עם הבנק, ומה שואלים לפני שבוחרים משכנתא 👇
{url}

כל שאלה, אנחנו כאן בקבוצה 🩵
אור')
on conflict (n) do nothing;

-- ---------------------------------------------------------------- the planning meeting of a client
-- the first planning meeting (307) that is not cancelled / "לתאם מחדש", from a day before the group opened on
create or replace function private.gv_meet(p_lead text, p_from timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(x) from (
    select d.fb_id as id, d.start_at as at from public.fb_meet_dash d
     where d.lead = p_lead and d.atype = '307' and coalesce(d.status, '3') not in ('2', '11') and d.start_at >= p_from - interval '1 day'
    union all
    select 'm:' || m.id::text, m.start_at from public.app_meets m
     where m.lead_id = p_lead and m.atype = '307' and m.status = 'set' and m.start_at >= p_from - interval '1 day'
    order by 2 limit 1) x
$$;

-- the last open sending half-hour at or before t, within 24h (null = none)
create or replace function private.gv_back(t timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare h date[] := (select a.holidays from public.auto_config a where a.id = 1); c timestamptz; i int;
begin
  if private.aw_open(t, h) then return t; end if;
  c := date_trunc('hour', t) + case when extract(minute from t) >= 30 then interval '30 minutes' else interval '0' end;
  for i in 0..48 loop
    if c <= t and private.aw_open(c, h) then return c; end if;
    c := c - interval '30 minutes';
  end loop;
  return null;
end $$;

-- (re)plan one client's videos: what has not gone yet is computed again from the group + the current meeting
create or replace function private.gv_plan(p_lead text) returns int
language plpgsql security definer set search_path = '' as $$
declare cfg public.wg_config; g public.wa_groups; m jsonb; mt timestamptz; s public.gv_steps; due timestamptz; b timestamptz; n int := 0;
begin
  select * into cfg from public.wg_config where id = 1;
  if not coalesce(cfg.vids_on, false) then return 0; end if;
  select * into g from public.wa_groups where lead_id = p_lead and status = 'done' and coalesce(group_id, '') <> '';
  if not found then return 0; end if;
  delete from public.gv_queue where lead_id = p_lead and status = 'wait';
  m := private.gv_meet(p_lead, coalesce(g.done_at, g.created_at));
  mt := nullif(m->>'at', '')::timestamptz;
  for s in select * from public.gv_steps where on_ order by n loop
    if exists (select 1 from public.gv_queue q where q.lead_id = p_lead and q.n = s.n and q.status in ('sent', 'sending')) then continue; end if;
    if s.anchor = 'meet' then
      if mt is null then continue; end if;
      due := mt + make_interval(mins => s.wait_min);
      if s.hour_ is not null and s.wait_min >= 0 then
        due := (date_trunc('day', due at time zone 'Asia/Jerusalem') + make_interval(hours => s.hour_)) at time zone 'Asia/Jerusalem';
      end if;
      if s.wait_min < 0 then
        if mt <= now() then continue; end if;                       -- the meeting already started: too late for this one
        b := private.gv_back(due);
        if b is not null and b > now() - interval '5 minutes' then due := b; end if;
        if due < now() then due := now(); end if;                    -- group opened less than 12h before: send now
      elsif due < now() - interval '1 day' then continue;            -- long past (e.g. group opened weeks after the meeting)
      end if;
    else
      due := coalesce(g.done_at, g.created_at) + make_interval(mins => s.wait_min);
      if s.hour_ is not null then
        due := (date_trunc('day', due at time zone 'Asia/Jerusalem') + make_interval(hours => s.hour_)) at time zone 'Asia/Jerusalem';
      end if;
      if due < now() - interval '1 day' then continue; end if;
      if due < now() then due := now(); end if;
    end if;
    insert into public.gv_queue(lead_id, n, meet, meet_at, due_at) values (p_lead, s.n, m->>'id', mt, due);
    n := n + 1;
  end loop;
  return n;
end $$;

-- triggers: the group opened / a planning meeting was set, moved or cancelled (Fireberry or the system)
create or replace function private.gv_on_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then perform private.gv_plan(new.lead_id); end if;
  return null;
exception when others then raise warning 'gv_on_group: %', sqlerrm; return null;
end $$;
drop trigger if exists wa_groups_gv on public.wa_groups;
create trigger wa_groups_gv after insert or update on public.wa_groups for each row execute function private.gv_on_group();

create or replace function private.gv_on_mdash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.lead is null or coalesce(new.atype, '') <> '307' then return null; end if;
  if tg_op = 'UPDATE' and new.start_at is not distinct from old.start_at and new.status is not distinct from old.status
     and new.lead is not distinct from old.lead then return null; end if;
  if exists (select 1 from public.wa_groups g where g.lead_id = new.lead and g.status = 'done') then perform private.gv_plan(new.lead); end if;
  return null;
exception when others then raise warning 'gv_on_mdash: %', sqlerrm; return null;
end $$;
drop trigger if exists fb_mdash_gv on public.fb_meet_dash;
create trigger fb_mdash_gv after insert or update on public.fb_meet_dash for each row execute function private.gv_on_mdash();

create or replace function private.gv_on_ameet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.atype <> '307' then return null; end if;
  if exists (select 1 from public.wa_groups g where g.lead_id = new.lead_id and g.status = 'done') then perform private.gv_plan(new.lead_id); end if;
  return null;
exception when others then raise warning 'gv_on_ameet: %', sqlerrm; return null;
end $$;
drop trigger if exists app_meets_gv on public.app_meets;
create trigger app_meets_gv after insert or update on public.app_meets for each row execute function private.gv_on_ameet();

-- ---------------------------------------------------------------- the sender (auto-wa Edge Function, service role)
create or replace function public.gv_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.wg_config; q public.gv_queue; g public.wa_groups; s public.gv_steps; l jsonb; m jsonb; mt timestamptz;
        txt text; why text; items jsonb := '[]';
begin
  select * into cfg from public.wg_config where id = 1;
  update public.gv_queue set status = 'failed', note = 'לא התקבל אישור שליחה', done_at = now()
   where status = 'sending' and claimed_at < now() - interval '15 minutes';
  if cfg.mode = 'off' or not coalesce(cfg.vids_on, false) then return jsonb_build_object('on', false, 'items', items); end if;
  if not private.aw_open(now(), (select a.holidays from public.auto_config a where a.id = 1))
     and not coalesce((select a.ignore_hours from public.auto_config a where a.id = 1), false) then
    return jsonb_build_object('on', true, 'closed', true, 'items', items);
  end if;
  for q in select * from public.gv_queue where status = 'wait' and due_at <= now() order by due_at, id limit 3 for update skip locked loop
    why := null; txt := '';
    select * into g from public.wa_groups where lead_id = q.lead_id;
    select * into s from public.gv_steps where n = q.n;
    select data into l from public.app_leads where id = q.lead_id;
    if l is null then why := 'הלקוח לא נמצא';
    elsif g.lead_id is null or g.status <> 'done' or coalesce(g.group_id, '') = '' then why := 'אין קבוצה פתוחה';
    elsif coalesce(g.mode, '') <> cfg.mode then why := 'הקבוצה נפתחה במצב ' || coalesce(g.mode, '?') || ', המערכת במצב ' || cfg.mode;
    elsif s.n is null or not s.on_ then why := 'הסרטון כובה';
    elsif q.due_at < now() - interval '48 hours' then why := 'איחור של יותר מ-48 שעות';
    elsif exists (select 1 from public.gv_queue o where o.lead_id = q.lead_id and o.n = q.n and o.status in ('sent', 'sending')) then why := 'כבר נשלח';
    elsif s.anchor = 'meet' then
      m := private.gv_meet(q.lead_id, coalesce(g.done_at, g.created_at));
      mt := nullif(m->>'at', '')::timestamptz;
      if mt is null or m->>'id' is distinct from q.meet or mt is distinct from q.meet_at then why := 'הפגישה השתנתה';
      elsif s.wait_min < 0 and mt <= now() then why := 'הפגישה כבר התחילה';
      end if;
    end if;
    if why is null then
      txt := private.aw_fill(s.body, l, jsonb_build_object('meet_at', q.meet_at),
                             jsonb_build_object('url', btrim(s.url), 'title', s.title));
      if btrim(s.url) = '' then why := 'חסר קישור לסרטון';
      elsif txt ~ '\{[a-z_]+\}' then why := 'חסר פרט בטקסט';
      end if;
    end if;
    if why is not null then
      update public.gv_queue set status = 'skipped', note = why, body = coalesce(txt, ''), done_at = now() where id = q.id;
      continue;
    end if;
    if cfg.mode = 'test' then txt := '🧪 בדיקה · סרטון ' || q.n || ' · עבור ' || coalesce(nullif(l->>'name', ''), 'לקוח') || E'\n\n' || txt; end if;
    update public.gv_queue set status = 'sending', mode = cfg.mode, body = txt, tries = tries + 1, claimed_at = now() where id = q.id;
    items := items || jsonb_build_array(jsonb_build_object('id', q.id, 'group', g.group_id, 'text', txt));
  end loop;
  return jsonb_build_object('on', true, 'mode', cfg.mode, 'items', items);
end $$;
revoke all on function public.gv_claim() from public, anon, authenticated;
grant execute on function public.gv_claim() to service_role;

create or replace function public.gv_done(p_id bigint, p_ok boolean, p_msg_id text, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.gv_queue set status = case when p_ok then 'sent' else 'failed' end, msg_id = left(p_msg_id, 190),
         note = left(coalesce(p_err, ''), 300), done_at = now()
   where id = p_id and status = 'sending';
end $$;
revoke all on function public.gv_done(bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.gv_done(bigint, boolean, text, text) to service_role;

-- ---------------------------------------------------------------- the screen (managers, 2FA). On/off: admin only.
create or replace function public.gv_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'admin', private.is_admin(),
    'on', (select c.vids_on from public.wg_config c where c.id = 1),
    'onAt', (select c.vids_at from public.wg_config c where c.id = 1),
    'onBy', (select p.full_name from public.wg_config c join public.profiles p on p.id = c.vids_by where c.id = 1),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('n', s.n, 'on', s.on_, 'anchor', s.anchor, 'wait', s.wait_min, 'hour', s.hour_,
                        'title', s.title, 'url', s.url, 'body', s.body) order by s.n) from public.gv_steps s), '[]'),
    'queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'lead', q.lead_id, 'name', coalesce(a.data->>'name', ''), 'n', q.n,
                        'due', q.due_at, 'status', q.status, 'mode', q.mode, 'note', q.note, 'done', q.done_at) order by q.due_at desc)
                       from (select * from public.gv_queue order by due_at desc limit 80) q left join public.app_leads a on a.id = q.lead_id), '[]'));
end $$;
revoke all on function public.gv_admin() from public, anon;
grant execute on function public.gv_admin() to authenticated;

-- save the list of videos (managers): [{n, on, anchor, wait, title, url, body}]; rows not in the list are removed
create or replace function public.gv_set_steps(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x jsonb; u text; ns int[] := '{}'; lid text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 12 then raise exception 'bad_steps' using errcode = '22023'; end if;
  for x in select * from jsonb_array_elements(p) loop
    u := btrim(coalesce(x->>'url', ''));
    if u <> '' and u !~ '^https://[^\s<>"]+$' then raise exception 'bad_url' using errcode = '22023'; end if;
    if (x->>'n')::int is null or (x->>'n')::int not between 1 and 12 or (x->>'n')::int = any(ns) then raise exception 'bad_n' using errcode = '22023'; end if;
    ns := ns || (x->>'n')::int;
    insert into public.gv_steps(n, on_, anchor, wait_min, hour_, title, url, body, updated_at, updated_by)
    values ((x->>'n')::int, coalesce((x->>'on')::boolean, true),
            case when x->>'anchor' = 'group' then 'group' else 'meet' end,
            least(greatest(coalesce((x->>'wait')::int, 0), -10080), 86400),
            case when nullif(x->>'hour', '') is null then null else least(greatest((x->>'hour')::int, 8), 20) end,
            left(coalesce(x->>'title', ''), 120), left(u, 300), left(coalesce(x->>'body', ''), 2000), now(), auth.uid())
    on conflict (n) do update set on_ = excluded.on_, anchor = excluded.anchor, wait_min = excluded.wait_min, hour_ = excluded.hour_, title = excluded.title,
                                  url = excluded.url, body = excluded.body, updated_at = now(), updated_by = auth.uid();
  end loop;
  delete from public.gv_steps where not (n = any(ns));
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'gv_steps', 'all', jsonb_build_object('n', to_jsonb(ns)));
  -- the times of what did not go yet follow the new settings
  for lid in select distinct q.lead_id from public.gv_queue q where q.status = 'wait' loop perform private.gv_plan(lid); end loop;
end $$;
revoke all on function public.gv_set_steps(jsonb) from public, anon;
grant execute on function public.gv_set_steps(jsonb) to authenticated;

create or replace function public.gv_set_on(p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare lid text; n int := 0;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.wg_config set vids_on = coalesce(p_on, false), vids_at = now(), vids_by = auth.uid(), updated_at = now() where id = 1;
  if coalesce(p_on, false) then
    -- groups already open get the videos that are still ahead of them (nothing from the past is sent in a batch)
    for lid in select g.lead_id from public.wa_groups g where g.status = 'done' and coalesce(g.group_id, '') <> '' loop
      n := n + private.gv_plan(lid);
    end loop;
  else
    update public.gv_queue set status = 'skipped', note = 'הסרטונים כובו', done_at = now() where status = 'wait';
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wg_config', '1', jsonb_build_object('vids_on', coalesce(p_on, false)));
  return jsonb_build_object('on', coalesce(p_on, false), 'queued', n);
end $$;
revoke all on function public.gv_set_on(boolean) from public, anon;
grant execute on function public.gv_set_on(boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
