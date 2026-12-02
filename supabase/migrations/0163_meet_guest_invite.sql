-- 0163 זימון גוגל במייל לאורח מחוץ למשרד בקביעת פגישה
-- Orel 2026-11-30: "תעשה שאוכל לשלוח זימון לגוגל דרך מייל ברגע שקובעים פגישה למישהו שהוא מחוץ למשרד
--   אז נשים מייל שלו והוא יקבל זימון".
--
-- * app_meets.guest_email: one optional address per meeting (the client or anyone outside the office).
--   guest_at: when it was last set or cleared (also marks "this meeting had a guest once", so clearing removes the guest).
-- * meet_guest(p_id, p_email): sets / clears it. Same access as meet_move (who booked it, the seller, managers) and
--   can_see_lead. The booking card calls it right after meet_book, so meet_book itself is unchanged.
-- * Google (0120 worker): the guest is added as an attendee on ONE copy of the event, the "carrier": the seller's own
--   calendar when connected, otherwise Orel's, otherwise any connected copy. Google emails the invite from that
--   account (worker now sends sendUpdates=all; events without attendees send no email, so nothing else changes).
--   The carrier copy is client-facing: no phone and no system link in it. Time change / other seller -> Google sends
--   the update; cancel -> Google sends the cancellation.
--   The carrier copy is kept even when Fireberry has the same meeting (the 30-minute duplicate rule), so the guest
--   does not get a cancel + new invite when the meeting is also typed into Fireberry.
-- * Meetings without a guest: body unchanged (same hash) -> no rewrite of existing events.

alter table public.app_meets add column if not exists guest_email text;
alter table public.app_meets add column if not exists guest_at timestamptz;

create or replace function private.gcal_want() returns table(meet_id uuid, user_id uuid, body jsonb)
language sql stable security definer set search_path = '' as $$
  with c as (
    select m.id mid, p.id uid, p.app_users pu, m.owner, m.subject, m.zoom, m.lead_id, m.atype, m.start_at, m.end_at,
           m.guest_email, m.guest_at, l.data->>'name' lname, l.data->>'phone' lphone,
           exists (select 1 from public.fb_meet_dash f
                    where f.lead = m.lead_id and f.owner = any(p.app_users) and coalesce(f.status, '') <> '2'
                      and coalesce(f.subject, '') !~* '^\s*cancell?ed'
                      and f.start_at between m.start_at - interval '30 minutes' and m.start_at + interval '30 minutes') dup,
           row_number() over (partition by m.id order by (m.owner = any(p.app_users)) desc, ('orel' = any(p.app_users)) desc, p.id) rn
    from public.app_meets m
    join public.app_leads l on l.id = m.lead_id
    cross join public.gcal_cfg cf
    join public.profiles p on p.active and (m.owner = any(p.app_users) or p.app_users && cf.copy_to)
    join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
    where cf.id = 1 and m.status = 'set' and m.end_at > now() - interval '1 day'),
  w as (select c.*, (c.rn = 1 and c.guest_at is not null) carrier,
               case c.owner when 'dana' then 'מור' when 'michal' then 'שון' when 'yossi' then 'שניר' when 'orel' then 'אוראל' when 'or' then 'אור' else c.owner end oname,
               to_char(c.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS') s,
               to_char(c.end_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS') e
        from c where not c.dup or (c.rn = 1 and c.guest_at is not null))
  select w.mid, w.uid,
    case when w.carrier and w.guest_email is not null then
      -- the copy the guest sees (client-facing)
      jsonb_build_object(
        'summary', left((case w.atype when '307' then 'פגישת תכנון' else 'פגישת אפיון' end) || ' · My Side'
                        || coalesce(' · ' || nullif(regexp_replace(coalesce(w.lname, ''), '\s+', ' ', 'g'), ''), ''), 250),
        'location', case when w.zoom then 'זום' else 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7' end,
        'description', concat_ws(E'\n',
          'פגישה עם ' || case w.owner when 'or' then 'אור דמרי' else w.oname end || ' מ-My Side.',
          case when w.zoom then 'הפגישה בזום. הקישור יישלח בנפרד.' else 'כתובת: דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7.' end),
        'start', jsonb_build_object('dateTime', w.s, 'timeZone', 'Asia/Jerusalem'),
        'end', jsonb_build_object('dateTime', w.e, 'timeZone', 'Asia/Jerusalem'),
        'status', 'confirmed',
        'attendees', jsonb_build_array(jsonb_build_object('email', w.guest_email)),
        'guestsCanInviteOthers', false, 'guestsCanSeeOtherGuests', false,
        'extendedProperties', jsonb_build_object('private', jsonb_build_object('myside', w.mid::text)))
    else
      jsonb_build_object(
        'summary', left(coalesce(w.subject, 'פגישה') || case when w.owner = any(w.pu) then '' else ' · ' || w.oname end, 250),
        'location', case when w.zoom then 'זום' else 'דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7' end,
        'description', concat_ws(E'\n',
          'לקוח: ' || nullif(w.lname, ''),
          'טלפון: ' || nullif(w.lphone, ''),
          'כרטיס במערכת: https://myside-live.pages.dev/#client-' || w.lead_id,
          'נוצר אוטומטית ממערכת My Side. שינוי או ביטול: רק במערכת.'),
        'start', jsonb_build_object('dateTime', w.s, 'timeZone', 'Asia/Jerusalem'),
        'end', jsonb_build_object('dateTime', w.e, 'timeZone', 'Asia/Jerusalem'),
        'status', 'confirmed',
        'extendedProperties', jsonb_build_object('private', jsonb_build_object('myside', w.mid::text)))
      -- guest removed: the carrier copy drops the attendee (Google tells them it was cancelled)
      || case when w.carrier then jsonb_build_object('attendees', '[]'::jsonb) else '{}'::jsonb end
    end
  from w
$$;
revoke all on function private.gcal_want() from public, anon, authenticated;

-- set / clear the guest. Returns where the invite goes from (the carrier's name) or via = null when no calendar is connected.
create or replace function public.meet_guest(p_id uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.app_meets; em text; via text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into m from public.app_meets x where x.id = p_id and x.status = 'set'
     and (x.created_by = auth.uid() or x.owner = any(private.my_personas()) or private.sees_all())
   for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.app_leads x where x.id = m.lead_id and private.can_see_lead(x.rep, x.coord, x.data)) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  em := nullif(lower(btrim(coalesce(p_email, ''))), '');
  if em is not null and (length(em) > 200 or em !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$') then
    raise exception 'bad_email' using errcode = '22023'; end if;
  if em is not distinct from m.guest_email then
    null;   -- nothing changed
  elsif (select count(*) from public.app_meets x where x.guest_at > now() - interval '1 day'
           and (x.created_by = auth.uid() or x.owner = any(private.my_personas()))) >= 40 then
    raise exception 'rate_limited' using errcode = '54000';
  else
    update public.app_meets set guest_email = em, guest_at = now() where id = m.id;   -- the app_meets trigger wakes the Google worker
  end if;

  select case when m.owner = any(p.app_users) then
              case m.owner when 'dana' then 'מור' when 'michal' then 'שון' when 'yossi' then 'שניר' when 'orel' then 'אוראל' when 'or' then 'אור' else m.owner end
              when 'orel' = any(p.app_users) then 'אוראל' else coalesce(nullif(p.full_name, ''), 'יומן מחובר') end
    into via
    from public.profiles p
    join public.gcal_acct a on a.user_id = p.id and a.err is distinct from 'revoked'
    cross join public.gcal_cfg cf
   where cf.id = 1 and cf.on_ and p.active and (m.owner = any(p.app_users) or p.app_users && cf.copy_to)
   order by (m.owner = any(p.app_users)) desc, ('orel' = any(p.app_users)) desc, p.id
   limit 1;
  return jsonb_build_object('ok', true, 'email', em, 'via', via);
end $$;
revoke all on function public.meet_guest(uuid, text) from public, anon;
grant execute on function public.meet_guest(uuid, text) to authenticated;

-- check (one row, all true)
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_meets' and column_name = 'guest_email') as guest_col_ok,
  to_regprocedure('public.meet_guest(uuid, text)') is not null as meet_guest_ok,
  (select count(*) from private.gcal_want()) >= 0 as gcal_want_ok,
  position('attendees' in pg_get_functiondef('private.gcal_want()'::regprocedure)) > 0 as carrier_ok;
