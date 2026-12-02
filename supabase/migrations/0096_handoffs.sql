-- 0096 (Orel 2026-11-24, list items 9 + 10): automatic hand-overs to suppliers, from the company Bulldog number.
--
--   shoresh  "כל לקוח שסגר הסכם ליווי והעביר מקדמה: בקשה לאישור עקרוני נשלח לשורש" (with Tohar, Shoresh and the client).
--            When: the client entered support (0043 deal_alerts kind 'agr', or a digital signature of the SUPPORT agreement,
--            never a purchase request). Then it WAITS for "המקדמה התקבלה" (need_paid, default on): the system has no payment
--            signal yet, so Tohar / a manager presses it in the screen. Then it goes out.
--            How (sh_how), default 'msg' (Orel 2026-11-24, decision card): the Bulldog number is an official WABA number and
--            Bulldog does NOT support groups on WABA numbers, so יד 2 clients go to Shoresh + Naomi as private messages with the
--            client's details, and Tohar gets the same message. Not יד 2 = nothing sent (marked).
--            'join' (needs a WhatsApp Web number in Bulldog) = ONE group per client: the 0047/0048
--            support group (client + Mor + Snir, + Tohar via wg_config base) already opened at signing; after the deposit, on
--            יד 2, Shoresh + Naomi are added to it and sh_join is sent there. Not יד 2 = nothing to add (marked).
--            'group' = a separate WhatsApp group "אישור עקרוני · {name}" with the client + Shoresh + Naomi (Shoresh) + Tohar
--            and an opening message, or 'msg' = a private message to Shoresh (and a copy to Tohar) with the client's details.
--            Orel 2026-11-24: "פותחים קבוצת ווצאפ תמיד, אבל מכניסים את שורש ונעמי רק ביד 2" (sh_y2_only): the group always
--            opens (client + Tohar); Shoresh + Naomi join only יד 2. Track = 0047 wg_track (Fireberry deal type, else the client
--            dashboard, else a signed יד 1 agreement). Unknown track: re-checked every 30 minutes for 24h (Fireberry sync brings
--            the deal), then the group opens without Shoresh (noted). In 'msg' mode a non-יד 2 client gets nothing.
--   ins      "ברגע שהלקוח חותם על הדירה תהיה אוטומציה ישירות לסוכן ביטוח" = Ariel Marciano (Orel 2026-11-24).
--            When: the client bought the apartment (Fireberry 51 סגר דירה or our status חוזה נחתם, same rule as 0043
--            deal_bought; a Fireberry change older than 3 days is history, no hand-over). A private message to the agent with
--            the client's details, plus an optional intro message to the client (ins_client, empty = not sent).
--
-- Safety: EVERYTHING OFF. mode off (default) / test / live (admin only) + each kind has its own switch (off by default).
--   off   nothing is sent; every case is still listed in the screen ("ממתין") so you see what would have happened.
--   test  everything goes ONLY to test_phone (Orel), group named "בדיקה · ...". No client, no supplier, no Tohar.
--   live  the real thing. Rows that waited more than 2 days are never sent (no surprise batch when switching on).
-- WhatsApp's 24h rule: a private message to someone who did not write to the Bulldog number in the last 24h needs a
-- Meta-approved template (sh_tpl / ins_tpl, params = sh_params / ins_params). Without one the send fails with a clear note.
-- One hand-over per client per kind, ever. Sender = the auto-wa Edge Function (1-minute schedule), ho_claim -> ho_done.
begin;

create table if not exists public.ho_config(
  id          int primary key default 1 check (id = 1),
  mode        text not null default 'off' check (mode in ('off', 'test', 'live')),
  test_phone  text,
  sh_on       boolean not null default false,
  ins_on      boolean not null default false,
  need_paid   boolean not null default true,          -- shoresh waits for "המקדמה התקבלה"
  delay_min   int not null default 10 check (delay_min between 0 and 1440),
  tohar_phone text not null default '',
  naomi_phone text not null default '',               -- Naomi at Shoresh: joins the group too
  sh_y2_only  boolean not null default true,          -- Shoresh + Naomi join only יד 2 groups (the group itself always opens)
  sh_name     text not null default 'שורש משכנתאות',
  sh_phone    text not null default '',
  sh_how      text not null default 'msg' check (sh_how in ('join', 'group', 'msg')),
  sh_join     text not null default '',               -- 'join': the message in the client's support group when Shoresh + Naomi join
  sh_gname    text not null default 'אישור עקרוני · {name}',
  sh_welcome  text not null default '',               -- 'group' + יד 2: the opening message (Shoresh + Naomi inside)
  sh_welcome1 text not null default '',               -- 'group', not יד 2: the opening message (client + Tohar + Mor + Snir)
  sh_msg      text not null default '',               -- 'msg': the private message to Shoresh
  sh_tpl      text not null default '', sh_params text[] not null default '{}',
  ins_name    text not null default 'אריאל מרציאנו',
  ins_phone   text not null default '',               -- Ariel Marciano: phone set in the screen (no phones in the repo)
  ins_msg     text not null default '',
  ins_client  text not null default '',
  ins_tpl     text not null default '', ins_params text[] not null default '{}',
  mode_at     timestamptz, mode_by uuid,
  updated_at  timestamptz not null default now(), updated_by uuid
);
insert into public.ho_config(id, sh_join, sh_welcome, sh_welcome1, sh_msg, ins_msg) values (1,
'שלום לכולם 👋
צירפנו לקבוצה את שורש משכנתאות (כולל נעמי) כדי להתחיל את תהליך האישור העקרוני למשכנתא של {name}.
{first}, כאן יבקשו ממך את המסמכים הדרושים ויעדכנו אותך בכל שלב.
שורש, פרטי הלקוח: {name}, טלפון {phone}{email_line}. מסלול: {track}{project_line}. איש המכירות: {rep}.
תודה ובהצלחה!
צוות מיי סייד',
'שלום לכולם 👋
פתחנו את הקבוצה הזו כדי להתחיל את תהליך האישור העקרוני למשכנתא של {name}.
{first}, בקבוצה נמצאים שורש משכנתאות (כולל נעמי), טוהר, מור ושניר ממיי סייד. כאן יבקשו ממך את המסמכים הדרושים ויעדכנו אותך בכל שלב.
שורש, פרטי הלקוח: {name}, טלפון {phone}{email_line}. מסלול: {track}{project_line}. איש המכירות: {rep}.
תודה ובהצלחה!
צוות מיי סייד',
'היי {first}, מזל טוב על הכניסה לליווי! 🎉
פתחנו את הקבוצה הזו כדי להתחיל את תהליך האישור העקרוני למשכנתא.
בקבוצה נמצאים טוהר, מור ושניר ממיי סייד. טוהר תבקש ממך את המסמכים הדרושים ותעדכן אותך בכל שלב.
תודה ובהצלחה!
צוות מיי סייד',
'היי, כאן מיי סייד 👋
לקוח חדש נכנס אצלנו לליווי ושילם מקדמה. נשמח שתתחילו איתו תהליך אישור עקרוני למשכנתא:
שם: {name}
טלפון: {phone}{email_line}
מסלול: {track}{project_line}
איש קשר אצלנו: {rep} / טוהר
תודה!',
'היי אריאל, כאן מיי סייד 👋
לקוח שלנו חתם עכשיו על חוזה לרכישת דירה ויצטרך ביטוח משכנתא:
שם: {name}
טלפון: {phone}{email_line}
מסלול: {track}{project_line}
איש קשר אצלנו: {rep}
נשמח שתיצור איתו קשר. תודה!')
on conflict do nothing;

create table if not exists public.handoffs(
  id         bigserial primary key,
  lead_id    text not null,
  kind       text not null check (kind in ('shoresh', 'ins')),
  name       text not null default '',
  phone      text not null default '',
  via        text not null default '',               -- 'auto' / manager's name
  status     text not null default 'queued' check (status in ('wait_pay', 'queued', 'sending', 'done', 'failed', 'skipped')),
  mode       text,
  due_at     timestamptz not null default now(),
  paid_at    timestamptz, paid_by uuid,
  sent       jsonb not null default '[]',            -- what went out: [{to, ok, err}]
  group_id   text, invite text,
  note       text not null default '',
  tries      int not null default 0,
  created_at timestamptz not null default now(),
  done_at    timestamptz,
  unique (lead_id, kind)
);
create index if not exists handoffs_due on public.handoffs(due_at) where status = 'queued';
do $$ declare t text; begin
  foreach t in array array['ho_config', 'handoffs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- helpers
create or replace function private.ho_fill(t text, l public.app_leads) returns text
language plpgsql stable security definer set search_path = '' as $$
declare tr jsonb := private.wg_track(l); d jsonb := l.data; ph text := private.vc_phone(d->>'phone'); em text := btrim(coalesce(d->>'email', ''));
        idn text := coalesce(nullif(btrim(d->'p'->>'idn'), ''), nullif(btrim(d->>'idn'), ''), '');
begin
  return replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(t, ''),
    '{first}', coalesce(nullif(split_part(btrim(coalesce(d->>'name', '')), ' ', 1), ''), '')),
    '{name}', btrim(coalesce(d->>'name', ''))),
    '{phone}', case when ph is null then 'חסר' else '0' || ph end),
    '{email_line}', case when em <> '' then ', מייל ' || em else '' end),
    '{email}', em),
    '{idn}', idn),
    '{track}', case tr->>'t' when 'y1' then 'יד 1' when 'y2' then 'יד 2' else 'לא ידוע' end),
    '{project_line}', case when coalesce(tr->>'p', '') <> '' then ', פרויקט ' || (tr->>'p') else '' end),
    '{project}', coalesce(tr->>'p', '')),
    '{rep}', private.aw_name_of(coalesce(nullif(l.rep, ''), d->>'rep', d->>'coord')));
end $$;

-- record one hand-over (once per client per kind, ever)
create or replace function private.ho_add(l public.app_leads, k text, how text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare cfg public.ho_config; n int;
begin
  select * into cfg from public.ho_config where id = 1;
  insert into public.handoffs(lead_id, kind, name, phone, via, status, due_at)
  values (l.id, k, left(btrim(coalesce(l.data->>'name', '')), 80), coalesce(private.vc_phone(l.data->>'phone'), ''), how,
          case when k = 'shoresh' and cfg.need_paid then 'wait_pay' else 'queued' end,
          now() + make_interval(mins => cfg.delay_min))
  on conflict (lead_id, kind) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ---------------------------------------------------------------- triggers (never block the save they ride on)
-- shoresh 1/2: the client entered support (0043 closed-deal record)
create or replace function private.ho_on_deal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads;
begin
  if new.kind <> 'agr' then return null; end if;
  select * into l from public.app_leads where id = new.lead_id;
  if found then perform private.ho_add(l, 'shoresh', 'auto'); end if;
  return null;
exception when others then raise warning 'ho_on_deal: %', sqlerrm; return null;
end $$;
drop trigger if exists deal_alerts_ho on public.deal_alerts;
create trigger deal_alerts_ho after insert on public.deal_alerts for each row execute function private.ho_on_deal();

-- shoresh 2/2: the SUPPORT agreement was signed digitally (a purchase request never counts)
create or replace function private.ho_on_sign() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads;
begin
  if new.status <> 'signed' or old.status = 'signed' then return null; end if;
  if new.tpl like 'kg%' or new.title like '%בקשה לרכישת%' or new.title like '%בקשת רכישה%' then return null; end if;
  select * into l from public.app_leads where id = new.lead_id;
  if found then perform private.ho_add(l, 'shoresh', 'auto'); end if;
  return null;
exception when others then raise warning 'ho_on_sign: %', sqlerrm; return null;
end $$;
drop trigger if exists es_requests_ho on public.es_requests;
create trigger es_requests_ho after update of status on public.es_requests for each row execute function private.ho_on_sign();

-- ins: the client bought the apartment (same rule as 0043 deal_bought, 3-day Fireberry history guard)
create or replace function private.ho_on_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t timestamptz;
begin
  if tg_op <> 'UPDATE' then return null; end if;
  if not (private.deal_bought(new.data) and not private.deal_bought(old.data)) then return null; end if;
  if coalesce(new.data->>'ss', '') is not distinct from coalesce(old.data->>'ss', '') then      -- moved by Fireberry
    t := private.fb_ts(new.data->'fb'->>'statusChangedAt');
    if t is not null and t < now() - interval '3 days' then return null; end if;
  end if;
  perform private.ho_add(new, 'ins', 'auto');
  return null;
exception when others then raise warning 'ho_on_lead: %', sqlerrm; return null;
end $$;
drop trigger if exists app_leads_ho on public.app_leads;
create trigger app_leads_ho after update of data on public.app_leads for each row execute function private.ho_on_lead();

-- ---------------------------------------------------------------- the sender (auto-wa Edge Function, service role)
-- at most 1 hand-over a minute. Item: {id, kind, test, group?: {name, desc, phones, welcome[]}, msgs: [{to, phone, text, tpl?, params?}]}
create or replace function public.ho_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg public.ho_config; h public.handoffs; l public.app_leads; items jsonb := '[]'; test boolean; ph text; sh text; th text; ag text;
        msgs jsonb; grp jsonb; txt text; pre text; nm text; tr jsonb; y2 boolean; gid text; team text[]; jn jsonb;
begin
  select * into cfg from public.ho_config where id = 1;
  update public.handoffs set status = 'failed', note = 'לא הסתיים (נעצר באמצע). בדקו בווטסאפ מה יצא', done_at = now()
   where status = 'sending' and due_at < now() - interval '10 minutes';
  if cfg.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', '[]'::jsonb); end if;
  if not private.aw_open(now(), (select a.holidays from public.auto_config a where a.id = 1))
     and not coalesce((select a.ignore_hours from public.auto_config a where a.id = 1), false) then
    return jsonb_build_object('mode', cfg.mode, 'closed', true, 'items', '[]'::jsonb);
  end if;
  update public.handoffs set status = 'skipped', note = 'ממתין יותר מיומיים: לא נשלח אוטומטית', done_at = now()
   where status = 'queued' and coalesce(paid_at, created_at) < now() - interval '2 days';
  test := cfg.mode = 'test';
  -- Mor + Snir (+ whoever is in every support group): the 0047 base team with a phone
  select coalesce(array_agg(private.vc_phone(m->>'phone')) filter (where private.vc_phone(m->>'phone') is not null), '{}') into team
    from public.wg_config w, jsonb_array_elements(w.team) m where w.id = 1 and m->>'id' = any(w.base);
  sh := private.vc_phone(cfg.sh_phone); th := private.vc_phone(cfg.tohar_phone); ag := private.vc_phone(cfg.ins_phone); nm := private.vc_phone(cfg.naomi_phone);
  for h in select * from public.handoffs where status = 'queued' and due_at <= now()
              and ((kind = 'shoresh' and cfg.sh_on) or (kind = 'ins' and cfg.ins_on))
            order by due_at limit 1 for update skip locked loop
    select * into l from public.app_leads where id = h.lead_id;
    if not found then update public.handoffs set status = 'skipped', note = 'הלקוח לא נמצא', done_at = now() where id = h.id; continue; end if;
    ph := private.vc_phone(l.data->>'phone');
    if test and cfg.test_phone is null then update public.handoffs set status = 'failed', note = 'חסר טלפון לבדיקה', done_at = now() where id = h.id; continue; end if;
    if not test and ph is null then update public.handoffs set status = 'failed', note = 'אין ללקוח טלפון תקין', done_at = now() where id = h.id; continue; end if;
    msgs := '[]'; grp := null; jn := null;
    y2 := true;
    if h.kind = 'shoresh' and cfg.sh_y2_only then
      tr := private.wg_track(l);
      if coalesce(tr->>'t', '') = '' and h.created_at > now() - interval '24 hours' then   -- track not known yet: look again in 30 min
        update public.handoffs set due_at = now() + interval '30 minutes', note = 'ממתין לזיהוי המסלול (יד 1 / יד 2)' where id = h.id; continue;
      end if;
      y2 := tr->>'t' = 'y2';
    end if;
    if h.kind = 'shoresh' and cfg.sh_how = 'join' then
      if not y2 then
        update public.handoffs set status = 'skipped', note = 'לא יד 2: שורש ונעמי לא מצורפים (הצוות כבר בקבוצת הליווי)', done_at = now() where id = h.id; continue;
      end if;
      if not test and (sh is null or nm is null) then
        update public.handoffs set status = 'failed', note = 'חסר טלפון של שורש או נעמי בהגדרות', done_at = now() where id = h.id; continue;
      end if;
      select g.group_id into gid from public.wa_groups g where g.lead_id = h.lead_id and g.status = 'done' and g.group_id is not null
         and (test or g.mode = 'live');
      if gid is null then                           -- the support group is not open yet: look again in 30 minutes
        update public.handoffs set due_at = now() + interval '30 minutes', note = 'ממתין לקבוצת הליווי של הלקוח' where id = h.id; continue;
      end if;
      txt := btrim(private.ho_fill(cfg.sh_join, l));
      jn := jsonb_build_object('gid', gid, 'phones', case when test then '[]'::jsonb else jsonb_build_array('+972' || sh, '+972' || nm) end, 'text', txt);
      if test then     -- test: the message goes to the test group only (opened in test mode), nobody is added
        jn := jn || jsonb_build_object('text', '[בדיקה: כאן היו מצורפים ' || cfg.sh_name || ' ונעמי]' || chr(10) || txt);
      end if;
    elsif h.kind = 'shoresh' then
      if not test and y2 and sh is null then update public.handoffs set status = 'failed', note = 'חסר טלפון של שורש בהגדרות', done_at = now() where id = h.id; continue; end if;
      if not y2 and cfg.sh_how = 'msg' then      -- not יד 2: no message to Shoresh
        update public.handoffs set status = 'skipped', note = 'לא יד 2: לא נשלח לשורש', done_at = now() where id = h.id; continue;
      end if;
      txt := btrim(private.ho_fill(case when cfg.sh_how = 'msg' then cfg.sh_msg when y2 then cfg.sh_welcome else cfg.sh_welcome1 end, l));
      if cfg.sh_how = 'group' then
        grp := jsonb_build_object('name', left(case when test then 'בדיקה · ' else '' end || private.ho_fill(cfg.sh_gname, l), 100),
          'desc', left('אישור עקרוני למשכנתא: ' || btrim(coalesce(l.data->>'name', '')) || case when y2 then ' עם שורש משכנתאות ומיי סייד' else ' עם מיי סייד' end, 500),
          'phones', case when test then jsonb_build_array('+972' || cfg.test_phone)
                         else (select jsonb_agg('+972' || x order by o) from (select distinct on (x) x, o from unnest(case when y2 then array[ph, sh, nm, th] || team else array[ph, th] || team end) with ordinality u(x, o)
                                where x is not null order by x, o) q) end,
          'welcome', case when txt = '' then '[]'::jsonb else jsonb_build_array(txt) end);
      else
        if not test and (sh is null or nm is null) then
          update public.handoffs set status = 'failed', note = 'חסר טלפון של שורש או נעמי בהגדרות', done_at = now() where id = h.id; continue;
        end if;
        -- the same message (template outside 24h) to Shoresh, Naomi and Tohar; test = one copy to the test phone
        msgs := (select jsonb_agg(jsonb_build_object('to', r.who, 'phone', '+972' || r.ph,
                  'text', case when test then '[בדיקה → ' || cfg.sh_name || ', נעמי, טוהר] ' else '' end || txt, 'tpl', nullif(cfg.sh_tpl, ''),
                  'params', (select coalesce(jsonb_agg(private.ho_fill(p, l)), '[]') from unnest(cfg.sh_params) p)) order by r.o)
                   from (values (1, cfg.sh_name, case when test then cfg.test_phone else sh end), (2, 'נעמי', case when test then null else nm end),
                                (3, 'טוהר', case when test then null else th end)) r(o, who, ph) where r.ph is not null);
      end if;
    else
      if not test and ag is null then update public.handoffs set status = 'failed', note = 'חסר טלפון של סוכן הביטוח בהגדרות', done_at = now() where id = h.id; continue; end if;
      pre := case when test then '[בדיקה → ' || cfg.ins_name || '] ' else '' end;
      msgs := jsonb_build_array(jsonb_build_object('to', cfg.ins_name, 'phone', '+972' || case when test then cfg.test_phone else ag end,
                'text', pre || btrim(private.ho_fill(cfg.ins_msg, l)), 'tpl', nullif(cfg.ins_tpl, ''),
                'params', (select coalesce(jsonb_agg(private.ho_fill(p, l)), '[]') from unnest(cfg.ins_params) p)));
      if btrim(cfg.ins_client) <> '' then
        msgs := msgs || jsonb_build_array(jsonb_build_object('to', 'הלקוח', 'phone', '+972' || case when test then cfg.test_phone else ph end,
                  'text', case when test then '[בדיקה → הלקוח] ' else '' end || btrim(private.ho_fill(cfg.ins_client, l))));
      end if;
    end if;
    update public.handoffs set status = 'sending', mode = cfg.mode, tries = tries + 1, due_at = now(),
           note = case when h.kind = 'shoresh' and not y2 then 'לא יד 2: שורש ונעמי לא צורפו' else '' end where id = h.id;
    items := items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', h.id, 'kind', h.kind, 'test', test, 'group', grp, 'join', jn, 'msgs', msgs)));
  end loop;
  return jsonb_build_object('mode', cfg.mode, 'items', items);
end $$;
revoke all on function public.ho_claim() from public, anon, authenticated;
grant execute on function public.ho_claim() to service_role;

create or replace function public.ho_done(p_id bigint, p_ok boolean, p_sent jsonb, p_group text, p_invite text, p_err text) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.handoffs; sup uuid;
begin
  update public.handoffs set status = case when p_ok then 'done' else 'failed' end, sent = coalesce(p_sent, '[]'),
         group_id = left(p_group, 120), invite = left(p_invite, 300), note = left(coalesce(nullif(p_err, ''), note), 300), done_at = now()
   where id = p_id and status = 'sending' returning * into h;
  -- a real hand-over also opens the client at that supplier on the supplier board (0027), owner Snir
  if p_ok and h.mode = 'live' and not (h.kind = 'shoresh' and h.note like 'לא יד 2%') then
    select s.id into sup from public.suppliers s where s.active and s.kind = case when h.kind = 'shoresh' then 'mortgage' else 'insurance' end
       and s.name like case when h.kind = 'shoresh' then '%שורש%' else '%מרציאנו%' end limit 1;
    if sup is not null and not exists (select 1 from public.client_suppliers c where c.lead = h.lead_id and c.supplier_id = sup and c.closed_at is null) then
      insert into public.client_suppliers(lead, supplier_id, note) values (h.lead_id, sup, 'הועבר אוטומטית מהמערכת (וואטסאפ)');
    end if;
  end if;
end $$;
revoke all on function public.ho_done(bigint, boolean, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.ho_done(bigint, boolean, jsonb, text, text, text) to service_role;

-- ---------------------------------------------------------------- the screen (managers + Tohar, 2FA)
create or replace function private.ho_me_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_manager() or (private.is_allowed() and private.my_personas() && '{tohar,yossi}'::text[])
$$;

create or replace function public.ho_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ho_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('admin', private.is_admin(), 'manager', private.is_manager(),
    'cfg', (select jsonb_build_object('mode', c.mode, 'testPhone', coalesce('0' || c.test_phone, ''), 'shOn', c.sh_on, 'insOn', c.ins_on,
              'needPaid', c.need_paid, 'delay', c.delay_min, 'toharPhone', coalesce('0' || nullif(c.tohar_phone, ''), ''),
              'naomiPhone', coalesce('0' || nullif(c.naomi_phone, ''), ''), 'y2Only', c.sh_y2_only,
              'shName', c.sh_name, 'shPhone', coalesce('0' || nullif(c.sh_phone, ''), ''), 'shHow', c.sh_how, 'shGname', c.sh_gname, 'shJoin', c.sh_join,
              'shWelcome', c.sh_welcome, 'shWelcome1', c.sh_welcome1, 'shMsg', c.sh_msg, 'shTpl', c.sh_tpl, 'insName', c.ins_name, 'insPhone', coalesce('0' || nullif(c.ins_phone, ''), ''),
              'insMsg', c.ins_msg, 'insClient', c.ins_client, 'insTpl', c.ins_tpl, 'modeAt', c.mode_at,
              'modeBy', (select p.full_name from public.profiles p where p.id = c.mode_by)) from public.ho_config c where c.id = 1),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'lead', h.lead_id, 'kind', h.kind, 'name', h.name, 'status', h.status,
              'mode', h.mode, 'via', h.via, 'paid', h.paid_at, 'sent', h.sent, 'invite', h.invite, 'note', h.note, 'at', h.created_at,
              'done', h.done_at) order by h.created_at desc)
              from (select * from public.handoffs order by created_at desc limit 80) h), '[]'));
end $$;
revoke all on function public.ho_admin() from public, anon;
grant execute on function public.ho_admin() to authenticated;

-- settings: managers. Mode + the two switches: admin only.
create or replace function public.ho_set(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p ? 'shHow' and p->>'shHow' not in ('join', 'group', 'msg') then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.ho_config c set
    need_paid   = coalesce((p->>'needPaid')::boolean, c.need_paid),
    delay_min   = coalesce(least(greatest((p->>'delay')::int, 0), 1440), c.delay_min),
    tohar_phone = case when p ? 'toharPhone' then coalesce(private.vc_phone(p->>'toharPhone'), '') else c.tohar_phone end,
    naomi_phone = case when p ? 'naomiPhone' then coalesce(private.vc_phone(p->>'naomiPhone'), '') else c.naomi_phone end,
    sh_y2_only  = coalesce((p->>'y2Only')::boolean, c.sh_y2_only),
    sh_name     = coalesce(left(nullif(btrim(p->>'shName'), ''), 60), c.sh_name),
    sh_phone    = case when p ? 'shPhone' then coalesce(private.vc_phone(p->>'shPhone'), '') else c.sh_phone end,
    sh_how      = coalesce(p->>'shHow', c.sh_how),
    sh_gname    = coalesce(left(nullif(btrim(p->>'shGname'), ''), 100), c.sh_gname),
    sh_welcome  = coalesce(left(p->>'shWelcome', 2000), c.sh_welcome),
    sh_msg      = coalesce(left(p->>'shMsg', 2000), c.sh_msg),
    sh_join     = coalesce(left(p->>'shJoin', 2000), c.sh_join),
    sh_welcome1 = coalesce(left(p->>'shWelcome1', 2000), c.sh_welcome1),
    sh_tpl      = coalesce(left(btrim(p->>'shTpl'), 80), c.sh_tpl),
    ins_name    = coalesce(left(nullif(btrim(p->>'insName'), ''), 60), c.ins_name),
    ins_phone   = case when p ? 'insPhone' then coalesce(private.vc_phone(p->>'insPhone'), '') else c.ins_phone end,
    ins_msg     = coalesce(left(p->>'insMsg', 2000), c.ins_msg),
    ins_client  = coalesce(left(p->>'insClient', 2000), c.ins_client),
    ins_tpl     = coalesce(left(btrim(p->>'insTpl'), 80), c.ins_tpl),
    updated_at = now(), updated_by = auth.uid()
  where c.id = 1;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'ho_config', '1', jsonb_build_object('keys', (select jsonb_agg(k) from jsonb_object_keys(p) k)));
end $$;
revoke all on function public.ho_set(jsonb) from public, anon;
grant execute on function public.ho_set(jsonb) to authenticated;

create or replace function public.ho_set_mode(p_mode text, p_test_phone text, p_sh boolean, p_ins boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := private.vc_phone(p_test_phone); old text;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_mode not in ('off', 'test', 'live') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_mode = 'test' and ph is null then raise exception 'test_phone' using errcode = '22023'; end if;
  select mode into old from public.ho_config where id = 1;
  update public.ho_config set mode = p_mode, test_phone = coalesce(ph, test_phone), sh_on = coalesce(p_sh, sh_on), ins_on = coalesce(p_ins, ins_on),
         mode_at = now(), mode_by = auth.uid(), updated_at = now() where id = 1;
  if p_mode = 'live' and old <> 'live' then    -- what waited during off/test is not sent for real now
    update public.handoffs set status = 'skipped', note = 'נסגר במעבר למצב חי', done_at = now() where status = 'queued';
  end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'ho_config', '1', jsonb_build_object('mode', p_mode, 'from', old, 'sh', p_sh, 'ins', p_ins));
  return jsonb_build_object('mode', p_mode);
end $$;
revoke all on function public.ho_set_mode(text, text, boolean, boolean) from public, anon;
grant execute on function public.ho_set_mode(text, text, boolean, boolean) to authenticated;

-- "המקדמה התקבלה" (Tohar / Snir / managers): a waiting Shoresh hand-over goes out (after delay, inside sending hours)
create or replace function public.ho_paid(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.ho_me_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.handoffs set status = 'queued', paid_at = now(), paid_by = auth.uid(),
         due_at = now() + make_interval(mins => (select c.delay_min from public.ho_config c where c.id = 1))
   where id = p_id and status = 'wait_pay';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found' using errcode = '22023'; end if;
  insert into public.audit_log(actor_id, action, table_name, record_id, details) values (auth.uid(), 'ho_paid', 'handoffs', p_id::text, '{}');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ho_paid(bigint) from public, anon;
grant execute on function public.ho_paid(bigint) to authenticated;

-- send again (after a failure / skip / test) or by hand for a client: managers only
create or replace function public.ho_queue(p_lead text, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.app_leads; who text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind not in ('shoresh', 'ins') then raise exception 'bad_value' using errcode = '22023'; end if;
  select * into l from public.app_leads where id = p_lead;
  if not found then raise exception 'no_lead' using errcode = '22023'; end if;
  if exists (select 1 from public.handoffs where lead_id = p_lead and kind = p_kind and status in ('done', 'sending')
              and coalesce(mode, '') = 'live') then raise exception 'already' using errcode = '22023'; end if;
  select coalesce(p.full_name, 'מנהל') into who from public.profiles p where p.id = auth.uid();
  delete from public.handoffs where lead_id = p_lead and kind = p_kind;
  insert into public.handoffs(lead_id, kind, name, phone, via, status, due_at, paid_at, paid_by)
  values (l.id, p_kind, left(btrim(coalesce(l.data->>'name', '')), 80), coalesce(private.vc_phone(l.data->>'phone'), ''),
          left(coalesce(who, 'מנהל'), 60), 'queued', now(), case when p_kind = 'shoresh' then now() end, case when p_kind = 'shoresh' then auth.uid() end);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ho_queue(text, text) from public, anon;
grant execute on function public.ho_queue(text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
