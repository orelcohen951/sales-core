-- 0161 חוזה נחתם: התראה לטוהר לגבות יתרה + לאוראל, והסגירה נספרת באריח "סגירות החודש"
-- Orel 2026-11-29: Snir marked "חוזה נחתם" (יהודה רייזמן). (1) Tohar gets an alert that she must collect the remaining
-- payment, (2) Orel gets an alert that the contract was signed, (3) the closing counts in "סגירות החודש" right away.
-- Payment is collected WITH the client: no payment link anywhere.
--
-- (1)+(2) Recipients: push_config.deal_apt_to = {orel,tohar,or} (Orel 2026-11-29: "תשלח גם לאור").
--     The apartment-contract alert from 0043 ('apt', push to push_config.deal_to = {orel,tohar}) was OFF (deal_apt_on)
--     because the amount depends on the deal. Orel 2026-11-29: the amount is the one in the client card ("מוצרים בעסקה",
--     e.g. יד 1 = 36,230). Now: amount = sum of the products marked "נרכש" in the card except the deposit (מקדמה, already
--     paid at the support signing). Card has no products -> push_config.deal_apt (24,000) and the push says to check the card.
--     The title keeps the 🧾 prefix so the notification center routes it as kind 'deal' (office = Tohar, managers = Orel).
-- (3) Closings ("סגירות החודש", Snir's dashboard, team table, my goal) count Fireberry deals with a purchase day
--     (fb_deal_facts.bought_at). Our status "חוזה נחתם" never wrote one, so Snir's marking was not counted.
--     Now: when a client moves INTO our status חוזה נחתם, its open Fireberry deal (יד 1 / יד 2, not dropped 7/12, no purchase
--     day yet; the newest one) gets app_bought_at = the moment it was marked, and bought_at falls back to it while Fireberry
--     has none (a BEFORE trigger, so the 30s sync does not wipe it). When Fireberry gets its own purchase day it wins.
--     Moving the client OUT of חוזה נחתם removes the app day. Counted once per deal, by the Israel day (il_day), so the
--     month resets on the 1st Israel time like every other closing.
-- Fireberry itself is not touched.
begin;

-- ---------------------------------------------------------------- (1)+(2) the alert
create or replace function private.deal_rest(d jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select sum((e.value->>'p')::numeric)
    from jsonb_each(case when jsonb_typeof(d->'prod') = 'object' then d->'prod' else '{}'::jsonb end) e
   where e.key <> 'dep' and coalesce(e.value->>'on', '') = 'true' and coalesce(e.value->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
$$;
revoke all on function private.deal_rest(jsonb) from public, anon, authenticated;

create or replace function private.deal_rest_names(d jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg(case e.key when 'y1' then 'ליווי יד 1' when 'y2' then 'ליווי יד 2' when 'brk' then 'תיווך'
                               when 'fin' then 'תכנון פיננסי' when 'dev' then 'עמלת קבלן' else e.key end, ' + ' order by e.key)
    from jsonb_each(case when jsonb_typeof(d->'prod') = 'object' then d->'prod' else '{}'::jsonb end) e
   where e.key <> 'dep' and coalesce(e.value->>'on', '') = 'true' and coalesce(e.value->>'p', '') ~ '^\d{1,9}(\.\d+)?$'
     and (e.value->>'p')::numeric > 0
$$;
revoke all on function private.deal_rest_names(jsonb) from public, anon, authenticated;

create or replace function private.deal_add(l public.app_leads, k text, how text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare cfg public.push_config; d jsonb := l.data; nm text; idn text; r text; rn text; amt numeric; aid bigint; to_p text[];
        rest numeric; what text; ttl text; bdy text;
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
  if k = 'agr' then
    amt := cfg.deal_agr;
  else
    rest := private.deal_rest(d);                       -- 0161: the card's products, without the deposit
    amt  := coalesce(nullif(rest, 0), cfg.deal_apt);
    what := private.deal_rest_names(d);
  end if;
  insert into public.deal_alerts(lead_id, kind, name, idn, phone, amount, vat, rep, rep_name, via)
  values (l.id, k, nm, left(idn, 20), left(coalesce(d->>'phone', ''), 40), amt, cfg.vat, r, left(rn, 80), how)
  on conflict (lead_id, kind) do nothing
  returning id into aid;
  if aid is null then return false; end if;
  to_p := case when k = 'apt' then cfg.deal_apt_to else cfg.deal_to end || case when cfg.deal_rep and r is not null and r not like 'x:%' then array[r] else '{}'::text[] end;
  if k = 'agr' then
    ttl := '🧾 נסגר ליווי: ' || nm;
    bdy := 'ת.ז ' || coalesce(nullif(idn, ''), 'חסרה בכרטיס') || ' · ' || private.deal_money(amt) || ' ₪ + מע"מ ('
           || private.deal_money(round(amt * (1 + cfg.vat), 2)) || ' ₪)' || case when rn <> '' then ' · ' || rn else '' end
           || ' · להפקת חשבונית';
  else
    ttl := '🧾 נסגרה עסקה: ' || nm || ' · לגבות יתרה';   -- Orel 29/11: the final status is named נסגרה עסקה
    bdy := 'יתרה לגבייה מול הלקוח: ' || private.deal_money(amt) || ' ₪ + מע"מ ('
           || private.deal_money(round(amt * (1 + cfg.vat), 2)) || ' ₪)'
           || case when coalesce(rest, 0) > 0 and what is not null then ' · ' || what
                   else ' · אין מוצרים בכרטיס, לבדוק את הסכום' end
           || ' · ת.ז ' || coalesce(nullif(idn, ''), 'חסרה בכרטיס')
           || case when rn <> '' then ' · ' || rn else '' end;
  end if;
  insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
  values ('deal', l.id, left(ttl, 120), left(bdy, 300), '/#client-' || l.id, to_p);
  perform private.push_fire();
  return true;
end $$;
revoke all on function private.deal_add(public.app_leads, text, text) from public, anon, authenticated;

-- Orel 2026-11-29: the contract alert goes to Or too (only this one; "נסגר ליווי" stays {orel,tohar})
alter table public.push_config add column if not exists deal_apt_to text[] not null default '{orel,tohar,or}';
update public.push_config set deal_apt_on = true where id = 1;

-- the bell list "עסקאות לחשבונית": whoever gets one of the two alerts may read it (adds Or)
create or replace function private.deal_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_admin() or private.my_personas() &&
         (select c.deal_to || c.deal_apt_to from public.push_config c where c.id = 1))
$$;

-- ---------------------------------------------------------------- (3) the closing counts
alter table public.fb_deal_facts add column if not exists app_bought_at timestamptz;

-- the sync never sends app_bought_at, so on every upsert NEW keeps the stored one: Fireberry's day wins, else ours
create or replace function private.deal_facts_app_day() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.bought_at is null and new.app_bought_at is not null then new.bought_at := new.app_bought_at; end if;
  return new;
end $$;
revoke all on function private.deal_facts_app_day() from public, anon, authenticated;
drop trigger if exists fb_deal_facts_app_day on public.fb_deal_facts;
create trigger fb_deal_facts_app_day before insert or update on public.fb_deal_facts
  for each row execute function private.deal_facts_app_day();

create or replace function private.deal_mark_app_day(p_lead text, p_on boolean, p_at timestamptz) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; did text;
begin
  if p_on then
    if exists (select 1 from public.fb_deal_facts d
                where (d.lead = p_lead or private.lead_alias(d.lead) = p_lead) and d.dtype in ('1', '2')
                  and coalesce(d.process, '') not in ('7', '12') and (d.bought_at is not null or d.app_bought_at is not null)) then
      return 0;                                         -- already counted (Fireberry purchase day, or marked before)
    end if;
    select d.deal_id into did from public.fb_deal_facts d
     where (d.lead = p_lead or private.lead_alias(d.lead) = p_lead) and d.dtype in ('1', '2')
       and coalesce(d.process, '') not in ('7', '12') and d.bought_at is null
     order by d.created_at desc nulls last limit 1;
    if did is null then return 0; end if;
    update public.fb_deal_facts set app_bought_at = coalesce(p_at, now()) where deal_id = did;
    get diagnostics n = row_count;
  else
    update public.fb_deal_facts d set bought_at = case when d.bought_at = d.app_bought_at then null else d.bought_at end,
                                      app_bought_at = null
     where (d.lead = p_lead or private.lead_alias(d.lead) = p_lead) and d.app_bought_at is not null;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;
revoke all on function private.deal_mark_app_day(text, boolean, timestamptz) from public, anon, authenticated;

create or replace function private.deal_on_app_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t timestamptz;
begin
  if coalesce(new.data->>'ss', '') = coalesce(old.data->>'ss', '') then return null; end if;
  if new.data->>'ss' = 'deal' then
    t := case when coalesce(new.data->>'ssAt', '') ~ '^\d{4}-\d\d-\d\dT' then (new.data->>'ssAt')::timestamptz end;
    if t is null or t > now() + interval '5 minutes' or t < now() - interval '3 days' then t := now(); end if;
    perform private.deal_mark_app_day(new.id, true, t);
  elsif old.data->>'ss' = 'deal' then
    perform private.deal_mark_app_day(new.id, false, null);
  end if;
  return null;
exception when others then
  raise warning 'deal_on_app_status: %', sqlerrm;        -- never block saving a client because of a count
  return null;
end $$;
revoke all on function private.deal_on_app_status() from public, anon, authenticated;
drop trigger if exists app_leads_deal_day on public.app_leads;
create trigger app_leads_deal_day after update of data on public.app_leads
  for each row execute function private.deal_on_app_status();

-- ---------------------------------------------------------------- today: the clients already marked חוזה נחתם this month
-- (יהודה רייזמן, 29/11): counted in this month + the alert to Tohar and Orel, once (deal_alerts is unique per client)
do $$
declare l public.app_leads; t timestamptz;
begin
  for l in select * from public.app_leads a
            where a.id = 'FB-90063319-A163-4D69-A2F3-AE17809BFC0A'   -- Orel 29/11: only Reizman (שירלי לא נחשבת)
              and a.data->>'ss' = 'deal' and coalesce(a.data->>'ssAt', '') ~ '^\d{4}-\d\d-\d\dT'
              and private.il_day((a.data->>'ssAt')::timestamptz) >= date_trunc('month', private.il_day(now()))::date loop
    t := (l.data->>'ssAt')::timestamptz;
    perform private.deal_mark_app_day(l.id, true, t);
    perform private.deal_add(l, 'apt', 'סטטוס במערכת');
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

-- בדיקה אחרי ההרצה (אמור להחזיר: apt_on=true, יהודה רייזמן 36230, יום רכישה 2026-11-29):
-- select (select deal_apt_on from public.push_config where id = 1) apt_on,
--        (select json_agg(json_build_object('name', name, 'amount', amount)) from public.deal_alerts where kind = 'apt') alerts,
--        (select json_agg(json_build_object('deal', deal_id, 'day', private.il_day(bought_at))) from public.fb_deal_facts where app_bought_at is not null) days;
