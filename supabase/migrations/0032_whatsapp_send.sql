-- 0032 (Orel 2026-11-18): send WhatsApp from the client card through Bulldog's API.
-- Flow: browser -> Edge Function wa-send (Verify JWT ON) -> wa_send_prep (as the user: 2FA, sees the lead, rate limit)
--       -> Bulldog POST /v1/messages (key only in the Edge Function secret BULLDOG_API_KEY) -> wa_record_sent (service role).
-- Bulldog then sends its own message:out:new webhook for the same message with ITS id; the trigger below merges it into
-- the row we recorded (same client + same text within 10 minutes), so the card never shows the message twice.
begin;

alter table public.wa_messages add column if not exists sent_by uuid;
create index if not exists wa_messages_sent_by on public.wa_messages(sent_by, created_at desc) where sent_by is not null;

-- who may send to this lead, and where to (called with the user's own token)
create or replace function public.wa_send_prep(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ph text; nm text;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select private.vc_phone(l.data->>'phone') into ph from public.app_leads l
   where l.id = p_id and private.can_see_lead(l.rep, l.coord, l.data);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if ph is null or length(ph) < 8 then raise exception 'no_phone' using errcode = '22023'; end if;
  if (select count(*) from public.wa_messages m where m.sent_by = auth.uid() and m.created_at > now() - interval '1 minute') >= 20
  or (select count(*) from public.wa_messages m where m.sent_by = auth.uid() and m.created_at > now() - interval '1 day') >= 400
  then raise exception 'rate_limited' using errcode = '54000'; end if;
  select coalesce(nullif(btrim(p.full_name), ''), 'משתמש') into nm from public.profiles p where p.id = auth.uid();
  return jsonb_build_object('phone', '+972' || ph, 'name', nm, 'uid', auth.uid());
end $$;
revoke all on function public.wa_send_prep(text) from public, anon;
grant execute on function public.wa_send_prep(text) to authenticated;

-- record a message we sent (service role only, after Bulldog accepted it)
create or replace function public.wa_record_sent(p_lead text, p_msg_id text, p_body text, p_agent text, p_uid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare ph text; hit text;
begin
  select private.vc_phone(l.data->>'phone') into ph from public.app_leads l where l.id = p_lead;
  if ph is null or coalesce(p_msg_id, '') = '' then return null; end if;
  -- Bulldog's webhook was faster: stamp the row it made
  select m.msg_id into hit from public.wa_messages m
   where m.client_phone = ph and m.direction = 'out' and m.body = left(coalesce(p_body, ''), 8000)
     and m.sent_by is null and m.agent = '' and m.created_at > now() - interval '10 minutes'
   order by m.created_at limit 1;
  if hit is not null then
    update public.wa_messages set sent_by = p_uid, agent = left(coalesce(p_agent, ''), 120) where msg_id = hit;
    return hit;
  end if;
  insert into public.wa_messages(msg_id, at, direction, client_phone, body, agent, status, lead_id, sent_by)
  values ('api:' || left(p_msg_id, 190), now(), 'out', ph, left(coalesce(p_body, ''), 8000), left(coalesce(p_agent, ''), 120), 'sent', p_lead, p_uid)
  on conflict (msg_id) do nothing;
  return 'api:' || left(p_msg_id, 190);
end $$;
revoke all on function public.wa_record_sent(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.wa_record_sent(text, text, text, text, uuid) to service_role;

-- Bulldog's webhook copy of a message we already recorded: merge into our row (keep our sender, take Bulldog's id/line/status)
create or replace function private.wa_merge_sent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare hit text;
begin
  if new.direction <> 'out' or new.msg_id like 'api:%' then return new; end if;
  select m.msg_id into hit from public.wa_messages m
   where m.msg_id like 'api:%' and m.client_phone = new.client_phone and m.body = new.body
     and m.created_at > now() - interval '10 minutes'
   order by m.created_at limit 1
   for update;
  if hit is null then return new; end if;
  update public.wa_messages set msg_id = new.msg_id, line = coalesce(nullif(new.line, ''), line),
         status = coalesce(nullif(new.status, ''), status), at = new.at
   where msg_id = hit;
  return null;
end $$;
drop trigger if exists wa_messages_merge_sent on public.wa_messages;
create trigger wa_messages_merge_sent before insert on public.wa_messages
  for each row execute function private.wa_merge_sent();

notify pgrst, 'reload schema';
commit;
