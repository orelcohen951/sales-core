-- 0170 שעון נוכחות: כפתור "תחילת עבודה / סיום עבודה" לתמרה ומור, שעות לפי יום וחודש, סיכום חודשי לאוראל ולנונה.
-- Orel 2026-11-30: "תעשה לתמרה ולמור - לחצן של תחילת עבודה וסיום - שיחשב להם שעות עבודה, וסוף החודש תן סיכום מי עבד כמה
-- שעות וכו" + "ומהטרה שזה ישלח לנונה כל סוף חודש". Hours only: no pay is calculated anywhere (Orel 26/11).
--
-- public.work_shifts                one row per work session. Only these functions read or write it (RLS on, no policies).
--   Who has the clock: private.wk_who() = Tamara ('shiran') + Mor ('dana'). Add a persona there to give someone the clock.
--   A session belongs to the Israel day it started on. At most one open session per person.
-- public.work_me()                  the clock person: open session, minutes today / this month.
-- public.work_start()               starts a session (an open session from an earlier day must be closed first).
-- public.work_stop(p_end)           closes the open session: now, or (forgot to close) the time she says she finished,
--                                   between the start and now, at most 16 hours after the start.
-- public.work_month('YYYY-MM')      Orel/Or (managers) + Nona (collect): per person, per day, totals, open sessions flagged.
-- public.work_fix / work_add / work_del   managers: correct, add or remove a session. Every change is kept in work_shift_log.
-- private.wk_tick()  (cron hourly) a reminder to the person when a session is still open in the evening (once per session),
--                    and on the 1st of the month from 08:00 Israel time the previous month's summary to Orel + Nona
--                    (bell + phone, kind 'hours', a switch in "ההתראות שלי").
begin;

create table if not exists public.work_shifts(
  id          bigint generated always as identity primary key,
  persona     text not null,
  user_id     uuid,
  start_at    timestamptz not null,
  end_at      timestamptz,
  how         text not null default 'btn',          -- btn = her buttons, self = she wrote when she finished, admin = a manager
  note        text,
  edited_name text,
  edited_at   timestamptz,
  reminded_at timestamptz,
  created_at  timestamptz not null default now(),
  constraint work_shifts_end check (end_at is null or (end_at > start_at and end_at <= start_at + interval '24 hours'))
);
create unique index if not exists work_shifts_one_open on public.work_shifts(persona) where end_at is null;
create index if not exists work_shifts_p_start on public.work_shifts(persona, start_at);
alter table public.work_shifts enable row level security;
revoke all on public.work_shifts from public, anon, authenticated;

create table if not exists public.work_shift_log(
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  shift_id bigint,
  persona  text,
  by_name  text,
  what     text not null,          -- add | fix | del
  old_row  jsonb,
  new_row  jsonb
);
alter table public.work_shift_log enable row level security;
revoke all on public.work_shift_log from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function private.wk_who() returns text[]
language sql immutable set search_path = '' as $$ select array['shiran', 'dana'] $$;
-- the caller's clock persona (null = no clock)
create or replace function private.wk_me() returns text
language sql stable security definer set search_path = '' as $$
  select x from unnest(private.my_personas()) x where private.is_allowed() and x = any(private.wk_who()) limit 1
$$;
create or replace function private.wk_view() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_manager() or private.is_collect())
$$;
create or replace function private.wk_day(t timestamptz) returns date
language sql immutable set search_path = '' as $$ select (t at time zone 'Asia/Jerusalem')::date $$;
create or replace function private.wk_min(s timestamptz, e timestamptz) returns int
language sql immutable set search_path = '' as $$ select case when e is null then 0 else round(extract(epoch from e - s) / 60)::int end $$;
create or replace function private.wk_hm(m int) returns text
language sql immutable set search_path = '' as $$ select (coalesce(m, 0) / 60) || ':' || lpad((coalesce(m, 0) % 60)::text, 2, '0') $$;
create or replace function private.wk_pname(p text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(pr.full_name), '') from public.profiles pr where pr.active and p = any(pr.app_users) order by pr.created_at limit 1),
                  case p when 'shiran' then 'תמרה' when 'dana' then 'מור' else p end)
$$;
create or replace function private.wk_row(s public.work_shifts) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'start', s.start_at, 'end', s.end_at, 'min', private.wk_min(s.start_at, s.end_at),
           'how', s.how, 'note', s.note, 'edited', s.edited_name, 'open', s.end_at is null)
$$;
-- no two sessions of one person may overlap
create or replace function private.wk_overlap(p text, s timestamptz, e timestamptz, skip bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.work_shifts w where w.persona = p and w.id is distinct from skip
                   and tstzrange(w.start_at, coalesce(w.end_at, greatest(now(), w.start_at + interval '1 minute'))) && tstzrange(s, e))
$$;

-- ---------------------------------------------------------------- the clock (Tamara, Mor)
create or replace function public.work_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts; today date := private.wk_day(now()); t int; m int;
begin
  if not coalesce(private.is_allowed(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p is null then return jsonb_build_object('can', false); end if;
  select * into o from public.work_shifts w where w.persona = p and w.end_at is null;
  select coalesce(sum(private.wk_min(w.start_at, w.end_at)) filter (where private.wk_day(w.start_at) = today), 0),
         coalesce(sum(private.wk_min(w.start_at, w.end_at)), 0)
    into t, m
    from public.work_shifts w where w.persona = p and w.end_at is not null
     and private.wk_day(w.start_at) >= date_trunc('month', today)::date;
  return jsonb_build_object('can', true, 'persona', p, 'now', now(),
    'open', case when o.id is not null then jsonb_build_object('id', o.id, 'start', o.start_at, 'stale', private.wk_day(o.start_at) < today) end,
    'today_min', t, 'month_min', m);
end $$;

create or replace function public.work_start() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts;
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.work_shifts w where w.persona = p and w.end_at is null for update;
  if o.id is not null then
    if private.wk_day(o.start_at) < private.wk_day(now()) then raise exception 'open_stale' using errcode = '22023'; end if;
    return public.work_me();      -- already working (a second tap or a second device)
  end if;
  insert into public.work_shifts(persona, user_id, start_at) values (p, auth.uid(), date_trunc('minute', now()));
  return public.work_me();
end $$;

create or replace function public.work_stop(p_end timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts; e timestamptz;
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.work_shifts w where w.persona = p and w.end_at is null for update;
  if o.id is null then return public.work_me(); end if;       -- already closed (second tap / other device)
  if p_end is null and now() - o.start_at > interval '16 hours' then raise exception 'need_end' using errcode = '22023'; end if;
  e := date_trunc('minute', coalesce(p_end, now()));
  if e <= o.start_at then e := o.start_at + interval '1 minute'; end if;   -- stopped in the same minute
  if (p_end is not null and p_end <= o.start_at) or e > now() + interval '2 minutes' or e > o.start_at + interval '16 hours' then
    raise exception 'bad_end' using errcode = '22023';
  end if;
  update public.work_shifts set end_at = e, how = case when p_end is null then 'btn' else 'self' end where id = o.id;
  return public.work_me();
end $$;

-- ---------------------------------------------------------------- the month (Orel, Or, Nona)
create or replace function public.work_month(p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m0 date; m1 date; ppl jsonb;
begin
  if not coalesce(private.wk_view(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_month is null then m0 := date_trunc('month', private.wk_day(now()))::date;
  elsif p_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then m0 := (p_month || '-01')::date;
  else raise exception 'bad_month' using errcode = '22023'; end if;
  m1 := (m0 + interval '1 month')::date;
  select coalesce(jsonb_agg(jsonb_build_object('persona', pp.p, 'name', private.wk_pname(pp.p),
           'total_min', coalesce(t.tm, 0), 'days_n', coalesce(t.dn, 0), 'open_n', coalesce(t.op, 0),
           'days', coalesce(t.days, '[]'::jsonb)) order by pp.o), '[]'::jsonb)
    into ppl
    from unnest(private.wk_who()) with ordinality pp(p, o)
    left join lateral (
      select sum(d.dm) tm, count(*) filter (where d.dm > 0) dn, sum(d.op) op,
             jsonb_agg(jsonb_build_object('d', d.d, 'min', d.dm, 'open', d.op > 0, 'shifts', d.sh) order by d.d) days
        from (select private.wk_day(w.start_at) d, sum(private.wk_min(w.start_at, w.end_at))::int dm,
                     count(*) filter (where w.end_at is null)::int op,
                     jsonb_agg(private.wk_row(w) order by w.start_at) sh
                from public.work_shifts w
               where w.persona = pp.p and private.wk_day(w.start_at) >= m0 and private.wk_day(w.start_at) < m1
               group by 1) d
    ) t on true;
  return jsonb_build_object('month', to_char(m0, 'YYYY-MM'), 'can_edit', coalesce(private.is_manager(), false), 'people', ppl,
                            'today', private.wk_day(now()));
end $$;

-- ---------------------------------------------------------------- corrections (managers)
create or replace function private.wk_check(p text, s timestamptz, e timestamptz, skip bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p is null or not (p = any(private.wk_who())) then raise exception 'bad_person' using errcode = '22023'; end if;
  if s is null or e is null or e <= s or e > s + interval '16 hours' or s > now() + interval '1 day' then
    raise exception 'bad_time' using errcode = '22023'; end if;
  if private.wk_overlap(p, s, e, skip) then raise exception 'overlap' using errcode = '22023'; end if;
end $$;

create or replace function public.work_fix(p_id bigint, p_start timestamptz, p_end timestamptz, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.work_shifts; n public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'מנהל');
begin
  if not coalesce(private.is_manager(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.work_shifts where id = p_id for update;
  if o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.wk_check(o.persona, date_trunc('minute', p_start), date_trunc('minute', p_end), o.id);
  update public.work_shifts set start_at = date_trunc('minute', p_start), end_at = date_trunc('minute', p_end), how = 'admin',
         note = nullif(btrim(left(coalesce(p_note, ''), 200)), ''), edited_name = who, edited_at = now()
   where id = p_id returning * into n;
  insert into public.work_shift_log(shift_id, persona, by_name, what, old_row, new_row) values (o.id, o.persona, who, 'fix', to_jsonb(o), to_jsonb(n));
  return private.wk_row(n);
end $$;

create or replace function public.work_add(p_persona text, p_start timestamptz, p_end timestamptz, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'מנהל');
begin
  if not coalesce(private.is_manager(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.wk_check(p_persona, date_trunc('minute', p_start), date_trunc('minute', p_end), null);
  insert into public.work_shifts(persona, start_at, end_at, how, note, edited_name, edited_at)
  values (p_persona, date_trunc('minute', p_start), date_trunc('minute', p_end), 'admin', nullif(btrim(left(coalesce(p_note, ''), 200)), ''), who, now())
  returning * into n;
  insert into public.work_shift_log(shift_id, persona, by_name, what, new_row) values (n.id, n.persona, who, 'add', to_jsonb(n));
  return private.wk_row(n);
end $$;

create or replace function public.work_del(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'מנהל');
begin
  if not coalesce(private.is_manager(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.work_shifts where id = p_id returning * into o;
  if o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.work_shift_log(shift_id, persona, by_name, what, old_row) values (o.id, o.persona, who, 'del', to_jsonb(o));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- notifications: kind 'hours'
create or replace function private.nf_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['newlead', 'assign', 'stale', 'wa', 'q', 'rs', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'team',
               'task_at', 'task_new', 'overdue', 'esign', 'deal', 'gantt', 'y2', 'delreq', 'leadedit', 'hours']
$$;
-- 0165's defaults unchanged; 'hours' on for managers (the summary), Nona (the summary), Tamara + Mor (forgot to close)
create or replace function private.nf_def(r text, k text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when k not in (select unnest(private.nf_kinds())) then true
    when k = 'delreq'  then true
    when k = 'leadedit' then r = 'mgr'
    when k = 'hours'   then r in ('mgr', 'collect', 'coord', 'sales')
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

-- hourly: forgot-to-close reminder + the month summary (on the 1st, from 08:00 Israel time)
create or replace function private.wk_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare il timestamp := now() at time zone 'Asia/Jerusalem'; r record; n int := 0; m0 date; mname text; body text; opn int;
begin
  for r in select w.* from public.work_shifts w
            where w.end_at is null and w.reminded_at is null
              and (now() - w.start_at >= interval '11 hours' or extract(hour from il) >= 21 or private.wk_day(w.start_at) < il::date)
  loop
    begin
      n := n + private.nf_send('hours', 'wkrem:' || r.id, array[r.persona], null, '🕒 שכחת ללחוץ "סיום עבודה"?',
             'התחלת ב־' || to_char(r.start_at at time zone 'Asia/Jerusalem', 'HH24:MI') || '. אם כבר סיימת, לחצי "סיום עבודה" וכתבי מתי סיימת', '/#mydash');
    exception when others then raise warning 'wk_tick remind: %', sqlerrm; end;
    update public.work_shifts set reminded_at = now() where id = r.id;
  end loop;

  if extract(day from il) = 1 and extract(hour from il) >= 8 then
    m0 := (date_trunc('month', il) - interval '1 month')::date;
    mname := (array['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'])[extract(month from m0)::int];
    select string_agg(private.wk_pname(pp.p) || ' ' || private.wk_hm(coalesce(t.tm, 0)) || ' ש׳ (' || coalesce(t.dn, 0) || ' ימים)', ' · ' order by pp.o),
           sum(coalesce(t.op, 0))
      into body, opn
      from unnest(private.wk_who()) with ordinality pp(p, o)
      left join lateral (select sum(private.wk_min(w.start_at, w.end_at))::int tm,
                                count(distinct private.wk_day(w.start_at)) filter (where w.end_at is not null)::int dn,
                                count(*) filter (where w.end_at is null)::int op
                           from public.work_shifts w
                          where w.persona = pp.p and private.wk_day(w.start_at) >= m0 and private.wk_day(w.start_at) < (m0 + interval '1 month')::date) t on true;
    if opn > 0 then body := body || ' · ' || opn || ' משמרות בלי "סיום" לתיקון'; end if;
    begin
      n := n + private.nf_send('hours', 'wksum:' || to_char(m0, 'YYYY-MM'), array['orel', 'nona'], null,
             '🕒 סיכום שעות עבודה ' || mname || ' ' || extract(year from m0), body, '/#hours');
    exception when others then raise warning 'wk_tick summary: %', sqlerrm; end;
  end if;
  if n > 0 then perform private.push_fire(); end if;
  return n;
end $$;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('work-hours', '7 * * * *', $job$ select private.wk_tick() $job$);
  end if;
end $$;

revoke all on function private.wk_who(), private.wk_me(), private.wk_view(), private.wk_day(timestamptz), private.wk_min(timestamptz, timestamptz),
  private.wk_hm(int), private.wk_pname(text), private.wk_row(public.work_shifts), private.wk_overlap(text, timestamptz, timestamptz, bigint),
  private.wk_check(text, timestamptz, timestamptz, bigint), private.wk_tick() from public, anon, authenticated;
grant execute on function private.wk_who(), private.wk_me(), private.wk_view(), private.wk_day(timestamptz), private.wk_min(timestamptz, timestamptz),
  private.wk_hm(int), private.wk_pname(text), private.wk_row(public.work_shifts), private.wk_overlap(text, timestamptz, timestamptz, bigint),
  private.wk_check(text, timestamptz, timestamptz, bigint) to authenticated;
revoke all on function public.work_me(), public.work_start(), public.work_stop(timestamptz), public.work_month(text),
  public.work_fix(bigint, timestamptz, timestamptz, text), public.work_add(text, timestamptz, timestamptz, text), public.work_del(bigint) from public, anon;
grant execute on function public.work_me(), public.work_start(), public.work_stop(timestamptz), public.work_month(text),
  public.work_fix(bigint, timestamptz, timestamptz, text), public.work_add(text, timestamptz, timestamptz, text), public.work_del(bigint) to authenticated;

notify pgrst, 'reload schema';
commit;

-- check (should be 7 / true / 1)
select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'work\_%') fns,
       (select relrowsecurity from pg_class where oid = 'public.work_shifts'::regclass) rls,
       (select count(*) from cron.job where jobname = 'work-hours') cron;
