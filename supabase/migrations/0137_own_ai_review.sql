-- 0137: כל איש צוות רואה את סקירת ה-AI והציון של השיחות והפגישות שלו בלבד. מנהלים ממשיכים לראות את כולם.
-- Orel 2026-11-26: "תן לכל אחד גישה לסיכום ai שלו לפגישות שלו, לא רק מנהלים, שילמדו מזה".
-- Read-only changes: 3 functions. No table, no data changes.
begin;

-- 1) meeting list on the client card: the score + score detail go to managers AND to the one who recorded the meeting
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
      'score', case when private.is_manager() or r.by_uid = auth.uid() then r.result->'score' end,
      'sd', case when private.is_manager() or r.by_uid = auth.uid() then r.result->'score_detail' end) order by r.started_at desc)
    from public.meet_rec r where r.lead_id = p_lead), '[]'::jsonb);
end $$;

-- 2) AI call review: managers see every call, anyone else only the calls made under their own persona
--    ('michal' is an old line of Shon's, shown as his: caWho in call-ai.js)
create or replace function public.ca_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mgr boolean := private.is_manager(); v_me text[] := private.my_personas();
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not v_mgr and 'omer' = any(v_me) then v_me := v_me || array['michal']; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.call_id, 'ty', a.cdr_type, 'at', a.at, 'who', a.persona, 'lead', a.lead_id,
             'name', l.data ->> 'name', 'dur', a.duration, 'st', a.status, 'sum', a.summary, 'out', a.outcome,
             'share', a.rep_share, 'score', a.score, 'rb', a.rubric, 'r', a.result, 'err', a.error) order by a.at desc)
      from public.vc_call_ai a left join public.app_leads l on l.id = a.lead_id
     where (a.at at time zone 'Asia/Jerusalem')::date between p_from and p_to
       and (v_mgr or a.persona = any(v_me))), '[]'::jsonb);
end $$;

-- 3) new: scored meetings in a date range (for the review screen). Managers: everyone. Anyone else: only meetings they recorded.
create or replace function public.mr_scores(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mgr boolean := private.is_manager();
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'lead', r.lead_id, 'name', l.data ->> 'name', 'kind', r.kind, 'by', r.by_name, 'who', r.by_persona,
      'at', r.started_at, 'secs', r.secs, 'score', r.result->'score', 'sd', r.result->'score_detail',
      'mine', r.by_uid = auth.uid()) order by r.started_at desc)
    from public.meet_rec r left join public.app_leads l on l.id = r.lead_id
   where r.status = 'done' and r.result->'score_detail' is not null and coalesce(r.result->>'real', '') <> 'false'
     and (r.started_at at time zone 'Asia/Jerusalem')::date between p_from and p_to
     and (v_mgr or r.by_uid = auth.uid())), '[]'::jsonb);
end $$;
revoke all on function public.mr_scores(date, date) from public, anon;
grant execute on function public.mr_scores(date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
