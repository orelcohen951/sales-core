-- 0048 (Orel 2026-11-20, change to 0047): "the WhatsApp group opens only after the client signed the support agreement,
-- with Mor + Snir + the Bulldog number, and they get a first welcome message from the Bulldog number (בהצלחה וכו')".
--
-- * When: the moment PowerDoc reports the SUPPORT agreement signed (es_requests.status -> 'signed'). A purchase request
--   (בקשת רכישה, tpl kg*) never opens a group. A status change or a Fireberry closing no longer does (0047's deal trigger
--   is removed). Still one group per client, ever, and still only while the mode is test/live (default off).
-- * Who: the client + Mor (persona dana) + Snir (persona yossi). The Bulldog number is in every group by itself: it is
--   the one that opens the group. The seller is no longer added on top (add_rep off). All still editable in the screen.
-- * Welcome: from the Bulldog number, signed "צוות מיי סייד" (replaces the default text only if nobody edited it).
begin;

-- 1. the trigger moves from the closed-deal record to the signature itself
drop trigger if exists deal_alerts_wg on public.deal_alerts;

create or replace function private.wg_on_sign() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads;
begin
  if new.status <> 'signed' or old.status = 'signed' then return null; end if;
  if new.tpl like 'kg%' or new.title like '%בקשה לרכישת%' or new.title like '%בקשת רכישה%' then return null; end if;   -- purchase request
  select * into l from public.app_leads where id = new.lead_id;
  if found then perform private.wg_add(l, 'auto'); end if;
  return null;
exception when others then
  raise warning 'wg_on_sign: %', sqlerrm;            -- never block recording the signature because of the group
  return null;
end $$;
drop trigger if exists es_requests_wg on public.es_requests;
create trigger es_requests_wg after update of status on public.es_requests for each row execute function private.wg_on_sign();

-- 2. default members: Mor + Snir (phones are filled in the screen; a member without a phone is not added)
update public.wg_config set
  add_rep = false,
  team = case when team = '[]'::jsonb
              then '[{"id":"dana","name":"מור","phone":""},{"id":"yossi","name":"שניר","phone":""}]'::jsonb else team end,
  base = (select array(select distinct x from unnest(base || '{dana,yossi}'::text[]) x)),
  updated_at = now()
where id = 1;
alter table public.wg_config alter column add_rep set default false;

-- 3. the welcome text: from the Bulldog number, "בהצלחה" (only when still the 0047 default)
update public.wg_config set welcome =
'היי {first}, מזל טוב והרבה בהצלחה! 🎉
ברוכים הבאים למשפחת מיי סייד.
בקבוצה הזו נמצאים מור ושניר, שילוו אתכם מעכשיו ועד המפתח.
כאן נעדכן אתכם בכל שלב, נשלח מסמכים ונענה על כל שאלה, מהר ובמקום אחד.
שמחים שבחרתם בנו לדרך הזאת 🙏
צוות מיי סייד'
where id = 1 and welcome like 'היי {first}, ברוכים הבאים למשפחת מיי סייד!%{rep}, מיי סייד';

notify pgrst, 'reload schema';
commit;
