-- 0182 תדריך לפני פגישה לכל פגישה עם לקוח, וההתראה למי שמנהל את הפגישה (Orel 2026-11-30).
-- Why בר מיירה got no brief: her meeting was set in the app and written to Fireberry. The Fireberry copy came back with no
-- client and no type, and meet_dash_all then shows only that copy (it hides the app row when a Fireberry row with the same
-- owner sits within an hour). The schedule needs a client, so it skipped the meeting.
-- Now:
--   1. Meetings come from private.mb_meets: app meetings (always with a client) + Fireberry meetings that have a client.
--      Calendar items with no client (שיעור, אימון, ישיבת צוות) still get no brief.
--   2. Every owner and every meeting type (mb_cfg.who / atypes empty = all). Once per client per meeting (±60 min).
--   3. The notification goes to whoever runs the meeting (owner; no owner or an outside name: the client's seller).
--   4. Everyone who sees the client card can open the brief (was: managers + Mor/Snir/Shon).
--   5. The meeting subject goes to the AI, so a meeting other than אפיון / תכנון gets a fitting brief.
-- Nothing is sent to the client. Turning off stays: update public.mb_cfg set on_ = false where id = 1;
begin;

alter table public.meet_brief add column if not exists subj text;
update public.mb_cfg set who = '{}', atypes = '{}', updated_at = now() where id = 1;

-- the client meetings between p_from and p_to (app ones first: they always know the client)
create or replace function private.mb_meets(p_from timestamptz, p_to timestamptz)
returns table(lead_id text, mkey text, start_at timestamptz, atype text, owner text, subject text, from_app boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, 'app-' || a.id::text, a.start_at, a.atype, a.owner, a.subject, true
    from public.app_meets a join public.app_leads l on l.id = private.lead_alias(a.lead_id)
   where a.status <> 'cancel' and a.start_at > p_from and a.start_at <= p_to
     -- its Fireberry copy was cancelled there (a copy with no client: same owner and the same start, within 5 minutes)
     and not exists (select 1 from private.meet_dash_all d where not d.from_app and d.status = '2' and d.owner is not distinct from a.owner
                        and case when d.lead is null then abs(extract(epoch from d.start_at - a.start_at)) <= 300
                                 else private.lead_alias(d.lead) = l.id
                                      and d.start_at between a.start_at - interval '60 minutes' and a.start_at + interval '60 minutes' end)
  union all
  select l.id, d.fb_id, d.start_at, d.atype, d.owner, d.subject, false
    from private.meet_dash_all d join public.app_leads l on l.id = private.lead_alias(d.lead)
   where not d.from_app and d.status = '3' and d.lead is not null and d.start_at > p_from and d.start_at <= p_to
$$;

-- who may use the button: managers always; once on, everyone in cfg.who (empty = everyone allowed in the app)
create or replace function private.mb_can() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (private.is_manager()
    or exists (select 1 from public.mb_cfg c where c.id = 1 and c.on_ and (cardinality(c.who) = 0 or c.who && private.my_personas())))
$$;

-- button: build a brief now (for the client's next meeting if there is one)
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
  select x.atype, x.owner, x.start_at, x.subject into m from private.mb_meets(now() - interval '2 hours', now() + interval '120 days') x
   where x.lead_id = p_lead order by x.start_at, x.from_app desc limit 1;
  insert into public.meet_brief(lead_id, meet_key, meet_at, atype, owner, subj, src, by_uid)
  values (p_lead, 'btn:' || gen_random_uuid(), m.start_at, m.atype, m.owner, m.subject, 'btn', auth.uid()) returning id into nid;
  perform private.mb_kick();
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

-- schedule (every 5 minutes): a brief for every client meeting that starts within lead_min minutes, once per client + meeting
create or replace function private.mb_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare c public.mb_cfg; n int := 0;
begin
  select * into c from public.mb_cfg where id = 1;
  if c.on_ then
    insert into public.meet_brief(lead_id, meet_key, meet_at, atype, owner, subj, src)
    select distinct on (m.lead_id) m.lead_id, m.mkey || ':' || extract(epoch from m.start_at)::bigint, m.start_at, m.atype, m.owner, m.subject, 'auto'
      from private.mb_meets(now(), now() + make_interval(mins => c.lead_min)) m
     where (cardinality(c.who) = 0 or m.owner = any(c.who)) and (cardinality(c.atypes) = 0 or m.atype = any(c.atypes))
       -- the same meeting seen twice (app + Fireberry) or already briefed: once
       and not exists (select 1 from public.meet_brief b where b.lead_id = m.lead_id and b.src = 'auto'
                          and b.meet_at between m.start_at - interval '60 minutes' and m.start_at + interval '60 minutes')
     order by m.lead_id, m.start_at, m.from_app desc
    on conflict (lead_id, meet_key) do nothing;
    get diagnostics n = row_count;
  end if;
  update public.meet_brief set status = 'queued' where status = 'run' and created_at < now() - interval '10 minutes' and tries < 2;
  update public.meet_brief set status = 'queued' where status = 'error' and tries < 2 and created_at < now() - interval '10 minutes'
     and created_at > now() - interval '3 hours';
  if exists (select 1 from public.meet_brief where status = 'queued') then perform private.mb_kick(); end if;
  return n;
end $$;

-- takes ONE waiting brief and returns everything the AI may read about the client (as 0148b + the meeting subject)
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
    'id', b.id, 'src', b.src, 'meet_at', b.meet_at, 'atype', b.atype, 'owner', b.owner, 'owner_name', private.mb_pname(b.owner), 'subj', b.subj,
    'lead', jsonb_build_object('id', b.lead_id, 'name', d->>'name', 'stage', d->>'stage', 'source', d->>'source', 'goal', d->>'goal',
       'budget', d->'budget', 'family', d->>'family', 'job', d->>'job', 'address', d->>'address', 'birth', d->>'birth',
       'rep', private.mb_pname(d->>'rep'), 'coord', private.mb_pname(d->>'coord'),
       'signed', exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d->'contracts') = 'array' then d->'contracts' else '[]' end) x where x->>'status' = 'signed'),
       'flight', d->'flight', 'want', d->'want'),
    'q', d->'q',
    'qs', (select s.data from public.app_state s where s.key = 'qs'),
    -- earlier questionnaire versions: old answers (a question removed since) still get their Hebrew question + answer
    'qs_more', (select coalesce(jsonb_agg(q), '[]') from public.app_state s, jsonb_array_elements(s.data) q
                 where s.key in ('qs_emo2', 'qs_fillout', 'qs_old') and jsonb_typeof(s.data) = 'array'),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('t', n->>'t', 'at', n->>'at', 'who', private.mb_pname(n->>'p'), 'ch', n->>'ch',
                      'x', left(n->>'x', 3000)) order by o), '[]')
                from (select n, o from jsonb_array_elements(case when jsonb_typeof(d->'notes') = 'array' then d->'notes' else '[]' end) with ordinality e(n, o)
                       where coalesce(btrim(n->>'x'), '') <> ''
                         -- Fireberry system lines ("X: סטטוס השתנה מ:... ל:...", a bare phone number) say nothing about the client
                         and n->>'x' !~ '^[^:\n]{1,40}:\s*[^\n]*השתנה מ:[^\n]*$'
                         and n->>'x' !~ '^[^:\n]{1,40}:\s*\+?[0-9][0-9 -]{7,14}\s*$'
                       order by o desc limit 60) q),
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
declare b public.meet_brief; c public.mb_cfg; nm text; who text; sent int := 0;
begin
  select * into b from public.meet_brief where id = (p->>'id')::bigint for update;
  if b.id is null then raise exception 'unknown brief'; end if;
  if p->>'status' not in ('done', 'error') then raise exception 'bad status'; end if;
  update public.meet_brief set status = p->>'status', brief = coalesce(p->'brief', brief), plan = coalesce(p->'plan', plan),
         n_src = coalesce(p->'n', n_src), model = coalesce(nullif(p->>'model', ''), model), error = left(p->>'error', 500),
         done_at = case when p->>'status' = 'done' then now() end
   where id = b.id;
  select * into c from public.mb_cfg where id = 1;
  -- the automatic brief: one notification to whoever runs the meeting (no owner / an outside name: the client's seller)
  select coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח'),
         case when b.owner is not null and b.owner !~ '^x:' then b.owner else nullif(l.data->>'rep', '') end
    into nm, who from public.app_leads l where l.id = b.lead_id;
  if p->>'status' = 'done' and b.src = 'auto' and c.on_ and who is not null then
    sent := private.nf_send('brief', 'brief:' || b.id, array[who], b.lead_id,
              '📋 התדריך לפגישה עם ' || nm || ' מוכן', 'הפגישה ב־' || private.nf_hm(b.meet_at) || '. בכרטיס הלקוח: "תדריך לפגישה"',
              '/#client-' || b.lead_id);
  end if;
  return jsonb_build_object('ok', true, 'sent', sent);
end $$;

revoke all on function private.mb_meets(timestamptz, timestamptz), private.mb_tick(), private.mb_can() from public, anon, authenticated;
revoke all on function public.mb_next(), public.mb_save(jsonb) from public, anon, authenticated;
grant execute on function public.mb_next(), public.mb_save(jsonb) to service_role;
grant execute on function public.mb_request(text) to authenticated;
notify pgrst, 'reload schema';
commit;

select jsonb_build_object('on', c.on_, 'who', c.who, 'atypes', c.atypes,
  'next_24h', (select count(*) from private.mb_meets(now(), now() + interval '24 hours'))) as result from public.mb_cfg c where c.id = 1;
