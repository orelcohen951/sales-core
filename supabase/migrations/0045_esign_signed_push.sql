-- 0045 (Orel 2026-11-19, team meeting item 5): "to see in the system when the agreement was sent to the client, when he
-- opened it and when he signed it. The moment the client signs, an alert that the agreement was signed."
--
-- Sent / opened / signed are already kept per agreement (es_requests, 0034) and shown on the agreement rows.
-- This adds the alert: the moment PowerDoc reports a signature (support agreement or purchase request), ONE phone push
-- goes to the people in push_config.esign_to (default: only Orel), and to whoever sent it when esign_rep is on (off for now).
--
-- The push rides on the person-addressed queue that 0043 built for closed deals (kind 'deal' = "to the personas written
-- on it", kept up to 24h), so push_claim and the push-send function do not change.
-- It never blocks recording the signature: any error here is only a warning.
begin;

alter table public.push_config add column if not exists esign_to  text[]  not null default '{orel}';
alter table public.push_config add column if not exists esign_rep boolean not null default false;

-- the phone switch in the bell: also whoever hears about signatures
create or replace function private.push_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_personas() &&
         (select c.newlead_to || c.deal_to || c.esign_to from public.push_config c where c.id = 1)
$$;

create or replace function private.es_signed_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cfg public.push_config; nm text; to_p text[]; rep text[]; prq boolean;
begin
  if new.status <> 'signed' or old.status = 'signed' then return null; end if;
  select * into cfg from public.push_config c where c.id = 1;
  select coalesce(nullif(btrim(left(l.data->>'name', 80)), ''), 'לקוח') into nm from public.app_leads l where l.id = new.lead_id;
  if cfg.esign_rep and new.sent_by is not null then
    select p.app_users into rep from public.profiles p where p.id = new.sent_by and p.active;
  end if;
  to_p := array(select distinct x from unnest(coalesce(cfg.esign_to, '{}') || coalesce(rep, '{}')) x where x is not null);
  if cardinality(to_p) = 0 then return null; end if;
  prq := new.title like '%בקשה לרכישת%' or new.tpl like 'kg%';
  insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
  values ('deal', new.lead_id,
          case when prq then '✍️ בקשת רכישה נחתמה: ' else '✍️ הסכם נחתם: ' end || coalesce(nm, 'לקוח'),
          left(coalesce(nullif(new.title, ''), 'הסכם'), 90) || ' · נשלח '
            || to_char(new.sent_at at time zone 'Asia/Jerusalem', 'DD.MM HH24:MI')
            || case when new.opened_at is not null and new.opened_at < new.signed_at - interval '1 minute'
                    then ' · נפתח ' || to_char(new.opened_at at time zone 'Asia/Jerusalem', 'DD.MM HH24:MI') else '' end
            || ' · נחתם ' || to_char(coalesce(new.signed_at, now()) at time zone 'Asia/Jerusalem', 'DD.MM HH24:MI'),
          '/#client-' || new.lead_id, to_p);
  perform private.push_fire();
  return null;
exception when others then
  raise warning 'es_signed_push: %', sqlerrm;
  return null;
end $$;
drop trigger if exists es_requests_signed_push on public.es_requests;
create trigger es_requests_signed_push after update of status on public.es_requests
  for each row execute function private.es_signed_push();

revoke all on function private.es_signed_push(), private.push_me_allowed() from public, anon, authenticated;

commit;
