-- 0198 דיווח שעות: תמרה ומור כותבות בעצמן תאריך + כניסה + יציאה, על כל יום שעבר. בלי שעון שמחשב לבד.
-- Orel 2026-12-02: "תתקן לה אל תחשב לבד. שהיא תזין לבד מה שהיא רוצה" + "על איזה תאריך שבא לה".
-- 1) Cleanup: the 3 one-minute test taps of 30/11 (Tamara 16:38-16:39 + 16:43 still open, Mor 16:33-16:34). The open one
--    blocked every report (an open row counted as running until now). Kept in work_shift_log.
-- 2) wk_overlap: a row with no exit counts as one minute only (no longer "until now").
-- 3) work_report / work_unreport: any day up to 90 days back (was 7). work_report no longer closes an open row by itself.
-- 4) work_me: 'recent' = her rows of the last 31 days.
begin;

with d as (delete from public.work_shifts
            where id in (1, 2, 3) and start_at < '2026-12-01' and (end_at is null or end_at - start_at <= interval '2 minutes')
           returning *)
insert into public.work_shift_log(shift_id, persona, by_name, what, old_row)
select id, persona, 'ניקוי לחיצות ניסיון (אוראל)', 'del', to_jsonb(d) from d;

create or replace function private.wk_overlap(p text, s timestamptz, e timestamptz, skip bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.work_shifts w where w.persona = p and w.id is distinct from skip
                   and tstzrange(w.start_at, coalesce(w.end_at, w.start_at + interval '1 minute')) && tstzrange(s, e))
$$;

create or replace function public.work_report(p_day date, p_start time, p_end time, p_id bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); today date := private.wk_day(now()); s timestamptz; e timestamptz; o public.work_shifts;
        n public.work_shifts; who text := coalesce(nullif(private.my_name(), ''), 'עובדת');
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_start is null or p_end is null then raise exception 'bad_time' using errcode = '22023'; end if;
  if p_day > today or p_day < today - 90 then raise exception 'bad_day' using errcode = '22023'; end if;
  s := date_trunc('minute', private.wk_ts(p_day, p_start));
  e := date_trunc('minute', private.wk_ts(case when p_end <= p_start then p_day + 1 else p_day end, p_end));
  if e <= s or e > s + interval '16 hours' then raise exception 'bad_time' using errcode = '22023'; end if;
  if e > now() + interval '15 minutes' then raise exception 'future' using errcode = '22023'; end if;
  if p_id is not null then
    select * into o from public.work_shifts w where w.id = p_id and w.persona = p for update;
    if o.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if private.wk_day(o.start_at) < today - 90 then raise exception 'too_old' using errcode = '22023'; end if;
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
  if private.wk_day(o.start_at) < private.wk_day(now()) - 90 then raise exception 'too_old' using errcode = '22023'; end if;
  delete from public.work_shifts where id = o.id;
  insert into public.work_shift_log(shift_id, persona, by_name, what, old_row) values (o.id, p, who, 'del', to_jsonb(o));
  return public.work_me();
end $$;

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
    from public.work_shifts w where w.persona = p and private.wk_day(w.start_at) >= today - 31;
  return jsonb_build_object('can', true, 'persona', p, 'now', now(), 'today', today,
    'open', case when o.id is not null then jsonb_build_object('id', o.id, 'start', o.start_at, 'stale', private.wk_day(o.start_at) < today) end,
    'today_min', t, 'month_min', m, 'recent', rc);
end $$;

notify pgrst, 'reload schema';
commit;

-- check (should be 0 / true / true)
select (select count(*) from public.work_shifts where id in (1, 2, 3)) test_rows_left,
       (select prosrc like '%today - 90%' from pg_proc where oid = 'public.work_report(date,time,time,bigint)'::regprocedure) any_day,
       (select prosrc like '%today - 31%' from pg_proc where oid = 'public.work_me()'::regprocedure) recent_31;
