-- 0028 (Orel 2026-11-17): smart statuses in the client card. The card reads the client's own Voice Center calls
-- (answered or not) to set "אין מענה" / "נוצר קשר" by itself. Read-only; same visibility as the lead itself
-- (manager, the lead's seller / coordinator, finance on planning clients). Returns the last 30 calls, newest first.
-- ring = seconds it rang (Voice Center dial time): an unanswered attempt counts as "אין מענה" only from 20 s (Orel).
begin;
create or replace function public.lead_calls(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not exists (select 1 from public.app_leads l
                 where l.id = p_id and private.can_see_lead(l.rep, l.coord, l.data)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', c.at, 'dir', c.direction, 'ans', c.answered, 'sec', c.duration, 'ring', c.ring_time, 'who', c.persona)
                            order by c.at desc), '[]') into res
  from (select c.at, c.direction, c.answered, c.duration, c.ring_time, c.persona from public.vc_calls c
        where c.lead_id = p_id and c.cdr_type not in (9) and c.direction in ('in', 'out')
        order by c.at desc limit 30) c;
  return res;
end $$;
revoke all on function public.lead_calls(text) from public, anon;
grant execute on function public.lead_calls(text) to authenticated;
notify pgrst, 'reload schema';
commit;
