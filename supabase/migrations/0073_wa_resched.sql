-- 0073 (Orel 2026-11-23, with a screenshot of a client writing "אצטרך לדחות את הפגישה" to the company WhatsApp):
--   "איך אני דואג שמי שמבקש לדחות בהודעה בפלאפון אנחנו נקבל את זה במערכת ונדע שצריך לדחות"
--
-- Every incoming WhatsApp message on the Bulldog number is already stored (wa_messages, 0029) and linked to the client.
-- This migration reads each incoming text and, when it asks to postpone / move / cancel AND the client has a meeting
-- that is still "נקבעה" (Fireberry status 3, or one booked here in app_meets) between an hour ago and 14 days ahead:
--   * wa_resched gets one open row for that meeting (more messages about the same meeting join the same row),
--   * the client gets a note with the message and an urgent next step "לתאם מועד חדש" (today),
--   * one phone push to the meeting's seller + coordinator, the client's seller + coordinator, and push_config.rs_to (Orel),
--   * in the app: a card at the bottom + the bell (🔔) for the same people and the managers (web/live/resched.js).
-- The request goes away by itself when the meeting is updated in Fireberry (new time or another status), or when someone
-- marks it in the app (נקבע מועד חדש / נשאר במועד / בוטלה).
-- Detection is by Hebrew phrases (free and immediate). Voice notes and pictures are not read.
-- Nothing is sent to the client and Fireberry is never written.
begin;

alter table public.push_config add column if not exists rs_to text[] not null default '{orel}';

create table if not exists public.wa_resched(
  id         bigserial primary key,
  lead       text not null,
  meet       text not null,                          -- 'fb:' || lower(Fireberry activity id) or 'app:' || app_meets.id
  start_at   timestamptz not null,                   -- the meeting time when the client asked (a new time = handled)
  seller     text,
  coord      text,
  intent     text not null check (intent in ('move', 'cancel')),
  body       text not null default '',               -- the client's words (last 3 messages about it)
  msg_ids    text[] not null default '{}',
  n          int not null default 1,
  at         timestamptz not null default now(),     -- first message
  last_at    timestamptz not null default now(),
  done_at    timestamptz,
  done_by    uuid,
  done_name  text not null default '',
  done_how   text check (done_how in ('moved', 'kept', 'cancel'))
);
create unique index if not exists wa_resched_open on public.wa_resched(meet) where done_at is null;
create index if not exists wa_resched_lead on public.wa_resched(lead);
alter table public.wa_resched enable row level security;
alter table public.wa_resched force row level security;
revoke all on public.wa_resched from public, anon, authenticated;
revoke all on sequence public.wa_resched_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------- what the client asked
-- 'cancel' / 'move' / null. Hebrew as clients write it on WhatsApp (with and without spelling mistakes), plus English.
create or replace function private.rs_intent(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare s text;
begin
  s := lower(coalesce(t, ''));
  if length(s) < 3 or length(s) > 1500 then return null; end if;
  s := regexp_replace(s, '[֑-ׇ]', '', 'g');                  -- niqqud
  s := regexp_replace(s, '[^a-z0-9א-ת]+', ' ', 'g');          -- punctuation, emoji
  s := ' ' || btrim(s) || ' ';
  if s ~ '(לבטל|ביטול|מבטל|מבטלת|מבטלים|תבטלו|בטלו|cancel)' then return 'cancel'; end if;
  if s ~ '(לדחות|לדחוות|לידחות|דחיה|דחייה|נדחה|נדחת|תדחו|להזיז|תזיזו|נזיז|להעביר את הפגישה|לשנות את (ה)?(פגישה|מועד|שעה|תאריך|יום|זמן)|לשנות מועד|לשנות שעה|מועד אחר|יום אחר|שעה אחרת|תאריך אחר|זמן אחר|פעם אחרת|לתאם מחדש|לקבוע מחדש|נקבע מחדש|נתאם מחדש|לא (אוכל|אוכלה|נוכל|אצליח|נצליח|אספיק|אגיע|נגיע|נספיק) |לא (יכול|יכולה|יכולים|מגיע|מגיעה|מגיעים|זמין|זמינה|זמינים) (להגיע|לבוא|מחר|היום|לפגישה|בשעה|ביום|בתאריך)|לא (מתאים|יתאים|מסתדר|יסתדר)( לי| לנו)? (מחר|היום|השעה|המועד|התאריך|בשעה|ביום|בתאריך|הפגישה)|(השעה|המועד|התאריך|מחר|היום) לא (מתאים|מתאימה|יתאים|מסתדר|מסתדרת|יסתדר)|נבצר|קפץ לי|צץ לי|נתקעתי|נתקענו|postpone|reschedul|another (day|time))' then
    return 'move';
  end if;
  return null;
end $$;
revoke all on function private.rs_intent(text) from public, anon, authenticated;

-- the meeting it is about: the nearest one still "נקבעה", from an hour ago up to 14 days ahead, on any card with this phone
create or replace function private.rs_meet(p_phone text) returns table(meet text, lead text, start_at timestamptz, seller text, coord text)
language sql stable security definer set search_path = '' as $$
  select x.meet, x.lead, x.start_at, x.seller, x.coord from (
    select 'fb:' || lower(m.fb_id) meet, m.lead, m.start_at, m.seller, m.coord
      from public.fb_meet_facts m join public.app_leads l on l.id = m.lead
     where private.vc_phone(l.data->>'phone') = p_phone and m.status = '3'
       and m.start_at > now() - interval '1 hour' and m.start_at < now() + interval '14 days'
    union all
    select 'app:' || a.id, a.lead_id, a.start_at, a.owner, a.coord
      from public.app_meets a join public.app_leads l on l.id = a.lead_id
     where private.vc_phone(l.data->>'phone') = p_phone and a.status = 'set'
       and a.start_at > now() - interval '1 hour' and a.start_at < now() + interval '14 days'
  ) x order by x.start_at limit 1
$$;
revoke all on function private.rs_meet(text) from public, anon, authenticated;

create or replace function private.rs_when(t timestamptz) returns text
language sql immutable set search_path = '' as $$
  select 'יום ' || (array['א''', 'ב''', 'ג''', 'ד''', 'ה''', 'ו''', 'ש'''])[extract(dow from t at time zone 'Asia/Jerusalem')::int + 1]
         || ' ' || to_char(t at time zone 'Asia/Jerusalem', 'FMDD.FMMM HH24:MI')
$$;
revoke all on function private.rs_when(timestamptz) from public, anon, authenticated;

create or replace function private.rs_name(p text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p is null then '' when p like 'x:%' then substr(p, 3)
              else coalesce((select split_part(btrim(pr.full_name), ' ', 1) from public.profiles pr where p = any(pr.app_users) and pr.active
                              order by pr.created_at limit 1), '') end
$$;
revoke all on function private.rs_name(text) from public, anon, authenticated;

-- one incoming message -> request (or joins the open one). Returns the request id, or null.
create or replace function private.rs_take(m public.wa_messages) returns bigint
language plpgsql security definer set search_path = '' as $$
declare it text; mt record; rid bigint; isnew boolean := false; l public.app_leads; nm text; who text; txt text; note jsonb; to_p text[];
begin
  if m.direction <> 'in' or coalesce(m.body, '') = '' then return null; end if;
  it := private.rs_intent(m.body);
  if it is null then return null; end if;
  select * into mt from private.rs_meet(m.client_phone);
  if not found then return null; end if;
  -- the team already changed the meeting in Fireberry after this message: handled
  if mt.meet like 'fb:%' and exists (select 1 from public.fb_meet_facts f where lower(f.fb_id) = substr(mt.meet, 4) and f.modified_at > m.at) then
    return null;
  end if;
  txt := left(btrim(regexp_replace(m.body, '\s+', ' ', 'g')), 300);
  select r.id into rid from public.wa_resched r where r.meet = mt.meet and r.done_at is null;
  if rid is not null then
    update public.wa_resched r set
      body = right(r.body || ' / ' || txt, 900), msg_ids = r.msg_ids || m.msg_id, n = r.n + 1, last_at = greatest(r.last_at, m.at),
      intent = case when it = 'cancel' then 'cancel' else r.intent end
     where r.id = rid and not (m.msg_id = any(r.msg_ids));
    return rid;
  end if;
  insert into public.wa_resched(lead, meet, start_at, seller, coord, intent, body, msg_ids, at, last_at)
  values (mt.lead, mt.meet, mt.start_at, mt.seller, mt.coord, it, txt, array[m.msg_id], m.at, m.at)
  on conflict do nothing returning id into rid;
  if rid is null then return null; end if;

  select * into l from public.app_leads x where x.id = mt.lead;
  nm := coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח');
  who := private.rs_name(mt.seller);
  -- on the card: a note with the client's words + today's next step
  begin
    note := jsonb_build_object('t', to_char(now() at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'), 'at', now(),
      'x', '📅 ביקש בוואטסאפ ' || case when it = 'cancel' then 'לבטל' else 'לדחות' end || ' את הפגישה של ' || private.rs_when(mt.start_at)
           || case when who <> '' then ' עם ' || who else '' end || ': "' || left(txt, 200) || '" (זוהה אוטומטית)');
    update public.app_leads x set data = jsonb_set(x.data || jsonb_build_object(
        'next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'ביקש לדחות את הפגישה: לתאם מועד חדש'), 'done', false, 'touch', 0.05),
        '{notes}', coalesce(case when jsonb_typeof(x.data->'notes') = 'array' then x.data->'notes' end, '[]') || jsonb_build_array(note))
     where x.id = mt.lead;
  exception when others then raise warning 'rs note: %', sqlerrm;
  end;
  -- phone push
  begin
    select array(select distinct p from unnest(array[mt.seller, mt.coord, l.rep, l.coord, nullif(l.data->>'rep', ''), nullif(l.data->>'coord', '')]
                   || (select c.rs_to from public.push_config c where c.id = 1)) p
                 where p is not null and p <> '' and p not like 'x:%') into to_p;
    insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
    values ('deal', mt.lead,
            case when it = 'cancel' then '📅 מבקש לבטל פגישה: ' else '📅 מבקש לדחות פגישה: ' end || nm,
            '"' || left(txt, 120) || '" · הפגישה ' || private.rs_when(mt.start_at) || case when who <> '' then ' עם ' || who else '' end || ' · לתאם מועד חדש',
            '/#client-' || mt.lead, to_p);
    perform private.push_fire();
  exception when others then raise warning 'rs push: %', sqlerrm;
  end;
  return rid;
end $$;
revoke all on function private.rs_take(public.wa_messages) from public, anon, authenticated;

create or replace function private.rs_on_wa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'in' and coalesce(new.body, '') <> '' and (tg_op = 'INSERT' or coalesce(old.body, '') = '') then
    begin
      perform private.rs_take(new);
    exception when others then raise warning 'rs_on_wa: %', sqlerrm;   -- never lose the message itself
    end;
  end if;
  return null;
end $$;
revoke all on function private.rs_on_wa() from public, anon, authenticated;
drop trigger if exists wa_messages_resched on public.wa_messages;
create trigger wa_messages_resched after insert or update of body on public.wa_messages
  for each row execute function private.rs_on_wa();

-- ---------------------------------------------------------------- the app
-- open requests whose meeting is still at the same time and still "נקבעה" (an update in Fireberry closes it by itself)
create or replace function private.rs_open(p_all boolean) returns table(id bigint, lead text, name text, start_at timestamptz, seller text, coord text,
  intent text, body text, n int, at timestamptz, last_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.lead, coalesce(l.data->>'name', ''), r.start_at, r.seller, r.coord, r.intent, r.body, r.n, r.at, r.last_at,
         coalesce(array[r.seller, r.coord, l.rep, l.coord] && private.my_personas(), false)
    from public.wa_resched r join public.app_leads l on l.id = r.lead
   where r.done_at is null
     and r.start_at > now() - interval '1 day'
     and case when r.meet like 'fb:%' then exists (select 1 from public.fb_meet_facts f where lower(f.fb_id) = substr(r.meet, 4)
                                                      and f.status = '3' and f.start_at = r.start_at)
              else exists (select 1 from public.app_meets a where 'app:' || a.id = r.meet and a.status = 'set' and a.start_at = r.start_at) end
     and private.can_see_lead(l.rep, l.coord, l.data)
     and (p_all or array[r.seller, r.coord, l.rep, l.coord] && private.my_personas())
$$;
revoke all on function private.rs_open(boolean) from public, anon, authenticated;

create or replace function public.resched_due() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('now', now(), 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.id, 'lead', q.lead, 'name', q.name, 'start', q.start_at, 'seller', q.seller, 'coord', q.coord, 'intent', q.intent,
      'body', q.body, 'n', q.n, 'at', q.at, 'last', q.last_at, 'mine', q.mine) order by q.at)
    from private.rs_open(private.is_manager()) q), '[]'));
end $$;
revoke all on function public.resched_due() from public, anon;
grant execute on function public.resched_due() to authenticated;

create or replace function public.resched_done(p_id bigint, p_how text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_how is null or p_how not in ('moved', 'kept', 'cancel') then raise exception 'bad_answer' using errcode = '22023'; end if;
  select * into r from private.rs_open(private.is_manager()) q where q.id = p_id;
  if not found then
    if exists (select 1 from public.wa_resched w where w.id = p_id and w.done_at is not null) then return jsonb_build_object('ok', true, 'already', true); end if;
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.wa_resched w set done_at = now(), done_by = auth.uid(), done_how = p_how,
         done_name = coalesce((select p.full_name from public.profiles p where p.id = auth.uid()), '')
   where w.id = p_id and w.done_at is null;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wa_resched', p_id::text, jsonb_build_object('lead', r.lead, 'how', p_how));
  return jsonb_build_object('ok', true, 'lead', r.lead);
end $$;
revoke all on function public.resched_done(bigint, text) from public, anon;
grant execute on function public.resched_done(bigint, text) to authenticated;

-- ---------------------------------------------------------------- the last 24 hours (the message in Orel's screenshot)
do $$ declare m public.wa_messages; begin
  for m in select * from public.wa_messages w where w.direction = 'in' and w.at > now() - interval '24 hours' order by w.at loop
    begin perform private.rs_take(m); exception when others then raise warning 'rs backfill: %', sqlerrm; end;
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
