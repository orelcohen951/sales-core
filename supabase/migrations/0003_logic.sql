-- Sales Core: business logic (triggers + RPCs). All rules read configuration tables;
-- nothing refers to a specific person, role name or stage name.
begin;

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------
create or replace function private.audit(p_action text, p_table text, p_row text, p_details jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log(actor_id, action, table_name, row_id, details)
  values (auth.uid(), p_action, p_table, p_row, coalesce(p_details, '{}'))
$$;

create or replace function private.audit_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  k := coalesce(to_jsonb(coalesce(new, old)) ->> 'key', to_jsonb(coalesce(new, old)) ->> 'id');
  perform private.audit(lower(tg_op), tg_table_name, k,
    jsonb_build_object('old', case when tg_op <> 'INSERT' then to_jsonb(old) end,
                       'new', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings','roles','stages','lost_reasons','sources','products','custom_fields',
    'routing_rules','message_templates','automations','integrations','profiles','targets','deals']
  loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit_trg()', t);
  end loop;
end $$;

-- audit_log is append-only for everyone using the API.
create or replace function private.no_change() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_append_only before update or delete on public.audit_log
  for each row execute function private.no_change();

-- ---------------------------------------------------------------------------
-- Lead routing (round robin per role, or fixed user), driven by routing_rules
-- ---------------------------------------------------------------------------
create or replace function private.route_lead(p_source text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r record; picked uuid; last uuid;
begin
  for r in select * from public.routing_rules
           where active and (source is null or source = p_source)
           order by (source is null), sort, id
  loop
    if r.assign_to_user is not null then
      select id into picked from public.profiles where id = r.assign_to_user and active;
      if picked is not null then return picked; end if;
    else
      select last_user into last from private.rr_state where role_key = r.assign_to_role for update;
      select p.id into picked from public.profiles p
        where p.role = r.assign_to_role and p.active and (last is null or p.id > last)
        order by p.id limit 1;
      if picked is null then
        select p.id into picked from public.profiles p
          where p.role = r.assign_to_role and p.active order by p.id limit 1;
      end if;
      if picked is not null then
        insert into private.rr_state(role_key, last_user) values (r.assign_to_role, picked)
          on conflict (role_key) do update set last_user = excluded.last_user;
        return picked;
      end if;
    end if;
  end loop;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Custom field validation (types + "required from stage X")
-- ---------------------------------------------------------------------------
create or replace function private.validate_custom(p_custom jsonb, p_stage text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare k text; v jsonb; f record; stage_sort int; missing text[] := '{}';
begin
  for k, v in select * from jsonb_each(p_custom) loop
    select * into f from public.custom_fields where key = k;
    if not found then raise exception 'שדה לא מוכר: %', k using errcode = '22023'; end if;
    continue when v = 'null'::jsonb or v = '""'::jsonb;
    if f.type = 'number' and jsonb_typeof(v) <> 'number' then
      raise exception 'השדה "%" חייב להיות מספר', f.label using errcode = '22023';
    elsif f.type = 'bool' and jsonb_typeof(v) <> 'boolean' then
      raise exception 'השדה "%" חייב להיות כן/לא', f.label using errcode = '22023';
    elsif f.type = 'date' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$') then
      raise exception 'השדה "%" חייב להיות תאריך', f.label using errcode = '22023';
    elsif f.type = 'select' and not (f.options ? (v #>> '{}')) then
      raise exception 'ערך לא חוקי בשדה "%"', f.label using errcode = '22023';
    elsif f.type = 'multiselect' and (jsonb_typeof(v) <> 'array'
          or exists (select 1 from jsonb_array_elements_text(v) e where not (f.options ? e))) then
      raise exception 'ערך לא חוקי בשדה "%"', f.label using errcode = '22023';
    elsif f.type = 'email' and (v #>> '{}') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'השדה "%" חייב להיות כתובת מייל', f.label using errcode = '22023';
    elsif f.type in ('text','textarea','phone','url') and jsonb_typeof(v) <> 'string' then
      raise exception 'השדה "%" חייב להיות טקסט', f.label using errcode = '22023';
    end if;
  end loop;

  -- "required from stage X" applies to X and every later open/won stage; never blocks marking a lead lost.
  select sort into stage_sort from public.stages where key = p_stage and kind <> 'lost';
  if stage_sort is null then return; end if;
  select array_agg(cf.label order by cf.sort) into missing
  from public.custom_fields cf join public.stages s on s.key = cf.required_from_stage
  where cf.active and s.sort <= stage_sort
    and (not p_custom ? cf.key or p_custom -> cf.key in ('null'::jsonb, '""'::jsonb, '[]'::jsonb));
  if missing is not null then
    raise exception 'חסרים שדות חובה לשלב הזה: %', array_to_string(missing, ', ') using errcode = '22023';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Leads: before trigger (defaults, routing, guards, validation)
-- ---------------------------------------------------------------------------
create or replace function private.leads_before() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text; is_service boolean := auth.uid() is null;
begin
  new.phone := nullif(regexp_replace(coalesce(new.phone, ''), '[^0-9+]', '', 'g'), '');
  new.email := nullif(lower(trim(coalesce(new.email, ''))), '');
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if new.stage is null then
      select key into new.stage from public.stages where active and kind = 'open' order by sort limit 1;
    end if;
    if new.owner_id is null then
      new.owner_id := private.route_lead(new.source);
    elsif not is_service and new.owner_id <> auth.uid() and not private.has_perm('assign') then
      raise exception 'אין הרשאה לשייך ליד לעובד אחר' using errcode = '42501';
    end if;
    new.stage_changed_at := now();
  else
    if not is_service and (new.owner_id is distinct from old.owner_id or new.coordinator_id is distinct from old.coordinator_id)
       and not private.has_perm('assign')
       and not (old.owner_id is null and new.owner_id = auth.uid() and new.coordinator_id is not distinct from old.coordinator_id) then
      raise exception 'אין הרשאה לשנות שיוך' using errcode = '42501';
    end if;
    if not is_service and new.deleted_at is distinct from old.deleted_at
       and coalesce(current_setting('app.bypass_delete_guard', true), '') <> 'on' then
      raise exception 'מחיקה רק דרך בקשת מחיקה' using errcode = '42501';
    end if;
    if new.stage is distinct from old.stage then
      new.stage_changed_at := now();
    end if;
    new.created_at := old.created_at; new.created_by := old.created_by;
  end if;

  select kind into k from public.stages where key = new.stage;
  if k = 'lost' and new.lost_reason is null then
    raise exception 'חובה לבחור סיבת אובדן' using errcode = '22023';
  elsif k <> 'lost' then
    new.lost_reason := null;
  end if;

  if tg_op = 'INSERT' or new.custom is distinct from old.custom or new.stage is distinct from old.stage then
    perform private.validate_custom(new.custom, new.stage);
  end if;
  return new;
end $$;
create trigger leads_before before insert or update on public.leads
  for each row execute function private.leads_before();

-- After trigger: timeline + automation queue
create or replace function private.enqueue(p_trigger text, p_lead uuid, p_stage text, p_meeting uuid, p_base timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into public.automation_queue(automation_key, lead_id, meeting_id, run_at)
  select a.key, p_lead, p_meeting,
         case when a.trigger = 'meeting_reminder' then p_base - make_interval(mins => a.delay_minutes)
              else p_base + make_interval(mins => a.delay_minutes) end
  from public.automations a
  where a.active and a.trigger = p_trigger and (a.stage is null or a.stage = p_stage)
  on conflict do nothing
$$;

create or replace function private.leads_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities(lead_id, actor_id, kind, data)
      values (new.id, auth.uid(), 'created', jsonb_build_object('source', new.source, 'owner', new.owner_id));
    perform private.enqueue('lead_created', new.id, new.stage, null, now());
    perform private.enqueue('stage_entered', new.id, new.stage, null, now());
  else
    if new.stage is distinct from old.stage then
      insert into public.activities(lead_id, actor_id, kind, data)
        values (new.id, auth.uid(), 'stage', jsonb_build_object('from', old.stage, 'to', new.stage, 'lost_reason', new.lost_reason));
      perform private.enqueue('stage_entered', new.id, new.stage, null, now());
    end if;
    if new.owner_id is distinct from old.owner_id or new.coordinator_id is distinct from old.coordinator_id then
      insert into public.activities(lead_id, actor_id, kind, data)
        values (new.id, auth.uid(), 'assigned', jsonb_build_object('owner', new.owner_id, 'coordinator', new.coordinator_id));
    end if;
    if new.deleted_at is not null and old.deleted_at is null then
      perform private.audit('lead_deleted', 'leads', new.id::text, jsonb_build_object('name', new.full_name));
    end if;
  end if;
  return null;
end $$;
create trigger leads_after after insert or update on public.leads
  for each row execute function private.leads_after();

-- Notes + meetings + tasks on the timeline
create or replace function private.child_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.lead_id is null then return null; end if;
  if tg_table_name = 'notes' then
    insert into public.activities(lead_id, actor_id, kind, data) values (new.lead_id, auth.uid(), 'note', jsonb_build_object('id', new.id));
  elsif tg_table_name = 'meetings' then
    if tg_op = 'INSERT' then
      insert into public.activities(lead_id, actor_id, kind, data)
        values (new.lead_id, auth.uid(), 'meeting', jsonb_build_object('id', new.id, 'starts_at', new.starts_at, 'owner', new.owner_id));
      perform private.enqueue('meeting_booked', new.lead_id, null, new.id, now());
      perform private.enqueue('meeting_reminder', new.lead_id, null, new.id, new.starts_at);
    elsif new.status is distinct from old.status or new.starts_at is distinct from old.starts_at then
      insert into public.activities(lead_id, actor_id, kind, data)
        values (new.lead_id, auth.uid(), 'meeting_' || case when new.status <> old.status then new.status else 'moved' end,
                jsonb_build_object('id', new.id, 'starts_at', new.starts_at));
      if new.starts_at is distinct from old.starts_at then   -- re-time pending reminders
        update public.automation_queue q set run_at = new.starts_at - make_interval(mins => a.delay_minutes)
          from public.automations a where a.key = q.automation_key and a.trigger = 'meeting_reminder'
          and q.meeting_id = new.id and q.done_at is null;
      end if;
      if new.status = 'cancelled' then
        update public.automation_queue set done_at = now(), result = 'cancelled'
          where meeting_id = new.id and done_at is null;
      end if;
    end if;
  elsif tg_table_name = 'tasks' and tg_op = 'INSERT' then
    insert into public.activities(lead_id, actor_id, kind, data) values (new.lead_id, auth.uid(), 'task', jsonb_build_object('title', new.title));
  end if;
  return null;
end $$;
create trigger notes_act after insert on public.notes for each row execute function private.child_activity();
create trigger meet_act after insert or update on public.meetings for each row execute function private.child_activity();
create trigger task_act after insert on public.tasks for each row execute function private.child_activity();

-- Deals: signed_at stamp + guard sums
create or replace function private.deals_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'signed' and new.signed_at is null then new.signed_at := now(); end if;
  if new.paid_amount > new.amount then raise exception 'שולם יותר מסכום העסקה' using errcode = '22023'; end if;
  if new.paid_amount >= new.amount and new.amount > 0 and new.status = 'signed' then new.status := 'paid'; end if;
  return new;
end $$;
create trigger deals_before before insert or update on public.deals for each row execute function private.deals_before();

-- Profiles: only manage_users may change role/active (column grant already blocks it, belt and braces)
create or replace function private.profiles_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (new.role is distinct from old.role or new.active is distinct from old.active)
     and not private.has_perm('manage_users') then
    raise exception 'אין הרשאה' using errcode = '42501';
  end if;
  if (old.role = 'admin' and old.active) and (new.role <> 'admin' or not new.active)
     and (select count(*) from public.profiles where role = 'admin' and active and id <> old.id) = 0 then
    raise exception 'חייב להישאר לפחות מנהל מערכת אחד' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function private.profiles_guard();

-- ===========================================================================
-- RPCs
-- ===========================================================================

-- Login screen branding (anon). Nothing else is exposed before login.
create or replace function public.public_branding() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('business_name', business_name, 'short_name', short_name, 'logo_url', logo_url,
                            'colors', colors, 'locale', locale, 'require_mfa', require_mfa)
  from public.settings where id = 1
$$;
grant execute on function public.public_branding() to anon, authenticated;

-- Search: everyone can FIND any lead (name / phone); opening depends on settings.search_opens_card.
create or replace function public.search_leads(q text)
returns table(id uuid, full_name text, phone_tail text, stage text, owner_name text, can_open boolean)
language plpgsql stable security definer set search_path = '' as $$
declare digits text := regexp_replace(coalesce(q, ''), '\D', '', 'g'); opens boolean;
begin
  if not private.ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  if length(trim(coalesce(q, ''))) < 2 then return; end if;
  select s.search_opens_card into opens from public.settings s where s.id = 1;
  return query
    select l.id, l.full_name, right(l.phone, 4), l.stage, p.full_name,
           (opens or private.can_see_lead(l.id))
    from public.leads l left join public.profiles p on p.id = l.owner_id
    where l.deleted_at is null
      and (l.full_name ilike '%' || trim(q) || '%'
           or (length(digits) >= 4 and regexp_replace(coalesce(l.phone, ''), '\D', '', 'g') like '%' || digits || '%')
           or (position('@' in q) > 0 and l.email = lower(trim(q))))
    order by l.created_at desc limit 30;
end $$;
grant execute on function public.search_leads(text) to authenticated;

create or replace function public.open_lead(p_lead uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  if private.can_see_lead(p_lead) then return true; end if;
  if not (select search_opens_card from public.settings where id = 1) then return false; end if;
  if not exists (select 1 from public.leads where id = p_lead and deleted_at is null) then return false; end if;
  insert into public.lead_access(lead_id, user_id) values (p_lead, auth.uid()) on conflict do nothing;
  perform private.audit('open_from_search', 'leads', p_lead::text);
  return true;
end $$;
grant execute on function public.open_lead(uuid) to authenticated;

create or replace function public.decide_delete(p_request uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.delete_requests;
begin
  if not private.has_perm('approve_delete') then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  update public.delete_requests set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now()
   where id = p_request and status = 'pending' returning * into r;
  if r.id is null then raise exception 'הבקשה לא נמצאה' using errcode = 'P0002'; end if;
  if p_approve then
    perform set_config('app.bypass_delete_guard', 'on', true);
    update public.leads set deleted_at = now() where id = r.lead_id;
    perform set_config('app.bypass_delete_guard', 'off', true);
  end if;
end $$;
grant execute on function public.decide_delete(uuid, boolean) to authenticated;

create or replace function public.set_user_role(p_user uuid, p_role text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_perm('manage_users') then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_user;
end $$;
grant execute on function public.set_user_role(uuid, text, boolean) to authenticated;

-- Dashboard for a month. Scope: everyone (see_reports) or just me.
create or replace function public.dashboard(p_month date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m0 timestamptz; m1 timestamptz; all_scope boolean; me uuid := auth.uid(); res jsonb;
begin
  if not private.ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  m0 := date_trunc('month', p_month)::timestamptz; m1 := m0 + interval '1 month';
  all_scope := private.has_perm('see_reports');
  with people as (
    select p.id, p.full_name, p.role from public.profiles p where p.active and (all_scope or p.id = me)
  ), per as (
    select pe.id, pe.full_name, pe.role,
      (select count(*) from public.leads l where l.deleted_at is null and l.owner_id = pe.id and l.created_at >= m0 and l.created_at < m1) as new_leads,
      (select count(*) from public.meetings mt where mt.owner_id = pe.id and mt.kind = 'client' and mt.status = 'held' and mt.starts_at >= m0 and mt.starts_at < m1) as meetings_held,
      (select count(*) from public.leads l join public.stages s on s.key = l.stage where l.deleted_at is null and l.owner_id = pe.id and s.kind = 'won' and l.stage_changed_at >= m0 and l.stage_changed_at < m1) as won,
      (select coalesce(sum(d.amount), 0) from public.deals d join public.leads l on l.id = d.lead_id where l.owner_id = pe.id and d.status in ('signed','paid') and d.signed_at >= m0 and d.signed_at < m1) as revenue
    from people pe
  )
  select jsonb_build_object(
    'month', to_char(m0, 'YYYY-MM'),
    'scope', case when all_scope then 'company' else 'me' end,
    'totals', jsonb_build_object(
       'new_leads', (select count(*) from public.leads l where l.deleted_at is null and l.created_at >= m0 and l.created_at < m1 and (all_scope or l.owner_id = me or l.coordinator_id = me)),
       'meetings_held', (select coalesce(sum(meetings_held), 0) from per),
       'won', (select coalesce(sum(won), 0) from per),
       'revenue', case when all_scope or private.has_perm('see_finance') then (select coalesce(sum(revenue), 0) from per) end),
    'by_stage', (select coalesce(jsonb_agg(jsonb_build_object('stage', s.key, 'label', s.label, 'kind', s.kind, 'color', s.color, 'count',
                   (select count(*) from public.leads l where l.deleted_at is null and l.stage = s.key and (all_scope or l.owner_id = me or l.coordinator_id = me)))
                   order by s.sort), '[]') from public.stages s where s.active),
    'by_source', (select coalesce(jsonb_agg(x), '[]') from (
                   select coalesce(l.source, '') as source, count(*) as count from public.leads l
                   where l.deleted_at is null and l.created_at >= m0 and l.created_at < m1 and (all_scope or l.owner_id = me or l.coordinator_id = me)
                   group by 1 order by 2 desc) x),
    'people', (select coalesce(jsonb_agg(to_jsonb(per) order by per.full_name), '[]') from per),
    'targets', (select coalesce(jsonb_agg(jsonb_build_object('user_id', t.user_id, 'metric', t.metric, 'value', t.value)), '[]')
                from public.targets t where t.month = m0::date and (all_scope or t.user_id = me or t.user_id is null))
  ) into res;
  return res;
end $$;
grant execute on function public.dashboard(date) to authenticated;

-- ---------------------------------------------------------------------------
-- Public self-booking (anon, by token). Only free slots are offered.
-- ---------------------------------------------------------------------------
create or replace function public.booking_info(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', b.title, 'with', p.full_name, 'business', s.business_name,
                            'colors', s.colors, 'logo_url', s.logo_url, 'slot_minutes', s.booking -> 'slot_minutes')
  from public.booking_links b join public.profiles p on p.id = b.user_id and p.active
  cross join public.settings s
  where b.token = p_token and b.active and (s.features ->> 'booking')::boolean
$$;

create or replace function public.booking_slots(p_token text, p_from date, p_days int default 14)
returns table(starts_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare b public.booking_links; s public.settings; slot interval; d date; t timestamptz; day_end timestamptz;
begin
  select * into b from public.booking_links where token = p_token and active;
  select * into s from public.settings where id = 1;
  if b.token is null or not (s.features ->> 'booking')::boolean then return; end if;
  slot := make_interval(mins => (s.booking ->> 'slot_minutes')::int);
  p_days := least(greatest(p_days, 1), 31);
  for d in select generate_series(greatest(p_from, (now() at time zone s.timezone)::date),
                                  least(p_from + p_days - 1, (now() at time zone s.timezone)::date + (s.booking ->> 'days_ahead')::int), '1 day')::date
  loop
    continue when not (s.booking -> 'work_days') @> to_jsonb(extract(dow from d)::int);
    t := (d + (s.booking ->> 'day_start')::time) at time zone s.timezone;
    day_end := (d + (s.booking ->> 'day_end')::time) at time zone s.timezone;
    while t + slot <= day_end loop
      if t >= now() + make_interval(hours => (s.booking ->> 'min_notice_hours')::int)
         and not exists (select 1 from public.meetings m where m.owner_id = b.user_id and m.status <> 'cancelled'
                         and m.starts_at < t + slot and m.ends_at > t) then
        starts_at := t; return next;
      end if;
      t := t + slot;
    end loop;
  end loop;
end $$;

create or replace function public.book_meeting(p_token text, p_name text, p_phone text, p_email text, p_starts_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.booking_links; s public.settings; lid uuid; mid uuid; slot interval; ph text;
begin
  select * into b from public.booking_links where token = p_token and active;
  select * into s from public.settings where id = 1;
  if b.token is null or not (s.features ->> 'booking')::boolean then raise exception 'קישור לא פעיל' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'חסר שם' using errcode = '22023'; end if;
  ph := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  if length(ph) < 9 then raise exception 'מספר טלפון לא תקין' using errcode = '22023'; end if;
  if not exists (select 1 from public.booking_slots(p_token, (p_starts_at at time zone s.timezone)::date, 1) x where x.starts_at = p_starts_at) then
    raise exception 'השעה כבר לא פנויה' using errcode = '23P01';
  end if;
  slot := make_interval(mins => (s.booking ->> 'slot_minutes')::int);
  perform pg_advisory_xact_lock(hashtext(b.user_id::text));
  if exists (select 1 from public.meetings m where m.owner_id = b.user_id and m.status <> 'cancelled'
             and m.starts_at < p_starts_at + slot and m.ends_at > p_starts_at) then
    raise exception 'השעה כבר לא פנויה' using errcode = '23P01';
  end if;
  select id into lid from public.leads where phone = ph and deleted_at is null order by created_at desc limit 1;
  if lid is null then
    insert into public.leads(full_name, phone, email, source, owner_id)
      values (trim(p_name), ph, nullif(trim(coalesce(p_email, '')), ''),
              (select key from public.sources where key = 'booking'), b.user_id)
      returning id into lid;
  end if;
  insert into public.meetings(lead_id, owner_id, title, starts_at, ends_at, booked_via, created_by)
    values (lid, b.user_id, b.title || ' - ' || trim(p_name), p_starts_at, p_starts_at + slot, 'public', null)
    returning id into mid;
  return jsonb_build_object('meeting_id', mid, 'starts_at', p_starts_at);
end $$;

grant execute on function public.booking_info(text), public.booking_slots(text, date, int),
  public.book_meeting(text, text, text, text, timestamptz) to anon, authenticated;

commit;
