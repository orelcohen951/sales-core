-- 0169 תמרה יכולה לשנות כל לקוח (גם של מנהל המערכת ושל כל נציג): סטטוס, פגישות, משימות. לוחצים Run.
-- Orel 2026-11-30: "תפתח לתמרה גישה לשנות הכל במנהל מערכת, סטטוס, להזיז פגישה, לכולם, ואם היא שמה משימה על לקוח
--                   של מנהל מערכת שהיא תראה את המשימה והיא תהיה עלייה"
--
-- Who: private.edit_all_personas() = Tamara ('shiran'). To add someone later: change that one list.
-- What changes for her (nobody else changes):
--   1. private.can_see_lead() is true for every client. Every action that checks it (book a meeting, WhatsApp, call,
--      e-sign, delete request, change client manager, questionnaire, meeting brief...) now works on any client.
--      Her LISTS stay hers: the app_leads RLS policies are NOT changed, so she still loads only her own clients.
--   2. meet_move / meet_cancel / meet_guest: she may move, pass to another seller, cancel and invite on ANY meeting booked
--      in the system (before: only meetings she booked or owns). Patched IN PLACE from the live definitions.
--   3. public.lead_save_ext(id, set, del): saves her changes on a client card that is not hers (the card she opened from
--      the search or the calendar). Only the keys she changed are written (the rest of the client stays as the server has
--      it). All the usual guards still run: rep / coord cannot be changed this way (0165 owner lock; "מנהל לקוח" button =
--      lead_assign stays the way to hand a client over), and Orel gets the 0165 'leadedit' notification.
--   4. A task she adds there for herself ("למי" = לי) makes the client hers to see via data.tw (0110): it appears in her
--      tasks list and her calendar, like any task a teammate gives her.
-- Fireberry is never read or written here. Nothing is sent to clients.
begin;

-- ---------------------------------------------------------------- 1. who
create or replace function private.edit_all_personas() returns text[] language sql immutable set search_path = '' as $$
  select array['shiran']::text[]
$$;
create or replace function private.edits_all() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_allowed() and private.my_personas() && private.edit_all_personas(), false)
$$;
revoke all on function private.edit_all_personas(), private.edits_all() from public, anon;
grant execute on function private.edit_all_personas(), private.edits_all() to authenticated;

-- ---------------------------------------------------------------- 1b. can_see_lead: in place, one more "or"
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('private.can_see_lead(text,text,jsonb)'::regprocedure);
  if position('private.edits_all()' in d) > 0 then raise notice '0169: can_see_lead already patched'; return; end if;
  n := regexp_replace(d, '(private\.is_allowed\(\) and \(\s*private\.sees_all\(\))', '\1 or private.edits_all()');
  if n = d then raise exception '0169: can_see_lead gate not found'; end if;
  execute n;
end $$;

-- ---------------------------------------------------------------- 2. meetings: move / cancel / guest on any meeting
do $$
declare r record; d text; n text; k int;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname in ('meet_move', 'meet_cancel', 'meet_guest') loop
    d := pg_get_functiondef(r.oid);
    if position('private.edits_all()' in d) > 0 then continue; end if;   -- re-run
    -- "<x>.owner = any(private.my_personas()) or private.sees_all()" -> "... or private.edits_all()"
    -- (meet_move also has it in "peer := not (...)", so she is never limited to the calendar-peer sellers)
    n := regexp_replace(d, '([a-z]\.owner = any\(private\.my_personas\(\)\) or private\.sees_all\(\))', '\1 or private.edits_all()', 'g');
    k := (length(n) - length(d)) / length(' or private.edits_all()');
    if k < 1 then raise exception '0169: owner gate not found in public.%', r.proname; end if;
    if r.proname = 'meet_move' and k < 2 then raise exception '0169: meet_move peer gate not found'; end if;
    execute n;
  end loop;
end $$;

-- ---------------------------------------------------------------- 3. save a client that is not hers
-- p_set: the top-level keys she changed (new values). p_del: keys she removed. Never id / rep / coord / tw / asg / delreq.
create or replace function public.lead_save_ext(p_id text, p_set jsonb, p_del text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb := coalesce(p_set, '{}'::jsonb); dl text[] := coalesce(p_del, '{}'); keep text[] := array['id', 'rep', 'coord', 'tw', 'asg', 'delreq', 'fb', 'fbx'];
        out public.app_leads;
begin
  if not private.edits_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(s) <> 'object' then raise exception 'bad_set' using errcode = '22023'; end if;
  if length(s::text) > 900000 then raise exception 'too_big' using errcode = '22023'; end if;
  s := s - keep;
  dl := array(select k from unnest(dl) k where k is not null and k <> all(keep));
  update public.app_leads l set data = (l.data || s) - dl where l.id = p_id
  returning * into out;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', out.id, 'tw', coalesce(out.data -> 'tw', '[]'::jsonb), 'updated_at', out.updated_at);
end $$;
revoke all on function public.lead_save_ext(text, jsonb, text[]) from public, anon;
grant execute on function public.lead_save_ext(text, jsonb, text[]) to authenticated;

commit;
notify pgrst, 'reload schema';

-- check (all should be true)
select position('private.edits_all()' in pg_get_functiondef('private.can_see_lead(text,text,jsonb)'::regprocedure)) > 0 as can_see_ok,
       (select bool_and(position('private.edits_all()' in pg_get_functiondef(p.oid)) > 0) from pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.proname in ('meet_move', 'meet_cancel', 'meet_guest')) as meets_ok,
       exists (select 1 from pg_proc where proname = 'lead_save_ext') as save_ok,
       position('limited_role' in pg_get_functiondef('public.cal_team(date,date)'::regprocedure)) > 0 as keeps_0165;
