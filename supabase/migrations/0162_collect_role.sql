-- 0162 חשבון גבייה לנונה (הנהלת חשבונות): רואה רק יתרות לגבייה ומסמנת תשלומים שהתקבלו. בלי לידים, בלי מכירות.
-- Orel 2026-11-30: "החשבון הזה יהיה אחראי אך ורק על גבייה של כסף. היא ההנהלת חשבונות".
-- New app role 'collect' (persona 'nona'). Same pattern as Mark's 'field' (0100): her own menu, no access to app_leads.
--   * deal_payments: every payment that came in for a closed deal (deal_alerts, 0043 / 0161), with method + date.
--     Payment is always taken in person with the client (Orel 27/11: no payment links), so there is no link / gateway here.
--   * collect_list(): the closed deals with amount + VAT (from the client card, 0161), paid so far and the balance.
--   * collect_pay() / collect_void(): record or cancel a payment (audited).
--   * Who: Nona (collect), admins / managers and Tohar (office). Nobody else.
--   * Nona gets the "נסגרה עסקה / נסגר ליווי" alert in her bell + phone (deal kind), but NOT the invoice box in the bell
--     (deal_me_allowed excludes the collect role; invoicing stays where it is).
--   * lead_find / lead_view (0157) refuse her: she never opens a client card or searches clients.
-- Fireberry is never read or written here. Nothing is sent to clients.
begin;

-- ---------------------------------------------------------------- the persona
alter table public.app_personas drop constraint if exists app_personas_app_role_check;
alter table public.app_personas add constraint app_personas_app_role_check
  check (app_role in ('manager', 'seller', 'coord', 'office', 'field', 'collect'));
insert into public.app_personas(id, app_role, sees_finplan) values ('nona', 'collect', false) on conflict (id) do nothing;

create or replace function private.is_collect() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed()
     and exists (select 1 from public.app_personas a where a.id = any(private.my_personas()) and a.app_role = 'collect')
$$;
create or replace function private.collect_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_manager() or private.is_office() or private.is_collect())
$$;
revoke all on function private.is_collect(), private.collect_can() from public, anon;
grant execute on function private.is_collect(), private.collect_can() to authenticated;

-- 0157: client search / view for the team, not for Mark (field) and not for Nona (collect)
create or replace function private.team_viewer() returns boolean
language sql stable security definer set search_path to '' as $$
  select private.is_allowed()
     and not exists (select 1 from public.app_personas a where a.id = any(private.my_personas()) and a.app_role in ('field', 'collect'))
$$;

-- the bell's invoice box stays with the people who invoice (Nona gets the alerts, not that box)
create or replace function private.deal_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and not private.is_collect() and (private.is_admin() or private.my_personas() &&
         (select c.deal_to || c.deal_apt_to from public.push_config c where c.id = 1))
$$;

-- ---------------------------------------------------------------- alerts: Nona gets every closed deal (bell + phone)
create or replace function private.nf_prole(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p in ('orel', 'or') then 'mgr' when p in ('shiran', 'omer', 'michal') then 'coord' when p = 'dana' then 'sales'
              when p = 'yossi' then 'planner' when p = 'tohar' then 'office' when p = 'mark' then 'y2'
              when p = 'nona' then 'collect' else 'other' end
$$;
create or replace function private.nf_def(r text, k text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when k not in (select unnest(private.nf_kinds())) then true
    when k = 'delreq'  then true
    when r = 'mgr'     then k not in ('wa')
    when r = 'coord'   then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale')
    when r = 'coord_s' then k in ('newlead', 'assign', 'wa', 'rs', 'q', 'task_at', 'task_new', 'overdue', 'stale', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw')
    when r = 'sales'   then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue')
    when r = 'planner' then k in ('pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'esign', 'rs', 'task_at', 'task_new', 'overdue', 'deal')
    when r = 'office'  then k in ('deal', 'esign', 'gantt', 'task_at', 'task_new', 'overdue', 'team')
    when r = 'y2'      then k in ('y2', 'pre', 'task_at', 'task_new', 'overdue')
    when r = 'collect' then k in ('deal')
    else k in ('task_at', 'task_new', 'overdue') end
$$;
update public.push_config
   set deal_to     = array(select distinct x from unnest(deal_to || array['nona']) x),
       deal_apt_to = array(select distinct x from unnest(deal_apt_to || array['nona']) x)
 where id = 1;

-- ---------------------------------------------------------------- payments
create table if not exists public.deal_payments(
  id        bigserial primary key,
  alert_id  bigint not null references public.deal_alerts(id) on delete cascade,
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
create index if not exists deal_payments_alert on public.deal_payments(alert_id);
alter table public.deal_payments enable row level security;   -- no policies: only the RPCs below
revoke all on public.deal_payments from public, anon, authenticated;
revoke all on sequence public.deal_payments_id_seq from public, anon, authenticated;

-- the list: every closed deal that was not cancelled, with the amount from the card (+ VAT), paid so far and the balance
create or replace function public.collect_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(x order by (x->>'bal')::numeric <= 0, x->>'at' desc) from (
      select jsonb_build_object('id', a.id, 'kind', a.kind, 'name', a.name, 'idn', a.idn, 'phone', a.phone,
               'amount', a.amount, 'vat', a.vat, 'total', round(a.amount * (1 + a.vat), 2), 'rep', a.rep_name,
               'at', a.closed_at, 'inv', coalesce(a.done_how = 'invoiced', false),
               'paid', coalesce(p.s, 0), 'bal', round(a.amount * (1 + a.vat), 2) - coalesce(p.s, 0),
               'pays', coalesce(p.j, '[]'::jsonb)) x
        from public.deal_alerts a
        left join lateral (
          select sum(d.amount) s,
                 jsonb_agg(jsonb_build_object('id', d.id, 'amount', d.amount, 'method', d.method, 'on', d.paid_on,
                                              'note', d.note, 'by', d.by_name, 'at', d.at) order by d.paid_on, d.id) j
            from public.deal_payments d where d.alert_id = a.id and d.void_at is null) p on true
       where a.done_how is distinct from 'cancelled') q), '[]'::jsonb));
end $$;

create or replace function public.collect_pay(p_alert bigint, p_amount numeric, p_method text, p_on date, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare nid bigint; nm text;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if p_method not in ('credit', 'transfer', 'check', 'cash', 'other') then raise exception 'bad_value' using errcode = '22023'; end if;
  if p_on is null or p_on > (now() at time zone 'Asia/Jerusalem')::date + 1 or p_on < date '2025-01-01' then
    raise exception 'bad_date' using errcode = '22023'; end if;
  if not exists (select 1 from public.deal_alerts a where a.id = p_alert and a.done_how is distinct from 'cancelled') then
    raise exception 'not_found' using errcode = '22023'; end if;
  nm := coalesce((select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()), 'משתמש');
  insert into public.deal_payments(alert_id, amount, method, paid_on, note, by_id, by_name)
  values (p_alert, round(p_amount, 2), p_method, p_on, nullif(left(btrim(coalesce(p_note, '')), 300), ''), auth.uid(), nm)
  returning id into nid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'collect_pay', 'deal_payments', nid::text,
          jsonb_build_object('alert', p_alert, 'amount', p_amount, 'method', p_method, 'on', p_on));
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.collect_void(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.collect_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.deal_payments set void_at = now(), void_by = auth.uid() where id = p_id and void_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'collect_void', 'deal_payments', p_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.collect_list(), public.collect_pay(bigint, numeric, text, date, text), public.collect_void(bigint) from public, anon;
grant execute on function public.collect_list(), public.collect_pay(bigint, numeric, text, date, text), public.collect_void(bigint) to authenticated;

commit;

-- check: persona, functions, Nona on the deal alerts
select (select app_role from public.app_personas where id = 'nona') nona_role,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('collect_list', 'collect_pay', 'collect_void')) fns,
       (select 'nona' = any(deal_to) and 'nona' = any(deal_apt_to) from public.push_config where id = 1) nona_alerts;
