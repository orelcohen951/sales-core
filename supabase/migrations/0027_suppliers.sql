-- 2026-11-17: supplier board (Orel: "the most organized it can be"). Fireberry has no reliable "which supplier is this client at",
-- so it is kept here: a supplier directory, every hand-over of a client to a supplier, its stage, and a full stage history.
-- Who may change it: managers and Snir (the sees_finplan persona; every client parked at a supplier counts under him, Orel's rule).
-- Who may read it: the same, plus a seller/coordinator for their own clients. All access through the RPCs below (tables closed).
begin;

create table if not exists public.suppliers(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lawyer', 'mortgage', 'mortgage_complex', 'property', 'insurance', 'accountant', 'other')),
  name text not null check (length(btrim(name)) between 1 and 80),
  contact text check (contact is null or length(contact) <= 160),   -- contact people by name only (no phones / bank details here)
  note text check (note is null or length(note) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  unique (kind, name));

create table if not exists public.client_suppliers(
  id uuid primary key default gen_random_uuid(),
  lead text not null check (lead ~ '^[A-Za-z0-9-]{1,80}$'),
  supplier_id uuid not null references public.suppliers(id),
  stage text not null default 'sent' check (stage in ('sent', 'working', 'wait_client', 'wait_us', 'done', 'cancelled')),
  sent_at timestamptz not null default now(),     -- handed to the supplier: "days at the supplier" counts from here
  stage_at timestamptz not null default now(),    -- entered the current stage
  due_at date,                                    -- what the supplier promised, if anything
  note text check (note is null or length(note) <= 500),
  owner text not null default 'yossi',            -- who pushes the supplier (Snir by Orel's rule; a manager may set another persona)
  closed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid);
create index if not exists client_suppliers_lead on public.client_suppliers(lead);
create index if not exists client_suppliers_open on public.client_suppliers(supplier_id) where closed_at is null;

create table if not exists public.client_supplier_log(
  id bigserial primary key, cs_id uuid not null references public.client_suppliers(id),
  at timestamptz not null default now(), from_stage text, to_stage text not null, note text, by_user uuid, by_name text);
create index if not exists client_supplier_log_cs on public.client_supplier_log(cs_id, id);

do $$ declare t text; begin
  foreach t in array array['suppliers', 'client_suppliers', 'client_supplier_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.client_supplier_log_id_seq from public, anon, authenticated;
drop trigger if exists audit_suppliers on public.suppliers;
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function private.audit_write();
drop trigger if exists audit_client_suppliers on public.client_suppliers;
create trigger audit_client_suppliers after insert or update or delete on public.client_suppliers for each row execute function private.audit_write();

-- the suppliers from Orel's onboarding summary (2026-11-05); more are added from the screen
insert into public.suppliers(kind, name, contact, note) values
  ('lawyer', 'עו״ד שגיא ווין', null, null), ('lawyer', 'עו״ד ענבל קורן', null, null), ('lawyer', 'עו״ד שקד אלרז', null, null),
  ('lawyer', 'עו״ד משה ביטון', null, 'יד 1 בלבד'),
  ('mortgage', 'שורש משכנתאות', 'בר בן גיגי, נומי', null),
  ('mortgage_complex', 'קמינסקי', null, 'משכנתאות מורכבות'),
  ('property', 'כנרת ניהול נכסים', 'דורי, גבי, עדי', null),
  ('insurance', 'הראל מרציאנו', null, 'ביטוח משכנתא'),
  ('accountant', 'טובה', null, null), ('accountant', 'יניב קרן', null, null)
on conflict (kind, name) do nothing;

create or replace function private.sup_editor() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_manager() or (private.is_allowed() and private.sees_finplan()) $$;
revoke all on function private.sup_editor() from public, anon, authenticated;

-- may I see this client's supplier rows? editors: all; others: clients where I am the rep or the coordinator
create or replace function private.sup_sees(p_lead text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.sup_editor() or (private.is_allowed() and exists (
    select 1 from public.fb_lead_facts f where f.lead = p_lead and (f.rep = any(private.my_personas()) or f.coord = any(private.my_personas()))))
$$;
revoke all on function private.sup_sees(text) from public, anon, authenticated;

create or replace function private.my_name() returns text
language sql stable security definer set search_path = '' as $$ select coalesce((select full_name from public.profiles where id = auth.uid()), '') $$;
revoke all on function private.my_name() from public, anon, authenticated;

-- the whole board: suppliers + open hand-overs + those closed in the last 60 days, with the client's Fireberry process stage and rep
create or replace function public.sup_board() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('at', now(), 'edit', private.sup_editor(),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'name', s.name, 'contact', s.contact, 'note', s.note, 'active', s.active) order by s.kind, s.name)
      from public.suppliers s), '[]'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'lead', c.lead, 'name', coalesce(l.data->>'name', ''), 'sup', c.supplier_id, 'stage', c.stage,
        'sent', c.sent_at, 'stageAt', c.stage_at, 'due', c.due_at, 'note', c.note, 'owner', c.owner, 'closed', c.closed_at,
        'rep', f.rep, 'process', f.process, 'by', (select g.by_name from public.client_supplier_log g where g.cs_id = c.id order by g.id desc limit 1),
        'log', (select jsonb_agg(jsonb_build_array(g.at, g.from_stage, g.to_stage, g.note, g.by_name) order by g.id) from public.client_supplier_log g where g.cs_id = c.id))
        order by c.sent_at)
      from public.client_suppliers c left join public.fb_lead_facts f on f.lead = c.lead left join public.app_leads l on l.id = c.lead
      where (c.closed_at is null or c.closed_at > now() - interval '60 days') and private.sup_sees(c.lead)), '[]'));
end $$;
revoke all on function public.sup_board() from public, anon;
grant execute on function public.sup_board() to authenticated;

-- clients an editor can hand over: every client with a Fireberry process status, or a support agreement (signed), newest first
create or replace function public.sup_clients(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := btrim(coalesce(p_q, ''));
begin
  if not private.sup_editor() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(q) > 60 then raise exception 'query'; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', f.lead, 'name', coalesce(l.data->>'name', ''), 'process', f.process, 'rep', f.rep, 'status', f.status) x
    from public.fb_lead_facts f left join public.app_leads l on l.id = f.lead
    where (f.process is not null or f.status in ('51', '53'))
      and (q = '' or coalesce(l.data->>'name', '') ilike '%' || replace(replace(q, '%', ''), '_', '') || '%')
    order by f.process is null, coalesce(f.start_at, f.modified_at) desc nulls last limit 40) q), '[]');
end $$;
revoke all on function public.sup_clients(text) from public, anon;
grant execute on function public.sup_clients(text) to authenticated;

create or replace function public.sup_save_supplier(p_id uuid, p_kind text, p_name text, p_contact text, p_note text, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if not private.sup_editor() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.suppliers(kind, name, contact, note, created_by) values (p_kind, btrim(p_name), nullif(btrim(coalesce(p_contact, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), auth.uid()) returning id into rid;
  else
    update public.suppliers set kind = p_kind, name = btrim(p_name), contact = nullif(btrim(coalesce(p_contact, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''),
      active = coalesce(p_active, true) where id = p_id returning id into rid;
    if rid is null then raise exception 'not found'; end if;
  end if;
  return rid;
end $$;
revoke all on function public.sup_save_supplier(uuid, text, text, text, text, boolean) from public, anon;
grant execute on function public.sup_save_supplier(uuid, text, text, text, text, boolean) to authenticated;

-- hand a client over to a supplier (p_sent = the real hand-over date when it happened before today)
create or replace function public.sup_assign(p_lead text, p_supplier uuid, p_sent date, p_due date, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid; t timestamptz;
begin
  if not private.sup_editor() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.fb_lead_facts where lead = p_lead) then raise exception 'unknown client'; end if;
  if not exists (select 1 from public.suppliers where id = p_supplier and active) then raise exception 'unknown supplier'; end if;
  if exists (select 1 from public.client_suppliers where lead = p_lead and supplier_id = p_supplier and closed_at is null) then raise exception 'already open'; end if;
  if p_sent is not null and (p_sent > private.il_day(now()) or p_sent < private.il_day(now()) - 730) then raise exception 'date'; end if;
  t := case when p_sent is null or p_sent = private.il_day(now()) then now() else (p_sent::timestamp + interval '12 hours') at time zone 'Asia/Jerusalem' end;
  insert into public.client_suppliers(lead, supplier_id, sent_at, stage_at, due_at, note, created_by, updated_by)
  values (p_lead, p_supplier, t, t, p_due, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), auth.uid()) returning id into rid;
  insert into public.client_supplier_log(cs_id, at, from_stage, to_stage, note, by_user, by_name) values (rid, t, null, 'sent', nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), private.my_name());
  return rid;
end $$;
revoke all on function public.sup_assign(text, uuid, date, date, text) from public, anon;
grant execute on function public.sup_assign(text, uuid, date, date, text) to authenticated;

-- move a hand-over to another stage (done / cancelled close it), and/or change its promised date or note. Every move is logged.
create or replace function public.sup_set(p_id uuid, p_stage text, p_due date, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.client_suppliers;
begin
  if not private.sup_editor() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.client_suppliers where id = p_id for update;
  if not found then raise exception 'not found'; end if;
  if r.closed_at is not null and p_stage not in ('done', 'cancelled') then
    update public.client_suppliers set closed_at = null where id = p_id;   -- reopened
  end if;
  update public.client_suppliers set stage = p_stage, stage_at = case when p_stage <> r.stage then now() else r.stage_at end,
    due_at = p_due, note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now(), updated_by = auth.uid(),
    closed_at = case when p_stage in ('done', 'cancelled') then coalesce(r.closed_at, now()) else null end
  where id = p_id;
  if p_stage <> r.stage or coalesce(nullif(btrim(coalesce(p_note, '')), ''), '') <> coalesce(r.note, '') then
    insert into public.client_supplier_log(cs_id, from_stage, to_stage, note, by_user, by_name)
    values (p_id, r.stage, p_stage, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), private.my_name());
  end if;
end $$;
revoke all on function public.sup_set(uuid, text, date, text) from public, anon;
grant execute on function public.sup_set(uuid, text, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;
