-- 0140: שינוי מועד לפגישה שנקבעה במערכת (26/11: תמרה לא הצליחה להזיז את הפגישה של אור ביום שני)
-- Until now a meeting booked here (app_meets, 0068) could only be cancelled: the booking card refuses a second meeting for the
-- same client ("has_meeting"), so there was no way to move it. meet_move changes the time (and, if wanted, the seller) of the
-- same row, so everything stays linked to it:
--   * same permission as meet_cancel (who booked it, the seller, managers) and the client must be visible to the user
--   * same checks as meet_book: valid time, 10 minutes to 60 days ahead, seller allowed, seller free (the meeting itself
--     excluded; only Or may get a meeting on top of another one, Orel 2026-11-25)
--   * Google Calendar: gcal_claim sees the changed body (new time / seller) and patches or moves the event by itself
--   * client WhatsApp (flow mbook): the waiting reminder moves with the meeting (24h before the new time; dropped if that
--     already passed). A new details message goes ONLY when p_notify is true (the person ticks it in the card).
--   * an open "client asked to postpone" request (0073) for this meeting is closed as 'moved'
--   * the card adds the note on the client (from when to when, by whom), as with booking
-- Fireberry is not written (it never was for these meetings).
begin;

create or replace function public.meet_move(p_id uuid, p_date date, p_time text, p_dur integer,
                                            p_owner text default null, p_notify boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.app_meets; l record; st timestamptz; en timestamptz; own text; rid bigint; ph text; s record; due timestamptz;
        nsent int := 0;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into m from public.app_meets x where x.id = p_id and x.status = 'set'
     and (x.created_by = auth.uid() or x.owner = any(private.my_personas()) or private.sees_all())
   for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  select x.id, x.data into l from public.app_leads x where x.id = m.lead_id and private.can_see_lead(x.rep, x.coord, x.data);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;

  own := coalesce(nullif(p_owner, ''), m.owner);
  if own not in ('dana', 'michal', 'yossi', 'orel', 'or') then raise exception 'bad_owner' using errcode = '22023'; end if;
  if p_date is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):(00|15|30|45)$' or p_dur is null or p_dur < 15 or p_dur > 240 then
    raise exception 'bad_time' using errcode = '22023'; end if;
  st := (p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Jerusalem';
  en := st + make_interval(mins => p_dur);
  if st < now() + interval '10 minutes' or st > now() + interval '60 days' then raise exception 'bad_time' using errcode = '22023'; end if;
  if st = m.start_at and en = m.end_at and own = m.owner then raise exception 'same_time' using errcode = '22023'; end if;

  -- the seller is free (this meeting itself not counted). Only Or may get a meeting on top of another one.
  if own <> 'or' and (exists (select 1 from public.app_team_meets t where t.status = 'set'
              and own = any(private.tm_logins(t.who)) and t.start_at < en and t.end_at > st)
  or exists (select 1 from public.app_meets x where x.owner = own and x.status = 'set' and x.id <> m.id
              and x.start_at < en and x.end_at > st)
  or exists (select 1 from public.fb_meet_dash x
              where x.owner = own and coalesce(x.status, '') <> '2' and coalesce(x.subject, '') !~* '^\s*cancell?ed'
                and x.start_at < en
                and coalesce(x.end_at, x.start_at + interval '1 hour') > st
                and coalesce(x.end_at, x.start_at + interval '1 hour') - x.start_at < interval '23 hours')) then
    raise exception 'busy' using errcode = '22023'; end if;
  if (select count(*) from public.audit_log a where a.actor_id = auth.uid() and a.table_name = 'app_meets' and a.at > now() - interval '1 minute') >= 12
  then raise exception 'rate_limited' using errcode = '54000'; end if;

  update public.app_meets x set start_at = st, end_at = en, owner = own where x.id = m.id;

  -- WhatsApp (mbook): move the waiting reminder(s) anchored to the meeting; optional new details message
  select r.id, r.phone into rid, ph from public.auto_runs r
   where r.flow = 'mbook' and r.lead_id = m.lead_id and r.ctx->>'key' = 'm:' || m.id and r.stopped_at is null
   order by r.id desc limit 1;
  if rid is not null then
    update public.auto_runs r set ctx = r.ctx || jsonb_build_object('meet_at', st, 'seller', own) where r.id = rid;
    for s in select q.id, st2.wait_min from public.auto_queue q
               join public.auto_steps st2 on st2.flow = q.flow and st2.n = q.n
              where q.run_id = rid and q.status = 'wait' and st2.anchor = 'meet' loop
      due := st + make_interval(mins => s.wait_min);
      if due < now() then
        update public.auto_queue q set status = 'skipped', note = 'הפגישה הוזזה: מועד התזכורת כבר עבר', done_at = now() where q.id = s.id;
      else
        update public.auto_queue q set due_at = due, note = 'הפגישה הוזזה' where q.id = s.id;
      end if;
    end loop;
    -- the reminder was not queued at booking (booked less than a day ahead) but fits now
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at, note)
    select rid, 'mbook', st2.n, st2.ch, m.lead_id, ph, st + make_interval(mins => st2.wait_min), 'הפגישה הוזזה'
      from public.auto_steps st2
     where st2.flow = 'mbook' and st2.on_ and st2.anchor = 'meet'
       and (st2.cond !~ '^t3[0-9]{2}$' or st2.cond = 't' || m.atype)
       and st + make_interval(mins => st2.wait_min) > now()
       and not exists (select 1 from public.auto_queue q where q.run_id = rid and q.n = st2.n and q.status in ('wait', 'sending'));
    if coalesce(p_notify, false) and not m.zoom then
      insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at, note)
      select rid, 'mbook', st2.n, st2.ch, m.lead_id, ph, now(), 'מועד חדש'
        from public.auto_steps st2
       where st2.flow = 'mbook' and st2.on_ and st2.anchor = 'start'
         and (st2.cond !~ '^t3[0-9]{2}$' or st2.cond = 't' || m.atype)
         -- still waiting to go out: it is filled at send time, so it already carries the new time
         and not exists (select 1 from public.auto_queue q where q.run_id = rid and q.n = st2.n and q.status in ('wait', 'sending'));
      get diagnostics nsent = row_count;
    end if;
  end if;

  -- an open "client asked to postpone" request for this meeting is handled
  update public.wa_resched w set done_at = now(), done_by = auth.uid(), done_how = 'moved',
         done_name = coalesce(private.my_name(), '')
   where w.meet = 'app:' || m.id and w.done_at is null;

  return jsonb_build_object('id', m.id, 'start_at', st, 'end_at', en, 'owner', own, 'notified', nsent > 0);
end $$;
revoke all on function public.meet_move(uuid, date, text, integer, text, boolean) from public, anon;
grant execute on function public.meet_move(uuid, date, text, integer, text, boolean) to authenticated;

-- check
select jsonb_build_object('ok', to_regprocedure('public.meet_move(uuid,date,text,integer,text,boolean)') is not null) as result;
commit;
