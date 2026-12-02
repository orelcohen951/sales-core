-- 0166 זימון גוגל במייל גם בישיבה פנימית
-- Orel 2026-11-30 (after 0163): "תוסיף את זה שיהיה יותר למעלה וברור ותוסיף את זה גם לישיבה פנימית".
--
-- * app_team_meets.guests: up to 10 emails of people outside the office; guest_at: last set/cleared.
-- * team_meet_guests(p_id, p_emails): sets / clears them. Who booked it, a participant, or a manager.
--   The card calls it right after team_meet_book (team_meet_book unchanged).
-- * Google: same as 0163. The guests are attendees on ONE participant's copy (the "carrier": whoever booked it if they
--   take part and are connected, else Orel, else the first connected participant). The worker already sends
--   sendUpdates=all (0163), so Google emails the invite / update / cancellation. The carrier copy shows the kind,
--   participants and note, without the "internal" / "change only in the system" lines.
-- * team_meet_list: adds guests as the 11th item (the card shows them).
-- * Meetings without guests: body unchanged (same hash) -> no rewrite of existing events.
-- * Runs after 0165 (security): team_meet_list keeps 0165's limited_role() line (Mark / Nona get '[]'), and
--   team_meet_guests does the same for them. Numbered 0166 (was 0164) so it runs after 0165.

alter table public.app_team_meets add column if not exists guests text[];
alter table public.app_team_meets add column if not exists guest_at timestamptz;

create or replace function private.gcal_want_team() returns table(meet_id uuid, user_id uuid, body jsonb)
language sql stable security definer set search_path = '' as $$
  with c as (
    select m.*, p.id uid,
           row_number() over (partition by m.id order by (m.by_persona = any(p.app_users)) desc, ('orel' = any(p.app_users)) desc, p.id) rn
    from public.app_team_meets m
    join public.profiles p on p.active and p.app_users && private.tm_logins(m.who)
    join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
    where m.status = 'set' and m.end_at > now() - interval '1 day'),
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
    || case when not w.carrier then '{}'::jsonb
            when w.has_g then jsonb_build_object(
              'attendees', (select jsonb_agg(jsonb_build_object('email', g)) from unnest(w.guests) g),
              'guestsCanInviteOthers', false, 'guestsCanSeeOtherGuests', true)
            else jsonb_build_object('attendees', '[]'::jsonb) end
  from w
$$;
revoke all on function private.gcal_want_team() from public, anon, authenticated;

create or replace function public.team_meet_guests(p_id uuid, p_emails text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.app_team_meets; g text[]; x text; via text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.limited_role() then return jsonb_build_object('ok', false); end if;
  select * into m from public.app_team_meets t where t.id = p_id and t.status = 'set'
     and (t.created_by = auth.uid() or private.sees_all() or private.tm_logins(t.who) && private.my_personas())
   for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct e order by e), '{}') into g
    from (select lower(btrim(y)) e from unnest(coalesce(p_emails, '{}')) y) q where e <> '';
  if cardinality(g) > 10 then raise exception 'too_many' using errcode = '22023'; end if;
  foreach x in array g loop
    if length(x) > 200 or x !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then
      raise exception 'bad_email' using errcode = '22023'; end if;
  end loop;
  if cardinality(g) = 0 then g := null; end if;
  if g is distinct from m.guests then
    if (select count(*) from public.app_team_meets t where t.guest_at > now() - interval '1 day' and t.created_by = auth.uid()) >= 40 then
      raise exception 'rate_limited' using errcode = '54000'; end if;
    update public.app_team_meets set guests = g, guest_at = now() where id = m.id;   -- its trigger (0129) wakes the Google worker
  end if;

  select case when m.by_persona = any(p.app_users) then private.tm_name(m.by_persona)
              when 'orel' = any(p.app_users) then 'אוראל' else coalesce(nullif(p.full_name, ''), 'יומן מחובר') end
    into via
    from public.profiles p
    join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
    cross join public.gcal_cfg cf
   where cf.id = 1 and cf.on_ and p.active and p.app_users && private.tm_logins(m.who)
   order by (m.by_persona = any(p.app_users)) desc, ('orel' = any(p.app_users)) desc, p.id
   limit 1;
  return jsonb_build_object('ok', true, 'guests', to_jsonb(g), 'via', via);
end $$;
revoke all on function public.team_meet_guests(uuid, text[]) from public, anon;
grant execute on function public.team_meet_guests(uuid, text[]) to authenticated;

-- the calendar: [id, start, end, who[], title, zoom, note, booked by (name), can cancel, kind, guests]
create or replace function public.team_meet_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if; if private.limited_role() then return '[]'::jsonb; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array(m.id, m.start_at, m.end_at, m.who, m.title, m.zoom, m.note,
           private.tm_name(m.by_persona), m.created_by = auth.uid() or private.sees_all(), m.kind, m.guests) order by m.start_at)
    from public.app_team_meets m where m.status = 'set' and m.start_at >= a and m.start_at < b), '[]'::jsonb);
end $$;

-- check (one row, all true)
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_team_meets' and column_name = 'guests') as guests_col_ok,
  to_regprocedure('public.team_meet_guests(uuid, text[])') is not null as team_guests_ok,
  (select count(*) from private.gcal_want_team()) >= 0 as gcal_want_team_ok,
  position('m.guests' in pg_get_functiondef('public.team_meet_list(date, date)'::regprocedure)) > 0 as list_ok,
  position('private.limited_role()' in pg_get_functiondef('public.team_meet_list(date, date)'::regprocedure)) > 0 as keeps_0165_ok;
