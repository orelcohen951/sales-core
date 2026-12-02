-- 0047 (Orel 2026-11-19, financial-planning workstream phase 6 + team meeting item "קבוצות וואטסאפ ללקוחות חדשים שנכנסים לליווי"):
-- the moment a client enters support (נכנס לליווי), a WhatsApp group opens for them automatically from the company
-- Bulldog number, with the right team, and a warm welcome message is sent in it.
--
-- Who joins (all editable by a manager in the "אוטומציות" screen, card "קבוצת ווטסאפ לנכנסים לליווי"):
--   * the client
--   * the seller who closed the deal (when add_rep), if the seller is in the team list with a phone
--   * base     team members who join every group
--   * y2       the fixed team of יד 2 (second hand)
--   * projects per יד 1 project: team members + extra people that are not staff (the developer's / our lawyer)
-- Track and project come from the client's Fireberry deal (עסקה: 1 יד 1, 2 יד 2), else the client dashboard (l.ftrk),
-- else a signed יד 1 support agreement. Unknown track = base team + seller only.
--
-- When: one group per client, ever. Trigger = the closed-deal record of 0043 (deal_alerts kind 'agr'), so a Fireberry
-- re-sync of an old client never opens a group. A manager can also open one by hand from the screen (wg_queue).
-- The group waits delay_min minutes (Fireberry sync brings the deal type) and is opened only inside the sending hours
-- (aw_open: Sun-Thu 08:30-21:00, Fri until 13:00, no Shabbat/holidays).
--
-- Safety: mode off (default) / test / live, admin only.
--   off   nothing is opened; closings are still listed as "ממתין" so you see what would have happened.
--   test  the group opens with ONLY test_phone (Orel) inside, named "בדיקה · ...", welcome sent there. No client, no team.
--   live  the real group. Rows older than 2 days are never opened (no surprise batch when switching on).
-- The sender is the auto-wa Edge Function (same 1-minute schedule and secret as 0036): wg_claim -> Bulldog -> wg_done.
begin;

create table if not exists public.wg_config(
  id         int primary key default 1 check (id = 1),
  mode       text not null default 'off' check (mode in ('off', 'test', 'live')),
  test_phone text,                                   -- private.vc_phone() form
  delay_min  int  not null default 5 check (delay_min between 0 and 1440),
  add_rep    boolean not null default true,
  team       jsonb not null default '[]',            -- [{id, name, phone}] (id = app persona when staff, else free text)
  base       text[] not null default '{}',           -- team ids in every group
  y2         text[] not null default '{}',           -- team ids in every יד 2 group
  projects   jsonb not null default '{}',            -- {"קריית גת": {"ids": [...], "extra": [{name, phone, role}]}}
  gname      text not null default 'מיי סייד · {name}',
  gdesc      text not null default 'הקבוצה של {name} עם צוות מיי סייד: כל העדכונים והשאלות במקום אחד.',
  welcome    text not null default '',
  welcome2   text not null default '',               -- optional second message (e.g. from Or); empty = not sent
  mode_at    timestamptz, mode_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
insert into public.wg_config(id, welcome) values (1,
'היי {first}, ברוכים הבאים למשפחת מיי סייד! 🎉
בקבוצה הזו נמצאים אנשי הצוות שילוו אתכם מעכשיו ועד המפתח.
כאן נעדכן אתכם בכל שלב, נשלח מסמכים, ונענה על כל שאלה, מהר ובמקום אחד.
שמחים שבחרתם בנו לדרך הזאת, ומחכים להתחיל.
{rep}, מיי סייד')
on conflict do nothing;

create table if not exists public.wa_groups(
  lead_id    text primary key,
  name       text not null default '',
  phone      text not null default '',              -- client, vc_phone form
  rep        text,
  via        text not null default '',              -- 'auto' / manager's name
  status     text not null default 'queued' check (status in ('queued', 'sending', 'done', 'failed', 'skipped')),
  mode       text,                                   -- the mode it was opened in
  due_at     timestamptz not null default now(),
  track      text not null default '',              -- y1 / y2 / ''
  project    text not null default '',
  members    jsonb not null default '[]',           -- [{name, phone, role}] as sent
  group_id   text, invite text,
  added      jsonb not null default '[]',           -- phones Bulldog failed to add (they got the invite link instead)
  note       text not null default '',
  tries      int not null default 0,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists wa_groups_due on public.wa_groups(due_at) where status = 'queued';
do $$ declare t text; begin
  foreach t in array array['wg_config', 'wa_groups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- helpers
create or replace function private.wg_intl(p text) returns text
language sql immutable set search_path = '' as $$
  select case when private.vc_phone(p) is null then null else '+972' || private.vc_phone(p) end
$$;

-- track + project of a client: Fireberry deal first, then the client dashboard, then a signed יד 1 agreement
create or replace function private.wg_track(l public.app_leads) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d record; t text; p text;
begin
  select f.dtype, coalesce((select pk.name from public.fb_picklist pk where pk.field = 'deal_project' and pk.value = f.project), f.project, '') proj
    into d from public.fb_deal_facts f where f.lead = l.id and f.dtype in ('1', '2') order by f.created_at desc nulls last limit 1;
  if found then return jsonb_build_object('t', case d.dtype when '1' then 'y1' else 'y2' end, 'p', coalesce(d.proj, '')); end if;
  t := l.data->'ftrk'->>'t'; p := coalesce(l.data->'ftrk'->>'proj', '');
  if t = 't3' then return jsonb_build_object('t', 'y1', 'p', p); end if;
  if t = 't2' then return jsonb_build_object('t', 'y2', 'p', ''); end if;
  if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.data->'contracts') = 'array' then l.data->'contracts' else '[]' end) c
              where c->>'status' = 'signed' and c->>'tpl' = 'yad1') then
    return jsonb_build_object('t', 'y1', 'p', '');
  end if;
  return jsonb_build_object('t', '', 'p', '');
end $$;

-- who goes into this client's group (without the client): [{name, phone, role}], unique by phone
create or replace function private.wg_members(cfg public.wg_config, l public.app_leads, tr jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ids text[] := coalesce(cfg.base, '{}'); r text := coalesce(nullif(l.rep, ''), nullif(l.data->>'rep', '')); pj jsonb; k text;
        out jsonb := '[]'; m jsonb; seen text[] := '{}'; ph text;
begin
  if cfg.add_rep and r is not null then ids := array[r] || ids; end if;
  if tr->>'t' = 'y2' then ids := ids || coalesce(cfg.y2, '{}'); end if;
  if tr->>'t' = 'y1' and coalesce(tr->>'p', '') <> '' then
    for k in select jsonb_object_keys(cfg.projects) loop
      if btrim(k) <> '' and (strpos(tr->>'p', btrim(k)) > 0 or strpos(btrim(k), tr->>'p') > 0) then pj := cfg.projects->k; exit; end if;
    end loop;
    if pj is not null then
      ids := ids || coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(pj->'ids', '[]')) x), '{}');
    end if;
  end if;
  foreach k in array ids loop
    select x into m from jsonb_array_elements(cfg.team) x where x->>'id' = k limit 1;
    ph := private.vc_phone(m->>'phone');
    if m is not null and ph is not null and not ph = any(seen) then
      seen := seen || ph;
      out := out || jsonb_build_array(jsonb_build_object('name', m->>'name', 'phone', ph, 'role', case when k = r then 'מכירות' else 'צוות' end));
    end if;
  end loop;
  if pj is not null then
    for m in select x from jsonb_array_elements(coalesce(pj->'extra', '[]')) x loop
      ph := private.vc_phone(m->>'phone');
      if ph is not null and not ph = any(seen) then
        seen := seen || ph;
        out := out || jsonb_build_array(jsonb_build_object('name', m->>'name', 'phone', ph, 'role', coalesce(nullif(m->>'role', ''), 'עו"ד')));
      end if;
    end loop;
  end if;
  return out;
end $$;

create or replace function private.wg_fill(t text, l public.app_leads) returns text
language sql stable security definer set search_path = '' as $$
  select replace(replace(replace(coalesce(t, ''),
           '{first}', coalesce(nullif(split_part(btrim(coalesce(l.data->>'name', '')), ' ', 1), ''), '')),
           '{name}',  btrim(coalesce(l.data->>'name', ''))),
           '{rep}',   private.aw_name_of(coalesce(nullif(l.rep, ''), l.data->>'rep', l.data->>'coord')))
$$;

-- queue one client (once, ever)
create or replace function private.wg_add(l public.app_leads, how text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.wa_groups(lead_id, name, phone, rep, via, due_at)
  values (l.id, left(btrim(coalesce(l.data->>'name', '')), 80), coalesce(private.vc_phone(l.data->>'phone'), ''),
          coalesce(nullif(l.rep, ''), l.data->>'rep'), how,
          now() + make_interval(mins => (select c.delay_min from public.wg_config c where c.id = 1)))
  on conflict (lead_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- the trigger: a support deal was just recorded by 0043
create or replace function private.wg_on_deal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads;
begin
  if new.kind <> 'agr' then return null; end if;
  select * into l from public.app_leads where id = new.lead_id;
  if found then perform private.wg_add(l, 'auto'); end if;
  return null;
exception when others then
  raise warning 'wg_on_deal: %', sqlerrm;          -- never block the invoice alert because of the group
  return null;
end $$;
drop trigger if exists deal_alerts_wg on public.deal_alerts;
create trigger deal_alerts_wg after insert on public.deal_alerts for each row execute function private.wg_on_deal();

-- ---------------------------------------------------------------- the sender (auto-wa Edge Function, service role)
-- returns at most 1 group per minute (creating groups is slow on WhatsApp)
create or replace function public.wg_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.wg_config; g public.wa_groups; l public.app_leads; tr jsonb; mem jsonb; ph text; items jsonb := '[]'; n int := 0; test boolean;
begin
  select * into cfg from public.wg_config where id = 1;
  -- a group stuck in 'sending' for 10 minutes: the function died; mark failed (never retried blindly: it may exist)
  update public.wa_groups set status = 'failed', note = 'לא הסתיים (נעצר באמצע). בדקו בווטסאפ אם הקבוצה נפתחה', done_at = now()
   where status = 'sending' and due_at < now() - interval '10 minutes';
  if cfg.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', '[]'::jsonb); end if;
  if not private.aw_open(now(), (select a.holidays from public.auto_config a where a.id = 1))
     and not coalesce((select a.ignore_hours from public.auto_config a where a.id = 1), false) then
    return jsonb_build_object('mode', cfg.mode, 'closed', true, 'items', '[]'::jsonb);
  end if;
  update public.wa_groups set status = 'skipped', note = 'ממתין יותר מיומיים: לא נפתח אוטומטית', done_at = now()
   where status = 'queued' and created_at < now() - interval '2 days';
  test := cfg.mode = 'test';
  for g in select * from public.wa_groups where status = 'queued' and due_at <= now() order by due_at limit 1 for update skip locked loop
    select * into l from public.app_leads where id = g.lead_id;
    if not found then
      update public.wa_groups set status = 'skipped', note = 'הלקוח לא נמצא', done_at = now() where lead_id = g.lead_id; continue;
    end if;
    tr  := private.wg_track(l);
    mem := private.wg_members(cfg, l, tr);
    ph  := private.vc_phone(l.data->>'phone');
    if not test and ph is null then
      update public.wa_groups set status = 'failed', note = 'אין ללקוח טלפון תקין', done_at = now() where lead_id = g.lead_id; continue;
    end if;
    if test and cfg.test_phone is null then
      update public.wa_groups set status = 'failed', note = 'חסר טלפון לבדיקה', done_at = now() where lead_id = g.lead_id; continue;
    end if;
    update public.wa_groups set status = 'sending', mode = cfg.mode, track = coalesce(tr->>'t', ''), project = coalesce(tr->>'p', ''),
           members = mem, tries = tries + 1, due_at = now() where lead_id = g.lead_id;
    items := items || jsonb_build_array(jsonb_build_object(
      'lead', g.lead_id, 'test', test,
      'name', left(case when test then 'בדיקה · ' else '' end || private.wg_fill(cfg.gname, l), 100),
      'desc', left(private.wg_fill(cfg.gdesc, l), 500),
      -- test: only Orel's phone. live: the client first (group is created with the client + seller), then the team
      'phones', case when test then jsonb_build_array('+972' || cfg.test_phone)
                     else jsonb_build_array('+972' || ph) || coalesce((select jsonb_agg('+972' || (m->>'phone')) from jsonb_array_elements(mem) m
                                                                      where m->>'phone' <> ph), '[]') end,
      'welcome', jsonb_strip_nulls(jsonb_build_array(nullif(btrim(private.wg_fill(cfg.welcome, l)), ''),
                                                     nullif(btrim(private.wg_fill(cfg.welcome2, l)), '')))));
    n := n + 1;
  end loop;
  return jsonb_build_object('mode', cfg.mode, 'items', items);
end $$;
revoke all on function public.wg_claim() from public, anon, authenticated;
grant execute on function public.wg_claim() to service_role;

create or replace function public.wg_done(p_lead text, p_ok boolean, p_group text, p_invite text, p_failed jsonb, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.wa_groups set status = case when p_ok then 'done' else 'failed' end,
         group_id = left(p_group, 120), invite = left(p_invite, 300), added = coalesce(p_failed, '[]'),
         note = left(coalesce(p_err, ''), 300), done_at = now()
   where lead_id = p_lead and status = 'sending';
end $$;
revoke all on function public.wg_done(text, boolean, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.wg_done(text, boolean, text, text, jsonb, text) to service_role;

-- ---------------------------------------------------------------- the screen (managers, 2FA)
create or replace function public.wg_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'admin', private.is_admin(),
    'cfg', (select jsonb_build_object('mode', c.mode, 'testPhone', coalesce('0' || c.test_phone, ''), 'delay', c.delay_min, 'addRep', c.add_rep,
                    'team', c.team, 'base', c.base, 'y2', c.y2, 'projects', c.projects, 'gname', c.gname, 'gdesc', c.gdesc,
                    'welcome', c.welcome, 'welcome2', c.welcome2, 'modeAt', c.mode_at,
                    'modeBy', (select p.full_name from public.profiles p where p.id = c.mode_by)) from public.wg_config c where c.id = 1),
    'list', coalesce((select jsonb_agg(jsonb_build_object('lead', g.lead_id, 'name', g.name, 'status', g.status, 'mode', g.mode, 'via', g.via,
                    'track', g.track, 'project', g.project, 'members', g.members, 'invite', g.invite, 'failed', g.added,
                    'note', g.note, 'at', g.created_at, 'done', g.done_at) order by g.created_at desc)
                     from (select * from public.wa_groups order by created_at desc limit 60) g), '[]')
  ) into res;
  return res;
end $$;
revoke all on function public.wg_admin() from public, anon;
grant execute on function public.wg_admin() to authenticated;

-- settings: managers. Mode: admin only.
create or replace function public.wg_set(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p ? 'team' then
    if jsonb_typeof(p->'team') <> 'array' or jsonb_array_length(p->'team') > 60 then raise exception 'bad_team' using errcode = '22023'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', left(btrim(x->>'id'), 40), 'name', left(btrim(x->>'name'), 60),
                                                 'phone', coalesce(private.vc_phone(x->>'phone'), ''))), '[]')
      into t from jsonb_array_elements(p->'team') x where coalesce(btrim(x->>'id'), '') <> '';
  end if;
  update public.wg_config c set
    team     = coalesce(t, c.team),
    base     = case when p ? 'base' then coalesce((select array_agg(left(x, 40)) from jsonb_array_elements_text(p->'base') x), '{}') else c.base end,
    y2       = case when p ? 'y2'   then coalesce((select array_agg(left(x, 40)) from jsonb_array_elements_text(p->'y2') x), '{}') else c.y2 end,
    projects = case when p ? 'projects' and jsonb_typeof(p->'projects') = 'object' then p->'projects' else c.projects end,
    add_rep  = coalesce((p->>'addRep')::boolean, c.add_rep),
    delay_min = coalesce(least(greatest((p->>'delay')::int, 0), 1440), c.delay_min),
    gname    = coalesce(left(nullif(btrim(p->>'gname'), ''), 100), c.gname),
    gdesc    = coalesce(left(p->>'gdesc', 500), c.gdesc),
    welcome  = coalesce(left(p->>'welcome', 2000), c.welcome),
    welcome2 = coalesce(left(p->>'welcome2', 2000), c.welcome2),
    updated_at = now(), updated_by = auth.uid()
  where c.id = 1;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wg_config', '1', jsonb_build_object('keys', (select jsonb_agg(k) from jsonb_object_keys(p) k)));
end $$;
revoke all on function public.wg_set(jsonb) from public, anon;
grant execute on function public.wg_set(jsonb) to authenticated;

create or replace function public.wg_set_mode(p_mode text, p_test_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := private.vc_phone(p_test_phone); old text;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_mode not in ('off', 'test', 'live') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_mode = 'test' and ph is null then raise exception 'test_phone' using errcode = '22023'; end if;
  select mode into old from public.wg_config where id = 1;
  update public.wg_config set mode = p_mode, test_phone = coalesce(ph, test_phone), mode_at = now(), mode_by = auth.uid(), updated_at = now() where id = 1;
  -- going live: what waited during off/test is not opened for real now (no surprise batch); a manager can re-queue by hand
  if p_mode = 'live' and old <> 'live' then
    update public.wa_groups set status = 'skipped', note = 'נסגר במעבר למצב חי', done_at = now() where status = 'queued';
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wg_config', '1', jsonb_build_object('mode', p_mode, 'from', old));
  return jsonb_build_object('mode', p_mode);
end $$;
revoke all on function public.wg_set_mode(text, text) from public, anon;
grant execute on function public.wg_set_mode(text, text) to authenticated;

-- open (or re-open after a failure/skip) a group for one client by hand. Managers only, client must exist.
create or replace function public.wg_queue(p_lead text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads; who text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.app_leads where id = p_lead;
  if not found then raise exception 'no_lead' using errcode = '22023'; end if;
  if exists (select 1 from public.wa_groups where lead_id = p_lead and status in ('done', 'sending')
              and coalesce(mode, '') = 'live') then raise exception 'already' using errcode = '22023'; end if;
  select coalesce(p.full_name, 'מנהל') into who from public.profiles p where p.id = auth.uid();
  delete from public.wa_groups where lead_id = p_lead and status in ('failed', 'skipped', 'queued', 'done');
  insert into public.wa_groups(lead_id, name, phone, rep, via, due_at)
  values (l.id, left(btrim(coalesce(l.data->>'name', '')), 80), coalesce(private.vc_phone(l.data->>'phone'), ''),
          coalesce(nullif(l.rep, ''), l.data->>'rep'), left(coalesce(who, 'מנהל'), 60), now());
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wg_queue(text) from public, anon;
grant execute on function public.wg_queue(text) to authenticated;

notify pgrst, 'reload schema';
commit;
