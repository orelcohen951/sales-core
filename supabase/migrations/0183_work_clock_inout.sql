-- 0183 שעון נוכחות: כניסה / יציאה (כמה פעמים ביום) במקום דיווח בסוף היום. רק נוסח התזכורת והסיכום.
-- Orel 2026-12-01: "שזה יהיה כניסה \ יציאה + כמה שעות בסהכ שיוכלו לרשום תמיד כניסה ואז יציאה אם יוצאים באמצע".
-- The clock-in / clock-out RPCs already exist (0170 work_start / work_stop; several sessions a day are allowed,
-- one open at a time). 0178 work_report / work_unreport stay for a forgotten exit or a manual entry.
-- Here only private.wk_tick gets the new wording (reminder: "לא נלחצה יציאה"); logic unchanged from 0178.
begin;

create or replace function private.wk_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare il timestamp := now() at time zone 'Asia/Jerusalem'; r record; n int := 0; m0 date; mname text; body text; opn int;
begin
  for r in select w.* from public.work_shifts w
            where w.end_at is null and w.reminded_at is null
              and (now() - w.start_at >= interval '11 hours' or extract(hour from il) >= 21 or private.wk_day(w.start_at) < il::date)
  loop
    begin
      n := n + private.nf_send('hours', 'wkrem:' || r.id, array[r.persona], null, '🕒 לא נלחצה יציאה',
             'נכנסת ב־' || to_char(r.start_at at time zone 'Asia/Jerusalem', 'HH24:MI') || '. אם סיימת, לחצי "יציאה" (או כתבי מתי יצאת)', '/#mydash');
    exception when others then raise warning 'wk_tick remind: %', sqlerrm; end;
    update public.work_shifts set reminded_at = now() where id = r.id;
  end loop;

  if extract(day from il) = 1 and extract(hour from il) >= 8 then
    m0 := (date_trunc('month', il) - interval '1 month')::date;
    mname := (array['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'])[extract(month from m0)::int];
    select string_agg(private.wk_pname(pp.p) || ' ' || private.wk_hm(coalesce(t.tm, 0)) || ' ש׳ (' || coalesce(t.dn, 0) || ' ימים)', ' · ' order by pp.o),
           sum(coalesce(t.op, 0))
      into body, opn
      from unnest(private.wk_who()) with ordinality pp(p, o)
      left join lateral (select sum(private.wk_min(w.start_at, w.end_at))::int tm,
                                count(distinct private.wk_day(w.start_at)) filter (where w.end_at is not null)::int dn,
                                count(*) filter (where w.end_at is null)::int op
                           from public.work_shifts w
                          where w.persona = pp.p and private.wk_day(w.start_at) >= m0 and private.wk_day(w.start_at) < (m0 + interval '1 month')::date) t on true;
    if opn > 0 then body := body || ' · ' || opn || ' כניסות בלי יציאה לתיקון'; end if;
    begin
      n := n + private.nf_send('hours', 'wksum:' || to_char(m0, 'YYYY-MM'), array['orel', 'nona'], null,
             '🕒 סיכום שעות עבודה ' || mname || ' ' || extract(year from m0), body, '/#hours');
    exception when others then raise warning 'wk_tick summary: %', sqlerrm; end;
  end if;
  if n > 0 then perform private.push_fire(); end if;
  return n;
end $$;

notify pgrst, 'reload schema';
commit;

-- check (should be true)
select prosrc like '%לא נלחצה יציאה%' tick_text from pg_proc where oid = 'private.wk_tick()'::regprocedure;
