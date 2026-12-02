-- אוראל 25/11: "תעשה את זה רק אצל אור" -> פגישה על פגישה מותרת רק ביומן של אור. לכל השאר קביעה בשעה תפוסה נחסמת שוב (צמוד, 13:00 אחרי 11-13, עדיין מותר).
-- Orel 2026-11-25: overlapping meetings only for Or ('or'). Every other seller is refused a time that overlaps their calendar
-- (app_meets or Fireberry), with the end time exclusive (0111). Run after 0112.
-- ALSO the real reason booking for Or failed: app_meets.owner was still checked against dana/michal/yossi only (0083/0084 opened
-- meet_book to 'orel'/'or' but not the table), so every booking for Or or Orel failed on insert ('הפגישה לא נשמרה').
alter table public.app_meets drop constraint if exists app_meets_owner_check;
alter table public.app_meets add constraint app_meets_owner_check check (owner in ('dana', 'michal', 'yossi', 'orel', 'or'));

do $$
declare d text;
  sig constant regprocedure := 'public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure;
  a constant text := '  -- the seller may already have something then: allowed (Orel 2026-11-25, meeting on top of a meeting)';
  z constant text := $b$  -- the seller is free (back-to-back allowed). Only Or may get a meeting on top of another one (Orel 2026-11-25)
  if p_owner <> 'or' and (exists (select 1 from public.app_meets m where m.owner = p_owner and m.status = 'set'
              and m.start_at < en and m.end_at > st)
  or exists (select 1 from public.fb_meet_dash m
              where m.owner = p_owner and coalesce(m.status, '') <> '2' and coalesce(m.subject, '') !~* '^\s*cancell?ed'
                and m.start_at < en
                and coalesce(m.end_at, m.start_at + interval '1 hour') > st
                and coalesce(m.end_at, m.start_at + interval '1 hour') - m.start_at < interval '23 hours')) then
    raise exception 'busy' using errcode = '22023'; end if;$b$;
begin
  d := pg_get_functiondef(sig);
  if position('Only Or may get a meeting' in d) > 0 then return; end if;   -- already done
  if position(a in d) = 0 then raise exception 'meet_book: 0112 line not found (run 0112 first)'; end if;
  execute replace(d, a, z);
end $$;

-- check: should return true
select position('p_owner <> ''or'' and (exists' in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0
   and pg_get_constraintdef((select oid from pg_constraint where conname = 'app_meets_owner_check')) like '%''or''%' as ok;
