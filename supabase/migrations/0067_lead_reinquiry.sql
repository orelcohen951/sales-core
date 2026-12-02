-- 0067 (Orel 2026-11-22: "תבדוק למה הליד הזה לא נכנס למערכת ותתקן את הבאג"): returning leads.
-- When someone who is already in Fireberry fills a form again, Fireberry does NOT open a new record: it keeps the old
-- account (created e.g. in 2024) and only adds notes ("מקור הגעה- <name>", "לוג פנייה חדשה", "תקציב:..."). The sync
-- brought those notes, but "לידים חדשים" sorts by "נוצר בתאריך", so a lead who came back today was hidden among 2024 leads.
-- Fix: every lead keeps data.inqAt = the time of its latest inquiry note from Fireberry (Israel time labelled Z, like
-- fb.createdAt). The screen shows a lead on the day of its last inquiry when that is more than an hour after creation.
-- Read-only towards Fireberry, nothing is written there. inqAt only moves forward and survives app saves.
begin;

create or replace function private.lead_inq_at(p_notes jsonb) returns text
language sql immutable set search_path = '' as $$
  select max(n->>'at') from jsonb_array_elements(case when jsonb_typeof(p_notes) = 'array' then p_notes else '[]'::jsonb end) n
   where jsonb_typeof(n) = 'object' and n->>'ch' = 'fb' and coalesce(n->>'at', '') ~ '^\d{4}-\d\d-\d\dT'
     and coalesce(n->>'x', '') ~ '^[^:]*: (מקור הגעה-|לוג פנייה חדשה|תקציב:)'
$$;

create or replace function private.app_leads_inq() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a text; b text; c text;
begin
  if jsonb_typeof(new.data) <> 'object' then return new; end if;
  a := case when tg_op = 'UPDATE' and jsonb_typeof(old.data) = 'object' then old.data->>'inqAt' end;
  b := new.data->>'inqAt';
  -- notes changed (Fireberry sync) -> look again; otherwise keep what we had (app saves may carry stripped notes)
  if tg_op = 'INSERT' then c := private.lead_inq_at(new.data->'notes');
  elsif (new.data->'notes') is distinct from (old.data->'notes') then c := private.lead_inq_at(new.data->'notes'); end if;
  c := greatest(a, b, c);
  if c is not null and c is distinct from b then new.data := new.data || jsonb_build_object('inqAt', c); end if;
  return new;
end $$;

-- runs right after app_leads_keep_notes (triggers fire by name), so the notes it merged back are already there
drop trigger if exists app_leads_keep_notes_inq on public.app_leads;
create trigger app_leads_keep_notes_inq before insert or update on public.app_leads
  for each row execute function private.app_leads_inq();

revoke all on function private.lead_inq_at(jsonb) from public, anon, authenticated;
revoke all on function private.app_leads_inq() from public, anon, authenticated;

commit;

-- one-time backfill, only returning leads that inquired again from 1/11/2026 (the screen starts at 15/11); every other lead
-- gets inqAt by itself the next time Fireberry adds a note to it:
-- update public.app_leads set data = data || jsonb_build_object('inqAt', private.lead_inq_at(data->'notes'))
--  where id like 'FB-%' and private.lead_inq_at(data->'notes') >= '2026-11-01'
--    and private.lead_inq_at(data->'notes')::timestamptz > (data->'fb'->>'createdAt')::timestamptz + interval '1 hour'
--    and (data->>'inqAt') is distinct from private.lead_inq_at(data->'notes');
