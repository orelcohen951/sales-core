-- 0072 (Orel 2026-11-23: "שנפסיק להכניס לידים ידנית לכל מקום ... כל הקמפיינים ... גם אם צריך אינסטגרם").
-- Leads that reach us straight from Meta, with no typing:
--   A. Meta Lead Ads forms (any campaign, any ad account):  webhook "leadgen" -> Edge Function meta-hook reads the lead
--      (GET only) -> mh_take_lead() here.
--   B. Instagram (Or's business account, incl. his boosts): every direct message and every comment -> ig_take() here.
-- Orel's decision (card 2026-11-23): new leads go to the live system AND Fireberry, through the same Make route the
-- agency landing pages already use (secret LEAD_FORWARD_URL). Fireberry's settings and its 134 automations are not touched.
-- Rules:
--   1. Everything is stored first (meta_leads / ig_inbox), so no lead is lost whatever happens next.
--   2. mode 'fireberry' (default): a form lead with a phone is forwarded; it comes back as an FB- card through the normal
--      sync. A failed forward, or a lead with no phone, opens the card here (ML-<phone> / ML-<lead id>).
--   3. Instagram: a new person opens an IG-<id> card at once (a DM rarely has a phone). When a phone number shows up in
--      their messages it is saved on the card and forwarded once. Nothing is ever sent back to Instagram.
--   4. When the same phone arrives from Fireberry, the IG-/ML- card is marked waDupOf (the existing duplicate flag that
--      every automation and screen already skips). Nothing is deleted.
--   5. Off until Orel turns it on: meta_hook_config.enabled = false -> events are logged and stored, no card, no forward.
--   6. Only the service role writes. Managers read. Nobody else.
begin;

create table if not exists public.meta_hook_config(
  id            int primary key default 1 check (id = 1),
  enabled       boolean not null default false,
  mode          text not null default 'fireberry' check (mode in ('app', 'fireberry')),
  default_coord text default 'shiran',             -- Tamara's persona, same default as WhatsApp and landing leads
  ig_account    text check (ig_account ~ '^[0-9]{1,30}$'),   -- Or's Instagram business account id (own messages skipped)
  updated_at    timestamptz not null default now()
);
insert into public.meta_hook_config(id) values (1) on conflict (id) do nothing;

-- receipt of every webhook event (ids only, no names or phones), for reconciliation against Meta
create table if not exists public.meta_hook_log(
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  object text not null,
  kind   text not null,
  ref    text,
  ok     boolean not null default true,
  err    text
);
create index if not exists meta_hook_log_at on public.meta_hook_log(at desc);

alter table public.meta_leads add column if not exists fwd_status text not null default 'none'
  check (fwd_status in ('none', 'sent', 'failed', 'dup', 'off'));
alter table public.meta_leads add column if not exists fwd_at timestamptz;
alter table public.meta_leads add column if not exists fwd_err text;
alter table public.meta_leads add column if not exists via text not null default 'poll' check (via in ('poll', 'hook'));

create table if not exists public.ig_inbox(
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  ref       text not null unique check (length(ref) between 1 and 200),  -- Meta message id / comment id (retries stored once)
  igsid     text not null check (igsid ~ '^[0-9]{1,30}$'),               -- the person (Instagram-scoped id)
  username  text check (length(username) <= 80),
  kind      text not null check (kind in ('dm', 'comment')),
  body      text not null default '' check (length(body) <= 4000),
  media_id  text check (media_id ~ '^[0-9_]{0,60}$'),
  phone     text,                                   -- a mobile number found in the text
  lead_id   text,
  fwd_status text not null default 'none' check (fwd_status in ('none', 'sent', 'failed', 'off')),
  fwd_at    timestamptz,
  fwd_err   text
);
create index if not exists ig_inbox_person on public.ig_inbox(igsid, at desc);

alter table public.meta_hook_config enable row level security;
alter table public.meta_hook_log enable row level security;
alter table public.ig_inbox enable row level security;
revoke all on public.meta_hook_config, public.meta_hook_log, public.ig_inbox from public, anon, authenticated;
grant select on public.meta_hook_config, public.meta_hook_log, public.ig_inbox to authenticated;
grant select on public.meta_hook_config, public.meta_hook_log, public.ig_inbox to service_role;
drop policy if exists meta_hook_config_read on public.meta_hook_config;
create policy meta_hook_config_read on public.meta_hook_config for select to authenticated using (private.is_manager());
drop policy if exists meta_hook_log_read on public.meta_hook_log;
create policy meta_hook_log_read on public.meta_hook_log for select to authenticated using (private.is_manager());
drop policy if exists ig_inbox_read on public.ig_inbox;
create policy ig_inbox_read on public.ig_inbox for select to authenticated using (private.is_manager());

-- first Israeli mobile number in a free text ("054-1234567", "+972 54 123 4567", "0541234567") -> 9 digits, else null
create or replace function private.find_mobile(p text) returns text
language sql immutable set search_path = '' as $$
  select private.vc_phone(m[1])
  from regexp_match(coalesce(p, ''), '((?:\+|00)?972[\s.-]?5[0-9](?:[\s.-]?[0-9]){7}|05[0-9](?:[\s.-]?[0-9]){7})') m
  where private.vc_phone(m[1]) ~ '^5[0-9]{8}$'
$$;

create or replace function private.mh_note(p_lead text, p_by text, p_text text) returns void
language sql security definer set search_path = '' as $$
  update public.app_leads set data = jsonb_set(data, '{notes}', coalesce(data->'notes', '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object('at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'ch', 'sys', 'by', p_by, 'x', left(p_text, 1000))))
   where id = p_lead
$$;

create or replace function private.mh_new_card(p_id text, p_name text, p_phone text, p_source text, p_goal text,
                                               p_next text, p_how text, p_extra jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare cfg public.meta_hook_config;
begin
  select * into cfg from public.meta_hook_config where id = 1;
  insert into public.app_leads(id, data) values (p_id, jsonb_build_object(
    'id', p_id, 'name', coalesce(nullif(btrim(left(p_name, 80)), ''), 'ליד חדש'), 'phone', coalesce(p_phone, ''), 'email', '',
    'source', p_source, 'stage', 'new', 'budget', 0, 'goal', left(p_goal, 300),
    'rep', null, 'coord', cfg.default_coord, 'created', (extract(epoch from now()) * 1000)::bigint, 'touch', 0,
    'next', jsonb_build_object('d', 0, 'type', 'call', 'text', p_next),
    'done', false, 'notes', '[]'::jsonb, 'tasks', '[]'::jsonb, 'attended', null, 'status', 'none',
    '_ts', (extract(epoch from now()) * 1000)::bigint, 'pushHow', p_how) || coalesce(p_extra, '{}'::jsonb))
  on conflict (id) do nothing;
end $$;

-- ---------------------------------------------------------------- A. Meta lead form (service role only)
-- p: {id, created_time, campaign_id, adset_id, ad_id, form_id, form_name, platform, is_organic, full_name, phone, email, fields}
create or replace function public.mh_take_lead(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.meta_hook_config; ph text; lid text; old public.meta_leads;
begin
  if coalesce(p->>'id', '') !~ '^[0-9]{1,30}$' then return jsonb_build_object('ok', false, 'error', 'id'); end if;
  select * into cfg from public.meta_hook_config where id = 1;
  select * into old from public.meta_leads where id = p->>'id';
  if found and old.fwd_status <> 'none' then return jsonb_build_object('ok', true, 'dup', true); end if;  -- Meta retried
  ph := private.vc_phone(p->>'phone');
  if ph !~ '^5[0-9]{8}$' then ph := null; end if;
  select l.id into lid from public.app_leads l where ph is not null and private.vc_phone(l.data->>'phone') = ph
   order by l.updated_at desc limit 1;

  insert into public.meta_leads(id, created_time, campaign_id, adset_id, ad_id, form_id, platform, is_organic,
                                full_name, phone, email, phone_norm, fields, lead_id, matched_by, via)
  values (p->>'id', coalesce((p->>'created_time')::timestamptz, now()), nullif(p->>'campaign_id', ''), nullif(p->>'adset_id', ''),
          nullif(p->>'ad_id', ''), nullif(p->>'form_id', ''), left(p->>'platform', 20), (p->>'is_organic')::boolean,
          left(p->>'full_name', 120), left(p->>'phone', 30), left(p->>'email', 120), ph,
          case when jsonb_typeof(p->'fields') = 'object' and pg_column_size(p->'fields') < 8000 then p->'fields' else '{}'::jsonb end,
          lid, case when lid is not null then 'phone' end, 'hook')
  on conflict (id) do update set via = 'hook', lead_id = coalesce(public.meta_leads.lead_id, excluded.lead_id),
                                 phone_norm = coalesce(public.meta_leads.phone_norm, excluded.phone_norm);

  if not cfg.enabled then
    update public.meta_leads set fwd_status = 'off' where id = p->>'id';
    return jsonb_build_object('ok', true, 'off', true);
  end if;
  if lid is not null then        -- already a client or lead: one note on the existing card, no second lead anywhere
    perform private.mh_note(lid, 'טופס לידים במטא', 'השאיר פרטים שוב בטופס לידים של מטא' ||
      coalesce(' (' || nullif(p->>'form_name', '') || ')', '') || '.');
    insert into public.push_queue(kind, lead_id, title, body, url)
    values ('newlead', lid, '🔁 פנייה חוזרת: ' || left(coalesce(p->>'full_name', ''), 60), 'טופס לידים במטא', '/#client-' || lid);
    perform private.push_fire();
    update public.meta_leads set fwd_status = 'dup' where id = p->>'id';
    return jsonb_build_object('ok', true, 'dup', true, 'lead', lid);
  end if;
  if cfg.mode = 'fireberry' and ph is not null then
    return jsonb_build_object('ok', true, 'forward', true, 'phone', '0' || ph);
  end if;
  perform private.mh_lead_card(p->>'id');
  return jsonb_build_object('ok', true, 'card', true);
end $$;
revoke all on function public.mh_take_lead(jsonb) from public, anon, authenticated;
grant execute on function public.mh_take_lead(jsonb) to service_role;

create or replace function private.mh_lead_card(p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.meta_leads; lid text;
begin
  select * into r from public.meta_leads where id = p_id;
  if not found then return null; end if;
  lid := 'ML-' || coalesce(r.phone_norm, r.id);
  perform private.mh_new_card(lid, r.full_name, case when r.phone_norm is not null then '0' || r.phone_norm else '' end, 'meta',
    'טופס לידים במטא' || coalesce('. קמפיין ' || r.campaign_id, ''),
    'ליד חדש מטופס לידים במטא: להתקשר עכשיו', 'טופס לידים במטא',
    jsonb_build_object('email', coalesce(r.email, ''), 'ml', jsonb_build_object('lead', r.id, 'campaign', r.campaign_id,
      'adset', r.adset_id, 'ad', r.ad_id, 'form', r.form_id, 'platform', r.platform, 'fields', r.fields)));
  update public.meta_leads set lead_id = lid where id = p_id;
  return lid;
end $$;
revoke all on function private.mh_lead_card(text) from public, anon, authenticated;

create or replace function public.mh_forwarded(p_id text, p_ok boolean, p_err text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare lid text;
begin
  update public.meta_leads set fwd_status = case when p_ok then 'sent' else 'failed' end, fwd_at = now(), fwd_err = left(p_err, 300)
   where id = p_id;
  if not p_ok then lid := private.mh_lead_card(p_id); end if;   -- a failed forward still opens the card here
  return jsonb_build_object('ok', true, 'lead', lid);
end $$;
revoke all on function public.mh_forwarded(text, boolean, text) from public, anon, authenticated;
grant execute on function public.mh_forwarded(text, boolean, text) to service_role;

-- ---------------------------------------------------------------- B. Instagram DM / comment (service role only)
-- p: {ref, igsid, username, kind, body, media_id, at}
create or replace function public.ig_take(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.meta_hook_config; nid bigint; ph text; lid text; cid text; known text; un text; sent boolean; what text;
begin
  if coalesce(p->>'igsid', '') !~ '^[0-9]{1,30}$' or coalesce(p->>'ref', '') = '' or coalesce(p->>'kind', '') not in ('dm', 'comment') then
    return jsonb_build_object('ok', false, 'error', 'bad');
  end if;
  select * into cfg from public.meta_hook_config where id = 1;
  if p->>'igsid' = cfg.ig_account then return jsonb_build_object('ok', true, 'own', true); end if;   -- our own replies
  un := nullif(regexp_replace(left(coalesce(p->>'username', ''), 80), '[^A-Za-z0-9._]', '', 'g'), '');
  ph := private.find_mobile(p->>'body');
  insert into public.ig_inbox(ref, igsid, username, kind, body, media_id, phone, at)
  values (left(p->>'ref', 200), p->>'igsid', un, p->>'kind', left(coalesce(p->>'body', ''), 4000),
          nullif(regexp_replace(coalesce(p->>'media_id', ''), '[^0-9_]', '', 'g'), ''), ph, coalesce((p->>'at')::timestamptz, now()))
  on conflict (ref) do nothing
  returning id into nid;
  if nid is null then return jsonb_build_object('ok', true, 'dup', true); end if;   -- Meta retried
  if not cfg.enabled then
    update public.ig_inbox set fwd_status = 'off' where id = nid;
    return jsonb_build_object('ok', true, 'off', true);
  end if;

  cid := 'IG-' || (p->>'igsid');
  what := case p->>'kind' when 'dm' then 'הודעה באינסטגרם' else 'תגובה באינסטגרם' end;
  -- a phone in the text that already belongs to a lead or client: note there, no new card
  if ph is not null then
    select l.id into known from public.app_leads l where private.vc_phone(l.data->>'phone') = ph and l.id <> cid
     order by l.updated_at desc limit 1;
  end if;
  if known is not null then
    perform private.mh_note(known, 'אינסטגרם', what || coalesce(' מ-@' || un, '') || ': ' || left(coalesce(p->>'body', ''), 300));
    update public.ig_inbox set lead_id = known where id = nid;
    if exists (select 1 from public.app_leads where id = cid) then
      update public.app_leads set data = data || jsonb_build_object('waDupOf', known) where id = cid and not (data ? 'waDupOf');
    end if;
    return jsonb_build_object('ok', true, 'lead', known);
  end if;

  if not exists (select 1 from public.app_leads where id = cid) then
    perform private.mh_new_card(cid, coalesce('@' || un, 'פנייה מאינסטגרם'), case when ph is not null then '0' || ph else '' end,
      'ig', what || ': ' || left(coalesce(p->>'body', ''), 200),
      case when ph is null then 'פנייה חדשה באינסטגרם: לענות לו שם ולבקש טלפון' else 'ליד חדש מאינסטגרם: להתקשר עכשיו' end,
      what, jsonb_build_object('ig', jsonb_build_object('igsid', p->>'igsid', 'username', un, 'firstAt', now())));
  else
    perform private.mh_note(cid, 'אינסטגרם', what || ': ' || left(coalesce(p->>'body', ''), 300));
    if ph is not null then
      update public.app_leads set data = data || jsonb_build_object('phone', '0' || ph,
        'next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'השאיר טלפון באינסטגרם: להתקשר עכשיו'))
       where id = cid and coalesce(data->>'phone', '') = '';
    end if;
  end if;
  update public.ig_inbox set lead_id = cid where id = nid;

  -- forward once per person, the first time a phone is known
  select exists (select 1 from public.ig_inbox i where i.igsid = p->>'igsid' and i.fwd_status = 'sent') into sent;
  if cfg.mode = 'fireberry' and ph is not null and not sent then
    return jsonb_build_object('ok', true, 'forward', true, 'id', nid, 'lead', cid, 'phone', '0' || ph);
  end if;
  return jsonb_build_object('ok', true, 'lead', cid);
end $$;
revoke all on function public.ig_take(jsonb) from public, anon, authenticated;
grant execute on function public.ig_take(jsonb) to service_role;

create or replace function public.ig_forwarded(p_id bigint, p_ok boolean, p_err text default null) returns jsonb
language sql security definer set search_path = '' as $$
  update public.ig_inbox set fwd_status = case when p_ok then 'sent' else 'failed' end, fwd_at = now(), fwd_err = left(p_err, 300)
   where id = p_id
  returning jsonb_build_object('ok', true)
$$;
revoke all on function public.ig_forwarded(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.ig_forwarded(bigint, boolean, text) to service_role;

create or replace function public.mh_log(p_object text, p_kind text, p_ref text, p_ok boolean, p_err text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.meta_hook_log(object, kind, ref, ok, err)
  values (left(coalesce(p_object, ''), 30), left(coalesce(p_kind, ''), 30), left(p_ref, 200), p_ok, left(p_err, 300))
$$;
revoke all on function public.mh_log(text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.mh_log(text, text, text, boolean, text) to service_role;

-- ---------------------------------------------------------------- the Fireberry copy arrives: mark IG-/ML- cards (nothing deleted)
create or replace function private.mh_mark_dup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ph text := private.vc_phone(new.data->>'phone');
begin
  if ph is not null then
    update public.app_leads w set data = w.data || jsonb_build_object('waDupOf', new.id)
     where (w.id like 'IG-%' or w.id like 'ML-%') and private.vc_phone(w.data->>'phone') = ph and not (w.data ? 'waDupOf');
  end if;
  return new;
end $$;
drop trigger if exists app_leads_mh_dup on public.app_leads;
create trigger app_leads_mh_dup after insert on public.app_leads
  for each row when (new.id like 'FB-%') execute function private.mh_mark_dup();

-- ---------------------------------------------------------------- phone push: cards that carry their own "how" (0059 body + 2 branches)
create or replace function private.push_on_lead()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare t timestamptz; src text; nm text; how text;
begin
  if current_setting('myside.restore', true) = '1' then return null; end if;
  if new.id like 'FB-%' then
    t := coalesce(private.fb_ts(new.data->'fb'->>'createdAt'), private.fb_ts(new.data->>'createdAt'));
    if t is null or t < now() - interval '2 hours' then return null; end if;
    how := coalesce(nullif(new.data->'fb'->>'srcName', ''), nullif(new.data->>'source', ''), 'Fireberry');
  elsif new.id like 'WA-%' then
    how := 'פנה בווטסאפ';
  elsif new.id like 'LP-%' then
    how := 'דף נחיתה ' || coalesce(new.data->'lp'->>'page', '');
  elsif coalesce(new.data->>'pushHow', '') <> '' then
    how := new.data->>'pushHow';
  elsif auth.uid() is not null then
    how := 'נוסף ידנית במערכת';
  else
    return null;
  end if;
  nm := coalesce(nullif(btrim(left(new.data->>'name', 60)), ''), 'ליד חדש');
  insert into public.push_queue(kind, lead_id, title, body, url)
  values ('newlead', new.id, '🆕 ליד חדש: ' || nm, 'מקור: ' || left(how, 80), '/#client-' || new.id);
  perform private.push_fire();
  return null;
exception when others then
  raise warning 'push_on_lead: %', sqlerrm;
  return null;
end $function$;

notify pgrst, 'reload schema';
commit;
