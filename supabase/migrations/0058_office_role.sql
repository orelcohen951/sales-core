-- 0058 (Orel 2026-11-22, chose "מנהלת משרד" for Tohar): the office manager sees and works on every client and the whole
-- after-signing flow, but NOT the team's numbers, pay, AI call reviews, company dashboard, export,
-- client financials (get_client_financials), project delete, the user list or reset. Marketing and Automations: see below.
-- How: private.is_manager() stays admin/manager only, so every manager-only screen and RPC keeps refusing her.
-- A new private.sees_all() = manager OR office is used only where the office manager needs every client:
--   leads (read / update / write), legacy clients, booking requests, suppliers, the "הגיע?" meeting check,
--   incoming WhatsApp and automation alerts. Deleting leads stays manager-only.
-- Needs 0057 committed first. Still READ-ONLY on Fireberry; nothing is sent.
begin;

create or replace function private.is_office() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and private.my_role()::text = 'office'
$$;
create or replace function private.sees_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_manager() or private.is_office()
$$;
revoke all on function private.is_office(), private.sees_all() from public, anon;
grant execute on function private.is_office(), private.sees_all() to authenticated;

create or replace function private.can_see_client(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.my_role()::text in ('admin','manager','office')
    or exists (select 1 from public.clients c where c.id = cid and c.owner_id = auth.uid())
    or exists (select 1 from public.meetings m where m.client_id = cid and m.owner_id = auth.uid())
    or (private.my_role() = 'finance' and exists (select 1 from public.deals d where d.client_id = cid))
  )
$$;

create or replace function private.can_see_lead(rep text, coord text, d jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.sees_all()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
    or (private.sees_finplan() and (d ? 'fp' or d ->> 'stage' in ('meeting','proposal','won')))
  )
$$;

create or replace function private.can_write_lead(rep text, coord text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_allowed() and (
       private.sees_all()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
  )
$$;

drop policy if exists app_leads_read on public.app_leads;
create policy app_leads_read on public.app_leads for select to authenticated
  using ((select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and (data ? 'fp' or data ->> 'stage' in ('meeting','proposal','won')))
  ));

drop policy if exists app_leads_update on public.app_leads;
create policy app_leads_update on public.app_leads for update to authenticated
  using ((select private.is_allowed()) and (
       (select private.sees_all())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and (data ? 'fp' or data ->> 'stage' in ('meeting','proposal','won')))
  ))
  with check (private.can_see_lead(data ->> 'rep', data ->> 'coord', data));

drop policy if exists book_reqs_read on public.book_reqs;
create policy book_reqs_read on public.book_reqs for select to authenticated
  using (private.sees_all() or owner = any(private.my_personas()));

create or replace function private.sup_editor() returns boolean
language sql stable security definer set search_path = '' as $$ select private.sees_all() or (private.is_allowed() and private.sees_finplan()) $$;

-- "הגיע?" check: the office manager gets every meeting, like a manager
create or replace function public.meet_due() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('now', now(), 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', q.fb_id, 'lead', q.lead, 'start', q.start_at, 'type', q.atype, 'seller', q.seller, 'coord', q.coord, 'name', q.name, 'mine', q.mine)
      order by q.start_at) from private.mc_due(private.sees_all()) q), '[]'));
end $$;

create or replace function public.meet_mark(p_id text, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_answer is null or p_answer not in ('signed', 'follow', 'came', 'noshow', 'moved') then raise exception 'bad_answer' using errcode = '22023'; end if;
  select * into r from private.mc_due(private.sees_all()) q where q.fb_id = lower(coalesce(p_id, ''));
  if not found then
    if exists (select 1 from public.meet_checks c where c.fb_id = lower(coalesce(p_id, ''))) then return jsonb_build_object('ok', true, 'already', true); end if;
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.meet_checks(fb_id, lead, atype, answer, by_user, by_name)
  values (r.fb_id, r.lead, r.atype, p_answer, auth.uid(), coalesce((select p.full_name from public.profiles p where p.id = auth.uid()), ''))
  on conflict (fb_id) do nothing;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'meet_checks', r.fb_id, jsonb_build_object('lead', r.lead, 'answer', p_answer));
  return jsonb_build_object('ok', true, 'lead', r.lead, 'type', r.atype);
end $$;

-- the bell: automation alerts for everyone's leads
create or replace function public.auto_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text[] := private.my_personas(); mgr boolean := private.sees_all(); res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'lead', a.lead_id, 'kind', a.kind, 'body', a.body) order by a.at), '[]') into res
    from (select * from public.auto_alerts a
           where a.at > greatest(coalesce(p_since, now()), now() - interval '1 day')
             and (mgr or a.personas && me)
           order by a.at limit 50) a;
  return jsonb_build_object('now', now(), 'items', res);
end $$;

-- incoming WhatsApp: the office manager hears every incoming message, like a manager
create or replace function public.wa_my_alerts(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); nm text; mgr boolean := private.sees_all(); mine text[] := private.my_personas(); res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(btrim(p.full_name), '') into nm from public.profiles p where p.id = me;
  select coalesce(jsonb_agg(t.x order by t.ts), '[]') into res from (
    select i.created_at as ts, jsonb_build_object('id', i.msg_id, 'ts', i.created_at, 'at', i.at, 'body', left(i.body, 140), 'kind', i.kind,
             'name', coalesce(nullif(l.data->>'name', ''), nullif(i.client_name, ''), '0' || i.client_phone), 'lead', l.id,
             'phone', '0' || i.client_phone, 'stage', l.data->>'stage', 'why', w.why,
             'isNew', (l.id = 'WA-' || i.client_phone and not exists (select 1 from public.wa_messages e
                         where e.client_phone = i.client_phone and e.direction = 'in' and e.at < i.at))) as x
      from public.wa_messages i
      left join lateral (select a.id, a.data, a.rep, a.coord from public.app_leads a
                          where private.vc_phone(a.data->>'phone') = i.client_phone and private.can_see_lead(a.rep, a.coord, a.data)
                          order by a.updated_at desc limit 1) l on true
      cross join lateral (select case
          when (select o.sent_by = me or (o.sent_by is null and nm <> '' and o.agent = nm)
                  from public.wa_messages o
                 where o.client_phone = i.client_phone and o.direction = 'out' and o.at <= i.at
                 order by o.at desc limit 1) is true then 'reply'
          when l.id is not null and (l.rep = any(mine) or l.coord = any(mine)) then 'mine'
          when mgr then 'all' end as why) w
     where i.direction = 'in'
       and i.created_at > greatest(coalesce(p_since, now()), now() - interval '1 day')
       and w.why is not null
     order by i.created_at limit 50) t;
  return jsonb_build_object('now', now(), 'items', res);
end $$;

-- personas: Tohar's persona is the office one. A manager persona still needs a manager login; the office persona
-- needs an office (or manager) login.
alter table public.app_personas drop constraint if exists app_personas_app_role_check;
alter table public.app_personas add constraint app_personas_app_role_check check (app_role in ('manager','seller','coord','office'));
update public.app_personas set app_role = 'office' where id = 'tohar';

create or replace function public.admin_set_personas(target uuid, personas text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.app_role; bad text;
begin
  if not private.is_admin() then raise exception 'not allowed'; end if;
  select role into r from public.profiles where id = target;
  if r is null then raise exception 'no such user'; end if;
  select x into bad from unnest(personas) x where not exists (select 1 from public.app_personas a where a.id = x) limit 1;
  if bad is not null then raise exception 'unknown persona %', bad; end if;
  if r::text not in ('admin','manager') and exists (select 1 from public.app_personas a where a.id = any(personas) and a.app_role = 'manager')
    then raise exception 'manager persona needs a manager login'; end if;
  if r::text not in ('admin','manager','office') and exists (select 1 from public.app_personas a where a.id = any(personas) and a.app_role = 'office')
    then raise exception 'office persona needs an office login'; end if;
  if exists (select 1 from public.profiles p where p.id <> target and p.active and p.app_users && personas)
    then raise exception 'persona already belongs to another user'; end if;
  update public.profiles set app_users = personas where id = target;
end $$;

-- Orel 2026-11-22 05:35 ("שיווק אוטומציות תשאיר לה"): the office manager keeps Marketing and Automations.
-- Marketing = the Fireberry facts snapshot (fb_analytics). Automations = the WhatsApp automation screen (flows, steps,
-- texts, templates; switching the sending MODE stays admin-only inside auto_set_mode / wg_set_mode), WhatsApp groups and
-- "החייאת לידים". Each of these functions is unchanged except that its gate is private.sees_all() instead of is_manager().
CREATE OR REPLACE FUNCTION public.auto_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'admin', private.is_admin(),
    'cfg', (select jsonb_build_object('mode', c.mode, 'testPhone', coalesce('0' || c.test_phone, ''), 'cap', c.daily_cap, 'perRun', c.per_run,
                    'vars', c.vars, 'holidays', c.holidays, 'modeAt', c.mode_at,
                    'modeBy', (select p.full_name from public.profiles p where p.id = c.mode_by),
                    'open', private.aw_open(now(), c.holidays)) from public.auto_config c where c.id = 1),
    'flows', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.code, 'name', f.name, 'wave', f.wave, 'trig', f.trig, 'stops', f.stops,
                    'on', f.on_, 'cfg', f.cfg,
                    'steps', (select jsonb_agg(jsonb_build_object('n', s.n, 'ch', s.ch, 'wait', s.wait_min, 'anchor', s.anchor, 'cond', s.cond, 'body', s.body, 'on', s.on_) order by s.n)
                                from public.auto_steps s where s.flow = f.id),
                    'stats', (select jsonb_build_object(
                                'runs', count(distinct r.id),
                                'sent', count(q.id) filter (where q.status = 'sent' and q.ch = 'wa'),
                                'shadow', count(q.id) filter (where q.status = 'shadow'),
                                'test', count(q.id) filter (where q.status = 'test'),
                                'replied', count(distinct r.id) filter (where r.stop_reason = 'הלקוח ענה'),
                                'waiting', count(q.id) filter (where q.status = 'wait'))
                                from public.auto_runs r left join public.auto_queue q on q.run_id = r.id
                               where r.flow = f.id and r.started_at > now() - interval '30 days'))
                    order by f.wave, f.sort) from public.auto_flows f), '[]'),
    'queue', coalesce((select jsonb_agg(x order by x->>'due') from (
                    select jsonb_build_object('id', q.id, 'flow', q.flow, 'n', q.n, 'ch', q.ch, 'lead', q.lead_id, 'name', l.data->>'name',
                                              'due', q.due_at, 'status', q.status) x
                      from public.auto_queue q left join public.app_leads l on l.id = q.lead_id
                     where q.status = 'wait' order by q.due_at limit 60) z), '[]'),
    'done', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
                    select jsonb_build_object('id', q.id, 'flow', q.flow, 'n', q.n, 'ch', q.ch, 'lead', q.lead_id, 'name', l.data->>'name',
                                              'at', q.done_at, 'status', q.status, 'note', q.note, 'body', left(q.body, 400)) x
                      from public.auto_queue q left join public.app_leads l on l.id = q.lead_id
                     where q.done_at is not null order by q.done_at desc limit 80) z), '[]'),
    'today', (select jsonb_build_object('sent', count(*) filter (where status = 'sent' and ch = 'wa'), 'test', count(*) filter (where status = 'test'),
                                        'shadow', count(*) filter (where status = 'shadow'), 'skipped', count(*) filter (where status = 'skipped'),
                                        'failed', count(*) filter (where status = 'failed'))
                from public.auto_queue where done_at >= date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem'),
    'optouts', (select count(*) from public.auto_optout)
  ) into res;
  return res;
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_set_flow(p_flow text, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.auto_flows set on_ = p_on, updated_at = now(), updated_by = auth.uid() where id = p_flow;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  if not p_on then perform private.aw_stop_flow(p_flow); end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_set_step(p_flow text, p_n integer, p_wait integer, p_body text, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_body is null or length(btrim(p_body)) < 1 or length(p_body) > 1500 then raise exception 'bad_body' using errcode = '22023'; end if;
  if p_wait is null or p_wait < -10080 or p_wait > 525600 then raise exception 'bad_wait' using errcode = '22023'; end if;
  update public.auto_steps set wait_min = p_wait, body = btrim(p_body), on_ = coalesce(p_on, on_) where flow = p_flow and n = p_n;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  update public.auto_flows set updated_at = now(), updated_by = auth.uid() where id = p_flow;
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_set_tpl(p_flow text, p_n integer, p_tpl text, p_vars text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t text := nullif(lower(btrim(coalesce(p_tpl, ''))), ''); v text;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  if t is not null and (t !~ '^[a-z0-9_]+$' or length(t) > 512) then raise exception 'bad_tpl' using errcode = '22023'; end if;
  foreach v in array coalesce(p_vars, '{}') loop
    if v !~ '^[a-z_]{1,32}$' then raise exception 'bad_var' using errcode = '22023'; end if;
  end loop;
  if coalesce(array_length(p_vars, 1), 0) > 10 then raise exception 'bad_var' using errcode = '22023'; end if;
  update public.auto_steps set tpl = t, tpl_vars = coalesce(p_vars, '{}') where flow = p_flow and n = p_n and ch = 'wa';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'auto_steps', p_flow || ':' || p_n, jsonb_build_object('tpl', t, 'vars', p_vars));
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_set_vars(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text; v text; keep jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  select vars into keep from public.auto_config where id = 1;
  for k, v in select key, value from jsonb_each_text(coalesce(p, '{}')) loop
    if k not in ('book_link', 'pay_link', 'bit_link', 'review_link', 'ref_base', 'address', 'waze', 'q_link') then raise exception 'bad_key' using errcode = '22023'; end if;
    v := btrim(coalesce(v, ''));
    if k not in ('address') and v <> '' and v !~ '^https://[^[:space:]<>"]{3,}$' then raise exception 'bad_link' using errcode = '22023'; end if;
    if length(v) > 400 then raise exception 'too_long' using errcode = '22023'; end if;
    keep := keep || jsonb_build_object(k, v);
  end loop;
  update public.auto_config set vars = keep, updated_at = now() where id = 1;
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_tpls()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('lang', (select tpl_lang from public.auto_config where id = 1),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('flow', s.flow, 'n', s.n, 'tpl', s.tpl, 'vars', to_jsonb(s.tpl_vars)) order by s.flow, s.n)
                         from public.auto_steps s where s.ch = 'wa'), '[]'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fb_analytics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), lf as (
    select f.lead, f.status, f.created_at, coalesce(s.n, f.source, 'לא ידוע') sname,
      (select min(m.start_at) from public.fb_meet_facts m where m.lead = f.lead and m.status = '9') meet9,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead) had_meet,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead and m.status in ('1','9','10')) held,
      (select min(g.at) filter (where g.to_status in ('51','52','53')) from public.fb_status_log g where g.lead = f.lead) g_enr,
      (select min(g.at) filter (where g.to_status = '51') from public.fb_status_log g where g.lead = f.lead) g_close,
      (select min(g.at) filter (where g.to_status = '52') from public.fb_status_log g where g.lead = f.lead) g_drop,
      f.status_changed_at, f.sale_at, f.arrived_at, f.signed_at
    from public.fb_lead_facts f left join src s on s.v = f.source
  ), lx as (
    select *,
      (status in ('51','52','53') or sale_at is not null or meet9 is not null) enr,
      to_char(created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') cday
    from lf
  ), names as (
    select sname, (row_number() over (order by count(*) desc) - 1)::int i from lx group by sname
  )
  select jsonb_build_object(
    'at', now(),
    'S', (select jsonb_agg(sname order by i) from names),
    'L', (select jsonb_agg(jsonb_build_array(
            lx.cday, n.i,
            (case when lx.status is distinct from '6' and lx.status is distinct from '50' then 1 else 0 end)
            | (case when lx.had_meet or lx.status in ('9','51','52','53') or lx.enr then 2 else 0 end)
            | (case when lx.arrived_at is not null or lx.held or lx.enr then 4 else 0 end)
            | (case when lx.enr then 8 else 0 end)
            | (case when lx.status = '51' then 16 else 0 end)
            | (case when lx.status = '52' then 32 else 0 end)
            | (case when lx.status = '50' then 64 else 0 end)
            | (case when lx.status = '10' then 128 else 0 end),
            case when lx.enr then to_char(coalesce(lx.signed_at, lx.sale_at, least(lx.g_enr, lx.meet9), lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '51' then to_char(coalesce(lx.g_close, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '52' then to_char(coalesce(lx.g_drop, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end))
          from lx join names n using (sname) where lx.cday is not null),
    'M', (select jsonb_agg(jsonb_build_array(to_char(m.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD'), m.status, m.seller, m.coord))
          from public.fb_meet_facts m where m.start_at is not null)
  ) into res;
  return res;
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_blast(p_grp text, p_ids text[], p_per_day integer, p_dry boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cfg public.auto_config; fl text; f public.auto_flows; st public.auto_steps; ok text[] := '{}'; sk jsonb := '{}';
        r record; ph text; why text; bid bigint; rid bigint; due timestamptz; i int := 0; per int; samples jsonb := '[]';
        v_first timestamptz; v_last timestamptz;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  fl := case p_grp when 'met' then 'revive_met' when 'nomeet' then 'revive_nomeet' when 'noowner' then 'revive_web' when 'other' then 'revive_other' end;
  if fl is null then raise exception 'bad_group' using errcode = '22023'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 3000 then raise exception 'bad_ids' using errcode = '22023'; end if;
  select * into cfg from public.auto_config where id = 1;
  select * into f from public.auto_flows where id = fl;
  select * into st from public.auto_steps where flow = fl and n = 1;
  per := least(greatest(coalesce(p_per_day, 60), 10), 100, greatest(cfg.daily_cap - 30, 10));
  for r in select l.id, l.data from public.app_leads l join unnest(p_ids) u(id) on u.id = l.id order by array_position(p_ids, l.id) loop
    why := null; ph := private.aw_phone(r.data->>'phone');
    if ph is null or length(ph) < 8 then why := 'nophone';
    elsif coalesce(r.data->>'waDupOf', '') <> '' then why := 'dup';
    elsif exists (select 1 from public.auto_optout o where o.phone = ph) then why := 'optout';
    elsif not (coalesce(r.data->>'stage', '') = any(f.stages)) then why := 'stage';
    elsif exists (select 1 from public.auto_runs x where (x.lead_id = r.id or x.phone = ph) and x.flow like 'revive%' and x.started_at > now() - interval '60 days') then why := 'recent';
    elsif exists (select 1 from public.auto_runs x where (x.lead_id = r.id or x.phone = ph) and x.stopped_at is null
                    and exists (select 1 from public.auto_queue q where q.run_id = x.id and q.status = 'wait')) then why := 'running';
    elsif ph = any(select private.aw_phone(x) from unnest(ok) x) then why := 'dup';
    end if;
    if why is not null then sk := jsonb_set(sk, array[why], to_jsonb(coalesce((sk->>why)::int, 0) + 1)); continue; end if;
    ok := ok || r.id;
    if jsonb_array_length(samples) < 3 then
      samples := samples || jsonb_build_array(jsonb_build_object('lead', r.id, 'name', r.data->>'name', 'text', private.aw_fill(st.body, r.data, '{}', cfg.vars)));
    end if;
  end loop;
  if p_dry then
    return jsonb_build_object('mode', cfg.mode, 'flow', fl, 'flow_on', f.on_, 'tpl', st.tpl, 'asked', array_length(p_ids, 1), 'ok', coalesce(array_length(ok, 1), 0),
      'skipped', sk, 'per_day', per, 'days', ceil(coalesce(array_length(ok, 1), 0)::numeric / per), 'samples', samples, 'test_phone', cfg.test_phone is not null);
  end if;
  if cfg.mode = 'off' then raise exception 'engine_off' using errcode = '22023'; end if;
  if not f.on_ then raise exception 'flow_off' using errcode = '22023'; end if;
  if cfg.mode = 'test' then
    if cfg.test_phone is null then raise exception 'no_test_phone' using errcode = '22023'; end if;
    ok := ok[1:3];
  end if;
  insert into public.revive_blasts(grp, flow, mode, per_day, n_asked, n_enrolled, skipped, by_user)
  values (p_grp, fl, cfg.mode, per, array_length(p_ids, 1), coalesce(array_length(ok, 1), 0), sk, auth.uid()) returning id into bid;
  for r in select u.id, u.i, l.data,
                  case when cfg.mode = 'live' then s.t else now() + make_interval(secs => u.i) end due
             from unnest(ok) with ordinality u(id, i)
             join public.app_leads l on l.id = u.id
             left join private.rv_slots(coalesce(array_length(ok, 1), 0), per, now(), cfg.holidays) with ordinality s(t, i) on s.i = u.i loop
    if r.due is null then continue; end if;
    ph := private.aw_phone(r.data->>'phone');
    insert into public.auto_runs(flow, lead_id, phone, ctx, mode) values (fl, r.id, ph, jsonb_build_object('blast', bid), cfg.mode) returning id into rid;
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at) values (rid, fl, 1, 'wa', r.id, ph, r.due);
    v_first := least(coalesce(v_first, r.due), r.due); v_last := greatest(coalesce(v_last, r.due), r.due);
  end loop;
  update public.revive_blasts set first_due = v_first, last_due = v_last where id = bid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'insert', 'revive_blasts', bid::text, jsonb_build_object('grp', p_grp, 'mode', cfg.mode, 'n', coalesce(array_length(ok, 1), 0), 'per_day', per));
  return jsonb_build_object('id', bid, 'mode', cfg.mode, 'enrolled', coalesce(array_length(ok, 1), 0), 'skipped', sk, 'first_due', v_first, 'last_due', v_last);
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_blast_stop(p_id bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  with r as (update public.auto_runs set stopped_at = now(), stop_reason = 'הדיוור נעצר'
              where stopped_at is null and (ctx->>'blast')::bigint = p_id returning id)
  update public.auto_queue q set status = 'skipped', note = 'נעצר: הדיוור נעצר', done_at = now() from r where q.run_id = r.id and q.status = 'wait';
  get diagnostics n = row_count;
  update public.revive_blasts set stopped_at = coalesce(stopped_at, now()) where id = p_id;
  insert into public.audit_log(actor_id, action, table_name, record_id, details) values (auth.uid(), 'update', 'revive_blasts', p_id::text, jsonb_build_object('stopped', n));
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_blasts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'grp', b.grp, 'mode', b.mode, 'per_day', b.per_day, 'n', b.n_enrolled,
      'at', b.at, 'first_due', b.first_due, 'last_due', b.last_due, 'stopped', b.stopped_at, 'by', (select p.full_name from public.profiles p where p.id = b.by_user),
      'wait', s.wait, 'sent', s.sent, 'shadow', s.shadow, 'test', s.test, 'skipped', s.skipped, 'failed', s.failed, 'replied', s.replied) order by b.id desc)
    from public.revive_blasts b
    cross join lateral (
      select count(*) filter (where q.status = 'wait') wait, count(*) filter (where q.status = 'sent') sent,
             count(*) filter (where q.status = 'shadow') shadow, count(*) filter (where q.status = 'test') test,
             count(*) filter (where q.status = 'skipped') skipped, count(*) filter (where q.status = 'failed') failed,
             count(*) filter (where ru.stop_reason = 'הלקוח ענה') replied
        from public.auto_runs ru join public.auto_queue q on q.run_id = ru.id
       where (ru.ctx->>'blast')::bigint = b.id) s
    where b.at > now() - interval '120 days'), '[]');
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_calls()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(x.lead_id, jsonb_build_array(x.last_out, x.last_ans, x.n_out, x.last_in)), '{}') into res
  from (
    select c.lead_id,
           max(c.at) filter (where c.direction = 'out') last_out,
           max(c.at) filter (where c.answered and c.duration > 0) last_ans,
           count(*) filter (where c.direction = 'out') n_out,
           max(c.at) filter (where c.direction = 'in') last_in
    from public.vc_calls c
    where c.lead_id is not null and c.cdr_type not in (9) and c.direction in ('in', 'out')
    group by c.lead_id
  ) x;
  return jsonb_build_object('since', '2026-11-01', 'now', now(), 'calls', res);
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_tpl_prep(p_grp text, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare fl text; b text; v text[] := '{}'; m text; t text; nm text; rid bigint; i int;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  fl := private.rv_flow(p_grp);
  if fl is null then raise exception 'bad_group'; end if;
  b := btrim(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E' \n\t');
  b := regexp_replace(b, E'\n{3,}', E'\n\n', 'g');
  if length(b) < 20 then raise exception 'too_short'; end if;
  if length(b) > 900 then raise exception 'too_long'; end if;
  if b ~ E'\t' or b ~ ' {4,}' then raise exception 'bad_spaces'; end if;
  if b ~ '\{\{|\}\}' then raise exception 'bad_var'; end if;
  -- only {first} / {rep}, each at most once, not at the very start or end (Meta rules)
  for t in select (regexp_matches(b, '\{([^}]*)\}', 'g'))[1] loop
    if t not in ('first', 'rep') then raise exception 'bad_var'; end if;
    if t = any(v) then raise exception 'dup_var'; end if;
    v := v || t;
  end loop;
  if b ~ '^\{(first|rep)\}' or b ~ '\{(first|rep)\}[[:space:][:punct:]]*$' then raise exception 'var_edge'; end if;
  if exists (select 1 from public.revive_tpls where flow = fl and ((status = 'PENDING' and at > now() - interval '7 days') or (status = 'SUBMITTING' and at > now() - interval '10 minutes'))) then
    raise exception 'pending_exists';
  end if;
  m := b;
  for i in 1 .. coalesce(array_length(v, 1), 0) loop m := replace(m, '{' || v[i] || '}', '{{' || i || '}}'); end loop;
  nm := 'myside_rv_' || p_grp || '_' || to_char(now() at time zone 'Asia/Jerusalem', 'YYMMDDHH24MISS');
  insert into public.revive_tpls(grp, flow, name, body, vars, meta_text, by_uid) values (p_grp, fl, nm, b, v, m, auth.uid()) returning id into rid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'insert', 'revive_tpls', rid::text, jsonb_build_object('grp', p_grp, 'name', nm));
  return jsonb_build_object('id', rid, 'name', nm, 'meta_text', m, 'vars', to_jsonb(v), 'flow', fl);
end $function$
;

CREATE OR REPLACE FUNCTION public.revive_tpls()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(g.grp, jsonb_build_object(
           'body', s.body, 'tpl', s.tpl,
           'edit', (select jsonb_build_object('id', t.id, 'status', t.status, 'reason', t.reason, 'body', t.body, 'at', t.at,
                      'applied', t.applied_at is not null, 'by', (select p.full_name from public.profiles p where p.id = t.by_uid))
                    from public.revive_tpls t where t.flow = s.flow order by t.id desc limit 1))), '{}')
    into res
  from (values ('met'), ('nomeet'), ('noowner'), ('other')) g(grp)
  join public.auto_steps s on s.flow = private.rv_flow(g.grp) and s.n = 1;
  return res;
end $function$
;

CREATE OR REPLACE FUNCTION public.wg_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.wg_queue(p_lead text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.app_leads; who text;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.wg_set(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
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
end $function$
;


-- the screens' own settings kept in app_state: the office manager may write the automation, questionnaire, feasibility
-- and marketing-spend keys, never pay, targets, challenge or the other manager keys
create or replace function private.state_key_office(k text) returns boolean
language sql immutable set search_path = '' as $$ select k = any(array['autos','flows','qs','fz','spend']) $$;
revoke all on function private.state_key_office(text) from public, anon;
grant execute on function private.state_key_office(text) to authenticated;

drop policy if exists app_state_insert on public.app_state;
create policy app_state_insert on public.app_state for insert to authenticated
  with check (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)));
drop policy if exists app_state_update on public.app_state;
create policy app_state_update on public.app_state for update to authenticated
  using (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)))
  with check (private.is_manager() or (private.is_allowed() and private.state_key_shared(key)) or (private.is_office() and private.state_key_office(key)));

-- Tohar's login becomes the office role (still inactive; activating stays Orel's call)
update public.profiles set role = 'office' where email = 'officemyside770@gmail.com' and role = 'manager';

commit;
