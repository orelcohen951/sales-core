-- 0177 כרטיס לקוח: פגישה שבוטלה אצלנו לא חוזרת לכרטיס מהסנכרון של פיירברי (כדי שיהיה אפשר לקבוע פגישה חדשה). לוחצים Run.
-- After 0176 marked סמי בלטר's Fireberry meeting "בוטלה", the Fireberry sync wrote that meeting back into his card
-- (fbStatus 2). The calendar ignores it, but the card treats it as an upcoming meeting and hides "קביעת פגישה".
-- Fix: the card trigger from 0173 (app_leads_b2_meet_mid) now also drops a card meeting whose linked system meeting
-- (private.fb_meet_native) is cancelled, exactly as "ביטול הפגישה" does (meet null, mst cancel). Once now for the cards
-- that have it. Fireberry is not touched.
begin;

create or replace function private.app_leads_meet_mid() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mid uuid; mst text;
begin
  if jsonb_typeof(new.data -> 'meet') <> 'object' or coalesce(new.data -> 'meet' ->> 'fbId', '') = '' then return new; end if;
  select n.meet_id, m.status into mid, mst from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
   where n.fb_id = lower(new.data -> 'meet' ->> 'fbId') order by (m.status = 'set') desc limit 1;
  if mid is null then return new; end if;
  if mst = 'cancel' then
    new.data := jsonb_set(new.data, '{meet}', 'null'::jsonb) || jsonb_build_object('mst', 'cancel');
  elsif mst = 'set' and coalesce(new.data -> 'meet' ->> 'mId', '') = '' then
    new.data := jsonb_set(new.data, '{meet,mId}', to_jsonb(mid::text));
  end if;
  return new;
end $$;
revoke all on function private.app_leads_meet_mid() from public, anon, authenticated;

-- once now
update public.app_leads l set data = l.data
 where jsonb_typeof(l.data -> 'meet') = 'object'
   and exists (select 1 from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
                where n.fb_id = lower(l.data -> 'meet' ->> 'fbId') and m.status = 'cancel');

select count(*) as cards_still_showing_cancelled from public.app_leads l
 where jsonb_typeof(l.data -> 'meet') = 'object'
   and exists (select 1 from private.fb_meet_native n join public.app_meets m on m.id = n.meet_id
                where n.fb_id = lower(l.data -> 'meet' ->> 'fbId') and m.status = 'cancel');
commit;
