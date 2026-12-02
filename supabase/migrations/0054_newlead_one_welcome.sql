-- 0054 (Orel 2026-11-22: "כן עדיף לשנות"): a new lead showed 3 rows under "ממתין": the day welcome AND the evening welcome
-- (0050) plus the team alert. Only one welcome is ever sent (auto_claim skips the other), but the queue looked like two
-- messages. Now aw_enroll queues only the welcome that fits the moment the lead came in, so a lead has 2 rows.
-- The same rule as auto_claim: runs.started_at = now() at enroll, and auto_claim checks aw_is_eve(started_at).
begin;

create or replace function private.aw_enroll(p_flow text, p_lead text, p_ctx jsonb, p_at timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_config; f public.auto_flows; l jsonb; ph text; rid bigint; s record; due timestamptz; mt timestamptz;
begin
  select * into cfg from public.auto_config where id = 1;
  if cfg.mode is null or cfg.mode = 'off' then return null; end if;
  select * into f from public.auto_flows where id = p_flow;
  if not found or not f.on_ then return null; end if;
  if p_at is null or p_at < now() - interval '2 hours' or p_at > now() + interval '1 day' then return null; end if;
  select data into l from public.app_leads where id = p_lead;
  if l is null or coalesce(l->>'waDupOf', '') <> '' then return null; end if;
  ph := private.aw_phone(l->>'phone');
  if ph is null or length(ph) < 8 then return null; end if;
  if exists (select 1 from public.auto_optout o where o.phone = ph) then return null; end if;
  if f.stages is not null and not (coalesce(l->>'stage', '') = any(f.stages)) then return null; end if;
  if exists (select 1 from public.auto_runs r where r.flow = p_flow and r.lead_id = p_lead and r.started_at > now() - interval '30 days'
             and case when p_ctx ? 'key' then r.ctx->>'key' = p_ctx->>'key'
                      when p_flow = 'booked' then r.ctx->>'meet' = p_ctx->>'meet'
                      else true end) then
    return null;
  end if;
  insert into public.auto_runs(flow, lead_id, phone, ctx, mode) values (p_flow, p_lead, ph, coalesce(p_ctx, '{}'), cfg.mode) returning id into rid;
  mt := nullif(p_ctx->>'meet_at', '')::timestamptz;
  for s in select * from public.auto_steps st where st.flow = p_flow and st.on_ order by st.n loop
    -- 0054: day/evening alternatives (0050): only the one that fits goes into the queue (auto_claim still checks it too)
    if s.cond = 'day' and private.aw_is_eve(now()) then continue; end if;
    if s.cond = 'eve' and not private.aw_is_eve(now()) then continue; end if;
    if s.anchor = 'meet' then
      if mt is null then continue; end if;
      due := mt + make_interval(mins => s.wait_min);
      if due < now() then continue; end if;
    else
      due := now() + make_interval(mins => s.wait_min);
    end if;
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at) values (rid, p_flow, s.n, s.ch, p_lead, ph, due);
  end loop;
  return rid;
end $$;

-- rows already waiting: the welcome that does not fit is marked skipped now (same note auto_claim would write)
update public.auto_queue q set status = 'skipped', done_at = now(),
       note = case when st.cond = 'day' then 'ליד בערב: נשלחה הודעת הערב' else 'ליד ביום: נשלחה הודעת היום' end
  from public.auto_runs r, public.auto_steps st
 where r.id = q.run_id and st.flow = q.flow and st.n = q.n and q.status = 'wait'
   and ((st.cond = 'day' and private.aw_is_eve(r.started_at)) or (st.cond = 'eve' and not private.aw_is_eve(r.started_at)));

notify pgrst, 'reload schema';
commit;
