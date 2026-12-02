-- 0100 (Orel 2026-11-24): "דשבורד מארק" + "נכסים יד 2". Mark (field, second-hand deals + tours, Haifa & Krayot) and Snir
-- (financial planner) work on ONE shared board:
--   y2_props    properties Mark finds (broker / private seller): details, sale reason + owner deadline, written price quote
--               with pros / cons, area info (anchors, schools, roads, potential), CMA summary (AI from the uploaded documents),
--               negotiation template + drafts, pinui-binui. "Match within 14 days" counts from created_at.
--   y2_docs     the documents Mark uploads per property (private storage bucket 'y2-docs')
--   y2_clients  the client files Snir hands to Mark (an ABBREVIATED, read-only view of the client: Mark never reads app_leads)
--               + the match criteria: deal type, budget, area, max negative monthly cash flow, the client's character
--   y2_matches  property x client: suggested -> sent -> tour -> nego -> won / rejected
--   y2_tasks    Mark's tasks (with a postpone counter: the screen answers a postpone with a friendly joke)
--   y2_log      activity feed for both of them
--   y2_cfg      Mark's monthly targets, the match window (14 days) and the joke lines (managers edit)
-- Who: managers, the office manager, Snir (persona yossi) and Mark (persona 'mark', new app role 'field'). All tables are closed;
-- everything goes through the RPCs below (security definer). Fireberry is never read or written here.
begin;

-- ---------------------------------------------------------------- Mark's persona (no login yet: Orel decides when)
alter table public.app_personas drop constraint if exists app_personas_app_role_check;
alter table public.app_personas add constraint app_personas_app_role_check check (app_role in ('manager','seller','coord','office','field'));
insert into public.app_personas(id, app_role, sees_finplan) values ('mark', 'field', false) on conflict (id) do nothing;

create or replace function private.y2_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.sees_all() or private.my_personas() && array['yossi', 'mark'])
$$;
-- may hand a client to Mark / change the client's criteria (Snir + managers + office), not Mark himself
create or replace function private.y2_can_share() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.sees_all() or private.my_personas() && array['yossi'])
$$;
create or replace function private.y2_who() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()), 'משתמש')
$$;
revoke all on function private.y2_can(), private.y2_can_share(), private.y2_who() from public, anon;
grant execute on function private.y2_can(), private.y2_can_share(), private.y2_who() to authenticated;

-- ---------------------------------------------------------------- tables
create table if not exists public.y2_props(
  id uuid primary key default gen_random_uuid(),
  status text not null default 'new' check (status in ('new', 'docs', 'ready', 'tour', 'nego', 'draft', 'signed', 'dropped')),
  title text check (title is null or length(title) <= 120),
  city text check (city is null or length(city) <= 60),
  hood text check (hood is null or length(hood) <= 80),
  street text check (street is null or length(street) <= 120),
  rooms numeric(3, 1) check (rooms is null or rooms between 0 and 20),
  sqm int check (sqm is null or sqm between 0 and 2000),
  floor text check (floor is null or length(floor) <= 30),
  price bigint check (price is null or price between 0 and 100000000),
  rent int check (rent is null or rent between 0 and 200000),
  kind text not null default 'regular' check (kind in ('regular', 'reno', 'pb', 'div', 'other')),
  source text check (source is null or source in ('broker', 'private', 'other')),
  contact text check (contact is null or length(contact) <= 200),
  sale_reason text check (sale_reason is null or length(sale_reason) <= 500),
  owner_deadline date,
  pros text check (pros is null or length(pros) <= 3000),
  cons text check (cons is null or length(cons) <= 3000),
  quote text check (quote is null or length(quote) <= 6000),
  pinui text check (pinui is null or length(pinui) <= 300),
  note text check (note is null or length(note) <= 2000),
  area jsonb not null default '{}' check (jsonb_typeof(area) = 'object' and pg_column_size(area) < 60000),
  cma jsonb check (cma is null or (jsonb_typeof(cma) = 'object' and pg_column_size(cma) < 120000)),
  nego jsonb not null default '{}' check (jsonb_typeof(nego) = 'object' and pg_column_size(nego) < 120000),
  tour jsonb not null default '{}' check (jsonb_typeof(tour) = 'object' and pg_column_size(tour) < 30000),
  created_at timestamptz not null default now(), created_by uuid default auth.uid(), by_name text,
  status_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.y2_docs(
  id uuid primary key default gen_random_uuid(),
  prop_id uuid not null references public.y2_props(id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  mime text check (mime is null or length(mime) <= 100),
  size int check (size is null or size between 0 and 26214400),
  path text not null check (path ~ '^[0-9a-f-]{36}/[0-9a-z_-]{6,40}\.[a-z0-9]{1,6}$'),
  at timestamptz not null default now(), by_name text);
create index if not exists y2_docs_prop on public.y2_docs(prop_id);

create table if not exists public.y2_clients(
  lead text primary key check (lead ~ '^[A-Za-z0-9_.-]{1,80}$'),
  status text not null default 'wait_match' check (status in ('wait_match', 'matched', 'tour', 'nego', 'no_match', 'closed', 'dropped')),
  kinds text[] not null default '{}',
  budget bigint check (budget is null or budget between 0 and 100000000),
  equity bigint check (equity is null or equity between 0 and 100000000),
  area text check (area is null or length(area) <= 200),
  max_neg int check (max_neg is null or max_neg between 0 and 100000),   -- max negative monthly cash flow (₪)
  rooms_min numeric(3, 1),
  character text check (character is null or length(character) <= 1500),
  note text check (note is null or length(note) <= 1500),
  wa_link text check (wa_link is null or wa_link ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]{10,40}$'),
  shared_at timestamptz not null default now(), shared_by text,
  status_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.y2_matches(
  id uuid primary key default gen_random_uuid(),
  prop_id uuid not null references public.y2_props(id) on delete cascade,
  lead text not null references public.y2_clients(lead) on delete cascade,
  status text not null default 'suggested' check (status in ('suggested', 'sent', 'tour', 'nego', 'won', 'rejected')),
  score int check (score is null or score between 0 and 100),
  tour_at timestamptz,
  note text check (note is null or length(note) <= 1000),
  debrief jsonb check (debrief is null or (jsonb_typeof(debrief) = 'object' and pg_column_size(debrief) < 8000)),   -- Mark's answer to "how was the tour"
  created_at timestamptz not null default now(), by_name text,
  status_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (prop_id, lead));
create index if not exists y2_matches_lead on public.y2_matches(lead);

create table if not exists public.y2_tasks(
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  due timestamptz not null,
  owner text not null default 'mark' check (owner in ('mark', 'yossi')),
  lead text references public.y2_clients(lead) on delete set null,
  prop_id uuid references public.y2_props(id) on delete set null,
  postponed int not null default 0,
  done_at timestamptz,
  created_at timestamptz not null default now(), by_name text);
create index if not exists y2_tasks_open on public.y2_tasks(owner, due) where done_at is null;

create table if not exists public.y2_log(
  id bigserial primary key, at timestamptz not null default now(),
  kind text not null, ref text, text text not null, by_name text);
create index if not exists y2_log_at on public.y2_log(at desc);

create table if not exists public.y2_cfg(
  id int primary key default 1 check (id = 1),
  match_days int not null default 14 check (match_days between 1 and 90),
  targets jsonb not null default '{}' check (jsonb_typeof(targets) = 'object'),   -- {"tours":n,"sent":n,"deals":n} per month
  jokes jsonb not null default '[]' check (jsonb_typeof(jokes) = 'array'),
  updated_at timestamptz not null default now());
insert into public.y2_cfg(id, jokes) values (1, '["שוב דחית? יא שמן, הדירה לא תחכה לך 😄","עוד דחייה ואני מספר לשניר 👀","המוכר כבר סגר עם מישהו אחר... סתם. אבל קום תעשה את זה 🏃","דחייה שלישית? אתה בדרך לתואר מלך הדחיות 👑","מארק, גם הקריות לא נבנו ביום אחד, אבל לפחות התחילו 😅"]')
on conflict (id) do nothing;

do $$ declare t text; begin
  foreach t in array array['y2_props', 'y2_docs', 'y2_clients', 'y2_matches', 'y2_tasks', 'y2_log', 'y2_cfg'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.y2_log_id_seq from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['y2_props', 'y2_clients', 'y2_matches', 'y2_tasks', 'y2_cfg'] loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function private.audit_write()', t);
  end loop;
end $$;

create or replace function private.y2_note(p_kind text, p_ref text, p_text text) returns void
language sql security definer set search_path = '' as $$
  insert into public.y2_log(kind, ref, text, by_name) values (p_kind, p_ref, left(p_text, 400), private.y2_who())
$$;
revoke all on function private.y2_note(text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- private storage bucket for the property documents
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('y2-docs', 'y2-docs', false, 26214400, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/plain', 'text/csv'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.y2_doc_path_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.y2_can() and p_name ~ '^[0-9a-f-]{36}/[0-9a-z_-]{6,40}\.[a-z0-9]{1,6}$'
     and exists (select 1 from public.y2_props p where p.id::text = split_part(p_name, '/', 1))
$$;
revoke all on function private.y2_doc_path_ok(text) from public, anon;
grant execute on function private.y2_doc_path_ok(text) to authenticated;
drop policy if exists y2_docs_upload on storage.objects;
create policy y2_docs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'y2-docs' and private.y2_doc_path_ok(name));
drop policy if exists y2_docs_read on storage.objects;
create policy y2_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'y2-docs' and private.y2_doc_path_ok(name));
drop policy if exists y2_docs_delete on storage.objects;
create policy y2_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'y2-docs' and private.y2_doc_path_ok(name));

-- ---------------------------------------------------------------- read: the whole board in one call
create or replace function public.y2_board() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare out jsonb;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'now', now(),
    'edit', true,
    'share', private.y2_can_share(),
    'mgr', private.is_manager(),
    'cfg', (select to_jsonb(c) - 'id' from public.y2_cfg c where c.id = 1),
    'props', coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' || jsonb_build_object('docs',
        coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'mime', d.mime, 'size', d.size, 'path', d.path, 'at', d.at, 'by', d.by_name) order by d.at)
                  from public.y2_docs d where d.prop_id = p.id), '[]'::jsonb)) order by p.created_at desc)
      from public.y2_props p where p.status <> 'dropped' or p.status_at > now() - interval '60 days'), '[]'::jsonb),
    -- the abbreviated client file: only what Mark needs for matching and the tour, never income, notes or documents
    'clients', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'name', l.data ->> 'name', 'phone', l.data ->> 'phone', 'rep', l.rep,
        'qEquity', l.data -> 'q' -> 'a' -> 'equity', 'qBudget', l.data -> 'q' -> 'a' -> 'budget', 'qCls', l.data -> 'q' -> 'a' -> 'cls',
        'qHorizon', l.data -> 'q' -> 'a' ->> 'horizon', 'qYield', l.data -> 'q' -> 'a' ->> 'yieldT', 'qCond', l.data -> 'q' -> 'a' ->> 'cond',
        'goal', l.data -> 'fp' -> 'w' ->> '0', 'trk', l.data -> 'ftrk' -> 'st', 'trkT', l.data -> 'ftrk' -> 't') order by c.shared_at)
      from public.y2_clients c left join public.app_leads l on l.id = c.lead
      where c.status not in ('closed', 'dropped') or c.status_at > now() - interval '60 days'), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from public.y2_matches m), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.due) from public.y2_tasks t
      where t.done_at is null or t.done_at > now() - interval '45 days'), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(to_jsonb(g) order by g.id desc) from (select * from public.y2_log order by id desc limit 80) g), '[]'::jsonb),
    'msgs', coalesce((select jsonb_agg(to_jsonb(g) order by g.id) from (select * from public.y2_log where kind = 'msg' and at > now() - interval '120 days' order by id desc limit 400) g), '[]'::jsonb)
  ) into out;
  return out;
end $$;

-- Snir / a manager: clients that could be handed to Mark (searched by name, visible to the caller by the normal lead rules)
create or replace function public.y2_find_clients(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.y2_can_share() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_q, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.data ->> 'name', 'phone', l.data ->> 'phone', 'shared', exists (select 1 from public.y2_clients c where c.lead = l.id)))
    from (select * from public.app_leads l where l.data ->> 'name' ilike '%' || btrim(p_q) || '%' and private.can_see_lead(l.rep, l.coord, l.data) limit 15) l), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- writes
create or replace function public.y2_prop_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; is_new boolean; old_status text;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'bad'; end if;
  v_id := nullif(p ->> 'id', '')::uuid;
  is_new := v_id is null or not exists (select 1 from public.y2_props where id = v_id);
  if is_new then
    insert into public.y2_props(by_name) values (private.y2_who()) returning id into v_id;
  end if;
  select status into old_status from public.y2_props where id = v_id;
  update public.y2_props set
    title = case when p ? 'title' then nullif(btrim(p ->> 'title'), '') else title end,
    city = case when p ? 'city' then nullif(btrim(p ->> 'city'), '') else city end,
    hood = case when p ? 'hood' then nullif(btrim(p ->> 'hood'), '') else hood end,
    street = case when p ? 'street' then nullif(btrim(p ->> 'street'), '') else street end,
    rooms = case when p ? 'rooms' then nullif(p ->> 'rooms', '')::numeric else rooms end,
    sqm = case when p ? 'sqm' then nullif(p ->> 'sqm', '')::int else sqm end,
    floor = case when p ? 'floor' then nullif(btrim(p ->> 'floor'), '') else floor end,
    price = case when p ? 'price' then nullif(p ->> 'price', '')::bigint else price end,
    rent = case when p ? 'rent' then nullif(p ->> 'rent', '')::int else rent end,
    kind = case when p ? 'kind' then coalesce(nullif(p ->> 'kind', ''), 'regular') else kind end,
    source = case when p ? 'source' then nullif(p ->> 'source', '') else source end,
    contact = case when p ? 'contact' then nullif(btrim(p ->> 'contact'), '') else contact end,
    sale_reason = case when p ? 'sale_reason' then nullif(btrim(p ->> 'sale_reason'), '') else sale_reason end,
    owner_deadline = case when p ? 'owner_deadline' then nullif(p ->> 'owner_deadline', '')::date else owner_deadline end,
    pros = case when p ? 'pros' then nullif(btrim(p ->> 'pros'), '') else pros end,
    cons = case when p ? 'cons' then nullif(btrim(p ->> 'cons'), '') else cons end,
    quote = case when p ? 'quote' then nullif(btrim(p ->> 'quote'), '') else quote end,
    pinui = case when p ? 'pinui' then nullif(btrim(p ->> 'pinui'), '') else pinui end,
    note = case when p ? 'note' then nullif(btrim(p ->> 'note'), '') else note end,
    area = case when p ? 'area' and jsonb_typeof(p -> 'area') = 'object' then p -> 'area' else area end,
    cma = case when p ? 'cma' then (case when jsonb_typeof(p -> 'cma') = 'object' then p -> 'cma' else null end) else cma end,
    nego = case when p ? 'nego' and jsonb_typeof(p -> 'nego') = 'object' then p -> 'nego' else nego end,
    tour = case when p ? 'tour' and jsonb_typeof(p -> 'tour') = 'object' then p -> 'tour' else tour end,
    status = case when p ? 'status' then p ->> 'status' else status end,
    status_at = case when p ? 'status' and p ->> 'status' is distinct from status then now() else status_at end,
    updated_at = now()
  where id = v_id;
  if is_new then perform private.y2_note('prop', v_id::text, 'נכס חדש: ' || coalesce(p ->> 'title', p ->> 'street', ''));
  elsif p ? 'status' and p ->> 'status' is distinct from old_status then perform private.y2_note('prop', v_id::text, 'סטטוס נכס: ' || (p ->> 'status'));
  end if;
  return v_id;
end $$;

create or replace function public.y2_doc_add(p_prop uuid, p_name text, p_mime text, p_size int, p_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if split_part(p_path, '/', 1) <> p_prop::text then raise exception 'bad path'; end if;
  insert into public.y2_docs(prop_id, name, mime, size, path, by_name) values (p_prop, left(btrim(p_name), 160), p_mime, p_size, p_path, private.y2_who()) returning id into v;
  perform private.y2_note('doc', p_prop::text, 'מסמך הועלה: ' || left(p_name, 120));
  return v;
end $$;

create or replace function public.y2_doc_del(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.y2_docs where id = p_id returning path into v;
  return v;   -- the browser removes the file itself (storage delete policy)
end $$;

create or replace function public.y2_client_save(p_lead text, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare is_new boolean; old_status text; nm text;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  is_new := not exists (select 1 from public.y2_clients where lead = p_lead);
  -- handing a client to Mark and changing the client's criteria: Snir / managers. Mark updates the status, group link and his note.
  if (is_new or p ?| array['kinds', 'budget', 'equity', 'area', 'max_neg', 'rooms_min', 'character']) and not private.y2_can_share() then
    raise exception 'forbidden' using errcode = '42501'; end if;
  if is_new then
    if not exists (select 1 from public.app_leads l where l.id = p_lead) then raise exception 'no such client'; end if;
    insert into public.y2_clients(lead, shared_by) values (p_lead, private.y2_who());
  end if;
  select status into old_status from public.y2_clients where lead = p_lead;
  update public.y2_clients set
    kinds = case when p ? 'kinds' and jsonb_typeof(p -> 'kinds') = 'array' then array(select jsonb_array_elements_text(p -> 'kinds')) else kinds end,
    budget = case when p ? 'budget' then nullif(p ->> 'budget', '')::bigint else budget end,
    equity = case when p ? 'equity' then nullif(p ->> 'equity', '')::bigint else equity end,
    area = case when p ? 'area' then nullif(btrim(p ->> 'area'), '') else area end,
    max_neg = case when p ? 'max_neg' then nullif(p ->> 'max_neg', '')::int else max_neg end,
    rooms_min = case when p ? 'rooms_min' then nullif(p ->> 'rooms_min', '')::numeric else rooms_min end,
    character = case when p ? 'character' then nullif(btrim(p ->> 'character'), '') else character end,
    note = case when p ? 'note' then nullif(btrim(p ->> 'note'), '') else note end,
    wa_link = case when p ? 'wa_link' then nullif(btrim(p ->> 'wa_link'), '') else wa_link end,
    status = case when p ? 'status' then p ->> 'status' else status end,
    status_at = case when p ? 'status' and p ->> 'status' is distinct from status then now() else status_at end,
    updated_at = now()
  where lead = p_lead;
  select l.data ->> 'name' into nm from public.app_leads l where l.id = p_lead;
  if is_new then perform private.y2_note('client', p_lead, 'תיק לקוח הועבר למארק: ' || coalesce(nm, p_lead));
  elsif p ? 'status' and p ->> 'status' is distinct from old_status then perform private.y2_note('client', p_lead, coalesce(nm, p_lead) || ' · ' || (p ->> 'status'));
  end if;
end $$;

create or replace function public.y2_match_save(p_prop uuid, p_lead text, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; old_status text; nm text; pt text;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.y2_matches(prop_id, lead, by_name) values (p_prop, p_lead, private.y2_who())
    on conflict (prop_id, lead) do nothing;
  select id, status into v, old_status from public.y2_matches where prop_id = p_prop and lead = p_lead;
  update public.y2_matches set
    status = case when p ? 'status' then p ->> 'status' else status end,
    status_at = case when p ? 'status' and p ->> 'status' is distinct from status then now() else status_at end,
    score = case when p ? 'score' then nullif(p ->> 'score', '')::int else score end,
    tour_at = case when p ? 'tour_at' then nullif(p ->> 'tour_at', '')::timestamptz else tour_at end,
    note = case when p ? 'note' then nullif(btrim(p ->> 'note'), '') else note end,
    debrief = case when p ? 'debrief' and jsonb_typeof(p -> 'debrief') = 'object' then p -> 'debrief' else debrief end,
    updated_at = now()
  where id = v;
  if p ? 'status' and p ->> 'status' is distinct from old_status then
    select l.data ->> 'name' into nm from public.app_leads l where l.id = p_lead;
    select coalesce(title, street, city, 'נכס') into pt from public.y2_props where id = p_prop;
    perform private.y2_note('match', v::text, coalesce(nm, p_lead) || ' ↔ ' || coalesce(pt, '') || ' · ' || (p ->> 'status'));
  end if;
  return v;
end $$;

create or replace function public.y2_task_save(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  v := nullif(p ->> 'id', '')::uuid;
  if v is null then
    insert into public.y2_tasks(title, due, owner, lead, prop_id, by_name)
    values (btrim(p ->> 'title'), (p ->> 'due')::timestamptz, coalesce(nullif(p ->> 'owner', ''), 'mark'), nullif(p ->> 'lead', ''), nullif(p ->> 'prop_id', '')::uuid, private.y2_who())
    returning id into v;
  else
    update public.y2_tasks set title = coalesce(nullif(btrim(p ->> 'title'), ''), title) where id = v;
  end if;
  return v;
end $$;

create or replace function public.y2_task_done(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.y2_tasks set done_at = case when p_done then now() else null end where id = p_id;
end $$;

-- postpone: moves the due time and counts it (the screen answers with a joke; 3+ postpones show on the manager's view)
create or replace function public.y2_task_postpone(p_id uuid, p_due timestamptz) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_due is null or p_due < now() - interval '1 hour' then raise exception 'date'; end if;
  update public.y2_tasks set due = p_due, postponed = postponed + 1 where id = p_id and done_at is null returning postponed into n;
  return coalesce(n, 0);
end $$;

-- a short message between Snir and Mark about one client (shows on the client's page and as an alert to the other one)
create or replace function public.y2_msg(p_lead text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_text, ''))) = 0 then raise exception 'empty'; end if;
  if not exists (select 1 from public.y2_clients where lead = p_lead) then raise exception 'no such client'; end if;
  insert into public.y2_log(kind, ref, text, by_name) values ('msg', p_lead, left(btrim(p_text), 400), private.y2_who());
end $$;

create or replace function public.y2_cfg_set(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.y2_cfg set
    match_days = coalesce(nullif(p ->> 'match_days', '')::int, match_days),
    targets = case when jsonb_typeof(p -> 'targets') = 'object' then p -> 'targets' else targets end,
    jokes = case when jsonb_typeof(p -> 'jokes') = 'array' then p -> 'jokes' else jokes end,
    updated_at = now()
  where id = 1;
end $$;

-- the AI CMA function checks the caller with this (2FA + one of the people on the board)
create or replace function public.y2_ai_ok() returns boolean
language sql stable security definer set search_path = '' as $$ select private.y2_can() $$;

do $$ declare f text; begin
  foreach f in array array['y2_board()', 'y2_find_clients(text)', 'y2_prop_save(jsonb)', 'y2_doc_add(uuid, text, text, int, text)', 'y2_doc_del(uuid)',
    'y2_client_save(text, jsonb)', 'y2_match_save(uuid, text, jsonb)', 'y2_task_save(jsonb)', 'y2_task_done(uuid, boolean)',
    'y2_task_postpone(uuid, timestamptz)', 'y2_msg(text, text)', 'y2_cfg_set(jsonb)', 'y2_ai_ok()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
