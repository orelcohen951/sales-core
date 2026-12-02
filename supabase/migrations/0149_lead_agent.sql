-- 0149 סוכן ווטסאפ ללידים חדשים: עונה מיד, מחמם את הליד ושואל 3-4 שאלות, שאלות נפוצות רק מטקסט מאושר, מעביר לתמרה עם סיכום (בלי קישור קביעה). מתחיל כבוי.
-- (Orel 2026-11-27, agent 2 of "רק 1-2-5").
--
-- When: a lead writes to the Bulldog number (wa_messages, direction 'in'). The agent only ever ANSWERS a client who
--   just wrote, so it always stays inside WhatsApp's 24h window (free text, no template).
-- Who: a new lead (ss new / noans, or a Fireberry lead still in an early stage), or a lead that got the follow-up
--   (follow6m / revive_*) in the last 60 days. Never an active client (booked / support / finplan / supp / deal / won,
--   meeting or proposal stage, a future meeting in our calendar), never a phone in auto_optout, never once a person
--   from the team wrote in the chat in the last 24h (a human owns the chat), never after it handed the lead over.
-- What: waits la_config.debounce_sec after the client's last message (the client often sends 2-3 in a row), then the
--   Edge Function lead-agent asks Claude for ONE reply, the answers so far, a short summary and whether to hand over.
--   Answers to questions only from la_faq (live: approved rows only). Its job is to WARM the lead for Tamara's call:
--   it never books and never sends a link (Orel 2026-11-27: "לא שיקבע לבד עם קישור"); Tamara books in her call.
--   Hand-over = note with the summary in the card + bell alert + push to the coordinator.
-- Modes (la_config.mode):
--   off   = nothing is recorded, nothing runs (default).
--   draft = the agent writes a draft per message (screen "סוכן ווטסאפ" + the WhatsApp tab). Nothing is sent to the client,
--           no lead moves, no alert. 0147 (keyword "פגישה") keeps working as today.
--   live  = the reply is sent from the Bulldog number and the hand-over happens. Only from the SQL editor (Orel), never
--           from the app: update public.la_config set mode = 'live' where id = 1;  At go-live also turn 0147 off
--           (the agent replaces the keyword revive): update public.push_config set rev_on = false where id = 1;
-- Kill switch: update public.la_config set mode = 'off' where id = 1;
-- Fireberry is never touched. No task is opened (rule 2026-11-25).
begin;

create table if not exists public.la_config(
  id            int primary key default 1 check (id = 1),
  mode          text not null default 'off' check (mode in ('off', 'draft', 'live')),
  debounce_sec  int not null default 90 check (debounce_sec between 15 and 900),
  max_replies   int not null default 8 check (max_replies between 1 and 30),     -- per lead, then hand over
  daily_cap     int not null default 300 check (daily_cap between 1 and 2000),   -- AI runs per Israel day
  bot_agents    text[] not null default array['סוכן My Side', 'My Side', 'API', 'api', 'Make', 'Fireberry', 'bot'],  -- outgoing "agent" names that are NOT a person
  questions     jsonb not null default '[
    {"k":"goal","q":"מה המטרה שלך בהשקעה? למשל דירה ראשונה להשקעה, להגדיל הון או הכנסה חודשית"},
    {"k":"experience","q":"יש לך כבר דירה או ניסיון בהשקעות נדל\"ן?"},
    {"k":"capital","q":"בערך כמה הון עצמי יש לך היום להשקעה? מספיק טווח"},
    {"k":"partner","q":"יש בן או בת זוג שיהיו שותפים להחלטה?"}]',
  questions_ok  boolean not null default false,      -- Orel approved the questions (shown on the screen; live needs it)
  updated_at    timestamptz not null default now()
);
insert into public.la_config(id) values (1) on conflict do nothing;

create table if not exists public.la_faq(
  id          serial primary key,
  sort        int not null default 0,
  q           text not null check (length(q) between 2 and 300),
  a           text not null check (length(a) between 2 and 1500),
  on_         boolean not null default true,
  approved    boolean not null default false,        -- live uses approved rows only; set by an admin (Orel)
  approved_at timestamptz,
  approved_by uuid,
  updated_at  timestamptz not null default now()
);

-- per lead: what the agent knows and whether it is still talking
create table if not exists public.la_state(
  lead_id    text primary key,
  phone      text not null,
  status     text not null default 'active' check (status in ('active', 'handed', 'human', 'stopped')),
  answers    jsonb not null default '{}',
  summary    text not null default '',
  replies    int not null default 0,
  why        text not null default '',
  handed_at  timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.la_runs(
  id         bigserial primary key,
  lead_id    text not null,
  phone      text not null,
  kind       text not null default 'new' check (kind in ('new', 'revive')),
  mode       text not null,
  in_msg     text not null,                          -- the client's last message id
  due_at     timestamptz not null,
  status     text not null default 'wait' check (status in ('wait', 'work', 'draft', 'ready', 'sent', 'skip', 'fail')),
  skip_why   text not null default '',
  reply      text not null default '',
  intent     text not null default '',
  answers    jsonb not null default '{}',
  summary    text not null default '',
  handoff    boolean not null default false,
  needs_human boolean not null default false,
  why        text not null default '',
  faq_ids    int[] not null default '{}',
  model      text not null default '',
  tokens_in  int not null default 0,
  tokens_out int not null default 0,
  out_msg    text not null default '',
  err        text not null default '',
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists la_runs_wait on public.la_runs(due_at) where status = 'wait';
create index if not exists la_runs_lead on public.la_runs(lead_id, created_at desc);

do $$ declare t text; begin
  foreach t in array array['la_config', 'la_faq', 'la_state', 'la_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- starting FAQ: all NOT approved. Only facts that are in the project's verified notes; Orel edits/approves on the screen.
insert into public.la_faq(sort, q, a)
select * from (values
  (1, 'מה זה מיי סייד? מה אתם עושים?', 'אנחנו מלווים משקיעי נדל"ן בישראל לאורך כל הדרך: מתכנון פיננסי, דרך בחירת העסקה והספקים, ועד שהדירה אצלך. ליווינו כבר מעל 417 משקיעים.'),
  (2, 'כמה עולה הפגישה הראשונה?', 'פגישת ההיכרות הראשונה היא ללא עלות.'),
  (3, 'איפה המשרד? איפה הפגישה?', 'המשרד שלנו בדוד סחרוב 3, ראשון לציון, קומה 7. הפגישה מתקיימת במשרד.'),
  (4, 'כמה עולה הליווי?', 'זה תלוי בסוג הליווי שמתאים לך, ואת כל הפרטים עוברים בפגישה, בלי התחייבות.'),
  (5, 'באיזה אזורים אתם משקיעים?', 'ביד 2 אנחנו עובדים באזור חיפה והקריות, ויש גם פרויקטים ביד ראשונה. מה מתאים לך בונים יחד בפגישה.'),
  (6, 'מי זה אור דמרי?', 'אור דמרי, מנחה הפודקאסט השקעות לעסוקים.'),
  (7, 'כמה הון צריך כדי להתחיל?', 'זה תלוי במצב ובמטרות של כל אחד, ובדיוק את זה בודקים יחד בפגישה.')
) v(sort, q, a)
where not exists (select 1 from public.la_faq);

-- the outgoing name the agent's own messages carry (wa_record_sent agent), so they are never taken for a person
create or replace function private.la_me() returns text language sql immutable set search_path = '' as $$ select 'סוכן My Side'::text $$;

-- the lead a phone belongs to (same rule as wa_ingest: the most recently updated card with that phone)
create or replace function private.la_lead_of(p_phone text, p_hint text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select l.id from public.app_leads l where l.id = p_hint and private.vc_phone(l.data->>'phone') = p_phone),
    (select l.id from public.app_leads l where private.vc_phone(l.data->>'phone') = p_phone order by l.updated_at desc limit 1))
$$;

-- may the agent talk to this lead now? returns 'new' / 'revive', or the reason it may not ('skip:...')
create or replace function private.la_fit(p_lead text, p_phone text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb; ss text; st text; cfg public.la_config; s public.la_state;
begin
  select * into cfg from public.la_config where id = 1;
  select l.data into d from public.app_leads l where l.id = p_lead;
  if d is null or jsonb_typeof(d) <> 'object' then return 'skip:no_lead'; end if;
  if exists (select 1 from public.auto_optout o where o.phone = p_phone) then return 'skip:optout'; end if;
  select * into s from public.la_state x where x.lead_id = p_lead;
  if found and s.status <> 'active' then return 'skip:' || s.status; end if;
  if found and s.replies >= cfg.max_replies then return 'skip:max_replies'; end if;
  ss := coalesce(d->>'ss', ''); st := coalesce(d->>'stage', '');
  if ss in ('booked', 'support', 'finplan', 'supp', 'deal') or st in ('meeting', 'proposal', 'won')
     or exists (select 1 from public.app_meets am where am.lead_id = p_lead and am.status = 'set' and am.start_at > now()) then
    return 'skip:client';
  end if;
  -- a person from the team wrote in this chat in the last 24h: the chat is theirs
  if exists (select 1 from public.wa_messages m
              where m.client_phone = p_phone and m.direction = 'out' and m.at > now() - interval '24 hours'
                and (m.sent_by is not null or btrim(m.agent) <> '')
                and btrim(m.agent) <> all(cfg.bot_agents) and btrim(m.agent) <> private.la_me()) then
    return 'skip:human';
  end if;
  if ss in ('new', 'noans') or (ss = '' and st in ('', 'new', 'noanswer', 'contact', 'qualify')) then return 'new'; end if;
  if exists (select 1 from public.auto_runs ru where ru.phone = p_phone and ru.flow = 'follow6m' and ru.stopped_at is null)
     or exists (select 1 from public.auto_queue q where q.phone = p_phone and q.status = 'sent'
                   and (q.flow = 'follow6m' or q.flow like 'revive%') and q.done_at > now() - interval '60 days') then
    return 'revive';
  end if;
  return 'skip:stage';
end $$;
revoke all on function private.la_fit(text, text) from public, anon, authenticated;

-- every incoming message: open (or push back) the lead's waiting run. Never blocks the message.
create or replace function private.la_on_wa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cfg public.la_config; lid text; fit text; due timestamptz;
begin
  if new.direction <> 'in' then return null; end if;
  select * into cfg from public.la_config where id = 1;
  if not found or cfg.mode = 'off' then return null; end if;
  lid := private.la_lead_of(new.client_phone, new.lead_id);
  if lid is null then return null; end if;
  fit := private.la_fit(lid, new.client_phone);
  if fit like 'skip:%' then return null; end if;
  due := greatest(now(), new.at) + make_interval(secs => cfg.debounce_sec);
  update public.la_runs set in_msg = new.msg_id, due_at = due where lead_id = lid and status = 'wait';
  if not found then
    insert into public.la_runs(lead_id, phone, kind, mode, in_msg, due_at) values (lid, new.client_phone, fit, cfg.mode, new.msg_id, due);
  end if;
  return null;
exception when others then
  raise warning 'la_on_wa: %', sqlerrm;
  return null;
end $$;
drop trigger if exists wa_messages_zla on public.wa_messages;
create trigger wa_messages_zla after insert on public.wa_messages for each row execute function private.la_on_wa();

-- what the model gets for one lead (also used by the Edge Function's dry run on any lead)
create or replace function private.la_payload(p_lead text, p_mode text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb; ph text; cfg public.la_config; s public.la_state; coord text; convo jsonb; faq jsonb; nm text;
begin
  select * into cfg from public.la_config where id = 1;
  select l.data into d from public.app_leads l where l.id = p_lead;
  if d is null then return null; end if;
  ph := private.vc_phone(d->>'phone');
  select * into s from public.la_state x where x.lead_id = p_lead;
  coord := coalesce(nullif(d->>'coord', ''), (select c.rr_to[1] from public.push_config c where c.id = 1), 'shiran');
  nm := btrim(coalesce(d->>'name', ''));
  select coalesce(jsonb_agg(jsonb_build_object(
           'who', case when m.direction = 'in' then 'client' when btrim(m.agent) = private.la_me() then 'agent'
                       when m.sent_by is not null or (btrim(m.agent) <> '' and btrim(m.agent) <> all(cfg.bot_agents)) then 'team' else 'auto' end,
           'at', to_char(m.at at time zone 'Asia/Jerusalem', 'DD.MM HH24:MI'),
           'kind', m.kind, 'text', left(m.body, 1500)) order by m.at), '[]')
    into convo
    from (select * from public.wa_messages w where w.client_phone = ph and w.at > now() - interval '30 days'
           order by w.at desc limit 40) m;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'q', f.q, 'a', f.a, 'approved', f.approved) order by f.sort, f.id), '[]')
    into faq from public.la_faq f where f.on_ and (f.approved or p_mode <> 'live');
  return jsonb_build_object(
    'lead', p_lead, 'phone', ph, 'mode', p_mode,
    'first', case when nm ~ '^(ליד מווטסאפ|ליד|לקוח)' then '' else split_part(nm, ' ', 1) end,
    'source', coalesce(d->>'source', ''), 'goal_field', left(coalesce(d->>'goal', ''), 300),
    'coord', coord, 'coord_name', private.aw_name_of(coord),
    'now', to_char(now() at time zone 'Asia/Jerusalem', 'Dy DD.MM.YYYY HH24:MI'),
    'questions', cfg.questions, 'answers', coalesce(s.answers, '{}'), 'replies', coalesce(s.replies, 0),
    'max_replies', cfg.max_replies, 'faq', faq, 'convo', convo);
end $$;
revoke all on function private.la_payload(text, text) from public, anon, authenticated;

-- the Edge Function takes up to 5 due runs (re-checked now; the client may have booked or a person may have answered)
create or replace function public.la_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.la_config; r public.la_runs; fit text; res jsonb := '[]'; today int; last_in timestamptz;
begin
  select * into cfg from public.la_config where id = 1;
  if not found or cfg.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', res); end if;
  select count(*) into today from public.la_runs x
   where x.status in ('work', 'draft', 'ready', 'sent', 'fail') and (x.created_at at time zone 'Asia/Jerusalem')::date = (now() at time zone 'Asia/Jerusalem')::date;
  for r in select * from public.la_runs x where x.status = 'wait' and x.due_at <= now() order by x.due_at limit 5 for update skip locked loop
    fit := private.la_fit(r.lead_id, r.phone);
    select max(m.at) into last_in from public.wa_messages m where m.client_phone = r.phone and m.direction = 'in';
    if fit like 'skip:%' then
      update public.la_runs set status = 'skip', skip_why = substr(fit, 6), mode = cfg.mode, done_at = now() where id = r.id; continue;
    end if;
    if last_in is null or last_in < now() - interval '23 hours' then
      update public.la_runs set status = 'skip', skip_why = 'window', mode = cfg.mode, done_at = now() where id = r.id; continue;
    end if;
    if today >= cfg.daily_cap then
      update public.la_runs set status = 'skip', skip_why = 'daily_cap', mode = cfg.mode, done_at = now() where id = r.id; continue;
    end if;
    -- live: reply only in the sending hours of the automations (a later message is fine: it is still inside 24h)
    if cfg.mode = 'live' and coalesce(current_setting('myside.la_open', true), '') <> '1'   -- tests pin the hours open
       and not private.aw_open(now(), (select a.holidays from public.auto_config a where a.id = 1)) then continue; end if;
    update public.la_runs set status = 'work', mode = cfg.mode, kind = case when fit = 'revive' then 'revive' else 'new' end where id = r.id;
    today := today + 1;
    res := res || jsonb_build_array(private.la_payload(r.lead_id, cfg.mode) || jsonb_build_object('id', r.id, 'kind', fit));
  end loop;
  -- a run stuck in 'work' (function crashed) fails after 10 minutes
  update public.la_runs set status = 'fail', err = 'timeout', done_at = now() where status = 'work' and created_at < now() - interval '10 minutes' and due_at < now() - interval '10 minutes';
  return jsonb_build_object('mode', cfg.mode, 'items', res);
end $$;
revoke all on function public.la_claim() from public, anon, authenticated;
grant execute on function public.la_claim() to service_role;

-- the hand-over to the coordinator (live only): note with the summary, bell alert, push. A revive lead goes back to
-- the coordinator as a new lead (same as 0147, which the agent replaces at go-live).
create or replace function private.la_handoff(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.la_runs; d jsonb; p text; nm text; cnm text; at timestamptz := now(); note jsonb; patch jsonb; a jsonb; ans text := '';
        k text;
begin
  select * into r from public.la_runs where id = p_run;
  select l.data into d from public.app_leads l where l.id = r.lead_id for update;
  if d is null then return; end if;
  p := coalesce(nullif(d->>'coord', ''), (select c.rr_to[1] from public.push_config c where c.id = 1), 'shiran');
  if r.kind = 'revive' then p := coalesce((select c.rr_to[1] from public.push_config c where c.id = 1), p); end if;
  nm := private.aw_name_of(p);
  cnm := coalesce(nullif(btrim(left(d->>'name', 60)), ''), 'לקוח');
  for k in select jsonb_object_keys(r.answers) loop
    if coalesce(r.answers->>k, '') <> '' then
      ans := ans || chr(10) || '- ' || case k when 'goal' then 'מטרה' when 'experience' then 'ניסיון' when 'capital' then 'הון עצמי'
                                              when 'partner' then 'בן/בת זוג' else k end || ': ' || left(r.answers->>k, 200);
    end if;
  end loop;
  note := jsonb_build_object('t', to_char(at at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'), 'at', at,
            'x', 'סוכן ווטסאפ: ' || left(r.summary, 900) || ans || case when r.needs_human then chr(10) || '⚠️ צריך מענה של איש צוות: ' || left(r.why, 200) else '' end);
  d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(note));
  if r.kind = 'revive' then
    a := jsonb_build_object('to', p, 'as', 'coord', 'at', at, 'by', null, 'byName', 'סוכן ווטסאפ',
           'fbRep',   case when jsonb_typeof(d->'asg') = 'object' then d->'asg'->'fbRep'   else coalesce(d->'rep', 'null') end,
           'fbCoord', case when jsonb_typeof(d->'asg') = 'object' then d->'asg'->'fbCoord' else coalesce(d->'coord', 'null') end,
           'auto', true);
    patch := jsonb_build_object('coord', p, 'asg', a, 'ss', 'new', 'ssAt', at, 'done', false,
               'inqAt', to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
               'rev', jsonb_build_object('at', at, 'msg', left(r.summary, 200), 'why', 'agent', 'prevSs', d->'ss', 'prevCoord', d->'coord'));
    d := (d || patch) - 'ssWhy';
  end if;
  d := d || jsonb_build_object('next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'שיחה ראשונה: הסוכן אסף פרטים (ראו הערה)'));
  perform set_config('myside.asg', '1', true);
  update public.app_leads set data = d where id = r.lead_id;
  perform set_config('myside.asg', '', true);
  update public.la_state set status = 'handed', handed_at = at, updated_at = at where lead_id = r.lead_id;
  insert into public.auto_alerts(personas, lead_id, kind, body)
  values (array[p], r.lead_id, 'reply', '🤖 ' || cnm || ' מוכן לשיחה. הסוכן אסף פרטים: ' || left(r.summary, 160));
  begin
    insert into public.push_queue(kind, lead_id, title, body, url)
    values ('newlead', r.lead_id, '🤖 ' || cnm || ' מוכן לשיחה', left(r.summary, 120) || ' · ל' || nm, '/#client-' || r.lead_id);
    perform private.push_fire();
  exception when others then raise warning 'la_handoff push: %', sqlerrm;
  end;
exception when others then
  perform set_config('myside.asg', '', true);
  raise warning 'la_handoff: %', sqlerrm;
end $$;
revoke all on function private.la_handoff(bigint) from public, anon, authenticated;

-- the model's answer for one run. draft: kept as a draft, nothing else. live: 'ready' + returns what to send.
create or replace function public.la_done(p_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.la_runs; ans jsonb; v_reply text; st text; v_intent text;
begin
  select * into r from public.la_runs where id = p_id and status = 'work' for update;
  if not found then return jsonb_build_object('send', false); end if;
  if coalesce((p->>'ok')::boolean, false) is not true then
    update public.la_runs set status = 'fail', err = left(coalesce(p->>'err', ''), 300), done_at = now() where id = p_id;
    return jsonb_build_object('send', false);
  end if;
  v_reply := btrim(left(coalesce(p->>'reply', ''), 1500));
  v_intent := left(coalesce(p->>'intent', ''), 30);
  ans := case when jsonb_typeof(p->'answers') = 'object' then jsonb_strip_nulls(p->'answers') else '{}' end;
  st := case when r.mode = 'live' and v_reply <> '' then 'ready' when r.mode = 'live' then 'sent' else 'draft' end;
  update public.la_runs set status = st, reply = v_reply, intent = v_intent, answers = ans,
         summary = left(coalesce(p->>'summary', ''), 1500), handoff = coalesce((p->>'handoff')::boolean, false),
         needs_human = coalesce((p->>'needs_human')::boolean, false), why = left(coalesce(p->>'why', ''), 500),
         faq_ids = coalesce((select array_agg(x::int) from jsonb_array_elements_text(case when jsonb_typeof(p->'faq_ids') = 'array' then p->'faq_ids' else '[]' end) x where x ~ '^\d{1,9}$'), '{}'),
         model = left(coalesce(p->>'model', ''), 60), tokens_in = coalesce((p->>'tin')::int, 0), tokens_out = coalesce((p->>'tout')::int, 0),
         done_at = case when st = 'ready' then null else now() end
   where id = p_id
   returning * into r;
  -- the lead's state: only live moves it (draft keeps every draft independent, so drafts never pile on each other)
  if r.mode = 'live' then
    insert into public.la_state(lead_id, phone, answers, summary) values (r.lead_id, r.phone, ans, r.summary)
    on conflict (lead_id) do update set answers = public.la_state.answers || excluded.answers,
                                        summary = case when excluded.summary <> '' then excluded.summary else public.la_state.summary end,
                                        updated_at = now();
    if v_intent = 'optout' then
      insert into public.auto_optout(phone, src) values (r.phone, 'סוכן ווטסאפ') on conflict do nothing;
      update public.la_state set status = 'stopped', why = 'optout' where lead_id = r.lead_id;
    end if;
    if v_reply = '' and (r.handoff or r.needs_human) then perform private.la_handoff(r.id); end if;
  end if;
  return jsonb_build_object('send', st = 'ready', 'phone', r.phone, 'text', v_reply, 'lead', r.lead_id);
end $$;
revoke all on function public.la_done(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.la_done(bigint, jsonb) to service_role;

-- live only: Bulldog's answer for a 'ready' run
create or replace function public.la_sent(p_id bigint, p_ok boolean, p_msg_id text, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.la_runs;
begin
  select * into r from public.la_runs where id = p_id and status = 'ready' for update;
  if not found then return; end if;
  if not coalesce(p_ok, false) then
    update public.la_runs set status = 'fail', err = left(coalesce(p_err, 'send'), 300), done_at = now() where id = p_id;
    return;
  end if;
  update public.la_runs set status = 'sent', out_msg = coalesce(public.wa_record_sent(r.lead_id, p_msg_id, r.reply, private.la_me(), null), ''),
         done_at = now() where id = p_id;
  update public.la_state set replies = replies + 1, updated_at = now() where lead_id = r.lead_id;
  if r.handoff or r.needs_human then perform private.la_handoff(r.id); end if;
end $$;
revoke all on function public.la_sent(bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.la_sent(bigint, boolean, text, text) to service_role;

-- dry run from the Edge Function (cron secret): the payload for any lead, nothing stored
create or replace function public.la_preview(p_lead text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.la_payload(p_lead, 'draft') || jsonb_build_object('id', 0, 'kind', private.la_fit(p_lead, private.vc_phone((select l.data->>'phone' from public.app_leads l where l.id = p_lead))))
$$;
revoke all on function public.la_preview(text) from public, anon, authenticated;
grant execute on function public.la_preview(text) to service_role;

-- ---- the app: screen "סוכן ווטסאפ" (managers) + the draft in the WhatsApp tab
create or replace function public.la_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cfg public.la_config;
begin
  if not private.is_manager() then raise exception 'forbidden'; end if;
  select * into cfg from public.la_config where id = 1;
  return jsonb_build_object(
    'admin', private.is_admin(),
    'cfg', jsonb_build_object('mode', cfg.mode, 'debounce', cfg.debounce_sec, 'maxReplies', cfg.max_replies, 'cap', cfg.daily_cap,
                              'questions', cfg.questions, 'questionsOk', cfg.questions_ok),
    'faq', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'sort', f.sort, 'q', f.q, 'a', f.a, 'on', f.on_, 'ok', f.approved) order by f.sort, f.id) from public.la_faq f), '[]'),
    'stats', (select jsonb_build_object(
                'drafts7', count(*) filter (where x.status = 'draft' and x.created_at > now() - interval '7 days'),
                'sent7', count(*) filter (where x.status = 'sent' and x.created_at > now() - interval '7 days'),
                'hand7', count(*) filter (where x.handoff and x.created_at > now() - interval '7 days'),
                'skip7', count(*) filter (where x.status = 'skip' and x.created_at > now() - interval '7 days'),
                'fail7', count(*) filter (where x.status = 'fail' and x.created_at > now() - interval '7 days'),
                'tin30', coalesce(sum(x.tokens_in) filter (where x.created_at > now() - interval '30 days'), 0),
                'tout30', coalesce(sum(x.tokens_out) filter (where x.created_at > now() - interval '30 days'), 0))
              from public.la_runs x),
    'runs', coalesce((select jsonb_agg(z order by z->>'at' desc) from (
       select jsonb_build_object('id', x.id, 'lead', x.lead_id, 'name', coalesce(l.data->>'name', ''), 'kind', x.kind, 'mode', x.mode,
                'st', x.status, 'skip', x.skip_why, 'at', x.created_at, 'reply', x.reply, 'intent', x.intent, 'answers', x.answers,
                'summary', x.summary, 'handoff', x.handoff, 'human', x.needs_human, 'why', x.why, 'faq', x.faq_ids, 'err', x.err,
                'in', (select left(m.body, 300) from public.wa_messages m where m.msg_id = x.in_msg)) z
         from public.la_runs x left join public.app_leads l on l.id = x.lead_id
        order by x.created_at desc limit 100) q), '[]'));
end $$;
revoke all on function public.la_admin() from public, anon;
grant execute on function public.la_admin() to authenticated;

-- admin (Orel): off <-> draft only. Live is switched on in the SQL editor, never from the app.
create or replace function public.la_set_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_mode not in ('off', 'draft') then raise exception 'bad_mode'; end if;
  if (select mode from public.la_config where id = 1) = 'live' and p_mode = 'draft' then raise exception 'bad_mode'; end if;
  update public.la_config set mode = p_mode, updated_at = now() where id = 1;
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;
revoke all on function public.la_set_mode(text) from public, anon;
grant execute on function public.la_set_mode(text) to authenticated;

-- managers edit the FAQ; only an admin approves (an edited answer loses its approval)
create or replace function public.la_faq_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fid int := nullif(p->>'id', '')::int; v_q text := btrim(coalesce(p->>'q', '')); v_a text := btrim(coalesce(p->>'a', ''));
        old public.la_faq; ok boolean;
begin
  if not private.is_manager() then raise exception 'forbidden'; end if;
  if coalesce((p->>'del')::boolean, false) then
    delete from public.la_faq where id = fid; return jsonb_build_object('ok', true);
  end if;
  if length(v_q) not between 2 and 300 or length(v_a) not between 2 and 1500 then raise exception 'bad_text'; end if;
  ok := coalesce((p->>'ok')::boolean, false);
  if ok and not private.is_admin() then raise exception 'forbidden'; end if;
  if fid is null then
    insert into public.la_faq(sort, q, a, on_, approved, approved_at, approved_by)
    values (coalesce((p->>'sort')::int, (select coalesce(max(f.sort), 0) + 1 from public.la_faq f)), v_q, v_a, coalesce((p->>'on')::boolean, true),
            ok, case when ok then now() end, case when ok then auth.uid() end)
    returning id into fid;
  else
    select * into old from public.la_faq where id = fid for update;
    if not found then raise exception 'not_found'; end if;
    if (old.q <> v_q or old.a <> v_a) and not (ok and private.is_admin()) then ok := false; end if;
    if not private.is_admin() and old.q = v_q and old.a = v_a then ok := old.approved; end if;
    update public.la_faq set q = v_q, a = v_a, on_ = coalesce((p->>'on')::boolean, on_), sort = coalesce((p->>'sort')::int, sort),
           approved = ok, approved_at = case when ok and not old.approved then now() when ok then approved_at end,
           approved_by = case when ok and not old.approved then auth.uid() when ok then approved_by end, updated_at = now()
     where id = fid;
  end if;
  return jsonb_build_object('ok', true, 'id', fid);
end $$;
revoke all on function public.la_faq_save(jsonb) from public, anon;
grant execute on function public.la_faq_save(jsonb) to authenticated;

-- admin approves the questions (or edits them: edited questions need approval again)
create or replace function public.la_questions_save(p_questions jsonb, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur jsonb;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) not between 1 and 6
     or exists (select 1 from jsonb_array_elements(p_questions) e where coalesce(e->>'k', '') !~ '^[a-z_]{2,20}$' or length(coalesce(e->>'q', '')) not between 5 and 300) then
    raise exception 'bad_questions';
  end if;
  select questions into cur from public.la_config where id = 1;
  update public.la_config set questions = p_questions, questions_ok = coalesce(p_ok, false), updated_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.la_questions_save(jsonb, boolean) from public, anon;
grant execute on function public.la_questions_save(jsonb, boolean) to authenticated;

-- the WhatsApp tab: the newest draft for this lead (same visibility as the lead)
create or replace function public.la_lead(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l record;
begin
  select a.rep, a.coord, a.data into l from public.app_leads a where a.id = p_id;
  if not found or not coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) then return null; end if;
  return (select jsonb_build_object('id', x.id, 'at', x.created_at, 'st', x.status, 'mode', x.mode, 'reply', x.reply, 'summary', x.summary,
                                    'handoff', x.handoff, 'human', x.needs_human, 'why', x.why, 'answers', x.answers)
            from public.la_runs x where x.lead_id = p_id and x.status in ('draft', 'sent', 'ready') order by x.created_at desc limit 1);
end $$;
revoke all on function public.la_lead(text) from public, anon;
grant execute on function public.la_lead(text) to authenticated;

-- cron secret (same pattern as ca_cron_secret) + the schedule: every minute, and only calls the function when a run is due
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'la_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'la_cron_secret', 'lead-agent schedule');
  end if;
end $$;
create or replace function public.la_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'la_cron_secret'), false)
$$;
revoke all on function public.la_check_cron(text) from public, anon, authenticated;
grant execute on function public.la_check_cron(text) to service_role;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') and not exists (select 1 from cron.job where jobname = 'lead-agent') then
    perform cron.schedule('lead-agent', '* * * * *', $job$
      select net.http_post(
        url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/lead-agent',
        headers := jsonb_build_object('content-type', 'application/json', 'x-sync-secret',
                     (select decrypted_secret from vault.decrypted_secrets where name = 'la_cron_secret')),
        body := '{}'::jsonb, timeout_milliseconds := 55000)
      where exists (select 1 from public.la_runs where status = 'wait' and due_at <= now())
    $job$);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

-- check after run:
-- select mode, debounce_sec, questions_ok from public.la_config;            -- off
-- select count(*), count(*) filter (where approved) from public.la_faq;     -- 7, 0
-- select tgname from pg_trigger where tgname = 'wa_messages_zla';
-- select jobname, schedule from cron.job where jobname = 'lead-agent';
-- start drafts (nothing goes to clients):  select public.la_set_mode('draft');  or the button on the screen
