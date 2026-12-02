-- 2026-11-17: personal home dashboard per team member (Orel). Each logged-in person sees ONLY their own numbers:
--   meeting coordinators (Tamara shiran, Shon omer): their open leads ("handle now"), the meetings they set
--   sellers (Mor dana, Snir yossi, Shon michal): their meetings (with Fireberry activity type 301 אפיון / 307 תכנון)
--   Snir (sees_finplan persona): also every client in an active process stage (Orel's rule: all parked stages count under Snir)
-- Managers keep using mgr_kpis (everyone). Same row shape as mgr_kpis, so the screen reuses the KPI renderers.
-- Tohar (operations) gets a manager persona, same view as Orel and Or.
begin;

insert into public.app_personas(id, app_role, sees_finplan) values ('tohar', 'manager', false) on conflict (id) do nothing;

create or replace function public.my_kpis(p_from date, p_to date, p_as text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz; t0 timestamptz; me text[]; fin boolean; res jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  me := private.my_personas();
  fin := private.sees_finplan();
  -- a manager may open any team member's dashboard ("view as"), to check it before that person gets a login
  if p_as is not null then
    if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
    if not exists (select 1 from public.app_personas where id = p_as and app_role <> 'manager') then raise exception 'unknown persona'; end if;
    me := case when p_as in ('michal', 'omer') then array['michal', 'omer'] else array[p_as] end;   -- Shon is both
    fin := exists (select 1 from public.app_personas where id = any(me) and sees_finplan);
  end if;
  if coalesce(array_length(me, 1), 0) = 0 then raise exception 'forbidden' using errcode = '42501'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  t0 := current_date::timestamp at time zone 'Asia/Jerusalem';   -- start of today, Israel
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), mine as (   -- leads assigned to me in Fireberry (as coordinator or as the rep)
    select f.lead from public.fb_lead_facts f where f.coord = any(me) or f.rep = any(me)
  ), lset as (
    select lead from public.fb_lead_facts where created_at >= a and created_at < b and lead in (select lead from mine)
    union select g.lead from public.fb_status_log g join mine using (lead) where g.at >= a and g.at < b
    union select c.lead from public.fb_change_log c join mine using (lead) where c.at >= a and c.at < b
  ), mset as (   -- my meetings (seller or coordinator) in the period, plus the coming 8 days
    select m.fb_id from public.fb_meet_facts m
    where (m.seller = any(me) or m.coord = any(me))
      and ((m.start_at >= a and m.start_at < b) or (m.created_at >= a and m.created_at < b) or (m.start_at >= t0 and m.start_at < t0 + interval '8 days'))
  )
  select jsonb_build_object(
    'at', now(), 'from', p_from, 'to', p_to, 'me', to_jsonb(me), 'fin', fin,
    'P', (select jsonb_object_agg(field, m) from (select field, jsonb_object_agg(value, name) m from public.fb_picklist group by field) q),
    'ST', (select jsonb_object_agg(x->>'value', x->>'name') from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'status') x where id = 1),
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'created', f.created_at, 'status', f.status, 'coord', f.coord, 'rep', f.rep,
        'noans', f.noans, 'src', coalesce(s.n, f.source), 'camp', f.campaign, 'wa', f.wa_campaign, 'process', f.process,
        'rFirst', f.reason_first, 'rNotrel', f.reason_notrel, 'rNotrel2', f.reason_notrel2, 'rInvalid', f.reason_invalid,
        'changed', f.status_changed_at, 'nextMeet', f.next_meet_at,
        'notes', (select count(*) from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v) where nt.v->>'at' >= to_char(f.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI')),
        'lastNote', (select max(nt.v->>'at') from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v))))
      from lset join public.fb_lead_facts f using (lead) left join public.app_leads l on l.id = f.lead left join src s on s.v = f.source), '[]'),
    'meets', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.fb_id, 'lead', m.lead, 'name', coalesce(l.data->>'name', ''), 'start', m.start_at, 'created', m.created_at, 'createdBy', m.created_by,
        'status', m.status, 'seller', m.seller, 'coord', m.coord, 'noBuy', m.reason_nobuy, 'cancel', m.reason_cancel, 'followAt', m.follow_at,
        'atype', d.atype, 'src', coalesce(s.n, f.source), 'camp', f.campaign, 'leadStatus', f.status))
      from mset join public.fb_meet_facts m using (fb_id) left join public.fb_meet_dash d on lower(d.fb_id) = lower(m.fb_id)
      left join public.fb_lead_facts f on f.lead = m.lead left join public.app_leads l on l.id = m.lead left join src s on s.v = f.source), '[]'),
    'calls', coalesce((select jsonb_agg(jsonb_build_array(c.at, c.owner, c.duration_sec, c.status, c.kind, c.lead, c.performer) order by c.at)
      from public.fb_call_facts c where c.at >= a and c.at < b and c.lead in (select lead from lset)), '[]'),
    -- "לטפל עכשיו": every lead of mine that is open right now (new / first call done / reschedule), whatever its date
    'open', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'created', f.created_at, 'status', f.status, 'coord', f.coord, 'rep', f.rep,
        'noans', f.noans, 'src', coalesce(s.n, f.source), 'rFirst', f.reason_first, 'changed', f.status_changed_at, 'nextMeet', f.next_meet_at,
        'calls', (select count(*) from public.fb_call_facts c where c.lead = f.lead),
        'lastCall', (select max(c.at) from public.fb_call_facts c where c.lead = f.lead),
        'notes', (select count(*) from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v) where nt.v->>'at' >= to_char(f.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI')),
        'lastNote', (select max(nt.v->>'at') from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v))))
      from public.fb_lead_facts f left join public.app_leads l on l.id = f.lead left join src s on s.v = f.source
      where f.coord = any(me) and f.status in ('6', '8', '24', '37')), '[]'),
    'callsSynced', (select max(synced_at) from public.fb_call_facts),
    'process', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'process', f.process, 'rep', f.rep, 'status', f.status, 'start', f.start_at,
        'stageSince', (select max(c.at) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process'),
        'stages', (select jsonb_agg(jsonb_build_array(c.at, c.from_v, c.to_v) order by c.id) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process')))
      from public.fb_lead_facts f left join public.app_leads l on l.id = f.lead
      where f.process is not null and (fin or f.rep = any(me))), '[]'),
    'logSince', (select min(logged_at) from public.fb_change_log)
  ) into res;
  return res;
end $$;
revoke all on function public.my_kpis(date, date, text) from public, anon;
grant execute on function public.my_kpis(date, date, text) to authenticated;

-- the call center's month against the Fireberry telemeeting board targets (Orel: targets are for the whole center).
-- Counts only, no client rows, so every team member may read them. Same definitions as company_dash (0019/0022):
--   m_set  = meetings of type 301 (פגישת אפיון ראשונית) created this month
--   m_held = meetings of type 301 that took place this month (status 8/9/10)
--   dials  = outgoing Voice Center calls this month on the coordinators' lines (Tamara shiran, Shon omer)
create or replace function public.center_month() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m0 date := date_trunc('month', private.il_day(now()))::date; a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  a := m0::timestamp at time zone 'Asia/Jerusalem'; b := (m0 + interval '1 month')::timestamp at time zone 'Asia/Jerusalem';
  return jsonb_build_object('month', m0, 'today', private.il_day(now()),
    'm_set', (select count(*) from public.fb_meet_dash where atype = '301' and created_at >= a and created_at < b),
    'm_held', (select count(*) from public.fb_meet_dash where atype = '301' and status in ('8', '9', '10') and start_at >= a and start_at < b),
    'dials', (select count(*) from public.vc_calls c where c.direction = 'out' and c.cdr_type not in (9) and c.persona in ('shiran', 'omer') and c.at >= a and c.at < b));
end $$;
revoke all on function public.center_month() from public, anon;
grant execute on function public.center_month() to authenticated;

notify pgrst, 'reload schema';
commit;
