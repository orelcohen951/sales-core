-- 0053 (Orel 2026-11-20): "תן לי את האופציה לעשות דיוור לכולם" from the "החייאת לידים" screen.
-- A blast is just a set of runs in the existing automation engine (0036/0038/0050), so every safety rule already there
-- applies: the global mode (off / shadow / test / live), quiet hours + Shabbat + holidays, daily cap, per-minute pace,
-- WhatsApp's 24h rule (Meta-approved template outside it), opt-out ("הסר"), stop + alert to the owner when the client
-- answers, stop when the lead's stage moves, "same text to the same phone within 7 days" guard.
-- Added here:
--   * 4 campaign flows (wave 4 "החייאה", one WhatsApp step each, linked to a template name):
--       revive_met     הגיעו לפגישה ולא חתמו        myside_revive_met      (new template, needs Meta approval)
--       revive_nomeet  נקבעה פגישה ולא הגיעו        myside_revive_nomeet   (new template, needs Meta approval)
--       revive_web     ליד חדש בלי נציג (וובינרים)   myside_revive_webinar  (new template, needs Meta approval)
--       revive_other   תקועים בשלבים אחרים          myside_noans_3         (already approved)
--     They never start by themselves: only revive_blast() enrolls them.
--   * revive_blast(group, lead ids, per_day, dry): managers only (2FA). dry = counts + 3 rendered samples, nothing written.
--     Not dry: shadow -> all due now (a full preview in "מה יצא", nothing sent); test -> only the first 3 (to Orel's
--     test phone); live -> spread over the coming open days, per_day messages a day from 10:00 every 4 minutes
--     (Friday max 35), so the queue never runs into the 48-hour "too late" rule and leaves room for the other flows.
--   * a lead is skipped when: no valid phone, opted out, WhatsApp duplicate, stage no longer fits, any revive message in
--     the last 60 days, or another automation is running for it now.
--   * revive_blast_stop(id): stops whatever of a blast has not gone out yet. revive_blasts(): history with live numbers.
-- Fireberry is not touched. Nothing is sent by this migration.
begin;

insert into public.auto_flows(id, code, name, wave, sort, trig, stops, on_, stop_on_reply, stages, cfg) values
 ('revive_met',    'R1', 'החייאה: הגיעו לפגישה ולא חתמו', 4, 410, 'דיוור ידני ממסך "החייאת לידים"', 'הלקוח עונה, מבקש הסרה, או שהסטטוס זז', true, true, '{meeting}', '{"blast":true}'),
 ('revive_nomeet', 'R2', 'החייאה: נקבעה פגישה ולא הגיעו', 4, 420, 'דיוור ידני ממסך "החייאת לידים"', 'הלקוח עונה, מבקש הסרה, או שהסטטוס זז', true, true, '{meeting}', '{"blast":true}'),
 ('revive_web',    'R3', 'החייאה: נרשמו לוובינר ואין נציג', 4, 430, 'דיוור ידני ממסך "החייאת לידים"', 'הלקוח עונה, מבקש הסרה, או שהסטטוס זז', true, true, '{new}', '{"blast":true}'),
 ('revive_other',  'R4', 'החייאה: תקועים בשלבים אחרים', 4, 440, 'דיוור ידני ממסך "החייאת לידים"', 'הלקוח עונה, מבקש הסרה, או שהסטטוס זז', true, true, '{noanswer,follow,contact,qualify}', '{"blast":true}')
on conflict (id) do nothing;

insert into public.auto_steps(flow, n, ch, wait_min, anchor, cond, body, tpl, tpl_vars) values
 ('revive_met', 1, 'wa', 0, 'start', '',
  E'היי {first}, כאן {rep} מ-My Side. נפגשנו לפני זמן מה ודיברנו על השקעה בנדל"ן.\nמאז נכנסו אצלנו פרויקטים חדשים, ויכול להיות שאחד מהם מתאים בדיוק למה שחיפשת.\nמתאים לך שיחה קצרה השבוע לעדכון? מספיק לענות "כן".\n(להסרה אפשר לענות "הסר")',
  'myside_revive_met', '{first,rep}'),
 ('revive_nomeet', 1, 'wa', 0, 'start', '',
  E'היי {first}, כאן {rep} מ-My Side. בזמנו קבענו פגישה לגבי השקעה בנדל"ן, ולא יצא לנו להיפגש.\nאם הנושא עדיין מעניין, אפשר לקבוע מחדש, גם בזום, וזה לוקח 30 דקות.\nמה מתאים יותר, בוקר או ערב?\n(להסרה אפשר לענות "הסר")',
  'myside_revive_nomeet', '{first,rep}'),
 ('revive_web', 1, 'wa', 0, 'start', '',
  E'היי {first}, כאן My Side. נרשמת אצלנו לוובינר על השקעות בנדל"ן, ורצינו לבדוק אם הנושא עדיין רלוונטי.\nאנחנו מציעים שיחת היכרות של 10 דקות, בלי התחייבות: בודקים יחד כמה הון עצמי יש היום ולאן אפשר להגיע איתו.\nלקבוע שיחה? מספיק לענות "כן".\n(להסרה אפשר לענות "הסר")',
  'myside_revive_webinar', '{first}'),
 ('revive_other', 1, 'wa', 0, 'start', '',
  (select body from public.auto_steps where flow = 'noans' and n = 4), 'myside_noans_3', '{first}')
on conflict (flow, n) do nothing;

create table if not exists public.revive_blasts(
  id        bigserial primary key,
  grp       text not null,
  flow      text not null,
  mode      text not null,
  per_day   int  not null,
  n_asked   int  not null,
  n_enrolled int not null,
  skipped   jsonb not null default '{}',
  first_due timestamptz,
  last_due  timestamptz,
  at        timestamptz not null default now(),
  by_user   uuid,
  stopped_at timestamptz
);
alter table public.revive_blasts enable row level security;
alter table public.revive_blasts force row level security;
revoke all on public.revive_blasts from public, anon, authenticated;
revoke all on sequence public.revive_blasts_id_seq from public, anon, authenticated;

-- sending slots for a live blast: open days only, from 10:00 every 4 minutes, Friday at most 35, never before p_from
create or replace function private.rv_slots(p_n int, p_per_day int, p_from timestamptz, hol date[]) returns setof timestamptz
language plpgsql stable set search_path = '' as $$
declare d date := (p_from at time zone 'Asia/Jerusalem')::date; left_ int := p_n; k int; dow int; t timestamptz; lim int; days int := 0;
begin
  while left_ > 0 and days < 120 loop
    dow := extract(dow from d);
    if dow <> 6 and not (d = any(coalesce(hol, '{}'))) then
      lim := case when dow = 5 then least(p_per_day, 35) else p_per_day end; k := 0;
      t := (d + time '10:00') at time zone 'Asia/Jerusalem';
      while k < lim and left_ > 0 loop
        if t >= p_from + interval '1 minute' and private.aw_open(t, hol) then return next t; left_ := left_ - 1; end if;
        k := k + 1; t := t + interval '4 minutes';
      end loop;
    end if;
    d := d + 1; days := days + 1;
  end loop;
end $$;
revoke all on function private.rv_slots(int, int, timestamptz, date[]) from public, anon, authenticated;

create or replace function public.revive_blast(p_grp text, p_ids text[], p_per_day int, p_dry boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_config; fl text; f public.auto_flows; st public.auto_steps; ok text[] := '{}'; sk jsonb := '{}';
        r record; ph text; why text; bid bigint; rid bigint; due timestamptz; i int := 0; per int; samples jsonb := '[]';
        v_first timestamptz; v_last timestamptz;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  fl := case p_grp when 'met' then 'revive_met' when 'nomeet' then 'revive_nomeet' when 'noowner' then 'revive_web' when 'other' then 'revive_other' end;
  if fl is null then raise exception 'bad_group' using errcode = '22023'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 3000 then raise exception 'bad_ids' using errcode = '22023'; end if;
  select * into cfg from public.auto_config where id = 1;
  select * into f from public.auto_flows where id = fl;
  select * into st from public.auto_steps where flow = fl and n = 1;
  per := least(greatest(coalesce(p_per_day, 60), 10), 100, greatest(cfg.daily_cap - 30, 10));
  for r in select l.id, l.data from public.app_leads l join unnest(p_ids) u(id) on u.id = l.id order by array_position(p_ids, l.id) loop
    why := null; ph := private.aw_phone(r.data->>'phone');
    if ph is null or length(ph) < 8 then why := 'nophone';
    elsif coalesce(r.data->>'waDupOf', '') <> '' then why := 'dup';
    elsif exists (select 1 from public.auto_optout o where o.phone = ph) then why := 'optout';
    elsif not (coalesce(r.data->>'stage', '') = any(f.stages)) then why := 'stage';
    elsif exists (select 1 from public.auto_runs x where (x.lead_id = r.id or x.phone = ph) and x.flow like 'revive%' and x.started_at > now() - interval '60 days') then why := 'recent';
    elsif exists (select 1 from public.auto_runs x where (x.lead_id = r.id or x.phone = ph) and x.stopped_at is null
                    and exists (select 1 from public.auto_queue q where q.run_id = x.id and q.status = 'wait')) then why := 'running';
    elsif ph = any(select private.aw_phone(x) from unnest(ok) x) then why := 'dup';
    end if;
    if why is not null then sk := jsonb_set(sk, array[why], to_jsonb(coalesce((sk->>why)::int, 0) + 1)); continue; end if;
    ok := ok || r.id;
    if jsonb_array_length(samples) < 3 then
      samples := samples || jsonb_build_array(jsonb_build_object('lead', r.id, 'name', r.data->>'name', 'text', private.aw_fill(st.body, r.data, '{}', cfg.vars)));
    end if;
  end loop;
  if p_dry then
    return jsonb_build_object('mode', cfg.mode, 'flow', fl, 'flow_on', f.on_, 'tpl', st.tpl, 'asked', array_length(p_ids, 1), 'ok', coalesce(array_length(ok, 1), 0),
      'skipped', sk, 'per_day', per, 'days', ceil(coalesce(array_length(ok, 1), 0)::numeric / per), 'samples', samples, 'test_phone', cfg.test_phone is not null);
  end if;
  if cfg.mode = 'off' then raise exception 'engine_off' using errcode = '22023'; end if;
  if not f.on_ then raise exception 'flow_off' using errcode = '22023'; end if;
  if cfg.mode = 'test' then
    if cfg.test_phone is null then raise exception 'no_test_phone' using errcode = '22023'; end if;
    ok := ok[1:3];
  end if;
  insert into public.revive_blasts(grp, flow, mode, per_day, n_asked, n_enrolled, skipped, by_user)
  values (p_grp, fl, cfg.mode, per, array_length(p_ids, 1), coalesce(array_length(ok, 1), 0), sk, auth.uid()) returning id into bid;
  for r in select u.id, u.i, l.data,
                  case when cfg.mode = 'live' then s.t else now() + make_interval(secs => u.i) end due
             from unnest(ok) with ordinality u(id, i)
             join public.app_leads l on l.id = u.id
             left join private.rv_slots(coalesce(array_length(ok, 1), 0), per, now(), cfg.holidays) with ordinality s(t, i) on s.i = u.i loop
    if r.due is null then continue; end if;
    ph := private.aw_phone(r.data->>'phone');
    insert into public.auto_runs(flow, lead_id, phone, ctx, mode) values (fl, r.id, ph, jsonb_build_object('blast', bid), cfg.mode) returning id into rid;
    insert into public.auto_queue(run_id, flow, n, ch, lead_id, phone, due_at) values (rid, fl, 1, 'wa', r.id, ph, r.due);
    v_first := least(coalesce(v_first, r.due), r.due); v_last := greatest(coalesce(v_last, r.due), r.due);
  end loop;
  update public.revive_blasts set first_due = v_first, last_due = v_last where id = bid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'insert', 'revive_blasts', bid::text, jsonb_build_object('grp', p_grp, 'mode', cfg.mode, 'n', coalesce(array_length(ok, 1), 0), 'per_day', per));
  return jsonb_build_object('id', bid, 'mode', cfg.mode, 'enrolled', coalesce(array_length(ok, 1), 0), 'skipped', sk, 'first_due', v_first, 'last_due', v_last);
end $$;
revoke all on function public.revive_blast(text, text[], int, boolean) from public, anon;
grant execute on function public.revive_blast(text, text[], int, boolean) to authenticated;

create or replace function public.revive_blast_stop(p_id bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  with r as (update public.auto_runs set stopped_at = now(), stop_reason = 'הדיוור נעצר'
              where stopped_at is null and (ctx->>'blast')::bigint = p_id returning id)
  update public.auto_queue q set status = 'skipped', note = 'נעצר: הדיוור נעצר', done_at = now() from r where q.run_id = r.id and q.status = 'wait';
  get diagnostics n = row_count;
  update public.revive_blasts set stopped_at = coalesce(stopped_at, now()) where id = p_id;
  insert into public.audit_log(actor_id, action, table_name, record_id, details) values (auth.uid(), 'update', 'revive_blasts', p_id::text, jsonb_build_object('stopped', n));
  return n;
end $$;
revoke all on function public.revive_blast_stop(bigint) from public, anon;
grant execute on function public.revive_blast_stop(bigint) to authenticated;

create or replace function public.revive_blasts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'grp', b.grp, 'mode', b.mode, 'per_day', b.per_day, 'n', b.n_enrolled,
      'at', b.at, 'first_due', b.first_due, 'last_due', b.last_due, 'stopped', b.stopped_at, 'by', (select p.full_name from public.profiles p where p.id = b.by_user),
      'wait', s.wait, 'sent', s.sent, 'shadow', s.shadow, 'test', s.test, 'skipped', s.skipped, 'failed', s.failed, 'replied', s.replied) order by b.id desc)
    from public.revive_blasts b
    cross join lateral (
      select count(*) filter (where q.status = 'wait') wait, count(*) filter (where q.status = 'sent') sent,
             count(*) filter (where q.status = 'shadow') shadow, count(*) filter (where q.status = 'test') test,
             count(*) filter (where q.status = 'skipped') skipped, count(*) filter (where q.status = 'failed') failed,
             count(*) filter (where ru.stop_reason = 'הלקוח ענה') replied
        from public.auto_runs ru join public.auto_queue q on q.run_id = ru.id
       where (ru.ctx->>'blast')::bigint = b.id) s
    where b.at > now() - interval '120 days'), '[]');
end $$;
revoke all on function public.revive_blasts() from public, anon;
grant execute on function public.revive_blasts() to authenticated;

notify pgrst, 'reload schema';
commit;
