-- 0193 מי שנקבעה לו פגישה (למשל תמרה קבעה למור) מקבל גישה מלאה לכרטיס הלקוח (אוראל 1/12). לא כותב לפיירברי.
-- data.mw = list of team personas who had a meeting set with this client (data.meet.with). The server keeps it:
-- a person is added when a meeting with them lands on the card (booking, move, Fireberry sync, Google), and nobody
-- can add or remove names from the app. Whoever is in data.mw sees and edits the card like its own client,
-- also after the meeting. Owner (rep/coord) does not change.

create or replace function private.mw_me(d jsonb) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_typeof(d -> 'mw') = 'array' and (d -> 'mw') ?| private.my_personas(), false)
$$;

create or replace function private.app_leads_meet_with()
returns trigger language plpgsql security definer set search_path to '' as $$
declare mw jsonb; w text;
begin
  if current_setting('myside.mw', true) = '1' then return new; end if;   -- only this migration's one-time fill below
  mw := case when tg_op = 'UPDATE' and jsonb_typeof(old.data -> 'mw') = 'array' then old.data -> 'mw' else '[]'::jsonb end;
  w := coalesce(new.data -> 'meet' ->> 'with', '');
  if w <> '' and not (mw ? w)
     and exists (select 1 from public.profiles p where p.active and w = any(p.app_users)) then
    mw := mw || to_jsonb(w);
  end if;
  new.data := case when jsonb_array_length(mw) > 0 then jsonb_set(new.data, '{mw}', mw) else new.data - 'mw' end;
  return new;
end $$;

drop trigger if exists app_leads_zy_meet_with on public.app_leads;
create trigger app_leads_zy_meet_with before insert or update on public.app_leads
  for each row execute function private.app_leads_meet_with();

-- every server check that says "may open this client" (meet_move, lead_save_ext, tasks, ...) now includes data.mw
create or replace function private.can_see_lead(rep text, coord text, d jsonb)
 returns boolean language sql stable security definer set search_path to '' as $function$
  select private.is_allowed() and (
       private.sees_all() or private.edits_all()
    or rep   = any(private.my_personas())
    or coord = any(private.my_personas())
    or (private.sees_finplan() and (d ? 'fp' or d ->> 'stage' in ('meeting','proposal','won')))
    or (jsonb_typeof(d -> 'tw') = 'array' and (d -> 'tw') ?| private.my_personas())
    or (private.cal_peer_me() and (d -> 'meet' ->> 'with') = any(private.cal_peers()))
    or private.mw_me(d)
  )
$function$;

-- the client loads it in her own lists and saves it normally
drop policy if exists app_leads_read on public.app_leads;
create policy app_leads_read on public.app_leads for select using (
  (select private.is_allowed()) and ((select private.sees_all())
    or rep = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or ((jsonb_typeof(data -> 'tw') = 'array') and ((data -> 'tw') ?| (select private.my_personas())))
    or ((select private.cal_peer_me()) and (((data -> 'meet') ->> 'with') = any((select private.cal_peers())::text[])))
    or ((jsonb_typeof(data -> 'mw') = 'array') and ((data -> 'mw') ?| (select private.my_personas())))));

drop policy if exists app_leads_update on public.app_leads;
create policy app_leads_update on public.app_leads for update using (
  (select private.is_allowed()) and ((select private.sees_all())
    or rep = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and ((data ? 'fp') or ((data ->> 'stage') = any (array['meeting','proposal','won']))))
    or ((jsonb_typeof(data -> 'tw') = 'array') and ((data -> 'tw') ?| (select private.my_personas())))
    or ((select private.cal_peer_me()) and (((data -> 'meet') ->> 'with') = any((select private.cal_peers())::text[])))
    or ((jsonb_typeof(data -> 'mw') = 'array') and ((data -> 'mw') ?| (select private.my_personas())))))
  with check (private.can_see_lead((data ->> 'rep'), (data ->> 'coord'), data));

-- her edits on a client she has a meeting with are her work: no "✏️ edited someone else's client" notice to Orel
do $$
declare f text; g text;
begin
  f := pg_get_functiondef('private.app_leads_edit_notify'::regproc);
  if position('private.mw_me(old.data)' in f) = 0 then
    g := replace(f, 'or private.can_write_lead(old.data ->> ''rep'', old.data ->> ''coord'') then',
                    'or private.can_write_lead(old.data ->> ''rep'', old.data ->> ''coord'') or private.mw_me(old.data) then');
    if g = f then raise exception '0193: app_leads_edit_notify text not found'; end if;
    execute g;
  end if;
end $$;

select set_config('myside.mw', '1', true);
-- now: every meeting from today on (not cancelled), from the meetings table and from the card
with m as (
  select distinct am.lead_id id, am.owner w from public.app_meets am
   where am.cancelled_at is null and am.start_at >= (date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem')
  union
  select l.id, l.data -> 'meet' ->> 'with' from public.app_leads l
   where l.data -> 'meet' ->> 'date' >= to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM-DD')
), add as (
  select m.id, jsonb_agg(distinct m.w) ws from m
   where exists (select 1 from public.profiles p where p.active and m.w = any(p.app_users))
   group by m.id
)
update public.app_leads l
   set data = jsonb_set(l.data, '{mw}',
     (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements_text(
        coalesce(case when jsonb_typeof(l.data -> 'mw') = 'array' then l.data -> 'mw' end, '[]'::jsonb) || add.ws) x))
  from add
 where l.id = add.id and not (coalesce(case when jsonb_typeof(l.data -> 'mw') = 'array' then l.data -> 'mw' end, '[]'::jsonb) @> add.ws);

select set_config('myside.mw', '', true);
select l.data ->> 'name' as "לקוח", l.data -> 'mw' as "גישה בזכות פגישה", l.data -> 'meet' ->> 'date' as "תאריך", l.data -> 'meet' ->> 'withName' as "עם"
  from public.app_leads l where l.data ? 'mw' order by l.data -> 'meet' ->> 'date';
