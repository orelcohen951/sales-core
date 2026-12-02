-- 0051 (security audit 2026-11-20, Orel approved the low findings): three hardening fixes.
--   1. Booking links expire. New links carry their expiry: s = <8 hex: unix seconds of expiry><32 hex HMAC of 'book|lead|exp'>,
--      valid 14 days from when the message is filled. Links already sent (32 hex, no expiry) keep working until 2026-12-04.
--   2. invite-link may not issue a password-reset link for an admin account (invite_target, service role only).
--   3. The AI plan reader's hourly limit is kept in the database (ai_plan_hit), not in one function instance's memory.

-- 1. booking links ---------------------------------------------------------------------------------------------------
create or replace function private.book_sig2(p_lead text, p_exp bigint) returns text
language sql stable security definer set search_path = '' as $$
  select substr(encode(extensions.hmac(convert_to('book|' || p_lead || '|' || p_exp::text, 'UTF8'),
                                       convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'book_secret'), 'UTF8'),
                                       'sha256'), 'hex'), 1, 32)
$$;
revoke all on function private.book_sig2(text, bigint) from public, anon, authenticated;

-- 'ok' | 'bad_link' | 'expired'
create or replace function private.book_check(p_lead text, p_sig text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e bigint;
begin
  if p_lead is null or p_sig is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' then return 'bad_link'; end if;
  if p_sig ~ '^[0-9a-f]{40}$' then
    e := ('x' || substr(p_sig, 1, 8))::bit(32)::bigint;
    if substr(p_sig, 9) <> private.book_sig2(p_lead, e) then return 'bad_link'; end if;
    if e < extract(epoch from now()) then return 'expired'; end if;
    return 'ok';
  end if;
  if p_sig ~ '^[0-9a-f]{32}$' then                     -- links sent before 0051
    if p_sig <> private.book_sig(p_lead) then return 'bad_link'; end if;
    if now() >= timestamptz '2026-12-04 00:00:00+02' then return 'expired'; end if;
    return 'ok';
  end if;
  return 'bad_link';
end $$;
revoke all on function private.book_check(text, text) from public, anon, authenticated;

create or replace function private.book_url(p_lead text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e bigint := floor(extract(epoch from now() + interval '14 days'))::bigint;
begin
  if p_lead is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' then return null; end if;
  return 'https://myside-live.pages.dev/book?l=' || p_lead || '&s=' || lpad(to_hex(e), 8, '0') || private.book_sig2(p_lead, e);
end $$;
revoke all on function private.book_url(text) from public, anon, authenticated;

-- the page's two calls, now through book_check
create or replace function public.book_info(p_lead text, p_sig text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text; w record; nm text; mine record;
begin
  v := private.book_check(p_lead, p_sig);
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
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
declare v text; w record; nm text; l timestamp;
begin
  v := private.book_check(p_lead, p_sig);
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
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


-- 2. invite-link: what kind of account an email belongs to (service role only) ------------------------------------
create or replace function public.invite_target(p_email text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('exists', u.id is not null, 'role', p.role, 'active', coalesce(p.active, false),
                            'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'))
  from (select 1) x
  left join auth.users u on lower(u.email) = lower(btrim(p_email))
  left join public.profiles p on p.id = u.id
$$;
revoke all on function public.invite_target(text) from public, anon, authenticated;
grant execute on function public.invite_target(text) to service_role;

-- 3. AI plan reader: 40 reads per user per hour, counted in the database -------------------------------------------
create table if not exists private.ai_hits (user_id uuid not null, at timestamptz not null default now());
create index if not exists ai_hits_user_at on private.ai_hits (user_id, at);
alter table private.ai_hits enable row level security;
revoke all on private.ai_hits from public, anon, authenticated;

create or replace function public.ai_plan_hit() returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('ai|' || me::text));
  delete from private.ai_hits where at < now() - interval '1 day';
  if (select count(*) from private.ai_hits where user_id = me and at > now() - interval '1 hour') >= 40 then return false; end if;
  insert into private.ai_hits(user_id) values (me);
  return true;
end $$;
revoke all on function public.ai_plan_hit() from public, anon;
grant execute on function public.ai_plan_hit() to authenticated;
