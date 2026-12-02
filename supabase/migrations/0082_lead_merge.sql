-- 0082: merge two cards of the same person (Orel 2026-11-23: "כשיש במערכת 'ליד כפול' תיתן אופציה ללחוץ על זה לראות את
-- הליד הישן + לעשות מיזוג ביניהם").
--
-- Who: managers only (private.is_manager() = Orel, Or), after a confirmation in the app. Same phone number only.
-- What happens: one card stays ("keep"), the other ("drop") is folded into it:
--   * notes, tasks, card notes (cnotes), agreements: everything of drop is added to keep (nothing that keep has is lost)
--   * the meeting: the newer one stays on the card, the other is written as a note
--   * empty fields on keep (email, budget, goal, financial data...) are filled from drop; keep's own values are never replaced
--   * WhatsApp, calls, AI call reviews, click-to-call, booked meetings, questionnaire answers, suppliers, e-sign tracking,
--     reschedule requests, Instagram / Meta lead rows: re-pointed to keep
--   * keep.data.mergedFrom remembers where drop came from (source, created, status), plus a note on the card
--   * status, rep and coordinator stay those of keep
-- Undo: the merge goes to the recycle bin (app_trash kind 'merge'); "שחזור" splits the two cards back exactly
--   (what keep got from drop goes back, what the team added to keep since stays on keep).
-- Fireberry: never written. Its mirror tables (fb_lead_facts, fb_meet_facts, fb_deal_facts, ...) are not changed, so every
--   count, KPI and conversion stays exactly as Fireberry has it. A Fireberry account that was folded away:
--     - does not come back as its own card on the next sync (private.del_marks, as for a deleted lead)
--     - its NEW notes and meetings from Fireberry go to the card that stayed (fb_apply below, via private.lead_merges)
--     - its deals / bought-flat date and meeting prompts show on the card that stayed (lead_deals, lead_bought, mc_due, cal_team)
begin;

alter table public.app_trash drop constraint if exists app_trash_kind_check;
alter table public.app_trash add constraint app_trash_kind_check check (kind in ('lead', 'note', 'task', 'meet', 'contract', 'merge'));

create table if not exists private.lead_merges (
  src text primary key,              -- the card that was folded away
  into_id text not null,             -- the card it lives in now
  trash_id bigint,
  at timestamptz not null default now(),
  by_user uuid default auth.uid()
);
create index if not exists lead_merges_into on private.lead_merges (into_id);
alter table private.lead_merges enable row level security;
revoke all on private.lead_merges from public, anon, authenticated;

-- the card a lead id lives in now (itself when it was never merged). Plain SQL, called from security-definer functions.
create or replace function private.lead_alias(p text) returns text language sql stable as $$
  select coalesce((select m.into_id from private.lead_merges m where m.src = p), p)
$$;
revoke all on function private.lead_alias(text) from public, anon, authenticated;

create or replace function private.lm_phone(p text) returns text language sql immutable set search_path = '' as $$
  select case when length(d) >= 9 then right(d, 9) else '' end
    from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^972', '') d) x
$$;
create or replace function private.lm_start(m jsonb) returns text language sql immutable set search_path = '' as $$
  select case when m is null or jsonb_typeof(m) <> 'object' then null
              else coalesce(nullif(m->>'fbStart', ''), nullif(coalesce(m->>'date', '') || 'T' || coalesce(nullif(m->>'time', ''), '00:00'), 'T00:00')) end
$$;
create or replace function private.lm_empty(v jsonb) returns boolean language sql immutable set search_path = '' as $$
  select v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '{}'::jsonb or v = '[]'::jsonb
$$;
create or replace function private.lm_note(p_txt text) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('t', to_char(now() at time zone 'Asia/Jerusalem', 'DD.MM, HH24:MI'), 'x', p_txt,
                            'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'ch', 'sys')
$$;
create or replace function private.lm_sort(n jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce((select jsonb_agg(x order by coalesce(x->>'at', '9999'), o) from jsonb_array_elements(coalesce(n, '[]')) with ordinality e(x, o)), '[]')
$$;

-- side tables that point at a lead: table, lead column, primary key expression, extra condition (unique per lead)
create or replace function private.lm_tables() returns table(t text, c text, pk text, cond text) language sql immutable set search_path = '' as $$
  values ('wa_messages', 'lead_id', 'x.msg_id::text', ''),
         ('vc_calls', 'lead_id', 'x.call_id::text || ''|'' || x.cdr_type::text', ''),
         ('vc_call_ai', 'lead_id', 'x.call_id::text || ''|'' || x.cdr_type::text', ''),
         ('c2c_log', 'lead_id', 'x.id::text', ''),
         ('app_meets', 'lead_id', 'x.id::text', ''),
         ('es_requests', 'lead_id', 'x.sid::text', ''),
         ('q_answers', 'lead', 'x.id::text', ''),
         ('book_reqs', 'lead', 'x.id::text', ''),
         ('meet_checks', 'lead', 'x.fb_id::text', ''),
         ('client_suppliers', 'lead', 'x.id::text', ''),
         ('wa_resched', 'lead', 'x.id::text', ''),
         ('ig_inbox', 'lead_id', 'x.id::text', ''),
         ('meta_leads', 'lead_id', 'x.id::text', ''),
         ('deal_alerts', 'lead_id', 'x.id::text', 'and not exists (select 1 from public.deal_alerts y where y.lead_id = $1 and y.kind = x.kind)'),
         ('wa_groups', 'lead_id', 'x.lead_id::text', 'and not exists (select 1 from public.wa_groups y where y.lead_id = $1)')
$$;

-- ---------------------------------------------------------------- merge
create or replace function public.mgr_merge(p_keep text, p_drop text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k jsonb; d jsonb; nk jsonb; nm_k text; nm_d text; me text := private.my_name();
        addn jsonb; addt jsonb; addc jsonb; addk jsonb; sysn jsonb; mnote jsonb := null; km jsonb; dm jsonb; meet_sw boolean := false;
        f text; filled jsonb := '{}'; mv jsonb := '{}'; ids jsonb; r record; tid bigint; flat jsonb; v_src text; cr text; info text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then raise exception 'same' using errcode = '22023'; end if;
  perform 1 from public.app_leads l where l.id in (p_keep, p_drop) order by l.id for update;
  select l.data into k from public.app_leads l where l.id = p_keep;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select l.data into d from public.app_leads l where l.id = p_drop;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if private.lm_phone(k->>'phone') = '' or private.lm_phone(k->>'phone') <> private.lm_phone(d->>'phone') then
    raise exception 'not_dup' using errcode = '22023';   -- only cards with the same phone number
  end if;
  nm_k := left(coalesce(nullif(k->>'name', ''), p_keep), 80);
  nm_d := left(coalesce(nullif(d->>'name', ''), p_drop), 80);
  v_src := coalesce(nullif(d->>'srcLabel', ''), nullif(d->'fb'->>'srcName', ''), nullif(d->>'source', ''), '');
  cr := coalesce(nullif(d->'fb'->>'createdAt', ''), nullif(d->>'createdAt', ''), nullif(d->>'created', ''), '');

  -- notes / tasks / card notes / agreements of drop that keep does not have yet
  addn := coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(case when jsonb_typeof(d->'notes') = 'array' then d->'notes' else '[]' end) with ordinality x(n, i)
           where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k->'notes') = 'array' then k->'notes' else '[]' end) y(m) where private.note_key(m) = private.note_key(n))), '[]');
  addt := coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(case when jsonb_typeof(d->'tasks') = 'array' then d->'tasks' else '[]' end) with ordinality x(n, i)
           where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k->'tasks') = 'array' then k->'tasks' else '[]' end) y(m) where coalesce(m->>'id', md5(m::text)) = coalesce(n->>'id', md5(n::text)))), '[]');
  addc := coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(case when jsonb_typeof(d->'cnotes') = 'array' then d->'cnotes' else '[]' end) with ordinality x(n, i)
           where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k->'cnotes') = 'array' then k->'cnotes' else '[]' end) y(m) where m = n)), '[]');
  addk := coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(case when jsonb_typeof(d->'contracts') = 'array' then d->'contracts' else '[]' end) with ordinality x(n, i)
           where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k->'contracts') = 'array' then k->'contracts' else '[]' end) y(m) where coalesce(m->>'id', md5(m::text)) = coalesce(n->>'id', md5(n::text)))), '[]');

  nk := k;
  -- the meeting: the newer one stays on the card; the other one is kept as a note
  km := case when jsonb_typeof(k->'meet') = 'object' then k->'meet' end;
  dm := case when jsonb_typeof(d->'meet') = 'object' then d->'meet' end;
  if dm is not null then
    if km is null or coalesce(private.lm_start(dm), '') > coalesce(private.lm_start(km), '') then
      nk := nk || jsonb_build_object('meet', dm) || case when d ? 'mst' then jsonb_build_object('mst', d->'mst') else '{}'::jsonb end;
      if not (d ? 'mst') then nk := nk - 'mst'; end if;
      meet_sw := true;
      if km is not null then
        mnote := private.lm_note('פגישה קודמת של הכרטיס (לפני המיזוג): ' || coalesce(km->>'date', '') || ' ' || coalesce(km->>'time', '')
                                 || coalesce(' · ' || nullif(km->>'subject', ''), '') || coalesce(' · סטטוס: ' || nullif(k->>'mst', ''), ''));
      end if;
    else
      mnote := private.lm_note('פגישה מהכרטיס שמוזג (' || nm_d || '): ' || coalesce(dm->>'date', '') || ' ' || coalesce(dm->>'time', '')
                               || coalesce(' · ' || nullif(dm->>'subject', ''), '') || coalesce(' · סטטוס: ' || nullif(d->>'mst', ''), ''));
    end if;
  end if;

  -- empty fields on keep are filled from drop (keep's own values are never replaced)
  foreach f in array array['email', 'budget', 'goal', 'deal', 'fp', 'flight', 'ftrk', 'lq', 'prod', 'p', 'sched', 'ig', 'q'] loop
    if private.lm_empty(nk->f) and not private.lm_empty(d->f) then
      filled := filled || jsonb_build_object(f, case when k ? f then k->f else 'null'::jsonb end);
      nk := nk || jsonb_build_object(f, d->f);
    end if;
  end loop;
  if coalesce(d->>'inqAt', '') > coalesce(nk->>'inqAt', '') then
    filled := filled || jsonb_build_object('inqAt', case when k ? 'inqAt' then k->'inqAt' else 'null'::jsonb end);
    nk := nk || jsonb_build_object('inqAt', d->'inqAt');
  end if;

  info := '🔗 מוזג לכרטיס הזה: ' || nm_d || coalesce(' · מקור: ' || nullif(v_src, ''), '')
          || coalesce(' · נוצר ' || nullif(to_char(private.fb_ts(cr) at time zone 'Asia/Jerusalem', 'DD/MM/YYYY'), ''), '')
          || ' · ' || jsonb_array_length(addn) || ' הערות, ' || jsonb_array_length(addt) || ' משימות · ע"י ' || coalesce(me, 'מנהל');
  sysn := private.lm_note(info) || jsonb_build_object('merge', p_drop);
  nk := jsonb_set(nk, '{notes}', private.lm_sort((case when jsonb_typeof(k->'notes') = 'array' then k->'notes' else '[]' end) || addn
                                                 || case when mnote is not null then jsonb_build_array(mnote) else '[]' end || jsonb_build_array(sysn)));
  if jsonb_array_length(addt) > 0 then nk := jsonb_set(nk, '{tasks}', (case when jsonb_typeof(k->'tasks') = 'array' then k->'tasks' else '[]' end) || addt); end if;
  if jsonb_array_length(addc) > 0 then nk := jsonb_set(nk, '{cnotes}', (case when jsonb_typeof(k->'cnotes') = 'array' then k->'cnotes' else '[]' end) || addc); end if;
  if jsonb_array_length(addk) > 0 then nk := jsonb_set(nk, '{contracts}', (case when jsonb_typeof(k->'contracts') = 'array' then k->'contracts' else '[]' end) || addk); end if;
  nk := nk || jsonb_build_object('mergedFrom', (case when jsonb_typeof(k->'mergedFrom') = 'array' then k->'mergedFrom' else '[]' end) || jsonb_build_array(jsonb_build_object(
          'id', p_drop, 'name', d->>'name', 'phone', d->>'phone', 'src', v_src, 'created', cr, 'stage', d->>'stage', 'fbStatus', d->'fb'->>'status',
          'rep', d->>'rep', 'coord', d->>'coord', 'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', me)));

  -- WhatsApp, calls, meetings booked here, questionnaire, suppliers... now belong to keep (app_meets must move before the delete)
  for r in select * from private.lm_tables() loop
    execute format('with u as (update public.%I x set %I = $1 where x.%I = $2 %s returning (%s) p) select coalesce(jsonb_agg(p), ''[]''::jsonb) from u',
                   r.t, r.c, r.c, r.cond, r.pk) into ids using p_keep, p_drop;
    if jsonb_array_length(ids) > 0 then mv := mv || jsonb_build_object(r.t, ids); end if;
  end loop;

  insert into public.app_trash(kind, lead_id, label, data, extra, deleted_by_name)
  values ('merge', p_drop, left(nm_d || ' ← מוזג לתוך ' || nm_k, 120), d,
          jsonb_build_object('into', p_keep, 'intoName', nm_k, 'before', k, 'filled', filled, 'meetSw', meet_sw, 'moved', mv,
                             'added', jsonb_build_object(
                               'notes', coalesce((select jsonb_agg(private.note_key(n)) from jsonb_array_elements(addn) n), '[]'),
                               'sys', jsonb_build_array(private.note_key(sysn)) || case when mnote is not null then jsonb_build_array(private.note_key(mnote)) else '[]' end,
                               'tasks', coalesce((select jsonb_agg(coalesce(n->>'id', md5(n::text))) from jsonb_array_elements(addt) n), '[]'),
                               'cnotes', coalesce((select jsonb_agg(md5(n::text)) from jsonb_array_elements(addc) n), '[]'),
                               'contracts', coalesce((select jsonb_agg(coalesce(n->>'id', md5(n::text))) from jsonb_array_elements(addk) n), '[]'))),
          me)
  returning id into tid;

  -- cards that were merged into drop earlier now point at keep
  with u as (update private.lead_merges m set into_id = p_keep where m.into_id = p_drop returning m.src s) select coalesce(jsonb_agg(u.s), '[]') into flat from u;
  update public.app_trash set extra = extra || jsonb_build_object('flat', flat) where id = tid;
  insert into private.lead_merges(src, into_id, trash_id) values (p_drop, p_keep, tid)
    on conflict (src) do update set into_id = excluded.into_id, trash_id = excluded.trash_id, at = now(), by_user = auth.uid();

  perform set_config('myside.merge', '1', true);
  delete from public.app_leads where id = p_drop;            -- remembered in del_marks: the sync does not bring it back
  update public.app_leads set data = nk where id = p_keep;   -- no "new closing" alert, no automation (myside.merge)
  perform set_config('myside.merge', '', true);

  return jsonb_build_object('ok', true, 'keep', p_keep, 'drop', p_drop, 'trash', tid,
                            'data', (select l.data from public.app_leads l where l.id = p_keep));
end $$;

-- ---------------------------------------------------------------- undo a merge (called from mgr_restore)
create or replace function private.mgr_unmerge(t public.app_trash) returns void
language plpgsql security definer set search_path = '' as $$
declare ki text := t.extra->>'into'; k jsonb; nk jsonb; dd jsonb := t.data; bf jsonb := t.extra->'before'; a jsonb := t.extra->'added';
        keys jsonb; fwd jsonb; f text; r record; km jsonb; dmeet jsonb;
begin
  select l.data into k from public.app_leads l where l.id = ki for update;
  if not found then raise exception 'lead_gone' using errcode = 'P0002'; end if;
  if exists (select 1 from public.app_leads where id = t.lead_id) then raise exception 'exists' using errcode = '23505'; end if;
  keys := coalesce(a->'notes', '[]') || coalesce(a->'sys', '[]');
  nk := k;
  -- notes: what came from drop (and Fireberry notes of drop's account that arrived after the merge) go back
  fwd := coalesce((select jsonb_agg(n - 'mfrom' order by i) from jsonb_array_elements(coalesce(k->'notes', '[]')) with ordinality x(n, i)
                    where n->>'mfrom' = t.lead_id), '[]');
  nk := jsonb_set(nk, '{notes}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(coalesce(k->'notes', '[]')) with ordinality x(n, i)
          where not (keys ? private.note_key(n)) and coalesce(n->>'mfrom', '') <> t.lead_id), '[]'));
  if jsonb_array_length(fwd) > 0 then
    dd := jsonb_set(dd, '{notes}', private.lm_sort(coalesce(dd->'notes', '[]') || coalesce((select jsonb_agg(n) from jsonb_array_elements(fwd) n
            where not exists (select 1 from jsonb_array_elements(coalesce(dd->'notes', '[]')) m where private.note_key(m) = private.note_key(n))), '[]')));
  end if;
  -- tasks / agreements: drop gets back its own, in their current state (done, signed...) ; card notes back as they were
  if jsonb_array_length(coalesce(a->'tasks', '[]')) > 0 then
    dd := jsonb_set(dd, '{tasks}', coalesce((select jsonb_agg(coalesce((select c from jsonb_array_elements(coalesce(k->'tasks', '[]')) c
            where coalesce(c->>'id', md5(c::text)) = coalesce(o->>'id', md5(o::text)) limit 1), o) order by i)
            from jsonb_array_elements(coalesce(dd->'tasks', '[]')) with ordinality x(o, i)), '[]'));
    nk := jsonb_set(nk, '{tasks}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(coalesce(k->'tasks', '[]')) with ordinality x(n, i)
            where not (a->'tasks' ? coalesce(n->>'id', md5(n::text)))), '[]'));
  end if;
  if jsonb_array_length(coalesce(a->'contracts', '[]')) > 0 then
    dd := jsonb_set(dd, '{contracts}', coalesce((select jsonb_agg(coalesce((select c from jsonb_array_elements(coalesce(k->'contracts', '[]')) c
            where coalesce(c->>'id', md5(c::text)) = coalesce(o->>'id', md5(o::text)) limit 1), o) order by i)
            from jsonb_array_elements(coalesce(dd->'contracts', '[]')) with ordinality x(o, i)), '[]'));
    nk := jsonb_set(nk, '{contracts}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(coalesce(k->'contracts', '[]')) with ordinality x(n, i)
            where not (a->'contracts' ? coalesce(n->>'id', md5(n::text)))), '[]'));
  end if;
  if jsonb_array_length(coalesce(a->'cnotes', '[]')) > 0 then
    nk := jsonb_set(nk, '{cnotes}', coalesce((select jsonb_agg(n order by i) from jsonb_array_elements(coalesce(k->'cnotes', '[]')) with ordinality x(n, i)
            where not (a->'cnotes' ? md5(n::text))), '[]'));
  end if;
  -- filled fields go back to empty, unless someone changed them since
  for f in select jsonb_object_keys(coalesce(t.extra->'filled', '{}')) loop
    if nk->f is not distinct from dd->f then
      if (t.extra->'filled'->f) = 'null'::jsonb and not (bf ? f) then nk := nk - f; else nk := nk || jsonb_build_object(f, t.extra->'filled'->f); end if;
    end if;
  end loop;
  -- the meeting: when the card still shows drop's meeting (or a newer one of drop's Fireberry account), keep's own comes back
  km := case when jsonb_typeof(nk->'meet') = 'object' then nk->'meet' end;
  if km is not null and (((t.extra->>'meetSw')::boolean and private.meet_key(km) = private.meet_key(dd->'meet'))
                         or exists (select 1 from public.fb_meet_facts m where m.lead = t.lead_id and lower(m.fb_id) = lower(coalesce(km->>'fbId', '')))) then
    if private.meet_key(km) <> coalesce(private.meet_key(dd->'meet'), '') then dmeet := km; end if;
    nk := nk - 'meet' - 'mst';
    if jsonb_typeof(bf->'meet') = 'object' then nk := nk || jsonb_build_object('meet', bf->'meet') || case when bf ? 'mst' then jsonb_build_object('mst', bf->'mst') else '{}'::jsonb end; end if;
    if dmeet is not null then dd := dd || jsonb_build_object('meet', dmeet, 'mst', k->'mst'); end if;
  end if;
  if jsonb_typeof(nk->'mergedFrom') = 'array' then
    nk := nk || jsonb_build_object('mergedFrom', coalesce((select jsonb_agg(m) from jsonb_array_elements(nk->'mergedFrom') m where m->>'id' <> t.lead_id), '[]'));
    if jsonb_array_length(nk->'mergedFrom') = 0 then nk := nk - 'mergedFrom'; end if;
  end if;

  delete from private.lead_merges where src = t.lead_id;
  update private.lead_merges set into_id = t.lead_id where src in (select jsonb_array_elements_text(coalesce(t.extra->'flat', '[]'))) and into_id = ki;
  delete from private.del_marks where lead_id = t.lead_id and kind = 'lead';

  perform set_config('myside.restore', '1', true);
  perform set_config('myside.merge', '1', true);
  insert into public.app_leads(id, data) values (t.lead_id, dd);
  if not exists (select 1 from public.app_leads where id = t.lead_id) then raise exception 'restore_failed'; end if;
  -- side rows back to drop (after its card exists again: app_meets has a foreign key)
  for r in select * from private.lm_tables() loop
    if t.extra->'moved' ? r.t then
      execute format('update public.%I x set %I = $2 where x.%I = $1 and (%s) in (select jsonb_array_elements_text($3))', r.t, r.c, r.c, r.pk)
        using ki, t.lead_id, t.extra->'moved'->r.t;
    end if;
  end loop;
  update public.app_leads set data = nk where id = ki;
  perform set_config('myside.merge', '', true);
  perform set_config('myside.restore', '', true);
end $$;
revoke all on function private.mgr_unmerge(public.app_trash) from public, anon, authenticated;

-- mgr_restore (0059) + the 'merge' kind
create or replace function public.mgr_restore(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.app_trash; d jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into t from public.app_trash where id = p_id and restored_at is null for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  if t.kind = 'merge' then
    perform private.mgr_unmerge(t);
    update public.app_trash set restored_at = now(), restored_by = auth.uid() where id = p_id;
    return jsonb_build_object('ok', true, 'kind', 'merge', 'lead', t.lead_id, 'into', t.extra->>'into',
                              'data', (select l.data from public.app_leads l where l.id = t.lead_id),
                              'intoData', (select l.data from public.app_leads l where l.id = t.extra->>'into'));
  elsif t.kind = 'lead' then
    delete from private.del_marks where lead_id = t.lead_id and kind = 'lead';
    if exists (select 1 from public.app_leads where id = t.lead_id) then raise exception 'exists' using errcode = '23505'; end if;
    perform set_config('myside.restore', '1', true);
    insert into public.app_leads(id, data) values (t.lead_id, t.data);
    perform set_config('myside.restore', '', true);
  else
    select l.data into d from public.app_leads l where l.id = t.lead_id for update;
    if not found then raise exception 'lead_gone' using errcode = 'P0002'; end if;
    if t.kind = 'note' then
      if jsonb_typeof(t.data) = 'object' then
        delete from private.del_marks where lead_id = t.lead_id and kind = 'note' and k = private.note_key(t.data);
        d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(t.data));
      end if;
      if t.extra ? 'cnote' then
        delete from private.del_marks where lead_id = t.lead_id and kind = 'cnote' and k = md5((t.extra->'cnote')::text);
        d := jsonb_set(d, '{cnotes}', coalesce(d->'cnotes', '[]') || jsonb_build_array(t.extra->'cnote'));
      end if;
    elsif t.kind = 'task' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'task' and k = coalesce(t.data->>'id', md5(t.data::text));
      d := jsonb_set(d, '{tasks}', coalesce(d->'tasks', '[]') || jsonb_build_array(t.data));
    elsif t.kind = 'meet' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'meet' and k = private.meet_key(t.data->'meet');
      if d->'meet' is null or jsonb_typeof(d->'meet') <> 'object' then
        d := d || jsonb_build_object('meet', t.data->'meet') || case when t.data->'mst' is not null and jsonb_typeof(t.data->'mst') <> 'null' then jsonb_build_object('mst', t.data->'mst') else '{}'::jsonb end;
      end if;
    elsif t.kind = 'contract' then
      delete from private.del_marks where lead_id = t.lead_id and kind = 'contract' and k = coalesce(t.data->>'id', md5(t.data::text));
      if t.extra ? 'es' then
        insert into public.es_requests select * from jsonb_populate_recordset(null::public.es_requests, t.extra->'es') on conflict do nothing;
      end if;
      d := jsonb_set(d, '{contracts}', jsonb_build_array(t.data) || coalesce(d->'contracts', '[]'));
    end if;
    update public.app_leads set data = d where id = t.lead_id;
  end if;
  update public.app_trash set restored_at = now(), restored_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true, 'kind', t.kind, 'lead', t.lead_id,
                            'data', (select l.data from public.app_leads l where l.id = t.lead_id));
end $$;

-- a merged-away card is not a deleted card: no second bin row, automations stop with their own reason
create or replace function private.app_leads_on_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return old; end if;
  if current_setting('myside.merge', true) = '1' then
    insert into private.del_marks(lead_id, kind, k) values (old.id, 'lead', '') on conflict do nothing;
    begin perform private.aw_stop(old.id, null, null, false, 'מוזג לכרטיס אחר'); exception when others then null; end;
    return old;
  end if;
  insert into public.app_trash(kind, lead_id, label, data, deleted_by_name)
  values ('lead', old.id, left(coalesce(nullif(old.data->>'name', ''), old.id), 120), old.data, private.my_name());
  insert into private.del_marks(lead_id, kind, k) values (old.id, 'lead', '') on conflict do nothing;
  begin perform private.aw_stop(old.id, null, null, false, 'הלקוח נמחק'); exception when others then null; end;
  return old;
end $$;

-- merging / un-merging is not a new closing: no invoice alert (agreements and deal data move between the two cards).
-- One line is added at the top of the live deal_on_lead (whatever version it is), right after its insert check.
do $do$
declare src text := pg_get_functiondef('private.deal_on_lead()'::regprocedure);
        anchor text := 'if tg_op <> ''UPDATE'' then return null; end if;';
begin
  if position('myside.merge' in src) = 0 then
    if position(anchor in src) = 0 then raise exception '0082: deal_on_lead has changed, update this migration'; end if;
    execute replace(src, anchor, anchor || E'\n  if current_setting(''myside.merge'', true) = ''1'' then return null; end if;   -- 0082');
  end if;
end $do$;

-- a browser that still had the card open before the merge must not wipe the merge history
create or replace function private.app_leads_merge_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('myside.merge', true) = '1' then return new; end if;
  if jsonb_typeof(old.data->'mergedFrom') = 'array' and not (new.data ? 'mergedFrom') then
    new.data := new.data || jsonb_build_object('mergedFrom', old.data->'mergedFrom');
  end if;
  return new;
end $$;
drop trigger if exists app_leads_merge_keep on public.app_leads;
create trigger app_leads_merge_keep before update on public.app_leads for each row execute function private.app_leads_merge_keep();
revoke all on function private.app_leads_merge_keep() from public, anon, authenticated;

-- ---------------------------------------------------------------- Fireberry: new activity of a folded-away account
-- fb_apply as in prod (0009) + meetings and notes of a merged account go to the card it lives in now. The account itself
-- (status, owner...) is not copied onto that card: the card keeps its own Fireberry account. Facts tables keep the real id.
create or replace function public.fb_apply(p_leads jsonb, p_meets jsonb, p_notes jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare r jsonb; old jsonb; nd jsonb; ins int := 0; upd int := 0; drp int := 0; mt int := 0; nt int := 0; lid text; fx int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_leads, '[]')) loop
    lid := r->>'id';
    if lid !~ '^FB-[A-Za-z0-9-]{1,64}$' then continue; end if;
    if jsonb_typeof(r->'facts') = 'object' then perform private.fb_record_lead(lid, r->'facts', not coalesce((r->>'drop')::boolean, false)); fx := fx + 1; end if;
    select data into old from public.app_leads where id = lid;
    if coalesce((r->>'drop')::boolean, false) then
      if old is not null then
        insert into backup.fb_removed(id, data) values (lid, old);
        delete from public.app_leads where id = lid; drp := drp + 1;
      end if;
      continue;
    end if;
    if old is null then
      nd := (r->'init') || (r->'fb') || jsonb_build_object('id', lid, 'stage', r->>'stage');
      if r ? 'noN' then nd := nd || jsonb_build_object('noN', r->'noN'); end if;
      insert into public.app_leads(id, data) values (lid, nd); ins := ins + 1;
    else
      nd := old || (r->'fb');
      -- Fireberry moved the lead (status or no-answer count changed): move it here too
      if (old->'fb'->>'status') is distinct from (r->'fb'->'fb'->>'status')
         or (old->'fb'->>'noans') is distinct from (r->'fb'->'fb'->>'noans') then
        nd := nd || jsonb_build_object('stage', r->>'stage');
        if r ? 'noN' then nd := nd || jsonb_build_object('noN', r->'noN'); end if;
      end if;
      if nd is distinct from old then update public.app_leads set data = nd where id = lid; upd := upd + 1; end if;
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_meets, '[]')) loop
    lid := r->>'lid';
    if lid ~ '^FB-[A-Za-z0-9-]{1,64}$' and coalesce(r->'meet'->>'fbId', '') ~ '^[A-Za-z0-9-]{1,64}$' then perform private.fb_record_meet(lid, r); end if;
    lid := private.lead_alias(lid);   -- 0082
    select data into old from public.app_leads where id = lid;
    if old is null then continue; end if;
    if (old->'meet'->>'fbStart') is null or (r->'meet'->>'fbStart') >= (old->'meet'->>'fbStart')
       or (old->'meet'->>'fbId') = (r->'meet'->>'fbId') then
      nd := old || jsonb_build_object('meet', r->'meet', 'mst', r->>'mst');
      if nd is distinct from old then update public.app_leads set data = nd where id = lid; mt := mt + 1; end if;
    end if;
  end loop;

  -- notes, grouped per lead: Fireberry's version of a note (same fbId) replaces ours, new ones are added, then sorted by time.
  -- 0082: a note of a merged account goes to the card it lives in now, marked mfrom (so un-merging gives it back)
  for lid, r in select private.lead_alias(x->>'lid'),
                       jsonb_agg(case when private.lead_alias(x->>'lid') <> (x->>'lid') then (x->'note') || jsonb_build_object('mfrom', x->>'lid') else x->'note' end)
                  from jsonb_array_elements(coalesce(p_notes, '[]')) x group by 1 loop
    select data into old from public.app_leads where id = lid;
    if old is null then continue; end if;
    nd := old || jsonb_build_object('notes', coalesce((
      select jsonb_agg(n order by coalesce(n->>'at', '9999'), o) from (
        select n, o from jsonb_array_elements(coalesce(old->'notes', '[]')) with ordinality e(n, o)
         where n->>'fbId' is null or not exists (select 1 from jsonb_array_elements(r) m where m->>'fbId' = n->>'fbId')
        union all
        select m, 100000 + o from jsonb_array_elements(r) with ordinality f(m, o)
      ) q), '[]'));
    if nd is distinct from old then update public.app_leads set data = nd where id = lid; nt := nt + jsonb_array_length(r); end if;
  end loop;

  return jsonb_build_object('inserted', ins, 'updated', upd, 'dropped', drp, 'meetings', mt, 'notes', nt, 'facts', fx);
end $function$;

-- ---------------------------------------------------------------- the card that stayed shows the folded account's Fireberry data
create or replace function public.lead_deals()
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(l.id, d.deal_id, d.dtype, d.process,
           (select p.name from public.fb_picklist p where p.field = 'deal_process' and p.value = d.process),
           d.project,
           (select p.name from public.fb_picklist p where p.field = 'deal_project' and p.value = d.project),
           to_char(d.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           to_char(coalesce(d.status_changed_at, d.modified_at, d.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           d.owner) order by l.id, d.created_at), '[]') into res
    from public.fb_deal_facts d join public.app_leads l on l.id = private.lead_alias(d.lead)
   where private.can_see_lead(l.rep, l.coord, l.data);
  return res;
end $function$;

create or replace function public.lead_bought()
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_array(q.lead, q.bday) order by q.lead), '[]') into res from (
    select l.id lead, to_char(min(d.bought_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') bday
      from public.fb_deal_facts d join public.app_leads l on l.id = private.lead_alias(d.lead)
     where d.bought_at is not null and d.left_at is null and private.can_see_lead(l.rep, l.coord, l.data)
     group by l.id) q;
  return res;
end $function$;

create or replace function private.mc_due(p_all boolean)
 returns table(fb_id text, lead text, start_at timestamp with time zone, atype text, seller text, coord text, name text, mine boolean)
 language sql stable security definer set search_path to '' as $function$
  select lower(m.fb_id), l.id, m.start_at, coalesce(d.atype, '301'), m.seller, m.coord, coalesce(l.data->>'name', ''),
         coalesce(m.seller = any(private.my_personas()) or m.coord = any(private.my_personas()), false)
    from public.fb_meet_facts m
    join public.app_leads l on l.id = private.lead_alias(m.lead)
    left join public.fb_meet_dash d on d.fb_id = lower(m.fb_id)
   where m.start_at < now() - interval '60 minutes' and m.start_at > now() - interval '3 days'
     and m.status = '3'
     and coalesce(d.atype, '301') in ('301', '302', '305', '307')
     and not exists (select 1 from public.meet_checks c where c.fb_id = lower(m.fb_id))
     and private.can_see_lead(l.rep, l.coord, l.data)
     and (p_all or m.seller = any(private.my_personas()) or m.coord = any(private.my_personas()))
$function$;

create or replace function public.cal_team(p_from date, p_to date)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(x.r order by x.s) from (
    select m.start_at s, jsonb_build_array(m.fb_id, m.start_at, m.end_at, m.owner, m.coord, m.atype, m.status,
           case when ok then coalesce(l.id, m.lead) end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end,
           m.lead is not null) r
    from public.fb_meet_dash m
    left join public.app_leads l on l.id = private.lead_alias(m.lead)
    cross join lateral (select case when m.lead is null then private.sees_all()
                                    else coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) end as ok) v
    where m.start_at >= a and m.start_at < b and m.owner is not null
      and coalesce(m.subject, '') !~* '^\s*cancell?ed'
    union all
    select m.start_at, jsonb_build_array('m:' || m.id, m.start_at, m.end_at, m.owner, m.coord, m.atype, '3',
           case when ok then m.lead_id end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end,
           true)
    from public.app_meets m
    join public.app_leads l on l.id = m.lead_id
    cross join lateral (select coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) as ok) v
    where m.status = 'set' and m.start_at >= a and m.start_at < b) x), '[]'::jsonb);
end $function$;

-- the browser: old links (#client-<merged id>) open the card that stayed
create or replace function public.lead_merge_map() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_array(m.src, m.into_id)) from private.lead_merges m), '[]'::jsonb);
end $$;

revoke all on function public.mgr_merge(text, text) from public, anon;
grant execute on function public.mgr_merge(text, text) to authenticated;
revoke all on function public.lead_merge_map() from public, anon;
grant execute on function public.lead_merge_map() to authenticated;
revoke all on function public.mgr_restore(bigint) from public, anon;
grant execute on function public.mgr_restore(bigint) to authenticated;
revoke all on function public.fb_apply(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function private.lm_tables() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
