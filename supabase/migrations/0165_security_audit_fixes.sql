-- 0165 תיקוני אבטחה מביקורת 30/11: נונה ומרק רק במסכים שלהם, עריכת ליד לא שלך = התראה לאוראל, אין העברת בעלות.
-- Security audit 2026-11-30 (report: https://claude.ai/artifact/YMm5qVCXLXxns67YnFratT), findings M1 + M2.
--
-- Orel 2026-11-30:
--   "נונה ומארק לא צריכים לראות התראות של כולם. מארק זה רק דשבורד יד 2, נונה זה רק הגביה"
--   on Snir editing clients that are not his: "תן לו לערוך אבל אני רוצה התראה על כל עריכה שנעשתה"
--
-- 1. private.limited_role(): Mark (app_role 'field') and Nona (app_role 'collect'), unless they are managers.
-- 2. app_state / app_events (shared app state: everyone's notifications, objections, projects, ...): only the team
--    (private.team_viewer(), 0157/0162) reads and writes them. Mark and Nona get nothing there; their own screens
--    (y2_* and collect_*) never read app_state.
-- 3. Team-wide readers that only checked is_allowed() answer Mark and Nona with an empty result (not an error, so the
--    app's pollers keep working): meet_due, resched_due, cal_team, team_meet_list, gcal_busy_range, center_month,
--    my_goal, my_agr. Done by injecting one line right after each function's existing is_allowed() gate, so the
--    rest of every function stays exactly as it is live. Mark's "יומן" therefore shows no team meetings.
-- 4. app_state history: every overwrite / delete of a shared key keeps the previous value (last 20 per key) in
--    private.app_state_hist, so a bad save (or a deliberate wipe) of notifs / pj / objections can be undone.
-- 5. app_leads, M1: a team member may still edit a client they can see but do not own (Snir on financial-planning
--    clients, task watchers, calendar peers), but
--      a) they cannot change its seller / coordinator (rep / coord stay as they were; lead_assign, delete requests and
--         the Fireberry sync are untouched: they run with myside.asg / myside.delreq / no login), and
--      b) every such edit sends Orel a notification (bell + phone, kind 'leadedit'): who, which client, what changed.
--         One notification per editor per client per 10 minutes, listing everything changed in that window's first
--         save (autosave can write many times a minute).
-- Fireberry is never read or written here. Nothing is sent to clients.
begin;

-- ---------------------------------------------------------------- 1. who is limited
create or replace function private.limited_role() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_personas a where a.id = any(private.my_personas()) and a.app_role in ('field', 'collect'))
     and not private.is_manager()
$$;
revoke all on function private.limited_role() from public, anon;
grant execute on function private.limited_role() to authenticated;

-- ---------------------------------------------------------------- 2. app_state / app_events: team only
alter policy app_state_read on public.app_state using (private.team_viewer());
alter policy app_state_insert on public.app_state with check (
  private.is_manager() or (private.team_viewer() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)));
alter policy app_state_update on public.app_state
  using (private.is_manager() or (private.team_viewer() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)))
  with check (private.is_manager() or (private.team_viewer() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)));
alter policy app_events_read on public.app_events using (private.team_viewer());
alter policy app_events_insert on public.app_events with check (
  private.team_viewer() and created_by = auth.uid() and private.is_persona((data ->> 'u')));

-- ---------------------------------------------------------------- 3. team-wide readers: empty for Mark / Nona
do $$
declare r record; d text; n text;
begin
  for r in select * from (values
      ('meet_due',        $e$jsonb_build_object('now', now(), 'items', '[]'::jsonb)$e$),
      ('resched_due',     $e$jsonb_build_object('now', now(), 'items', '[]'::jsonb)$e$),
      ('cal_team',        $e$'[]'::jsonb$e$),
      ('team_meet_list',  $e$'[]'::jsonb$e$),
      ('gcal_busy_range', $e$'[]'::jsonb$e$),
      ('center_month',    $e$'{}'::jsonb$e$),
      ('my_goal',         $e$'{}'::jsonb$e$),
      ('my_agr',          $e$jsonb_build_object('total', 0, 'own', '[]'::jsonb)$e$)
    ) v(fn, empty)
  loop
    select pg_get_functiondef(p.oid) into d
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = r.fn;
    if d is null then raise exception '0165: function public.% not found', r.fn; end if;
    if position('private.limited_role()' in d) > 0 then continue; end if;   -- already done (re-run)
    n := regexp_replace(d,
      '(if not private\.is_allowed\(\) then raise exception ''forbidden'' using errcode = ''42501''; end if;)',
      '\1 if private.limited_role() then return ' || r.empty || '; end if;');
    if n = d then raise exception '0165: gate not found in public.%', r.fn; end if;
    execute n;
  end loop;
end $$;

-- ---------------------------------------------------------------- 4. app_state history
create table if not exists private.app_state_hist (
  id bigserial primary key,
  key text not null,
  data jsonb,
  at timestamptz not null default now(),
  by uuid,
  op text not null
);
create index if not exists app_state_hist_key on private.app_state_hist(key, id desc);
alter table private.app_state_hist enable row level security;
revoke all on private.app_state_hist from public, anon, authenticated;

create or replace function private.app_state_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then return new; end if;
  insert into private.app_state_hist(key, data, by, op) values (old.key, old.data, auth.uid(), lower(tg_op));
  delete from private.app_state_hist h
   where h.key = old.key
     and h.id not in (select x.id from private.app_state_hist x where x.key = old.key order by x.id desc limit 20);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists app_state_keep on public.app_state;
create trigger app_state_keep before update or delete on public.app_state
  for each row execute function private.app_state_keep();

-- ---------------------------------------------------------------- 5a. app_leads: no owner change by non-owners
-- runs after app_leads_asg_guard and app_leads_b0_delreq (triggers fire in name order)
create or replace function private.app_leads_owner_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null
     or current_setting('myside.asg', true) = '1'
     or current_setting('myside.delreq', true) = '1'
     or current_setting('myside.restore', true) = '1'
     or private.sees_all()
     or private.can_write_lead(old.data ->> 'rep', old.data ->> 'coord') then
    return new;
  end if;
  if (new.data -> 'rep') is distinct from (old.data -> 'rep') or (new.data -> 'coord') is distinct from (old.data -> 'coord') then
    raise warning 'app_leads_owner_lock: % kept rep/coord of %', auth.uid(), old.id;
    new.data := jsonb_set(jsonb_set(new.data, '{rep}', coalesce(old.data -> 'rep', 'null'::jsonb)), '{coord}', coalesce(old.data -> 'coord', 'null'::jsonb));
  end if;
  return new;
end $$;
drop trigger if exists app_leads_b1_owner_lock on public.app_leads;
create trigger app_leads_b1_owner_lock before update on public.app_leads
  for each row execute function private.app_leads_owner_lock();

-- ---------------------------------------------------------------- 5b. app_leads: Orel hears about every such edit
create or replace function private.nf_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['newlead', 'assign', 'stale', 'wa', 'q', 'rs', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'team',
               'task_at', 'task_new', 'overdue', 'esign', 'deal', 'gantt', 'y2', 'delreq', 'leadedit']
$$;
-- 0162's defaults unchanged; 'leadedit' on for managers only (it is sent to Orel only)
create or replace function private.nf_def(r text, k text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when k not in (select unnest(private.nf_kinds())) then true
    when k = 'delreq'  then true
    when k = 'leadedit' then r = 'mgr'
    when r = 'mgr'     then k not in ('wa')
    when r = 'coord'   then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale')
    when r = 'coord_s' then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw')
    when r = 'sales'   then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue')
    when r = 'planner' then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue', 'deal')
    when r = 'office'  then k in ('deal', 'esign', 'gantt', 'task_at', 'task_new', 'overdue', 'team')
    when r = 'y2'      then k in ('y2', 'pre', 'task_at', 'task_new', 'overdue')
    when r = 'collect' then k in ('deal')
    else k in ('task_at', 'task_new', 'overdue') end
$$;

-- Hebrew names of the client fields people actually change; anything else is shown by its key
create or replace function private.lead_key_he(k text) returns text
language sql immutable set search_path = '' as $$
  select case k
    when 'name' then 'שם' when 'phone' then 'טלפון' when 'email' then 'אימייל' when 'stage' then 'שלב'
    when 'status' then 'סטטוס' when 'notes' then 'הערות' when 'cnotes' then 'הערות' when 'tasks' then 'משימות'
    when 'meet' then 'פגישה' when 'fp' then 'תכנון פיננסי' when 'deal' then 'עסקה' when 'contracts' then 'הסכמים'
    when 'docs' then 'מסמכים' when 'budget' then 'תקציב' when 'goal' then 'מטרה' when 'source' then 'מקור'
    when 'attended' then 'הגעה לפגישה' when 'done' then 'סגירה' when 'ss' then 'סטטוס חכם' when 'ssWhy' then 'סיבה'
    when 'q' then 'שאלון' when 'prods' then 'מוצרים' when 'sp' then 'ספקים' when 'ho' then 'העברות'
    else k end
$$;

create or replace function private.app_leads_edit_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare what text; who text; nm text; bucket text;
begin
  if auth.uid() is null
     or current_setting('myside.asg', true) = '1'
     or current_setting('myside.delreq', true) = '1'
     or current_setting('myside.restore', true) = '1'
     or private.sees_all()
     or private.can_write_lead(old.data ->> 'rep', old.data ->> 'coord') then
    return null;
  end if;
  -- what changed, without the keys the app or the sync rewrites on its own
  select string_agg(distinct private.lead_key_he(k), ', ') into what
    from (select jsonb_object_keys(new.data) k union select jsonb_object_keys(old.data)) z
   where k not in ('_ts', '_ord', 'touch', 'next', 'fb', 'fbx', 'noN', 'noAt', 'inqAt', 'ssAt', 'ssFb', 'mst', 'asg', 'delreq', 'rep', 'coord')
     and (new.data -> k) is distinct from (old.data -> k);
  if what is null then return null; end if;
  begin
    select coalesce(nullif(btrim(p.full_name), ''), 'משתמש') into who from public.profiles p where p.id = auth.uid();
    nm := coalesce(nullif(btrim(left(new.data ->> 'name', 60)), ''), 'לקוח');
    bucket := to_char(date_trunc('hour', now()) + floor(extract(minute from now()) / 10) * interval '10 minutes', 'YYYYMMDDHH24MI');
    perform private.nf_send('leadedit', 'leadedit:' || new.id || ':' || auth.uid() || ':' || bucket, array['orel'], new.id,
      '✏️ ' || coalesce(who, 'משתמש') || ' ערך/ה ליד שלא שלו/ה: ' || nm,
      'שינה/תה: ' || left(what, 200), '/#client-' || new.id);
    perform private.push_fire();
  exception when others then raise warning 'app_leads_edit_notify: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists app_leads_edit_notify on public.app_leads;
create trigger app_leads_edit_notify after update of data on public.app_leads
  for each row execute function private.app_leads_edit_notify();

revoke all on function private.app_state_keep(), private.app_leads_owner_lock(), private.app_leads_edit_notify() from public, anon, authenticated;

commit;
notify pgrst, 'reload schema';
