-- 0176 הזזה או ביטול של פגישה שהגיעה מפיירברי מעדכנים גם את הפגישה בפיירברי (כדי שתישאר רק החדשה). לוחצים Run.
-- Orel 2026-11-30: "תעשה ששינוי פגישה יבטל את הישנה ויהיה רק את החדה"; card "לבטל אוטומטית בפיירברי" -> "כן, לבטל בפיירברי".
-- Only meetings that came from Fireberry (0143 turned them into ours, linked in private.fb_meet_native). For them the
-- Fireberry activity kept the old time, so the seller's Google (Fireberry's own sync) kept the old meeting.
--   * moved in the app (meet_move)       -> the SAME Fireberry meeting gets the new time (scheduledstart/scheduledend).
--     Not "cancel + new": the counts (meet_dash_all, 0143) read the Fireberry row of a converted meeting, so a
--     cancelled Fireberry row would count the meeting as cancelled. Moving it keeps one meeting, at the new time.
--   * cancelled in the app (meet_cancel, "בוטלה לבקשת הלקוח") -> the Fireberry meeting gets status 2 "בוטלה".
-- The writes are queued here and sent by the edge function fb-meet-write (only PUT /api/record/6/<id>, only those 3
-- fields, only when the Fireberry meeting is still "נקבעה"). Everything else stays read-only on Fireberry.
-- Once now: אמיר יושינסקי (moved to 2/12) and סמי בלטר (cancelled) are queued.
begin;

create table if not exists private.fb_write_q(
  id bigserial primary key,
  fb_id text not null,
  meet_id uuid not null,
  op text not null check (op in ('move', 'cancel')),
  start_at timestamptz,
  end_at timestamptz,
  created_at timestamptz not null default now(),
  tries int not null default 0,
  done_at timestamptz,
  ok boolean,
  res text);
create index if not exists fb_write_q_open on private.fb_write_q(id) where done_at is null;
revoke all on private.fb_write_q from public, anon, authenticated;

create or replace function private.fb_wq_add(p_meet uuid, p_op text, p_start timestamptz, p_end timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare f text;
begin
  select n.fb_id into f from private.fb_meet_native n where n.meet_id = p_meet limit 1;
  if f is null then return; end if;
  -- only the latest wish counts
  update private.fb_write_q q set done_at = now(), ok = false, res = 'replaced' where q.fb_id = f and q.done_at is null;
  insert into private.fb_write_q(fb_id, meet_id, op, start_at, end_at) values (f, p_meet, p_op, p_start, p_end);
end $$;
revoke all on function private.fb_wq_add(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function private.app_meets_fb_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.fb_meet_native n where n.meet_id = new.id) then return new; end if;
  if new.status = 'cancel' and old.status is distinct from 'cancel' then
    perform private.fb_wq_add(new.id, 'cancel', null, null);
  elsif new.status = 'set' and (new.start_at is distinct from old.start_at or new.end_at is distinct from old.end_at) then
    perform private.fb_wq_add(new.id, 'move', new.start_at, new.end_at);
  end if;
  return new;
end $$;
revoke all on function private.app_meets_fb_write() from public, anon, authenticated;
drop trigger if exists app_meets_fb_write on public.app_meets;
create trigger app_meets_fb_write after update of start_at, end_at, status on public.app_meets
  for each row execute function private.app_meets_fb_write();

-- for the edge function only (service_role, after fb_check_cron)
create or replace function public.fb_wq_next() returns setof jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'fb_id', q.fb_id, 'op', q.op,
           'start', to_char(q.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'),
           'end', to_char(q.end_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI:SS'))
    from private.fb_write_q q where q.done_at is null and q.tries < 5 order by q.id limit 20
$$;
create or replace function public.fb_wq_done(p_id bigint, p_ok boolean, p_res text, p_final boolean) returns void
language sql security definer set search_path = '' as $$
  update private.fb_write_q q set tries = q.tries + 1, res = left(p_res, 500),
         ok = case when p_final or p_ok then p_ok end, done_at = case when p_final or p_ok or q.tries >= 4 then now() end
   where q.id = p_id and q.done_at is null
$$;
revoke all on function public.fb_wq_next() from public, anon, authenticated;
revoke all on function public.fb_wq_done(bigint, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.fb_wq_next() to service_role;
grant execute on function public.fb_wq_done(bigint, boolean, text, boolean) to service_role;

-- every minute, only when something waits
create or replace function private.fb_wq_fire() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.fb_write_q q where q.done_at is null and q.tries < 5) then return; end if;
  perform net.http_post(
    url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/fb-meet-write',
    headers := jsonb_build_object('content-type', 'application/json',
               'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fb_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 55000);
end $$;
revoke all on function private.fb_wq_fire() from public, anon, authenticated;
select cron.unschedule('fb-meet-write') where exists (select 1 from cron.job where jobname = 'fb-meet-write');
select cron.schedule('fb-meet-write', '* * * * *', 'select private.fb_wq_fire()');

-- once now: converted Fireberry meetings already moved / cancelled in the app, still in the future
insert into private.fb_write_q(fb_id, meet_id, op, start_at, end_at)
select n.fb_id, m.id, case when m.status = 'cancel' then 'cancel' else 'move' end, m.start_at, m.end_at
  from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
  join public.fb_meet_dash d on lower(d.fb_id) = n.fb_id
 where d.status = '3' and greatest(m.start_at, d.start_at) > now()
   and ((m.status = 'cancel') or (m.status = 'set' and (m.start_at <> d.start_at or m.end_at <> d.end_at)))
   and not exists (select 1 from private.fb_write_q q where q.fb_id = n.fb_id);

select (select string_agg(q.op || ' ' || q.fb_id, ', ') from private.fb_write_q q where q.done_at is null) as queued,
       (select count(*) from cron.job where jobname = 'fb-meet-write') as cron_ok;
commit;
