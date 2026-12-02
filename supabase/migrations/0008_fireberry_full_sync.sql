-- Full Fireberry mirror (still READ-ONLY on Fireberry): leads + status changes + meetings + notes.
-- The edge function sends one page at a time to fb_apply; this file never talks to Fireberry.
begin;

alter table public.fb_sync_config add column if not exists cursors jsonb not null default '{}';   -- {"meet": ts, "note": ts}
alter table public.fb_sync_config add column if not exists backfill jsonb not null default '{}';  -- {"phase": "accounts|meetings|notes|done", "page": n, ...}

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.fb_removed (at timestamptz not null default now(), id text, data jsonb);

-- one page of changes from Fireberry
--   p_leads: [{id, init, fb, stage, noN, drop}]   drop = status not imported (e.g. לא רלוונטי) -> leaves the app (copy kept in backup)
--   p_meets: [{lid, meet, mst}]                   newest meeting per lead wins
--   p_notes: [{lid, note}]                        note.fbId de-duplicates (grouped per lead)
create or replace function public.fb_apply(p_leads jsonb, p_meets jsonb, p_notes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; old jsonb; nd jsonb; ins int := 0; upd int := 0; drp int := 0; mt int := 0; nt int := 0; lid text;
begin
  for r in select * from jsonb_array_elements(coalesce(p_leads, '[]')) loop
    lid := r->>'id';
    if lid !~ '^FB-[A-Za-z0-9-]{1,64}$' then continue; end if;
    select data into old from public.app_leads where id = lid;
    if coalesce((r->>'drop')::boolean, false) then
      if old is not null then
        insert into backup.fb_removed(id, data) values (lid, old);
        delete from public.app_leads where id = lid; drp := drp + 1;
      end if;
      continue;
    end if;
    if old is null then
      nd := (r->'init') || (r->'fb') || jsonb_build_object('id', lid, 'stage', r->>'stage');
      if r ? 'noN' then nd := nd || jsonb_build_object('noN', r->'noN'); end if;
      insert into public.app_leads(id, data) values (lid, nd); ins := ins + 1;
    else
      nd := old || (r->'fb');
      -- Fireberry moved the lead (status or no-answer count changed): move it here too
      if (old->'fb'->>'status') is distinct from (r->'fb'->'fb'->>'status')
         or (old->'fb'->>'noans') is distinct from (r->'fb'->'fb'->>'noans') then
        nd := nd || jsonb_build_object('stage', r->>'stage');
        if r ? 'noN' then nd := nd || jsonb_build_object('noN', r->'noN'); end if;
      end if;
      if nd is distinct from old then update public.app_leads set data = nd where id = lid; upd := upd + 1; end if;
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p_meets, '[]')) loop
    lid := r->>'lid';
    select data into old from public.app_leads where id = lid;
    if old is null then continue; end if;
    if (old->'meet'->>'fbStart') is null or (r->'meet'->>'fbStart') >= (old->'meet'->>'fbStart')
       or (old->'meet'->>'fbId') = (r->'meet'->>'fbId') then
      nd := old || jsonb_build_object('meet', r->'meet', 'mst', r->>'mst');
      if nd is distinct from old then update public.app_leads set data = nd where id = lid; mt := mt + 1; end if;
    end if;
  end loop;

  -- notes, grouped per lead: Fireberry's version of a note (same fbId) replaces ours, new ones are added, then sorted by time
  for lid, r in select x->>'lid', jsonb_agg(x->'note') from jsonb_array_elements(coalesce(p_notes, '[]')) x group by 1 loop
    select data into old from public.app_leads where id = lid;
    if old is null then continue; end if;
    nd := old || jsonb_build_object('notes', coalesce((
      select jsonb_agg(n order by coalesce(n->>'at', '9999'), o) from (
        select n, o from jsonb_array_elements(coalesce(old->'notes', '[]')) with ordinality e(n, o)
         where n->>'fbId' is null or not exists (select 1 from jsonb_array_elements(r) m where m->>'fbId' = n->>'fbId')
        union all
        select m, 100000 + o from jsonb_array_elements(r) with ordinality f(m, o)
      ) q), '[]'));
    if nd is distinct from old then update public.app_leads set data = nd where id = lid; nt := nt + jsonb_array_length(r); end if;
  end loop;

  return jsonb_build_object('inserted', ins, 'updated', upd, 'dropped', drp, 'meetings', mt, 'notes', nt);
end $$;
revoke all on function public.fb_apply(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply(jsonb, jsonb, jsonb) to service_role;

create or replace function public.fb_save_state(p jsonb) returns void
language sql security definer set search_path = '' as $$
  update public.fb_sync_config set
    cursor_at = coalesce((p->>'cursor_at')::timestamptz, cursor_at),
    cursors   = cursors || coalesce(p->'cursors', '{}'),
    backfill  = coalesce(p->'backfill', backfill)
  where id = 1
$$;
revoke all on function public.fb_save_state(jsonb) from public, anon, authenticated;
grant execute on function public.fb_save_state(jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
