-- Meta lead attribution = Meta's own default window (Orel 2026-11-23: "impossible that only 3 leads came since 15/11").
-- 0070 credited a Fireberry lead to a campaign only if the campaign spent on the lead's day or the day before. People click an ad
-- and leave details days later (Meta itself counts a lead up to 7 days after the click), so leads on the Kiryat Gat pages after the
-- campaign paused on 16/11 were shown as "not from a campaign". Now: a lead of a linked source belongs to the linked campaign that
-- spent money on the lead's day or in the 7 days before it; if several did, the one that spent most recently (then more that day).
-- Still one lead -> one campaign, still nothing written to Meta or Fireberry.
begin;
create or replace function private.meta_attr(p_from date, p_to date)
returns table(lead text, source text, day date, campaign_id text, booked boolean, met boolean, signed boolean)
language sql stable security definer set search_path = '' as $$
  with cs as (select campaign_id, source from public.meta_source_map),
  cday as (select i.campaign_id, i.day, sum(i.spend) sp from public.meta_insights i
            where i.day between p_from - 7 and p_to and i.campaign_id in (select campaign_id from cs)
            group by 1, 2 having sum(i.spend) > 0),
  held as (select distinct m.lead from public.fb_meet_dash m where m.atype = '301' and m.status in ('9', '8', '10') and m.lead is not null),
  bk as (select distinct m.lead from public.fb_meet_dash m where m.atype = '301' and m.lead is not null),
  l as (select f.lead, f.source, private.il_day(f.created_at) d, f.signed_at from public.fb_lead_facts f
         where f.status is not null and f.status <> '' and f.created_at is not null and f.source in (select source from cs)
           and f.created_at >= (p_from::timestamp at time zone 'Asia/Jerusalem') and f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Jerusalem')),
  cand as (select l.lead, cs.campaign_id, cd.day cday, cd.sp
             from l join cs on cs.source = l.source join cday cd on cd.campaign_id = cs.campaign_id and cd.day between l.d - 7 and l.d),
  pick as (select distinct on (c.lead) c.lead, c.campaign_id from cand c order by c.lead, c.cday desc, c.sp desc, c.campaign_id)
  select l.lead, l.source, l.d, p.campaign_id, bk.lead is not null, h.lead is not null, l.signed_at is not null
    from l left join pick p on p.lead = l.lead left join held h on h.lead = l.lead left join bk on bk.lead = l.lead
$$;
revoke all on function private.meta_attr(date, date) from public, anon, authenticated;
commit;
