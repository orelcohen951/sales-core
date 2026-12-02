-- 0157 כל הצוות יכול לחפש ולפתוח (לצפייה) כרטיס של כל לקוח. הרשימות נשארות "רק שלי".
-- Orel 2026-11-29 (card "כולם רואים את כולם"): everyone on the team can open every client card.
-- Lists stay per person (RLS on app_leads is unchanged, so nobody loads 12k leads and lists stay "mine").
-- Two RPCs, security definer, for any active team member with 2FA (is_allowed), not Mark (field role, no client screens):
--   lead_find(q)  : up to 20 clients by name words / phone digits / email / Fireberry id -> [id, name, phone, stage, rep, coord]
--   lead_view(id) : the whole client (with all notes), read only. Every open is written to audit_log ('lead_view').
-- Writing stays as before: only the client's own people (rep / coord) or managers can change it (app_leads_update).

create or replace function private.team_viewer() returns boolean
language sql stable security definer set search_path to '' as $$
  select private.is_allowed()
     and not exists (select 1 from public.app_personas a where a.id = any(private.my_personas()) and a.app_role = 'field')
$$;

create or replace function public.lead_find(p_q text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s text := btrim(coalesce(p_q, '')); d text; w text[]; res jsonb;
begin
  if not private.team_viewer() then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(s) < 2 then return '[]'::jsonb; end if;
  d := regexp_replace(s, '\D', '', 'g');
  if d like '972%' then d := '0' || substr(d, 4); end if;
  w := array(select lower(x) from regexp_split_to_table(s, '\s+') x where x <> '');
  select coalesce(jsonb_agg(jsonb_build_array(q.id, q.name, q.phone, q.stage, q.rep, q.coord)), '[]'::jsonb) into res from (
    select l.id, l.data->>'name' name, l.data->>'phone' phone, l.data->>'stage' stage, l.rep, l.coord
      from public.app_leads l
     where (length(d) >= 4 and s ~ '^[\d\s()+\-.]+$' and (
              regexp_replace(coalesce(l.data->>'phone', ''), '\D', '', 'g') like '%' || ltrim(d, '0') || '%'
           or regexp_replace(coalesce(l.data->>'phone2', ''), '\D', '', 'g') like '%' || ltrim(d, '0') || '%'))
        or (s !~ '^[\d\s()+\-.]+$' and (
              (select bool_and(strpos(lower(coalesce(l.data->>'name', '')), x) > 0) from unnest(w) x)
           or lower(coalesce(l.data->>'email', '')) = lower(s)
           or lower(coalesce(l.data->'fb'->>'id', '')) = lower(s)))
     order by (lower(coalesce(l.data->>'name', '')) = lower(s)) desc, l.data->>'name'
     limit 20) q;
  return res;
end $$;

create or replace function public.lead_view(p_id text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r jsonb;
begin
  if not private.team_viewer() then raise exception 'forbidden' using errcode = '42501'; end if;
  select l.data into r from public.app_leads l where l.id = p_id;
  if r is null then return null; end if;
  insert into public.audit_log(at, actor_id, action, table_name, record_id, details)
  values (now(), auth.uid(), 'lead_view', 'app_leads', p_id, jsonb_build_object('personas', to_jsonb(private.my_personas())));
  return r;
end $$;

revoke all on function public.lead_find(text) from public, anon;
revoke all on function public.lead_view(text) from public, anon;
grant execute on function public.lead_find(text) to authenticated;
grant execute on function public.lead_view(text) to authenticated;

-- check: both exist
select count(*) filter (where proname = 'lead_find') lead_find, count(*) filter (where proname = 'lead_view') lead_view
  from pg_proc where pronamespace = 'public'::regnamespace and proname in ('lead_find', 'lead_view');
