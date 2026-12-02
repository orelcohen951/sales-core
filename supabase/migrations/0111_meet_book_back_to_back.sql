-- אוראל 25/11: פגישה 11:00-13:00 -> אפשר לקבוע את הבאה ב-13:00 (גם בחצאי שעות). מבטל את 15 הדקות רווח בין פגישות.
-- Orel 2026-11-25: back-to-back meetings. The end time is exclusive: a meeting 11:00-13:00 lets the next one start at 13:00.
-- meet_book's free check drops the 15-minute gap on both sides (app_meets and Fireberry appointments). Real overlaps are still refused.
do $$
declare d text; n int;
  sig constant regprocedure := 'public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure;
begin
  d := pg_get_functiondef(sig);
  if position('interval ''15 minutes''' in d) = 0 then return; end if;   -- already done
  n := (length(d) - length(replace(d, 'en + interval ''15 minutes''', ''))) / length('en + interval ''15 minutes''');
  if n <> 2 then raise exception 'meet_book: expected 2 end-gap lines, found %', n; end if;
  d := replace(d, 'en + interval ''15 minutes''', 'en');
  d := replace(d, 'st - interval ''15 minutes''', 'st');
  if position('interval ''15 minutes''' in d) > 0 then raise exception 'meet_book: a 15 minute gap is left'; end if;
  execute d;
end $$;

-- check: should return true
select position('interval ''15 minutes''' in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) = 0 as ok;
