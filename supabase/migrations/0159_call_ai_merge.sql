-- סיכום AI: שיחה שנותקה וחודשה (אותו לקוח, אותו איש צוות, תוך 45 דקות) מסוכמת כשיחה אחת, בהערה אחת
-- Orel 2026-11-29 (client יצחק סויס): Mor's call cut off after 2.5 minutes, she called back for 10 minutes. Each leg got
-- its own summary, so the card showed only the short leg ("גיל, עיסוק... לא עלו") while the real facts were in the second.
-- Now:
--   1. ca_next hands the function, for every call, the earlier legs of the same conversation ('prev': same lead, same
--      persona, other call_id, started up to 45 minutes before). The function summarizes all legs together.
--   2. A queued leg that already has a later leg waiting is not summarized alone: it is marked skipped / outcome 'merged'
--      (the later leg carries it).
--   3. ca_save gets p.merged = [{call_id, cdr_type}] and removes those legs' earlier "סיכום AI" notes from the client card,
--      so the card keeps ONE note for the whole conversation. Only notes with tv 'ai:<call>:<type>' of that same lead.
-- Nothing else changes. Service role only, as before (the function runs with the cron secret).

create or replace function public.ca_next(p_since timestamp with time zone, p_n integer default 5)
returns jsonb language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.vc_call_ai(call_id, cdr_type, at, persona, lead_id, duration)
  select c.call_id, c.cdr_type, c.at, c.persona, c.lead_id, c.duration
    from public.vc_calls c
   where c.at >= p_since and c.answered and c.persona is not null and c.duration >= 30
     and jsonb_typeof(c.ai -> 'transcript') = 'array' and jsonb_array_length(c.ai -> 'transcript') >= 4
  on conflict (call_id, cdr_type) do nothing;

  -- an earlier leg whose conversation continues in a later leg: summarized together with the later one
  update public.vc_call_ai x set status = 'skipped', outcome = 'merged', updated_at = now()
   where x.status = 'queued' and x.at >= p_since and x.lead_id is not null
     and exists (select 1 from public.vc_call_ai n
                  where n.lead_id = x.lead_id and n.persona = x.persona and n.call_id <> x.call_id
                    and n.at > x.at and n.at <= x.at + interval '45 minutes');

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'call_id', a.call_id, 'cdr_type', a.cdr_type, 'at', a.at, 'persona', a.persona, 'lead_id', c.lead_id,
             'duration', c.duration, 'direction', c.direction, 'rep_name', c.rep_name,
             'lead_name', l.data ->> 'name', 'lead_stage', l.data ->> 'stage',
             'transcript', c.ai -> 'transcript',
             'prev', (select coalesce(jsonb_agg(jsonb_build_object('call_id', p.call_id, 'cdr_type', p.cdr_type, 'at', p.at,
                                                                  'duration', pc.duration, 'transcript', pc.ai -> 'transcript') order by p.at), '[]'::jsonb)
                        from public.vc_call_ai p
                        join public.vc_calls pc on pc.call_id = p.call_id and pc.cdr_type = p.cdr_type
                       where a.lead_id is not null and p.lead_id = a.lead_id and p.persona = a.persona
                         and p.call_id <> a.call_id and p.at < a.at and p.at >= a.at - interval '45 minutes'
                         and jsonb_typeof(pc.ai -> 'transcript') = 'array'
                         -- one leg per call (Voice Center can store the same call as several cdr_types)
                         and p.cdr_type = (select min(q.cdr_type) from public.vc_call_ai q where q.call_id = p.call_id))
           ) order by a.at)
      from (select * from public.vc_call_ai x
             where x.at >= p_since and (x.status = 'queued' or (x.status = 'error' and x.tries < 3))
             order by x.at limit least(greatest(coalesce(p_n, 5), 1), 20)) a
      join public.vc_calls c on c.call_id = a.call_id and c.cdr_type = a.cdr_type
      left join public.app_leads l on l.id = c.lead_id), '[]'::jsonb);
end $function$;

create or replace function public.ca_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare a public.vc_call_ai; tag text; note jsonb; wrote boolean := false; old text[];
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
    -- earlier legs of this conversation: their own notes go away, this note covers them
    if jsonb_typeof(p->'merged') = 'array' then
      select array_agg('ai:' || (m->>'call_id') || ':' || (m->>'cdr_type')) into old
        from jsonb_array_elements(p->'merged') m
       where exists (select 1 from public.vc_call_ai v where v.call_id = m->>'call_id' and v.cdr_type::text = m->>'cdr_type' and v.lead_id = a.lead_id);
      if old is not null then
        update public.app_leads l
           set data = jsonb_set(l.data, '{notes}', (
                 select coalesce(jsonb_agg(n order by o), '[]'::jsonb)
                   from jsonb_array_elements(l.data->'notes') with ordinality e(n, o)
                  where not (coalesce(n->>'tv', '') = any(old))))
         where l.id = a.lead_id and jsonb_typeof(l.data->'notes') = 'array';
      end if;
    end if;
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
end $function$;

revoke all on function public.ca_next(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.ca_save(jsonb) from public, anon, authenticated;
grant execute on function public.ca_next(timestamptz, integer) to service_role;
grant execute on function public.ca_save(jsonb) to service_role;
