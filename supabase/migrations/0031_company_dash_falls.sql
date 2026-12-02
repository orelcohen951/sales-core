-- 0030: "נשירה מליווי" (Orel 2026-11-18): of the deals that entered support since 1.5.26, how many fell, how many bought,
-- how many are still in process, split יד 1 / יד 2. Managers only with 2FA. Still READ-ONLY on Fireberry.
-- Definitions (the same Fireberry deals as the "הסכמי ליווי" tile, so the numbers add up with it):
--   entered support = deal (עסקאות, 1016) of type יד 1 / יד 2, created since 1.5.26, whose linked meeting is "הגיע וחתם" (9)
--   fell            = process "ירד מליווי" (7) or "ירד מפריסייל" (12)
--   bought          = process "סגר עסקה ממתין למפתח" (5) / "קיבל מפתח" (6) / "רכש פריסייל" (11)
--   in process      = any other process
--   fell on         = Fireberry "תאריך ירידה מליווי" (left_at). Only "ירד מליווי" deals have it; "ירד מפריסייל" has none.
-- Each row: [deal id, lead, name, type, agreement day, process, outcome (fell/bought/open), fell day, purchase day, owner, process name]
create or replace function public.company_dash_falls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(q.id, q.lead, q.name, q.dtype, q.dc, q.process, q.outcome, q.dl, q.db, q.owner, q.pname)
                            order by q.dc, q.id), '[]') into res
    from (
      select d.deal_id id, d.lead, n.data->>'name' name, d.dtype, private.il_day(d.created_at) dc, d.process,
             case when d.process in ('7', '12') then 'fell' when d.process in ('5', '6', '11') then 'bought' else 'open' end outcome,
             private.il_day(d.left_at) dl, private.il_day(d.bought_at) db, d.owner,
             (select p.name from public.fb_picklist p where p.field = 'deal_process' and p.value = d.process) pname
        from public.fb_deal_facts d
        left join public.app_leads n on n.id = d.lead
       where d.dtype in ('1', '2')
         and private.il_day(d.created_at) >= date '2026-05-01'
         and (select x.status from public.fb_meet_dash x where x.fb_id = d.meet_id) = '9'
    ) q;
  return res;
end $$;
revoke all on function public.company_dash_falls() from public, anon;
grant execute on function public.company_dash_falls() to authenticated;

notify pgrst, 'reload schema';
