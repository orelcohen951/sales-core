-- 0068 (2026-11-22): meetings are booked in OUR system only, in 3 clicks from the client card.
-- Orel 2026-11-22: "לא אני לא רוצה שזה יהיה קשור לפיירברי בקביעה עצמה". Nothing is written to Fireberry.
-- Rules:
--   1. app_meets holds every meeting booked here. No direct writes: meet_book / meet_cancel only.
--   2. meet_book checks login + 2FA + that the user sees this client, that the seller is free (Fireberry appointments AND
--      meetings booked here, 15 minutes apart), that the client has no meeting set already, and a rate limit.
--   3. A meeting here is always on a client, so it counts as a meeting (Orel's rule, 0066). cal_team returns these rows
--      next to the Fireberry ones, with id 'm:<uuid>', so the team calendar and "today's meetings" show them at once.
begin;

create table if not exists public.app_meets(
  id          uuid primary key default gen_random_uuid(),
  lead_id     text not null references public.app_leads(id) on delete cascade,
  atype       text not null check (atype in ('301', '307')),
  owner       text not null check (owner in ('dana', 'michal', 'yossi')),
  coord       text,
  start_at    timestamptz not null,
  end_at      timestamptz not null,
  zoom        boolean not null default false,
  status      text not null default 'set' check (status in ('set', 'cancel')),
  subject     text,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid
);
create index if not exists app_meets_owner_start on public.app_meets(owner, start_at);
create index if not exists app_meets_lead on public.app_meets(lead_id);
alter table public.app_meets enable row level security;
alter table public.app_meets force row level security;
revoke all on public.app_meets from public, anon, authenticated;
grant select on public.app_meets to authenticated;
drop policy if exists app_meets_read on public.app_meets;
create policy app_meets_read on public.app_meets for select to authenticated using (
  private.is_allowed() and exists (select 1 from public.app_leads l where l.id = lead_id and private.can_see_lead(l.rep, l.coord, l.data)));
drop trigger if exists audit_app_meets on public.app_meets;
create trigger audit_app_meets after insert or update or delete on public.app_meets
  for each row execute function private.audit_write();

create or replace function public.meet_book(p_lead text, p_type text, p_owner text, p_date date, p_time text, p_dur int, p_zoom boolean)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare l record; my_p text[]; coord text; st timestamptz; en timestamptz; nm text; tl text; subj text; r public.app_meets;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select x.id, x.data into l from public.app_leads x where x.id = p_lead and private.can_see_lead(x.rep, x.coord, x.data);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_type not in ('301', '307') then raise exception 'bad_type' using errcode = '22023'; end if;
  if p_owner not in ('dana', 'michal', 'yossi') then raise exception 'bad_owner' using errcode = '22023'; end if;
  if p_date is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):(00|15|30|45)$' or p_dur is null or p_dur < 15 or p_dur > 240 then
    raise exception 'bad_time' using errcode = '22023'; end if;
  st := (p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Jerusalem';
  en := st + make_interval(mins => p_dur);
  if st < now() + interval '10 minutes' or st > now() + interval '60 days' then raise exception 'bad_time' using errcode = '22023'; end if;

  -- the client has no meeting set from now on (booked here, or set in Fireberry)
  if exists (select 1 from public.app_meets m where m.lead_id = p_lead and m.status = 'set' and m.end_at > now())
  or exists (select 1 from public.fb_meet_dash m where m.lead = p_lead and m.status = '3' and m.start_at > now() - interval '1 hour') then
    raise exception 'has_meeting' using errcode = '22023'; end if;
  -- the seller is free, 15 minutes apart from anything of theirs (Fireberry: any appointment not cancelled, all-day ones aside)
  if exists (select 1 from public.app_meets m where m.owner = p_owner and m.status = 'set'
              and m.start_at < en + interval '15 minutes' and m.end_at > st - interval '15 minutes')
  or exists (select 1 from public.fb_meet_dash m
              where m.owner = p_owner and coalesce(m.status, '') <> '2' and coalesce(m.subject, '') !~* '^\s*cancell?ed'
                and m.start_at < en + interval '15 minutes'
                and coalesce(m.end_at, m.start_at + interval '1 hour') > st - interval '15 minutes'
                and coalesce(m.end_at, m.start_at + interval '1 hour') - m.start_at < interval '23 hours') then
    raise exception 'busy' using errcode = '22023'; end if;
  if (select count(*) from public.app_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 minute') >= 6
  or (select count(*) from public.app_meets m where m.created_by = auth.uid() and m.created_at > now() - interval '1 day') >= 60
  then raise exception 'rate_limited' using errcode = '54000'; end if;

  -- who booked: the user's coordinator persona, else their own (a seller booking for themselves)
  my_p := private.my_personas();
  coord := coalesce((select p from unnest(my_p) p where p in ('shiran', 'omer') order by p limit 1), (select p from unnest(my_p) p order by p limit 1));
  nm := left(regexp_replace(coalesce(l.data->>'name', ''), '\s+', ' ', 'g'), 80);
  tl := case coord when 'shiran' then 'תמרה' when 'omer' then 'שון' when 'michal' then 'שון' when 'dana' then 'מור'
                   when 'yossi' then 'שניר' when 'orel' then 'אוראל' when 'or' then 'אור' end;
  subj := (case p_type when '307' then 'פגישת תכנון' else 'פגישת אפיון כללית' end) || ' ' || nm
          || case when p_zoom then ' (זום)' else '' end || coalesce(' (' || tl || ')', '');

  insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, zoom, subject, created_by)
  values (p_lead, p_type, p_owner, coord, st, en, coalesce(p_zoom, false), left(subj, 200), auth.uid()) returning * into r;
  return jsonb_build_object('id', r.id, 'subject', r.subject, 'coord', r.coord);
end $$;
revoke all on function public.meet_book(text, text, text, date, text, int, boolean) from public, anon;
grant execute on function public.meet_book(text, text, text, date, text, int, boolean) to authenticated;

-- cancel (who booked it, the seller, or a manager); the row stays, marked cancelled
create or replace function public.meet_cancel(p_id uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.app_meets m set status = 'cancel', cancelled_at = now(), cancelled_by = auth.uid()
   where m.id = p_id and m.status = 'set'
     and (m.created_by = auth.uid() or m.owner = any(private.my_personas()) or private.sees_all())
     and exists (select 1 from public.app_leads l where l.id = m.lead_id and private.can_see_lead(l.rep, l.coord, l.data));
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  return true;
end $$;
revoke all on function public.meet_cancel(uuid) from public, anon;
grant execute on function public.meet_cancel(uuid) to authenticated;

-- team calendar: Fireberry appointments + meetings booked here (always on a client -> linked)
create or replace function public.cal_team(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(x.r order by x.s) from (
    select m.start_at s, jsonb_build_array(m.fb_id, m.start_at, m.end_at, m.owner, m.coord, m.atype, m.status,
           case when ok then m.lead end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end,
           m.lead is not null) r
    from public.fb_meet_dash m
    left join public.app_leads l on l.id = m.lead
    cross join lateral (select case when m.lead is null then private.sees_all()
                                    else coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) end as ok) v
    where m.start_at >= a and m.start_at < b and m.owner is not null
      and coalesce(m.subject, '') !~* '^\s*cancell?ed'
    union all
    select m.start_at, jsonb_build_array('m:' || m.id, m.start_at, m.end_at, m.owner, m.coord, m.atype, '3',
           case when ok then m.lead_id end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end,
           true)
    from public.app_meets m
    join public.app_leads l on l.id = m.lead_id
    cross join lateral (select coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) as ok) v
    where m.status = 'set' and m.start_at >= a and m.start_at < b) x), '[]'::jsonb);
end $$;
revoke all on function public.cal_team(date, date) from public, anon;
grant execute on function public.cal_team(date, date) to authenticated;

-- ---------------------------------------------------------------- WhatsApp to the client (Orel 2026-11-22: "אין לי בעיה שישלח
-- אוטומציה דרכינו אבל כל הקשור לתשלום עדיין אין לנו והצוות יצטרך לגבות לבד")
-- Flow 'mbook': the same Meta-approved Bulldog templates Fireberry sends today, now sent by us for meetings booked here.
-- No payment link. Zoom meetings get no automatic message (the texts are about the office).
-- This one flow runs LIVE while the rest of the engine stays in shadow: auto_flows.cfg.mode = 'live' (only when the
-- global mode is 'shadow'; global 'off' stops it too, global 'test' keeps it in test).

-- template values: {meet_date} 23/11/2026, {meet_dm} 23/11, {meet_wd} ג׳
do $do$ declare d text; d0 text; begin
  d := pg_get_functiondef('private.aw_fill(text,jsonb,jsonb,jsonb)'::regprocedure); d0 := d;
  d := replace(d, $a$    'meet_day', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),$a$,
$a$    'meet_day', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),
    'meet_date', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD/MM/YYYY'), ''),
    'meet_dm', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD/MM'), ''),
    'meet_wd', coalesce((array['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''),$a$);
  if d = d0 then raise exception '0068: aw_fill anchor not found'; end if;
  execute d;
end $do$;

-- steps marked t301 / t307 go only to a meeting of that type (ctx.type)
do $do$ declare d text; d0 text; begin
  d := pg_get_functiondef('private.aw_enroll(text,text,jsonb,timestamptz)'::regprocedure); d0 := d;
  d := replace(d, $a$    if s.cond = 'day' and private.aw_is_eve(now()) then continue; end if;$a$,
$a$    if s.cond ~ '^t3[0-9]{2}$' and s.cond <> 't' || coalesce(p_ctx->>'type', '') then continue; end if;   -- 0068
    if s.cond = 'day' and private.aw_is_eve(now()) then continue; end if;$a$);
  if d = d0 then raise exception '0068: aw_enroll anchor not found'; end if;
  execute d;
end $do$;

-- a flow may run live while the engine is in shadow
do $do$ declare d text; d0 text; begin
  d := pg_get_functiondef('public.auto_claim'::regproc); d0 := d;
  d := replace(d, $a$prm jsonb;
begin$a$, $a$prm jsonb; g_mode text;
begin$a$);
  d := replace(d, $a$  for q in select * from public.auto_queue where status = 'wait'$a$, $a$  g_mode := cfg.mode;
  for q in select * from public.auto_queue where status = 'wait'$a$);
  d := replace(d, $a$    select * into f from public.auto_flows where id = q.flow;$a$, $a$    select * into f from public.auto_flows where id = q.flow;
    cfg.mode := case when g_mode = 'shadow' and f.cfg->>'mode' = 'live' then 'live' else g_mode end;   -- 0068$a$);
  d := replace(d, $a$  end loop;
  return jsonb_build_object('mode', cfg.mode, 'items', res);$a$, $a$  end loop;
  return jsonb_build_object('mode', g_mode, 'items', res);$a$);
  if position('g_mode text;' in d) = 0 or position('g_mode := cfg.mode' in d) = 0 or position('''mode'', g_mode' in d) = 0
     or position('f.cfg->>''mode'' = ''live''' in d) = 0 then raise exception '0068: auto_claim anchors not found'; end if;
  execute d;
end $do$;

alter table public.auto_steps drop constraint if exists auto_steps_cond_check;
alter table public.auto_steps add constraint auto_steps_cond_check check (cond in ('', 'no_call', 'no_confirm', 'day', 'eve', 't301', 't307'));
insert into public.auto_flows(id, code, name, wave, sort, trig, stops, on_, stop_on_reply, stages, cfg)
values ('mbook', 'M1', 'פרטי פגישה ותזכורת (פגישה שנקבעה במערכת)', 2, 38, 'נקבעה פגישה מכרטיס הלקוח במערכת (לא בזום)',
        'הפגישה בוטלה', true, false, null, '{"mode":"live"}')
on conflict (id) do nothing;
insert into public.auto_steps(flow, n, ch, wait_min, anchor, cond, body, tpl, tpl_vars) values
 ('mbook', 1, 'wa', 0, 'start', 't301',
  E'היי {first} , מה שלומך?\n\nשמחים לקראת הפגישה שלנו בתאריך {meet_date} בשעה {meet_time}  📅\nכתובת: דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7 📍\nיש חניה חינם במתחם 🚗\n\n*לפני הפגישה חובה להשלים שני דברים:*\n1️⃣ לצפות בהדרכה קצרה על עולם הנדל״ן ותהליך הליווי שלנו 🏘️\n🔗 https://youtu.be/AFtG57670jc?si=42FWmWAmpOK1ly3u\n\n2️⃣ למלא שאלון התאמה פיננסי – תנאי חובה לקיום הפגישה 🎯\nהשאלון עוזר לנו להכיר אותך ולהכין את הפגישה בצורה מדויקת\n🔗 https://forms.fillout.com/t/fTpb387eZDus\n\nמחכים לך! 🙌\nMy Side אור דמרי',
  'new_meeting_details', '{first,meet_date,meet_time}'),
 ('mbook', 2, 'wa', 0, 'start', 't307',
  E'ברוכים הבאים לתהליך הליווי של My Side 🎉\nהצעד הראשון כבר מאחוריכם – שמחים על האמון בנו ומתרגשים לצאת איתכם לדרך משותפת 🤝\n\nנקבעה לכם פגישת תכנון ביום {meet_wd} בתאריך {meet_dm} בשעה {meet_time}  📅\nכתובת: דוד סחרוב 3, ראשון לציון (מגדלי סטוצ''י), קומה 7 📍\nהפגישה תתקיים עם שניר, יועץ פיננסי בכיר בחברה 👤\n\nבפגישה נעבור על הפיננסים שלכם, נעשה סדר כלכלי ונבנה יחד תכנית ברורה לעבר העסקה הבאה שלכם 🏡📈\n\nבהצלחה בדרך החדשה!\nMy Side אור דמרי',
  'new_planning_meeting', '{meet_wd,meet_dm,meet_time}'),
 ('mbook', 3, 'wa', -1440, 'meet', 't301',
  E'היי מה נשמע? 👋🏼\nרציתי להזכיר לך על הפגישה שלנו מחר במשרד לגבי השקעות נדל"ן בישראל 🇮🇱\n\nהכתובת שלנו היא: דוד סחרוב 3 ראשל"צ 📍מגדל סטוצ''י 1 🏙️  קומה 7\n\nלשים 🩵 שהכניסה מרחוב סחרוב עצמו\nאם יש עיכוב או שינוי בבקשה נשמח לעדכון, שמרנו לך זמן במיוחד כדי לעזור לך להגיע להשקעת הנדל"ן הכי טובה בשבילך.\nנתראה!',
  'reminder', '{}')
on conflict (flow, n) do nothing;

create or replace function private.am_on_meet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'set' and not new.zoom then
    perform private.aw_enroll('mbook', new.lead_id, jsonb_build_object('key', 'm:' || new.id, 'meet', 'm:' || new.id,
      'meet_at', new.start_at, 'type', new.atype, 'seller', new.owner), now());
  elsif tg_op = 'UPDATE' and new.status = 'cancel' and old.status = 'set' then
    update public.auto_runs r set stopped_at = now(), stop_reason = 'הפגישה בוטלה'
     where r.flow = 'mbook' and r.lead_id = new.lead_id and r.ctx->>'key' = 'm:' || new.id and r.stopped_at is null;
    update public.auto_queue q set status = 'skipped', note = 'נעצר: הפגישה בוטלה', done_at = now()
      from public.auto_runs r where q.run_id = r.id and r.flow = 'mbook' and r.ctx->>'key' = 'm:' || new.id and q.status = 'wait';
  end if;
  return new;
end $$;
drop trigger if exists app_meets_auto on public.app_meets;
create trigger app_meets_auto after insert or update of status on public.app_meets
  for each row execute function private.am_on_meet();

notify pgrst, 'reload schema';
commit;
