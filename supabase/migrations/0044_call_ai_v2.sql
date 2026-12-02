-- AI call review v2 (Orel's team meeting, 2026-11-19).
--   * The summary is still saved by itself as ONE "סיכום AI" note (Orel: "תעשה את זה שישמר לבד"); call-ai now writes a
--     detailed point-form brief of everything the client said, plus the red flags by kind, so the seller knows him.
--   * Criteria 'v2': the AI decides every criterion itself (no more "לבדיקת מנהל"). Older calls are re-scored by
--     ca_rescore_next(p_n, p_rubric) for any call whose rubric is not the current one. A re-score never replaces the
--     summary and never writes a second note. A re-score of a call that is not a screening call clears its old score.
-- Nothing here touches Fireberry or Voice Center.
begin;

-- same as 0021, plus: score '-' clears the score (a re-score that finds the call is not scorable)
create or replace function public.ca_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.vc_call_ai; tag text; note jsonb; wrote boolean := false;
begin
  select * into a from public.vc_call_ai where call_id = p->>'call_id' and cdr_type = (p->>'cdr_type')::int for update;
  if a.call_id is null then raise exception 'unknown call'; end if;
  if p->>'status' not in ('done','skipped','error') then raise exception 'bad status'; end if;
  update public.vc_call_ai set
    status = p->>'status', tries = tries + 1,
    summary = coalesce(nullif(left(p->>'summary', 6000), ''), summary),
    outcome = coalesce(nullif(p->>'outcome', ''), outcome),
    rep_share = coalesce(nullif(p->>'rep_share', '')::numeric, rep_share),
    result = coalesce(p->'result', result),
    score = case when p->>'score' = '-' then null else coalesce(nullif(p->>'score', '')::int, score) end,
    rubric = coalesce(nullif(p->>'rubric', ''), rubric),
    model = coalesce(nullif(p->>'model', ''), model), error = left(p->>'error', 500), updated_at = now()
  where call_id = a.call_id and cdr_type = a.cdr_type;

  if p->>'status' = 'done' and a.lead_id is not null and coalesce(p->>'summary', '') <> '' and not a.note_written then
    tag := 'ai:' || a.call_id || ':' || a.cdr_type;
    note := jsonb_build_object(
      'ch', 'ai', 'tv', tag, 'auto', 1, 'call', a.call_id,
      'at', to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      't', to_char(a.at at time zone 'Asia/Jerusalem', 'DD.MM.YYYY HH24:MI'),
      'p', a.persona,
      'x', 'סיכום AI של שיחה: ' || left(p->>'summary', 6000));
    update public.app_leads l
       set data = jsonb_set(l.data, '{notes}', (
             select coalesce(jsonb_agg(n order by coalesce(n->>'at', '9999'), o), '[]'::jsonb) from (
               select n, o from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) with ordinality e(n, o)
               union all select note, 1000000) q(n, o)))
     where l.id = a.lead_id
       and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) x where x->>'tv' = tag);
    wrote := found;
    update public.vc_call_ai set note_written = true where call_id = a.call_id and cdr_type = a.cdr_type;
  end if;
  return jsonb_build_object('ok', true, 'note', wrote);
end $$;
revoke all on function public.ca_save(jsonb) from public, anon, authenticated;
grant execute on function public.ca_save(jsonb) to service_role;

-- service role only: done calls scored with an older criteria version (or none), with their transcript (oldest first)
drop function if exists public.ca_rescore_next(int);
create or replace function public.ca_rescore_next(p_n int default 4, p_rubric text default 'v2') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'call_id', a.call_id, 'cdr_type', a.cdr_type, 'at', a.at, 'persona', a.persona, 'lead_id', c.lead_id,
           'duration', c.duration, 'direction', c.direction, 'rep_name', c.rep_name,
           'lead_name', l.data ->> 'name', 'lead_stage', l.data ->> 'stage',
           'result', a.result, 'transcript', c.ai -> 'transcript') order by a.at), '[]'::jsonb)
    from (select * from public.vc_call_ai x where x.status = 'done' and x.rubric is distinct from p_rubric
           order by x.at limit least(greatest(coalesce(p_n, 4), 1), 10)) a
    join public.vc_calls c on c.call_id = a.call_id and c.cdr_type = a.cdr_type
    left join public.app_leads l on l.id = c.lead_id
$$;
revoke all on function public.ca_rescore_next(int, text) from public, anon, authenticated;
grant execute on function public.ca_rescore_next(int, text) to service_role;

notify pgrst, 'reload schema';
commit;
