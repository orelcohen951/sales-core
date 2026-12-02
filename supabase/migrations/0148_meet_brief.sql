-- 0148 תדריך לפני פגישה למור ולשניר (Orel 2026-11-27, agent 1 of "רק 1-2-5").
-- An hour before a client meeting, the seller gets ONE page on the client: questionnaire answers, the business plan from the
-- questionnaire, the call summaries (Tamara's screening calls and any other "סיכום AI" note), the WhatsApp log and earlier
-- meetings, plus a suggested opening, questions to ask and the objections to expect. The AI (edge fn meet-brief) writes only
-- from that data. It shows as a button "תדריך לפגישה" in the client card header.
-- Rules:
--   1. STARTS OFF: mb_cfg.on_ = false. While off nothing is built by itself and only managers see the button (to test it).
--      Turning on (Orel's OK): update public.mb_cfg set on_ = true where id = 1;
--   2. Nothing is sent to the client and nothing is written to Fireberry or to the client's notes. The brief is a row here.
--      When on, the seller gets ONE bell + phone notification "התדריך מוכן" (notification kind 'brief').
--   3. Who: meetings of cfg.who (dana = Mor, yossi = Snir, michal = Shon as seller), first meeting 301 and planning 307,
--      lead_min minutes before the start. A button press builds one now (rate limit 20 per user per hour).
--   4. The edge function is called by pg_net right after a brief is queued (and by the 5-minute schedule as a safety net),
--      with the secret in vault 'mb_cron_secret'. Deploy meet-brief with "Verify JWT" OFF; the secret check replaces it.
begin;

create table if not exists public.mb_cfg(
  id        int primary key default 1 check (id = 1),
  on_       boolean not null default false,
  who       text[] not null default '{dana,yossi,michal}',
  atypes    text[] not null default '{301,307}',
  lead_min  int not null default 60 check (lead_min between 10 and 240),
  updated_at timestamptz not null default now()
);
insert into public.mb_cfg(id) values (1) on conflict do nothing;

create table if not exists public.meet_brief(
  id         bigserial primary key,
  lead_id    text not null references public.app_leads(id) on delete cascade,
  meet_key   text not null,                         -- meeting id + start for an automatic one, 'btn:<uuid>' for a button press
  meet_at    timestamptz,
  atype      text,
  owner      text,
  src        text not null default 'auto' check (src in ('auto', 'btn')),
  by_uid     uuid,
  status     text not null default 'queued' check (status in ('queued', 'run', 'done', 'error')),
  tries      int not null default 0,
  brief      jsonb,
  plan       jsonb,
  n_src      jsonb,                                 -- how much data it had: {q, notes, calls, wa, meets}
  model      text,
  error      text,
  created_at timestamptz not null default now(),
  done_at    timestamptz,
  unique (lead_id, meet_key)
);
create index if not exists meet_brief_lead on public.meet_brief(lead_id, created_at desc);
create index if not exists meet_brief_q on public.meet_brief(status) where status in ('queued', 'run', 'error');

do $$ declare t text; begin
  foreach t in array array['mb_cfg', 'meet_brief'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mb_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'mb_cron_secret', 'meet-brief');
  end if;
end $$;

create or replace function private.mb_pname(p text) returns text
language sql immutable set search_path = '' as $$
  select case p when 'dana' then 'מור' when 'yossi' then 'שניר' when 'michal' then 'שון' when 'omer' then 'שון'
                when 'shiran' then 'תמרה' when 'orel' then 'אוראל' when 'or' then 'אור' when 'tohar' then 'טוהר'
                when 'mark' then 'מארק' else coalesce(p, '') end
$$;

-- call the edge function now (pg_net sends after the transaction commits). No pg_net / no secret: the schedule picks it up.
create or replace function private.mb_kick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/meet-brief',
    headers := jsonb_build_object('content-type', 'application/json',
                                  'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'mb_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 5000);
exception when others then null;
end $$;

-- who may use the button: managers always; others only once it is on and they hold a persona in cfg.who
create or replace function private.mb_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_manager()
    or exists (select 1 from public.mb_cfg c where c.id = 1 and c.on_ and c.who && private.my_personas()))
$$;

-- ---------------------------------------------------------------- app (logged in)
create or replace function public.mb_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select jsonb_build_object('on', c.on_, 'can', private.mb_can(), 'min', c.lead_min) from public.mb_cfg c where c.id = 1);
end $$;

-- the latest brief of a client the user sees (any status), or null
create or replace function public.mb_get(p_lead text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.meet_brief; busy boolean;
begin
  if not private.mb_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.app_leads l where l.id = p_lead and private.can_see_lead(l.rep, l.coord, l.data)) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  -- the newest finished brief (or, when none finished yet, the newest of any status) + whether a newer one is being built
  select * into r from public.meet_brief b where b.lead_id = p_lead order by (b.status = 'done') desc, b.created_at desc, b.id desc limit 1;
  if r.id is null then return null; end if;
  busy := exists (select 1 from public.meet_brief b where b.lead_id = p_lead and b.status in ('queued', 'run') and b.id >= r.id
                    and b.created_at > now() - interval '15 minutes');
  return jsonb_build_object('id', r.id, 'st', r.status, 'at', coalesce(r.done_at, r.created_at), 'meet_at', r.meet_at, 'atype', r.atype,
    'owner', private.mb_pname(r.owner), 'src', r.src, 'brief', r.brief, 'plan', r.plan, 'n', r.n_src,
    'busy', busy, 'err', case when r.status = 'error' then left(r.error, 200) end);
end $$;

-- button: build a brief now (for the client's next meeting if there is one, else as for a first meeting)
create or replace function public.mb_request(p_lead text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; nid bigint;
begin
  if not private.mb_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.app_leads l where l.id = p_lead and private.can_see_lead(l.rep, l.coord, l.data)) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.meet_brief b where b.lead_id = p_lead and b.status in ('queued', 'run') and b.created_at > now() - interval '5 minutes') then
    return jsonb_build_object('ok', true, 'busy', true); end if;
  if (select count(*) from public.meet_brief b where b.by_uid = auth.uid() and b.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited' using errcode = '54000'; end if;
  select d.atype, d.owner, d.start_at into m from private.meet_dash_all d
   where private.lead_alias(d.lead) = p_lead and d.status = '3' and d.start_at > now() - interval '2 hours'
   order by d.start_at limit 1;
  insert into public.meet_brief(lead_id, meet_key, meet_at, atype, owner, src, by_uid)
  values (p_lead, 'btn:' || gen_random_uuid(), m.start_at, m.atype, m.owner, 'btn', auth.uid()) returning id into nid;
  perform private.mb_kick();
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

-- ---------------------------------------------------------------- schedule (every 5 minutes)
-- queues a brief for every meeting of cfg.who that starts within lead_min minutes (once per meeting + start time), then
-- calls the function if anything waits (also retries an error once, 10 minutes later)
create or replace function private.mb_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare c public.mb_cfg; n int := 0;
begin
  select * into c from public.mb_cfg where id = 1;
  if c.on_ then
    insert into public.meet_brief(lead_id, meet_key, meet_at, atype, owner, src)
    select l.id, d.fb_id || ':' || extract(epoch from d.start_at)::bigint, d.start_at, d.atype, d.owner, 'auto'
      from private.meet_dash_all d join public.app_leads l on l.id = private.lead_alias(d.lead)
     where d.status = '3' and d.lead is not null and d.owner = any(c.who) and d.atype = any(c.atypes)
       and d.start_at > now() and d.start_at <= now() + make_interval(mins => c.lead_min)
    on conflict (lead_id, meet_key) do nothing;
    get diagnostics n = row_count;
  end if;
  update public.meet_brief set status = 'queued' where status = 'run' and created_at < now() - interval '10 minutes' and tries < 2;
  update public.meet_brief set status = 'queued' where status = 'error' and tries < 2 and created_at < now() - interval '10 minutes'
     and created_at > now() - interval '3 hours';
  if exists (select 1 from public.meet_brief where status = 'queued') then perform private.mb_kick(); end if;
  return n;
end $$;

-- ---------------------------------------------------------------- edge function (service role only)
create or replace function public.mb_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'mb_cron_secret'), false)
$$;

-- takes ONE waiting brief and returns everything the AI may read about the client
create or replace function public.mb_next() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.meet_brief; d jsonb; ph text;
begin
  select * into b from public.meet_brief where status = 'queued' order by (src = 'btn') desc, created_at limit 1 for update skip locked;
  if b.id is null then return null; end if;
  update public.meet_brief set status = 'run', tries = tries + 1 where id = b.id;
  select l.data into d from public.app_leads l where l.id = b.lead_id;
  ph := private.vc_phone(d->>'phone');
  return jsonb_build_object(
    'id', b.id, 'src', b.src, 'meet_at', b.meet_at, 'atype', b.atype, 'owner', b.owner, 'owner_name', private.mb_pname(b.owner),
    'lead', jsonb_build_object('id', b.lead_id, 'name', d->>'name', 'stage', d->>'stage', 'source', d->>'source', 'goal', d->>'goal',
       'budget', d->'budget', 'family', d->>'family', 'job', d->>'job', 'address', d->>'address', 'birth', d->>'birth',
       'rep', private.mb_pname(d->>'rep'), 'coord', private.mb_pname(d->>'coord'),
       'signed', exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d->'contracts') = 'array' then d->'contracts' else '[]' end) x where x->>'status' = 'signed'),
       'flight', d->'flight', 'want', d->'want'),
    'q', d->'q',
    'qs', (select s.data from public.app_state s where s.key = 'qs'),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('t', n->>'t', 'at', n->>'at', 'who', private.mb_pname(n->>'p'), 'ch', n->>'ch',
                      'x', left(n->>'x', 3000)) order by o), '[]')
                from (select n, o from jsonb_array_elements(case when jsonb_typeof(d->'notes') = 'array' then d->'notes' else '[]' end) with ordinality e(n, o)
                       where coalesce(btrim(n->>'x'), '') <> '' order by o desc limit 40) q),
    'wa', case when ph is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('at', w.at, 'dir', w.direction,
                      'who', case when w.direction = 'in' then 'הלקוח' else coalesce(nullif(w.agent, ''), 'My Side') end,
                      'x', case when w.kind = 'text' then left(w.body, 800) else '[' || w.kind || '] ' || left(w.body, 300) end) order by w.at), '[]')
                from (select * from public.wa_messages w where w.client_phone = ph order by w.at desc limit 60) w) end,
    'meets', (select coalesce(jsonb_agg(jsonb_build_object('at', m.start_at, 'atype', m.atype, 'st', m.status, 'with', private.mb_pname(m.owner),
                      'coord', private.mb_pname(m.coord)) order by m.start_at), '[]')
                from (select * from private.meet_dash_all m where private.lead_alias(m.lead) = b.lead_id order by m.start_at desc limit 10) m));
end $$;

create or replace function public.mb_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.meet_brief; c public.mb_cfg; nm text; sent int := 0;
begin
  select * into b from public.meet_brief where id = (p->>'id')::bigint for update;
  if b.id is null then raise exception 'unknown brief'; end if;
  if p->>'status' not in ('done', 'error') then raise exception 'bad status'; end if;
  update public.meet_brief set status = p->>'status', brief = coalesce(p->'brief', brief), plan = coalesce(p->'plan', plan),
         n_src = coalesce(p->'n', n_src), model = coalesce(nullif(p->>'model', ''), model), error = left(p->>'error', 500),
         done_at = case when p->>'status' = 'done' then now() end
   where id = b.id;
  select * into c from public.mb_cfg where id = 1;
  -- the automatic brief: one notification to the seller (only when on)
  if p->>'status' = 'done' and b.src = 'auto' and c.on_ and b.owner is not null then
    select coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח') into nm from public.app_leads l where l.id = b.lead_id;
    sent := private.nf_send('brief', 'brief:' || b.id, array[b.owner], b.lead_id,
              '📋 התדריך לפגישה עם ' || nm || ' מוכן', 'הפגישה ב־' || private.nf_hm(b.meet_at) || '. בכרטיס הלקוח: "תדריך לפגישה"',
              '/#client-' || b.lead_id);
  end if;
  return jsonb_build_object('ok', true, 'sent', sent);
end $$;

revoke all on function public.mb_me(), public.mb_get(text), public.mb_request(text) from public, anon;
grant execute on function public.mb_me(), public.mb_get(text), public.mb_request(text) to authenticated;
revoke all on function public.mb_next(), public.mb_save(jsonb), public.mb_check_cron(text) from public, anon, authenticated;
grant execute on function public.mb_next(), public.mb_save(jsonb), public.mb_check_cron(text) to service_role;
revoke all on function private.mb_tick(), private.mb_kick(), private.mb_can(), private.mb_pname(text) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;

-- the 5-minute schedule (does nothing while mb_cfg.on_ is false and nothing waits)
select cron.schedule('meet-brief', '*/5 * * * *', $job$ select private.mb_tick() $job$);

select jsonb_build_object('cfg', (select to_jsonb(c) from public.mb_cfg c), 'secret', exists (select 1 from vault.secrets where name = 'mb_cron_secret'),
                          'cron', exists (select 1 from cron.job where jobname = 'meet-brief')) as result;
