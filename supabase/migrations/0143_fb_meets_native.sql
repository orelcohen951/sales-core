-- 0143: הפגישות העתידיות שנקבעו בפיירברי הופכות לפגישות של המערכת, כדי שאפשר יהיה להזיז ולבטל אותן כאן. לוחצים Run.
-- 26/11 (final move off Fireberry): a meeting set in Fireberry could not be moved here ("שינוי מועד" works only on
-- meetings booked in the system, app_meets / meet_move 0140). Every future Fireberry client meeting (status 3, types
-- 301/307) becomes an app_meets row, exactly like a meeting booked in the system:
--   * private.fb_meet_native links the Fireberry meeting to the new row, so it is converted once only
--   * the calendar, booking and moving read Fireberry through private.fb_meet_dash_open, which leaves the converted
--     meetings out: each meeting shows ONCE and is never "busy" against itself when moved
--   * the counts (meet_dash_all / meet_facts_all) keep counting the Fireberry row as before and leave the new row out,
--     so a meeting is counted once, with its original booking date and coordinator, also after it is moved
--   * created_by = the coordinator who set it in Fireberry (so she can move it), otherwise Orel
--   * client WhatsApp (flow mbook): NO message now (the "details" / "planning meeting" message is skipped).
--     The day-before reminder stays only if skip_steps below does not hold 3.
--   * the client card (data.meet) gets the system meeting id, so "שינוי מועד" and "ביטול" appear on it
-- Fireberry is not written. Patches of cal_team / meet_book / meet_move are made IN PLACE from the live definitions.
begin;

create table if not exists private.fb_meet_native(
  fb_id   text primary key,          -- lower-case Fireberry activityid
  meet_id uuid not null unique,      -- app_meets.id
  at      timestamptz not null default now()
);
revoke all on private.fb_meet_native from public, anon, authenticated;

create or replace view private.fb_meet_dash_open as
  select d.* from public.fb_meet_dash d
   where not exists (select 1 from private.fb_meet_native n where n.fb_id = lower(d.fb_id));
revoke all on private.fb_meet_dash_open from public, anon, authenticated;

-- calendar / booking / moving: Fireberry rows without the converted ones
do $$
declare fn text; def text;
begin
  foreach fn in array array['public.cal_team(date,date)',
                            'public.meet_book(text,text,text,date,text,integer,boolean)',
                            'public.meet_move(uuid,date,text,integer,text,boolean)'] loop
    def := pg_get_functiondef(fn::regprocedure);
    if position('public.fb_meet_dash' in def) = 0 then raise notice '% already patched', fn; continue; end if;
    execute replace(def, 'public.fb_meet_dash', 'private.fb_meet_dash_open');
  end loop;
end $$;

-- counts: a converted meeting is counted by its Fireberry row only
create or replace view private.meet_facts_all as
  select f.fb_id, f.lead, f.start_at, f.status, f.mst, f.seller, f.coord, f.conf, f.first_seen, f.synced_at, f.created_at, f.created_by,
         f.modified_at, f.reason_nobuy, f.reason_cancel, f.follow_at, false as from_app
    from public.fb_meet_facts f
  union all
  select 'app-' || a.id::text, a.lead_id, a.start_at, case when a.status = 'cancel' then '2' else '3' end, null::text, a.owner, a.coord, null::text,
         a.created_at, null::timestamptz, a.created_at, a.coord, coalesce(a.cancelled_at, a.created_at), null::text, null::text, null::timestamptz, true
    from public.app_meets a
   where not exists (select 1 from public.fb_meet_facts f where f.lead = a.lead_id
                       and f.start_at > a.start_at - interval '1 hour' and f.start_at < a.start_at + interval '1 hour')
     and not exists (select 1 from private.fb_meet_native n where n.meet_id = a.id);

create or replace view private.meet_dash_all as
  select d.fb_id, d.atype, d.status, d.start_at, d.created_at, d.modified_at, d.lead, d.otc, d.synced_at, d.owner, d.coord, d.end_at, d.subject,
         false as from_app
    from public.fb_meet_dash d
  union all
  select 'app-' || a.id::text, a.atype, case when a.status = 'cancel' then '2' else '3' end, a.start_at, a.created_at, coalesce(a.cancelled_at, a.created_at),
         a.lead_id, null::text, null::timestamptz, a.owner, a.coord, a.end_at, a.subject, true
    from public.app_meets a
   where not exists (select 1 from public.fb_meet_dash d where (d.lead = a.lead_id or (d.lead is null and d.owner = a.owner))
                       and d.start_at > a.start_at - interval '1 hour' and d.start_at < a.start_at + interval '1 hour')
     and not exists (select 1 from private.fb_meet_native n where n.meet_id = a.id);
revoke all on private.meet_facts_all, private.meet_dash_all from public, anon, authenticated;

-- the conversion
do $$
declare
  skip_steps constant int[] := array[1, 2];      -- mbook steps NOT sent: 1 details (אפיון), 2 planning (תכנון). Add 3 = no reminder either
  orel constant uuid := 'b3268bf6-6f47-49c6-97e9-a324f8238e81';
  d record; mid uuid; n int := 0;
begin
  for d in
    select lower(f.fb_id) fid, f.atype, f.start_at, f.end_at, f.owner, f.coord, f.lead, f.subject
      from public.fb_meet_dash f join public.app_leads l on l.id = f.lead
     where f.status = '3' and f.atype in ('301', '307') and f.owner in ('dana', 'michal', 'yossi', 'orel', 'or')
       and f.start_at > now() + interval '30 minutes' and f.end_at > f.start_at
       and coalesce(f.subject, '') !~* '^\s*cancell?ed'
       and not exists (select 1 from private.fb_meet_native x where x.fb_id = lower(f.fb_id))
       and not exists (select 1 from public.app_meets a where a.lead_id = f.lead and a.status = 'set' and a.end_at > now())
     order by f.start_at
  loop
    insert into public.app_meets(lead_id, atype, owner, coord, start_at, end_at, zoom, subject, created_by)
    values (d.lead, d.atype, d.owner, d.coord, d.start_at, d.end_at, false, d.subject,
            coalesce((select p.id from public.profiles p where p.active and d.coord = any(p.app_users) order by p.created_at limit 1), orel))
    returning id into mid;
    insert into private.fb_meet_native(fb_id, meet_id) values (d.fid, mid);
    -- the meeting is not new for the client: skip the "details" message (the trigger just queued it)
    update public.auto_queue q set status = 'skipped', note = 'הועבר מפיירברי: הלקוח כבר יודע על הפגישה', done_at = now()
      from public.auto_runs r
     where q.run_id = r.id and r.flow = 'mbook' and r.ctx->>'key' = 'm:' || mid and q.status in ('wait', 'shadow') and q.n = any(skip_steps);
    -- the client card: the meeting is now the system's (שינוי מועד / ביטול)
    update public.app_leads l
       set data = jsonb_set(l.data, '{meet}', l.data->'meet' || jsonb_build_object('fbId', 'm:' || mid, 'mId', mid, 'fbOrig', d.fid))
     where l.id = d.lead and jsonb_typeof(l.data->'meet') = 'object' and lower(coalesce(l.data->'meet'->>'fbId', '')) = d.fid;
    n := n + 1;
  end loop;
  raise notice 'converted %', n;
end $$;

-- check
select jsonb_build_object(
  'converted', (select jsonb_agg(jsonb_build_object('client', l.data->>'name', 'at', to_char(m.start_at at time zone 'Asia/Jerusalem', 'DD/MM HH24:MI'),
                  'with', m.owner, 'card', l.data->'meet'->>'mId' = m.id::text,
                  'wa_waiting', (select jsonb_agg(q.n) from public.auto_queue q join public.auto_runs r on r.id = q.run_id
                                  where r.flow = 'mbook' and r.ctx->>'key' = 'm:' || m.id and q.status = 'wait'))
                  order by m.start_at)
                  from private.fb_meet_native x join public.app_meets m on m.id = x.meet_id join public.app_leads l on l.id = m.lead_id),
  'patched', not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
               where s.nspname = 'public' and p.proname in ('cal_team', 'meet_book', 'meet_move')
                 and pg_get_functiondef(p.oid) like '%public.fb_meet_dash%')) as result;

notify pgrst, 'reload schema';
commit;
