-- Orel 2026-11-15: closed end-columns in the app, and honest dates for imported leads.
--   * Fireberry 10 לא רלוונטי -> lost ("לא רלוונטי"); when the client already came to a meeting (תאריך הגיע לפגישה) -> lostmeet.
--     50 ליד לא תקין -> invalid. 52 נפל מליווי -> lostmeet ("לא רלוונטי אחרי פגישה"). They were dropped before;
--     54 רוצה לשתף פעולה -> contact. Every account is imported now (Orel: all 11,924 matter); the next accounts pass brings them in.
--   * Imported leads got "first call today" as next step, frozen at the import moment. That made every meeting-stage lead
--     without a meeting record count as "a meeting today". Fix (only rows that were never stamped, i.e. untouched imports):
--     new / no answer / follow-up -> open call task dated when Fireberry got the lead; all other stages -> no invented task.
--     _ts marks when the relative counters were true; the app ages them from there.
begin;

create or replace function public.admin_fb_config(p_enabled boolean, p_first_run_max int, p_fields jsonb,
                                                  p_stage_map jsonb, p_source_map jsonb, p_user_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text;
begin
  if not private.is_admin() then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_fields) <> 'object' or jsonb_typeof(p_stage_map) <> 'object'
     or jsonb_typeof(p_source_map) <> 'object' or jsonb_typeof(p_user_map) <> 'object' then raise exception 'bad config'; end if;
  for k, v in select * from jsonb_each_text(p_fields) loop
    if k not in ('name','phone','email','status','source','owner','rep','coord','created','modified') or v !~ '^[A-Za-z0-9_]{1,64}$' then raise exception 'bad field %', k; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_stage_map) loop
    if v not in ('new','noanswer','follow','contact','qualify','meeting','proposal','won','lost','invalid','lostmeet') then raise exception 'bad stage %', v; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_source_map) loop
    if v not in ('fb','google','ig','ref','web','webinar') then raise exception 'bad source %', v; end if;
  end loop;
  for k, v in select * from jsonb_each_text(p_user_map) loop
    if not private.is_persona(v) then raise exception 'unknown persona %', v; end if;
  end loop;
  update public.fb_sync_config set enabled = p_enabled, first_run_max = coalesce(p_first_run_max, first_run_max),
    fields = p_fields, stage_map = p_stage_map, source_map = p_source_map, user_map = p_user_map,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
end $$;
revoke all on function public.admin_fb_config(boolean, int, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_fb_config(boolean, int, jsonb, jsonb, jsonb, jsonb) to authenticated;

update public.fb_sync_config set stage_map = stage_map || '{"10":"lost","50":"invalid","52":"lostmeet","54":"contact"}' where id = 1;

create table if not exists backup.app_leads_next_20261116(at timestamptz not null default now(), id text, data jsonb);
insert into backup.app_leads_next_20261116(id, data)
  select id, data from public.app_leads where id like 'FB-%' and data->'_ts' is null;
revoke all on backup.app_leads_next_20261116 from public, anon, authenticated;

update public.app_leads l set data = l.data || jsonb_build_object(
    'next', case when l.data->>'stage' in ('new', 'noanswer', 'follow')
      then jsonb_build_object('d', -coalesce(floor(extract(epoch from now() - private.fb_ts(l.data->'fb'->>'createdAt')) / 86400), 0)::int, 'type', 'call',
             'text', case when l.data->>'stage' = 'new' then 'שיחה ראשונה לליד שנכנס מ-Fireberry' else 'ניסיון נוסף + וואטסאפ' end)
      else jsonb_build_object('d', -coalesce(floor(extract(epoch from now() - private.fb_ts(l.data->'fb'->>'modifiedAt')) / 86400), 0)::int, 'type', 'call',
             'text', 'אין צעד הבא בפיירברי') end,
    'done', l.data->>'stage' not in ('new', 'noanswer', 'follow'),
    'created', coalesce(floor(extract(epoch from now() - private.fb_ts(l.data->'fb'->>'createdAt')) / 86400), 0)::int,
    'touch', coalesce(floor(extract(epoch from now() - private.fb_ts(l.data->'fb'->>'modifiedAt')) / 3600), 0)::int,
    '_ts', (extract(epoch from now()) * 1000)::bigint)
where l.id like 'FB-%' and l.data->'_ts' is null
  and l.data->'next'->>'text' = 'שיחה ראשונה לליד שנכנס מ-Fireberry';   -- untouched imports only (team never changed the next step)

notify pgrst, 'reload schema';
commit;
