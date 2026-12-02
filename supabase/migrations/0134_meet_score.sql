-- 0134: ציון AI לפגישות מוקלטות (מחוון 1 פגישה ראשונה, מחוון 2 תכנון פיננסי). רק מוסיף ציון לרשימת ההקלטות, למנהלים בלבד.
-- The score itself is written by the Edge Function meet-ai into meet_rec.result (score, score_detail). Nothing else changes.
begin;
create or replace function public.mr_list(p_lead text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.mr_lead_ok(p_lead) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'by', r.by_name, 'at', r.started_at, 'secs', r.secs, 'st', r.status,
      'consent', r.consent, 'sum', r.summary, 'err', case when r.status = 'error' then left(r.error, 120) end,
      'tx', (private.is_manager() or r.by_uid = auth.uid()) and r.transcript is not null,
      'mine', r.by_uid = auth.uid(),
      'score', case when private.is_manager() then r.result->'score' end,
      'sd', case when private.is_manager() then r.result->'score_detail' end) order by r.started_at desc)
    from public.meet_rec r where r.lead_id = p_lead), '[]'::jsonb);
end $$;
notify pgrst, 'reload schema';
commit;
