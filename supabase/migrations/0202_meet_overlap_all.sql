-- אוראל 2/12: "תעשה שאפשר לקבוע פגישות כפולות לכולם" -> פגישה על פגישה מותרת אצל כל אנשי הצוות (לא רק אור), בקביעה וגם בהזזה.
-- Orel 2026-12-02: overlapping (double) meetings allowed for every seller, not only Or (0114/0129/0140 had "<> 'or'").
-- meet_book and meet_move no longer refuse a time that overlaps the seller's calendar. Kept: login + 2FA, access to the client,
-- the client has no other meeting set, valid time, rate limit. The booking card still marks such a time "תפוס" and says what is there.
-- The client's own public booking page (book_page) is NOT changed: clients still see free times only.
do $$
declare d text;
  sb constant regprocedure := 'public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure;
  a1 constant text := $b$if p_owner <> 'or' and (exists$b$;
  z1 constant text := $b$if false /* 0202: double meetings allowed for all (Orel 2026-12-02) */ and (exists$b$;
  a2 constant text := $b$if own <> 'or' and (exists$b$;
  z2 constant text := $b$if false /* 0202: double meetings allowed for all (Orel 2026-12-02) */ and (exists$b$;
  r record;
begin
  d := pg_get_functiondef(sb);
  if position('0202: double meetings' in d) = 0 then
    if position(a1 in d) = 0 then raise exception '0202: meet_book busy check not found'; end if;
    execute replace(d, a1, z1);
  end if;
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'meet_move' loop
    d := pg_get_functiondef(r.sig);
    if position('0202: double meetings' in d) = 0 and position(a2 in d) > 0 then execute replace(d, a2, z2); end if;
  end loop;
end $$;

-- check: should return true, true
select position('0202: double meetings' in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0 as book_ok,
       (select bool_and(position('0202: double meetings' in pg_get_functiondef(p.oid)) > 0) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'meet_move') as move_ok;
