-- 0156 סדר בשיוך לקוחות: נציג שלא בצוות עובר לאוראל (מנהל מערכת). לא משנה הרשאות צפייה.
-- Orel 2026-11-29 (card "כן, הכל לפי ההצעה").
-- 1. Any rep/coord that is not a team login ("x:<Fireberry name>") becomes 'orel' ("x:Tohar Sadia" -> 'tohar').
--    The original Fireberry name is kept in data.fbx {rep, coord}. A BEFORE trigger named app_leads_a0_owner runs
--    before app_leads_asg_guard (alphabetical), so the Fireberry sync (every 30 s, data || p_fb) can never bring the
--    old names back, and hand-over snapshots (data.asg.fbRep/fbCoord) compare like with like.
-- Nothing is written to Fireberry.

create or replace function private.owner_fix(v text) returns text
language sql immutable set search_path to '' as $$
  select case when v is null or v not like 'x:%' then v
              when v = 'x:Tohar Sadia' then 'tohar'
              else 'orel' end
$$;

create or replace function private.app_leads_owner_fix()
returns trigger language plpgsql set search_path to '' as $$
declare r text := new.data->>'rep'; c text := new.data->>'coord'; fx jsonb; a jsonb;
begin
  if r like 'x:%' or c like 'x:%' then
    fx := case when jsonb_typeof(new.data->'fbx') = 'object' then new.data->'fbx' else '{}'::jsonb end;
    if r like 'x:%' then fx := fx || jsonb_build_object('rep', r);   new.data := jsonb_set(new.data, '{rep}',   to_jsonb(private.owner_fix(r))); end if;
    if c like 'x:%' then fx := fx || jsonb_build_object('coord', c); new.data := jsonb_set(new.data, '{coord}', to_jsonb(private.owner_fix(c))); end if;
    new.data := jsonb_set(new.data, '{fbx}', fx);
  end if;
  a := new.data->'asg';
  if jsonb_typeof(a) = 'object' and (a->>'fbRep' like 'x:%' or a->>'fbCoord' like 'x:%' or a->>'to' like 'x:%') then
    if a->>'fbRep'   like 'x:%' then a := jsonb_set(a, '{fbRep}',   to_jsonb(private.owner_fix(a->>'fbRep')));   end if;
    if a->>'fbCoord' like 'x:%' then a := jsonb_set(a, '{fbCoord}', to_jsonb(private.owner_fix(a->>'fbCoord'))); end if;
    if a->>'to'      like 'x:%' then a := jsonb_set(a, '{to}',      to_jsonb(private.owner_fix(a->>'to')));      end if;
    new.data := jsonb_set(new.data, '{asg}', a);
  end if;
  return new;
end $$;

drop trigger if exists app_leads_a0_owner on public.app_leads;
create trigger app_leads_a0_owner before insert or update on public.app_leads
  for each row execute function private.app_leads_owner_fix();

begin;
-- one-time pass over the existing rows (guard bypassed: only the person fields change, stage/tasks untouched)
select set_config('myside.asg', '1', true);
update public.app_leads set data = data
 where data->>'rep' like 'x:%' or data->>'coord' like 'x:%'
    or data->'asg'->>'fbRep' like 'x:%' or data->'asg'->>'fbCoord' like 'x:%' or data->'asg'->>'to' like 'x:%';
select set_config('myside.asg', '', true);
commit;

-- check (should be 0 / 0)
select count(*) filter (where rep like 'x:%') x_rep, count(*) filter (where coord like 'x:%') x_coord,
       count(*) filter (where data ? 'fbx') kept_fb_name from public.app_leads;
