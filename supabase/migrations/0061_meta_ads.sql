-- Meta (Facebook / Instagram) Ads -> live app. One-way and READ-ONLY on the Meta side (Orel 2026-11-16 / 2026-11-18).
--   * meta-sync (edge function) reads the Marketing API with a system-user token (ads_read + read_insights, and
--     leads_retrieval for lead-form leads). The token lives only in Supabase secrets (META_ACCESS_TOKEN).
--   * Every campaign / ad set / ad (active and paused), their daily numbers per ad, and every lead-form lead with the
--     ad that brought it. Nothing here can write to Meta.
--   * Reconciliation before anything is shown: per day, Meta's own account total (spend, impressions, leads) next to
--     the sum of our ad rows (meta_recon). The screen shows a day only when the two are equal.
--   * CRM link: a lead-form lead is matched to the Fireberry lead by phone (then email). Campaigns that bring leads
--     through a landing page are linked to the exact Fireberry source by meta_source_map (managers set it).
-- Read: managers with 2FA. Write: the edge function only (service role); the source map by managers through an RPC.
begin;

-- ---------------------------------------------------------------- config (one row)
create table if not exists public.meta_sync_config(
  id          int primary key default 1 check (id = 1),
  enabled     boolean not null default false,     -- hourly sync. Turned on by an admin after the first recount matched.
  accounts    text[] not null default '{}',       -- ad account ids, digits only (without "act_"). Empty = every account the token sees
  since       date not null default date '2026-01-01',  -- history pulled from this day
  backfill    jsonb not null default '{}',        -- {"next":"YYYY-MM-DD","done":bool}
  cursor      jsonb not null default '{}',        -- {"leads_at":"<iso>"} newest lead-form lead seen
  discovered  jsonb,                              -- accounts the token sees: id, name, currency, timezone, status
  last_run    jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
insert into public.meta_sync_config(id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------- structure
create table if not exists public.meta_campaigns(
  id text primary key check (id ~ '^[0-9]{1,30}$'), account_id text not null, name text, objective text, status text,
  effective_status text, buying_type text, daily_budget numeric, lifetime_budget numeric, budget_remaining numeric,
  special_ad_categories jsonb, start_time timestamptz, stop_time timestamptz, created_time timestamptz, updated_time timestamptz,
  raw jsonb, synced_at timestamptz not null default now());
create table if not exists public.meta_adsets(
  id text primary key check (id ~ '^[0-9]{1,30}$'), account_id text not null, campaign_id text, name text, status text,
  effective_status text, optimization_goal text, billing_event text, bid_strategy text, daily_budget numeric, lifetime_budget numeric,
  targeting jsonb, promoted_object jsonb, destination_type text, start_time timestamptz, end_time timestamptz,
  created_time timestamptz, updated_time timestamptz, raw jsonb, synced_at timestamptz not null default now());
create table if not exists public.meta_ads(
  id text primary key check (id ~ '^[0-9]{1,30}$'), account_id text not null, campaign_id text, adset_id text, name text, status text,
  effective_status text, creative_id text, creative jsonb,            -- title, body, link, call to action, lead form id, thumbnail
  form_id text, link text, utm text,                                  -- lead form / landing page of the ad (from the creative)
  created_time timestamptz, updated_time timestamptz, raw jsonb, synced_at timestamptz not null default now());
create index if not exists meta_adsets_campaign on public.meta_adsets(campaign_id);
create index if not exists meta_ads_adset on public.meta_ads(adset_id);
create index if not exists meta_ads_campaign on public.meta_ads(campaign_id);

-- ---------------------------------------------------------------- numbers: one row per ad per day (account time zone)
create table if not exists public.meta_insights(
  ad_id text not null, day date not null, account_id text not null, campaign_id text, adset_id text,
  spend numeric not null default 0, impressions bigint not null default 0, reach bigint not null default 0, frequency numeric,
  clicks bigint not null default 0, unique_clicks bigint, link_clicks bigint not null default 0, unique_link_clicks bigint,
  ctr numeric, cpc numeric, cpm numeric, landing_views bigint not null default 0,
  leads int not null default 0,         -- Meta's "lead" action (all lead events: form + pixel), what Ads Manager shows as "לידים"
  leads_form int not null default 0,    -- lead-form leads (onsite_conversion.lead_grouped)
  leads_pixel int not null default 0,   -- website leads (offsite_conversion.fb_pixel_lead)
  messages int not null default 0,      -- messaging conversations started (WhatsApp / Messenger)
  video_views bigint not null default 0,
  quality_ranking text, engagement_ranking text, conversion_ranking text,
  actions jsonb, cost_per_action jsonb, raw jsonb,
  synced_at timestamptz not null default now(),
  primary key (ad_id, day));
create index if not exists meta_insights_day on public.meta_insights(day);
create index if not exists meta_insights_campaign_day on public.meta_insights(campaign_id, day);

-- Meta's own account-level total per day, next to the sum of our ad rows
create table if not exists public.meta_recon(
  account_id text not null, day date not null,
  meta_spend numeric not null, meta_impressions bigint not null, meta_leads int not null, meta_clicks bigint not null,
  db_spend numeric not null, db_impressions bigint not null, db_leads int not null, db_clicks bigint not null,
  match boolean generated always as (meta_spend = db_spend and meta_impressions = db_impressions and meta_leads = db_leads and meta_clicks = db_clicks) stored,
  checked_at timestamptz not null default now(),
  primary key (account_id, day));

-- ---------------------------------------------------------------- lead-form leads (Meta Lead Ads)
create table if not exists public.meta_leads(
  id text primary key check (id ~ '^[0-9]{1,30}$'), created_time timestamptz not null, account_id text,
  campaign_id text, adset_id text, ad_id text, form_id text, platform text, is_organic boolean,
  full_name text, phone text, email text, phone_norm text,   -- kept to match the lead to Fireberry; other answers in fields
  fields jsonb,
  lead_id text,                                                -- matched app_leads.id (Fireberry lead)
  matched_by text check (matched_by in ('phone', 'email')),
  synced_at timestamptz not null default now());
create index if not exists meta_leads_created on public.meta_leads(created_time);
create index if not exists meta_leads_campaign on public.meta_leads(campaign_id);
create index if not exists meta_leads_lead on public.meta_leads(lead_id);
create index if not exists meta_leads_phone on public.meta_leads(phone_norm);

create table if not exists public.meta_forms(
  id text primary key check (id ~ '^[0-9]{1,30}$'), name text, status text, page_id text, created_time timestamptz,
  questions jsonb, synced_at timestamptz not null default now());

-- campaign -> exact Fireberry source value (fb_sync_config.discovered->picks->source). Set by a manager in the screen.
create table if not exists public.meta_source_map(
  campaign_id text primary key check (campaign_id ~ '^[0-9]{1,30}$'), source text not null check (source ~ '^[0-9]{1,10}$'),
  updated_at timestamptz not null default now(), updated_by uuid);

do $$ declare t text; begin
  foreach t in array array['meta_sync_config', 'meta_campaigns', 'meta_adsets', 'meta_ads', 'meta_insights', 'meta_recon', 'meta_leads', 'meta_forms', 'meta_source_map'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_manager())', t || '_read', t);
  end loop;
end $$;
-- personal details of lead-form leads: admins only (managers see them through the report, by lead link)
drop policy if exists meta_leads_read on public.meta_leads;
create policy meta_leads_read on public.meta_leads for select to authenticated using (private.is_admin());
drop trigger if exists audit_meta_sync_config on public.meta_sync_config;
create trigger audit_meta_sync_config after insert or update or delete on public.meta_sync_config for each row execute function private.audit_write();
drop trigger if exists audit_meta_source_map on public.meta_source_map;
create trigger audit_meta_source_map after insert or update or delete on public.meta_source_map for each row execute function private.audit_write();

-- ---------------------------------------------------------------- helpers
create or replace function private.meta_id(v text) returns text
language sql immutable set search_path = '' as $$ select case when v ~ '^[0-9]{1,30}$' then v end $$;
create or replace function private.meta_num(v text) returns numeric
language sql immutable set search_path = '' as $$ select case when v ~ '^-?[0-9]{1,15}(\.[0-9]{1,10})?$' then v::numeric end $$;
create or replace function private.meta_ts(v text) returns timestamptz
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v = '' then return null; end if;
  -- Meta sends "2026-11-18T10:00:00+0200"
  return (regexp_replace(v, '([+-][0-9]{2})([0-9]{2})$', '\1:\2'))::timestamptz;
exception when others then return null;
end $$;

-- ---------------------------------------------------------------- writers (edge function only)
-- p_kind: campaigns | adsets | ads | forms. Rows are already normalized by the function (keys = columns).
create or replace function public.meta_apply_struct(p_kind text, p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  if jsonb_typeof(p) <> 'array' then raise exception 'bad input'; end if;
  for r in select * from jsonb_array_elements(p) loop
    if private.meta_id(r->>'id') is null then continue; end if;
    if p_kind = 'campaigns' then
      insert into public.meta_campaigns as t(id, account_id, name, objective, status, effective_status, buying_type, daily_budget, lifetime_budget,
          budget_remaining, special_ad_categories, start_time, stop_time, created_time, updated_time, raw)
      values (r->>'id', coalesce(private.meta_id(r->>'account_id'), ''), left(r->>'name', 400), left(r->>'objective', 60), left(r->>'status', 30),
          left(r->>'effective_status', 40), left(r->>'buying_type', 30), private.meta_num(r->>'daily_budget'), private.meta_num(r->>'lifetime_budget'),
          private.meta_num(r->>'budget_remaining'), r->'special_ad_categories', private.meta_ts(r->>'start_time'), private.meta_ts(r->>'stop_time'),
          private.meta_ts(r->>'created_time'), private.meta_ts(r->>'updated_time'), r)
      on conflict (id) do update set account_id = excluded.account_id, name = excluded.name, objective = excluded.objective, status = excluded.status,
          effective_status = excluded.effective_status, buying_type = excluded.buying_type, daily_budget = excluded.daily_budget,
          lifetime_budget = excluded.lifetime_budget, budget_remaining = excluded.budget_remaining, special_ad_categories = excluded.special_ad_categories,
          start_time = excluded.start_time, stop_time = excluded.stop_time, created_time = excluded.created_time, updated_time = excluded.updated_time,
          raw = excluded.raw, synced_at = now();
    elsif p_kind = 'adsets' then
      insert into public.meta_adsets as t(id, account_id, campaign_id, name, status, effective_status, optimization_goal, billing_event, bid_strategy,
          daily_budget, lifetime_budget, targeting, promoted_object, destination_type, start_time, end_time, created_time, updated_time, raw)
      values (r->>'id', coalesce(private.meta_id(r->>'account_id'), ''), private.meta_id(r->>'campaign_id'), left(r->>'name', 400), left(r->>'status', 30),
          left(r->>'effective_status', 40), left(r->>'optimization_goal', 60), left(r->>'billing_event', 40), left(r->>'bid_strategy', 60),
          private.meta_num(r->>'daily_budget'), private.meta_num(r->>'lifetime_budget'), r->'targeting', r->'promoted_object', left(r->>'destination_type', 40),
          private.meta_ts(r->>'start_time'), private.meta_ts(r->>'end_time'), private.meta_ts(r->>'created_time'), private.meta_ts(r->>'updated_time'), r)
      on conflict (id) do update set account_id = excluded.account_id, campaign_id = excluded.campaign_id, name = excluded.name, status = excluded.status,
          effective_status = excluded.effective_status, optimization_goal = excluded.optimization_goal, billing_event = excluded.billing_event,
          bid_strategy = excluded.bid_strategy, daily_budget = excluded.daily_budget, lifetime_budget = excluded.lifetime_budget, targeting = excluded.targeting,
          promoted_object = excluded.promoted_object, destination_type = excluded.destination_type, start_time = excluded.start_time, end_time = excluded.end_time,
          created_time = excluded.created_time, updated_time = excluded.updated_time, raw = excluded.raw, synced_at = now();
    elsif p_kind = 'ads' then
      insert into public.meta_ads as t(id, account_id, campaign_id, adset_id, name, status, effective_status, creative_id, creative, form_id, link, utm,
          created_time, updated_time, raw)
      values (r->>'id', coalesce(private.meta_id(r->>'account_id'), ''), private.meta_id(r->>'campaign_id'), private.meta_id(r->>'adset_id'), left(r->>'name', 400),
          left(r->>'status', 30), left(r->>'effective_status', 40), private.meta_id(r->>'creative_id'), r->'creative', private.meta_id(r->>'form_id'),
          left(r->>'link', 1000), left(r->>'utm', 1000), private.meta_ts(r->>'created_time'), private.meta_ts(r->>'updated_time'), r)
      on conflict (id) do update set account_id = excluded.account_id, campaign_id = excluded.campaign_id, adset_id = excluded.adset_id, name = excluded.name,
          status = excluded.status, effective_status = excluded.effective_status, creative_id = excluded.creative_id, creative = excluded.creative,
          form_id = excluded.form_id, link = excluded.link, utm = excluded.utm, created_time = excluded.created_time, updated_time = excluded.updated_time,
          raw = excluded.raw, synced_at = now();
    elsif p_kind = 'forms' then
      insert into public.meta_forms as t(id, name, status, page_id, created_time, questions)
      values (r->>'id', left(r->>'name', 400), left(r->>'status', 30), private.meta_id(r->>'page_id'), private.meta_ts(r->>'created_time'), r->'questions')
      on conflict (id) do update set name = excluded.name, status = excluded.status, page_id = excluded.page_id, created_time = excluded.created_time,
          questions = excluded.questions, synced_at = now();
    else raise exception 'bad kind';
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.meta_apply_struct(text, jsonb) from public, anon, authenticated;
grant execute on function public.meta_apply_struct(text, jsonb) to service_role;

-- one ad account, whole days: the days in p_days are replaced by exactly the rows in p (an ad with no delivery that day has no row)
create or replace function public.meta_apply_insights(p_account text, p_days date[], p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  if private.meta_id(p_account) is null or jsonb_typeof(p) <> 'array' then raise exception 'bad input'; end if;
  delete from public.meta_insights where account_id = p_account and day = any(p_days);
  for r in select * from jsonb_array_elements(p) loop
    if private.meta_id(r->>'ad_id') is null or (r->>'day') !~ '^\d{4}-\d{2}-\d{2}$' or not ((r->>'day')::date = any(p_days)) then continue; end if;
    insert into public.meta_insights as t(ad_id, day, account_id, campaign_id, adset_id, spend, impressions, reach, frequency, clicks, unique_clicks,
        link_clicks, unique_link_clicks, ctr, cpc, cpm, landing_views, leads, leads_form, leads_pixel, messages, video_views,
        quality_ranking, engagement_ranking, conversion_ranking, actions, cost_per_action, raw)
    values (r->>'ad_id', (r->>'day')::date, p_account, private.meta_id(r->>'campaign_id'), private.meta_id(r->>'adset_id'),
        coalesce(private.meta_num(r->>'spend'), 0), coalesce(private.meta_num(r->>'impressions'), 0)::bigint, coalesce(private.meta_num(r->>'reach'), 0)::bigint,
        private.meta_num(r->>'frequency'), coalesce(private.meta_num(r->>'clicks'), 0)::bigint, private.meta_num(r->>'unique_clicks')::bigint,
        coalesce(private.meta_num(r->>'link_clicks'), 0)::bigint, private.meta_num(r->>'unique_link_clicks')::bigint,
        private.meta_num(r->>'ctr'), private.meta_num(r->>'cpc'), private.meta_num(r->>'cpm'), coalesce(private.meta_num(r->>'landing_views'), 0)::bigint,
        coalesce(private.meta_num(r->>'leads'), 0)::int, coalesce(private.meta_num(r->>'leads_form'), 0)::int, coalesce(private.meta_num(r->>'leads_pixel'), 0)::int,
        coalesce(private.meta_num(r->>'messages'), 0)::int, coalesce(private.meta_num(r->>'video_views'), 0)::bigint,
        left(r->>'quality_ranking', 40), left(r->>'engagement_ranking', 40), left(r->>'conversion_ranking', 40),
        r->'actions', r->'cost_per_action', r->'raw')
    on conflict (ad_id, day) do nothing;   -- the same ad twice on one day would be a paging error: keep the first, the recount will flag it
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.meta_apply_insights(text, date[], jsonb) from public, anon, authenticated;
grant execute on function public.meta_apply_insights(text, date[], jsonb) to service_role;

-- Meta's account total for a day next to the sum of our rows; returns the stored row
create or replace function public.meta_save_recon(p_account text, p_day date, p_spend numeric, p_impr bigint, p_leads int, p_clicks bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.meta_recon;
begin
  insert into public.meta_recon as t(account_id, day, meta_spend, meta_impressions, meta_leads, meta_clicks, db_spend, db_impressions, db_leads, db_clicks)
  select p_account, p_day, p_spend, p_impr, p_leads, p_clicks, coalesce(sum(spend), 0), coalesce(sum(impressions), 0), coalesce(sum(leads), 0), coalesce(sum(clicks), 0)
    from public.meta_insights where account_id = p_account and day = p_day
  on conflict (account_id, day) do update set meta_spend = excluded.meta_spend, meta_impressions = excluded.meta_impressions, meta_leads = excluded.meta_leads,
    meta_clicks = excluded.meta_clicks, db_spend = excluded.db_spend, db_impressions = excluded.db_impressions, db_leads = excluded.db_leads,
    db_clicks = excluded.db_clicks, checked_at = now()
  returning * into r;
  return to_jsonb(r);
end $$;
revoke all on function public.meta_save_recon(text, date, numeric, bigint, int, bigint) from public, anon, authenticated;
grant execute on function public.meta_save_recon(text, date, numeric, bigint, int, bigint) to service_role;

-- lead-form leads; each is matched to the Fireberry lead by phone, then email (most recently updated lead wins)
create or replace function public.meta_apply_leads(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0; m int := 0; ph text; em text; lid text; how text;
begin
  if jsonb_typeof(p) <> 'array' then raise exception 'bad input'; end if;
  for r in select * from jsonb_array_elements(p) loop
    if private.meta_id(r->>'id') is null or private.meta_ts(r->>'created_time') is null then continue; end if;
    ph := private.vc_phone(r->>'phone'); em := nullif(lower(trim(r->>'email')), ''); lid := null; how := null;
    if ph is not null then
      select l.id into lid from public.app_leads l where private.vc_phone(l.data->>'phone') = ph order by l.updated_at desc limit 1;
      if lid is not null then how := 'phone'; end if;
    end if;
    if lid is null and em is not null then
      select l.id into lid from public.app_leads l where lower(trim(l.data->>'email')) = em order by l.updated_at desc limit 1;
      if lid is not null then how := 'email'; end if;
    end if;
    insert into public.meta_leads as t(id, created_time, account_id, campaign_id, adset_id, ad_id, form_id, platform, is_organic,
        full_name, phone, email, phone_norm, fields, lead_id, matched_by)
    values (r->>'id', private.meta_ts(r->>'created_time'), private.meta_id(r->>'account_id'), private.meta_id(r->>'campaign_id'),
        private.meta_id(r->>'adset_id'), private.meta_id(r->>'ad_id'), private.meta_id(r->>'form_id'), left(r->>'platform', 20),
        (r->>'is_organic')::boolean, left(r->>'full_name', 120), left(r->>'phone', 40), left(em, 160), ph, r->'fields', lid, how)
    on conflict (id) do update set campaign_id = excluded.campaign_id, adset_id = excluded.adset_id, ad_id = excluded.ad_id, form_id = excluded.form_id,
        platform = excluded.platform, is_organic = excluded.is_organic, full_name = excluded.full_name, phone = excluded.phone, email = excluded.email,
        phone_norm = excluded.phone_norm, fields = excluded.fields,
        lead_id = coalesce(excluded.lead_id, t.lead_id), matched_by = coalesce(excluded.matched_by, t.matched_by), synced_at = now();
    n := n + 1; if lid is not null then m := m + 1; end if;
  end loop;
  return jsonb_build_object('saved', n, 'matched', m);
end $$;
revoke all on function public.meta_apply_leads(jsonb) from public, anon, authenticated;
grant execute on function public.meta_apply_leads(jsonb) to service_role;

-- leads that arrived in Meta before they reached Fireberry: try again (sync runs it every hour)
create or replace function public.meta_rematch() returns int
language sql security definer set search_path = '' as $$
  with u as (
    update public.meta_leads m set lead_id = x.id, matched_by = x.how
      from (select ml.id mid, coalesce(
                (select l.id from public.app_leads l where ml.phone_norm is not null and private.vc_phone(l.data->>'phone') = ml.phone_norm order by l.updated_at desc limit 1),
                (select l.id from public.app_leads l where ml.email is not null and lower(trim(l.data->>'email')) = ml.email order by l.updated_at desc limit 1)) id,
              case when exists (select 1 from public.app_leads l where ml.phone_norm is not null and private.vc_phone(l.data->>'phone') = ml.phone_norm) then 'phone' else 'email' end how
            from public.meta_leads ml where ml.lead_id is null) x
     where m.id = x.mid and x.id is not null
    returning 1)
  select count(*)::int from u
$$;
revoke all on function public.meta_rematch() from public, anon, authenticated;
grant execute on function public.meta_rematch() to service_role;

create or replace function public.meta_save_state(p_backfill jsonb, p_cursor jsonb, p_discovered jsonb, p_last_run jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.meta_sync_config set backfill = coalesce(p_backfill, backfill), cursor = coalesce(p_cursor, cursor),
    discovered = coalesce(p_discovered, discovered), last_run = coalesce(p_last_run, last_run), updated_at = now() where id = 1
$$;
revoke all on function public.meta_save_state(jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.meta_save_state(jsonb, jsonb, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------- who may run / change it
create or replace function public.meta_can_run() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_admin() $$;
revoke all on function public.meta_can_run() from public, anon;
grant execute on function public.meta_can_run() to authenticated;

create or replace function public.admin_meta_config(p_enabled boolean, p_accounts text[], p_since date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_accounts is not null and exists (select 1 from unnest(p_accounts) a where a !~ '^[0-9]{1,30}$') then raise exception 'bad account'; end if;
  update public.meta_sync_config set enabled = coalesce(p_enabled, enabled), accounts = coalesce(p_accounts, accounts),
    since = coalesce(p_since, since), updated_at = now(), updated_by = auth.uid() where id = 1;
end $$;
revoke all on function public.admin_meta_config(boolean, text[], date) from public, anon;
grant execute on function public.admin_meta_config(boolean, text[], date) to authenticated;

-- link a campaign to an exact Fireberry source (null source = remove the link)
create or replace function public.set_meta_source(p_campaign text, p_source text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.meta_id(p_campaign) is null then raise exception 'bad campaign'; end if;
  if p_source is null or p_source = '' then delete from public.meta_source_map where campaign_id = p_campaign; return; end if;
  if p_source !~ '^[0-9]{1,10}$' then raise exception 'bad source'; end if;
  insert into public.meta_source_map(campaign_id, source, updated_by) values (p_campaign, p_source, auth.uid())
  on conflict (campaign_id) do update set source = excluded.source, updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.set_meta_source(text, text) from public, anon;
grant execute on function public.set_meta_source(text, text) to authenticated;

-- ---------------------------------------------------------------- the report (managers, 2FA)
-- Days are the ad account's own days (Ads Manager's). CRM numbers are a cohort: leads created in the range, and of
-- those, how many had a first meeting held (status 9 / 8 / 10, type 301) and how many signed (signed_at), whenever it happened.
--   campaigns : every campaign with delivery in the range or active now: Meta numbers + lead-form leads + matched CRM funnel
--   sources   : per Fireberry source linked to campaigns: spend of its campaigns + the source's own CRM funnel
--   recon     : days in the range whose Meta account total did not equal our rows (the screen warns and hides nothing silently)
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
           (select sm.source from public.meta_source_map sm where sm.campaign_id = c.id) source,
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

-- ---------------------------------------------------------------- schedule secret (generated inside the database, kept in vault)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'meta_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'meta_cron_secret', 'meta-sync schedule');
  end if;
end $$;
create or replace function public.meta_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'meta_cron_secret'), false)
$$;
revoke all on function public.meta_check_cron(text) from public, anon, authenticated;
grant execute on function public.meta_check_cron(text) to service_role;

commit;

-- ---- run separately, only after the first recount matched Ads Manager (hourly, at minute 17)
-- select cron.schedule('meta-sync', '17 * * * *', $job$
--   select net.http_post(
--     url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/meta-sync',
--     headers := jsonb_build_object('content-type', 'application/json',
--                'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'meta_cron_secret')),
--     body := '{"mode":"sync"}'::jsonb, timeout_milliseconds := 140000)
-- $job$);
