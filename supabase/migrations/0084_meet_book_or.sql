-- Orel 2026-11-24: "תוסיף לתמרה גם את אור" -> meet_book also books for Or Damari ('or'), after 0083 added Orel.
do $$
declare d text;
  a constant text := $q$p_owner not in ('dana', 'michal', 'yossi', 'orel')$q$;
  z constant text := $q$p_owner not in ('dana', 'michal', 'yossi', 'orel', 'or')$q$;
begin
  d := pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure);
  if position(z in d) > 0 then return; end if;   -- already done
  if position(a in d) = 0 then raise exception 'meet_book owner line not found (run 0083 first)'; end if;
  execute replace(d, a, z);
end $$;

-- check: should return true
select position($q$'orel', 'or')$q$ in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0 as ok;
