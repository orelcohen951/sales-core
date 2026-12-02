-- 0037 (Orel 2026-11-18): "every time someone writes to us on WhatsApp we get it that same moment as an alert in the system".
-- wa_my_alerts(since) now returns EVERY incoming WhatsApp message the caller should hear about, with the reason:
--   'reply' : the client's last outgoing message before it was mine (0033, unchanged)
--   'mine'  : I am the lead's coordinator or adviser
--   'all'   : I am a manager/admin (managers hear every incoming message, also from numbers with no lead)
-- plus 'isNew' when this message is the one that opened a new WhatsApp lead (WA-<phone>), and 'stage' of the lead.
-- Same limits as before: 2FA/allowed only, own alerts only, last 24 hours, 50 rows per call.
begin;

create or replace function public.wa_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); nm text; mgr boolean := private.is_manager(); mine text[] := private.my_personas(); res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(btrim(p.full_name), '') into nm from public.profiles p where p.id = me;
  select coalesce(jsonb_agg(t.x order by t.ts), '[]') into res from (
    select i.created_at as ts, jsonb_build_object('id', i.msg_id, 'ts', i.created_at, 'at', i.at, 'body', left(i.body, 140), 'kind', i.kind,
             'name', coalesce(nullif(l.data->>'name', ''), nullif(i.client_name, ''), '0' || i.client_phone), 'lead', l.id,
             'phone', '0' || i.client_phone, 'stage', l.data->>'stage', 'why', w.why,
             'isNew', (l.id = 'WA-' || i.client_phone and not exists (select 1 from public.wa_messages e
                         where e.client_phone = i.client_phone and e.direction = 'in' and e.at < i.at))) as x
      from public.wa_messages i
      left join lateral (select a.id, a.data, a.rep, a.coord from public.app_leads a
                          where private.vc_phone(a.data->>'phone') = i.client_phone and private.can_see_lead(a.rep, a.coord, a.data)
                          order by a.updated_at desc limit 1) l on true
      cross join lateral (select case
          when (select o.sent_by = me or (o.sent_by is null and nm <> '' and o.agent = nm)
                  from public.wa_messages o
                 where o.client_phone = i.client_phone and o.direction = 'out' and o.at <= i.at
                 order by o.at desc limit 1) is true then 'reply'
          when l.id is not null and (l.rep = any(mine) or l.coord = any(mine)) then 'mine'
          when mgr then 'all' end as why) w
     where i.direction = 'in'
       and i.created_at > greatest(coalesce(p_since, now()), now() - interval '1 day')
       and w.why is not null
     order by i.created_at limit 50) t;
  return jsonb_build_object('now', now(), 'items', res);
end $$;
revoke all on function public.wa_my_alerts(timestamptz) from public, anon;
grant execute on function public.wa_my_alerts(timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;
