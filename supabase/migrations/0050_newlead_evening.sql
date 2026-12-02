-- 0050 (Orel 2026-11-20): a lead who leaves details in the evening gets a different welcome.
-- "if a lead leaves a message after 18:00 he gets a welcome with the question: when is it convenient to call you back tomorrow".
-- Evening = the flow started Sun-Thu between 18:00 and 21:00 (Israel). After 21:00 the message waits for the morning
-- (quiet hours), so the normal "I'll call you in a few minutes" welcome fits then.
-- New step conditions: 'day' (send only when not evening) and 'eve' (send only in the evening).

alter table public.auto_steps drop constraint if exists auto_steps_cond_check;
alter table public.auto_steps add constraint auto_steps_cond_check check (cond in ('', 'no_call', 'no_confirm', 'day', 'eve'));

-- (myside.eve_override lets the local tests pin day/evening; nothing in production sets it)
create or replace function private.aw_is_eve(t timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('myside.eve_override', true), '')::boolean,
                  extract(dow from t at time zone 'Asia/Jerusalem') between 0 and 4
                  and (t at time zone 'Asia/Jerusalem')::time >= time '18:00' and (t at time zone 'Asia/Jerusalem')::time < time '21:00')
$$;
revoke all on function private.aw_is_eve(timestamptz) from public, anon, authenticated;

update public.auto_steps set cond = 'day' where flow = 'newlead' and n = 1;
insert into public.auto_steps(flow, n, ch, wait_min, anchor, cond, body, tpl, tpl_vars) values
 ('newlead', 3, 'wa', 0, 'start', 'eve',
  E'היי {first}, כאן {coord} מ-My Side 👋\nקיבלתי את הפרטים שהשארת לגבי השקעה בנדל"ן, תודה!\nכדי שנחזור אליך מחר בזמן שנוח לך, מה מתאים יותר: בוקר, צהריים או ערב?',
  'myside_new_lead_eve', '{first,coord}')
on conflict (flow, n) do update set ch = excluded.ch, wait_min = excluded.wait_min, anchor = excluded.anchor, cond = excluded.cond,
  body = excluded.body, tpl = excluded.tpl, tpl_vars = excluded.tpl_vars;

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
    elsif st.cond = 'day' and private.aw_is_eve(ru.started_at) then why := 'ליד בערב: נשלחה הודעת הערב';
    elsif st.cond = 'eve' and not private.aw_is_eve(ru.started_at) then why := 'ליד ביום: נשלחה הודעת היום';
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
