-- AI call score by the approved criteria (Orel approved 2026-11-17, rubric 'v1').
--   * The score itself is computed in the edge function call-ai from the AI's per-criterion marks (done / partial /
--     not done / not applicable / manager check) and stored in vc_call_ai.score + result.score_detail; rubric = 'v1'.
--   * Calls analyzed before the criteria existed (status done, rubric null) are scored once by ca_rescore_next.
--     A re-score never writes a second note (ca_save keeps note_written) and never replaces the summary.
begin;

-- service role only: done calls with no score version yet, with their transcript (oldest first)
create or replace function public.ca_rescore_next(p_n int default 4) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'call_id', a.call_id, 'cdr_type', a.cdr_type, 'at', a.at, 'persona', a.persona, 'lead_id', c.lead_id,
           'duration', c.duration, 'direction', c.direction, 'rep_name', c.rep_name,
           'lead_name', l.data ->> 'name', 'lead_stage', l.data ->> 'stage',
           'result', a.result, 'transcript', c.ai -> 'transcript') order by a.at), '[]'::jsonb)
    from (select * from public.vc_call_ai x where x.status = 'done' and x.rubric is null
           order by x.at limit least(greatest(coalesce(p_n, 4), 1), 10)) a
    join public.vc_calls c on c.call_id = a.call_id and c.cdr_type = a.cdr_type
    left join public.app_leads l on l.id = c.lead_id
$$;
revoke all on function public.ca_rescore_next(int) from public, anon, authenticated;
grant execute on function public.ca_rescore_next(int) to service_role;

-- managers: the list now carries the criteria version
create or replace function public.ca_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'managers only'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.call_id, 'ty', a.cdr_type, 'at', a.at, 'who', a.persona, 'lead', a.lead_id,
             'name', l.data ->> 'name', 'dur', a.duration, 'st', a.status, 'sum', a.summary, 'out', a.outcome,
             'share', a.rep_share, 'score', a.score, 'rb', a.rubric, 'r', a.result, 'err', a.error) order by a.at desc)
      from public.vc_call_ai a left join public.app_leads l on l.id = a.lead_id
     where (a.at at time zone 'Asia/Jerusalem')::date between p_from and p_to), '[]'::jsonb);
end $$;
revoke all on function public.ca_list(date, date) from public, anon;
grant execute on function public.ca_list(date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
