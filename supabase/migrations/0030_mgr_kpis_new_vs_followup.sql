-- 2026-11-18 (Orel): split "meetings booked" into NEW meetings (the lead's first meeting, before signing) and FOLLOW-UP
-- meetings (the lead already had a meeting, or already signed). Adds to each meeting: prior = earlier meetings of the same
-- lead (by booking time, else meeting time), signedAt = the lead's signing date. Otherwise identical to 0016.
begin;
create or replace function public.mgr_kpis(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz; res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), lset as (
    select lead from public.fb_lead_facts where created_at >= a and created_at < b
    union select lead from public.fb_status_log where at >= a and at < b
    union select lead from public.fb_change_log where at >= a and at < b
    union select lead from public.fb_meet_facts where (start_at >= a and start_at < b) or (created_at >= a and created_at < b)
    union select lead from public.fb_call_facts where at >= a and at < b and lead is not null
  )
  select jsonb_build_object(
    'at', now(), 'from', p_from, 'to', p_to,
    'P', (select jsonb_object_agg(field, m) from (select field, jsonb_object_agg(value, name) m from public.fb_picklist group by field) q),
    'ST', (select jsonb_object_agg(x->>'value', x->>'name') from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'status') x where id = 1),
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'created', f.created_at, 'status', f.status, 'coord', f.coord, 'rep', f.rep,
        'noans', f.noans, 'src', coalesce(s.n, f.source), 'camp', f.campaign, 'wa', f.wa_campaign, 'process', f.process,
        'rFirst', f.reason_first, 'rNotrel', f.reason_notrel, 'rNotrel2', f.reason_notrel2, 'rInvalid', f.reason_invalid,
        'changed', f.status_changed_at, 'nextMeet', f.next_meet_at,
        'moves', (select jsonb_agg(jsonb_build_array(g.at, g.from_status, g.to_status, g.src) order by g.id) from public.fb_status_log g where g.lead = f.lead),
        'notes', (select count(*) from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v) where nt.v->>'at' >= to_char(f.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI')),
        'lastNote', (select max(nt.v->>'at') from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v))))
      from lset join public.fb_lead_facts f using (lead) left join public.app_leads l on l.id = f.lead left join src s on s.v = f.source), '[]'),
    'meets', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.fb_id, 'lead', m.lead, 'name', coalesce(l.data->>'name', ''), 'start', m.start_at, 'created', m.created_at, 'createdBy', m.created_by,
        'status', m.status, 'seller', m.seller, 'coord', m.coord, 'noBuy', m.reason_nobuy, 'cancel', m.reason_cancel, 'followAt', m.follow_at,
        'src', coalesce(s.n, f.source), 'camp', f.campaign, 'leadStatus', f.status, 'signedAt', f.signed_at,
        'prior', (select count(*) from public.fb_meet_facts p where p.lead = m.lead and p.fb_id <> m.fb_id
                    and coalesce(p.created_at, p.start_at) < coalesce(m.created_at, m.start_at))))
      from public.fb_meet_facts m left join public.fb_lead_facts f on f.lead = m.lead left join public.app_leads l on l.id = m.lead
      left join src s on s.v = f.source
      where (m.start_at >= a and m.start_at < b) or (m.created_at >= a and m.created_at < b)), '[]'),
    'calls', coalesce((select jsonb_agg(jsonb_build_array(c.at, c.owner, c.duration_sec, c.status, c.kind, c.lead, c.performer) order by c.at)
      from public.fb_call_facts c where c.at >= a and c.at < b), '[]'),
    'callsSynced', (select max(synced_at) from public.fb_call_facts),
    'process', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'process', f.process, 'rep', f.rep, 'status', f.status,
        'start', f.start_at,
        'stageSince', (select max(c.at) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process'),
        'stages', (select jsonb_agg(jsonb_build_array(c.at, c.from_v, c.to_v) order by c.id) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process')))
      from public.fb_lead_facts f left join public.app_leads l on l.id = f.lead where f.process is not null), '[]'),
    'logSince', (select min(logged_at) from public.fb_change_log)
  ) into res;
  return res;
end $$;

revoke all on function public.mgr_kpis(date, date) from public, anon;
grant execute on function public.mgr_kpis(date, date) to authenticated;
notify pgrst, 'reload schema';
commit;
