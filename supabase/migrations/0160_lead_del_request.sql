-- 0160 בקשת מחיקת ליד מהצוות: הליד לא נמחק, הוא עובר לאוראל (מנהל מערכת) עם התראה.
-- Orel 2026-11-29: "תן להם את האופציה למחוק ליד אבל זה יעבור ישר אליי כמנהל מערכת עם התראה".
--
-- public.lead_del_request(id, why)   any team member who may change the client (private.can_see_lead, the same rule
--   as the app_leads_update policy):
--     * data.rep = 'orel' (and data.coord = 'orel' when the client had a coordinator), so it leaves their lists
--     * data.delreq = { at, by, byName, byP, why, prevRep, prevCoord, prevAsg, fbRep, fbCoord }
--     * a hand-over (data.asg) is folded into delreq.prevAsg (it would otherwise pull the client back to that person)
--     * a note on the client: "בקשת מחיקה מ-X: <why>. הליד הועבר לאוראל"
--     * one notification to Orel only: the bell + phone (kind 'delreq', a switch in "ההתראות שלי", default on)
-- public.lead_del_return(id)         managers: the client goes back to the people it had, the request is cleared.
-- Real deleting stays the managers' delete (0059 mgr_delete, recycle bin).
--
-- Fireberry: never written. The 30-second sync writes Fireberry's rep/coord over the row; the guard below keeps the
-- client with Orel while Fireberry still shows what it showed at the request (same rule as hand-overs, 0064). When
-- someone changes the person in Fireberry after the request, Fireberry wins and the request is dropped.
-- data.delreq can change only through these two functions.
begin;

-- the new notification kind (the bell routes 0138 kinds by name: only the personas it was sent to see it)
create or replace function private.nf_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['newlead', 'assign', 'stale', 'wa', 'q', 'rs', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'team',
               'task_at', 'task_new', 'overdue', 'esign', 'deal', 'gantt', 'y2', 'delreq']
$$;
-- 'delreq' is on by default for everyone: Orel gets the requests, the person who asked hears when it comes back to them.
-- (0138's approved defaults, unchanged otherwise)
create or replace function private.nf_def(r text, k text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when k not in (select unnest(private.nf_kinds())) then true
    when k = 'delreq'  then true
    when r = 'mgr'     then k not in ('wa')
    when r = 'coord'   then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale')
    when r = 'coord_s' then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw')
    when r = 'sales'   then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue')
    when r = 'planner' then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue', 'deal')
    when r = 'office'  then k in ('deal', 'esign', 'gantt', 'task_at', 'task_new', 'overdue', 'team')
    when r = 'y2'      then k in ('y2', 'pre', 'task_at', 'task_new', 'overdue')
    else k in ('task_at', 'task_new', 'overdue') end
$$;

-- ---------------------------------------------------------------- guard (runs after app_leads_asg_guard: b0 > asg)
create or replace function private.app_leads_delreq_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a jsonb; r text; c text;
begin
  if current_setting('myside.delreq', true) = '1' or current_setting('myside.restore', true) = '1' then return new; end if;
  a := old.data->'delreq';
  if a is null or jsonb_typeof(a) <> 'object' then
    if new.data ? 'delreq' then new.data := new.data - 'delreq'; end if;
    return new;
  end if;
  new.data := jsonb_set(new.data, '{delreq}', a);
  r := coalesce(new.data->>'rep', ''); c := coalesce(new.data->>'coord', '');
  if auth.uid() is null
     and ((r <> 'orel' and r <> coalesce(a->>'fbRep', ''))
       or (c <> '' and c <> 'orel' and c <> coalesce(a->>'fbCoord', ''))) then
    -- the sync brought a different person than Fireberry had at the request: someone changed it there, Fireberry wins
    new.data := new.data - 'delreq';
    return new;
  end if;
  new.data := jsonb_set(new.data, '{rep}', '"orel"');
  if coalesce(a->>'prevCoord', '') <> '' then new.data := jsonb_set(new.data, '{coord}', '"orel"'); end if;
  return new;
end $$;
drop trigger if exists app_leads_b0_delreq on public.app_leads;
create trigger app_leads_b0_delreq before update on public.app_leads
  for each row execute function private.app_leads_delreq_guard();
-- an insert never carries a request (a restored lead keeps the one it had: mgr_restore runs as myside.restore)
create or replace function private.app_leads_delreq_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('myside.restore', true) = '1' or current_setting('myside.delreq', true) = '1' then return new; end if;
  if new.data ? 'delreq' then new.data := new.data - 'delreq'; end if;
  return new;
end $$;
drop trigger if exists app_leads_b0_delreq_ins on public.app_leads;
create trigger app_leads_b0_delreq_ins before insert on public.app_leads
  for each row execute function private.app_leads_delreq_ins();

-- ---------------------------------------------------------------- the request (team)
create or replace function public.lead_del_request(p_id text, p_why text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; a jsonb; prev jsonb; who text; me text; why text; at timestamptz := now(); note jsonb; nm text;
begin
  if not coalesce(private.is_allowed(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_.-]{1,80}$' then raise exception 'not_found' using errcode = 'P0002'; end if;
  select l.data into d from public.app_leads l where l.id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.can_see_lead(d->>'rep', d->>'coord', d) then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(d->'delreq') = 'object' then
    return jsonb_build_object('already', true, 'data', d);
  end if;
  who := coalesce(nullif(private.my_name(), ''), 'צוות');
  me := (select x from unnest(private.my_personas()) x where x in (d->>'rep', d->>'coord') limit 1);
  me := coalesce(me, (private.my_personas())[1]);
  why := nullif(btrim(left(regexp_replace(coalesce(p_why, ''), '\s+', ' ', 'g'), 300)), '');
  prev := d->'asg';
  a := jsonb_build_object('at', at, 'by', auth.uid(), 'byName', who, 'byP', me, 'why', why,
    'prevRep', d->'rep', 'prevCoord', d->'coord', 'prevAsg', case when jsonb_typeof(prev) = 'object' then prev end,
    -- what Fireberry had: a hand-over kept its own snapshot (the row then shows our person, not Fireberry's)
    'fbRep',   case when jsonb_typeof(prev) = 'object' then prev->'fbRep'   else coalesce(d->'rep',   'null') end,
    'fbCoord', case when jsonb_typeof(prev) = 'object' then prev->'fbCoord' else coalesce(d->'coord', 'null') end);
  note := jsonb_build_object('t', to_char(at at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'), 'at', at,
    'x', 'בקשת מחיקה מ' || who || coalesce(': ' || why, '') || '. הליד הועבר לאוראל (מנהל מערכת)');
  d := (d - 'asg') || jsonb_build_object('rep', 'orel', 'delreq', a);
  if coalesce(d->>'coord', '') <> '' then d := d || jsonb_build_object('coord', 'orel'); end if;
  d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(note));
  perform set_config('myside.delreq', '1', true);
  perform set_config('myside.asg', '1', true);
  update public.app_leads set data = d where id = p_id;
  perform set_config('myside.asg', '', true);
  perform set_config('myside.delreq', '', true);
  begin
    nm := coalesce(nullif(btrim(left(d->>'name', 60)), ''), 'לקוח');
    perform private.nf_send('delreq', 'delreq:' || p_id || ':' || at::text, array['orel'], p_id,
      '🗑 בקשת מחיקה: ' || nm, 'מ' || who || coalesce(' · ' || left(why, 120), '') || ' · הליד עבר אליך', '/#client-' || p_id);
    perform private.push_fire();
  exception when others then raise warning 'lead_del_request notify: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'data', d);
end $$;

-- ---------------------------------------------------------------- give it back (managers)
create or replace function public.lead_del_return(p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; a jsonb; who text; at timestamptz := now(); note jsonb; to_p text; to_nm text;
begin
  if not coalesce(private.is_manager(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select l.data into d from public.app_leads l where l.id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  a := d->'delreq';
  if a is null or jsonb_typeof(a) <> 'object' then raise exception 'no_request' using errcode = '22023'; end if;
  who := coalesce(nullif(private.my_name(), ''), 'מנהל');
  to_p := coalesce(nullif(a->>'prevRep', ''), nullif(a->>'prevCoord', ''));
  select coalesce(nullif(btrim(p.full_name), ''), to_p) into to_nm from public.profiles p
   where p.active and to_p = any(p.app_users) order by p.created_at limit 1;
  note := jsonb_build_object('t', to_char(at at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'), 'at', at,
    'x', 'בקשת המחיקה נדחתה, הליד הוחזר' || coalesce(' אל ' || coalesce(to_nm, to_p), '') || ' (' || who || ')');
  d := (d - 'delreq') || jsonb_build_object('rep', a->'prevRep', 'coord', a->'prevCoord');
  if jsonb_typeof(a->'prevAsg') = 'object' then d := d || jsonb_build_object('asg', a->'prevAsg'); end if;
  d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(note));
  perform set_config('myside.delreq', '1', true);
  perform set_config('myside.asg', '1', true);
  update public.app_leads set data = d where id = p_id;
  perform set_config('myside.asg', '', true);
  perform set_config('myside.delreq', '', true);
  -- the person who asked hears that the client is back with them (kind 'delreq')
  begin
    if coalesce(a->>'byP', '') <> '' and a->>'byP' not in ('orel', 'or') then
      perform private.nf_send('delreq', 'delret:' || p_id || ':' || at::text, array[a->>'byP'], p_id,
        '↩️ הליד הוחזר אליך: ' || coalesce(nullif(btrim(left(d->>'name', 60)), ''), 'לקוח'),
        'בקשת המחיקה לא אושרה · מ' || who, '/#client-' || p_id);
      perform private.push_fire();
    end if;
  exception when others then raise warning 'lead_del_return notify: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'data', d, 'name', coalesce(to_nm, to_p));
end $$;

revoke all on function private.app_leads_delreq_guard(), private.app_leads_delreq_ins() from public, anon, authenticated;
revoke all on function public.lead_del_request(text, text), public.lead_del_return(text) from public, anon;
grant execute on function public.lead_del_request(text, text), public.lead_del_return(text) to authenticated;

notify pgrst, 'reload schema';
commit;

-- check: both functions exist, the guard is on (should be 2 / 2)
select (select count(*) from pg_proc where proname in ('lead_del_request', 'lead_del_return')) fns,
       (select count(*) from pg_trigger where tgname in ('app_leads_b0_delreq', 'app_leads_b0_delreq_ins')) triggers;
