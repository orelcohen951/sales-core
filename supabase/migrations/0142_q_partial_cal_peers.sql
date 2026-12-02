-- 0142 שאלון שלא הושלם + משימות ביומן + שניר, מור ושון רואים ומעבירים פגישות זה של זה (אוראל 26/11)
-- Orel 2026-11-26:
--   1. "אם מישהו התחיל למלא את השאלון ולא עד הסוף יהיה לי תיעוד על זה במערכת של התשובות שכבר מילא"
--      The questionnaire page (q.html) now saves what was answered so far after every question. It goes through the same
--      Edge Function and the same q_take call (no new function to deploy): an answer set that carries "_part" is kept in
--      q_partial (one row per client, the latest wins), checked like the full one but nothing is required.
--      No note, no task, no bell, no push, nothing to the client. The client card shows it ("התחיל ולא סיים").
--      When the client sends the whole questionnaire, the row is marked done (kept for history).
--   2. "אופציה של סימון v לכל אחד ביומן האישי שלו אם הוא רוצה לראות את המשימות של עצמו ביומן"
--      user_ui: one small row of screen settings per user (only cal_tasks for now). my_ui_get / my_ui_set, own row only.
--   3. "תן לשניר למור ולשון לראות את היומן אחד של השני ותן להם אופציה להעביר פגישות אחד מהשני"
--      cal_peers = Mor (dana), Snir (yossi), Shon (omer as a user, michal as a seller).
--      - each of them sees a client whose meeting is with one of the three (data.meet.with): its name in the calendar and
--        its card (can_see_lead + the app_leads read/update policies)
--      - meet_move: each of them may move a meeting held by one of the three to another time and/or pass it to another of
--        the three. Only meetings booked in our system (app_meets); Fireberry is never written.
-- Nothing is sent to clients by this migration. No automation is switched on.
begin;

-- ---------------------------------------------------------------- 1. partial questionnaire answers
create table if not exists public.q_partial(
  lead       text primary key,
  answers    jsonb not null default '{}',
  n_ans      int not null default 0,      -- questions answered
  n_q        int not null default 0,      -- questions in the form at the time
  step       int,                         -- the question the client reached (1 = first)
  started_at timestamptz not null default now(),
  at         timestamptz not null default now(),
  done_at    timestamptz                  -- the client sent the whole questionnaire
);
alter table public.q_partial enable row level security;
alter table public.q_partial force row level security;
revoke all on public.q_partial from public, anon, authenticated;
grant select on public.q_partial to authenticated;
drop policy if exists q_partial_read on public.q_partial;
create policy q_partial_read on public.q_partial for select to authenticated
  using (exists (select 1 from public.app_leads l where l.id = q_partial.lead and private.can_see_lead(l.rep, l.coord, l.data)));

-- keeps every valid answer given so far; a wrong one is skipped (never an error: the client is still filling)
create or replace function private.q_part(p_lead text, p_ans jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare qs jsonb := private.q_list(); q jsonb; a jsonb := '{}'; x jsonb; s text; ids text[]; st int;
begin
  if length(p_ans::text) > 40000 then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if exists (select 1 from public.q_partial z where z.lead = p_lead and z.done_at is not null and z.at > now() - interval '1 day')
     or exists (select 1 from public.q_answers z where z.lead = p_lead and z.at > now() - interval '1 minute') then
    return jsonb_build_object('ok', true, 'part', false);   -- already sent in full
  end if;
  -- at most one save a second per client (the page waits 1.5 s after the last answer)
  if exists (select 1 from public.q_partial z where z.lead = p_lead and z.at > now() - interval '1 second') then
    return jsonb_build_object('ok', true, 'part', false, 'slow', true);
  end if;
  for q in select * from jsonb_array_elements(qs) loop
    x := p_ans->(q->>'k');
    if x is null or x = 'null'::jsonb or x = '""'::jsonb or x = '[]'::jsonb then continue; end if;
    if q->>'t' in ('one', 'many') then
      ids := array(select o->>0 from jsonb_array_elements(coalesce(q->'o', '[]')) o);
      if q->>'t' = 'one' then
        if jsonb_typeof(x) <> 'string' or not (x#>>'{}' = any(ids)) then continue; end if;
      else
        if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) > 30
           or exists (select 1 from jsonb_array_elements(x) e where jsonb_typeof(e) <> 'string' or not (e#>>'{}' = any(ids))) then continue; end if;
      end if;
    else
      if jsonb_typeof(x) not in ('string', 'number') then continue; end if;
      s := btrim(x#>>'{}');
      if s = '' or length(s) > 3000 then continue; end if;
      x := to_jsonb(s);
    end if;
    a := a || jsonb_build_object(q->>'k', x);
  end loop;
  if a = '{}'::jsonb then return jsonb_build_object('ok', true, 'part', false); end if;
  st := case when jsonb_typeof(p_ans->'_i') = 'number' then least(greatest((p_ans->>'_i')::numeric::int, 0), 500) + 1 end;
  insert into public.q_partial as z(lead, answers, n_ans, n_q, step)
  values (p_lead, a, (select count(*) from jsonb_object_keys(a)), jsonb_array_length(qs), st)
  on conflict (lead) do update set answers = excluded.answers, n_ans = excluded.n_ans, n_q = excluded.n_q,
     step = greatest(coalesce(excluded.step, 0), case when z.done_at is null then coalesce(z.step, 0) else 0 end),
     started_at = case when z.done_at is null then z.started_at else now() end, at = now(), done_at = null;
  return jsonb_build_object('ok', true, 'part', true);
end $$;
revoke all on function private.q_part(text, jsonb) from public, anon, authenticated;

-- q_take = 0076 as it is live + the "_part" branch + marks the partial row done
create or replace function public.q_take(p_lead text, p_sig text, p_ans jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text := private.q_check(p_lead, p_sig); qs jsonb := private.q_list(); q jsonb; a jsonb := '{}'; x jsonb; s text; ids text[];
        l record; nm text; tnow text; to_p text[]; note jsonb; task jsonb;
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  -- 0141: the page saves what was answered so far after every question ("_part"): kept apart, no alerts, no card writes
  if p_ans is not null and jsonb_typeof(p_ans) = 'object' and p_ans ? '_part' then return private.q_part(p_lead, p_ans); end if;
  if p_ans is null or jsonb_typeof(p_ans) <> 'object' or length(p_ans::text) > 40000 then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if (select count(*) from public.q_answers z where z.lead = p_lead and z.at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  -- every answer must belong to a question; options must be the question's own; free text has a size limit
  for q in select * from jsonb_array_elements(qs) loop
    x := p_ans->(q->>'k');
    if x is null or x = 'null'::jsonb or x = '""'::jsonb or x = '[]'::jsonb then
      if (q->>'req')::boolean then return jsonb_build_object('ok', false, 'error', 'missing', 'k', q->>'k'); end if;
      continue;
    end if;
    if q->>'t' in ('one', 'many') then
      ids := array(select o->>0 from jsonb_array_elements(coalesce(q->'o', '[]')) o);
      if q->>'t' = 'one' then
        if jsonb_typeof(x) <> 'string' or not (x#>>'{}' = any(ids)) then return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k'); end if;
      else
        if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) > 30
           or exists (select 1 from jsonb_array_elements(x) e where jsonb_typeof(e) <> 'string' or not (e#>>'{}' = any(ids))) then
          return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k');
        end if;
      end if;
    else
      if jsonb_typeof(x) not in ('string', 'number') then return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k'); end if;
      s := btrim(x#>>'{}');
      if length(s) > 3000 then return jsonb_build_object('ok', false, 'error', 'too_long', 'k', q->>'k'); end if;
      if s = '' then
        if (q->>'req')::boolean then return jsonb_build_object('ok', false, 'error', 'missing', 'k', q->>'k'); end if;
        continue;
      end if;
      x := to_jsonb(s);
    end if;
    a := a || jsonb_build_object(q->>'k', x);
  end loop;

  insert into public.q_answers(lead, answers) values (p_lead, a);
  update public.q_partial z set done_at = now() where z.lead = p_lead and z.done_at is null;   -- 0141: finished
  select x2.rep, x2.coord, x2.data into l from public.app_leads x2 where x2.id = p_lead for update;
  nm := coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח');
  tnow := to_char(now() at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI');
  -- into the client card: the answers, a note, a task for the seller
  begin
    note := jsonb_build_object('t', tnow, 'at', now(), 'ch', 'client', 'auto', 'שאלון', 'x', '📝 הלקוח מילא את השאלון לפני הפגישה (מהקישור בוואטסאפ). כל התשובות בכרטיס.');
    task := jsonb_build_object('id', 'q' || floor(extract(epoch from now()))::bigint, 'text', 'לעבור על התשובות בשאלון לפני הפגישה', 'type', 'meeting', 'd', 0, 'done', false);
    update public.app_leads x2 set data = x2.data
        || jsonb_build_object('q', jsonb_build_object('a', a, 'at', tnow, 'iso', now(), 'src', 'link', 'foTold', 1))
        || jsonb_build_object('notes', coalesce(case when jsonb_typeof(x2.data->'notes') = 'array' then x2.data->'notes' end, '[]') || jsonb_build_array(note))
        || jsonb_build_object('tasks', coalesce(case when jsonb_typeof(x2.data->'tasks') = 'array' then x2.data->'tasks' end, '[]') || jsonb_build_array(task))
     where x2.id = p_lead;
  exception when others then raise warning 'q card: %', sqlerrm;
  end;
  -- the bell (managers see every alert) + one phone push
  begin
    select array(select distinct p from unnest(array[l.rep, l.coord, nullif(l.data->>'rep', ''), nullif(l.data->>'coord', '')]) p
                 where p is not null and p <> '' and p not like 'x:%') into to_p;
    insert into public.auto_alerts(personas, lead_id, kind, body)
    values (coalesce(to_p, '{}'), p_lead, 'q', '📝 ' || nm || ' סיים/ה את השאלון לפני הפגישה. התשובות בכרטיס.');
    insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
    values ('deal', p_lead, '📝 שאלון מולא: ' || nm, 'הלקוח סיים את השאלון לפני הפגישה. כל התשובות בכרטיס הלקוח.', '/#client-' || p_lead,
            array(select distinct p from unnest(coalesce(to_p, '{}') || (select c.q_to from public.push_config c where c.id = 1)) p where p is not null and p <> ''));
    perform private.push_fire();
  exception when others then raise warning 'q alert: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.q_take(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.q_take(text, text, jsonb) to service_role;

-- ---------------------------------------------------------------- 2. per-user screen settings
create table if not exists public.user_ui(
  user_id uuid primary key,
  prefs   jsonb not null default '{}',
  at      timestamptz not null default now()
);
alter table public.user_ui enable row level security;
alter table public.user_ui force row level security;
revoke all on public.user_ui from public, anon, authenticated;

create or replace function public.my_ui_get() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.is_allowed() then coalesce((select u.prefs from public.user_ui u where u.user_id = auth.uid()), '{}'::jsonb) else '{}'::jsonb end
$$;
create or replace function public.my_ui_set(p_key text, p_val jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key is null or p_key not in ('cal_tasks') or p_val is null or jsonb_typeof(p_val) <> 'boolean' then
    raise exception 'bad_pref' using errcode = '22023'; end if;
  insert into public.user_ui as u(user_id, prefs) values (auth.uid(), jsonb_build_object(p_key, p_val))
  on conflict (user_id) do update set prefs = u.prefs || jsonb_build_object(p_key, p_val), at = now()
  returning prefs into r;
  return r;
end $$;
revoke all on function public.my_ui_get(), public.my_ui_set(text, jsonb) from public, anon;
grant execute on function public.my_ui_get(), public.my_ui_set(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- 3. Snir / Mor / Shon: one shared calendar
create or replace function private.cal_peers() returns text[] language sql immutable set search_path = '' as $$
  select array['dana', 'yossi', 'michal', 'omer']::text[]
$$;
create or replace function private.cal_peer_me() returns boolean language sql stable security definer set search_path = '' as $$
  select private.my_personas() && private.cal_peers()
$$;
revoke all on function private.cal_peers(), private.cal_peer_me() from public, anon;
grant execute on function private.cal_peers(), private.cal_peer_me() to authenticated;   -- used inside the app_leads policies

create or replace function private.can_see_lead(rep text, coord text, d jsonb)
returns boolean language sql stable security definer set search_path to '' as $$
  select private.is_allowed() and (
       private.sees_all()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
    or (private.sees_finplan() and (d ? 'fp' or d ->> 'stage' in ('meeting','proposal','won')))
    or (jsonb_typeof(d -> 'tw') = 'array' and (d -> 'tw') ?| private.my_personas())
    or (private.cal_peer_me() and (d -> 'meet' ->> 'with') = any(private.cal_peers()))
  )
$$;
alter policy app_leads_read on public.app_leads using (
  (select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or (jsonb_typeof(data -> 'tw') = 'array' and (data -> 'tw') ?| (select private.my_personas())::text[])
    or ((select private.cal_peer_me()) and (data -> 'meet' ->> 'with') = any((select private.cal_peers())::text[]))
  ));
alter policy app_leads_update on public.app_leads using (
  (select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or (jsonb_typeof(data -> 'tw') = 'array' and (data -> 'tw') ?| (select private.my_personas())::text[])
    or ((select private.cal_peer_me()) and (data -> 'meet' ->> 'with') = any((select private.cal_peers())::text[]))
  ));

-- meet_move: patched IN PLACE from the live definition (keeps 0143's fb_meet_dash_open) + the three may move / pass each other's meetings
do $mm$
declare def text := pg_get_functiondef('public.meet_move(uuid,date,text,integer,text,boolean)'::regprocedure); f text; t text;
begin
  if position('cal_peer_me' in def) > 0 then raise notice 'meet_move already patched'; return; end if;
  f := $f0$        nsent int := 0;$f0$; t := $t0$        nsent int := 0; peer boolean := false;$t0$;
  if (length(def) - length(replace(def, f, ''))) / length(f) <> 1 then raise exception 'meet_move patch 1 does not match the live definition'; end if;
  def := replace(def, f, t);
  f := $f1$     and (x.created_by = auth.uid() or x.owner = any(private.my_personas()) or private.sees_all())
   for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;$f1$; t := $t1$     and (x.created_by = auth.uid() or x.owner = any(private.my_personas()) or private.sees_all()
          or (private.cal_peer_me() and x.owner = any(private.cal_peers())))   -- 0142: Snir / Mor / Shon move each other's
   for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  peer := not (m.created_by = auth.uid() or m.owner = any(private.my_personas()) or private.sees_all());$t1$;
  if (length(def) - length(replace(def, f, ''))) / length(f) <> 1 then raise exception 'meet_move patch 2 does not match the live definition'; end if;
  def := replace(def, f, t);
  f := $f2$  select x.id, x.data into l from public.app_leads x where x.id = m.lead_id and private.can_see_lead(x.rep, x.coord, x.data);$f2$; t := $t2$  select x.id, x.data into l from public.app_leads x where x.id = m.lead_id
     and (private.can_see_lead(x.rep, x.coord, x.data) or (private.cal_peer_me() and m.owner = any(private.cal_peers())));$t2$;
  if (length(def) - length(replace(def, f, ''))) / length(f) <> 1 then raise exception 'meet_move patch 3 does not match the live definition'; end if;
  def := replace(def, f, t);
  f := $f3$  if own not in ('dana', 'michal', 'yossi', 'orel', 'or') then raise exception 'bad_owner' using errcode = '22023'; end if;$f3$; t := $t3$  if own not in ('dana', 'michal', 'yossi', 'orel', 'or') then raise exception 'bad_owner' using errcode = '22023'; end if;
  -- 0142: moving a colleague's meeting only passes it between the three of them
  if peer and not (own = any(private.cal_peers())) then raise exception 'bad_owner' using errcode = '22023'; end if;$t3$;
  if (length(def) - length(replace(def, f, ''))) / length(f) <> 1 then raise exception 'meet_move patch 4 does not match the live definition'; end if;
  def := replace(def, f, t);
  execute def;
end $mm$;

-- check
select jsonb_build_object('q_partial', to_regclass('public.q_partial') is not null, 'user_ui', to_regclass('public.user_ui') is not null,
  'peers', private.cal_peers()) as result;
commit;
