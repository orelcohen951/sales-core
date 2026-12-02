-- 0132 (Orel 2026-11-26, "גאנט שיווק" upgrades 1, 3, 4, 6: "כן תעשה את הכל מהכל")
-- Connects Tohar's base44 marketing Gantt (app 6accb1049356e6f80e6cb86b, secret BASE44_API_KEY) to the system, without
-- changing the app itself. Fn b44:
--   from the screen (managers + office): read the Gantt's tasks (content -> leads on the screen = upgrade 4)
--   every 15 minutes (pg_cron, secret 'b44_cron_secret'):
--     1. a signed agreement (es_requests, PowerDoc) -> ONE new task in the Gantt "העלאת חתימה | סטורי + קבוצות", next day 10:00,
--        for Tohar, status planned, with "[לוודא אישור לקוח]" (no client name is published without his OK)
--     3. 08:00 Sun-Fri: a phone push to Tohar with today's content + what is late; a task 60 min past its time and not
--        published -> one push to Tohar
--     6. Sunday 09:00: a weekly summary push to Orel + Or (published / late last week, planned this week)
--   Pushes ride the person-addressed push_queue (kind 'deal' = to the personas written on it), like 0043/0045.
--   Everything is switched by b44_cfg.on_ (ON: Orel asked for all of it).
begin;

create table if not exists public.b44_cfg (
  id int primary key default 1 check (id = 1),
  on_ boolean not null default true,
  sign_task boolean not null default true,
  tohar_to text[] not null default '{tohar}',
  weekly_to text[] not null default '{orel,or}',
  last_sign_at timestamptz not null default now(),     -- signatures after this make a task (not the old ones)
  state jsonb not null default '{}'                    -- days already pushed, tasks already alerted
);
insert into public.b44_cfg(id) values (1) on conflict (id) do nothing;
alter table public.b44_cfg enable row level security;
alter table public.b44_cfg force row level security;
revoke all on public.b44_cfg from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'b44_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'b44_cron_secret', 'b44 calls');
  end if;
end $$;

-- ---------------------------------------------------------------- for the Edge Function (service_role only)
create or replace function public.b44_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'b44_cron_secret'), false)
$$;
create or replace function public.b44_cfg_get() returns jsonb
language sql stable security definer set search_path = '' as $$ select to_jsonb(c) from public.b44_cfg c where c.id = 1 $$;
create or replace function public.b44_state_set(p jsonb) returns void
language sql security definer set search_path = '' as $$ update public.b44_cfg set state = coalesce(p, '{}') where id = 1 $$;
-- the signatures since the last run (first name only, for Tohar's task), and move the mark
create or replace function public.b44_take_signings() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare since timestamptz; res jsonb; top timestamptz;
begin
  select last_sign_at into since from public.b44_cfg where id = 1 for update;
  select coalesce(jsonb_agg(jsonb_build_object('sid', r.sid, 'at', r.signed_at, 'title', r.title,
           'prq', (r.title like '%בקשה לרכישת%' or r.tpl like 'kg%'),
           'name', split_part(coalesce(nullif(btrim(left(l.data->>'name', 80)), ''), 'לקוח'), ' ', 1)) order by r.signed_at), '[]'),
         max(r.signed_at)
    into res, top
    from public.es_requests r left join public.app_leads l on l.id = r.lead_id
   where r.status = 'signed' and r.signed_at > since;
  if top is not null then update public.b44_cfg set last_sign_at = top where id = 1; end if;
  return res;
end $$;
create or replace function public.b44_push(p_to text[], p_title text, p_body text, p_url text) returns void
language sql security definer set search_path = '' as $$
  insert into public.push_queue(kind, title, body, url, to_personas)
  select 'deal', left(p_title, 120), left(coalesce(p_body, ''), 300), coalesce(nullif(p_url, ''), '/#gantt'), p_to
   where cardinality(coalesce(p_to, '{}')) > 0
$$;
revoke all on function public.b44_check_cron(text), public.b44_cfg_get(), public.b44_state_set(jsonb), public.b44_take_signings(),
  public.b44_push(text[], text, text, text) from public, anon, authenticated;
grant execute on function public.b44_check_cron(text), public.b44_cfg_get(), public.b44_state_set(jsonb), public.b44_take_signings(),
  public.b44_push(text[], text, text, text) to service_role;

-- Tohar's / Orel's / Or's phone switch in the bell also covers these pushes
create or replace function private.push_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_personas() &&
         ((select c.newlead_to || c.deal_to || c.esign_to || c.rr_to from public.push_config c where c.id = 1)
           || (select b.tohar_to || b.weekly_to from public.b44_cfg b where b.id = 1))
$$;

-- ---------------------------------------------------------------- the 15-minute run
create or replace function private.b44_fire() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  if not (select on_ from public.b44_cfg where id = 1) then return; end if;
  execute $x$ select net.http_post(
      url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/b44',
      headers := jsonb_build_object('content-type', 'application/json',
                 'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'b44_cron_secret')),
      body := '{"action":"cron"}'::jsonb, timeout_milliseconds := 30000) $x$;
exception when others then
  raise warning 'b44_fire: %', sqlerrm;
end $$;
revoke all on function private.b44_fire() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'b44';
    perform cron.schedule('b44', '*/15 * * * *', $job$ select private.b44_fire() $job$);
  end if;
end $$;

commit;

select (select on_ from public.b44_cfg) as on_, exists (select 1 from vault.secrets where name = 'b44_cron_secret') as secret,
       exists (select 1 from cron.job where jobname = 'b44') as cron;
