-- 0029 (Orel 2026-11-18): WhatsApp log in the client card, fed by Bulldog (the company's WhatsApp tool, one number today).
-- Bulldog -> Edge Function wa-bulldog (?k= key, like voicenter-cdr) -> wa_ingest. Read-only towards Bulldog for now:
-- sending from the dashboard waits for Bulldog's send API (the card offers "open in WhatsApp" meanwhile).
-- Orel's decision 2026-11-18: a NEW number that writes to the Bulldog number becomes a lead HERE ONLY (not in Fireberry),
-- source "wa", after checking the phone against every lead (incl. the Fireberry mirror). Coordinator by default: wa_config.
-- A Fireberry lead that arrives later with the same phone marks the WhatsApp lead as a duplicate (waDupOf), nothing deleted.
begin;

create table if not exists public.wa_config(
  id            int primary key default 1 check (id = 1),
  create_leads  boolean not null default true,     -- new number -> new lead (Orel 2026-11-18)
  default_coord text default 'shiran',              -- Tamara's persona; null = unassigned (managers only see it)
  lines         jsonb not null default '{}'         -- {"<our number digits>": "<label>"}
);
insert into public.wa_config(id) values (1) on conflict do nothing;
alter table public.wa_config enable row level security;
alter table public.wa_config force row level security;
revoke all on public.wa_config from public, anon, authenticated;

create table if not exists public.wa_messages(
  msg_id       text primary key check (length(msg_id) between 1 and 200),
  at           timestamptz not null,
  direction    text not null check (direction in ('in', 'out')),
  client_phone text not null,                       -- private.vc_phone() form (no 0 / 972)
  line         text not null default '',            -- our number (digits)
  body         text not null default '' check (length(body) <= 8000),
  kind         text not null default 'text',        -- text / image / document / audio / video / other
  media_url    text not null default '',
  client_name  text not null default '',
  agent        text not null default '',            -- who sent it in Bulldog (name as Bulldog gives it)
  status       text not null default '',            -- sent / delivered / read (outgoing)
  lead_id      text,                                -- lead it created or matched first (the card reads by phone)
  created_at   timestamptz not null default now()
);
create index if not exists wa_messages_phone on public.wa_messages(client_phone, at desc);
alter table public.wa_messages enable row level security;
alter table public.wa_messages force row level security;
revoke all on public.wa_messages from public, anon, authenticated;

-- the URL key Bulldog calls with (vault, shown once in the SQL editor below)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'wa_hook_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'wa_hook_key', 'wa-bulldog URL key');
  end if;
end $$;
create or replace function public.wa_check_hook(k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(k) = 48 and k = (select decrypted_secret from vault.decrypted_secrets where name = 'wa_hook_key'), false)
$$;
revoke all on function public.wa_check_hook(text) from public, anon, authenticated;
grant execute on function public.wa_check_hook(text) to service_role;

-- store messages (dedupe on Bulldog's message id: retries are harmless); new number -> new lead
create or replace function public.wa_ingest(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; ph text; lid text; cfg public.wa_config; ins int := 0; upd int := 0; made int := 0; skip int := 0; nm text; t timestamptz;
begin
  select * into cfg from public.wa_config where id = 1;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    ph := private.vc_phone(r->>'phone');
    if ph is null or coalesce(r->>'msg_id', '') = '' or (r->>'direction') not in ('in', 'out') then skip := skip + 1; continue; end if;
    t := coalesce((r->>'at')::timestamptz, now());
    if exists (select 1 from public.wa_messages m where m.msg_id = r->>'msg_id') then
      update public.wa_messages m set status = coalesce(nullif(r->>'status', ''), m.status),
             body = case when m.body = '' then coalesce(r->>'body', '') else m.body end
       where m.msg_id = r->>'msg_id';
      upd := upd + 1; continue;
    end if;
    select l.id into lid from public.app_leads l where private.vc_phone(l.data->>'phone') = ph order by l.updated_at desc limit 1;
    if lid is null and r->>'direction' = 'in' and cfg.create_leads then
      lid := 'WA-' || ph;
      nm := nullif(btrim(left(coalesce(r->>'name', ''), 80)), '');
      insert into public.app_leads(id, data) values (lid, jsonb_build_object(
        'id', lid, 'name', coalesce(nm, 'ליד מווטסאפ'), 'phone', '0' || ph, 'email', '', 'source', 'wa', 'stage', 'new',
        'budget', 0, 'goal', 'פנה בווטסאפ: ' || left(coalesce(r->>'body', ''), 200),
        'rep', null, 'coord', cfg.default_coord, 'created', 0, 'touch', 0,
        'next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'ליד חדש מווטסאפ: לחזור אליו עכשיו'),
        'done', false, 'notes', '[]'::jsonb, 'tasks', '[]'::jsonb, 'attended', null, 'status', 'none',
        '_ts', (extract(epoch from now()) * 1000)::bigint, 'wa', jsonb_build_object('firstAt', t)))
      on conflict (id) do nothing;
      made := made + 1;
    end if;
    insert into public.wa_messages(msg_id, at, direction, client_phone, line, body, kind, media_url, client_name, agent, status, lead_id)
    values (r->>'msg_id', t, r->>'direction', ph, coalesce(r->>'line', ''), left(coalesce(r->>'body', ''), 8000),
            coalesce(nullif(r->>'kind', ''), 'text'),
            case when coalesce(r->>'media_url', '') ~ '^https://' then left(r->>'media_url', 1000) else '' end,
            left(coalesce(r->>'name', ''), 120), left(coalesce(r->>'agent', ''), 120), left(coalesce(r->>'status', ''), 20), lid);
    ins := ins + 1;
  end loop;
  return jsonb_build_object('inserted', ins, 'updated', upd, 'leads', made, 'skipped', skip);
end $$;
revoke all on function public.wa_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.wa_ingest(jsonb) to service_role;

-- the client card's WhatsApp tab: same visibility as the lead itself; messages matched by the lead's phone
create or replace function public.lead_wa(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ph text; res jsonb; ln jsonb := coalesce((select c.lines from public.wa_config c where c.id = 1), '{}');
begin
  select private.vc_phone(l.data->>'phone') into ph from public.app_leads l
   where l.id = p_id and private.can_see_lead(l.rep, l.coord, l.data);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if ph is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', m.at, 'dir', m.direction, 'body', m.body, 'kind', m.kind, 'media', m.media_url,
                                               'agent', m.agent, 'status', m.status, 'line', m.line, 'lineName', coalesce(ln->>m.line, ''))
                            order by m.at), '[]') into res
  from (select * from public.wa_messages m where m.client_phone = ph order by m.at desc limit 300) m;
  return res;
end $$;
revoke all on function public.lead_wa(text) from public, anon;
grant execute on function public.lead_wa(text) to authenticated;

-- a Fireberry lead with the same phone arrives after the WhatsApp lead: mark the WhatsApp lead (nothing deleted)
create or replace function private.wa_mark_dup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ph text := private.vc_phone(new.data->>'phone');
begin
  if ph is not null then
    update public.app_leads w set data = w.data || jsonb_build_object('waDupOf', new.id)
     where w.id = 'WA-' || ph and not (w.data ? 'waDupOf');
  end if;
  return new;
end $$;
drop trigger if exists app_leads_wa_dup on public.app_leads;
create trigger app_leads_wa_dup after insert on public.app_leads
  for each row when (new.id like 'FB-%') execute function private.wa_mark_dup();

notify pgrst, 'reload schema';
commit;

-- the address to paste into Bulldog's webhook field (shown only to whoever runs this in the SQL editor)
select 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/wa-bulldog?k=' || decrypted_secret as bulldog_webhook_url
from vault.decrypted_secrets where name = 'wa_hook_key';
