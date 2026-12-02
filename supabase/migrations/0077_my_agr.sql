-- 0077 (Orel 2026-11-23): Mor's personal dashboard counts support agreements the way the team table and the home tile do:
-- company-wide "כניסות לליווי" (Fireberry deals יד 1 / יד 2 whose linked meeting is "הגיע וחתם", by the deal's creation day),
-- not only the meetings where she is the seller. A team member gets the count plus the rows she owns; never other people's names.
create or replace function public.my_agr(p_from date, p_to date, p_as text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[]; tot int; own jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  me := private.my_personas();
  if p_as is not null then
    if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
    me := array[p_as];
  end if;
  with dl as (
    select d.deal_id id, d.lead, d.dtype, d.process, d.owner, private.il_day(d.created_at) dc
      from public.fb_deal_facts d
     where d.dtype in ('1', '2') and (select x.status from public.fb_meet_dash x where x.fb_id = d.meet_id) = '9'
       and private.il_day(d.created_at) >= p_from and private.il_day(d.created_at) <= p_to)
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('id', dl.id, 'lead', dl.lead, 'd', dl.dc, 'name', n.data->>'name',
           'ty', coalesce((select name from public.fb_picklist where field = 'deal_type' and value = dl.dtype), dl.dtype),
           'st', coalesce((select name from public.fb_picklist where field = 'deal_process' and value = dl.process), dl.process))
           order by dl.dc desc) filter (where dl.owner = any(me)), '[]')
    into tot, own
    from dl left join public.app_leads n on n.id = dl.lead;
  return jsonb_build_object('total', tot, 'own', own);
end $$;
revoke all on function public.my_agr(date, date, text) from public, anon;
grant execute on function public.my_agr(date, date, text) to authenticated;
