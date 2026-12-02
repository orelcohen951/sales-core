-- 0173 "בוטלה לבקשת הלקוח" מבטל באמת את הפגישה (גם ביומן וגם את התזכורת ללקוח). לוחצים Run.
-- Orel 2026-11-30: "תמרה לא מצליחה לבטל פגישה, תראה מה הבאג".
-- Found (DB): סמי בלטר asked on WhatsApp to cancel his 2.12 13:30 meeting. Tamara pressed "בוטלה" in the client-request
-- box (wa_resched). That button only wrote a note: it was made when meetings lived in Fireberry ("cancel it there").
-- Since 0143 the meeting is ours (app_meets), so it stayed in the calendar and the day-before WhatsApp reminder to the
-- client was still waiting. Also, the Fireberry sync had rewritten the card's meeting without its system id (mId), so
-- the card showed no "ביטול הפגישה" button at all.
-- Fix:
--   1. resched_done(id, 'cancel') also cancels the meeting it is about (app_meets 'm:<id>', or a Fireberry meeting that
--      0143 turned into ours), exactly like "ביטול הפגישה" (meet_cancel): status cancel, its WhatsApp messages stop
--      (app_meets_auto trigger). Returns the cancelled meeting id so the card drops it.
--   2. app_leads: when the card's meeting is a converted Fireberry meeting (fbId in private.fb_meet_native) and has no
--      mId, the mId is put back, so "שינוי מועד" / "ביטול הפגישה" show on the card. Runs on every save, and once now.
--   3. Once now: client requests already answered "בוטלה" whose meeting is still set in the future are cancelled.
-- Fireberry is never written. Nothing is sent to clients (cancelling only stops the reminders).
begin;

-- the system meeting a request is about (null if none / not ours)
create or replace function private.rs_meet_id(p_meet text, p_lead text, p_start timestamptz) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.id from public.app_meets m where p_meet like 'm:%' and m.id::text = substr(p_meet, 3) and m.status = 'set'),
    (select m.id from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
      where p_meet like 'fb:%' and n.fb_id = lower(substr(p_meet, 4)) and m.status = 'set'),
    (select m.id from public.app_meets m where m.lead_id = p_lead and m.start_at = p_start and m.status = 'set' limit 1))
$$;
revoke all on function private.rs_meet_id(text, text, timestamptz) from public, anon, authenticated;

create or replace function public.resched_done(p_id bigint, p_how text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare r record; w record; mid uuid;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_how is null or p_how not in ('moved', 'kept', 'cancel') then raise exception 'bad_answer' using errcode = '22023'; end if;
  select * into r from private.rs_open(private.is_manager()) q where q.id = p_id;
  if not found then
    if exists (select 1 from public.wa_resched x where x.id = p_id and x.done_at is not null) then return jsonb_build_object('ok', true, 'already', true); end if;
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.wa_resched x set done_at = now(), done_by = auth.uid(), done_how = p_how,
         done_name = coalesce((select p.full_name from public.profiles p where p.id = auth.uid()), '')
   where x.id = p_id and x.done_at is null;
  -- 0173: "בוטלה" cancels the meeting itself (same as meet_cancel)
  if p_how = 'cancel' then
    select * into w from public.wa_resched x where x.id = p_id;
    mid := private.rs_meet_id(w.meet, w.lead, w.start_at);
    if mid is not null then
      update public.app_meets m set status = 'cancel', cancelled_at = now(), cancelled_by = auth.uid()
       where m.id = mid and m.status = 'set';
    end if;
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wa_resched', p_id::text, jsonb_build_object('lead', r.lead, 'how', p_how, 'meet_cancelled', mid));
  return jsonb_build_object('ok', true, 'lead', r.lead, 'cancelled', mid);
end $function$;

-- 2. keep the system id on a converted Fireberry meeting in the card
create or replace function private.app_leads_meet_mid() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mid uuid;
begin
  if jsonb_typeof(new.data -> 'meet') <> 'object' or coalesce(new.data -> 'meet' ->> 'mId', '') <> ''
     or coalesce(new.data -> 'meet' ->> 'fbId', '') = '' then return new; end if;
  select n.meet_id into mid from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
   where n.fb_id = lower(new.data -> 'meet' ->> 'fbId') and m.status = 'set';
  if mid is not null then new.data := jsonb_set(new.data, '{meet,mId}', to_jsonb(mid::text)); end if;
  return new;
end $$;
revoke all on function private.app_leads_meet_mid() from public, anon, authenticated;
drop trigger if exists app_leads_b2_meet_mid on public.app_leads;
create trigger app_leads_b2_meet_mid before insert or update of data on public.app_leads
  for each row execute function private.app_leads_meet_mid();

-- once now: cards that lost it (no notification: no login here)
update public.app_leads l set data = l.data
 where jsonb_typeof(l.data -> 'meet') = 'object' and coalesce(l.data -> 'meet' ->> 'mId', '') = ''
   and exists (select 1 from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
                where n.fb_id = lower(l.data -> 'meet' ->> 'fbId') and m.status = 'set');

-- 3. once now: requests already answered "בוטלה" whose meeting is still on
create temp table t0173 on commit drop as
  select x.id rs, x.lead, x.done_by, private.rs_meet_id(x.meet, x.lead, x.start_at) mid
    from public.wa_resched x where x.done_how = 'cancel' and x.start_at > now();
update public.app_meets m set status = 'cancel', cancelled_at = now(), cancelled_by = t.done_by
  from t0173 t where m.id = t.mid and m.status = 'set';
-- and the card stops showing it
update public.app_leads l set data = jsonb_set(l.data, '{meet}', 'null'::jsonb) || jsonb_build_object('mst', 'cancel')
  from t0173 t where l.id = t.lead and t.mid is not null and (l.data -> 'meet' ->> 'mId') = t.mid::text;

select (select count(*) from t0173 where mid is not null) as cancelled_now,
       (select string_agg(m.id::text || ' ' || m.status, ', ') from public.app_meets m join t0173 t on t.mid = m.id) as rows,
       position('0173' in pg_get_functiondef('public.resched_done(bigint,text)'::regprocedure)) > 0 as resched_ok;
commit;
