-- 0033 (Orel 2026-11-18): "the moment a client answers, whoever wrote to them gets an alert".
-- wa_my_alerts(since): incoming WhatsApp messages (stored after `since`) whose client's LAST outgoing message before it
-- was sent by me: from the dashboard (sent_by = me) or from the Bulldog app under my exact name (agent = profiles.full_name).
-- Only the caller's own alerts; 2FA required; at most the last 24 hours and 50 rows per call.
begin;

create index if not exists wa_messages_created on public.wa_messages(created_at desc);

create or replace function public.wa_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); nm text; res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(btrim(p.full_name), '') into nm from public.profiles p where p.id = me;
  select coalesce(jsonb_agg(t.x order by t.ts), '[]') into res from (
    select i.created_at as ts, jsonb_build_object('id', i.msg_id, 'ts', i.created_at, 'at', i.at, 'body', left(i.body, 140), 'kind', i.kind,
             'name', coalesce(nullif(l.data->>'name', ''), nullif(i.client_name, ''), '0' || i.client_phone), 'lead', l.id) as x
      from public.wa_messages i
      left join lateral (select a.id, a.data from public.app_leads a
                          where private.vc_phone(a.data->>'phone') = i.client_phone and private.can_see_lead(a.rep, a.coord, a.data)
                          order by a.updated_at desc limit 1) l on true
     where i.direction = 'in'
       and i.created_at > greatest(coalesce(p_since, now()), now() - interval '1 day')
       and (select o.sent_by = me or (o.sent_by is null and nm <> '' and o.agent = nm)
              from public.wa_messages o
             where o.client_phone = i.client_phone and o.direction = 'out' and o.at <= i.at
             order by o.at desc limit 1) is true
     order by i.created_at limit 50) t;
  return jsonb_build_object('now', now(), 'items', res);
end $$;
revoke all on function public.wa_my_alerts(timestamptz) from public, anon;
grant execute on function public.wa_my_alerts(timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;
