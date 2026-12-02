-- Signing date from Fireberry's own field "תאריך הגיע וחתם" (pcfsystemfield590), plus "תאריך תחילת תהליך ליווי" (217).
-- Checked 2026-11-16: the field is also filled on 236 leads that never signed (status 9 / 10), so it is NOT a signing signal on its own.
-- It is used only as the date, for leads that signed by status (53/51/52) or by a meeting marked signed; the status-move date is the fallback.
begin;
alter table public.fb_lead_facts add column if not exists signed_at timestamptz;
alter table public.fb_lead_facts add column if not exists start_at timestamptz;

create or replace function private.fb_record_lead(lid text, f jsonb, keep boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare st text := nullif(f->>'status', ''); last record; chg timestamptz := private.fb_ts(f->>'changedAt');
begin
  insert into public.fb_lead_facts as t(lead, status, prev_status, status_changed_at, created_at, modified_at, next_meet_at, arrived_at,
                                        sale_at, process, source, rep, coord, noans, in_app, synced_at, signed_at, start_at)
  values (lid, st, nullif(f->>'prev', ''), chg, private.fb_ts(f->>'createdAt'), private.fb_ts(f->>'modifiedAt'),
          private.fb_ts(f->>'nextMeetAt'), private.fb_ts(f->>'arrivedAt'), private.fb_ts(f->>'saleAt'), nullif(f->>'process', ''),
          nullif(f->>'source', ''), nullif(f->>'rep', ''), nullif(f->>'coord', ''), nullif(f->>'noans', ''),
          keep, now(), private.fb_ts(f->>'signedAt'), private.fb_ts(f->>'startAt'))
  on conflict (lead) do update set status = excluded.status, prev_status = excluded.prev_status, status_changed_at = excluded.status_changed_at,
    created_at = excluded.created_at, modified_at = excluded.modified_at, next_meet_at = excluded.next_meet_at, arrived_at = excluded.arrived_at,
    sale_at = excluded.sale_at, process = excluded.process, source = excluded.source, rep = excluded.rep, coord = excluded.coord,
    noans = excluded.noans, in_app = excluded.in_app, synced_at = now(),
    signed_at = excluded.signed_at, start_at = excluded.start_at;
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

create or replace function public.fb_analytics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  with src as (
    select x->>'value' v, x->>'name' n from public.fb_sync_config, jsonb_array_elements(discovered->'picks'->'source') x where id = 1
  ), lf as (
    select f.lead, f.status, f.created_at, coalesce(s.n, f.source, 'לא ידוע') sname,
      (select min(m.start_at) from public.fb_meet_facts m where m.lead = f.lead and m.status = '9') meet9,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead) had_meet,
      exists (select 1 from public.fb_meet_facts m where m.lead = f.lead and m.status in ('1','9','10')) held,
      (select min(g.at) filter (where g.to_status in ('51','52','53')) from public.fb_status_log g where g.lead = f.lead) g_enr,
      (select min(g.at) filter (where g.to_status = '51') from public.fb_status_log g where g.lead = f.lead) g_close,
      (select min(g.at) filter (where g.to_status = '52') from public.fb_status_log g where g.lead = f.lead) g_drop,
      f.status_changed_at, f.sale_at, f.arrived_at, f.signed_at
    from public.fb_lead_facts f left join src s on s.v = f.source
  ), lx as (
    select *,
      (status in ('51','52','53') or sale_at is not null or meet9 is not null) enr,
      to_char(created_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') cday
    from lf
  ), names as (
    select sname, (row_number() over (order by count(*) desc) - 1)::int i from lx group by sname
  )
  select jsonb_build_object(
    'at', now(),
    'S', (select jsonb_agg(sname order by i) from names),
    'L', (select jsonb_agg(jsonb_build_array(
            lx.cday, n.i,
            (case when lx.status is distinct from '6' and lx.status is distinct from '50' then 1 else 0 end)
            | (case when lx.had_meet or lx.status in ('9','51','52','53') or lx.enr then 2 else 0 end)
            | (case when lx.arrived_at is not null or lx.held or lx.enr then 4 else 0 end)
            | (case when lx.enr then 8 else 0 end)
            | (case when lx.status = '51' then 16 else 0 end)
            | (case when lx.status = '52' then 32 else 0 end)
            | (case when lx.status = '50' then 64 else 0 end)
            | (case when lx.status = '10' then 128 else 0 end),
            case when lx.enr then to_char(coalesce(lx.signed_at, lx.sale_at, least(lx.g_enr, lx.meet9), lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '51' then to_char(coalesce(lx.g_close, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end,
            case when lx.status = '52' then to_char(coalesce(lx.g_drop, lx.status_changed_at) at time zone 'Asia/Jerusalem', 'YYYY-MM-DD') end))
          from lx join names n using (sname) where lx.cday is not null),
    'M', (select jsonb_agg(jsonb_build_array(to_char(m.start_at at time zone 'Asia/Jerusalem', 'YYYY-MM-DD'), m.status, m.seller, m.coord))
          from public.fb_meet_facts m where m.start_at is not null)
  ) into res;
  return res;
end $$;
revoke all on function public.fb_analytics() from public, anon;
grant execute on function public.fb_analytics() to authenticated;

notify pgrst, 'reload schema';
commit;
