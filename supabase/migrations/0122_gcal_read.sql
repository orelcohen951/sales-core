-- יומן Google -> יומן המערכת: האירועים מיומן Google של אוראל מופיעים ביומן המערכת. אצלו עם השם, אצל כל השאר "תפוס". לוחצים Run.
-- Orel 2026-11-26: "אני רוצה שיהיה סנכרון - כל מה שנקבע ביומן גוגל יקבע גם ביומן במערכת" + "והפוך"
--   (system -> Google already works since 0120). Decision card: "כן, כ'תפוס' לאחרים".
-- Rules:
--   1. Read only for the personas in gcal_cfg.read_from (now: Orel). Mor/Snir/Or's Google already reaches the calendar
--      through Fireberry, so reading theirs too would show every event twice.
--   2. The Edge Function gcal reads the next 60 days (and the last 7) every 2 minutes and replaces this person's rows here.
--      Our own events ('ms' + meeting id) are skipped: they are already in the calendar as meetings.
--   3. The calendar shows them as busy time. The title only to the calendar's owner. They are NEVER meetings
--      (Orel 2026-11-22: a meeting counts only when it is linked to a client) and never touch Fireberry.
begin;

alter table public.gcal_cfg  add column if not exists read_from text[] not null default '{orel}';
alter table public.gcal_acct add column if not exists read_at  timestamptz;   -- last read (also a 90-second lease)
alter table public.gcal_acct add column if not exists read_ok  timestamptz;   -- last successful read

create table if not exists public.gcal_busy(          -- events read from a person's Google calendar
  user_id  uuid not null references public.gcal_acct(user_id) on delete cascade,   -- disconnect = gone
  ev_id    text not null,
  start_at timestamptz not null,
  end_at   timestamptz not null,
  all_day  boolean not null default false,
  title    text,
  primary key (user_id, ev_id)
);
create index if not exists gcal_busy_start on public.gcal_busy(start_at);
alter table public.gcal_busy enable row level security;
alter table public.gcal_busy force row level security;
revoke all on public.gcal_busy from public, anon, authenticated;

-- the worker: whose calendar to read now (tokens leave only to the service role)
create or replace function public.gcal_read_claim() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (select on_ from public.gcal_cfg where id = 1) then return '{}'::jsonb; end if;
  with pick as (
    update public.gcal_acct a set read_at = now()
     where a.err is distinct from 'revoked'
       and (a.read_at is null or a.read_at < now() - interval '90 seconds')
       and exists (select 1 from public.profiles p cross join public.gcal_cfg c
                    where c.id = 1 and p.id = a.user_id and p.active and p.app_users && c.read_from)
    returning a.user_id, a.refresh_token, a.cal_id)
  select coalesce(jsonb_object_agg(user_id, jsonb_build_object('tok', refresh_token, 'cal', cal_id)), '{}') into r from pick;
  return r;
end $$;

-- p: [{user, ok, items: [{id, s, e, ad, t}]}]  or  [{user, revoked: true}]
-- s/e: an RFC 3339 time, or a date (all-day: Israel midnight). A read that failed (ok false) keeps the old rows.
create or replace function public.gcal_read_put(p jsonb) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb; u uuid; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    u := (r->>'user')::uuid;
    if coalesce((r->>'revoked')::boolean, false) then
      update public.gcal_acct set err = 'revoked', err_at = now() where user_id = u;
      delete from public.gcal_busy where user_id = u;
      continue;
    end if;
    if not coalesce((r->>'ok')::boolean, false) then continue; end if;
    if not exists (select 1 from public.gcal_acct where user_id = u) then continue; end if;
    delete from public.gcal_busy where user_id = u;
    insert into public.gcal_busy(user_id, ev_id, start_at, end_at, all_day, title)
    select u, left(i->>'id', 200), x.s, greatest(x.e, x.s + interval '15 minutes'), x.ad, left(nullif(i->>'t', ''), 200)
      from jsonb_array_elements(coalesce(r->'items', '[]')) i
      cross join lateral (select coalesce((i->>'ad')::boolean, false) ad) a
      cross join lateral (select
          case when a.ad then (i->>'s')::date::timestamp at time zone 'Asia/Jerusalem' else (i->>'s')::timestamptz end s,
          case when a.ad then (i->>'e')::date::timestamp at time zone 'Asia/Jerusalem' else (i->>'e')::timestamptz end e,
          a.ad) x
     where coalesce(i->>'id', '') <> '' and i->>'id' !~ '^ms[0-9a-f]{32}$'
       and i->>'s' is not null and i->>'e' is not null
    on conflict (user_id, ev_id) do nothing;
    update public.gcal_acct set read_ok = now() where user_id = u;
    n := n + 1;
  end loop;
  return n;
exception when others then
  raise warning 'gcal_read_put: %', sqlerrm;
  return -1;
end $$;

-- the calendar: [id, start, end, persona, all_day, title]  (title only for the owner of that calendar)
create or replace function public.gcal_busy_range(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array('g' || md5(g.user_id::text || g.ev_id), g.start_at, g.end_at, w.who, g.all_day,
           case when g.user_id = auth.uid() then g.title end) order by g.start_at)
    from public.gcal_busy g
    join public.profiles p on p.id = g.user_id and p.active
    cross join public.gcal_cfg c
    cross join lateral (select coalesce((select x from unnest(p.app_users) x where x = any(c.read_from) limit 1), p.app_users[1]) who) w
    join public.gcal_acct ac on ac.user_id = g.user_id and ac.err is distinct from 'revoked'
    where c.id = 1 and c.on_ and p.app_users && c.read_from
      and g.start_at < b and g.end_at > a), '[]'::jsonb);
end $$;

revoke all on function public.gcal_read_claim(), public.gcal_read_put(jsonb), public.gcal_busy_range(date, date) from public, anon, authenticated;
grant execute on function public.gcal_read_claim(), public.gcal_read_put(jsonb) to service_role;
grant execute on function public.gcal_busy_range(date, date) to authenticated;

-- the 2-minute schedule (0120, private.gcal_fire) already calls the worker whenever someone is connected: no change needed.

notify pgrst, 'reload schema';
commit;

-- check: should return true
select (select read_from from public.gcal_cfg where id = 1) = '{orel}'
   and to_regclass('public.gcal_busy') is not null
   and has_function_privilege('authenticated', 'public.gcal_busy_range(date, date)', 'execute')
   and not has_function_privilege('authenticated', 'public.gcal_read_claim()', 'execute') as ok;
