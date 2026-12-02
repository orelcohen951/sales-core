-- Boost followers (Orel 2026-11-23: "how do we know the followers are relevant to the boost? build it, tidy and not too complicated").
-- 1. meta_follow_daily: one row per Israel day: Instagram @or__damri followers + page followers (meta-sync mode 'follows', daily cron)
--    + Meta's own daily new followers when the token may read them (ig_new).
-- 2. ig_boosts(from, to): per boost campaign: spend, reach, profile clicks, conversations started (Meta), followers it brought
--    = followers above the normal day (baseline = average of days with almost no boost spend), shared between boosts by spend,
--    cost per follower, and Instagram leads that came in. Read only, managers only. Nothing is written to Meta.
begin;
create table if not exists public.meta_follow_daily(
  day            date primary key,
  ig_followers   integer,
  page_followers integer,
  ig_new         integer,           -- Meta's "new followers that day" (follower_count insight), null when not readable
  at             timestamptz not null default now()
);
alter table public.meta_follow_daily enable row level security;
revoke all on public.meta_follow_daily from public, anon, authenticated;
grant select on public.meta_follow_daily to authenticated;
grant select, insert, update on public.meta_follow_daily to service_role;
drop policy if exists meta_follow_daily_read on public.meta_follow_daily;
create policy meta_follow_daily_read on public.meta_follow_daily for select to authenticated using (private.is_manager());

-- p: {day, ig_followers, page_followers, daily:[{day:'YYYY-MM-DD' (Meta end_time), n}]}
create or replace function public.meta_follow_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d jsonb; n int := 0;
begin
  if coalesce(p->>'day', '') !~ '^\d{4}-\d{2}-\d{2}$' then return jsonb_build_object('ok', false, 'error', 'day'); end if;
  insert into public.meta_follow_daily(day, ig_followers, page_followers)
  values ((p->>'day')::date, nullif(p->>'ig_followers', '')::int, nullif(p->>'page_followers', '')::int)
  on conflict (day) do update set ig_followers = coalesce(excluded.ig_followers, meta_follow_daily.ig_followers),
    page_followers = coalesce(excluded.page_followers, meta_follow_daily.page_followers), at = now();
  for d in select * from jsonb_array_elements(case when jsonb_typeof(p->'daily') = 'array' then p->'daily' else '[]'::jsonb end) loop
    if coalesce(d->>'day', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(d->>'n', '') ~ '^-?\d{1,7}$' then
      -- Meta's end_time is the morning after the counted day
      insert into public.meta_follow_daily(day, ig_new) values ((d->>'day')::date - 1, (d->>'n')::int)
      on conflict (day) do update set ig_new = excluded.ig_new;
      n := n + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'days', n);
end $$;
revoke all on function public.meta_follow_save(jsonb) from public, anon, authenticated;
grant execute on function public.meta_follow_save(jsonb) to service_role;

-- a campaign is a boost when it runs on Or's personal ad account (Instagram boosts) or its name says boost / followers
create or replace function private.ig_is_boost(p_account text, p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select p_account = '1005143929693288' or coalesce(p_name, '') ~* '(בוסט|עוקבים|boost|follow)'
$$;

create or replace function public.ig_boosts(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 120 then raise exception 'bad_range'; end if;
  with
  camp as (select c.id, c.name, c.account_id, c.status from public.meta_campaigns c where private.ig_is_boost(c.account_id, c.name)),
  ins as (select i.day, i.campaign_id, sum(i.spend) sp, sum(i.reach) reach, sum(i.impressions) imp, sum(i.link_clicks) clicks,
                 sum(i.messages) msgs, sum(i.video_views) views
            from public.meta_insights i where i.campaign_id in (select id from camp) and i.day between p_from - 60 and p_to
           group by 1, 2),
  dspend as (select day, sum(sp) sp from ins group by 1),
  -- new followers per day: Meta's own number, else the change between two daily snapshots
  fol as (select f.day, coalesce(f.ig_new, f.ig_followers - lag(f.ig_followers) over (order by f.day)) n, f.ig_followers
            from public.meta_follow_daily f where f.day between p_from - 61 and p_to),
  base as (select avg(f.n)::numeric b, count(*) nd from fol f left join dspend s on s.day = f.day
            where f.n is not null and coalesce(s.sp, 0) < 20 and f.day between p_from - 60 and p_to),
  extra as (select f.day, f.n, greatest(0, f.n - coalesce((select b from base where nd >= 3), 0)) x
              from fol f where f.day between p_from and p_to and f.n is not null),
  per as (select i.campaign_id, sum(i.sp) sp, sum(i.reach) reach, sum(i.imp) imp, sum(i.clicks) clicks, sum(i.msgs) msgs, sum(i.views) views,
                 sum(case when ds.sp > 0 then e.x * i.sp / ds.sp end) fol, min(i.day) filter (where i.sp > 0) first_day,
                 max(i.day) filter (where i.sp > 0) last_day
            from ins i join dspend ds on ds.day = i.day left join extra e on e.day = i.day
           where i.day between p_from and p_to group by 1 having sum(i.sp) > 0),
  igl as (select l.id, (to_timestamp((l.data->>'created')::bigint / 1000.0) at time zone 'Asia/Jerusalem')::date d
            from public.app_leads l where l.id like 'IG-%' and coalesce(l.data->>'created', '') ~ '^\d{10,14}$')
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'baseline', (select case when nd >= 3 then round(b, 1) end from base),
    'baseline_days', (select nd from base),
    'followers_now', (select ig_followers from public.meta_follow_daily where ig_followers is not null order by day desc limit 1),
    'followers_start', (select ig_followers from public.meta_follow_daily where ig_followers is not null and day >= p_from order by day limit 1),
    'tracked_days', (select count(*) from fol where day between p_from and p_to and n is not null),
    'gained', (select sum(n) from extra), 'extra', (select sum(x) from extra),
    'spend', (select coalesce(sum(sp), 0) from per),
    'ig_leads', (select count(*) from igl where d between p_from and p_to),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', g.d::date, 'spend', coalesce(ds.sp, 0), 'new', f.n) order by g.d)
                        from generate_series(p_from, p_to, interval '1 day') g(d)
                        left join dspend ds on ds.day = g.d::date left join fol f on f.day = g.d::date), '[]'::jsonb),
    'boosts', coalesce((select jsonb_agg(jsonb_build_object('id', p.campaign_id, 'name', c.name, 'status', c.status,
                          'personal', c.account_id = '1005143929693288', 'spend', round(p.sp, 2), 'reach', p.reach, 'impressions', p.imp,
                          'clicks', p.clicks, 'msgs', p.msgs, 'views', p.views, 'followers', round(p.fol),
                          'cpf', case when p.fol >= 1 then round(p.sp / p.fol, 2) end,
                          'cpmsg', case when p.msgs > 0 then round(p.sp / p.msgs, 2) end,
                          'first', p.first_day, 'last', p.last_day) order by p.sp desc)
                         from per p join camp c on c.id = p.campaign_id), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.ig_boosts(date, date) from public, anon;
grant execute on function public.ig_boosts(date, date) to authenticated;
commit;
