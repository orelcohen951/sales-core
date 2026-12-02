-- אוראל 25/11: "צריך לעשות שאפשר לקבוע פגישה על פגישה" -> קביעת פגישה לא נחסמת כשלמוכר כבר יש משהו ביומן באותה שעה.
-- Orel 2026-11-25: a meeting may be booked on top of another one. meet_book no longer refuses a time that overlaps the seller's
-- calendar (app_meets or Fireberry). Kept: login + 2FA, the user sees the client, the client has no meeting set, valid time, rate limit.
do $$
declare d text; i int; j int;
  sig constant regprocedure := 'public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure;
  head constant text := '  -- the seller is free';
  tail constant text := 'raise exception ''busy'' using errcode = ''22023''; end if;';
begin
  d := pg_get_functiondef(sig);
  if position(tail in d) = 0 then return; end if;   -- already done
  i := position(head in d);
  j := position(tail in d);
  if i = 0 or j < i or j - i > 1500 then raise exception 'meet_book: seller-free block not found (i=%, j=%)', i, j; end if;
  d := left(d, i - 1) || '  -- the seller may already have something then: allowed (Orel 2026-11-25, meeting on top of a meeting)' || substr(d, j + length(tail));
  execute d;
end $$;

-- check: should return true
select position('raise exception ''busy''' in pg_get_functiondef('public.meet_book(text,text,text,date,text,int,boolean)'::regprocedure)) = 0 as ok;
