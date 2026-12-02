-- 0178 דיווח שעות בסוף היום: תמרה ומור כותבות בעצמן מתי התחילו ומתי סיימו (במקום שעון חי).
-- Orel 2026-11-30: "תשנה את השעות שהם יוכלו להזין כמה שעות עבדו בסוף היום".
-- Builds on 0170 (work_shifts, work_month, wk_tick, managers' fix/add/del stay as they are).
--
-- public.work_report(p_day, p_start, p_end, p_id)   the clock person (wk_me) reports a day: date + start + end (Israel time).
--     An end earlier than the start = after midnight. Today or up to 7 days back, at most 16 hours, no overlap with another
--     report of hers. p_id = correct one of her own reports from the last 7 days. A session still open from the old
--     button on that day is closed by the report instead of adding a second one.
-- public.work_unreport(p_id)                         she removes one of her own reports from the last 7 days.
-- public.work_me()                                   + 'recent': her reports of the last 7 days.
-- Every report / change / removal is kept in work_shift_log (by her name). how = 'self'.
-- wk_tick: the "forgot to press סיום" reminder stays only for sessions still open from the old button.
begin;

create or replace function private.wk_ts(d date, t time) returns timestamptz
language sql immutable set search_path = '' as $$ select (d + t) at time zone 'Asia/Jerusalem' $$;

create or replace function public.work_report(p_day date, p_start time, p_end time, p_id bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); today date := private.wk_day(now()); s timestamptz; e timestamptz; o public.work_shifts;
        n public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'עובדת');
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_start is null or p_end is null then raise exception 'bad_time' using errcode = '22023'; end if;
  if p_day > today or p_day < today - 7 then raise exception 'bad_day' using errcode = '22023'; end if;
  s := date_trunc('minute', private.wk_ts(p_day, p_start));
  e := date_trunc('minute', private.wk_ts(case when p_end <= p_start then p_day + 1 else p_day end, p_end));
  if e <= s or e > s + interval '16 hours' then raise exception 'bad_time' using errcode = '22023'; end if;
  if e > now() + interval '15 minutes' then raise exception 'future' using errcode = '22023'; end if;
  if p_id is not null then
    select * into o from public.work_shifts w where w.id = p_id and w.persona = p for update;
    if o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if private.wk_day(o.start_at) < today - 7 then raise exception 'too_old' using errcode = '22023'; end if;
  else
    -- a session still open from the old button on that day: the report closes it
    select * into o from public.work_shifts w where w.persona = p and w.end_at is null and private.wk_day(w.start_at) = p_day for update;
  end if;
  if private.wk_overlap(p, s, e, o.id) then raise exception 'overlap' using errcode = '22023'; end if;
  if o.id is not null then
    update public.work_shifts set start_at = s, end_at = e, how = 'self', edited_name = who, edited_at = now() where id = o.id returning * into n;
    insert into public.work_shift_log(shift_id, persona, by_name, what, old_row, new_row) values (o.id, p, who, 'fix', to_jsonb(o), to_jsonb(n));
  else
    insert into public.work_shifts(persona, user_id, start_at, end_at, how, edited_name, edited_at)
    values (p, auth.uid(), s, e, 'self', who, now()) returning * into n;
    insert into public.work_shift_log(shift_id, persona, by_name, what, new_row) values (n.id, p, who, 'add', to_jsonb(n));
  end if;
  return public.work_me();
end $$;

create or replace function public.work_unreport(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'עובדת');
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.work_shifts w where w.id = p_id and w.persona = p for update;
  if o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if private.wk_day(o.start_at) < private.wk_day(now()) - 7 then raise exception 'too_old' using errcode = '22023'; end if;
  delete from public.work_shifts where id = o.id;
  insert into public.work_shift_log(shift_id, persona, by_name, what, old_row) values (o.id, p, who, 'del', to_jsonb(o));
  return public.work_me();
end $$;

-- work_me: + her reports of the last 7 days (newest first)
create or replace function public.work_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts; today date := private.wk_day(now()); t int; m int; rc jsonb;
begin
  if not coalesce(private.is_allowed(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p is null then return jsonb_build_object('can', false); end if;
  select * into o from public.work_shifts w where w.persona = p and w.end_at is null;
  select coalesce(sum(private.wk_min(w.start_at, w.end_at)) filter (where private.wk_day(w.start_at) = today), 0),
         coalesce(sum(private.wk_min(w.start_at, w.end_at)), 0)
    into t, m
    from public.work_shifts w where w.persona = p and w.end_at is not null
     and private.wk_day(w.start_at) >= date_trunc('month', today)::date;
  select coalesce(jsonb_agg(private.wk_row(w) || jsonb_build_object('d', private.wk_day(w.start_at)) order by w.start_at desc), '[]'::jsonb) into rc
    from public.work_shifts w where w.persona = p and private.wk_day(w.start_at) >= today - 7;
  return jsonb_build_object('can', true, 'persona', p, 'now', now(), 'today', today,
    'open', case when o.id is not null then jsonb_build_object('id', o.id, 'start', o.start_at, 'stale', private.wk_day(o.start_at) < today) end,
    'today_min', t, 'month_min', m, 'recent', rc);
end $$;

-- the reminder for a session still open from the old button: new wording (the rest as in 0170)
create or replace function private.wk_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare il timestamp := now() at time zone 'Asia/Jerusalem'; r record; n int := 0; m0 date; mname text; body text; opn int;
begin
  for r in select w.* from public.work_shifts w
            where w.end_at is null and w.reminded_at is null
              and (now() - w.start_at >= interval '11 hours' or extract(hour from il) >= 21 or private.wk_day(w.start_at) < il::date)
  loop
    begin
      n := n + private.nf_send('hours', 'wkrem:' || r.id, array[r.persona], null, '🕒 יש יום עבודה שלא נסגר',
             'התחלת ב־' || to_char(r.start_at at time zone 'Asia/Jerusalem', 'HH24:MI') || '. לחצי "דיווח שעות" וכתבי מתי סיימת', '/#mydash');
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
    if opn > 0 then body := body || ' · ' || opn || ' ימים בלי שעת סיום לתיקון'; end if;
    begin
      n := n + private.nf_send('hours', 'wksum:' || to_char(m0, 'YYYY-MM'), array['orel', 'nona'], null,
             '🕒 סיכום שעות עבודה ' || mname || ' ' || extract(year from m0), body, '/#hours');
    exception when others then raise warning 'wk_tick summary: %', sqlerrm; end;
  end if;
  if n > 0 then perform private.push_fire(); end if;
  return n;
end $$;

revoke all on function private.wk_ts(date, time) from public, anon, authenticated;
grant execute on function private.wk_ts(date, time) to authenticated;
revoke all on function public.work_report(date, time, time, bigint), public.work_unreport(bigint), public.work_me() from public, anon;
grant execute on function public.work_report(date, time, time, bigint), public.work_unreport(bigint), public.work_me() to authenticated;

notify pgrst, 'reload schema';
commit;

-- check (should be 2 / true)
select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('work_report', 'work_unreport')) fns,
       (select prosrc like '%recent%' from pg_proc where oid = 'public.work_me()'::regprocedure) me_recent;
