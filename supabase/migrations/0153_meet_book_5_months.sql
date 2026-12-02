-- קביעה והזזה של פגישה עד 5 חודשים קדימה (במקום 60 יום)
-- Orel 2026-11-29: "ותן להם את האופציה לקבוע פגישה כל פעם מחדש גם 5 חודשים קדימה. ישר מהכרטיס לקוח".
-- meet_book (0068) and meet_move (0140) refused a start later than now + 60 days ('bad_time'). Now: now + 5 months + 2 days
-- (the card offers up to 5 months from today; the 2 days cover the last day's evening and time zones). Nothing else changes.
do $$
declare sig regprocedure; d text; a text := $a$st > now() + interval '60 days'$a$; z text := $a$st > now() + interval '5 months 2 days'$a$;
begin
  foreach sig in array array['public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure, 'public.meet_move(uuid,date,text,int,text,boolean)'::regprocedure] loop
    d := pg_get_functiondef(sig);
    if position(z in d) > 0 then continue; end if;   -- already done
    if position(a in d) = 0 then raise exception '0153: % has no 60 day limit to replace', sig; end if;
    execute replace(d, a, z);
  end loop;
end $$;

select position($q$interval '5 months 2 days'$q$ in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0 as book_ok,
       position($q$interval '5 months 2 days'$q$ in pg_get_functiondef('public.meet_move(uuid,date,text,int,text,boolean)'::regprocedure)) > 0 as move_ok;
