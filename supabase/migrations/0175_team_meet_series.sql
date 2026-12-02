-- 0175 פגישה קבועה: ישיבה פנימית שחוזרת כל שבוע / שבועיים / חודש
-- Orel 2026-11-30: "תוסיף גם אופציה שאפשר לעשות 'פגישה קבועה' ביומן" + "שלא נצטרך לקבוע כל שבוע".
--
-- * team_meet_book_series(...same as team_meet_book..., p_freq 'w' | '2w' | 'm', p_until date): one row per occurrence
--   in app_team_meets (so the calendar, busy checks and cancel work as for any internal meeting), all sharing
--   series_id = the first row's id, series_rule = p_freq. Up to 26 occurrences and 180 days ahead.
--   Monthly = same day of the month; a month without that day (31st) is skipped, as in Google.
-- * team_meet_cancel (0129) still cancels one occurrence. team_meet_cancel_series(p_id) cancels every occurrence from now on.
-- * team_meet_guests (0166) on any occurrence sets the guests of the whole series.
-- * Google (0120 worker): a series is ONE recurring event per participant (event id 'ms' + first row id, RRULE with COUNT,
--   EXDATE for cancelled occurrences), so guests get one invite for the series, not one per week. Single meetings unchanged
--   (same body, same hash -> no rewrite).
-- * team_meet_list: adds series_id (12th) and series_rule (13th). Keeps 0165's limited_role() line.

alter table public.app_team_meets add column if not exists series_id uuid;
alter table public.app_team_meets add column if not exists series_rule text check (series_rule in ('w', '2w', 'm'));
create index if not exists app_team_meets_series on public.app_team_meets(series_id) where series_id is not null;

create or replace function public.team_meet_book_series(p_kind text, p_title text, p_date date, p_time text, p_dur int, p_who text[],
                                                        p_zoom boolean, p_note text, p_freq text, p_until date)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st timestamptz; w text[]; me text; ttl text; nt text; sid uuid; d date; i int := 0; k int := 0; n int := 0; dts date[] := '{}';
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.limited_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_kind, '') not in ('team', 'training', 'personal', 'work', 'other') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if coalesce(p_freq, '') not in ('w', '2w', 'm') then raise exception 'bad_freq' using errcode = '22023'; end if;
  if p_date is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):(00|15|30|45)$' or p_dur is null or p_dur < 15 or p_dur > 600 then
    raise exception 'bad_time' using errcode = '22023'; end if;
  st := (p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Jerusalem';
  if st < now() - interval '5 minutes' or st > now() + interval '180 days' then raise exception 'bad_time' using errcode = '22023'; end if;
  if p_until is null or p_until <= p_date or p_until > (now() at time zone 'Asia/Jerusalem')::date + 180 then
    raise exception 'bad_until' using errcode = '22023'; end if;
  select array_agg(distinct x order by x) into w from unnest(coalesce(p_who, '{}')) x where x = any(private.tm_personas());
  if w is null or cardinality(w) < 1 or cardinality(w) > 12 or cardinality(w) <> (select count(distinct x) from unnest(p_who) x) then
    raise exception 'bad_who' using errcode = '22023'; end if;
  if (select count(distinct coalesce(m.series_id, m.id)) from public.app_team_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 minute') >= 6
  or (select count(*) from public.app_team_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 day') >= 150
  then raise exception 'rate_limited' using errcode = '54000'; end if;

  -- the dates (Google's RRULE gives the same ones)
  loop
    d := case p_freq when 'w' then p_date + 7 * i when '2w' then p_date + 14 * i else (p_date + make_interval(months => i))::date end;
    exit when d > p_until or k >= 26 or i > 40;
    if p_freq <> 'm' or extract(day from d) = extract(day from p_date) then dts := dts || d; k := k + 1; end if;
    i := i + 1;
  end loop;
  if cardinality(dts) < 2 then raise exception 'bad_until' using errcode = '22023'; end if;

  me := (select p from unnest(private.my_personas()) p order by p = 'orel' desc, p limit 1);
  ttl := left(coalesce(nullif(btrim(regexp_replace(p_title, '\s+', ' ', 'g')), ''), private.tm_kind(p_kind)), 120);
  nt := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
  sid := gen_random_uuid();
  foreach d in array dts loop
    st := (d::text || ' ' || p_time)::timestamp at time zone 'Asia/Jerusalem';
    insert into public.app_team_meets(id, kind, title, who, start_at, end_at, zoom, note, by_persona, created_by, series_id, series_rule)
    values (case when n = 0 then sid else gen_random_uuid() end, p_kind, ttl, w, st, st + make_interval(mins => p_dur),
            coalesce(p_zoom, false), nt, me, auth.uid(), sid, p_freq);
    n := n + 1;
  end loop;
  return jsonb_build_object('id', sid, 'title', ttl, 'who', w, 'count', n, 'last', dts[n]);
end $$;

-- every occurrence from now on: who booked it, or a manager (as team_meet_cancel)
create or replace function public.team_meet_cancel_series(p_id uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare s uuid; n int;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.limited_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select m.series_id into s from public.app_team_meets m where m.id = p_id and m.series_id is not null
     and (m.created_by = auth.uid() or private.sees_all());
  if s is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.app_team_meets m set status = 'cancel', cancelled_at = now(), cancelled_by = auth.uid()
   where m.series_id = s and m.status = 'set' and m.start_at > now();
  get diagnostics n = row_count;
  return n;
end $$;

-- guests (0166): on a series, every occurrence gets the same guests
create or replace function private.tm_series_guests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.series_id is not null and new.guests is distinct from old.guests and pg_trigger_depth() = 1 then
    update public.app_team_meets set guests = new.guests, guest_at = new.guest_at
     where series_id = new.series_id and id <> new.id and guests is distinct from new.guests;
  end if;
  return null;
end $$;
drop trigger if exists app_team_meets_series_guests on public.app_team_meets;
create trigger app_team_meets_series_guests after update of guests on public.app_team_meets
  for each row execute function private.tm_series_guests();

-- Google: single meetings exactly as 0166; a series = one recurring event (carried by its first row's id)
create or replace function private.gcal_want_team() returns table(meet_id uuid, user_id uuid, body jsonb)
language sql stable security definer set search_path = '' as $$
  with base as (   -- singles that matter now, and the first row of every series that still has an occurrence ahead
    select m.*,
           case when m.series_id is null then null else
             (select array_agg(to_char(x.start_at at time zone 'Asia/Jerusalem', 'YYYYMMDD"T"HH24MISS') order by x.start_at)
                from public.app_team_meets x where x.series_id = m.series_id and x.status <> 'set') end exd,
           case when m.series_id is null then null else (select count(*) from public.app_team_meets x where x.series_id = m.series_id) end cnt
    from public.app_team_meets m
    where (m.series_id is null and m.status = 'set' and m.end_at > now() - interval '1 day')
       or (m.series_id is not null and m.id = m.series_id
           and exists (select 1 from public.app_team_meets x where x.series_id = m.series_id and x.status = 'set' and x.end_at > now() - interval '1 day'))),
  c as (
    select b.*, p.id uid,
           row_number() over (partition by b.id order by (b.by_persona = any(p.app_users)) desc, ('orel' = any(p.app_users)) desc, p.id) rn
    from base b
    join public.profiles p on p.active and p.app_users && private.tm_logins(b.who)
    join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'),
  w as (select c.*, (c.rn = 1 and c.guest_at is not null) carrier, coalesce(cardinality(c.guests), 0) > 0 has_g,
               to_char(c.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS') s,
               to_char(c.end_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS') e from c)
  select w.id, w.uid, jsonb_build_object(
      'summary', left(w.title, 250),
      'location', case when w.zoom then 'זום' else 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7' end,
      'description', case when w.carrier and w.has_g then concat_ws(E'\n',
          private.tm_kind(w.kind) || ' · My Side',
          'משתתפים: ' || (select string_agg(private.tm_name(x), ', ') from unnest(w.who) x),
          nullif(w.note, ''),
          case when w.zoom then 'הפגישה בזום. הקישור יישלח בנפרד.' end)
        else concat_ws(E'\n',
          private.tm_kind(w.kind) || ' (פנימית, לא פגישה עם לקוח)',
          'משתתפים: ' || (select string_agg(private.tm_name(x), ', ') from unnest(w.who) x),
          'קבע/ה: ' || private.tm_name(w.by_persona),
          nullif(w.note, ''),
          'נוצר אוטומטית ממערכת My Side. שינוי או ביטול: רק במערכת.') end,
      'start', jsonb_build_object('dateTime', w.s, 'timeZone', 'Asia/Jerusalem'),
      'end', jsonb_build_object('dateTime', w.e, 'timeZone', 'Asia/Jerusalem'),
      'status', 'confirmed',
      'extendedProperties', jsonb_build_object('private', jsonb_build_object('myside', w.id::text)))
    || case when w.series_id is null then '{}'::jsonb else jsonb_build_object('recurrence',
         jsonb_build_array('RRULE:FREQ=' || case w.series_rule when 'm' then 'MONTHLY' else 'WEEKLY' end
                           || ';INTERVAL=' || case w.series_rule when '2w' then '2' else '1' end || ';COUNT=' || w.cnt)
         || case when w.exd is null then '[]'::jsonb
                 else jsonb_build_array('EXDATE;TZID=Asia/Jerusalem:' || array_to_string(w.exd, ',')) end) end
    || case when not w.carrier then '{}'::jsonb
            when w.has_g then jsonb_build_object(
              'attendees', (select jsonb_agg(jsonb_build_object('email', g)) from unnest(w.guests) g),
              'guestsCanInviteOthers', false, 'guestsCanSeeOtherGuests', true)
            else jsonb_build_object('attendees', '[]'::jsonb) end
  from w
$$;
revoke all on function private.gcal_want_team() from public, anon, authenticated;

-- the calendar: [id, start, end, who[], title, zoom, note, booked by (name), can cancel, kind, guests, series_id, series_rule]
create or replace function public.team_meet_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if; if private.limited_role() then return '[]'::jsonb; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array(m.id, m.start_at, m.end_at, m.who, m.title, m.zoom, m.note,
           private.tm_name(m.by_persona), m.created_by = auth.uid() or private.sees_all(), m.kind, m.guests, m.series_id, m.series_rule) order by m.start_at)
    from public.app_team_meets m where m.status = 'set' and m.start_at >= a and m.start_at < b), '[]'::jsonb);
end $$;

revoke all on function private.tm_series_guests() from public, anon, authenticated;
revoke all on function public.team_meet_book_series(text, text, date, text, int, text[], boolean, text, text, date), public.team_meet_cancel_series(uuid) from public, anon;
grant execute on function public.team_meet_book_series(text, text, date, text, int, text[], boolean, text, text, date), public.team_meet_cancel_series(uuid) to authenticated;

-- check (one row, all true)
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_team_meets' and column_name = 'series_id') as series_col_ok,
  to_regprocedure('public.team_meet_book_series(text, text, date, text, int, text[], boolean, text, text, date)') is not null as book_series_ok,
  to_regprocedure('public.team_meet_cancel_series(uuid)') is not null as cancel_series_ok,
  (select count(*) from private.gcal_want_team()) >= 0 as gcal_want_team_ok,
  position('private.limited_role()' in pg_get_functiondef('public.team_meet_list(date, date)'::regprocedure)) > 0 as keeps_0165_ok;
