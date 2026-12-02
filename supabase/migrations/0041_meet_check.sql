-- 0041 (Orel 2026-11-20, from the team meeting, item 3):
--   A. "הגיע?" alert: about an hour after a meeting's start, the people on the meeting (seller + coordinator) and the managers
--      get an alert in the system to mark whether the client came. The answer moves the client's status in OUR system
--      (smart statuses, client side, as the card's own "הגיע?" buttons do) and is kept here, so the alert does not come back.
--      Fireberry is never written (read-only): once the team updates the meeting there, the alert goes away by itself.
--   B. Reschedule message for Snir's planning meetings (Fireberry type 307 "פגישת תכנון"), like the one Fireberry already
--      sends for the first (אפיון) meeting: a new automation 'replan' in the existing engine (0036/0038). It starts OFF, like
--      every flow, and the engine itself is still OFF; outside WhatsApp's 24-hour window it needs a Meta template (tpl).
-- Nothing is sent by this migration.
begin;

-- ---------------------------------------------------------------- A. "הגיע?" after a meeting
create table if not exists public.meet_checks(
  fb_id     text primary key,                -- lower(Fireberry activity id)
  lead      text not null,
  atype     text,                            -- 301 אפיון / 307 תכנון / ...
  answer    text not null check (answer in ('signed', 'follow', 'came', 'noshow', 'moved')),
  by_user   uuid not null,
  by_name   text not null default '',
  at        timestamptz not null default now()
);
alter table public.meet_checks enable row level security;
alter table public.meet_checks force row level security;
revoke all on public.meet_checks from public, anon, authenticated;

-- a meeting waits for "הגיע?" when: it started 60+ minutes ago and less than 3 days ago, Fireberry still says "נקבעה" (3),
-- it is a client meeting (אפיון / zoom / תכנון / follow-up), and nobody answered it here yet.
create or replace function private.mc_due(p_all boolean) returns table(fb_id text, lead text, start_at timestamptz, atype text, seller text, coord text, name text, mine boolean)
language sql stable security definer set search_path = '' as $$
  select lower(m.fb_id), m.lead, m.start_at, coalesce(d.atype, '301'), m.seller, m.coord, coalesce(l.data->>'name', ''),
         coalesce(m.seller = any(private.my_personas()) or m.coord = any(private.my_personas()), false)
    from public.fb_meet_facts m
    join public.app_leads l on l.id = m.lead
    left join public.fb_meet_dash d on d.fb_id = lower(m.fb_id)
   where m.start_at < now() - interval '60 minutes' and m.start_at > now() - interval '3 days'
     and m.status = '3'
     and coalesce(d.atype, '301') in ('301', '302', '305', '307')
     and not exists (select 1 from public.meet_checks c where c.fb_id = lower(m.fb_id))
     and private.can_see_lead(l.rep, l.coord, l.data)
     and (p_all or m.seller = any(private.my_personas()) or m.coord = any(private.my_personas()))
$$;
revoke all on function private.mc_due(boolean) from public, anon, authenticated;

create or replace function public.meet_due() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('now', now(), 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.fb_id, 'lead', q.lead, 'start', q.start_at, 'type', q.atype, 'seller', q.seller, 'coord', q.coord, 'name', q.name, 'mine', q.mine)
      order by q.start_at) from private.mc_due(private.is_manager()) q), '[]'));
end $$;
revoke all on function public.meet_due() from public, anon;
grant execute on function public.meet_due() to authenticated;

create or replace function public.meet_mark(p_id text, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_answer is null or p_answer not in ('signed', 'follow', 'came', 'noshow', 'moved') then raise exception 'bad_answer' using errcode = '22023'; end if;
  select * into r from private.mc_due(private.is_manager()) q where q.fb_id = lower(coalesce(p_id, ''));
  if not found then
    if exists (select 1 from public.meet_checks c where c.fb_id = lower(coalesce(p_id, ''))) then return jsonb_build_object('ok', true, 'already', true); end if;
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.meet_checks(fb_id, lead, atype, answer, by_user, by_name)
  values (r.fb_id, r.lead, r.atype, p_answer, auth.uid(), coalesce((select p.full_name from public.profiles p where p.id = auth.uid()), ''))
  on conflict (fb_id) do nothing;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'meet_checks', r.fb_id, jsonb_build_object('lead', r.lead, 'answer', p_answer));
  return jsonb_build_object('ok', true, 'lead', r.lead, 'type', r.atype);
end $$;
revoke all on function public.meet_mark(text, text) from public, anon;
grant execute on function public.meet_mark(text, text) to authenticated;

-- ---------------------------------------------------------------- B. reschedule message for planning meetings (307)
insert into public.auto_flows(id, code, name, wave, sort, trig, stops, stop_on_reply, stages, cfg) values
 ('replan', 'A17', 'שינוי מועד פגישת תכנון (שניר)', 2, 45,
  'פגישת תכנון (Fireberry: "פגישת תכנון") הוזזה למועד אחר, או נקבעה מחדש אחרי "לתאם מחדש" / "בוטלה"',
  'נשלחת פעם אחת לכל מועד חדש. הודעה שממתינה נעצרת אם הפגישה זזה שוב או בוטלה', false, null, '{"types":["307"]}')
on conflict (id) do nothing;
insert into public.auto_steps(flow, n, ch, wait_min, anchor, cond, body, tpl_vars) values
 ('replan', 1, 'wa', 3, 'start', '',
  'היי {first}, כאן צוות My Side. עדכון: פגישת התכנון הפיננסי שלך עם {seller} נקבעה ליום {meet_wday} {meet_day} בשעה {meet_time}. אם המועד לא מתאים, אפשר לענות כאן ונמצא מועד אחר 🙂',
  array['first', 'seller', 'meet_wday', 'meet_day', 'meet_time'])
on conflict do nothing;

-- the texts can now say who the meeting is with ({seller}) and the Hebrew day name ({meet_wday})
create or replace function private.aw_fill(t text, l jsonb, ctx jsonb, vars jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; k text; out text := t; nm text := btrim(coalesce(l->>'name', '')); mt timestamptz := nullif(ctx->>'meet_at', '')::timestamptz;
begin
  v := coalesce(vars, '{}') || jsonb_build_object(
    'first', coalesce(nullif(split_part(nm, ' ', 1), ''), ''), 'name', nm,
    'coord', private.aw_name_of(l->>'coord'), 'rep', private.aw_name_of(coalesce(l->>'rep', l->>'coord')),
    'seller', private.aw_name_of(coalesce(nullif(ctx->>'seller', ''), l->>'rep', l->>'coord')),
    'meet_time', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'HH24:MI'), ''),
    'meet_day', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),
    'meet_wday', coalesce((array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''));
  for k in select jsonb_object_keys(v) loop
    out := replace(out, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return out;
end $$;

-- same as 0036, one change: a run is "the same" by ctx.key when the flow gives one (replan: meeting + new time),
-- so a planning meeting moved twice gets a message for each new time, never two for the same time.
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
  if exists (select 1 from public.auto_runs r where r.flow = p_flow and r.lead_id = p_lead and r.started_at > now() - interval '30 days'
             and case when p_ctx ? 'key' then r.ctx->>'key' = p_ctx->>'key'
                      when p_flow = 'booked' then r.ctx->>'meet' = p_ctx->>'meet'
                      else true end) then
    return null;
  end if;
  insert into public.auto_runs(flow, lead_id, phone, ctx, mode) values (p_flow, p_lead, ph, coalesce(p_ctx, '{}'), cfg.mode) returning id into rid;
  mt := nullif(p_ctx->>'meet_at', '')::timestamptz;
  for s in select * from public.auto_steps st where st.flow = p_flow and st.on_ order by st.n loop
    if s.anchor = 'meet' then
      if mt is null then continue; end if;
      due := mt + make_interval(mins => s.wait_min);
      if due < now() then continue; end if;
    else
      due := now() + make_interval(mins => s.wait_min);
    end if;
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at) values (rid, p_flow, s.n, s.ch, p_lead, ph, due);
  end loop;
  return rid;
end $$;

-- fb_meet_dash carries the activity type (fb_meet_facts does not), so the planning-meeting rule listens there.
create or replace function private.aw_on_mdash() returns trigger
language plpgsql security definer set search_path = '' as $$
declare types text[]; moved boolean := false; sel text;
begin
  if new.lead is null or not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  select array(select jsonb_array_elements_text(coalesce(f.cfg->'types', '["307"]'))) into types from public.auto_flows f where f.id = 'replan';
  if not (coalesce(new.atype, '') = any(coalesce(types, '{307}'))) then return null; end if;
  -- an older message for this meeting that did not go yet is no longer right
  if tg_op = 'UPDATE' and (new.start_at is distinct from old.start_at or new.status in ('2', '11')) then
    update public.auto_queue q set status = 'skipped', note = 'הפגישה השתנתה שוב', done_at = now()
      from public.auto_runs r where r.id = q.run_id and r.flow = 'replan' and r.ctx->>'meet' = new.fb_id and q.status = 'wait';
    update public.auto_runs r set stopped_at = now(), stop_reason = 'הפגישה השתנתה שוב' where r.flow = 'replan' and r.ctx->>'meet' = new.fb_id and r.stopped_at is null;
  end if;
  if new.start_at is null or new.start_at <= now() or coalesce(new.status, '3') in ('2', '11') then return null; end if;
  if tg_op = 'UPDATE' then
    moved := old.start_at is not null and new.start_at is distinct from old.start_at;
  else
    -- a new planning meeting for a client whose previous planning meeting was set "לתאם מחדש" / cancelled in the last 14 days
    moved := exists (select 1 from public.fb_meet_dash o where o.lead = new.lead and o.fb_id <> new.fb_id and o.atype = new.atype
                       and o.status in ('2', '11') and coalesce(o.modified_at, o.start_at) > now() - interval '14 days');
  end if;
  if not moved then return null; end if;
  select m.seller into sel from public.fb_meet_facts m where lower(m.fb_id) = new.fb_id;
  perform private.aw_enroll('replan', new.lead,
    jsonb_build_object('meet', new.fb_id, 'meet_at', new.start_at, 'seller', coalesce(sel, ''), 'key', new.fb_id || '@' || new.start_at::text), coalesce(new.modified_at, now()));
  return null;
end $$;
drop trigger if exists fb_mdash_auto on public.fb_meet_dash;
create trigger fb_mdash_auto after insert or update on public.fb_meet_dash for each row execute function private.aw_on_mdash();

notify pgrst, 'reload schema';
commit;
