-- "Meta: קמפיינים" v2 (Orel 2026-11-23: "the screen is messy, I want to know everything 1:1, in % and ₪, what is active and what not").
-- Read-only additions; nothing here writes to Meta or to Fireberry.
--   1. A campaign can be linked to SEVERAL exact Fireberry sources (Avocado brought leads to "קהילה- קריית אתא שכונת אבוקדו"
--      and to "ביקש פרטים על אבוקדו"). meta_source_map key becomes (campaign_id, source).
--   2. Lead attribution by date, not by whole source: a Fireberry lead from a linked source belongs to a campaign only if that
--      campaign spent money on the lead's Israel day or the day before. When two campaigns qualify, the one that spent more
--      that day wins (one lead is never counted twice). Leads of a linked source on days no linked campaign ran are counted
--      apart ("not from a campaign"), so organic leads never make a campaign look cheaper than it is.
--   3. meta_report2(from, to) = meta_report + per campaign: ad account, first/last delivery day ever, end time, the same
--      numbers for the previous period of equal length, and the CRM funnel (leads, booked, met, signed) by the rule above;
--      plus the account's own benchmark since the sync start date (cost per lead / meeting / signing of lead campaigns).
begin;

alter table public.meta_source_map drop constraint if exists meta_source_map_pkey;
alter table public.meta_source_map add primary key (campaign_id, source);

-- one source (old screen): replaces every link of the campaign; null / '' clears
create or replace function public.set_meta_source(p_campaign text, p_source text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.meta_id(p_campaign) is null then raise exception 'bad campaign'; end if;
  if p_source is not null and p_source <> '' and p_source !~ '^[0-9]{1,10}$' then raise exception 'bad source'; end if;
  delete from public.meta_source_map where campaign_id = p_campaign;
  if p_source is null or p_source = '' then return; end if;
  insert into public.meta_source_map(campaign_id, source, updated_by) values (p_campaign, p_source, auth.uid());
end $$;
revoke all on function public.set_meta_source(text, text) from public, anon;
grant execute on function public.set_meta_source(text, text) to authenticated;

-- several sources: the campaign's links become exactly this list (empty list clears)
create or replace function public.set_meta_sources(p_campaign text, p_sources text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.meta_id(p_campaign) is null then raise exception 'bad campaign'; end if;
  if coalesce(array_length(p_sources, 1), 0) > 10 then raise exception 'too many sources'; end if;
  foreach s in array coalesce(p_sources, '{}') loop
    if s is null or s !~ '^[0-9]{1,10}$' then raise exception 'bad source'; end if;
  end loop;
  delete from public.meta_source_map where campaign_id = p_campaign;
  insert into public.meta_source_map(campaign_id, source, updated_by)
    select distinct p_campaign, x, auth.uid() from unnest(coalesce(p_sources, '{}')) x;
end $$;
revoke all on function public.set_meta_sources(text, text[]) from public, anon;
grant execute on function public.set_meta_sources(text, text[]) to authenticated;

-- the same report as 0061; only the campaign's single 'source' field now takes the lowest linked source (a campaign may have several)
create or replace function public.meta_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'bad range'; end if;
  with
  ins as (select * from public.meta_insights where day between p_from and p_to),
  srcn as (select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(coalesce(discovered->'picks'->'source', '[]')) x where id = 1),
  held as (select distinct m.lead from public.fb_meet_dash m where m.atype = '301' and m.status in ('9', '8', '10') and m.lead is not null),
  ml as (select m.*, f.signed_at, (h.lead is not null) met
           from public.meta_leads m left join public.fb_lead_facts f on f.lead = m.lead_id left join held h on h.lead = m.lead_id
          where m.created_time >= (p_from::timestamptz at time zone 'UTC') - interval '3 hours'
            and private.il_day(m.created_time) between p_from and p_to),
  camp as (
    select c.id, c.name, c.objective, c.effective_status st, c.daily_budget, c.lifetime_budget, c.start_time, c.stop_time,
           (select min(sm.source) from public.meta_source_map sm where sm.campaign_id = c.id) source,
           coalesce(sum(i.spend), 0) spend, coalesce(sum(i.impressions), 0) impr, coalesce(sum(i.clicks), 0) clicks,
           coalesce(sum(i.link_clicks), 0) link_clicks, coalesce(sum(i.leads), 0) leads, coalesce(sum(i.leads_form), 0) leads_form,
           coalesce(sum(i.leads_pixel), 0) leads_pixel, coalesce(sum(i.messages), 0) messages, coalesce(sum(i.landing_views), 0) landing_views
      from public.meta_campaigns c left join ins i on i.campaign_id = c.id
     group by c.id
    having coalesce(sum(i.impressions), 0) > 0 or c.effective_status = 'ACTIVE'),
  adsets as (
    select s.id, s.campaign_id, s.name, s.effective_status st, s.optimization_goal, s.daily_budget,
           coalesce(sum(i.spend), 0) spend, coalesce(sum(i.impressions), 0) impr, coalesce(sum(i.link_clicks), 0) link_clicks, coalesce(sum(i.leads), 0) leads
      from public.meta_adsets s left join ins i on i.adset_id = s.id
     group by s.id having coalesce(sum(i.impressions), 0) > 0 or s.effective_status = 'ACTIVE'),
  ads as (
    select a.id, a.adset_id, a.campaign_id, a.name, a.effective_status st, a.form_id, a.link, a.creative->>'thumbnail_url' thumb,
           a.creative->>'title' title, a.creative->>'body' body,
           coalesce(sum(i.spend), 0) spend, coalesce(sum(i.impressions), 0) impr, coalesce(sum(i.reach), 0) reach_sum,
           coalesce(sum(i.link_clicks), 0) link_clicks, coalesce(sum(i.leads), 0) leads,
           max(i.quality_ranking) quality, max(i.engagement_ranking) engagement, max(i.conversion_ranking) conversion
      from public.meta_ads a left join ins i on i.ad_id = a.id
     group by a.id having coalesce(sum(i.impressions), 0) > 0 or a.effective_status = 'ACTIVE'),
  crm as (
    select f.source, count(*) leads, count(*) filter (where h.lead is not null) met, count(*) filter (where f.signed_at is not null) signed
      from public.fb_lead_facts f left join held h on h.lead = f.lead
     where f.status is not null and f.status <> '' and f.created_at is not null and private.il_day(f.created_at) between p_from and p_to
     group by f.source)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'config', (select jsonb_build_object('enabled', enabled, 'accounts', accounts, 'since', since, 'backfill', backfill, 'last_run', last_run,
                      'discovered', discovered) from public.meta_sync_config where id = 1),
    'totals', (select jsonb_build_object('spend', coalesce(sum(spend), 0), 'impr', coalesce(sum(impressions), 0), 'reach_sum', coalesce(sum(reach), 0),
                      'clicks', coalesce(sum(clicks), 0), 'link_clicks', coalesce(sum(link_clicks), 0), 'leads', coalesce(sum(leads), 0),
                      'leads_form', coalesce(sum(leads_form), 0), 'leads_pixel', coalesce(sum(leads_pixel), 0), 'messages', coalesce(sum(messages), 0)) from ins),
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', day, 'spend', s, 'leads', l, 'impr', im) order by day)
                        from (select day, sum(spend) s, sum(leads) l, sum(impressions) im from ins group by day) z), '[]'),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'objective', c.objective, 'st', c.st,
                      'daily', c.daily_budget, 'lifetime', c.lifetime_budget, 'start', c.start_time, 'stop', c.stop_time,
                      'source', c.source, 'sourceName', (select n from srcn where v = c.source),
                      'spend', c.spend, 'impr', c.impr, 'clicks', c.clicks, 'link_clicks', c.link_clicks, 'leads', c.leads,
                      'leads_form', c.leads_form, 'leads_pixel', c.leads_pixel, 'messages', c.messages, 'landing_views', c.landing_views,
                      'formLeads', (select count(*) from ml where ml.campaign_id = c.id),
                      'matched', (select count(*) from ml where ml.campaign_id = c.id and ml.lead_id is not null),
                      'met', (select count(*) from ml where ml.campaign_id = c.id and ml.met),
                      'signed', (select count(*) from ml where ml.campaign_id = c.id and ml.signed_at is not null))
                    order by c.spend desc, c.name) from camp c), '[]'),
    'adsets', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'c', s.campaign_id, 'name', s.name, 'st', s.st, 'goal', s.optimization_goal,
                      'daily', s.daily_budget, 'spend', s.spend, 'impr', s.impr, 'link_clicks', s.link_clicks, 'leads', s.leads,
                      'formLeads', (select count(*) from ml where ml.adset_id = s.id),
                      'matched', (select count(*) from ml where ml.adset_id = s.id and ml.lead_id is not null),
                      'met', (select count(*) from ml where ml.adset_id = s.id and ml.met),
                      'signed', (select count(*) from ml where ml.adset_id = s.id and ml.signed_at is not null)) order by s.spend desc) from adsets s), '[]'),
    'ads', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 's', a.adset_id, 'c', a.campaign_id, 'name', a.name, 'st', a.st,
                      'form', a.form_id, 'link', a.link, 'thumb', a.thumb, 'title', a.title, 'body', left(a.body, 300),
                      'spend', a.spend, 'impr', a.impr, 'link_clicks', a.link_clicks, 'leads', a.leads,
                      'quality', a.quality, 'engagement', a.engagement, 'conversion', a.conversion,
                      'formLeads', (select count(*) from ml where ml.ad_id = a.id),
                      'matched', (select count(*) from ml where ml.ad_id = a.id and ml.lead_id is not null),
                      'met', (select count(*) from ml where ml.ad_id = a.id and ml.met),
                      'signed', (select count(*) from ml where ml.ad_id = a.id and ml.signed_at is not null)) order by a.spend desc) from ads a), '[]'),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', z.source, 'name', (select n from srcn where v = z.source),
                      'campaigns', z.cids, 'spend', z.spend, 'leads', coalesce(cr.leads, 0), 'met', coalesce(cr.met, 0), 'signed', coalesce(cr.signed, 0))
                    order by z.spend desc)
                  from (select sm.source, jsonb_agg(sm.campaign_id) cids,
                               coalesce((select sum(i.spend) from ins i where i.campaign_id in (select campaign_id from public.meta_source_map x where x.source = sm.source)), 0) spend
                          from public.meta_source_map sm group by sm.source) z
                  left join crm cr on cr.source = z.source), '[]'),
    'allSources', coalesce((select jsonb_agg(jsonb_build_object('v', v, 'n', n) order by n) from srcn), '[]'),
    'leadsNoCampaign', (select count(*) from ml where ml.campaign_id is null),
    'unmatched', (select count(*) from ml where ml.lead_id is null),
    'recon', jsonb_build_object(
      'checked', (select count(*) from public.meta_recon where day between p_from and p_to),
      'bad', coalesce((select jsonb_agg(jsonb_build_object('d', day, 'meta', meta_spend, 'db', db_spend, 'ml', meta_leads, 'dl', db_leads) order by day)
                         from public.meta_recon where day between p_from and p_to and not match), '[]'),
      'missing', (select count(*) from (select distinct day from ins) d where not exists (select 1 from public.meta_recon r where r.day = d.day)),
      'at', (select max(checked_at) from public.meta_recon))
  ) into res;
  return res;
end $$;
revoke all on function public.meta_report(date, date) from public, anon;
grant execute on function public.meta_report(date, date) to authenticated;

-- Fireberry leads of linked sources created in [p_from, p_to] (Israel days), each with the ONE campaign it is attributed to
-- (null = no linked campaign spent that day or the day before) and its funnel.
create or replace function private.meta_attr(p_from date, p_to date)
returns table(lead text, source text, day date, campaign_id text, booked boolean, met boolean, signed boolean)
language sql stable security definer set search_path = '' as $$
  with cs as (select campaign_id, source from public.meta_source_map),
  cday as (select i.campaign_id, i.day, sum(i.spend) sp from public.meta_insights i
            where i.day between p_from - 1 and p_to and i.campaign_id in (select campaign_id from cs)
            group by 1, 2 having sum(i.spend) > 0),
  held as (select distinct m.lead from public.fb_meet_dash m where m.atype = '301' and m.status in ('9', '8', '10') and m.lead is not null),
  bk as (select distinct m.lead from public.fb_meet_dash m where m.atype = '301' and m.lead is not null),
  l as (select f.lead, f.source, private.il_day(f.created_at) d, f.signed_at from public.fb_lead_facts f
         where f.status is not null and f.status <> '' and f.created_at is not null and f.source in (select source from cs)
           and f.created_at >= (p_from::timestamp at time zone 'Asia/Jerusalem') and f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Jerusalem')),
  cand as (select l.lead, cs.campaign_id, case when cd.day = l.d then 2 else 1 end pri, cd.sp
             from l join cs on cs.source = l.source join cday cd on cd.campaign_id = cs.campaign_id and cd.day in (l.d, l.d - 1)),
  pick as (select distinct on (c.lead) c.lead, c.campaign_id from cand c order by c.lead, c.pri desc, c.sp desc, c.campaign_id)
  select l.lead, l.source, l.d, p.campaign_id, bk.lead is not null, h.lead is not null, l.signed_at is not null
    from l left join pick p on p.lead = l.lead left join held h on h.lead = l.lead left join bk on bk.lead = l.lead
$$;
revoke all on function private.meta_attr(date, date) from public, anon, authenticated;

create or replace function public.meta_report2(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb; n int; pf date; pt date; since date; res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  r := public.meta_report(p_from, p_to);            -- also checks the range
  n := p_to - p_from + 1; pt := p_from - 1; pf := p_from - n;
  select coalesce(c.since, date '2026-05-01') into since from public.meta_sync_config c where c.id = 1;
  with
  a as (select * from private.meta_attr(p_from, p_to)),
  ap as (select * from private.meta_attr(pf, pt)),
  prev as (select i.campaign_id, sum(i.spend) spend, sum(i.impressions) impr, sum(i.link_clicks) link_clicks, sum(i.leads) leads, sum(i.landing_views) lpv
             from public.meta_insights i where i.day between pf and pt group by 1),
  life as (select i.campaign_id, min(i.day) first, max(i.day) last from public.meta_insights i where i.impressions > 0 group by 1),
  bl as (select * from private.meta_attr(since, private.il_day(now()))),
  bspend as (select coalesce(sum(i.spend), 0) s from public.meta_insights i
              where i.day >= since and i.campaign_id in (select distinct campaign_id from public.meta_source_map))
  select r || jsonb_build_object(
    'v', 2, 'today', private.il_day(now()), 'prevFrom', pf, 'prevTo', pt,
    'campaigns', coalesce((select jsonb_agg(c || jsonb_build_object(
        'acc', mc.account_id,
        'srcs', coalesce((select jsonb_agg(sm.source order by sm.source) from public.meta_source_map sm where sm.campaign_id = mc.id), '[]'),
        'first', lf.first, 'last', lf.last,
        'end', coalesce(mc.stop_time, (select case when bool_and(s.end_time is not null) then max(s.end_time) end
                                         from public.meta_adsets s where s.campaign_id = mc.id and s.effective_status = 'ACTIVE')),
        'days', (select count(distinct i.day) from public.meta_insights i where i.campaign_id = mc.id and i.day between p_from and p_to and i.spend > 0),
        'prev', jsonb_build_object('spend', coalesce(pv.spend, 0), 'impr', coalesce(pv.impr, 0), 'link_clicks', coalesce(pv.link_clicks, 0),
                                   'leads', coalesce(pv.leads, 0), 'landing_views', coalesce(pv.lpv, 0),
                                   'crm', (select count(*) from ap where ap.campaign_id = mc.id)),
        'crm', jsonb_build_object('leads', (select count(*) from a where a.campaign_id = mc.id),
                                  'booked', (select count(*) from a where a.campaign_id = mc.id and a.booked),
                                  'met', (select count(*) from a where a.campaign_id = mc.id and a.met),
                                  'signed', (select count(*) from a where a.campaign_id = mc.id and a.signed)))
        order by o)
      from jsonb_array_elements(r->'campaigns') with ordinality x(c, o)
      join public.meta_campaigns mc on mc.id = x.c->>'id'
      left join life lf on lf.campaign_id = mc.id left join prev pv on pv.campaign_id = mc.id), '[]'),
    'prevTotals', (select jsonb_build_object('spend', coalesce(sum(i.spend), 0), 'impr', coalesce(sum(i.impressions), 0),
                     'link_clicks', coalesce(sum(i.link_clicks), 0), 'leads', coalesce(sum(i.leads), 0))
                     from public.meta_insights i where i.day between pf and pt),
    'crmTotals', jsonb_build_object('leads', (select count(*) from a where campaign_id is not null),
                     'booked', (select count(*) from a where campaign_id is not null and booked),
                     'met', (select count(*) from a where campaign_id is not null and met),
                     'signed', (select count(*) from a where campaign_id is not null and signed),
                     'noCampaign', (select count(*) from a where campaign_id is null),
                     'noCampaignMet', (select count(*) from a where campaign_id is null and met),
                     'noCampaignSigned', (select count(*) from a where campaign_id is null and signed),
                     'prevLeads', (select count(*) from ap where campaign_id is not null),
                     'prevMet', (select count(*) from ap where campaign_id is not null and met)),
    'bench', jsonb_build_object('since', since, 'spend', (select s from bspend),
                     'leads', (select count(*) from bl where campaign_id is not null),
                     'met', (select count(*) from bl where campaign_id is not null and met),
                     'signed', (select count(*) from bl where campaign_id is not null and signed)),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', x->>'id', 'name', x->>'name'))
                     from public.meta_sync_config c, jsonb_array_elements(coalesce(c.discovered->'accounts', '[]')) x where c.id = 1), '[]')
  ) into res;
  return res;
end $$;
revoke all on function public.meta_report2(date, date) from public, anon;
grant execute on function public.meta_report2(date, date) to authenticated;

commit;
