-- 0201 שעות עבודה: תמרה ומור מקלידות שעת כניסה כשהן מגיעות, ושעת יציאה כשהן יוצאות. המערכת מחשבת את הסה״כ.
-- Orel 2026-12-02: "תעשה לה רק שעת כניסה / ורק שהיא יוצאת אז זמן יציאה / ואז זה יחשב לבד".
-- Builds on 0170/0178/0198 (work_shifts, work_report / work_unreport / work_me stay as they are).
-- public.work_in(p_day, p_start)  saves the entry alone (an open row at the time she typed, any day up to 90 back).
-- public.work_out(p_end)          closes her open row at the exit time she typed (after midnight = next day, at most 16h).
-- The evening reminder for an open row (0183: "לא נלחצה יציאה ... לחצי יציאה") already fits, unchanged.
begin;

create or replace function public.work_in(p_day date, p_start time) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); today date := private.wk_day(now()); s timestamptz; n public.work_shifts;
        who text := coalesce(nullif(private.my_name(), ''), 'עובדת');
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_start is null then raise exception 'bad_time' using errcode = '22023'; end if;
  if p_day > today or p_day < today - 90 then raise exception 'bad_day' using errcode = '22023'; end if;
  if exists (select 1 from public.work_shifts w where w.persona = p and w.end_at is null) then
    raise exception 'open_exists' using errcode = '22023';
  end if;
  s := date_trunc('minute', private.wk_ts(p_day, p_start));
  if s > now() + interval '15 minutes' then raise exception 'future' using errcode = '22023'; end if;
  if private.wk_overlap(p, s, s + interval '1 minute', null) then raise exception 'overlap' using errcode = '22023'; end if;
  insert into public.work_shifts(persona, user_id, start_at, how, edited_name, edited_at)
  values (p, auth.uid(), s, 'self', who, now()) returning * into n;
  insert into public.work_shift_log(shift_id, persona, by_name, what, new_row) values (n.id, p, who, 'add', to_jsonb(n));
  return public.work_me();
end $$;

create or replace function public.work_out(p_end time) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p text := private.wk_me(); o public.work_shifts; n public.work_shifts; e timestamptz; d date;
        who text := coalesce(nullif(private.my_name(), ''), 'עובדת');
begin
  if p is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_end is null then raise exception 'bad_time' using errcode = '22023'; end if;
  select * into o from public.work_shifts w where w.persona = p and w.end_at is null for update;
  if o.id is null then raise exception 'no_open' using errcode = 'P0002'; end if;
  d := private.wk_day(o.start_at);
  e := date_trunc('minute', private.wk_ts(d, p_end));
  if e <= o.start_at then e := date_trunc('minute', private.wk_ts(d + 1, p_end)); end if;   -- left after midnight
  if e <= o.start_at or e > o.start_at + interval '16 hours' then raise exception 'bad_time' using errcode = '22023'; end if;
  if e > now() + interval '15 minutes' then raise exception 'future_out' using errcode = '22023'; end if;
  if private.wk_overlap(p, o.start_at, e, o.id) then raise exception 'overlap' using errcode = '22023'; end if;
  update public.work_shifts set end_at = e, how = 'self', edited_name = who, edited_at = now() where id = o.id returning * into n;
  insert into public.work_shift_log(shift_id, persona, by_name, what, old_row, new_row) values (o.id, p, who, 'fix', to_jsonb(o), to_jsonb(n));
  return public.work_me();
end $$;

revoke all on function public.work_in(date, time), public.work_out(time) from public, anon;
grant execute on function public.work_in(date, time), public.work_out(time) to authenticated;

notify pgrst, 'reload schema';
commit;

-- check (should be 2)
select count(*) fns from pg_proc where pronamespace = 'public'::regnamespace and proname in ('work_in', 'work_out');
