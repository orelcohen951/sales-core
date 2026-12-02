-- 0038 (2026-11-19): automations and WhatsApp's 24-hour rule.
-- Bulldog's number is the official WhatsApp Business API. A free-text message to a client who has not written to the number
-- in the last 24 hours is refused ("waba:message_window_expired, Template message required"). Almost every automation
-- message goes to such a client, so:
--   * every WhatsApp step can carry a Meta-approved template (auto_steps.tpl + tpl_vars = the {{1}},{{2}}.. values in order)
--   * auto_claim sends free text only when the client wrote in the last 23.5h; otherwise the template; with no template the
--     message is skipped with a clear reason (no failed sends). Shadow mode records which way it would have gone.
--   * auto_tpls() / auto_set_tpl(): the screen shows and edits the template per step (managers, 2FA).
-- Nothing is sent by this migration and the mode stays as it is (off).
begin;

alter table public.auto_steps add column if not exists tpl text check (tpl is null or (tpl ~ '^[a-z0-9_]+$' and length(tpl) <= 512));
alter table public.auto_steps add column if not exists tpl_vars text[] not null default '{}';
alter table public.auto_queue add column if not exists tpl text;
alter table public.auto_config add column if not exists tpl_lang text not null default 'he' check (tpl_lang ~ '^[a-z]{2}(_[A-Z]{2})?$');

-- the variables each template will carry, in order ({{1}}, {{2}} ...); the template itself is created in Bulldog and approved by Meta
update public.auto_steps s set tpl_vars = v.vars from (values
  ('newlead', 1, array['first','coord']), ('noans', 1, array['first','coord']), ('noans', 2, array['first']), ('noans', 4, array['first']),
  ('noshow', 1, array['first']), ('booked', 1, array['first','meet_time','address','waze']), ('nosign', 1, array['first']), ('nosign', 3, array['first']),
  ('signed', 1, array['first','rep']), ('signed', 2, array['pay_link']), ('signed', 3, array[]::text[]), ('signed', 4, array['first'])
) v(flow, n, vars) where s.flow = v.flow and s.n = v.n and s.tpl_vars = '{}';

-- Meta refuses a template that starts or ends with a variable: the 4 texts that did are reworded the same way here
-- (only where the text is still the original), so the free text and the template say the same thing.
update public.auto_steps set body = 'היי ' || body where flow = 'noans' and n = 4 and body like '{first}, לא רוצה להטריד%';
update public.auto_steps set body = 'היי ' || body where flow = 'nosign' and n = 3 and body like '{first}, הרבה משקיעים%';
update public.auto_steps set body = 'היי ' || body where flow = 'signed' and n = 1 and body like '{first}, ברוך הבא%';
update public.auto_steps set body = body || E'\nתודה, צוות My Side' where flow = 'signed' and n = 2 and body = 'לפתיחת התיק: דמי פתיחה 5,770 ש"ח + מע"מ בקישור מאובטח: {pay_link}';

create or replace function private.aw_window_open(ph text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(ph is not null and exists (select 1 from public.wa_messages m where m.client_phone = ph and m.direction = 'in'
                                              and m.at > now() - interval '23 hours 30 minutes'), false)
$$;
revoke all on function private.aw_window_open(text) from public, anon, authenticated;

create or replace function public.auto_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_config; q record; l jsonb; ru public.auto_runs; st public.auto_steps; f public.auto_flows; txt text; why text;
        sent_today int; n_out int := 0; res jsonb := '[]'; to_ph text; how text; prm jsonb;
begin
  select * into cfg from public.auto_config where id = 1;
  if cfg.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', res); end if;
  -- a send that never reported back (function crashed) is not retried blindly
  update public.auto_queue set status = 'failed', note = 'לא התקבל אישור שליחה', done_at = now()
   where status = 'sending' and claimed_at < now() - interval '15 minutes';
  if not cfg.ignore_hours and not private.aw_open(now(), cfg.holidays) then return jsonb_build_object('mode', cfg.mode, 'closed', true, 'items', res); end if;
  select count(*) into sent_today from public.auto_queue
   where ch = 'wa' and status in ('sent', 'test', 'sending') and done_at >= date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem';
  for q in select * from public.auto_queue where status = 'wait' and due_at <= now() order by due_at, id limit 60 for update skip locked loop
    why := null;
    select * into ru from public.auto_runs where id = q.run_id;
    select * into f from public.auto_flows where id = q.flow;
    select * into st from public.auto_steps where flow = q.flow and n = q.n;
    select data into l from public.app_leads where id = q.lead_id;
    if ru.stopped_at is not null then why := 'הרצף נעצר';
    elsif not f.on_ then why := 'האוטומציה כובתה';
    elsif st.flow is null or not st.on_ then why := 'השלב כובה';
    elsif l is null then why := 'הליד לא נמצא';
    elsif q.due_at < now() - interval '48 hours' then why := 'איחור של יותר מ-48 שעות';
    elsif f.stages is not null and not (coalesce(l->>'stage', '') = any(f.stages)) then why := 'הסטטוס כבר לא מתאים';
    elsif q.ch = 'wa' and exists (select 1 from public.auto_optout o where o.phone = q.phone) then why := 'הלקוח ביקש הסרה';
    elsif st.cond = 'no_call' and exists (select 1 from public.vc_calls c where c.lead_id = q.lead_id and c.at >= ru.started_at - interval '10 minutes') then why := 'כבר הייתה שיחה';
    elsif st.cond = 'no_confirm' and coalesce((ru.ctx->>'confirmed')::boolean, false) then why := 'הלקוח אישר הגעה';
    end if;
    if why is null then
      txt := private.aw_fill(st.body, l, ru.ctx, cfg.vars);
      if txt ~ '\{[a-z_]+\}' or txt ~ ':\s*$' then why := 'חסר קישור או פרט בהגדרות'; end if;
    end if;
    if why is null and q.ch = 'wa' and exists (select 1 from public.wa_messages m where m.client_phone = q.phone and m.direction = 'out'
                                                and m.body = txt and m.at > now() - interval '7 days') then
      why := 'אותה הודעה כבר נשלחה ב-7 הימים האחרונים';
    end if;
    -- WhatsApp's 24h rule (Bulldog = official WABA): free text only if the client wrote to us in the last 23.5h,
    -- otherwise only a Meta-approved template. No template = skip now (instead of a failed send).
    how := null; prm := '[]';
    if why is null and q.ch = 'wa' then
      if private.aw_window_open(case when cfg.mode = 'test' then cfg.test_phone else q.phone end) then how := 'text';
      elsif st.tpl is not null then
        how := 'tpl';
        select coalesce(jsonb_agg(private.aw_fill('{' || v || '}', l, ru.ctx, cfg.vars) order by i), '[]') into prm
          from unnest(st.tpl_vars) with ordinality u(v, i);
        if exists (select 1 from jsonb_array_elements_text(prm) e where btrim(e) = '') then why := 'חסר פרט לתבנית'; end if;
      elsif cfg.mode = 'shadow' then how := 'blocked';   -- shadow shows it, marked: live would skip it
      else why := 'הלקוח לא כתב ב-24 השעות האחרונות, ולכן וואטסאפ מחייב תבנית מאושרת (חסרה תבנית לשלב)';
      end if;
    end if;
    if why is not null then
      update public.auto_queue set status = 'skipped', note = why, done_at = now(), body = coalesce(txt, '') where id = q.id;
      continue;
    end if;
    if q.ch in ('alert', 'task') then
      if cfg.mode <> 'shadow' then
        insert into public.auto_alerts(personas, lead_id, kind, body)
        values (array_remove(array[l->>'coord', l->>'rep'], null), q.lead_id, q.ch, txt);
      end if;
      update public.auto_queue set status = case when cfg.mode = 'shadow' then 'shadow' else 'sent' end, body = txt, done_at = now() where id = q.id;
      continue;
    end if;
    if cfg.mode = 'shadow' then
      update public.auto_queue set status = 'shadow', body = txt, tpl = case when how = 'tpl' then st.tpl end,
             note = case how when 'tpl' then 'היה נשלח כתבנית ' || st.tpl when 'text' then 'היה נשלח כטקסט חופשי (הלקוח כתב ב-24 שעות)'
                           when 'blocked' then 'במצב חי היה נחסם: הלקוח לא כתב ב-24 שעות ואין תבנית מאושרת' end, done_at = now() where id = q.id;
      continue;
    end if;
    if sent_today + n_out >= cfg.daily_cap or n_out >= cfg.per_run then continue; end if;   -- waits for the next minute / day
    to_ph := case when cfg.mode = 'test' then cfg.test_phone else q.phone end;
    if to_ph is null then continue; end if;
    if cfg.mode = 'test' then txt := '🧪 בדיקה · ' || f.name || ' · עבור ' || coalesce(nullif(l->>'name', ''), 'לקוח') || E'\n\n' || txt; end if;
    update public.auto_queue set status = 'sending', body = txt, tries = tries + 1, claimed_at = now(),
           tpl = case when how = 'tpl' then st.tpl end where id = q.id;
    n_out := n_out + 1;
    res := res || jsonb_build_array(jsonb_build_object('id', q.id, 'phone', '+972' || to_ph, 'text', txt, 'mode', cfg.mode)
               || case when how = 'tpl' then jsonb_build_object('tpl', st.tpl, 'lang', cfg.tpl_lang, 'params', prm) else '{}'::jsonb end);
  end loop;
  return jsonb_build_object('mode', cfg.mode, 'items', res);
end $$;
revoke all on function public.auto_claim() from public, anon, authenticated;
grant execute on function public.auto_claim() to service_role;

create or replace function public.auto_tpls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('lang', (select tpl_lang from public.auto_config where id = 1),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('flow', s.flow, 'n', s.n, 'tpl', s.tpl, 'vars', to_jsonb(s.tpl_vars)) order by s.flow, s.n)
                         from public.auto_steps s where s.ch = 'wa'), '[]'));
end $$;
revoke all on function public.auto_tpls() from public, anon;
grant execute on function public.auto_tpls() to authenticated;

create or replace function public.auto_set_tpl(p_flow text, p_n int, p_tpl text, p_vars text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := nullif(lower(btrim(coalesce(p_tpl, ''))), ''); v text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if t is not null and (t !~ '^[a-z0-9_]+$' or length(t) > 512) then raise exception 'bad_tpl' using errcode = '22023'; end if;
  foreach v in array coalesce(p_vars, '{}') loop
    if v !~ '^[a-z_]{1,32}$' then raise exception 'bad_var' using errcode = '22023'; end if;
  end loop;
  if coalesce(array_length(p_vars, 1), 0) > 10 then raise exception 'bad_var' using errcode = '22023'; end if;
  update public.auto_steps set tpl = t, tpl_vars = coalesce(p_vars, '{}') where flow = p_flow and n = p_n and ch = 'wa';
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'auto_steps', p_flow || ':' || p_n, jsonb_build_object('tpl', t, 'vars', p_vars));
end $$;
revoke all on function public.auto_set_tpl(text, int, text, text[]) from public, anon;
grant execute on function public.auto_set_tpl(text, int, text, text[]) to authenticated;

commit;
