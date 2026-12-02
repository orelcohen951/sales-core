-- 0049 (Orel 2026-11-20): self-booking page for clients, opened from the WhatsApp link {book_link}.
-- Orel: "the link connects to each seller's calendar + always add two more busy hours so it looks busy".
-- Step 1 (now): availability comes from the meetings already in the system (Fireberry meetings) and earlier bookings.
-- Step 2 (later): Google Calendar of each seller.
--
-- How it works:
--   * every client gets a personal signed link: https://myside-live.pages.dev/book?l=<lead>&s=<signature>.
--     The signature is an HMAC with a vault secret, so nobody can guess another client's link.
--   * the page talks only to the Edge Function "book" (no login); the function calls book_info / book_take
--     with the service role. Nothing here is open to anon or to logged-in users directly.
--   * who the client books with: if the client already had a meeting -> a 45-minute meeting with that seller
--     ("meet"); otherwise a 15-minute call with the coordinator ("call").
--   * free times: Sun-Thu 09:00-19:00 (Israel), next 5 working days, from 2 hours from now, half-hour grid;
--     busy = that person's Fireberry meetings (not cancelled) + earlier bookings + 2 "busy" hours every day
--     (fixed per person per day, so the page looks the same on every visit).
--   * a booking: saved in book_reqs, a bell alert to that person ("to put in Fireberry"), and the no-answer /
--     no-show messages stop. Fireberry is never written.

create table if not exists public.book_reqs(
  id         bigserial primary key,
  lead       text not null,
  kind       text not null check (kind in ('call', 'meet')),
  owner      text not null,                  -- app persona (coord / seller)
  slot_at    timestamptz not null,
  mins       int  not null check (mins between 5 and 180),
  state      text not null default 'new' check (state in ('new', 'done', 'cancel')),
  created_at timestamptz not null default now()
);
create unique index if not exists book_reqs_slot on public.book_reqs(owner, slot_at) where state <> 'cancel';
create index if not exists book_reqs_lead on public.book_reqs(lead, created_at desc);
alter table public.book_reqs enable row level security;
alter table public.book_reqs force row level security;
revoke all on public.book_reqs from public, anon, authenticated;
grant select on public.book_reqs to authenticated;
drop policy if exists book_reqs_read on public.book_reqs;
create policy book_reqs_read on public.book_reqs for select to authenticated
  using (private.is_manager() or owner = any(private.my_personas()));
revoke all on sequence public.book_reqs_id_seq from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'book_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'book_secret', 'self-booking link signatures');
  end if;
end $$;

create or replace function private.book_sig(p_lead text) returns text
language sql stable security definer set search_path = '' as $$
  select substr(encode(extensions.hmac(convert_to('book|' || p_lead, 'UTF8'),
                                       convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'book_secret'), 'UTF8'),
                                       'sha256'), 'hex'), 1, 32)
$$;
revoke all on function private.book_sig(text) from public, anon, authenticated;

create or replace function private.book_url(p_lead text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_lead ~ '^[A-Za-z0-9_-]{1,80}$'
              then 'https://myside-live.pages.dev/book?l=' || p_lead || '&s=' || private.book_sig(p_lead) end
$$;
revoke all on function private.book_url(text) from public, anon, authenticated;

-- who the client books with, and for how long
create or replace function private.book_who(p_lead text, out kind text, out owner text, out mins int)
language plpgsql stable security definer set search_path = '' as $$
declare l record; s text;
begin
  select a.rep, a.coord, a.data into l from public.app_leads a where a.id = p_lead;
  if not found then return; end if;
  select m.seller into s from public.fb_meet_facts m where m.lead = p_lead and coalesce(m.seller, '') <> '' order by m.start_at desc nulls last limit 1;
  if s is not null then
    kind := 'meet'; owner := s; mins := 45;
  else
    kind := 'call'; mins := 15;
    owner := coalesce(nullif(l.coord, ''), nullif(l.data->>'coord', ''), nullif(l.rep, ''), nullif(l.data->>'rep', ''));
  end if;
end $$;
revoke all on function private.book_who(text) from public, anon, authenticated;

-- free start times for one person (Israel time grid, returned as timestamptz)
create or replace function private.book_free(p_owner text, p_mins int, p_from timestamptz, p_days int) returns setof timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare d date := (p_from at time zone 'Asia/Jerusalem')::date; got int := 0; hol date[]; h1 int; h2 int; t timestamp; ts timestamptz;
begin
  select coalesce(c.holidays, '{}') into hol from public.auto_config c where c.id = 1;
  while got < p_days and d < (p_from at time zone 'Asia/Jerusalem')::date + 21 loop
    if extract(dow from d) between 0 and 4 and not (d = any(coalesce(hol, '{}'))) then
      got := got + 1;
      -- the 2 daily "busy" hours: fixed per person and day, between 10:00 and 18:00
      h1 := 10 + abs(hashtext(p_owner || '|' || d::text || '|a')) % 8;
      h2 := 10 + abs(hashtext(p_owner || '|' || d::text || '|b')) % 8;
      if h2 = h1 then h2 := 10 + (h1 - 10 + 3) % 8; end if;
      t := d + time '09:00';
      while t + make_interval(mins => p_mins) <= d + time '19:00' loop
        ts := t at time zone 'Asia/Jerusalem';
        if ts >= p_from
           and extract(hour from t)::int not in (h1, h2)
           and not (extract(hour from t)::int + 1 in (h1, h2) and extract(minute from t) + p_mins > 60)
           and not exists (select 1 from public.fb_meet_facts m
                            where (m.seller = p_owner or m.coord = p_owner) and coalesce(m.status, '') <> '2' and m.start_at is not null
                              and m.start_at < ts + make_interval(mins => p_mins) + interval '15 minutes'
                              and m.start_at + interval '75 minutes' > ts)
           and not exists (select 1 from public.book_reqs b
                            where b.owner = p_owner and b.state <> 'cancel'
                              and b.slot_at < ts + make_interval(mins => p_mins)
                              and b.slot_at + make_interval(mins => b.mins) > ts)
        then return next ts; end if;
        t := t + interval '30 minutes';
      end loop;
    end if;
    d := d + 1;
  end loop;
end $$;
revoke all on function private.book_free(text, int, timestamptz, int) from public, anon, authenticated;

-- what the page shows (service role only: called by the Edge Function "book")
create or replace function public.book_info(p_lead text, p_sig text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w record; nm text; mine record;
begin
  if p_lead is null or p_sig is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' or p_sig !~ '^[0-9a-f]{32}$'
     or p_sig <> private.book_sig(p_lead) then
    return jsonb_build_object('ok', false, 'error', 'bad_link');
  end if;
  select * into w from private.book_who(p_lead);
  if w.owner is null then return jsonb_build_object('ok', false, 'error', 'bad_link'); end if;
  select btrim(coalesce(a.data->>'name', '')) into nm from public.app_leads a where a.id = p_lead;
  select b.slot_at, b.kind into mine from public.book_reqs b
   where b.lead = p_lead and b.state = 'new' and b.slot_at > now() order by b.created_at desc limit 1;
  return jsonb_build_object('ok', true, 'first', split_part(coalesce(nm, ''), ' ', 1), 'with', private.aw_name_of(w.owner),
    'kind', w.kind, 'mins', w.mins, 'booked', mine.slot_at,
    'slots', coalesce((select jsonb_agg(s order by s) from private.book_free(w.owner, w.mins, now() + interval '2 hours', 5) s), '[]'));
end $$;
revoke all on function public.book_info(text, text) from public, anon, authenticated;
grant execute on function public.book_info(text, text) to service_role;

create or replace function public.book_take(p_lead text, p_sig text, p_slot timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w record; nm text; l timestamp;
begin
  if p_lead is null or p_sig is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' or p_sig !~ '^[0-9a-f]{32}$'
     or p_sig <> private.book_sig(p_lead) then
    return jsonb_build_object('ok', false, 'error', 'bad_link');
  end if;
  select * into w from private.book_who(p_lead);
  if w.owner is null then return jsonb_build_object('ok', false, 'error', 'bad_link'); end if;
  -- at most 5 bookings per client per day (stops a script from filling the calendar)
  if (select count(*) from public.book_reqs b where b.lead = p_lead and b.created_at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  perform pg_advisory_xact_lock(hashtext('book|' || w.owner));
  if p_slot is null or not exists (select 1 from private.book_free(w.owner, w.mins, now() + interval '2 hours', 5) s where s = p_slot) then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  -- a new choice replaces the client's earlier one
  update public.book_reqs set state = 'cancel' where lead = p_lead and state = 'new' and slot_at > now();
  insert into public.book_reqs(lead, kind, owner, slot_at, mins) values (p_lead, w.kind, w.owner, p_slot, w.mins);
  select btrim(coalesce(a.data->>'name', '')) into nm from public.app_leads a where a.id = p_lead;
  l := p_slot at time zone 'Asia/Jerusalem';
  insert into public.auto_alerts(personas, lead_id, kind, body)
  values (array[w.owner], p_lead, 'book',
          coalesce(nullif(nm, ''), 'לקוח') || ' קבע/ה לבד ' || case w.kind when 'meet' then 'פגישה' else 'שיחה' end || ' ליום '
          || (array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from l)::int + 1]
          || ' ' || to_char(l, 'DD.MM') || ' בשעה ' || to_char(l, 'HH24:MI') || '. לרשום ב-Fireberry.');
  perform private.aw_stop(p_lead, null, '{noans,noshow}', false, 'הלקוח קבע מועד בעמוד הקביעה');
  return jsonb_build_object('ok', true, 'slot', p_slot, 'with', private.aw_name_of(w.owner), 'kind', w.kind, 'mins', w.mins);
end $$;
revoke all on function public.book_take(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.book_take(text, text, timestamptz) to service_role;

-- {book_link} in the WhatsApp texts: the client's personal link (a link typed in the settings, e.g. Calendly, still wins)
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
    'meet_wday', coalesce((array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''),
    -- one value for "day + date" (a Meta template may not put two variables side by side): "יום ראשון 23.11"
    'meet_when', coalesce('יום ' || (array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1]
                          || ' ' || to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),
    'book_link', coalesce(nullif(btrim(coalesce(vars->>'book_link', '')), ''), private.book_url(l->>'id'), ''));
  for k in select jsonb_object_keys(v) loop
    -- a link or detail from the settings that was never filled stays as {key}: auto_claim then skips the message
    -- ("חסר קישור או פרט בהגדרות") instead of sending a text with an empty line where the link should be
    continue when coalesce(v->>k, '') = '' and coalesce(vars, '{}') ? k;
    out := replace(out, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return out;
end $$;
