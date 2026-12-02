-- ManyChat -> live system (Orel 2026-11-23: "I want it in sync and everything comes in to us"; "we have ManyChat").
-- Meta lets our own app read Instagram DMs only after Tech-Provider + App Review. ManyChat is already approved and connected
-- to the Instagram account, so a ManyChat rule posts every new DM to the edge function manychat-hook, which calls mc_take.
-- 1. Same pipeline as Meta's own webhook (ig_take): stored in ig_inbox, IG- card for a new person, note for a known one,
--    a phone in the text goes on the card. Nothing is ever sent back to Instagram.
-- 2. People already entered by hand on 23/11 have cards named IG-<username>; their messages land on that card, not a new one.
-- 3. Guard: the caller must send the shared secret kept in vault 'mc_hook_secret' (never in chat or in the repo).
-- 4. Service role only.
begin;
create or replace function public.mc_take(p jsonb, p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare want text; cid text; un text; who text; body text; ph text; ref text; nm text; r jsonb; nid bigint; known text;
begin
  select decrypted_secret into want from vault.decrypted_secrets where name = 'mc_hook_secret';
  if want is null or coalesce(p_secret, '') <> want then raise exception 'forbidden' using errcode = '42501'; end if;
  who := regexp_replace(coalesce(p->>'contact_id', ''), '[^0-9]', '', 'g');
  if who !~ '^[0-9]{1,30}$' then return jsonb_build_object('ok', false, 'error', 'contact_id'); end if;
  un := nullif(lower(regexp_replace(left(coalesce(p->>'username', ''), 80), '[^A-Za-z0-9._]', '', 'g')), '');
  nm := nullif(btrim(left(coalesce(p->>'name', ''), 80)), '');
  body := left(coalesce(p->>'text', ''), 3900);
  -- a phone ManyChat already collected counts like a phone written in the message
  if coalesce(p->>'phone', '') <> '' and private.find_mobile(body) is null then body := body || ' ' || left(p->>'phone', 30); end if;
  ref := 'mc-' || who || '-' || md5(body || coalesce(p->>'at', to_char(now(), 'YYYYMMDDHH24MI')));

  -- a card entered by hand (IG-<username>)
  if un is not null and exists (select 1 from public.app_leads where id = 'IG-' || un) then
    cid := 'IG-' || un;
    ph := private.find_mobile(body);
    insert into public.ig_inbox(ref, igsid, username, kind, body, phone, lead_id, fwd_status)
    values (ref, who, un, 'dm', body, ph, cid, 'none') on conflict (ref) do nothing returning id into nid;
    if nid is null then return jsonb_build_object('ok', true, 'dup', true); end if;
    perform private.mh_note(cid, 'אינסטגרם', 'הודעה באינסטגרם: ' || left(body, 300));
    if ph is not null then
      select l.id into known from public.app_leads l where private.vc_phone(l.data->>'phone') = ph and l.id <> cid limit 1;
      if known is null then
        update public.app_leads set data = data || jsonb_build_object('phone', '0' || ph,
          'next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'השאיר טלפון באינסטגרם: להתקשר עכשיו'))
         where id = cid and coalesce(data->>'phone', '') = '';
      end if;
    end if;
    return jsonb_build_object('ok', true, 'lead', cid);
  end if;

  r := public.ig_take(jsonb_build_object('ref', ref, 'igsid', who, 'username', un, 'kind', 'dm', 'body', body,
                                         'at', coalesce(nullif(p->>'at', ''), now()::text)));
  -- a real name from ManyChat instead of '@username'
  if nm is not null then
    update public.app_leads set data = data || jsonb_build_object('name', nm)
     where id = 'IG-' || who and (data->>'name' like '@%' or data->>'name' = 'פנייה מאינסטגרם');
  end if;
  update public.app_leads set data = data || jsonb_build_object('srcLabel', 'אינסטגרם - דיירקט של אור', 'pushHow', 'דיירקט באינסטגרם של אור')
   where id = 'IG-' || who and not (data ? 'srcLabel');
  return r;
end $$;
revoke all on function public.mc_take(jsonb, text) from public, anon, authenticated;
grant execute on function public.mc_take(jsonb, text) to service_role;
commit;
