-- Compact snapshot of what the app holds per Fireberry lead, for the edge function's verify mode (service role only).
begin;
create or replace function public.fb_verify_snapshot(p_from int, p_n int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'name', data->>'name', 'phone', data->>'phone', 'email', data->>'email', 'rep', data->>'rep', 'coord', data->>'coord',
    'stage', data->>'stage', 'status', data->'fb'->>'status', 'source', data->'fb'->>'source', 'noans', data->'fb'->>'noans',
    'createdAt', data->'fb'->>'createdAt', 'modifiedAt', data->'fb'->>'modifiedAt', 'arrivedAt', data->'fb'->>'arrivedAt',
    'fbNotes', (select count(*) from jsonb_array_elements(coalesce(data->'notes', '[]')) n where n ? 'fbId')) order by id), '[]')
  from (select id, data from public.app_leads where id like 'FB-%' order by id offset greatest(p_from, 0) limit least(greatest(p_n, 1), 2000)) q
$$;
revoke all on function public.fb_verify_snapshot(int, int) from public, anon, authenticated;
grant execute on function public.fb_verify_snapshot(int, int) to service_role;
notify pgrst, 'reload schema';
commit;
