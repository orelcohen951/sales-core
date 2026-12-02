-- Manager KPIs per team member + live status feed (managers only, 2FA). Still READ-ONLY on Fireberry.
--   New facts taken from Fireberry (the team already fills these fields there):
--     leads    : סיבה שירות ראשוני (480, why the lead is in follow-up), סיבת אי רלוונטיות (565), סיבה לא רלוונטי (478),
--                סיבת ליד לא תקין (566), קמפיין (campaignid), קמפיין וואצאפ (507)
--     meetings : נוצר בתאריך / נוצר על ידי (when it was booked), סיבת אי רכישה (112), סיבת ביטול (109),
--                תאריך שינוי סטטוס לפולואפ (120), עודכן בתאריך
--     calls    : Fireberry "שיחת טלפון" (object 100, Voice Center call stamps): who, when, duration, answered or not
--   fb_change_log : from now on, every change of meeting status, process status (סטטוס תהליך) and no-answer counter,
--                   written by triggers when the 5-minute sync sees it. Lead status moves stay in fb_status_log.
--   fb_picklist   : names of the picklist values (read from Fireberry metadata on 2026-11-17).
begin;

alter table public.fb_lead_facts
  add column if not exists reason_first text, add column if not exists reason_notrel text, add column if not exists reason_notrel2 text,
  add column if not exists reason_invalid text, add column if not exists campaign text, add column if not exists wa_campaign text;
alter table public.fb_meet_facts
  add column if not exists created_at timestamptz, add column if not exists created_by text, add column if not exists modified_at timestamptz,
  add column if not exists reason_nobuy text, add column if not exists reason_cancel text, add column if not exists follow_at timestamptz;

create table if not exists public.fb_call_facts(
  call_id text primary key, lead text, at timestamptz, duration_sec int, owner text, performer text, status text, kind text,
  synced_at timestamptz not null default now());
create index if not exists fb_call_facts_at on public.fb_call_facts(at);
create index if not exists fb_call_facts_lead on public.fb_call_facts(lead);

create table if not exists public.fb_change_log(
  id bigserial primary key, at timestamptz not null, kind text not null check (kind in ('meet_new', 'meet_status', 'process', 'noans', 'reason')),
  lead text not null, ref text, from_v text, to_v text, logged_at timestamptz not null default now());
create index if not exists fb_change_log_at on public.fb_change_log(at);

create table if not exists public.fb_picklist(
  field text not null, value text not null, name text not null, primary key (field, value));

do $$ declare t text; begin
  foreach t in array array['fb_call_facts', 'fb_change_log', 'fb_picklist'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_admin())', t || '_read', t);
  end loop;
end $$;
revoke all on sequence public.fb_change_log_id_seq from public, anon, authenticated;

-- picklist names exactly as Fireberry returned them (metadata, 2026-11-17)
insert into public.fb_picklist(field, value, name) values
  ('meet_status','1','התקיימה'),('meet_status','2','בוטלה'),('meet_status','3','נקבעה'),('meet_status','8','פולואפ'),
  ('meet_status','9','הגיע וחתם'),('meet_status','10','הגיע ולא חתם'),('meet_status','11','לתאם מחדש'),
  ('reason_first','1','נקבע שיחה מאוחר יותר'),('reason_first','2','אחרי הסבר ביקש לחזור אליו'),('reason_first','3','רוצה לחשוב על זה'),
  ('reason_first','4','בחופשה צריך לחזור אליו'),('reason_first','5','אחר'),
  ('reason_notrel','1','אין היתכנות כלכלית'),('reason_notrel','2','טימינג'),('reason_notrel','3','לא מעוניין לשלם לפגישה'),
  ('reason_notrel','4','לא רוצה ליווי'),('reason_notrel','5','הפסיק לענות לטלפון'),('reason_notrel','6','רוצה רק פגישה בזום'),
  ('reason_notrel','8','רחוק לי'),('reason_notrel','9','לא הצלחתי להוציא סיבה'),('reason_notrel','10','לא מעוניין בנדל״ן'),
  ('reason_notrel','11','לא מעוניין בעסקה'),
  ('reason_notrel2','1','רוצה פרוייקט אחר'),('reason_notrel2','2','אין פרופיל מתאים לעסקה'),('reason_notrel2','3','אין הון עצמי מספיק'),
  ('reason_notrel2','4','מכחיש פנייה'),('reason_notrel2','5','לא רוצה לבוא לפגישה'),('reason_notrel2','6','לא רוצה את הפרוייקט הנוכחי'),
  ('reason_notrel2','7','ישר אומר לא רלוונטי'),('reason_notrel2','8','רוצה רק מחיר'),('reason_notrel2','9','התחיל עם מתחרים'),
  ('reason_notrel2','10','אחרי קביעת פגישה לא עונה'),('reason_notrel2','11','מספר שגוי'),('reason_notrel2','12','לא זמין - לא ענה המון פעמים'),
  ('reason_notrel2','13','מעוניין אך לא רלוונטי כרגע'),('reason_notrel2','14','לא הגיע לפגישה ולא עדכן'),('reason_notrel2','15','ליד כפול'),
  ('reason_invalid','1','לא ענה מעולם לטלפון'),('reason_invalid','2','קטין'),('reason_invalid','3','מספר טלפון לא תקין'),
  ('reason_invalid','4','טוען שלא השאיר פרטים'),('reason_invalid','5','ביקש הסרה ( אישור מנהל בלבד )'),('reason_invalid','6','דובאי'),
  ('wa_campaign','1','חזר מקמפיין נוב'' לא רלוונטים'),('wa_campaign','2','נשלח הודעה נוב'' לא רלוונטים'),('wa_campaign','3','נשלח הודעה - טל טרי'),
  ('wa_campaign','4','חזר קמפיין טל טרי'),
  ('reason_nobuy','1','טיימינג'),('reason_nobuy','2','יקר'),('reason_nobuy','3','אין תקציב לעסקה'),('reason_nobuy','4','העדיף לבד ללא ליווי'),
  ('reason_nobuy','5','ליווי משקיעים אחר'),('reason_nobuy','6','פחד'),('reason_nobuy','7','הפסיק לענות לטלפון'),('reason_nobuy','8','כללי'),
  ('reason_nobuy','9','מחכה לעסקה ספציפית ללא מקדמה'),
  ('reason_cancel','1','הבריז (אין זיכוי) '),('reason_cancel','2','ביטל בזמן (יש זיכוי)'),
  ('process','1','התחלת תהליך - ממתין לתכנית כלכלית'),('process','3','בתהליך - ממתין לסיור'),('process','4','בתהליך - ממתין למאצ׳'),
  ('process','5','בתהליך - טיוטת חוזה'),('process','6','בתהליך - סגר עסקה ממתין למפתח'),('process','7','קיבל מפתח'),('process','8','ירד מליווי'),
  ('process','9','Stand By'),('process','10','מועדפים'),('process','11','עסקה ספציפית'),
  ('call_status','1','נענתה'),('call_status','2','תפוס'),('call_status','3','לא נענתה'),('call_status','4','בוטלה'),('call_status','5','מספר לא מחובר'),
  ('call_status','6','חזור אלי'),('call_status','7','הושארה הודעה'),
  ('call_kind','1','נכנסת'),('call_kind','2','יוצאת'),('call_kind','3','פנימית')
on conflict (field, value) do update set name = excluded.name;

-- lead facts: 0013 (signed_at, start_at) + the new fields (only overwritten when the sync sent them, so an older function version cannot blank them)
create or replace function private.fb_record_lead(lid text, f jsonb, keep boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare st text := nullif(f->>'status', ''); last record; chg timestamptz := private.fb_ts(f->>'changedAt'); x boolean := f ? 'reasonFirst';
begin
  insert into public.fb_lead_facts as t(lead, status, prev_status, status_changed_at, created_at, modified_at, next_meet_at, arrived_at,
                                        sale_at, process, source, rep, coord, noans, in_app, synced_at, signed_at, start_at,
                                        reason_first, reason_notrel, reason_notrel2, reason_invalid, campaign, wa_campaign)
  values (lid, st, nullif(f->>'prev', ''), chg, private.fb_ts(f->>'createdAt'), private.fb_ts(f->>'modifiedAt'),
          private.fb_ts(f->>'nextMeetAt'), private.fb_ts(f->>'arrivedAt'), private.fb_ts(f->>'saleAt'), nullif(f->>'process', ''),
          nullif(f->>'source', ''), nullif(f->>'rep', ''), nullif(f->>'coord', ''), nullif(f->>'noans', ''),
          keep, now(), private.fb_ts(f->>'signedAt'), private.fb_ts(f->>'startAt'), nullif(f->>'reasonFirst', ''), nullif(f->>'reasonNotrel', ''), nullif(f->>'reasonNotrel2', ''),
          nullif(f->>'reasonInvalid', ''), nullif(f->>'campaign', ''), nullif(f->>'waCampaign', ''))
  on conflict (lead) do update set status = excluded.status, prev_status = excluded.prev_status, status_changed_at = excluded.status_changed_at,
    created_at = excluded.created_at, modified_at = excluded.modified_at, next_meet_at = excluded.next_meet_at, arrived_at = excluded.arrived_at,
    sale_at = excluded.sale_at, process = excluded.process, source = excluded.source, rep = excluded.rep, coord = excluded.coord,
    noans = excluded.noans, in_app = excluded.in_app, synced_at = now(),
    signed_at = excluded.signed_at, start_at = excluded.start_at,
    reason_first = case when x then excluded.reason_first else t.reason_first end,
    reason_notrel = case when x then excluded.reason_notrel else t.reason_notrel end,
    reason_notrel2 = case when x then excluded.reason_notrel2 else t.reason_notrel2 end,
    reason_invalid = case when x then excluded.reason_invalid else t.reason_invalid end,
    campaign = case when x then excluded.campaign else t.campaign end,
    wa_campaign = case when x then excluded.wa_campaign else t.wa_campaign end;
  if st is null then return; end if;
  select to_status, at into last from public.fb_status_log where lead = lid order by id desc limit 1;
  if not found then
    if nullif(f->>'prev', '') is not null and nullif(f->>'prev', '') <> st then
      insert into public.fb_status_log(lead, at, from_status, to_status, src) values (lid, private.fb_ts(f->>'createdAt'), null, f->>'prev', 'fireberry');
      insert into public.fb_status_log(lead, at, from_status, to_status, src) values (lid, chg, f->>'prev', st, 'fireberry');
    else
      insert into public.fb_status_log(lead, at, from_status, to_status, src) values (lid, coalesce(chg, private.fb_ts(f->>'createdAt')), null, st, 'fireberry');
    end if;
  elsif last.to_status <> st then
    insert into public.fb_status_log(lead, at, from_status, to_status, src)
    values (lid, case when chg is not null and (last.at is null or chg > last.at) then chg else coalesce(private.fb_ts(f->>'modifiedAt'), now()) end,
            last.to_status, st, 'sync');
  end if;
end $$;
revoke all on function private.fb_record_lead(text, jsonb, boolean) from public, anon, authenticated;

create or replace function private.fb_record_meet(lid text, r jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare x boolean := (r->'meet') ? 'fbCreated';
begin
  insert into public.fb_meet_facts as t(fb_id, lead, start_at, status, mst, seller, coord, conf,
                                        created_at, created_by, modified_at, reason_nobuy, reason_cancel, follow_at)
  values (r->'meet'->>'fbId', lid, private.fb_ts(r->'meet'->>'fbStart'), r->'meet'->>'fbStatus', r->>'mst',
          nullif(r->'meet'->>'with', ''), nullif(r->'meet'->>'coord', ''), r->'meet'->>'conf',
          private.fb_ts(r->'meet'->>'fbCreated'), nullif(r->'meet'->>'fbCreatedBy', ''), private.fb_ts(r->'meet'->>'fbModified'),
          nullif(r->'meet'->>'fbNoBuy', ''), nullif(r->'meet'->>'fbCancel', ''), private.fb_ts(r->'meet'->>'fbFollowAt'))
  on conflict (fb_id) do update set lead = excluded.lead, start_at = excluded.start_at, status = excluded.status, mst = excluded.mst,
    seller = excluded.seller, coord = excluded.coord, conf = excluded.conf, synced_at = now(),
    created_at = case when x then excluded.created_at else t.created_at end,
    created_by = case when x then excluded.created_by else t.created_by end,
    modified_at = case when x then excluded.modified_at else t.modified_at end,
    reason_nobuy = case when x then excluded.reason_nobuy else t.reason_nobuy end,
    reason_cancel = case when x then excluded.reason_cancel else t.reason_cancel end,
    follow_at = case when x then excluded.follow_at else t.follow_at end;
end $$;
revoke all on function private.fb_record_meet(text, jsonb) from public, anon, authenticated;

-- change log triggers (only real changes; the first fill of a new column is not a change)
create or replace function private.fb_lead_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare at timestamptz := coalesce(new.modified_at, now());
begin
  if new.process is distinct from old.process then
    insert into public.fb_change_log(at, kind, lead, from_v, to_v) values (at, 'process', new.lead, old.process, new.process);
  end if;
  if new.noans is distinct from old.noans then
    insert into public.fb_change_log(at, kind, lead, from_v, to_v) values (at, 'noans', new.lead, old.noans, new.noans);
  end if;
  if old.reason_first is not null and new.reason_first is distinct from old.reason_first then
    insert into public.fb_change_log(at, kind, lead, ref, from_v, to_v) values (at, 'reason', new.lead, 'reason_first', old.reason_first, new.reason_first);
  end if;
  return null;
end $$;
revoke all on function private.fb_lead_changes() from public, anon, authenticated;
drop trigger if exists fb_lead_changes on public.fb_lead_facts;
create trigger fb_lead_changes after update on public.fb_lead_facts for each row execute function private.fb_lead_changes();

create or replace function private.fb_meet_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.fb_change_log(at, kind, lead, ref, to_v) values (coalesce(new.created_at, now()), 'meet_new', new.lead, new.fb_id, new.status);
  elsif new.status is distinct from old.status then
    insert into public.fb_change_log(at, kind, lead, ref, from_v, to_v)
    values (coalesce(new.modified_at, now()), 'meet_status', new.lead, new.fb_id, old.status, new.status);
  end if;
  return null;
end $$;
revoke all on function private.fb_meet_changes() from public, anon, authenticated;
drop trigger if exists fb_meet_changes on public.fb_meet_facts;
create trigger fb_meet_changes after insert or update on public.fb_meet_facts for each row execute function private.fb_meet_changes();

-- calls (Fireberry object 100), written by the sync function only
create or replace function public.fb_apply_calls(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if coalesce(r->>'id', '') !~ '^[A-Za-z0-9-]{1,64}$' then continue; end if;
    insert into public.fb_call_facts as t(call_id, lead, at, duration_sec, owner, performer, status, kind)
    values (r->>'id', case when r->>'lead' ~ '^FB-[A-Za-z0-9-]{1,64}$' then r->>'lead' end, private.fb_ts(r->>'at'),
            case when r->>'dur' ~ '^\d{1,7}$' then (r->>'dur')::int end, nullif(left(r->>'owner', 80), ''), nullif(left(r->>'performer', 80), ''),
            nullif(left(r->>'status', 10), ''), nullif(left(r->>'kind', 10), ''))
    on conflict (call_id) do update set lead = excluded.lead, at = excluded.at, duration_sec = excluded.duration_sec, owner = excluded.owner,
      performer = excluded.performer, status = excluded.status, kind = excluded.kind, synced_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fb_apply_calls(jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply_calls(jsonb) to service_role;

-- campaign names (Fireberry object 67), written by the sync function only
create or replace function public.fb_apply_picks(p_field text, p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  if p_field not in ('campaign') then raise exception 'field'; end if;
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if coalesce(r->>'value', '') !~ '^[A-Za-z0-9-]{1,64}$' or coalesce(r->>'name', '') = '' then continue; end if;
    insert into public.fb_picklist(field, value, name) values (p_field, lower(r->>'value'), left(r->>'name', 120))
    on conflict (field, value) do update set name = excluded.name;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fb_apply_picks(text, jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply_picks(text, jsonb) to service_role;

-- ---------------------------------------------------------------- manager KPIs
-- Raw rows for the period (Israel calendar days, p_from .. p_to inclusive). The screen counts them, so every number
-- opens to the exact leads / meetings / calls behind it.
--   leads   : created in the period, or with a status move / change in the period
--   meets   : meetings that start in the period, or were booked (created) in it
--   calls   : Fireberry call stamps in the period
--   process : clients whose process status is not empty (shelf time)
create or replace function public.mgr_kpis(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz; res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), lset as (
    select lead from public.fb_lead_facts where created_at >= a and created_at < b
    union select lead from public.fb_status_log where at >= a and at < b
    union select lead from public.fb_change_log where at >= a and at < b
    union select lead from public.fb_meet_facts where (start_at >= a and start_at < b) or (created_at >= a and created_at < b)
    union select lead from public.fb_call_facts where at >= a and at < b and lead is not null
  )
  select jsonb_build_object(
    'at', now(), 'from', p_from, 'to', p_to,
    'P', (select jsonb_object_agg(field, m) from (select field, jsonb_object_agg(value, name) m from public.fb_picklist group by field) q),
    'ST', (select jsonb_object_agg(x->>'value', x->>'name') from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'status') x where id = 1),
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'created', f.created_at, 'status', f.status, 'coord', f.coord, 'rep', f.rep,
        'noans', f.noans, 'src', coalesce(s.n, f.source), 'camp', f.campaign, 'wa', f.wa_campaign, 'process', f.process,
        'rFirst', f.reason_first, 'rNotrel', f.reason_notrel, 'rNotrel2', f.reason_notrel2, 'rInvalid', f.reason_invalid,
        'changed', f.status_changed_at, 'nextMeet', f.next_meet_at,
        'moves', (select jsonb_agg(jsonb_build_array(g.at, g.from_status, g.to_status, g.src) order by g.id) from public.fb_status_log g where g.lead = f.lead),
        'notes', (select count(*) from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v) where nt.v->>'at' >= to_char(f.created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD"T"HH24:MI')),
        'lastNote', (select max(nt.v->>'at') from jsonb_array_elements(coalesce(l.data->'notes', '[]')) nt(v))))
      from lset join public.fb_lead_facts f using (lead) left join public.app_leads l on l.id = f.lead left join src s on s.v = f.source), '[]'),
    'meets', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.fb_id, 'lead', m.lead, 'name', coalesce(l.data->>'name', ''), 'start', m.start_at, 'created', m.created_at, 'createdBy', m.created_by,
        'status', m.status, 'seller', m.seller, 'coord', m.coord, 'noBuy', m.reason_nobuy, 'cancel', m.reason_cancel, 'followAt', m.follow_at,
        'src', coalesce(s.n, f.source), 'camp', f.campaign, 'leadStatus', f.status))
      from public.fb_meet_facts m left join public.fb_lead_facts f on f.lead = m.lead left join public.app_leads l on l.id = m.lead
      left join src s on s.v = f.source
      where (m.start_at >= a and m.start_at < b) or (m.created_at >= a and m.created_at < b)), '[]'),
    'calls', coalesce((select jsonb_agg(jsonb_build_array(c.at, c.owner, c.duration_sec, c.status, c.kind, c.lead, c.performer) order by c.at)
      from public.fb_call_facts c where c.at >= a and c.at < b), '[]'),
    'callsSynced', (select max(synced_at) from public.fb_call_facts),
    'process', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.lead, 'name', coalesce(l.data->>'name', ''), 'process', f.process, 'rep', f.rep, 'status', f.status,
        'start', f.start_at,
        'stageSince', (select max(c.at) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process'),
        'stages', (select jsonb_agg(jsonb_build_array(c.at, c.from_v, c.to_v) order by c.id) from public.fb_change_log c where c.lead = f.lead and c.kind = 'process')))
      from public.fb_lead_facts f left join public.app_leads l on l.id = f.lead where f.process is not null), '[]'),
    'logSince', (select min(logged_at) from public.fb_change_log)
  ) into res;
  return res;
end $$;
revoke all on function public.mgr_kpis(date, date) from public, anon;
grant execute on function public.mgr_kpis(date, date) to authenticated;

-- live feed: every status update across all areas, newest first
create or replace function public.mgr_feed(p_from date, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; n int := least(greatest(coalesce(p_limit, 300), 1), 1000);
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  a := coalesce(p_from, current_date)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(e order by (e->>'at') desc) from (
    select jsonb_build_object('at', x.at, 'kind', x.kind, 'lead', x.lead, 'name', coalesce(l.data->>'name', ''), 'from', x.from_v, 'to', x.to_v,
                              'coord', f.coord, 'rep', f.rep, 'seller', m.seller, 'mcoord', m.coord, 'ref', x.ref,
                              'rFirst', f.reason_first, 'rNotrel', f.reason_notrel, 'rNotrel2', f.reason_notrel2, 'rInvalid', f.reason_invalid,
                              'noBuy', m.reason_nobuy, 'cancel', m.reason_cancel, 'mstart', m.start_at) e
    from (
      select at, 'status' kind, lead, from_status from_v, to_status to_v, null::text ref from public.fb_status_log where at >= a
      union all
      select at, kind, lead, from_v, to_v, ref from public.fb_change_log where at >= a
    ) x
    left join public.fb_lead_facts f on f.lead = x.lead left join public.app_leads l on l.id = x.lead
    left join public.fb_meet_facts m on m.fb_id = x.ref and x.kind in ('meet_new', 'meet_status')
    order by x.at desc limit n) q), '[]');
end $$;
revoke all on function public.mgr_feed(date, int) from public, anon;
grant execute on function public.mgr_feed(date, int) to authenticated;

notify pgrst, 'reload schema';
commit;
