-- 0043 (Orel 2026-11-19, team meeting item 2): "every time a support deal closes, an automatic alert to the office manager
-- with the deal amount, the client's name and ID number, so a closed deal never misses its invoice". Orel: for now to him
-- and to Tohar (office manager). The seller who closed it gets it too later (push_config.deal_rep, off for now).
--
-- What counts as "closed" (the moment it happens, once per client per kind, never again on a re-sync):
--   agr  נכנס לליווי = the support agreement is signed. Any of: stage 'won' (Fireberry 53 הגיע וחתם / 51, or a digital
--        signature in the system), our status נכנס לליווי and the statuses after it, Fireberry 51/53.
--        Amount = push_config.deal_agr (5,770 before VAT, Orel's revenue rule).
--   apt  חוזה נחתם = the client bought the apartment: Fireberry 51 סגר דירה or our status חוזה נחתם.
--        Amount = push_config.deal_apt (24,000 before VAT: full support 29,770 minus the 5,770 already invoiced).
--        OFF for now (deal_apt_on): Orel 2026-11-19, the amount depends on יד 1 / יד 2, to be decided.
-- A Fireberry change older than 3 days (status change date, field 219) is history, not a new deal: no alert.
--
-- Where it goes:
--   deal_alerts  one row per closed deal (name, ID number, amount, seller, when). This is the list Tohar works from in
--                the bell (🔔) popup: "לחשבונית" with a "הופקה חשבונית" button. It stays there until marked, so nothing
--                is lost even if a phone was off. Only the people in push_config.deal_to (and admins) can read it.
--   push_queue   kind 'deal' -> phone push to every device of the people in deal_to (+ the seller when deal_rep).
begin;

-- ---------------------------------------------------------------- config
alter table public.push_config add column if not exists deal_to  text[]  not null default '{orel,tohar}';
alter table public.push_config add column if not exists deal_rep boolean not null default false;
alter table public.push_config add column if not exists deal_agr numeric not null default 5770 check (deal_agr >= 0);
alter table public.push_config add column if not exists deal_apt numeric not null default 24000 check (deal_apt >= 0);
alter table public.push_config add column if not exists vat      numeric not null default 0.18 check (vat between 0 and 1);
-- Orel 2026-11-19: the apartment-contract alert waits until its amount per יד 1 / יד 2 is decided (off until then)
alter table public.push_config add column if not exists deal_apt_on boolean not null default false;

-- ---------------------------------------------------------------- the list for invoicing
create table if not exists public.deal_alerts(
  id          bigserial primary key,
  lead_id     text not null,
  kind        text not null check (kind in ('agr', 'apt')),
  name        text not null default '',
  idn         text not null default '',             -- ID number at the moment of closing ('' = missing in the card)
  phone       text not null default '',
  amount      numeric not null,                      -- before VAT
  vat         numeric not null,
  rep         text,                                  -- persona of the seller
  rep_name    text not null default '',
  via         text not null default '',              -- what closed it (Fireberry / the system)
  closed_at   timestamptz not null default now(),
  done_at     timestamptz,                           -- invoice made (or cancelled)
  done_by     uuid,
  done_how    text check (done_how in ('invoiced', 'cancelled')),
  unique (lead_id, kind)
);
create index if not exists deal_alerts_open on public.deal_alerts(closed_at desc) where done_at is null;
alter table public.deal_alerts enable row level security;
alter table public.deal_alerts force row level security;
revoke all on public.deal_alerts from public, anon, authenticated;

-- push_queue: a 'deal' push goes to the personas written on it
alter table public.push_queue drop constraint if exists push_queue_kind_check;
alter table public.push_queue add constraint push_queue_kind_check check (kind in ('newlead', 'test', 'deal'));
alter table public.push_queue add column if not exists to_personas text[];

-- ---------------------------------------------------------------- helpers
create or replace function private.deal_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_admin() or private.my_personas() && (select c.deal_to from public.push_config c where c.id = 1))
$$;

-- the phone switch: whoever hears about new leads or about closed deals
create or replace function private.push_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_personas() &&
         (select c.newlead_to || c.deal_to from public.push_config c where c.id = 1)
$$;

create or replace function private.deal_in_support(d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(d->>'stage' = 'won', false)
      or coalesce(d->>'ss' in ('support', 'finplan', 'supp', 'deal', 'won'), false)
      or coalesce(d->'fb'->>'status' in ('51', '53'), false)
$$;
create or replace function private.deal_bought(d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(d->'fb'->>'status' = '51', false) or coalesce(d->>'ss' = 'deal', false)
$$;

create or replace function private.deal_money(n numeric) returns text
language sql immutable set search_path = '' as $$
  select case when n = trunc(n) then to_char(n, 'FM999,999,990') else to_char(n, 'FM999,999,990.00') end
$$;

-- record one closed deal + its push. Returns false when this client already has one of this kind.
create or replace function private.deal_add(l public.app_leads, k text, how text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare cfg public.push_config; d jsonb := l.data; nm text; idn text; r text; rn text; amt numeric; aid bigint; to_p text[];
begin
  select * into cfg from public.push_config c where c.id = 1;
  nm  := coalesce(nullif(btrim(left(d->>'name', 80)), ''), 'לקוח');
  -- ID number: the client card (p.idn), else the one filled in a signed agreement
  idn := coalesce(nullif(btrim(d->'p'->>'idn'), ''), nullif(btrim(d->>'idn'), ''),
           (select nullif(btrim(c->'fields'->>'idn'), '') from jsonb_array_elements(
              case when jsonb_typeof(d->'contracts') = 'array' then d->'contracts' else '[]'::jsonb end) c
             where c->>'status' = 'signed' and nullif(btrim(c->'fields'->>'idn'), '') is not null limit 1), '');
  r   := coalesce(nullif(l.rep, ''), nullif(d->>'rep', ''));
  rn  := case when r like 'x:%' then substr(r, 3)
              when r is null then ''
              else coalesce((select p.full_name from public.profiles p where r = any(p.app_users) and p.active order by p.created_at limit 1), r) end;
  amt := case when k = 'agr' then cfg.deal_agr else cfg.deal_apt end;
  insert into public.deal_alerts(lead_id, kind, name, idn, phone, amount, vat, rep, rep_name, via)
  values (l.id, k, nm, left(idn, 20), left(coalesce(d->>'phone', ''), 40), amt, cfg.vat, r, left(rn, 80), how)
  on conflict (lead_id, kind) do nothing
  returning id into aid;
  if aid is null then return false; end if;
  to_p := cfg.deal_to || case when cfg.deal_rep and r is not null and r not like 'x:%' then array[r] else '{}'::text[] end;
  insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
  values ('deal', l.id,
          case when k = 'agr' then '🧾 נסגר ליווי: ' || nm else '🧾 חוזה דירה נחתם: ' || nm end,
          'ת.ז ' || coalesce(nullif(idn, ''), 'חסרה בכרטיס') || ' · ' || private.deal_money(amt) || ' ₪ + מע"מ ('
            || private.deal_money(round(amt * (1 + cfg.vat), 2)) || ' ₪)' || case when rn <> '' then ' · ' || rn else '' end
            || ' · להפקת חשבונית',
          '/#client-' || l.id, to_p);
  perform private.push_fire();
  return true;
end $$;

-- ---------------------------------------------------------------- the trigger: a client just closed
create or replace function private.deal_on_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t timestamptz; fbmove boolean; how text;
begin
  if tg_op <> 'UPDATE' then return null; end if;        -- an insert is an import / re-sync, never a new closing
  fbmove := coalesce(new.data->'fb'->>'status', '') is distinct from coalesce(old.data->'fb'->>'status', '')
            or coalesce(new.data->>'stage', '') is distinct from coalesce(old.data->>'stage', '');
  how := case when coalesce(new.data->>'ss', '') is distinct from coalesce(old.data->>'ss', '') then 'סטטוס במערכת' else 'Fireberry' end;
  if how = 'Fireberry' and fbmove then
    t := private.fb_ts(new.data->'fb'->>'statusChangedAt');
    if t is not null and t < now() - interval '3 days' then return null; end if;
  end if;
  if private.deal_in_support(new.data) and not private.deal_in_support(old.data) then
    perform private.deal_add(new, 'agr', how);
  end if;
  if (select c.deal_apt_on from public.push_config c where c.id = 1)
     and private.deal_bought(new.data) and not private.deal_bought(old.data) then
    perform private.deal_add(new, 'apt', how);
  end if;
  return null;
exception when others then
  raise warning 'deal_on_lead: %', sqlerrm;               -- never block saving a client because of an alert
  return null;
end $$;
drop trigger if exists app_leads_deal on public.app_leads;
create trigger app_leads_deal after update of data on public.app_leads for each row execute function private.deal_on_lead();

-- ---------------------------------------------------------------- app RPCs (2FA, only deal_to + admins)
create or replace function public.deal_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.deal_me_allowed() then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'lead', a.lead_id, 'kind', a.kind, 'name', a.name, 'idn', a.idn,
             'phone', a.phone, 'amount', a.amount, 'total', round(a.amount * (1 + a.vat), 2), 'rep', a.rep_name, 'via', a.via,
             'at', a.closed_at, 'done', a.done_at, 'how', a.done_how) order by a.done_at is not null, a.closed_at desc)
      from public.deal_alerts a
     where a.done_at is null or a.done_at > now() - interval '7 days'), '[]'::jsonb));
end $$;

create or replace function public.deal_mark(p_id bigint, p_how text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.deal_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_how not in ('invoiced', 'cancelled', 'open') then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.deal_alerts a
     set done_at = case when p_how = 'open' then null else now() end,
         done_by = case when p_how = 'open' then null else auth.uid() end,
         done_how = nullif(p_how, 'open')
   where a.id = p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'deal_mark', 'deal_alerts', p_id::text, jsonb_build_object('how', p_how));
  return jsonb_build_object('ok', true);
end $$;

-- push_status tells the app what this person hears about (the switch text)
create or replace function public.push_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[];
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.push_me_allowed() then return jsonb_build_object('allowed', false); end if;
  me := private.my_personas();
  return jsonb_build_object('allowed', true,
    'key', (select k.pub from private.push_keys k where k.id = 1),
    'devices', (select count(*) from public.push_subs s where s.user_id = auth.uid()),
    'leads', me && (select c.newlead_to from public.push_config c where c.id = 1),
    'deals', me && (select c.deal_to from public.push_config c where c.id = 1));
end $$;

create or replace function public.push_test() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare leads boolean := private.my_personas() && (select c.newlead_to from public.push_config c where c.id = 1);
begin
  if not private.push_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from public.push_queue q where q.kind = 'test' and q.to_user = auth.uid()
        and q.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'rate_limited' using errcode = '22023';
  end if;
  insert into public.push_queue(kind, to_user, title, body, url)
  values ('test', auth.uid(), '🔔 בדיקה: התראות My Side',
          case when leads then 'מעכשיו תקבל כאן התראה על כל ליד חדש ועל כל עסקה שנסגרת' else 'מעכשיו תקבלי כאן התראה על כל עסקה שנסגרת' end,
          case when leads then '/#newleads' else '/' end);
  perform private.push_fire();
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- push_claim: + closed deals (one push each, kept 24h)
create or replace function public.push_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ids bigint[]; to_p text[] := (select c.newlead_to from public.push_config c where c.id = 1);
        lead_subs jsonb; res jsonb := '[]'; nl jsonb; n int;
begin
  -- late = dropped, never sent (a closed deal waits up to a day: it also stays in the invoicing list)
  update public.push_queue q set done_at = now(), result = '{"dropped":"late"}'
   where q.done_at is null and q.created_at < now() - case when q.kind = 'deal' then interval '24 hours' else interval '30 minutes' end;
  with c as (
    select q.id from public.push_queue q
     where q.done_at is null and (q.claimed_at is null or (q.claimed_at < now() - interval '2 minutes' and q.tries < 3))
     order by q.id for update skip locked limit 50),
  u as (update public.push_queue q set claimed_at = now(), tries = q.tries + 1 from c where q.id = c.id returning q.id)
  select coalesce(array_agg(u.id order by u.id), '{}') into ids from u;
  if cardinality(ids) = 0 then return jsonb_build_object('items', res); end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
    into lead_subs
    from public.push_subs s join public.profiles p on p.id = s.user_id
   where p.active and p.app_users && to_p;

  -- new leads: one push each, or one summary when more than 3 are waiting (a burst must not flood the phone)
  select count(*) into n from public.push_queue q where q.id = any(ids) and q.kind = 'newlead';
  if n > 3 then
    res := res || jsonb_build_array(jsonb_build_object(
      'qids', (select jsonb_agg(q.id) from public.push_queue q where q.id = any(ids) and q.kind = 'newlead'),
      'title', '🆕 ' || n || ' לידים חדשים נכנסו', 'body', 'לחץ כדי לפתוח את רשימת הלידים החדשים',
      'url', '/#newleads', 'tag', 'newlead-many', 'subs', lead_subs));
  elsif n > 0 then
    select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
             'url', q.url, 'tag', 'lead-' || coalesce(q.lead_id, q.id::text), 'subs', lead_subs) order by q.id), '[]')
      into nl from public.push_queue q where q.id = any(ids) and q.kind = 'newlead';
    res := res || nl;
  end if;
  -- closed deals: every one on its own (each is an invoice), to the personas written on it
  select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
           'url', q.url, 'tag', 'deal-' || q.id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                      from public.push_subs s join public.profiles p on p.id = s.user_id
                     where p.active and p.app_users && coalesce(q.to_personas, '{}'))) order by q.id), '[]')
    into nl from public.push_queue q where q.id = any(ids) and q.kind = 'deal';
  res := res || nl;
  -- tests: only to the person who pressed "בדיקה"
  select coalesce(jsonb_agg(jsonb_build_object('qids', jsonb_build_array(q.id), 'title', q.title, 'body', q.body,
           'url', q.url, 'tag', 'test-' || q.id,
           'subs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
                      from public.push_subs s where s.user_id = q.to_user))), '[]')
    into nl from public.push_queue q where q.id = any(ids) and q.kind = 'test';
  res := res || nl;
  return jsonb_build_object('items', res);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function private.deal_me_allowed(), private.deal_in_support(jsonb), private.deal_bought(jsonb),
  private.deal_money(numeric), private.deal_add(public.app_leads, text, text), private.deal_on_lead(), private.push_me_allowed()
  from public, anon, authenticated;
revoke all on function public.deal_list(), public.deal_mark(bigint, text), public.push_status(), public.push_test(), public.push_claim()
  from public, anon;
revoke all on function public.push_claim() from authenticated;
grant execute on function public.deal_list(), public.deal_mark(bigint, text), public.push_status(), public.push_test() to authenticated;
grant execute on function public.push_claim() to service_role;

commit;
