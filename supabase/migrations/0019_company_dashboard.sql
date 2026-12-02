-- Company dashboard + company targets (managers only, 2FA). Still READ-ONLY on Fireberry.
--   Orel 2026-11-17: the same tiles as Fireberry's main dashboard ("ראשי."), then targets: actual vs target, green/red,
--   week by week, monthly average and 6-month average, data from 2026-05-01.
--   Each tile is counted exactly as its Fireberry widget is defined (read from the widget settings on 2026-11-17):
--     לידים החודש            : לקוחות (1), נוצר בתאריך = חודש נוכחי, סטטוס מכיל מידע
--     פגישות שנקבעו החודש    : פגישות (6), נוצר בתאריך = חודש נוכחי, סוג פעילות = פגישת אפיון ראשונית (301)
--     פגישות שבוצעו החודש    : פגישות, תאריך הפגישה = חודש נוכחי, סטטוס הגיע וחתם/פולואפ/הגיע ולא חתם (9,8,10), סוג 301
--     פגישות עתידיות להחודש  : פגישות, תאריך הפגישה = חודש נוכחי, סטטוס נקבעה (3), סוג 301
--     הסכמי ליווי            : עסקאות (1016), נוצר בתאריך, סטטוס הפגישה המקושרת = הגיע וחתם (9), סוג עסקה יד 1/יד 2
--     תכנון פיננסי           : עסקאות, נוצר בתאריך, סטטוס הפגישה המקושרת = 9, סוג עסקה = תכנון פיננסי (3)
--     עסקאות יד 1 / יד 2     : עסקאות, תאריך רכישת דירה, סטטוס תהליך = סגר עסקה ממתין למפתח (5) / רכש פריסייל (11)
--     עסקאות בטיוטות         : עסקאות, נוצר בתאריך = שנה נוכחית, סטטוס תהליך = טיוטת חוזה (4) / עסקה ספציפית (10)
--     לקוחות בתהליך ליווי    : עסקאות, נוצר בתאריך = שנה נוכחית, סטטוס תהליך 1/3/9/10
--   Dates are Israel calendar days (Fireberry's own times are Israel wall-clock, read by private.fb_ts).
begin;

-- every Fireberry meeting (also ones not linked to a client) with its activity type, as Fireberry's widgets count them
create table if not exists public.fb_meet_dash(
  fb_id text primary key, atype text, status text, start_at timestamptz, created_at timestamptz, modified_at timestamptz,
  lead text, otc text, synced_at timestamptz not null default now());
create index if not exists fb_meet_dash_start on public.fb_meet_dash(start_at);
create index if not exists fb_meet_dash_created on public.fb_meet_dash(created_at);

-- Fireberry "עסקאות" (object 1016): only the fields the dashboard counts by
create table if not exists public.fb_deal_facts(
  deal_id text primary key, lead text, meet_id text, process text, dtype text, amount numeric, project text, owner text,
  created_at timestamptz, modified_at timestamptz, bought_at timestamptz, left_at timestamptz, status_changed_at timestamptz,
  synced_at timestamptz not null default now());

-- monthly company targets, set by a manager in the screen (no row = the screen shows the 6-month average as the default)
create table if not exists public.company_targets(
  metric text primary key check (metric in ('leads', 'm_set', 'm_held', 'agr', 'fp', 'y1', 'y2')),
  monthly numeric not null check (monthly >= 0 and monthly <= 100000),
  updated_at timestamptz not null default now(), updated_by uuid);

do $$ declare t text; begin
  foreach t in array array['fb_meet_dash', 'fb_deal_facts', 'company_targets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_admin())', t || '_read', t);
  end loop;
end $$;

-- target changes are audited like other sensitive tables
drop trigger if exists audit_company_targets on public.company_targets;
create trigger audit_company_targets after insert or update or delete on public.company_targets for each row execute function private.audit_write();

-- picklist names (Fireberry metadata, 2026-11-17)
insert into public.fb_picklist(field, value, name) values
  ('deal_process','1','התחלת תהליך - ממתין לתכנית כלכלית'),('deal_process','3','בתהליך - ממתין למאצ׳'),('deal_process','4','בתהליך - טיוטת חוזה'),
  ('deal_process','5','בתהליך - סגר עסקה ממתין למפתח'),('deal_process','6','קיבל מפתח'),('deal_process','7','ירד מליווי'),('deal_process','8','STAND BY'),
  ('deal_process','9','מועדפים'),('deal_process','10','עסקה ספציפית'),('deal_process','11','רכש פריסייל'),('deal_process','12','ירד מפריסייל'),
  ('deal_process','13','ממתין לתכנון פיננסי בלבד'),('deal_process','14','בוצע תכנון פיננסי בלבד'),
  ('deal_type','1','יד 1'),('deal_type','2','יד 2'),('deal_type','3','תכנון פיננסי'),
  ('deal_project','1','תל אביב'),('deal_project','2','קריית אתא שכונת אבוקדו סיבוב שני'),('deal_project','3','כללי'),('deal_project','4','נתיבות'),
  ('deal_project','5','מת״מ חיפה'),('deal_project','6','אקווה אשדוד'),('deal_project','7','פתח תקווה'),('deal_project','8','נוף ים כרמל'),
  ('meet_type','100','פגישה כללית'),('meet_type','200','אירוע'),('meet_type','300','אחר'),('meet_type','301','פגישת אפיון ראשונית'),
  ('meet_type','302','FOLLOWUP'),('meet_type','303','ראיון עבודה'),('meet_type','304','פגישת מנהל'),('meet_type','305','פגישת ZOOM'),
  ('meet_type','306','שיחת טלפון'),('meet_type','307','פגישת תכנון'),('meet_type','308','בדיקה')
on conflict (field, value) do update set name = excluded.name;

-- ---------------------------------------------------------------- writers (sync function only)
create or replace function public.fb_apply_mdash(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if coalesce(r->>'id', '') !~ '^[A-Za-z0-9-]{1,64}$' then continue; end if;
    insert into public.fb_meet_dash as t(fb_id, atype, status, start_at, created_at, modified_at, lead, otc)
    values (lower(r->>'id'), nullif(left(r->>'type', 10), ''), nullif(left(r->>'status', 10), ''), private.fb_ts(r->>'start'),
            private.fb_ts(r->>'created'), private.fb_ts(r->>'modified'),
            case when r->>'lead' ~ '^FB-[A-Za-z0-9-]{1,64}$' then r->>'lead' end, nullif(left(r->>'otc', 10), ''))
    on conflict (fb_id) do update set atype = excluded.atype, status = excluded.status, start_at = excluded.start_at, created_at = excluded.created_at,
      modified_at = excluded.modified_at, lead = excluded.lead, otc = excluded.otc, synced_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fb_apply_mdash(jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply_mdash(jsonb) to service_role;

-- p_full = p is the whole object: deals no longer in Fireberry leave the mirror (never more than a fifth at once, as a safety net)
create or replace function public.fb_apply_deals(p jsonb, p_full boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0; ids text[] := '{}'; gone int;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if coalesce(r->>'id', '') !~ '^[A-Za-z0-9-]{1,64}$' then continue; end if;
    insert into public.fb_deal_facts as t(deal_id, lead, meet_id, process, dtype, amount, project, owner, created_at, modified_at, bought_at, left_at, status_changed_at)
    values (lower(r->>'id'), case when r->>'lead' ~ '^FB-[A-Za-z0-9-]{1,64}$' then r->>'lead' end,
            case when r->>'meet' ~ '^[a-z0-9-]{1,64}$' then r->>'meet' end, nullif(left(r->>'process', 10), ''), nullif(left(r->>'dtype', 10), ''),
            case when r->>'amount' ~ '^-?\d{1,12}(\.\d+)?$' then (r->>'amount')::numeric end, nullif(left(r->>'project', 10), ''), nullif(left(r->>'owner', 80), ''),
            private.fb_ts(r->>'created'), private.fb_ts(r->>'modified'), private.fb_ts(r->>'bought'), private.fb_ts(r->>'left'), private.fb_ts(r->>'changed'))
    on conflict (deal_id) do update set lead = excluded.lead, meet_id = excluded.meet_id, process = excluded.process, dtype = excluded.dtype,
      amount = excluded.amount, project = excluded.project, owner = excluded.owner, created_at = excluded.created_at, modified_at = excluded.modified_at,
      bought_at = excluded.bought_at, left_at = excluded.left_at, status_changed_at = excluded.status_changed_at, synced_at = now();
    ids := ids || lower(r->>'id'); n := n + 1;
  end loop;
  if p_full and n > 0 then
    select count(*) into gone from public.fb_deal_facts where not (deal_id = any(ids));
    if gone * 5 <= (select count(*) from public.fb_deal_facts) then delete from public.fb_deal_facts where not (deal_id = any(ids)); end if;
  end if;
  return n;
end $$;
revoke all on function public.fb_apply_deals(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.fb_apply_deals(jsonb, boolean) to service_role;

-- ---------------------------------------------------------------- the dashboard
-- Israel calendar day of a timestamp
create or replace function private.il_day(t timestamptz) returns date
language sql immutable set search_path = '' as $$ select (t at time zone 'Asia/Jerusalem')::date $$;

-- tiles: current numbers, counted exactly like the Fireberry widgets, with the records behind each one
-- days : per metric and Israel day, from 2026-05-01 to today (the screen sums weeks and months from these)
create or replace function public.company_dash() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := private.il_day(now());
  m0 date := date_trunc('month', private.il_day(now()))::date;
  mp date := (date_trunc('month', private.il_day(now())) - interval '1 month')::date;
  y0 date := date_trunc('year', private.il_day(now()))::date;
  d0 date := date '2026-05-01';
  res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  with
  nm as (select id, coalesce(data->>'name', '') name from public.app_leads),
  ld as (select f.lead id, private.il_day(f.created_at) d from public.fb_lead_facts f where f.status is not null and f.status <> '' and f.created_at is not null),
  mt as (select m.fb_id id, m.lead, m.status, private.il_day(m.created_at) dc, private.il_day(m.start_at) ds from public.fb_meet_dash m where m.atype = '301'),
  dl as (select d.deal_id id, d.lead, d.dtype, d.process, private.il_day(d.created_at) dc, private.il_day(d.bought_at) db,
                (select x.status from public.fb_meet_dash x where x.fb_id = d.meet_id) mst
           from public.fb_deal_facts d),
  ev as (
    select 'leads' k, id, id lead, d from ld
    union all select 'm_set', id, lead, dc from mt
    union all select 'm_held', id, lead, ds from mt where status in ('9', '8', '10')
    union all select 'm_future', id, lead, ds from mt where status = '3'
    union all select 'agr', id, lead, dc from dl where mst = '9' and dtype in ('1', '2')
    union all select 'fp', id, lead, dc from dl where mst = '9' and dtype = '3'
    union all select 'y1', id, lead, db from dl where dtype = '1' and process in ('5', '11')
    union all select 'y2', id, lead, db from dl where dtype = '2' and process in ('5', '11')
    -- for the history: every apartment bought, whatever stage the deal reached since (a June deal is "קיבל מפתח" by now), except dropped deals
    union all select 'y1all', id, lead, db from dl where dtype = '1' and coalesce(process, '') not in ('7', '12')
    union all select 'y2all', id, lead, db from dl where dtype = '2' and coalesce(process, '') not in ('7', '12')
    union all select 'drafts', id, lead, dc from dl where process in ('4', '10')
    union all select 'inproc', id, lead, dc from dl where process in ('1', '3', '9', '10')
  ),
  tile as (
    select case when k in ('drafts', 'inproc') or d >= m0 then k else k || '_prev' end tk,
           e.lead, e.d, n.name
      from ev e left join nm n on n.id = e.lead
     where k not in ('y1all', 'y2all')
       and ((k in ('drafts', 'inproc') and d >= y0 and d < (y0 + interval '1 year')::date)
         or (k not in ('drafts', 'inproc') and d >= mp and d < (m0 + interval '1 month')::date))
  )
  select jsonb_build_object(
    'at', now(), 'today', today, 'month', m0, 'prevMonth', mp, 'from', d0,
    'tiles', coalesce((select jsonb_object_agg(tk, x) from (
        select tk, jsonb_build_object('n', count(*), 'rows', jsonb_agg(jsonb_build_array(lead, name, d) order by d desc)) x from tile group by tk) q), '{}'),
    'days', coalesce((select jsonb_object_agg(k, x) from (
        select k, jsonb_object_agg(d, c) x from (select k, d, count(*) c from ev where d >= d0 and d <= today and k not in ('m_future', 'drafts', 'inproc') group by k, d) a group by k) q), '{}'),
    'targets', coalesce((select jsonb_object_agg(metric, jsonb_build_object('v', monthly, 'at', updated_at)) from public.company_targets), '{}'),
    'synced', jsonb_build_object('leads', (select max(synced_at) from public.fb_lead_facts), 'meets', (select max(synced_at) from public.fb_meet_dash),
                                 'deals', (select max(synced_at) from public.fb_deal_facts))
  ) into res;
  return res;
end $$;
revoke all on function public.company_dash() from public, anon;
grant execute on function public.company_dash() to authenticated;

-- a manager sets (or clears, with null) a monthly target
create or replace function public.set_company_target(p_metric text, p_monthly numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_metric not in ('leads', 'm_set', 'm_held', 'agr', 'fp', 'y1', 'y2') then raise exception 'metric'; end if;
  if p_monthly is null then delete from public.company_targets where metric = p_metric; return; end if;
  if p_monthly < 0 or p_monthly > 100000 then raise exception 'range'; end if;
  insert into public.company_targets(metric, monthly, updated_at, updated_by) values (p_metric, round(p_monthly, 1), now(), auth.uid())
  on conflict (metric) do update set monthly = excluded.monthly, updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.set_company_target(text, numeric) from public, anon;
grant execute on function public.set_company_target(text, numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
