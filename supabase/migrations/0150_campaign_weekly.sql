-- 0150: דוח קמפיינים שבועי (קריאה בלבד ממטא) + לידים מהדיירקט באינסטגרם נספרים בדשבורד החברה
--
-- Part 1, the gap (thread "Prepare weekly metrics report for Or", 26/11): leads that exist only in our system (IG- cards
-- from Or's Instagram DMs, WA- cards, cards typed by hand) have no Fireberry row, so company_dash counted 0 of them.
--   * private.lead_born: when each card was born (app_leads has no created column). Filled by a trigger on every new
--     card, and back-filled once from createdAt / wa.firstAt / ig.firstAt / the L<epoch> id.
--   * private.kwk_app_leads(): the app-only leads that count (not in Fireberry, not in the trash, not a duplicate of an
--     open lead). company_dash + company_dash_rows add them to the "leads" tile, patched in place (rerun-safe).
--
-- Part 2, the weekly report (Orel 27/11, agent 5): cost per signing for every Meta campaign + a rule-based
-- recommendation (to grow / keep / cut the budget). It only READS what meta-sync already copied from Meta. Nothing in
-- Meta is ever changed, and nothing is sent to anyone. The report is shown to managers on the Meta screen.
--   * private.kwk_attr(from, to): every lead in the range (Fireberry + app-only) with its campaign (same rule as
--     meta_attr: the mapped campaign that spent on the lead's day or up to 7 days before), its channel, and whether it
--     booked / came to a meeting / signed. Meetings come from meet_dash_all (Fireberry + our own meetings, 0144).
--   * private.kwk_data(to): the report for the 7 days ending on "to", with 28-day and 90-day windows (signings are rare
--     and come weeks after the lead, so cost per signing is judged on 90 days).
--   * public.kwk_preview(to) / public.kwk_list(n): managers only.
--   * public.kwk_next / kwk_save: for the edge function campaign-weekly (x-sync-secret = vault 'kwk_cron_secret').
--   * public.kwk_config: enabled = false. Nothing is scheduled; the cron line at the end stays commented until Orel OKs.

-- ---------------------------------------------------------------- part 1: when a card was born
create table if not exists private.lead_born (
  id text primary key,
  born_at timestamptz not null,
  how text not null default 'insert'   -- insert (trigger) / createdAt / wa / ig / id / guess (back-fill)
);

create or replace function private.kwk_ts(v text) returns timestamptz
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v = '' then return null; end if;
  if v ~ '^[0-9]{12,14}$' then return to_timestamp(v::bigint / 1000.0); end if;   -- epoch ms
  if v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then return v::timestamptz; end if;
  return null;
exception when others then return null;
end $$;

create or replace function private.kwk_born_of(p_id text, d jsonb) returns table(ts timestamptz, how text)
language sql immutable set search_path = '' as $$
  select x.ts, x.how from (values
    (1, private.kwk_ts(d->>'createdAt'), 'createdAt'),
    (2, private.kwk_ts(d->'wa'->>'firstAt'), 'wa'),
    (3, private.kwk_ts(d->'ig'->>'firstAt'), 'ig'),
    (4, private.kwk_ts(case when p_id ~ '^L[0-9]{12,14}$' then substr(p_id, 2) end), 'id'),
    (5, private.kwk_ts(case when coalesce(d->>'created', '') ~ '^[0-9]{12,14}$' then d->>'created' end), 'createdAt')
  ) x(o, ts, how) where x.ts is not null order by x.o limit 1
$$;

create or replace function private.lead_born_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.lead_born(id, born_at, how)
  select new.id, coalesce((select b.ts from private.kwk_born_of(new.id, new.data) b), now()), 'insert'
  on conflict (id) do nothing;
  return null;
exception when others then return null;   -- never block saving a card
end $$;

drop trigger if exists lead_born on public.app_leads;
create trigger lead_born after insert on public.app_leads for each row execute function private.lead_born_tg();

-- back-fill: only cards without a Fireberry row need it (Fireberry rows carry their own created_at)
insert into private.lead_born(id, born_at, how)
select l.id,
       coalesce(b.ts, (select min(i.at) from public.ig_inbox i where i.lead_id = l.id), l.updated_at),
       coalesce(b.how, 'guess')
  from public.app_leads l
  left join lateral private.kwk_born_of(l.id, l.data) b on true
 where not exists (select 1 from public.fb_lead_facts f where f.lead = l.id)
on conflict (id) do nothing;

create or replace function private.kwk_app_leads()
returns table(lead text, born_at timestamptz, d date, src text)
language sql stable security definer set search_path = '' as $$
  select l.id, b.born_at, private.il_day(b.born_at), coalesce(nullif(l.data->>'source', ''), 'app')
    from public.app_leads l join private.lead_born b on b.id = l.id
   where not exists (select 1 from public.fb_lead_facts f where f.lead = l.id)
     and not exists (select 1 from public.app_trash t where t.kind = 'lead' and t.lead_id = l.id and t.restored_at is null)
     -- a card marked as a duplicate of a lead that is still open is the same person, not a new lead
     -- (0079 opens a new card on purpose when the old lead is closed: that one counts)
     and not exists (select 1 from public.app_leads o where o.id = l.data->>'waDupOf'
                      and coalesce(o.data->>'stage', '') not in ('lost', 'invalid', 'lostmeet'))
$$;
revoke all on function private.kwk_app_leads() from public, anon, authenticated;

-- company_dash + company_dash_rows: the "leads" CTE also takes the app-only leads (patched in place so any later
-- change to the rest of the function is kept; rerun-safe)
do $patch$
declare f text; src text; n int := 0;
begin
  foreach f in array array['public.company_dash()', 'public.company_dash_rows(text,date,date)'] loop
    src := pg_get_functiondef(f::regprocedure);
    if position('kwk_app_leads' in src) > 0 then n := n + 1; continue; end if;
    src := regexp_replace(src,
      'ld as \(select f\.lead id, private\.il_day\(f\.created_at\) d from public\.fb_lead_facts f\s+where f\.status is not null and f\.status <> '''' and f\.created_at is not null\),',
      'ld as (select f.lead id, private.il_day(f.created_at) d from public.fb_lead_facts f where f.status is not null and f.status <> '''' and f.created_at is not null'
      || E'\n          union all select a.lead, a.d from private.kwk_app_leads() a),   -- 0150: leads that exist only in our system');
    if position('kwk_app_leads' in src) = 0 then raise exception '0150: leads CTE not found in %', f; end if;
    execute src; n := n + 1;
  end loop;
  if n <> 2 then raise exception '0150: patched % of 2', n; end if;
end $patch$;

-- ---------------------------------------------------------------- part 2: the weekly campaign report
create table if not exists public.kwk_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,   -- the weekly schedule; OFF until Orel says
  ai boolean not null default true,          -- Claude writes the Hebrew summary from the numbers (never changes them)
  th jsonb not null default '{"up": 0.8, "down": 1.5, "minSign": 2, "minMeet": 2, "little": 0.5}',
  updated_at timestamptz not null default now()
);
insert into public.kwk_config(id) values (1) on conflict (id) do nothing;
alter table public.kwk_config enable row level security;
revoke all on public.kwk_config from anon, authenticated;

create table if not exists public.kwk_reports (
  id bigserial primary key,
  week_to date not null unique,
  data jsonb not null,
  ai jsonb,
  model text,
  created_at timestamptz not null default now()
);
alter table public.kwk_reports enable row level security;
revoke all on public.kwk_reports from anon, authenticated;

create or replace function private.kwk_attr(p_from date, p_to date)
returns table(lead text, src text, d date, campaign_id text, chan text, booked boolean, met boolean, signed boolean)
language sql stable security definer set search_path = '' as $$
  with cs as (select campaign_id, source from public.meta_source_map),
  cday as (select i.campaign_id, i.day, sum(i.spend) sp from public.meta_insights i
            where i.day between p_from - 7 and p_to and i.campaign_id in (select campaign_id from cs)
            group by 1, 2 having sum(i.spend) > 0),
  held as (select distinct m.lead from private.meet_dash_all m where m.atype = '301' and m.status in ('8', '9', '10') and m.lead is not null),
  bk as (select distinct m.lead from private.meet_dash_all m where m.atype = '301' and m.lead is not null),
  l as (select f.lead, f.source src, private.il_day(f.created_at) d, f.signed_at is not null fsig from public.fb_lead_facts f
         where f.status is not null and f.status <> '' and f.created_at is not null
           and not exists (select 1 from public.app_trash t where t.kind = 'lead' and t.lead_id = f.lead and t.restored_at is null)
           and f.created_at >= (p_from::timestamp at time zone 'Asia/Jerusalem') and f.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Jerusalem')
        union all
        select a.lead, 'app:' || a.src, a.d, false from private.kwk_app_leads() a where a.d between p_from and p_to),
  cand as (select l.lead, cs.campaign_id, cd.day cday, cd.sp
             from l join cs on cs.source = l.src join cday cd on cd.campaign_id = cs.campaign_id and cd.day between l.d - 7 and l.d),
  pick as (select distinct on (c.lead) c.lead, c.campaign_id from cand c order by c.lead, c.cday desc, c.sp desc, c.campaign_id)
  select l.lead, l.src, l.d, p.campaign_id,
         case when p.campaign_id is not null then 'camp'
              when l.src in ('48', '7', 'app:ig') then 'ig'      -- Fireberry "אורגני - אינסטגרם" / "ממומן - אינסטגרם" + Or's IG DMs
              else 'other' end,
         bk.lead is not null, h.lead is not null,
         l.fsig or coalesce(a.data->>'ss', '') in ('supp', 'deal', 'won', 'support', 'finplan')
    from l left join pick p on p.lead = l.lead left join held h on h.lead = l.lead left join bk on bk.lead = l.lead
    left join public.app_leads a on a.id = l.lead
$$;
revoke all on function private.kwk_attr(date, date) from public, anon, authenticated;

create or replace function private.kwk_money(x numeric) returns text language sql immutable set search_path = '' as $$
  select case when x is null then '—' else '₪' || to_char(round(x), 'FM999,999,990') end $$;

-- the recommendation for one unit (a campaign, or Or's Instagram as one channel). b = benchmark of all Meta, 90 days.
create or replace function private.kwk_rec(u jsonb, b jsonb, th jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  w jsonb := u->'w'; m jsonb := u->'m4'; q jsonb := u->'q';
  qs numeric := (q->>'spend')::numeric; qsig int := (q->>'signed')::int; qmet int := (q->>'met')::int;
  ms numeric := (m->>'spend')::numeric; mmet int := (m->>'met')::int;
  cps numeric := nullif((b->>'cps'), '')::numeric; cpm numeric := nullif((b->>'cpm'), '')::numeric;
  up numeric := coalesce((th->>'up')::numeric, 0.8); dn numeric := coalesce((th->>'down')::numeric, 1.5);
  ms2 int := coalesce((th->>'minSign')::int, 2); mm2 int := coalesce((th->>'minMeet')::int, 2); lit numeric := coalesce((th->>'little')::numeric, 0.5);
begin
  if not coalesce((u->>'active')::boolean, false) then   -- no spend today or yesterday = stopped
    if cps is not null and qsig >= ms2 and qs / qsig <= up * cps then
      return jsonb_build_object('k', 'restart', 't', 'כבוי, שווה לשקול להפעיל', 'why',
        format('ב-90 יום: %s לחתימה (%s חתימות), זול מהממוצע %s', private.kwk_money(qs / qsig), qsig, private.kwk_money(cps)));
    end if;
    return jsonb_build_object('k', 'off', 't', 'כבוי', 'why', 'לא הוציא כסף היום ואתמול');
  end if;
  if cpm is null then return jsonb_build_object('k', 'little', 't', 'אין ממוצע להשוואה', 'why', 'אין עדיין פגישות מלידים של מטא ב-90 יום'); end if;
  if qs < lit * cpm then
    return jsonb_build_object('k', 'little', 't', 'מוקדם לשפוט', 'why', format('הוצא %s ב-90 יום, פחות מחצי מעלות פגישה ממוצעת (%s)', private.kwk_money(qs), private.kwk_money(cpm)));
  end if;
  if cps is not null and qsig >= ms2 and qs / qsig <= up * cps then
    return jsonb_build_object('k', 'up', 't', 'להגדיל תקציב', 'why',
      format('%s לחתימה ב-90 יום (%s חתימות), %s%% זול מהממוצע %s', private.kwk_money(qs / qsig), qsig, round((1 - qs / qsig / cps) * 100), private.kwk_money(cps)));
  end if;
  if mmet >= mm2 and qsig >= 1 and ms / mmet <= up * cpm then
    return jsonb_build_object('k', 'up', 't', 'להגדיל תקציב', 'why',
      format('%s לפגישה ב-28 יום (%s פגישות), זול מהממוצע %s, ויש כבר חתימה', private.kwk_money(ms / mmet), mmet, private.kwk_money(cpm)));
  end if;
  if cps is not null and qsig >= 1 and qs / qsig >= dn * cps then
    return jsonb_build_object('k', 'down', 't', 'להקטין / לעצור', 'why',
      format('%s לחתימה ב-90 יום (%s חתימות), פי %s מהממוצע %s', private.kwk_money(qs / qsig), qsig, round(qs / qsig / cps, 1), private.kwk_money(cps)));
  end if;
  if mmet = 0 and ms >= dn * cpm then
    return jsonb_build_object('k', 'down', 't', 'להקטין / לעצור', 'why',
      format('%s ב-28 יום בלי אף פגישה שהתקיימה (פגישה עולה בממוצע %s)', private.kwk_money(ms), private.kwk_money(cpm)));
  end if;
  if cps is not null and qsig = 0 and qs >= dn * cps then
    return jsonb_build_object('k', 'down', 't', 'להקטין / לעצור', 'why',
      format('%s ב-90 יום בלי אף חתימה (חתימה עולה בממוצע %s)', private.kwk_money(qs), private.kwk_money(cps)));
  end if;
  return jsonb_build_object('k', 'hold', 't', 'להשאיר', 'why',
    case when qsig > 0 then format('%s לחתימה ב-90 יום (%s חתימות), הממוצע %s', private.kwk_money(qs / qsig), qsig, private.kwk_money(cps))
         when qmet > 0 then format('%s לפגישה ב-90 יום (%s פגישות), עוד בלי חתימה', private.kwk_money(qs / qmet), qmet)
         else 'עוד אין מספיק נתונים לכיוון ברור' end);
end $$;

create or replace function private.kwk_data(p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb; th jsonb; f7 date := p_to - 6; f28 date := p_to - 27; f90 date := p_to - 89;
begin
  select c.th into th from public.kwk_config c where c.id = 1;
  with
  a as (select x.*, case when x.d >= f7 then 'w' end iw, case when x.d >= f28 then 'm' end im from private.kwk_attr(f90, p_to) x),
  ins as (select i.campaign_id, i.account_id, i.day, i.spend, i.impressions, i.link_clicks from public.meta_insights i where i.day between f90 and p_to),
  mapped as (select distinct campaign_id from public.meta_source_map),
  -- units: every mapped campaign, every unmapped LEADS campaign (needs a source link), and Or's Instagram as one channel
  cmeta as (select c.id, c.name, c.account_id, c.objective, c.effective_status,
                   case when c.id in (select campaign_id from mapped) then 'camp'
                        when c.objective in ('OUTCOME_LEADS', 'LEAD_GENERATION') then 'nomap' else 'ig' end kind
              from public.meta_campaigns c where c.id in (select distinct campaign_id from ins where spend > 0)),
  sp as (select c.kind, case when c.kind = 'ig' then 'ig' else c.id end uid, ins.day, ins.spend, ins.impressions, ins.link_clicks
           from ins join cmeta c on c.id = ins.campaign_id),
  win(k, f) as (values ('w', f7), ('m4', f28), ('q', f90)),
  units as (
    select uid, min(kind) kind from sp group by uid
  ),
  unum as (
    select u.uid, u.kind, w.k,
      (select coalesce(sum(s.spend), 0) from sp s where s.uid = u.uid and s.day >= w.f) spend,
      (select coalesce(sum(s.link_clicks), 0) from sp s where s.uid = u.uid and s.day >= w.f) clicks,
      (select count(*) from a where a.d >= w.f and ((u.kind = 'camp' and a.campaign_id = u.uid) or (u.kind = 'ig' and a.chan = 'ig'))) leads,
      (select count(*) from a where a.d >= w.f and a.booked and ((u.kind = 'camp' and a.campaign_id = u.uid) or (u.kind = 'ig' and a.chan = 'ig'))) booked,
      (select count(*) from a where a.d >= w.f and a.met and ((u.kind = 'camp' and a.campaign_id = u.uid) or (u.kind = 'ig' and a.chan = 'ig'))) met,
      (select count(*) from a where a.d >= w.f and a.signed and ((u.kind = 'camp' and a.campaign_id = u.uid) or (u.kind = 'ig' and a.chan = 'ig'))) signed
    from units u cross join win w),
  uj as (select uid, kind, jsonb_object_agg(k, jsonb_build_object('spend', round(spend, 2), 'clicks', clicks, 'leads', leads, 'booked', booked, 'met', met, 'signed', signed)) n
           from unum group by uid, kind),
  tot as (select w.k,
      (select coalesce(sum(s.spend), 0) from sp s where s.day >= w.f) spend,
      (select count(*) from a where a.d >= w.f and a.chan in ('camp', 'ig')) leads,
      (select count(*) from a where a.d >= w.f and a.chan in ('camp', 'ig') and a.met) met,
      (select count(*) from a where a.d >= w.f and a.chan in ('camp', 'ig') and a.signed) signed,
      (select count(*) from a where a.d >= w.f) all_leads,
      (select count(*) from a where a.d >= w.f and a.met) all_met,
      (select count(*) from a where a.d >= w.f and a.signed) all_signed,
      (select count(*) from a where a.d >= w.f and a.src like 'app:%') app_only
    from win w),
  bench as (select jsonb_build_object('spend', round(t.spend, 2), 'met', t.met, 'signed', t.signed, 'leads', t.leads,
                     'cpl', case when t.leads > 0 then round(t.spend / t.leads, 2) end,
                     'cpm', case when t.met > 0 then round(t.spend / t.met, 2) end,
                     'cps', case when t.signed > 0 then round(t.spend / t.signed, 2) end) b from tot t where t.k = 'q'),
  uout as (select uj.uid, uj.kind, uj.n,
      case when uj.kind = 'ig' then 'אינסטגרם של אור: בוסטים, תנועה ומעורבות (ערוץ אחד)' else (select c.name from cmeta c where c.id = uj.uid) end name,
      case when uj.kind = 'ig' then null else (select c.account_id from cmeta c where c.id = uj.uid) end acc,
      case when uj.kind = 'ig' then (select count(*) from cmeta c where c.kind = 'ig') end camps,
      exists (select 1 from sp s where s.uid = uj.uid and s.day >= p_to - 1 and s.spend > 0) active
    from uj)
  select jsonb_build_object(
    'v', 1, 'from', f7, 'to', p_to, 'm4From', f28, 'qFrom', f90, 'at', now(), 'th', th,
    'bench', (select b from bench),
    'totals', (select jsonb_object_agg(t.k, jsonb_build_object('spend', round(t.spend, 2), 'leads', t.leads, 'met', t.met, 'signed', t.signed,
                 'allLeads', t.all_leads, 'allMet', t.all_met, 'allSigned', t.all_signed, 'appOnly', t.app_only)) from tot t),
    'units', coalesce((select jsonb_agg(x order by (x->'w'->>'spend')::numeric desc, (x->'q'->>'spend')::numeric desc) from (
        select u.n || jsonb_build_object('id', u.uid, 'kind', u.kind, 'name', u.name, 'acc', u.acc, 'camps', u.camps, 'active', u.active)
               || jsonb_build_object('rec', case when u.kind = 'nomap'
                    then jsonb_build_object('k', 'map', 't', 'צריך שיוך מקור', 'why', 'קמפיין לידים בלי מקור משויך, אי אפשר לספור לו לידים')
                    else private.kwk_rec(u.n || jsonb_build_object('active', u.active), (select b from bench), th) end) x
          from uout u) q), '[]'),
    'notes', jsonb_build_array(
      'חתימות מגיעות שבועות אחרי הליד, לכן עלות לחתימה נבדקת על 90 יום ולא על השבוע.',
      'ליד נספר לקמפיין אם נכנס מהמקור המשויך לו ביום שהקמפיין הוציא כסף או עד 7 ימים אחרי.',
      'אינסטגרם של אור נמדד כערוץ אחד: כל הבוסטים והקמפיינים בלי מקור, מול כל הלידים מאינסטגרם (דיירקט + מקורות אינסטגרם ב-Fireberry). אי אפשר להפריד אורגני מממומן.')
  ) into res;
  return res;
end $$;
revoke all on function private.kwk_data(date) from public, anon, authenticated;

-- the last full week ends on Saturday (Israel time)
create or replace function private.kwk_last_sat() returns date language sql stable set search_path = '' as $$
  select private.il_day(now()) - (extract(dow from private.il_day(now()))::int + 1) $$;

create or replace function public.kwk_preview(p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.kwk_data(coalesce(p_to, private.il_day(now()) - 1));
end $$;
revoke all on function public.kwk_preview(date) from public, anon;
grant execute on function public.kwk_preview(date) to authenticated;

create or replace function public.kwk_list(p_n int default 8) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('config', (select jsonb_build_object('enabled', c.enabled, 'ai', c.ai, 'th', c.th) from public.kwk_config c where c.id = 1),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('to', r.week_to, 'data', r.data, 'ai', r.ai, 'model', r.model, 'at', r.created_at) order by r.week_to desc)
                           from (select * from public.kwk_reports order by week_to desc limit least(greatest(coalesce(p_n, 8), 1), 26)) r), '[]'));
end $$;
revoke all on function public.kwk_list(int) from public, anon;
grant execute on function public.kwk_list(int) to authenticated;

-- edge function side (service_role + vault secret)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'kwk_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'kwk_cron_secret', 'campaign-weekly schedule');
  end if;
end $$;

create or replace function public.kwk_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'kwk_cron_secret'), false) $$;

-- p_force: a run by hand (e.g. a dry test) works while the schedule is off; the scheduled run (p_force false) needs enabled
create or replace function public.kwk_next(s text, p_to date default null, p_force boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.kwk_config; t date := coalesce(p_to, private.kwk_last_sat());
begin
  if not public.kwk_check_cron(s) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into c from public.kwk_config where id = 1;
  if not c.enabled and not p_force then return jsonb_build_object('off', true); end if;
  if not p_force and exists (select 1 from public.kwk_reports where week_to = t) then return jsonb_build_object('done', true, 'to', t); end if;
  return jsonb_build_object('to', t, 'ai', c.ai, 'data', private.kwk_data(t));
end $$;

create or replace function public.kwk_save(s text, p_to date, p_data jsonb, p_ai jsonb, p_model text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.kwk_check_cron(s) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.kwk_reports(week_to, data, ai, model) values (p_to, p_data, p_ai, left(p_model, 80))
  on conflict (week_to) do update set data = excluded.data, ai = excluded.ai, model = excluded.model, created_at = now();
  return true;
end $$;

revoke all on function public.kwk_check_cron(text), public.kwk_next(text, date, boolean), public.kwk_save(text, date, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.kwk_check_cron(text), public.kwk_next(text, date, boolean), public.kwk_save(text, date, jsonb, jsonb, text) to service_role;

-- Schedule: Sunday 06:00 UTC (08:00 Israel in winter). OFF: run only after Orel's OK, then also
--   update public.kwk_config set enabled = true where id = 1;
-- select cron.schedule('campaign-weekly', '0 6 * * 0', $job$ select net.http_post(
--   url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/campaign-weekly',
--   headers := jsonb_build_object('content-type','application/json','x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name='kwk_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 120000) $job$);
