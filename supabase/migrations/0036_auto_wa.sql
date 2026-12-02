-- 0036 (Orel 2026-11-18): real client automations from the Bulldog WhatsApp number, ready "at the push of a button".
-- Plan: Claude Doc "מפת האוטומציות של מיי סייד" (A1-A48). This migration is the engine + the flows of waves 1-3.
--
-- Nothing is sent after this migration. Everything starts OFF:
--   auto_config.mode : off    -> nothing is enrolled or sent (default)
--                      shadow -> flows run and the queue fills, but nothing is sent: each message is marked 'shadow'
--                      test   -> every message goes ONLY to auto_config.test_phone (Orel), with a "בדיקה" header
--                      live   -> messages go to the clients
--   every flow has its own on/off switch (all OFF), every step can be edited or switched off.
-- Only an admin changes the mode; managers switch flows and edit texts. 2FA for everything.
--
-- Safety rules (plan section "עקרונות הזהב"):
--   one sending queue; a run stops by itself when the client answers / a meeting is booked / the stage moves / a person
--   writes to the client; quiet hours (Sun-Thu 08:30-21:00, Fri 08:30-13:00, Sat and listed holidays closed);
--   "הסר" = opt-out forever; daily cap + per-minute pace; the same text never goes twice to the same phone in 7 days;
--   a message that is more than 48 hours late is dropped, not sent; events older than 2 hours never enroll
--   (so the 5-minute Fireberry sync or a re-sync can't wake up old leads).
--
-- Triggers (all inside the database, so it works the same for Fireberry-synced and in-app changes):
--   app_leads insert (FB lead, stage new, created < 2h)      -> newlead (A1 opener, A3 "no call after 15 min" alert)
--   vc_calls insert (outgoing, not answered, rang >= 20 s)    -> noans (A7 + A9 value + A10 close-the-file)
--   fb_meet_facts insert (new meeting)                        -> booked (A16 2h-before reminder + "reply 1"), stops noans/newlead/noshow
--   fb_meet_facts status -> cancelled + reason "הבריז"        -> noshow (A18)   [rule is a setting: auto_flows.cfg]
--   fb_meet_facts status -> 10 "הגיע ולא חתם"                 -> nosign (A21 day 1/3/7 + seller tasks)
--   app_leads stage -> won                                    -> signed (A24 welcome, A25 payment, A26 documents)
--   wa_messages in                                            -> stops reply-sensitive runs + alert to the owner (A11)
-- The sender is the Edge Function auto-wa (cron every minute, x-sync-secret = vault 'aw_cron_secret').
begin;

-- ---------------------------------------------------------------- config
create table if not exists public.auto_config(
  id          int primary key default 1 check (id = 1),
  mode        text not null default 'off' check (mode in ('off', 'shadow', 'test', 'live')),
  test_phone  text,                                   -- private.vc_phone() form; required for test mode
  daily_cap   int  not null default 150 check (daily_cap between 0 and 2000),
  per_run     int  not null default 6   check (per_run between 1 and 30),   -- messages per minute (Bulldog = WhatsApp Web: go slow)
  holidays    date[] not null default '{}',
  ignore_hours boolean not null default false,        -- local tests only; no function changes it
  vars        jsonb not null default '{}',            -- pay_link, bit_link, review_link, ref_base, address, waze, q_link
  mode_at     timestamptz,
  mode_by     uuid,
  updated_at  timestamptz not null default now()
);
insert into public.auto_config(id, vars) values (1, jsonb_build_object(
  'address', 'דוד סחרוב 3, ראשון לציון, קומה 7', 'waze', 'https://waze.com/ul?q=%D7%93%D7%95%D7%93%20%D7%A1%D7%97%D7%A8%D7%95%D7%91%203%20%D7%A8%D7%90%D7%A9%D7%95%D7%9F%20%D7%9C%D7%A6%D7%99%D7%95%D7%9F',
  'pay_link', '', 'bit_link', '', 'review_link', '', 'ref_base', '', 'q_link', ''))
on conflict do nothing;

create table if not exists public.auto_flows(
  id        text primary key check (id ~ '^[a-z0-9_]{2,30}$'),
  code      text not null,                 -- plan number(s), e.g. 'A7 A9 A10'
  name      text not null,
  wave      int  not null,
  sort      int  not null default 0,
  trig      text not null,                 -- when it starts (Hebrew, shown on the screen)
  stops     text not null,                 -- when it stops (Hebrew)
  on_       boolean not null default false,
  stop_on_reply boolean not null default true,
  stages    text[],                        -- the run continues only while the lead is in one of these stages (null = any)
  cfg       jsonb not null default '{}',
  updated_at timestamptz not null default now(), updated_by uuid
);

create table if not exists public.auto_steps(
  flow      text not null references public.auto_flows(id) on delete cascade,
  n         int  not null,
  ch        text not null check (ch in ('wa', 'alert', 'task')),   -- wa = client message; alert/task = to the team (bell)
  wait_min  int  not null,                 -- minutes after the start (or after/before the meeting when anchor = 'meet')
  anchor    text not null default 'start' check (anchor in ('start', 'meet')),
  cond      text not null default '' check (cond in ('', 'no_call', 'no_confirm')),
  body      text not null check (length(body) between 1 and 1500),
  on_       boolean not null default true,
  primary key (flow, n)
);

create table if not exists public.auto_runs(
  id         bigserial primary key,
  flow       text not null references public.auto_flows(id),
  lead_id    text not null,
  phone      text not null,
  ctx        jsonb not null default '{}',
  mode       text not null,                -- mode when it started
  started_at timestamptz not null default now(),
  stopped_at timestamptz,
  stop_reason text
);
create index if not exists auto_runs_lead on public.auto_runs(lead_id, flow, started_at desc);
create index if not exists auto_runs_phone on public.auto_runs(phone) where stopped_at is null;

create table if not exists public.auto_queue(
  id        bigserial primary key,
  run_id    bigint not null references public.auto_runs(id),
  flow      text not null,
  n         int  not null,
  ch        text not null,
  lead_id   text not null,
  phone     text not null,
  due_at    timestamptz not null,
  status    text not null default 'wait' check (status in ('wait', 'sending', 'sent', 'test', 'shadow', 'skipped', 'failed')),
  body      text not null default '',      -- the text as it went out (filled when claimed)
  note      text not null default '',      -- why skipped / error
  msg_id    text,
  done_at   timestamptz,
  tries     int not null default 0,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists auto_queue_due on public.auto_queue(due_at) where status = 'wait';
create index if not exists auto_queue_done on public.auto_queue(done_at desc);
create index if not exists auto_queue_run on public.auto_queue(run_id);

create table if not exists public.auto_optout(phone text primary key, at timestamptz not null default now(), src text not null default '');

create table if not exists public.auto_alerts(
  id        bigserial primary key,
  at        timestamptz not null default now(),
  personas  text[] not null,               -- app personas who get it (managers always see all)
  lead_id   text,
  kind      text not null default 'alert',
  body      text not null
);
create index if not exists auto_alerts_at on public.auto_alerts(at desc);

do $$ declare t text; begin
  foreach t in array array['auto_config', 'auto_flows', 'auto_steps', 'auto_runs', 'auto_queue', 'auto_optout', 'auto_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.auto_runs_id_seq, public.auto_queue_id_seq, public.auto_alerts_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------- flows (all OFF) and their texts
insert into public.auto_flows(id, code, name, wave, sort, trig, stops, stop_on_reply, stages, cfg) values
 ('newlead', 'A1 A3',      'ליד חדש: הודעת פתיחה ושיחה תוך 15 דקות', 1, 10,
  'ליד חדש נכנס מ-Fireberry (נבדק כל 5 דקות)', 'הלקוח עונה, מישהו מהצוות כותב לו, או שהסטטוס זז מ"חדש"', true, '{new,noanswer}', '{}'),
 ('noans',   'A7 A9 A10',  'אין מענה: "ניסיתי להשיג אותך" ורצף חזרה', 1, 20,
  'שיחה יוצאת שלא נענתה (צלצל 20 שניות לפחות)', 'הלקוח עונה בטלפון או בווטסאפ, נקבעת פגישה, או שהסטטוס זז', true, '{new,noanswer,follow}', '{"min_ring":20}'),
 ('noshow',  'A18',        'לא הגיע לפגישה', 1, 30,
  'פגישה סומנה "בוטלה" עם סיבה "הבריז"', 'הלקוח עונה או שנקבעת פגישה חדשה', true, null, '{"statuses":["2"],"reasons":["1"]}'),
 ('booked',  'A16',        'תזכורת שעתיים לפני פגישה ואישור הגעה', 2, 40,
  'נקבעה פגישה חדשה ב-Fireberry', 'הפגישה בוטלה או שעברה', false, null, '{}'),
 ('nosign',  'A21',        'הגיע ולא חתם: רצף ימים 1, 3, 7', 2, 50,
  'פגישה סומנה "הגיע ולא חתם"', 'הלקוח עונה, חותם, או שהסטטוס זז ל"לא רלוונטי"', true, null, '{"statuses":["10"]}'),
 ('signed',  'A24 A25 A26','נחתם ליווי: ברוכים הבאים, תשלום ומסמכים', 3, 60,
  'הלקוח עבר ל"נחתם ליווי"', 'רק אם הלקוח ירד מליווי', false, '{won}', '{}')
on conflict (id) do nothing;

insert into public.auto_steps(flow, n, ch, wait_min, anchor, cond, body) values
 ('newlead', 1, 'wa',    0,  'start', '',        'היי {first}, כאן {coord} מ-My Side 👋 ראיתי שהשארת פרטים לגבי השקעה בנדל"ן. אני אתקשר אליך בדקות הקרובות, ואם נוח לך יותר אפשר גם לכתוב לי כאן.'),
 ('newlead', 2, 'alert', 15, 'start', 'no_call', 'ליד חדש {name} עדיין לא קיבל שיחה (15 דקות)'),
 ('noans',   1, 'wa',    2,  'start', '',        'היי {first}, כאן {coord} מ-My Side. ניסיתי להשיג אותך עכשיו. מתי נוח לך שאחזור אליך? אפשר פשוט לענות כאן 🙂'),
 ('noans',   2, 'wa',    4320,  'start', '',     'היי {first}, רציתי לשתף: החודש ליווינו משקיעים עם הון עצמי דומה לשלך לעסקאות עם תשואה יפה. אם זה עדיין רלוונטי, אשמח לשיחה של 10 דקות.'),
 ('noans',   3, 'task',  10080, 'start', '',     'ניסיון שיחה אחרון ל{name}, רצוי מנציג אחר'),
 ('noans',   4, 'wa',    20160, 'start', '',     '{first}, לא רוצה להטריד 🙂 לסגור את הפנייה, או לחזור אליך בהמשך? מספיק לענות "כן" ונחזור אליך.'),
 ('noshow',  1, 'wa',    30, 'start', '',        'היי {first}, פספסנו אותך היום. הכול בסדר? אשמח לקבוע מועד חדש שנוח לך.'),
 ('noshow',  2, 'task',  1440, 'start', '',      'שיחה לקביעה מחדש: {name} לא הגיע לפגישה'),
 ('booked',  1, 'wa',    -120, 'meet', '',       'היי {first}, נתראה היום ב-{meet_time} 🙂 {address}\nניווט: {waze}\nנשמח אם תאשר/י הגעה בתשובה "1".'),
 ('booked',  2, 'alert', -60, 'meet', 'no_confirm', '{name} לא אישר הגעה לפגישה של {meet_time}. כדאי להתקשר'),
 ('nosign',  1, 'wa',    1440, 'start', '',      'היי {first}, תודה שהגעת אלינו אתמול. אם עלו שאלות אחרי הפגישה, אני כאן, גם בכתב.'),
 ('nosign',  2, 'task',  1440, 'start', '',      'פולואפ אחרי פגישה: {name} הגיע ולא חתם'),
 ('nosign',  3, 'wa',    4320, 'start', '',      '{first}, הרבה משקיעים מתלבטים בדיוק בשלב הזה. אם תרצה, נעשה שיחה קצרה ונעבור יחד על המספרים שלך.'),
 ('nosign',  4, 'task',  10080, 'start', '',     'שיחה אחרונה לפני סגירה: {name} (שבוע אחרי הפגישה)'),
 ('signed',  1, 'wa',    0,  'start', '',        '{first}, ברוך הבא ל-My Side! 🎉 שמחים שבחרת בנו. השלבים הבאים: תכנית כלכלית, סיור, מאץ'' לעסקה, חוזה ומפתח. {rep} מלווה אותך ויחזור אליך עם הצעד הראשון.'),
 ('signed',  2, 'wa',    5,  'start', '',        'לפתיחת התיק: דמי פתיחה 5,770 ש"ח + מע"מ בקישור מאובטח: {pay_link}'),
 ('signed',  3, 'wa',    10, 'start', '',        'כדי שנתקדם מהר, נשמח לקבל כאן: צילום ת"ז, 3 תלושי שכר אחרונים, אישור על ההון העצמי ודוח נתוני אשראי מבנק ישראל.'),
 ('signed',  4, 'wa',    4320, 'start', '',      'היי {first}, רק מזכיר: אם עוד לא שלחת את המסמכים, אפשר לשלוח כאן ונתקדם.')
on conflict do nothing;

-- ---------------------------------------------------------------- helpers
create or replace function private.aw_phone(p text) returns text
language sql immutable set search_path = '' as $$ select private.vc_phone(p) $$;

create or replace function private.aw_name_of(persona text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select split_part(btrim(p.full_name), ' ', 1) from public.profiles p
                    where persona is not null and persona = any(p.app_users) and p.active and coalesce(btrim(p.full_name), '') <> ''
                    order by p.created_at limit 1), 'הצוות')
$$;

-- is this moment inside the sending window (Israel time)?
create or replace function private.aw_open(t timestamptz, hol date[]) returns boolean
language plpgsql stable set search_path = '' as $$
declare l timestamp := t at time zone 'Asia/Jerusalem'; dow int := extract(dow from l); m int := extract(hour from l) * 60 + extract(minute from l);
begin
  if l::date = any(coalesce(hol, '{}')) then return false; end if;
  if dow = 6 then return false; end if;                         -- Saturday
  if dow = 5 then return m >= 510 and m < 780; end if;          -- Friday 08:30-13:00
  return m >= 510 and m < 1260;                                 -- Sun-Thu 08:30-21:00
end $$;

create or replace function private.aw_fill(t text, l jsonb, ctx jsonb, vars jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; k text; out text := t; nm text := btrim(coalesce(l->>'name', '')); mt timestamptz := nullif(ctx->>'meet_at', '')::timestamptz;
begin
  v := coalesce(vars, '{}') || jsonb_build_object(
    'first', coalesce(nullif(split_part(nm, ' ', 1), ''), ''), 'name', nm,
    'coord', private.aw_name_of(l->>'coord'), 'rep', private.aw_name_of(coalesce(l->>'rep', l->>'coord')),
    'meet_time', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'HH24:MI'), ''),
    'meet_day', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''));
  for k in select jsonb_object_keys(v) loop
    out := replace(out, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return out;
end $$;

-- start a flow for a lead (called by the triggers; never by users)
create or replace function private.aw_enroll(p_flow text, p_lead text, p_ctx jsonb, p_at timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_config; f public.auto_flows; l jsonb; ph text; rid bigint; s record; due timestamptz; mt timestamptz;
begin
  select * into cfg from public.auto_config where id = 1;
  if cfg.mode is null or cfg.mode = 'off' then return null; end if;
  select * into f from public.auto_flows where id = p_flow;
  if not found or not f.on_ then return null; end if;
  if p_at is null or p_at < now() - interval '2 hours' or p_at > now() + interval '1 day' then return null; end if;
  select data into l from public.app_leads where id = p_lead;
  if l is null or coalesce(l->>'waDupOf', '') <> '' then return null; end if;
  ph := private.aw_phone(l->>'phone');
  if ph is null or length(ph) < 8 then return null; end if;
  if exists (select 1 from public.auto_optout o where o.phone = ph) then return null; end if;
  if f.stages is not null and not (coalesce(l->>'stage', '') = any(f.stages)) then return null; end if;
  -- once per lead per flow in 30 days (a meeting reminder: once per meeting)
  if exists (select 1 from public.auto_runs r where r.flow = p_flow and r.lead_id = p_lead
             and (r.started_at > now() - interval '30 days' and (p_flow <> 'booked' or r.ctx->>'meet' = p_ctx->>'meet'))) then
    return null;
  end if;
  insert into public.auto_runs(flow, lead_id, phone, ctx, mode) values (p_flow, p_lead, ph, coalesce(p_ctx, '{}'), cfg.mode) returning id into rid;
  mt := nullif(p_ctx->>'meet_at', '')::timestamptz;
  for s in select * from public.auto_steps st where st.flow = p_flow and st.on_ order by st.n loop
    if s.anchor = 'meet' then
      if mt is null then continue; end if;
      due := mt + make_interval(mins => s.wait_min);
      if due < now() then continue; end if;                    -- that reminder time has already passed
    else
      due := now() + make_interval(mins => s.wait_min);
    end if;
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at) values (rid, p_flow, s.n, s.ch, p_lead, ph, due);
  end loop;
  return rid;
end $$;

create or replace function private.aw_stop(p_lead text, p_phone text, p_flows text[], p_reply_only boolean, p_why text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with r as (
    update public.auto_runs r set stopped_at = now(), stop_reason = left(p_why, 200)
     where r.stopped_at is null
       and ((p_lead is not null and r.lead_id = p_lead) or (p_phone is not null and r.phone = p_phone))
       and (p_flows is null or r.flow = any(p_flows))
       and (not p_reply_only or exists (select 1 from public.auto_flows f where f.id = r.flow and f.stop_on_reply))
    returning r.id)
  update public.auto_queue q set status = 'skipped', note = left('נעצר: ' || p_why, 200), done_at = now()
    from r where q.run_id = r.id and q.status = 'wait';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- triggers
create or replace function private.aw_on_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare st text := coalesce(new.data->>'stage', ''); ost text; t timestamptz;
begin
  if not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  if tg_op = 'INSERT' then
    if new.id like 'FB-%' and st = 'new' then
      t := coalesce(private.fb_ts(new.data->'fb'->>'createdAt'), private.fb_ts(new.data->>'createdAt'));
      perform private.aw_enroll('newlead', new.id, '{}', t);
    end if;
    return null;
  end if;
  ost := coalesce(old.data->>'stage', '');
  if st = ost then return null; end if;
  if st not in ('new', 'noanswer') then perform private.aw_stop(new.id, null, '{newlead}', false, 'הסטטוס השתנה'); end if;
  if st not in ('new', 'noanswer', 'follow') then perform private.aw_stop(new.id, null, '{noans}', false, 'הסטטוס השתנה'); end if;
  if st in ('lost', 'invalid', 'lostmeet') then perform private.aw_stop(new.id, null, null, false, 'לא רלוונטי'); end if;
  if st = 'won' then
    perform private.aw_stop(new.id, null, '{newlead,noans,noshow,nosign}', false, 'נחתם ליווי');
    -- the stage just moved (now); a signing date older than 7 days means an old client re-synced: don't welcome again
    t := private.fb_ts(new.data->'fb'->>'signedAt');
    if t is null or t > now() - interval '7 days' then perform private.aw_enroll('signed', new.id, '{}', now()); end if;
  end if;
  return null;
end $$;
drop trigger if exists app_leads_auto on public.app_leads;
create trigger app_leads_auto after insert or update of data on public.app_leads for each row execute function private.aw_on_lead();

create or replace function private.aw_on_call() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ring int := coalesce((select (f.cfg->>'min_ring')::int from public.auto_flows f where f.id = 'noans'), 20);
begin
  if new.lead_id is null or not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  if new.answered then
    perform private.aw_stop(new.lead_id, null, '{noans}', false, 'הלקוח ענה לשיחה');
  elsif new.direction = 'out' and new.ring_time >= ring then
    perform private.aw_enroll('noans', new.lead_id, '{}', new.at);
  end if;
  return null;
end $$;
drop trigger if exists vc_calls_auto on public.vc_calls;
create trigger vc_calls_auto after insert on public.vc_calls for each row execute function private.aw_on_call();

create or replace function private.aw_on_meet() returns trigger
language plpgsql security definer set search_path = '' as $$
declare f jsonb;
begin
  if not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  if tg_op = 'INSERT' then
    perform private.aw_stop(new.lead, null, '{newlead,noans,noshow}', false, 'נקבעה פגישה');
    if new.start_at > now() then
      perform private.aw_enroll('booked', new.lead, jsonb_build_object('meet', new.fb_id, 'meet_at', new.start_at), coalesce(new.created_at, now()));
    end if;
    return null;
  end if;
  if new.status is not distinct from old.status and new.start_at is not distinct from old.start_at then return null; end if;
  if new.start_at is distinct from old.start_at or new.status in ('2', '11') then        -- moved or cancelled: old reminders go
    update public.auto_queue q set status = 'skipped', note = 'הפגישה השתנתה', done_at = now()
      from public.auto_runs r where r.id = q.run_id and r.flow = 'booked' and r.ctx->>'meet' = new.fb_id and q.status = 'wait';
    update public.auto_runs r set stopped_at = now(), stop_reason = 'הפגישה השתנתה' where r.flow = 'booked' and r.ctx->>'meet' = new.fb_id and r.stopped_at is null;
  end if;
  if new.status is distinct from old.status then
    select cfg into f from public.auto_flows where id = 'noshow';
    if new.status = any(array(select jsonb_array_elements_text(coalesce(f->'statuses', '[]'))))
       and (jsonb_array_length(coalesce(f->'reasons', '[]')) = 0 or coalesce(new.reason_cancel, '') = any(array(select jsonb_array_elements_text(f->'reasons')))) then
      perform private.aw_enroll('noshow', new.lead, jsonb_build_object('meet', new.fb_id), coalesce(new.modified_at, now()));
    end if;
    select cfg into f from public.auto_flows where id = 'nosign';
    if new.status = any(array(select jsonb_array_elements_text(coalesce(f->'statuses', '[]')))) then
      perform private.aw_enroll('nosign', new.lead, jsonb_build_object('meet', new.fb_id), coalesce(new.modified_at, now()));
    end if;
    if new.status = '9' then perform private.aw_stop(new.lead, null, '{nosign,noshow}', false, 'הגיע וחתם'); end if;
  end if;
  return null;
end $$;
drop trigger if exists fb_meet_auto on public.fb_meet_facts;
create trigger fb_meet_auto after insert or update on public.fb_meet_facts for each row execute function private.aw_on_meet();

-- the client wrote (or a person on the team wrote to the client)
create or replace function private.aw_on_wa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; b text := lower(btrim(coalesce(new.body, '')));
begin
  if new.direction = 'in' then
    if b ~ '^(הסר|הסירו|תסירו|הסרה|להסיר|stop|unsubscribe)[.! ]*$' then
      insert into public.auto_optout(phone, src) values (new.client_phone, 'wa') on conflict do nothing;
      perform private.aw_stop(null, new.client_phone, null, false, 'הלקוח ביקש הסרה');
      return null;
    end if;
    -- "1" = confirms the meeting
    if b ~ '^(1|אישור|מאשר|מאשרת|מגיע|מגיעה)[.! ]*$' then
      update public.auto_runs set ctx = ctx || '{"confirmed":true}' where phone = new.client_phone and flow = 'booked' and stopped_at is null;
    end if;
    -- tell the owner of every live run (A11), then stop the reply-sensitive runs
    for r in select distinct on (ru.lead_id) ru.lead_id, l.data->>'coord' coord, l.data->>'rep' rep, l.data->>'name' nm
               from public.auto_runs ru join public.app_leads l on l.id = ru.lead_id
              where ru.phone = new.client_phone and ru.stopped_at is null
                and exists (select 1 from public.auto_flows f where f.id = ru.flow and f.stop_on_reply) loop
      insert into public.auto_alerts(personas, lead_id, kind, body)
      values (array_remove(array[r.coord, r.rep], null), r.lead_id, 'reply', coalesce(nullif(r.nm, ''), 'לקוח') || ' ענה בווטסאפ: ' || left(coalesce(new.body, ''), 120));
    end loop;
    perform private.aw_stop(null, new.client_phone, null, true, 'הלקוח ענה');
  elsif new.direction = 'out' and (new.sent_by is not null or (new.agent <> '' and new.agent not like 'My Side%')) then
    perform private.aw_stop(null, new.client_phone, '{newlead,noans}', false, 'נציג כתב ללקוח');
  end if;
  return null;
end $$;
drop trigger if exists wa_messages_auto on public.wa_messages;
create trigger wa_messages_auto after insert on public.wa_messages for each row execute function private.aw_on_wa();

-- ---------------------------------------------------------------- the sender's side (service role only)
-- auto_claim: picks what is due now, re-checks every rule, renders the text. Shadow / alerts / tasks / skips are finished
-- here; real WhatsApp rows come back as 'sending' for the Edge Function, which reports with auto_done.
create or replace function public.auto_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_config; q record; l jsonb; ru public.auto_runs; st public.auto_steps; f public.auto_flows; txt text; why text;
        sent_today int; n_out int := 0; res jsonb := '[]'; to_ph text;
begin
  select * into cfg from public.auto_config where id = 1;
  if cfg.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', res); end if;
  -- a send that never reported back (function crashed) is not retried blindly
  update public.auto_queue set status = 'failed', note = 'לא התקבל אישור שליחה', done_at = now()
   where status = 'sending' and claimed_at < now() - interval '15 minutes';
  if not cfg.ignore_hours and not private.aw_open(now(), cfg.holidays) then return jsonb_build_object('mode', cfg.mode, 'closed', true, 'items', res); end if;
  select count(*) into sent_today from public.auto_queue
   where ch = 'wa' and status in ('sent', 'test', 'sending') and done_at >= date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem';
  for q in select * from public.auto_queue where status = 'wait' and due_at <= now() order by due_at, id limit 60 for update skip locked loop
    why := null;
    select * into ru from public.auto_runs where id = q.run_id;
    select * into f from public.auto_flows where id = q.flow;
    select * into st from public.auto_steps where flow = q.flow and n = q.n;
    select data into l from public.app_leads where id = q.lead_id;
    if ru.stopped_at is not null then why := 'הרצף נעצר';
    elsif not f.on_ then why := 'האוטומציה כובתה';
    elsif st.flow is null or not st.on_ then why := 'השלב כובה';
    elsif l is null then why := 'הליד לא נמצא';
    elsif q.due_at < now() - interval '48 hours' then why := 'איחור של יותר מ-48 שעות';
    elsif f.stages is not null and not (coalesce(l->>'stage', '') = any(f.stages)) then why := 'הסטטוס כבר לא מתאים';
    elsif q.ch = 'wa' and exists (select 1 from public.auto_optout o where o.phone = q.phone) then why := 'הלקוח ביקש הסרה';
    elsif st.cond = 'no_call' and exists (select 1 from public.vc_calls c where c.lead_id = q.lead_id and c.at >= ru.started_at - interval '10 minutes') then why := 'כבר הייתה שיחה';
    elsif st.cond = 'no_confirm' and coalesce((ru.ctx->>'confirmed')::boolean, false) then why := 'הלקוח אישר הגעה';
    end if;
    if why is null then
      txt := private.aw_fill(st.body, l, ru.ctx, cfg.vars);
      if txt ~ '\{[a-z_]+\}' or txt ~ ':\s*$' then why := 'חסר קישור או פרט בהגדרות'; end if;
    end if;
    if why is null and q.ch = 'wa' and exists (select 1 from public.wa_messages m where m.client_phone = q.phone and m.direction = 'out'
                                                and m.body = txt and m.at > now() - interval '7 days') then
      why := 'אותה הודעה כבר נשלחה ב-7 הימים האחרונים';
    end if;
    if why is not null then
      update public.auto_queue set status = 'skipped', note = why, done_at = now(), body = coalesce(txt, '') where id = q.id;
      continue;
    end if;
    if q.ch in ('alert', 'task') then
      if cfg.mode <> 'shadow' then
        insert into public.auto_alerts(personas, lead_id, kind, body)
        values (array_remove(array[l->>'coord', l->>'rep'], null), q.lead_id, q.ch, txt);
      end if;
      update public.auto_queue set status = case when cfg.mode = 'shadow' then 'shadow' else 'sent' end, body = txt, done_at = now() where id = q.id;
      continue;
    end if;
    if cfg.mode = 'shadow' then
      update public.auto_queue set status = 'shadow', body = txt, done_at = now() where id = q.id;
      continue;
    end if;
    if sent_today + n_out >= cfg.daily_cap or n_out >= cfg.per_run then continue; end if;   -- waits for the next minute / day
    to_ph := case when cfg.mode = 'test' then cfg.test_phone else q.phone end;
    if to_ph is null then continue; end if;
    if cfg.mode = 'test' then txt := '🧪 בדיקה · ' || f.name || ' · עבור ' || coalesce(nullif(l->>'name', ''), 'לקוח') || E'\n\n' || txt; end if;
    update public.auto_queue set status = 'sending', body = txt, tries = tries + 1, claimed_at = now() where id = q.id;
    n_out := n_out + 1;
    res := res || jsonb_build_object('id', q.id, 'phone', '+972' || to_ph, 'text', txt, 'mode', cfg.mode);
  end loop;
  return jsonb_build_object('mode', cfg.mode, 'items', res);
end $$;
revoke all on function public.auto_claim() from public, anon, authenticated;
grant execute on function public.auto_claim() to service_role;

create or replace function public.auto_done(p_id bigint, p_ok boolean, p_msg_id text, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.auto_queue; m text;
begin
  select * into q from public.auto_queue where id = p_id and status = 'sending' for update;
  if not found then return; end if;
  m := (select mode from public.auto_config where id = 1);
  if not p_ok then
    update public.auto_queue set status = 'failed', note = left(coalesce(p_err, 'שגיאה'), 200), done_at = now() where id = p_id;
    return;
  end if;
  update public.auto_queue set status = case when q.body like '🧪 בדיקה%' then 'test' else 'sent' end, msg_id = left(p_msg_id, 190), done_at = now() where id = p_id;
  if q.body not like '🧪 בדיקה%' then   -- a real client message goes into the card's WhatsApp log (merged with Bulldog's webhook copy)
    -- Bulldog's webhook was faster: name the row it made instead of adding a second one
    update public.wa_messages m set agent = 'My Side · אוטומציה', lead_id = coalesce(m.lead_id, q.lead_id)
     where m.msg_id = (select x.msg_id from public.wa_messages x where x.client_phone = q.phone and x.direction = 'out' and x.body = left(q.body, 8000)
                         and x.sent_by is null and x.agent = '' and x.created_at > now() - interval '10 minutes' order by x.created_at limit 1);
    if found then return; end if;
    insert into public.wa_messages(msg_id, at, direction, client_phone, body, agent, status, lead_id)
    values ('api:auto:' || p_id, now(), 'out', q.phone, left(q.body, 8000), 'My Side · אוטומציה', 'sent', q.lead_id)
    on conflict (msg_id) do nothing;
  end if;
end $$;
revoke all on function public.auto_done(bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.auto_done(bigint, boolean, text, text) to service_role;

-- the Bulldog webhook copy of an automation message: don't let it count as "a person wrote" (agent is empty there),
-- and merge it into our row like 0032 does (the merge trigger only looks at 'api:%' rows, which ours are)

-- cron secret (same pattern as ca_cron_secret)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'aw_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'aw_cron_secret', 'auto-wa schedule');
  end if;
end $$;
create or replace function public.aw_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'aw_cron_secret'), false)
$$;
revoke all on function public.aw_check_cron(text) from public, anon, authenticated;
grant execute on function public.aw_check_cron(text) to service_role;

-- ---------------------------------------------------------------- the screen (managers, 2FA)
create or replace function public.auto_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'admin', private.is_admin(),
    'cfg', (select jsonb_build_object('mode', c.mode, 'testPhone', coalesce('0' || c.test_phone, ''), 'cap', c.daily_cap, 'perRun', c.per_run,
                    'vars', c.vars, 'holidays', c.holidays, 'modeAt', c.mode_at,
                    'modeBy', (select p.full_name from public.profiles p where p.id = c.mode_by),
                    'open', private.aw_open(now(), c.holidays)) from public.auto_config c where c.id = 1),
    'flows', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'name', f.name, 'wave', f.wave, 'trig', f.trig, 'stops', f.stops,
                    'on', f.on_, 'cfg', f.cfg,
                    'steps', (select jsonb_agg(jsonb_build_object('n', s.n, 'ch', s.ch, 'wait', s.wait_min, 'anchor', s.anchor, 'cond', s.cond, 'body', s.body, 'on', s.on_) order by s.n)
                                from public.auto_steps s where s.flow = f.id),
                    'stats', (select jsonb_build_object(
                                'runs', count(distinct r.id),
                                'sent', count(q.id) filter (where q.status = 'sent' and q.ch = 'wa'),
                                'shadow', count(q.id) filter (where q.status = 'shadow'),
                                'test', count(q.id) filter (where q.status = 'test'),
                                'replied', count(distinct r.id) filter (where r.stop_reason = 'הלקוח ענה'),
                                'waiting', count(q.id) filter (where q.status = 'wait'))
                                from public.auto_runs r left join public.auto_queue q on q.run_id = r.id
                               where r.flow = f.id and r.started_at > now() - interval '30 days'))
                    order by f.wave, f.sort) from public.auto_flows f), '[]'),
    'queue', coalesce((select jsonb_agg(x order by x->>'due') from (
                    select jsonb_build_object('id', q.id, 'flow', q.flow, 'n', q.n, 'ch', q.ch, 'lead', q.lead_id, 'name', l.data->>'name',
                                              'due', q.due_at, 'status', q.status) x
                      from public.auto_queue q left join public.app_leads l on l.id = q.lead_id
                     where q.status = 'wait' order by q.due_at limit 60) z), '[]'),
    'done', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
                    select jsonb_build_object('id', q.id, 'flow', q.flow, 'n', q.n, 'ch', q.ch, 'lead', q.lead_id, 'name', l.data->>'name',
                                              'at', q.done_at, 'status', q.status, 'note', q.note, 'body', left(q.body, 400)) x
                      from public.auto_queue q left join public.app_leads l on l.id = q.lead_id
                     where q.done_at is not null order by q.done_at desc limit 80) z), '[]'),
    'today', (select jsonb_build_object('sent', count(*) filter (where status = 'sent' and ch = 'wa'), 'test', count(*) filter (where status = 'test'),
                                        'shadow', count(*) filter (where status = 'shadow'), 'skipped', count(*) filter (where status = 'skipped'),
                                        'failed', count(*) filter (where status = 'failed'))
                from public.auto_queue where done_at >= date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem'),
    'optouts', (select count(*) from public.auto_optout)
  ) into res;
  return res;
end $$;
revoke all on function public.auto_admin() from public, anon;
grant execute on function public.auto_admin() to authenticated;

-- mode: admin only. Test needs a phone; going to "off" also drops everything still waiting.
create or replace function public.auto_set_mode(p_mode text, p_test_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := private.vc_phone(p_test_phone); old text;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_mode not in ('off', 'shadow', 'test', 'live') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_mode = 'test' and (ph is null or length(ph) < 8) then raise exception 'test_phone' using errcode = '22023'; end if;
  select mode into old from public.auto_config where id = 1;
  update public.auto_config set mode = p_mode, test_phone = coalesce(ph, test_phone), mode_at = now(), mode_by = auth.uid(), updated_at = now() where id = 1;
  if p_mode = 'off' then
    update public.auto_runs set stopped_at = now(), stop_reason = 'המערכת כובתה' where stopped_at is null;
    update public.auto_queue set status = 'skipped', note = 'המערכת כובתה', done_at = now() where status = 'wait';
  end if;
  -- going live: what was queued in shadow/test runs is not sent to clients now (starts clean)
  if p_mode = 'live' and old <> 'live' then
    update public.auto_runs set stopped_at = now(), stop_reason = 'מעבר למצב חי' where stopped_at is null and mode <> 'live';
    update public.auto_queue q set status = 'skipped', note = 'מעבר למצב חי', done_at = now()
      from public.auto_runs r where r.id = q.run_id and r.mode <> 'live' and q.status = 'wait';
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'auto_config', '1', jsonb_build_object('mode', p_mode, 'from', old));
  return jsonb_build_object('mode', p_mode);
end $$;
revoke all on function public.auto_set_mode(text, text) from public, anon;
grant execute on function public.auto_set_mode(text, text) to authenticated;

create or replace function public.auto_set_flow(p_flow text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.auto_flows set on_ = p_on, updated_at = now(), updated_by = auth.uid() where id = p_flow;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  if not p_on then perform private.aw_stop_flow(p_flow); end if;
end $$;

create or replace function private.aw_stop_flow(p_flow text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.auto_runs set stopped_at = now(), stop_reason = 'האוטומציה כובתה' where flow = p_flow and stopped_at is null;
  update public.auto_queue set status = 'skipped', note = 'האוטומציה כובתה', done_at = now() where flow = p_flow and status = 'wait';
end $$;
revoke all on function public.auto_set_flow(text, boolean) from public, anon;
grant execute on function public.auto_set_flow(text, boolean) to authenticated;

create or replace function public.auto_set_step(p_flow text, p_n int, p_wait int, p_body text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_body is null or length(btrim(p_body)) < 1 or length(p_body) > 1500 then raise exception 'bad_body' using errcode = '22023'; end if;
  if p_wait is null or p_wait < -10080 or p_wait > 525600 then raise exception 'bad_wait' using errcode = '22023'; end if;
  update public.auto_steps set wait_min = p_wait, body = btrim(p_body), on_ = coalesce(p_on, on_) where flow = p_flow and n = p_n;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  update public.auto_flows set updated_at = now(), updated_by = auth.uid() where id = p_flow;
end $$;
revoke all on function public.auto_set_step(text, int, int, text, boolean) from public, anon;
grant execute on function public.auto_set_step(text, int, int, text, boolean) to authenticated;

-- links and details used in texts ({pay_link} ...): only these keys, https links only
create or replace function public.auto_set_vars(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text; keep jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select vars into keep from public.auto_config where id = 1;
  for k, v in select key, value from jsonb_each_text(coalesce(p, '{}')) loop
    if k not in ('pay_link', 'bit_link', 'review_link', 'ref_base', 'address', 'waze', 'q_link') then raise exception 'bad_key' using errcode = '22023'; end if;
    v := btrim(coalesce(v, ''));
    if k not in ('address') and v <> '' and v !~ '^https://[^[:space:]<>"]{3,}$' then raise exception 'bad_link' using errcode = '22023'; end if;
    if length(v) > 400 then raise exception 'too_long' using errcode = '22023'; end if;
    keep := keep || jsonb_build_object(k, v);
  end loop;
  update public.auto_config set vars = keep, updated_at = now() where id = 1;
end $$;
revoke all on function public.auto_set_vars(jsonb) from public, anon;
grant execute on function public.auto_set_vars(jsonb) to authenticated;

-- the bell: alerts for my personas (managers get all), last 24 hours
create or replace function public.auto_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[] := private.my_personas(); mgr boolean := private.is_manager(); res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'lead', a.lead_id, 'kind', a.kind, 'body', a.body) order by a.at), '[]') into res
    from (select * from public.auto_alerts a
           where a.at > greatest(coalesce(p_since, now()), now() - interval '1 day')
             and (mgr or a.personas && me)
           order by a.at limit 50) a;
  return jsonb_build_object('now', now(), 'items', res);
end $$;
revoke all on function public.auto_my_alerts(timestamptz) from public, anon;
grant execute on function public.auto_my_alerts(timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;

-- ---- Part B (Supabase only, run once after the Edge Function auto-wa is deployed; harmless while mode = off)
-- select cron.schedule('auto-wa', '* * * * *', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/auto-wa',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='aw_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 55000) $job$);
