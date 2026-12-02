-- Voice Center times: the push 'time' epoch and the CPanel export are Israel wall-clock time, not UTC.
-- (Seen 2026-11-17: a call at 11:23:49 Israel time arrived as epoch of 11:23:49 UTC.)
--   * vc_ingest takes at_local (Israel wall clock) and converts it.
--   * push rows stored before voicenter-cdr sent at_local were shifted back by hand (one row, 2026-11-17).
--   * via 'file' = rows imported from the CPanel export (Calls.xlsx). Rows with a recording carry the real call id
--     (prefix of the recording file name); rows without one get XL-<hash> and are replaced when the real call is pushed.
begin;
alter table public.vc_calls drop constraint if exists vc_calls_via_check;
alter table public.vc_calls add constraint vc_calls_via_check check (via in ('push','pull','file'));

create or replace function public.vc_ingest(p_rows jsonb, p_via text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; ts timestamptz; ins int := 0; upd int := 0; bad int := 0; dup int := 0; umap jsonb; t int; ph text; lid text; per text; existed boolean;
begin
  if p_via not in ('push','pull','file') or jsonb_typeof(p_rows) <> 'array' then raise exception 'bad input'; end if;
  select user_map into umap from public.vc_sync_config where id = 1;
  for r in select * from jsonb_array_elements(p_rows) loop
    -- at_local = Israel wall-clock time ("YYYY-MM-DD HH:MM:SS"): Voice Center's push 'time' and the CPanel export are local time
    ts := coalesce((nullif(r->>'at_local','')::timestamp at time zone 'Asia/Jerusalem'), nullif(r->>'at','')::timestamptz);
    if coalesce(r->>'call_id', '') !~ '^[A-Za-z0-9_.:-]{1,80}$' or ts is null then bad := bad + 1; continue; end if;
    t := coalesce(nullif(r->>'cdr_type', '')::int, private.vc_type_id(r->>'type_name'), 0);
    ph := coalesce(case when private.vc_direction(t) = 'out' then private.vc_phone(r->>'target') else private.vc_phone(r->>'caller') end,
                   private.vc_phone(r->>'target'), private.vc_phone(r->>'caller'));
    select l.id into lid from public.app_leads l where ph is not null and private.vc_phone(l.data->>'phone') = ph order by l.updated_at desc limit 1;
    per := coalesce(umap ->> nullif(r->>'rep_code', ''), umap ->> nullif(r->>'rep_name', ''));
    if per is not null and not private.is_persona(per) then per := null; end if;
    existed := exists (select 1 from public.vc_calls c where c.call_id = r->>'call_id' and c.cdr_type = t);
    insert into public.vc_calls as c(call_id, cdr_type, at, type_name, direction, dial_status, caller, target, client_phone, did,
        duration, ring_time, rep_name, rep_code, extension, queue, department, record_url, price, original_id, ai, lead_id, persona,
        via, seen_push, seen_pull)
      values (r->>'call_id', t, ts, nullif(r->>'type_name',''), private.vc_direction(t), nullif(r->>'dial_status',''),
        nullif(r->>'caller',''), nullif(r->>'target',''), ph, nullif(r->>'did',''),
        coalesce(nullif(r->>'duration','')::int, 0), coalesce(nullif(r->>'ring_time','')::int, 0),
        nullif(r->>'rep_name',''), nullif(r->>'rep_code',''), nullif(r->>'extension',''), nullif(r->>'queue',''), nullif(r->>'department',''),
        nullif(r->>'record_url',''), nullif(r->>'price','')::int, nullif(r->>'original_id',''),
        case when jsonb_typeof(r->'ai') = 'object' then r->'ai' end, lid, per, p_via, p_via = 'push', p_via = 'pull')
    on conflict (call_id, cdr_type) do update set
      at = case when p_via in ('pull','file') then excluded.at else c.at end,  -- Call Log / export time wins
      type_name = coalesce(excluded.type_name, c.type_name), dial_status = coalesce(excluded.dial_status, c.dial_status),
      caller = coalesce(excluded.caller, c.caller), target = coalesce(excluded.target, c.target),
      client_phone = coalesce(excluded.client_phone, c.client_phone), did = coalesce(excluded.did, c.did),
      duration = greatest(excluded.duration, c.duration), ring_time = greatest(excluded.ring_time, c.ring_time),
      rep_name = coalesce(excluded.rep_name, c.rep_name), rep_code = coalesce(excluded.rep_code, c.rep_code),
      extension = coalesce(excluded.extension, c.extension), queue = coalesce(excluded.queue, c.queue),
      department = coalesce(excluded.department, c.department), record_url = coalesce(excluded.record_url, c.record_url),
      price = coalesce(excluded.price, c.price), original_id = coalesce(excluded.original_id, c.original_id),
      ai = coalesce(excluded.ai, c.ai), lead_id = coalesce(excluded.lead_id, c.lead_id), persona = coalesce(excluded.persona, c.persona),
      seen_push = c.seen_push or excluded.seen_push, seen_pull = c.seen_pull or excluded.seen_pull, updated_at = now();
    -- a call imported from the CPanel export without a recording has no Voice Center id (XL-...): when the real call
    -- arrives (push), drop that stand-in so the call is counted once
    if p_via = 'push' then
      delete from public.vc_calls x where x.call_id like 'XL-%' and x.cdr_type = t and x.client_phone is not distinct from ph
        and abs(extract(epoch from x.at - ts)) <= 3;
    elsif p_via = 'file' and (r->>'call_id') like 'XL-%' and exists (select 1 from public.vc_calls y where y.call_id not like 'XL-%'
        and y.cdr_type = t and y.client_phone is not distinct from ph and abs(extract(epoch from y.at - ts)) <= 3) then
      delete from public.vc_calls x where x.call_id = r->>'call_id' and x.cdr_type = t; dup := dup + 1; continue;
    end if;
    if existed then upd := upd + 1; else ins := ins + 1; end if;
  end loop;
  return jsonb_build_object('inserted', ins, 'updated', upd, 'bad', bad, 'dup_of_real', dup);
end $$;
revoke all on function public.vc_ingest(jsonb, text) from public, anon, authenticated;
grant execute on function public.vc_ingest(jsonb, text) to service_role;

notify pgrst, 'reload schema';
commit;
