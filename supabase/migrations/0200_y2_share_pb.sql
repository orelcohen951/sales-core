-- 0200 מארק: דף נכס ללקוח בלחיצה (קישור אישי + וואטסאפ מהקו הרשמי, מתחיל במצב בדיקה) + תזכורת פינוי בינוי 30 יום
-- Orel 2026-12-02: "תעשה את הai שקורא, חישוב תשואה אוטומטי, תזכורת למארק, ודף נכס ללקוח בלחיצה, סינון ומונה של נכסים שחסרים בהם".
-- (The AI tabu reader, the yield and the filter live in the app + Edge Function y2-ai; nothing for them here.)
--   y2_shares       one row per client page: a random token, the property, the client (optional), a SNAPSHOT of what the client
--                   may see (built by the app: no seller phone, no sale reason, no owner deadline, no negotiation, no tabu owners)
--                   with 30-day signed links to the photos / videos, expiry, views.
--   y2_share_get    the ONLY anon entry point: token -> snapshot (while not expired). The first open writes "הלקוח פתח" to the feed.
--   y2_share_cfg    WhatsApp mode for the page link: 'test' (default) = every message goes ONLY to test_phone (Orel), 'live' = to the
--                   client, 'off' = nothing. Orel switches: update public.y2_share_cfg set mode = 'live';
--   y2_share_wa_prep / y2_share_wa_log   used by Edge Function y2-share (Verify JWT ON) with the caller's token.
--   private.y2_pb_tick (daily 08:15 Israel): a pinui-binui property whose "תאריך עדכון אחרון" is 30+ days old -> Mark gets a
--                   notification (kind y2), once a week while it stays old.
begin;

create table if not exists public.y2_shares(
  token      text primary key check (token ~ '^[A-Za-z0-9_-]{20,40}$'),
  prop_id    uuid not null references public.y2_props(id) on delete cascade,
  lead       text references public.y2_clients(lead) on delete set null,
  snap       jsonb not null check (jsonb_typeof(snap) = 'object' and pg_column_size(snap) < 250000),
  created_at timestamptz not null default now(), by_name text, by_id uuid default auth.uid(),
  expires_at timestamptz not null,
  views      int not null default 0, first_view timestamptz, last_view timestamptz);
create index if not exists y2_shares_prop on public.y2_shares(prop_id, created_at desc);

create table if not exists public.y2_share_cfg(
  id int primary key default 1 check (id = 1),
  mode text not null default 'test' check (mode in ('off', 'test', 'live')),
  test_phone text,                                  -- private.vc_phone() form (no leading 0)
  days int not null default 30 check (days between 1 and 90));
insert into public.y2_share_cfg(id, mode, test_phone) values (1, 'test', (select h.test_phone from public.ho_config h where h.id = 1))
on conflict (id) do nothing;

create table if not exists public.y2_share_sent(
  id bigint generated always as identity primary key,
  token text not null, lead text, by_id uuid, by_name text, mode text not null, ok boolean not null, err text not null default '',
  at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['y2_shares', 'y2_share_cfg', 'y2_share_sent'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Mark / Snir / managers: make a client page (the app builds the snapshot)
create or replace function public.y2_share_make(p_prop uuid, p_lead text, p_snap jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare tk text; ex timestamptz; d int;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_snap is null or jsonb_typeof(p_snap) <> 'object' then raise exception 'bad'; end if;
  if not exists (select 1 from public.y2_props where id = p_prop) then raise exception 'no such property'; end if;
  if nullif(p_lead, '') is not null and not exists (select 1 from public.y2_clients where lead = p_lead) then raise exception 'no such client'; end if;
  if (select count(*) from public.y2_shares where by_id = auth.uid() and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'rate_limited' using errcode = '54000'; end if;
  select days into d from public.y2_share_cfg where id = 1;
  tk := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_');
  ex := now() + make_interval(days => coalesce(d, 30));
  insert into public.y2_shares(token, prop_id, lead, snap, by_name, expires_at) values (tk, p_prop, nullif(p_lead, ''), p_snap, private.y2_who(), ex);
  perform private.y2_note('share', p_prop::text, 'דף נכס ללקוח נוצר' || coalesce(' עבור ' || (select l.data ->> 'name' from public.app_leads l where l.id = p_lead), ''));
  return jsonb_build_object('token', tk, 'expires', ex);
end $$;

-- the client's page (anon): token -> snapshot
create or replace function public.y2_share_get(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.y2_shares;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.y2_shares where token = p_token;
  if s.token is null then return jsonb_build_object('error', 'not_found'); end if;
  if s.expires_at < now() then return jsonb_build_object('error', 'expired'); end if;
  update public.y2_shares set views = views + 1, last_view = now(), first_view = coalesce(first_view, now()) where token = p_token;
  if s.first_view is null and s.lead is not null then
    insert into public.y2_log(kind, ref, text, by_name)
    values ('share', s.lead, '👀 ' || coalesce((select l.data ->> 'name' from public.app_leads l where l.id = s.lead), 'הלקוח') || ' פתח את דף הנכס: ' || coalesce(s.snap ->> 'title', ''), 'מערכת');
  end if;
  return s.snap || jsonb_build_object('expires', s.expires_at);
end $$;

-- Edge Function y2-share, with the caller's token: who gets the WhatsApp and in which mode
create or replace function public.y2_share_wa_prep(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.y2_shares; c public.y2_share_cfg; ph text; nm text; who text;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.y2_shares where token = p_token;
  if s.token is null or s.expires_at < now() then raise exception 'not_found' using errcode = 'P0002'; end if;
  if s.lead is null then raise exception 'no_client' using errcode = '22023'; end if;
  select private.vc_phone(l.data ->> 'phone'), l.data ->> 'name' into ph, nm from public.app_leads l where l.id = s.lead;
  if ph is null or length(ph) < 8 then raise exception 'no_phone' using errcode = '22023'; end if;
  if (select count(*) from public.y2_share_sent where by_id = auth.uid() and at > now() - interval '1 minute') >= 10
  or (select count(*) from public.y2_share_sent where by_id = auth.uid() and at > now() - interval '1 day') >= 200
  then raise exception 'rate_limited' using errcode = '54000'; end if;
  select * into c from public.y2_share_cfg where id = 1;
  who := private.y2_who();
  return jsonb_build_object('lead', s.lead, 'name', coalesce(nm, ''), 'phone', '+972' || ph, 'agent', who, 'uid', auth.uid(),
    'mode', coalesce(c.mode, 'off'), 'test_phone', case when c.test_phone is null then null else '+972' || c.test_phone end,
    'title', coalesce(s.snap ->> 'title', ''));
end $$;

create or replace function public.y2_share_wa_log(p_token text, p_mode text, p_ok boolean, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.y2_shares;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.y2_shares where token = p_token;
  if s.token is null then raise exception 'not_found'; end if;
  insert into public.y2_share_sent(token, lead, by_id, by_name, mode, ok, err) values (p_token, s.lead, auth.uid(), private.y2_who(), left(p_mode, 10), p_ok, left(coalesce(p_err, ''), 120));
  if p_ok then perform private.y2_note('share', coalesce(s.lead, s.prop_id::text), 'דף נכס נשלח בוואטסאפ' || case when p_mode = 'test' then ' (בדיקה: לאוראל)' else '' end || ': ' || coalesce(s.snap ->> 'title', '')); end if;
end $$;

-- the shares of a property (for the property page: when it was sent, to whom, opened or not)
create or replace function public.y2_share_list(p_prop uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('token', s.token, 'lead', s.lead, 'name', l.data ->> 'name', 'at', s.created_at, 'by', s.by_name,
      'expires', s.expires_at, 'views', s.views, 'first_view', s.first_view, 'last_view', s.last_view,
      'sent', (select max(x.at) from public.y2_share_sent x where x.token = s.token and x.ok)) order by s.created_at desc)
    from (select * from public.y2_shares where prop_id = p_prop order by created_at desc limit 30) s left join public.app_leads l on l.id = s.lead), '[]'::jsonb);
end $$;

-- daily: pinui-binui info 30+ days old -> Mark (weekly while it stays old)
create or replace function private.y2_pb_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; wk text := to_char(now() at time zone 'Asia/Jerusalem', 'IYYY-IW'); d date;
begin
  for r in select p.id, coalesce(p.title, p.street, 'נכס') t, p.spec #>> '{pb,updated}' u, p.created_at
             from public.y2_props p where p.kind = 'pb' and p.status not in ('signed', 'dropped') loop
    d := case when coalesce(r.u, '') ~ '^\d{4}-\d{2}-\d{2}$' then r.u::date else (r.created_at at time zone 'Asia/Jerusalem')::date end;
    if d <= (now() at time zone 'Asia/Jerusalem')::date - 30 then
      begin
        n := n + private.nf_send('y2', 'y2pb:' || r.id || ':' || wk, array['mark'], null, '🏗️ לעדכן מידע פינוי בינוי',
               r.t || ': המידע התכנוני עודכן לאחרונה ב-' || to_char(d, 'DD/MM/YYYY') || '. לבדוק סטטוס, אחוז חתימות וקישורים ולעדכן את התאריך', '/#y2props');
      exception when others then raise warning 'y2_pb_tick: %', sqlerrm; end;
    end if;
  end loop;
  if n > 0 then perform private.push_fire(); end if;
  return n;
end $$;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('y2-pb-stale', '15 6 * * *', $job$ select private.y2_pb_tick() $job$);
  end if;
end $$;

revoke all on function private.y2_pb_tick() from public, anon, authenticated;
revoke all on function public.y2_share_make(uuid, text, jsonb), public.y2_share_get(text), public.y2_share_wa_prep(text),
  public.y2_share_wa_log(text, text, boolean, text), public.y2_share_list(uuid) from public, anon;
grant execute on function public.y2_share_make(uuid, text, jsonb), public.y2_share_wa_prep(text), public.y2_share_wa_log(text, text, boolean, text),
  public.y2_share_list(uuid) to authenticated;
grant execute on function public.y2_share_get(text) to anon, authenticated;

commit;
