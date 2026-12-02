-- ישיבות פנימיות ביומן (ישיבת צוות עם טוהר ומור וכו'): לא קשורות ללקוח ולכן לא נספרות כפגישה בשום מדד. לוחצים Run.
-- 0129 (Orel 2026-11-26): "תפתח ביומן אופציה לקבוע פגישה עם כמה אנשים במקביל משלנו ... לקבוע ישיבת צוות עם טוהר ומור לדוגמא".
-- Rules:
--   1. Internal meetings live in their OWN table, app_team_meets. They are never in app_meets / fb_meet_* / private.meet_*_all,
--      so no KPI, target, dashboard or "meetings today" count can ever see them (Orel's rule: a meeting counts only with a client).
--   2. Any team member books one for 1..12 people (calendar personas). Writes only through team_meet_book / team_meet_cancel.
--   3. Every participant sees it in the system calendar (team_meet_list) and gets it in their own Google Calendar (0120 worker):
--      only the participants, not gcal_cfg.copy_to. A participant in an internal meeting is busy: client booking (meet_book)
--      refuses that time for them (Or aside, as in 0114).
--   4. Nothing is written to Fireberry.
--   5. Orel 2026-11-26 ("תן גם אופציה לתת שם לכל פגישה. שיהיה סוג פגישה"): every internal meeting has a type (kind) and its own name
--      (title; empty -> the type's name).
-- Patches are made IN PLACE from the live definitions (meet_book, gcal_can, gcal_claim), so other threads' edits are kept.
begin;

create table if not exists public.app_team_meets(
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'team' check (kind in ('team', 'training', 'personal', 'work', 'other')),
  title        text not null,
  who          text[] not null,
  start_at     timestamptz not null,
  end_at       timestamptz not null,
  zoom         boolean not null default false,
  note         text,
  status       text not null default 'set' check (status in ('set', 'cancel')),
  by_persona   text,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  check (end_at > start_at)
);
create index if not exists app_team_meets_start on public.app_team_meets(start_at);
alter table public.app_team_meets enable row level security;
alter table public.app_team_meets force row level security;
revoke all on public.app_team_meets from public, anon, authenticated;   -- read through team_meet_list only
drop trigger if exists audit_app_team_meets on public.app_team_meets;
create trigger audit_app_team_meets after insert or update or delete on public.app_team_meets
  for each row execute function private.audit_write();

-- calendar personas that can sit in an internal meeting ('michal' = Shon's calendar column; his login may be 'omer')
create or replace function private.tm_personas() returns text[]
language sql immutable as $$ select array['shiran', 'dana', 'yossi', 'michal', 'mark', 'orel', 'or', 'tohar'] $$;
create or replace function private.tm_kind(k text) returns text
language sql immutable as $$
  select case k when 'team' then 'ישיבת צוות' when 'training' then 'הדרכה' when 'personal' then 'שיחה אישית'
                when 'work' then 'ישיבת עבודה' else 'פגישה פנימית' end $$;
create or replace function private.tm_name(p text) returns text
language sql immutable as $$
  select case p when 'shiran' then 'תמרה' when 'dana' then 'מור' when 'yossi' then 'שניר' when 'michal' then 'שון' when 'omer' then 'שון'
                when 'mark' then 'מארק' when 'orel' then 'אוראל' when 'or' then 'אור' when 'tohar' then 'טוהר' else p end $$;
-- the profile personas that a meeting's "who" stands for
create or replace function private.tm_logins(w text[]) returns text[]
language sql immutable as $$ select w || case when 'michal' = any(w) then array['omer'] else '{}'::text[] end $$;

create or replace function public.team_meet_book(p_kind text, p_title text, p_date date, p_time text, p_dur int, p_who text[], p_zoom boolean, p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st timestamptz; en timestamptz; w text[]; me text; r public.app_team_meets;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_kind, '') not in ('team', 'training', 'personal', 'work', 'other') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if p_date is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):(00|15|30|45)$' or p_dur is null or p_dur < 15 or p_dur > 600 then
    raise exception 'bad_time' using errcode = '22023'; end if;
  st := (p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Jerusalem';
  en := st + make_interval(mins => p_dur);
  if st < now() - interval '5 minutes' or st > now() + interval '180 days' then raise exception 'bad_time' using errcode = '22023'; end if;
  select array_agg(distinct x order by x) into w from unnest(coalesce(p_who, '{}')) x where x = any(private.tm_personas());
  if w is null or cardinality(w) < 1 or cardinality(w) > 12 or cardinality(w) <> (select count(distinct x) from unnest(p_who) x) then
    raise exception 'bad_who' using errcode = '22023'; end if;
  if (select count(*) from public.app_team_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 minute') >= 6
  or (select count(*) from public.app_team_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 day') >= 40
  then raise exception 'rate_limited' using errcode = '54000'; end if;
  me := (select p from unnest(private.my_personas()) p order by p = 'orel' desc, p limit 1);
  insert into public.app_team_meets(kind, title, who, start_at, end_at, zoom, note, by_persona, created_by)
  values (p_kind, left(coalesce(nullif(btrim(regexp_replace(p_title, '\s+', ' ', 'g')), ''), private.tm_kind(p_kind)), 120), w, st, en, coalesce(p_zoom, false),
          nullif(left(btrim(coalesce(p_note, '')), 1000), ''), me, auth.uid())
  returning * into r;
  return jsonb_build_object('id', r.id, 'title', r.title, 'who', r.who);
end $$;

-- cancel: who booked it, or a manager. The row stays, marked cancelled; Google events are removed by the worker.
create or replace function public.team_meet_cancel(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.app_team_meets m set status = 'cancel', cancelled_at = now(), cancelled_by = auth.uid()
   where m.id = p_id and m.status = 'set' and (m.created_by = auth.uid() or private.sees_all());
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  return true;
end $$;

-- the calendar: [id, start, end, who[], title, zoom, note, booked by (name), can cancel, kind]
create or replace function public.team_meet_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array(m.id, m.start_at, m.end_at, m.who, m.title, m.zoom, m.note,
           private.tm_name(m.by_persona), m.created_by = auth.uid() or private.sees_all(), m.kind) order by m.start_at)
    from public.app_team_meets m where m.status = 'set' and m.start_at >= a and m.start_at < b), '[]'::jsonb);
end $$;

revoke all on function private.tm_personas(), private.tm_kind(text), private.tm_name(text), private.tm_logins(text[]) from public, anon, authenticated;
revoke all on function public.team_meet_book(text, text, date, text, int, text[], boolean, text), public.team_meet_cancel(uuid),
  public.team_meet_list(date, date) from public, anon;
grant execute on function public.team_meet_book(text, text, date, text, int, text[], boolean, text), public.team_meet_cancel(uuid),
  public.team_meet_list(date, date) to authenticated;

-- ---------------------------------------------------------------- client booking: a participant in an internal meeting is busy
do $$
declare d text;
  sig constant regprocedure := 'public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure;
  a constant text := $b$p_owner <> 'or' and (exists (select 1 from public.app_meets m where m.owner = p_owner and m.status = 'set'$b$;
  z constant text := $b$p_owner <> 'or' and (exists (select 1 from public.app_team_meets t where t.status = 'set'   -- 0130 internal meetings
              and p_owner = any(private.tm_logins(t.who)) and t.start_at < en and t.end_at > st)
  or exists (select 1 from public.app_meets m where m.owner = p_owner and m.status = 'set'$b$;
begin
  d := pg_get_functiondef(sig);
  if position('0130 internal meetings' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '0130: meet_book busy check not found (run 0114 first)'; end if;
  execute replace(d, a, z);
end $$;

-- ---------------------------------------------------------------- Google Calendar (0120): participants only
-- same columns as private.gcal_want(); event id stays 'ms' + uuid hex (gcal_claim), so the Google reader (0122) skips it
create or replace function private.gcal_want_team() returns table(meet_id uuid, user_id uuid, body jsonb)
language sql stable security definer set search_path = '' as $$
  select m.id, p.id, jsonb_build_object(
      'summary', left(m.title, 250),
      'location', case when m.zoom then 'זום' else 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7' end,
      'description', concat_ws(E'\n',
        private.tm_kind(m.kind) || ' (פנימית, לא פגישה עם לקוח)',
        'משתתפים: ' || (select string_agg(private.tm_name(x), ', ') from unnest(m.who) x),
        'קבע/ה: ' || private.tm_name(m.by_persona),
        nullif(m.note, ''),
        'נוצר אוטומטית ממערכת My Side. שינוי או ביטול: רק במערכת.'),
      'start', jsonb_build_object('dateTime', to_char(m.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'), 'timeZone', 'Asia/Jerusalem'),
      'end', jsonb_build_object('dateTime', to_char(m.end_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'), 'timeZone', 'Asia/Jerusalem'),
      'status', 'confirmed',
      'extendedProperties', jsonb_build_object('private', jsonb_build_object('myside', m.id::text)))
  from public.app_team_meets m
  join public.profiles p on p.active and p.app_users && private.tm_logins(m.who)
  join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
  where m.status = 'set' and m.end_at > now() - interval '1 day'
$$;
revoke all on function private.gcal_want_team() from public, anon, authenticated;

do $$
declare d text; d0 text;
begin
  -- participants may connect their Google (Tamara, Shon as coordinator, Tohar, Mark)
  d := pg_get_functiondef('private.gcal_can(uuid)'::regprocedure);
  if position('''tohar'', ''mark''' in d) = 0 then
    d0 := d;
    d := replace(d, $a$array['dana', 'michal', 'yossi', 'orel', 'or']$a$, $a$array['dana', 'michal', 'yossi', 'orel', 'or', 'shiran', 'omer', 'tohar', 'mark']$a$);
    if d = d0 then raise exception '0130: gcal_can anchor not found'; end if;
    execute d;
  end if;
  -- the worker writes internal meetings too, and leaves old ones in the calendars like client meetings
  d := pg_get_functiondef('public.gcal_claim()'::regprocedure);
  if position('gcal_want_team' in d) = 0 then
    d0 := d;
    d := replace(d, 'from private.gcal_want() x', 'from (select * from private.gcal_want() union all select * from private.gcal_want_team()) x');
    d := replace(d, $a$(m.id is null or m.status <> 'set' or m.end_at > now() - interval '1 day')$a$,
      $a$(m.id is null or m.status <> 'set' or m.end_at > now() - interval '1 day')
      and not exists (select 1 from public.app_team_meets t where t.id = e.meet_id and t.status = 'set' and t.end_at <= now() - interval '1 day')$a$);
    if position('gcal_want_team' in d) = 0 or position('public.app_team_meets t where t.id = e.meet_id' in d) = 0 then
      raise exception '0130: gcal_claim anchors not found'; end if;
    execute d;
  end if;
end $$;

drop trigger if exists app_team_meets_gcal on public.app_team_meets;
create trigger app_team_meets_gcal after insert or update on public.app_team_meets
  for each statement execute function private.gcal_on_meet();

notify pgrst, 'reload schema';
commit;

-- check: should return true
select to_regclass('public.app_team_meets') is not null
   and position('0130 internal meetings' in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0
   and position('gcal_want_team' in pg_get_functiondef('public.gcal_claim()'::regprocedure)) > 0
   and position('''tohar''' in pg_get_functiondef('private.gcal_can(uuid)'::regprocedure)) > 0
   and not exists (select 1 from pg_views where schemaname = 'private' and viewname in ('meet_facts_all', 'meet_dash_all')
                   and definition ~ 'app_team_meets') as ok;
