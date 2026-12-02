-- 0060 (Orel 2026-11-22): "תן לתמרה ולשון גישה מלאה ליומנים, שידעו מתי יש למוכרים פגישות ואז ידעו לקבוע בשעה אחרת.
-- ותמשוך הכל מפיירברי שיהיה 100%".
-- Every Fireberry appointment (object 6, all types, also ones not on a client) already lands in fb_meet_dash (the full
-- mirror, 5-minute sync). It now also keeps who holds it (owner), who booked it (coordinator), when it ends and its subject,
-- so the calendar can show every person's real busy time exactly as Fireberry's own availability view does.
-- cal_team(): every allowed user (coordinators too) sees everyone's appointments in a date range, for booking.
-- The client's name / subject is shown only when that user may see the client anyway (can_see_lead); otherwise the slot
-- shows as busy with its type. Coordinators' access to leads themselves is unchanged.
begin;

alter table public.fb_meet_dash add column if not exists owner text, add column if not exists coord text,
  add column if not exists end_at timestamptz, add column if not exists subject text;
create index if not exists fb_meet_dash_owner_start on public.fb_meet_dash(owner, start_at);

create or replace function public.fb_apply_mdash(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    if coalesce(r->>'id', '') !~ '^[A-Za-z0-9-]{1,64}$' then continue; end if;
    insert into public.fb_meet_dash as t(fb_id, atype, status, start_at, created_at, modified_at, lead, otc, owner, coord, end_at, subject)
    values (lower(r->>'id'), nullif(left(r->>'type', 10), ''), nullif(left(r->>'status', 10), ''), private.fb_ts(r->>'start'),
            private.fb_ts(r->>'created'), private.fb_ts(r->>'modified'),
            case when r->>'lead' ~ '^FB-[A-Za-z0-9-]{1,64}$' then r->>'lead' end, nullif(left(r->>'otc', 10), ''),
            nullif(left(r->>'owner', 80), ''), nullif(left(r->>'coord', 80), ''), private.fb_ts(r->>'end'), nullif(left(r->>'subject', 160), ''))
    on conflict (fb_id) do update set atype = excluded.atype, status = excluded.status, start_at = excluded.start_at, created_at = excluded.created_at,
      modified_at = excluded.modified_at, lead = excluded.lead, otc = excluded.otc,
      -- rows from an older sync run (without these keys) keep what is stored
      owner = case when r ? 'owner' then excluded.owner else t.owner end, coord = case when r ? 'coord' then excluded.coord else t.coord end,
      end_at = case when r ? 'end' then excluded.end_at else t.end_at end, subject = case when r ? 'subject' then excluded.subject else t.subject end,
      synced_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fb_apply_mdash(jsonb) from public, anon, authenticated;
grant execute on function public.fb_apply_mdash(jsonb) to service_role;

-- rows: [id, start, end, owner, coord, type, status, lead (or null), name / subject (or null)]
create or replace function public.cal_team(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz; b timestamptz;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then raise exception 'range'; end if;
  a := p_from::timestamp at time zone 'Asia/Jerusalem';
  b := (p_to + 1)::timestamp at time zone 'Asia/Jerusalem';
  return coalesce((select jsonb_agg(jsonb_build_array(m.fb_id, m.start_at, m.end_at, m.owner, m.coord, m.atype, m.status,
           case when ok then m.lead end,
           case when ok then coalesce(nullif(l.data->>'name', ''), m.subject) end) order by m.start_at)
    from public.fb_meet_dash m
    left join public.app_leads l on l.id = m.lead
    cross join lateral (select case when m.lead is null then private.sees_all()
                                    else coalesce(private.can_see_lead(l.rep, l.coord, l.data), false) end as ok) v
    where m.start_at >= a and m.start_at < b and m.owner is not null), '[]'::jsonb);
end $$;
revoke all on function public.cal_team(date, date) from public, anon;
grant execute on function public.cal_team(date, date) to authenticated;

commit;
