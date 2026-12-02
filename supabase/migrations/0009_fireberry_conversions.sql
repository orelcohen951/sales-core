-- Conversion data (still READ-ONLY on Fireberry).
--   fb_lead_facts : one row per Fireberry account, ALSO the ones not imported (לא רלוונטי ...) so the funnel is complete.
--   fb_status_log : every status move with time. Seeded once from Fireberry's own "סטטוס קודם" + "תאריך שינוי סטטוס",
--                   then each sync that sees a new status adds a row.
--   fb_meet_facts : one row per Fireberry meeting (booked / held / signed, who booked, who met).
-- Fireberry times are Israel local time written with a Z, so they are read as Asia/Jerusalem.
begin;

create or replace function private.fb_ts(v text) returns timestamptz
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v = '' then return null; end if;
  return (replace(replace(v, 'T', ' '), 'Z', ''))::timestamp at time zone 'Asia/Jerusalem';
exception when others then return null;
end $$;

create table if not exists public.fb_lead_facts(
  lead text primary key, status text, prev_status text, status_changed_at timestamptz, created_at timestamptz, modified_at timestamptz,
  next_meet_at timestamptz, arrived_at timestamptz, sale_at timestamptz, process text, source text, rep text, coord text, noans text,
  in_app boolean not null default true, synced_at timestamptz not null default now());
create table if not exists public.fb_status_log(
  id bigserial primary key, lead text not null, at timestamptz, from_status text, to_status text not null,
  src text not null check (src in ('fireberry', 'sync')), logged_at timestamptz not null default now());
create index if not exists fb_status_log_lead on public.fb_status_log(lead, id desc);
create index if not exists fb_status_log_at on public.fb_status_log(at);
create table if not exists public.fb_meet_facts(
  fb_id text primary key, lead text not null, start_at timestamptz, status text, mst text, seller text, coord text, conf text,
  first_seen timestamptz not null default now(), synced_at timestamptz not null default now());
create index if not exists fb_meet_facts_lead on public.fb_meet_facts(lead);

do $$ declare t text; begin
  foreach t in array array['fb_lead_facts', 'fb_status_log', 'fb_meet_facts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_admin())', t || '_read', t);
  end loop;
end $$;
revoke all on sequence public.fb_status_log_id_seq from public, anon, authenticated;

create or replace function private.fb_record_lead(lid text, f jsonb, keep boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare st text := nullif(f->>'status', ''); last record; chg timestamptz := private.fb_ts(f->>'changedAt');
begin
  insert into public.fb_lead_facts as t(lead, status, prev_status, status_changed_at, created_at, modified_at, next_meet_at, arrived_at,
                                        sale_at, process, source, rep, coord, noans, in_app, synced_at)
  values (lid, st, nullif(f->>'prev', ''), chg, private.fb_ts(f->>'createdAt'), private.fb_ts(f->>'modifiedAt'),
          private.fb_ts(f->>'nextMeetAt'), private.fb_ts(f->>'arrivedAt'), private.fb_ts(f->>'saleAt'), nullif(f->>'process', ''),
          nullif(f->>'source', ''), nullif(f->>'rep', ''), nullif(f->>'coord', ''), nullif(f->>'noans', ''),
          keep, now())
  on conflict (lead) do update set status = excluded.status, prev_status = excluded.prev_status, status_changed_at = excluded.status_changed_at,
    created_at = excluded.created_at, modified_at = excluded.modified_at, next_meet_at = excluded.next_meet_at, arrived_at = excluded.arrived_at,
    sale_at = excluded.sale_at, process = excluded.process, source = excluded.source, rep = excluded.rep, coord = excluded.coord,
    noans = excluded.noans, in_app = excluded.in_app, synced_at = now();
  if st is null then return; end if;
  select to_status, at into last from public.fb_status_log where lead = lid order by id desc limit 1;
  if not found then
    -- first time we see this lead: what Fireberry itself remembers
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
language sql security definer set search_path = '' as $$
  insert into public.fb_meet_facts as t(fb_id, lead, start_at, status, mst, seller, coord, conf)
  values (r->'meet'->>'fbId', lid, private.fb_ts(r->'meet'->>'fbStart'), r->'meet'->>'fbStatus', r->>'mst',
          nullif(r->'meet'->>'with', ''), nullif(r->'meet'->>'coord', ''), r->'meet'->>'conf')
  on conflict (fb_id) do update set lead = excluded.lead, start_at = excluded.start_at, status = excluded.status, mst = excluded.mst,
    seller = excluded.seller, coord = excluded.coord, conf = excluded.conf, synced_at = now()
$$;
revoke all on function private.fb_record_meet(text, jsonb) from public, anon, authenticated;

-- fb_apply = 0008 + facts/log calls
create or replace function public.fb_apply(p_leads jsonb, p_meets jsonb, p_notes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; old jsonb; nd jsonb; ins int := 0; upd int := 0; drp int := 0; mt int := 0; nt int := 0; lid text; fx int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_leads, '[]')) loop
    lid := r->>'id';
    if lid !~ '^FB-[A-Za-z0-9-]{1,64}$' then continue; end if;
    if jsonb_typeof(r->'facts') = 'object' then perform private.fb_record_lead(lid, r->'facts', not coalesce((r->>'drop')::boolean, false)); fx := fx + 1; end if;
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
    if lid ~ '^FB-[A-Za-z0-9-]{1,64}$' and coalesce(r->'meet'->>'fbId', '') ~ '^[A-Za-z0-9-]{1,64}$' then perform private.fb_record_meet(lid, r); end if;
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

  return jsonb_build_object('inserted', ins, 'updated', upd, 'dropped', drp, 'meetings', mt, 'notes', nt, 'facts', fx);
end $$;
revoke all on function public.fb_apply(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply(jsonb, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
