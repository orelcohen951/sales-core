-- Orel 2026-11-24: "תן למתאם אופציה פשוט לקבוע למי שהוא רוצה מהמוכרים\מתכננים" (and: "לשניר ולאוראל").
-- meet_book (0068) accepted only Mor (dana), Shon (michal) and Snir (yossi). Add Orel (orel), for both meeting types.
-- Only this one line of the function changes: it is edited in place, and the script stops if the line is not found.
do $$
declare d text;
  a constant text := $q$p_owner not in ('dana', 'michal', 'yossi')$q$;
  z constant text := $q$p_owner not in ('dana', 'michal', 'yossi', 'orel')$q$;
begin
  d := pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure);
  if position(z in d) > 0 then return; end if;   -- already done
  if position(a in d) = 0 then raise exception 'meet_book owner line not found'; end if;
  execute replace(d, a, z);
end $$;

-- check: should return true
select position($q$'yossi', 'orel')$q$ in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) > 0 as ok;
