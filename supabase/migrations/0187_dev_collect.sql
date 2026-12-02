-- 0187 גבייה מקבלן: עמלות שמיי סייד גובה מהקבלן/היזם על עסקאות יד 1, מפורט לכל עסקה, בנפרד מהיתרה של הלקוח.
-- Orel 2026-12-01: "תוסיף בגביה גם - גביה מקבלן. צריך לעשות את זה מפורט".
-- Orel 2026-12-01 (decision card): "הגדרה לפרויקט + עריכה": each project is defined once (developer, % of the apartment price
-- or a fixed amount, minimum, how many days after the contract the developer pays, terms). In every deal the apartment price
-- is typed and the fee is calculated; a manual amount can override it.
--   * dev_projects: one row per project. Seeded from Fireberry's deal project list (fb_picklist 'deal_project'), except
--     "כללי". Developer / fee are empty until someone fills them in the screen.
--   * dev_fees: one row per deal to collect from the developer. Created automatically when a client is marked
--     "נסגרה עסקה" (deal_alerts kind 'apt', 0161) and the client has a יד 1 deal in Fireberry or יד 1 / עמלת קבלן in the card.
--     The Fireberry deal's project is used when it is a real project (not "כללי"). Card product "עמלת קבלן" with an amount
--     becomes the manual amount. Older Fireberry יד 1 purchases can be added from the screen in one click.
--     Closing cancelled ("נסגרה עסקה" undone, 0180) -> the developer row is cancelled too when nothing was paid.
--   * dev_payments: what the developer paid (amount, how, date, note), cancel kept in the log.
--   * The client balance (0161 deal_rest) no longer includes "עמלת קבלן": that money comes from the developer, not the client.
-- Who: Nona (collect), admins / managers and Tohar (office), like 0162. Nothing is sent to anyone, no payment links,
-- Fireberry is read only (never written).
begin;

-- ---------------------------------------------------------------- client balance: without the developer fee
create or replace function private.deal_rest(d jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select sum((e.value->>'p')::numeric)
    from jsonb_each(case when jsonb_typeof(d->'prod') = 'object' then d->'prod' else '{}'::jsonb end) e
   where e.key not in ('dep', 'dev') and coalesce(e.value->>'on', '') = 'true' and coalesce(e.value->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
$$;
create or replace function private.deal_rest_names(d jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg(case e.key when 'y1' then 'ליווי יד 1' when 'y2' then 'ליווי יד 2' when 'brk' then 'תיווך'
                               when 'fin' then 'תכנון פיננסי' else e.key end, ' + ' order by e.key)
    from jsonb_each(case when jsonb_typeof(d->'prod') = 'object' then d->'prod' else '{}'::jsonb end) e
   where e.key not in ('dep', 'dev') and coalesce(e.value->>'on', '') = 'true' and coalesce(e.value->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
     and (e.value->>'p')::numeric > 0
$$;
revoke all on function private.deal_rest(jsonb), private.deal_rest_names(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- tables
create table if not exists public.dev_projects(
  id         bigserial primary key,
  name       text not null check (length(btrim(name)) between 1 and 80),
  developer  text check (developer is null or length(developer) <= 80),
  fb_value   text unique,                                   -- Fireberry deal project (fb_picklist deal_project)
  fee_kind   text not null default 'pct' check (fee_kind in ('pct', 'fixed')),
  fee_pct    numeric(6, 3) check (fee_pct is null or (fee_pct > 0 and fee_pct <= 20)),
  fee_fixed  numeric(12, 2) check (fee_fixed is null or (fee_fixed > 0 and fee_fixed <= 10000000)),
  fee_min    numeric(12, 2) check (fee_min is null or (fee_min >= 0 and fee_min <= 10000000)),
  due_days   int check (due_days is null or due_days between 0 and 1000),
  terms      text check (terms is null or length(terms) <= 500),
  contact    text check (contact is null or length(contact) <= 120),
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);
create table if not exists public.dev_fees(
  id         bigserial primary key,
  lead_id    text,
  alert_id   bigint unique references public.deal_alerts(id) on delete set null,
  fb_deal    text unique,
  name       text not null check (length(btrim(name)) between 1 and 80),
  project_id bigint references public.dev_projects(id),
  apt        text check (apt is null or length(apt) <= 120),          -- which apartment (building / number / type)
  apt_price  numeric(12, 2) check (apt_price is null or (apt_price > 0 and apt_price <= 100000000)),
  amount     numeric(12, 2) check (amount is null or (amount > 0 and amount <= 10000000)),   -- manual fee before VAT
  vat        numeric(5, 4) not null default 0.18,
  signed_on  date,                                                     -- apartment contract signed
  due_on     date,                                                     -- manual due date (else signed_on + project due_days)
  inv_no     text check (inv_no is null or length(inv_no) <= 40),
  inv_on     date,
  note       text check (note is null or length(note) <= 500),
  rep_name   text,
  via        text not null default 'manual' check (via in ('auto', 'fb', 'manual')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  by_name    text
);
create index if not exists dev_fees_lead on public.dev_fees(lead_id);
create table if not exists public.dev_payments(
  id        bigserial primary key,
  fee_id    bigint not null references public.dev_fees(id) on delete cascade,
  amount    numeric(12, 2) not null check (amount > 0 and amount <= 10000000),
  method    text not null check (method in ('credit', 'transfer', 'check', 'cash', 'other')),
  paid_on   date not null,
  note      text check (note is null or length(note) <= 300),
  by_id     uuid,
  by_name   text,
  at        timestamptz not null default now(),
  void_at   timestamptz,
  void_by   uuid
);
create index if not exists dev_payments_fee on public.dev_payments(fee_id);
alter table public.dev_projects enable row level security;   -- no policies: only the RPCs below
alter table public.dev_fees     enable row level security;
alter table public.dev_payments enable row level security;
revoke all on public.dev_projects, public.dev_fees, public.dev_payments from public, anon, authenticated;
revoke all on sequence public.dev_projects_id_seq, public.dev_fees_id_seq, public.dev_payments_id_seq from public, anon, authenticated;

-- projects from Fireberry's list (not "כללי"); developer + fee are filled in the screen
insert into public.dev_projects(name, fb_value)
select left(p.name, 80), p.value from public.fb_picklist p
 where p.field = 'deal_project' and btrim(p.name) <> 'כללי'
on conflict (fb_value) do nothing;

create or replace function private.dev_me() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()), 'משתמש')
$$;
revoke all on function private.dev_me() from public, anon, authenticated;

-- ---------------------------------------------------------------- automatic row when a deal is closed
create or replace function private.dev_from_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb; fd record; pid bigint; man numeric; y1 boolean;
begin
  if new.kind <> 'apt' then return new; end if;
  if tg_op = 'UPDATE' then
    if new.done_how in ('cancelled', 'moved') and old.done_how is distinct from new.done_how then
      update public.dev_fees f set cancelled_at = now()
       where f.alert_id = new.id and f.cancelled_at is null
         and not exists (select 1 from public.dev_payments p where p.fee_id = f.id and p.void_at is null);
    elsif new.done_how is distinct from old.done_how and old.done_how in ('cancelled', 'moved') then
      update public.dev_fees f set cancelled_at = null where f.alert_id = new.id;
    end if;
    return new;
  end if;
  select l.data into d from public.app_leads l where l.id = new.lead_id;
  select x.deal_id, x.project, x.bought_at into fd from public.fb_deal_facts x
   where x.lead = new.lead_id and x.dtype = '1' and x.left_at is null
   order by x.bought_at desc nulls last, x.created_at desc nulls last limit 1;
  y1  := coalesce(d->'prod'->'y1'->>'on', '') = 'true';
  man := case when coalesce(d->'prod'->'dev'->>'on', '') = 'true' and coalesce(d->'prod'->'dev'->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
              then nullif((d->'prod'->'dev'->>'p')::numeric, 0) end;
  if fd.deal_id is null and not y1 and man is null then return new; end if;    -- not a יד 1 deal: nothing from a developer
  if fd.deal_id is not null and exists (select 1 from public.dev_fees f where f.fb_deal = fd.deal_id) then
    update public.dev_fees set alert_id = new.id where fb_deal = fd.deal_id and alert_id is null;
    return new;
  end if;
  pid := (select p.id from public.dev_projects p where p.fb_value = fd.project);
  insert into public.dev_fees(lead_id, alert_id, fb_deal, name, project_id, amount, vat, signed_on, rep_name, via, by_name)
  values (new.lead_id, new.id, fd.deal_id, new.name, pid, man, new.vat,
          (coalesce(fd.bought_at, new.closed_at) at time zone 'Asia/Jerusalem')::date, new.rep_name, 'auto', 'אוטומטי')
  on conflict do nothing;
  return new;
end $$;
revoke all on function private.dev_from_alert() from public, anon, authenticated;
drop trigger if exists deal_alerts_dev on public.deal_alerts;
create trigger deal_alerts_dev after insert or update of done_how on public.deal_alerts
  for each row execute function private.dev_from_alert();

-- backfill: the open apartment deals that already exist (Reizman)
do $$ declare a public.deal_alerts; begin
  for a in select * from public.deal_alerts where kind = 'apt' and done_how is distinct from 'cancelled' and done_how is distinct from 'moved'
             and not exists (select 1 from public.dev_fees f where f.alert_id = deal_alerts.id) loop
    -- same logic as the trigger, run once
    declare d jsonb; fd record; pid bigint; man numeric; y1 boolean; begin
      select l.data into d from public.app_leads l where l.id = a.lead_id;
      select x.deal_id, x.project, x.bought_at into fd from public.fb_deal_facts x
       where x.lead = a.lead_id and x.dtype = '1' and x.left_at is null order by x.bought_at desc nulls last limit 1;
      y1  := coalesce(d->'prod'->'y1'->>'on', '') = 'true';
      man := case when coalesce(d->'prod'->'dev'->>'on', '') = 'true' and coalesce(d->'prod'->'dev'->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
                  then nullif((d->'prod'->'dev'->>'p')::numeric, 0) end;
      if fd.deal_id is not null or y1 or man is not null then
        pid := (select p.id from public.dev_projects p where p.fb_value = fd.project);
        insert into public.dev_fees(lead_id, alert_id, fb_deal, name, project_id, amount, vat, signed_on, rep_name, via, by_name)
        values (a.lead_id, a.id, fd.deal_id, a.name, pid, man, a.vat,
                (coalesce(fd.bought_at, a.closed_at) at time zone 'Asia/Jerusalem')::date, a.rep_name, 'auto', 'אוטומטי')
        on conflict do nothing;
      end if;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------- the list
create or replace function public.dev_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'developer', p.developer,
                   'fb', p.fb_value, 'kind', p.fee_kind, 'pct', p.fee_pct, 'fixed', p.fee_fixed, 'min', p.fee_min,
                   'days', p.due_days, 'terms', p.terms, 'contact', p.contact, 'active', p.active,
                   'n', (select count(*) from public.dev_fees f where f.project_id = p.id and f.cancelled_at is null))
                 order by p.active desc, p.name) from public.dev_projects p), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(x order by (x->>'st') in ('paid', 'cancelled'), x->>'due' nulls last, x->>'signed' desc) from (
      select jsonb_build_object('id', f.id, 'lead', f.lead_id, 'name', f.name, 'pid', f.project_id, 'project', p.name,
               'developer', p.developer, 'apt', f.apt, 'price', f.apt_price, 'manual', f.amount, 'calc', c.calc,
               'how', c.how, 'fee', c.fee, 'vat', f.vat, 'total', c.total, 'signed', f.signed_on, 'due', c.due,
               'due_manual', f.due_on, 'inv_no', f.inv_no, 'inv_on', f.inv_on, 'note', f.note, 'rep', f.rep_name,
               'via', f.via, 'fb', f.fb_deal is not null, 'paid', coalesce(pp.s, 0),
               'late', f.cancelled_at is null and c.due is not null and c.due < today and coalesce(pp.s, 0) < coalesce(c.total, 1) - 0.5,
               'bal', case when c.total is null then null else round(c.total - coalesce(pp.s, 0), 2) end,
               'st', case when f.cancelled_at is not null then 'cancelled'
                          when c.total is null then 'nodata'
                          when coalesce(pp.s, 0) >= c.total - 0.5 then 'paid'
                          when coalesce(pp.s, 0) > 0 then 'part'
                          when c.due is not null and c.due < today then 'late'
                          when f.inv_no is not null or f.inv_on is not null then 'inv'
                          else 'wait' end,
               'pays', coalesce(pp.j, '[]'::jsonb)) x
        from public.dev_fees f
        left join public.dev_projects p on p.id = f.project_id
        left join lateral (
          select sum(d.amount) s,
                 jsonb_agg(jsonb_build_object('id', d.id, 'amount', d.amount, 'method', d.method, 'on', d.paid_on,
                                              'note', d.note, 'by', d.by_name) order by d.paid_on, d.id) j
            from public.dev_payments d where d.fee_id = f.id and d.void_at is null) pp on true
        left join lateral (
          select k.calc, coalesce(f.amount, k.calc) fee,
                 case when coalesce(f.amount, k.calc) is null then null else round(coalesce(f.amount, k.calc) * (1 + f.vat), 2) end total,
                 case when f.amount is not null then 'manual' when k.calc is null then null else p.fee_kind end how,
                 coalesce(f.due_on, f.signed_on + p.due_days) due
            from (select case when p.fee_kind = 'fixed' then p.fee_fixed
                              when p.fee_pct is not null and f.apt_price is not null
                                then round(greatest(f.apt_price * p.fee_pct / 100, coalesce(p.fee_min, 0)), 2) end calc) k) c on true) q), '[]'::jsonb),
    -- Fireberry יד 1 purchases (since 2025) that are not in this list yet: added with one click
    'cands', coalesce((select jsonb_agg(jsonb_build_object('deal', x.deal_id, 'lead', x.lead,
                 'name', coalesce(nullif(btrim(l.data->>'name'), ''), 'לקוח'), 'project', pl.name,
                 'pid', (select p.id from public.dev_projects p where p.fb_value = x.project),
                 'on', (x.bought_at at time zone 'Asia/Jerusalem')::date) order by x.bought_at desc)
               from public.fb_deal_facts x
               left join public.app_leads l on l.id = x.lead
               left join public.fb_picklist pl on pl.field = 'deal_project' and pl.value = x.project
              where x.dtype = '1' and x.bought_at is not null and x.left_at is null and x.bought_at >= '2025-01-01'
                and not exists (select 1 from public.dev_fees f where f.fb_deal = x.deal_id)), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- project: create / edit
create or replace function public.dev_project_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nid bigint; k text := coalesce(p->>'kind', 'pct');
        num_ok text := '^\d{1,9}(\.\d{1,3})?$';
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if nullif(btrim(p->>'name'), '') is null then raise exception 'bad_name' using errcode = '22023'; end if;
  if k not in ('pct', 'fixed') then raise exception 'bad_value' using errcode = '22023'; end if;
  if (nullif(p->>'pct', '') is not null and p->>'pct' !~ num_ok) or (nullif(p->>'fixed', '') is not null and p->>'fixed' !~ num_ok)
     or (nullif(p->>'min', '') is not null and p->>'min' !~ num_ok) or (nullif(p->>'days', '') is not null and p->>'days' !~ '^\d{1,4}$') then
    raise exception 'bad_amount' using errcode = '22023'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.dev_projects(name, developer, fee_kind, fee_pct, fee_fixed, fee_min, due_days, terms, contact, updated_by)
    values (left(btrim(p->>'name'), 80), nullif(left(btrim(coalesce(p->>'developer', '')), 80), ''), k,
            nullif(p->>'pct', '')::numeric, nullif(p->>'fixed', '')::numeric, nullif(p->>'min', '')::numeric,
            nullif(p->>'days', '')::int, nullif(left(btrim(coalesce(p->>'terms', '')), 500), ''),
            nullif(left(btrim(coalesce(p->>'contact', '')), 120), ''), private.dev_me())
    returning id into nid;
  else
    update public.dev_projects set name = left(btrim(p->>'name'), 80),
           developer = nullif(left(btrim(coalesce(p->>'developer', '')), 80), ''), fee_kind = k,
           fee_pct = nullif(p->>'pct', '')::numeric, fee_fixed = nullif(p->>'fixed', '')::numeric,
           fee_min = nullif(p->>'min', '')::numeric, due_days = nullif(p->>'days', '')::int,
           terms = nullif(left(btrim(coalesce(p->>'terms', '')), 500), ''),
           contact = nullif(left(btrim(coalesce(p->>'contact', '')), 120), ''),
           active = coalesce((p->>'active')::boolean, active), updated_at = now(), updated_by = private.dev_me()
     where id = (p->>'id')::bigint returning id into nid;
    if nid is null then raise exception 'not_found' using errcode = '22023'; end if;
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'dev_project_save', 'dev_projects', nid::text, p);
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

-- ---------------------------------------------------------------- deal row: create (manual / from Fireberry) / edit / cancel
create or replace function public.dev_fee_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nid bigint; f_deal text; f_lead text; f_proj text; f_bought timestamptz; nm text; pid bigint; num_ok text := '^\d{1,9}(\.\d{1,2})?$';
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if (nullif(p->>'price', '') is not null and p->>'price' !~ num_ok) or (nullif(p->>'amount', '') is not null and p->>'amount' !~ num_ok) then
    raise exception 'bad_amount' using errcode = '22023'; end if;
  if (nullif(p->>'signed', '') is not null and p->>'signed' !~ '^\d{4}-\d{2}-\d{2}$') or (nullif(p->>'due', '') is not null and p->>'due' !~ '^\d{4}-\d{2}-\d{2}$')
     or (nullif(p->>'inv_on', '') is not null and p->>'inv_on' !~ '^\d{4}-\d{2}-\d{2}$') then
    raise exception 'bad_date' using errcode = '22023'; end if;
  pid := nullif(p->>'pid', '')::bigint;
  if pid is not null and not exists (select 1 from public.dev_projects x where x.id = pid) then raise exception 'not_found' using errcode = '22023'; end if;
  if nullif(p->>'id', '') is null then
    if nullif(p->>'deal', '') is not null then                     -- from a Fireberry יד 1 purchase
      select x.deal_id, x.lead, x.project, x.bought_at into f_deal, f_lead, f_proj, f_bought from public.fb_deal_facts x where x.deal_id = p->>'deal' and x.dtype = '1';
      if f_deal is null then raise exception 'not_found' using errcode = '22023'; end if;
      if exists (select 1 from public.dev_fees f where f.fb_deal = f_deal) then raise exception 'exists' using errcode = '22023'; end if;
      nm  := coalesce((select nullif(btrim(left(l.data->>'name', 80)), '') from public.app_leads l where l.id = f_lead), 'לקוח');
      pid := coalesce(pid, (select x.id from public.dev_projects x where x.fb_value = f_proj));
    else
      nm := nullif(btrim(left(p->>'name', 80)), '');
      if nm is null then raise exception 'bad_name' using errcode = '22023'; end if;
    end if;
    insert into public.dev_fees(lead_id, fb_deal, name, project_id, apt, apt_price, amount, signed_on, due_on, inv_no, inv_on, note, via, by_name)
    values (f_lead, f_deal, nm, pid, nullif(left(btrim(coalesce(p->>'apt', '')), 120), ''),
            nullif(p->>'price', '')::numeric, nullif(p->>'amount', '')::numeric,
            coalesce(nullif(p->>'signed', '')::date, (f_bought at time zone 'Asia/Jerusalem')::date), nullif(p->>'due', '')::date,
            nullif(left(btrim(coalesce(p->>'inv_no', '')), 40), ''), nullif(p->>'inv_on', '')::date,
            nullif(left(btrim(coalesce(p->>'note', '')), 500), ''), case when f_deal is null then 'manual' else 'fb' end, private.dev_me())
    returning id into nid;
  else
    update public.dev_fees set
           name = coalesce(nullif(btrim(left(p->>'name', 80)), ''), name), project_id = pid,
           apt = nullif(left(btrim(coalesce(p->>'apt', '')), 120), ''), apt_price = nullif(p->>'price', '')::numeric,
           amount = nullif(p->>'amount', '')::numeric, signed_on = nullif(p->>'signed', '')::date, due_on = nullif(p->>'due', '')::date,
           inv_no = nullif(left(btrim(coalesce(p->>'inv_no', '')), 40), ''), inv_on = nullif(p->>'inv_on', '')::date,
           note = nullif(left(btrim(coalesce(p->>'note', '')), 500), '')
     where id = (p->>'id')::bigint returning id into nid;
    if nid is null then raise exception 'not_found' using errcode = '22023'; end if;
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'dev_fee_save', 'dev_fees', nid::text, p);
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.dev_fee_cancel(p_id bigint, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.dev_fees set cancelled_at = case when p_on then now() else null end where id = p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), case when p_on then 'dev_fee_cancel' else 'dev_fee_restore' end, 'dev_fees', p_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- payments from the developer
create or replace function public.dev_pay(p_fee bigint, p_amount numeric, p_method text, p_on date, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare nid bigint;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_method not in ('credit', 'transfer', 'check', 'cash', 'other') then raise exception 'bad_value' using errcode = '22023'; end if;
  if p_on is null or p_on > (now() at time zone 'Asia/Jerusalem')::date + 1 or p_on < date '2025-01-01' then
    raise exception 'bad_date' using errcode = '22023'; end if;
  if not exists (select 1 from public.dev_fees f where f.id = p_fee and f.cancelled_at is null) then
    raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.dev_payments(fee_id, amount, method, paid_on, note, by_id, by_name)
  values (p_fee, round(p_amount, 2), p_method, p_on, nullif(left(btrim(coalesce(p_note, '')), 300), ''), auth.uid(), private.dev_me())
  returning id into nid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'dev_pay', 'dev_payments', nid::text, jsonb_build_object('fee', p_fee, 'amount', p_amount, 'method', p_method, 'on', p_on));
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.dev_void(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.dev_payments set void_at = now(), void_by = auth.uid() where id = p_id and void_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'dev_void', 'dev_payments', p_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.dev_list(), public.dev_project_save(jsonb), public.dev_fee_save(jsonb), public.dev_fee_cancel(bigint, boolean),
  public.dev_pay(bigint, numeric, text, date, text), public.dev_void(bigint) from public, anon;
grant execute on function public.dev_list(), public.dev_project_save(jsonb), public.dev_fee_save(jsonb), public.dev_fee_cancel(bigint, boolean),
  public.dev_pay(bigint, numeric, text, date, text), public.dev_void(bigint) to authenticated;

commit;

-- check: projects seeded, rows created, the client balance of Reizman unchanged (36,230)
select (select count(*) from public.dev_projects) projects,
       (select count(*) from public.dev_fees) dev_rows,
       (select string_agg(name, ', ') from public.dev_fees) dev_names,
       (select private.deal_rest(l.data) from public.app_leads l join public.deal_alerts a on a.lead_id = l.id where a.id = 5) reizman_rest;
