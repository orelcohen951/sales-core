-- סנכרון "אין מענה" מול Fireberry (Orel 2026-11-26: "לתמרה יש 14 באמ בפיירבי ואצלנו 12"): כשב-Fireberry עולה המונה
-- "אין מענה מס׳" אחרי הסטטוס שנקבע אצלנו, Fireberry חדש יותר ולכן המסך חוזר ל"אין מענה". Fireberry לא נכתב.
--
-- Why: a lead's Fireberry status stays 6 (חדש) while the coordinator logs more no-answer tries there (the counter goes
-- up). Our "latest change wins" rule (smart-status.js ssFbMoved) only looked at the status, so a status set here
-- (an answered call -> בוצעה שיחה ראשונית, a hand-picked פולואפ) stuck even after newer no-answers in Fireberry.
-- This keeps data.noAt = when Fireberry's counter last went UP (the client compares it with the time our status is
-- based on, data.ssEv or data.ssAt). Display only: no status, task, note or flow is written here.

-- 1) every sync: the counter went up -> stamp noAt with Fireberry's modified time (Israel time labelled Z, fb_ts).
--    A save from a browser that loaded the lead before the stamp never drops it (the newer one stays).
create or replace function private.app_leads_noat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n_new int; n_old int; stamp timestamptz; keep text;
begin
  if tg_op = 'UPDATE' then
    keep := old.data->>'noAt';
    if keep is not null and (new.data->>'noAt' is null or (new.data->>'noAt') < keep) then
      new.data := new.data || jsonb_build_object('noAt', keep);
    end if;
    n_new := case when coalesce(new.data->'fb'->>'noans', '') ~ '^\d{1,6}$' then (new.data->'fb'->>'noans')::int else 0 end;
    n_old := case when coalesce(old.data->'fb'->>'noans', '') ~ '^\d{1,6}$' then (old.data->'fb'->>'noans')::int else 0 end;
    if n_new > n_old then
      stamp := least(coalesce(private.fb_ts(new.data->'fb'->>'modifiedAt'), now()), now());
      new.data := new.data || jsonb_build_object('noAt', to_char(stamp at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    end if;
  end if;
  return new;
end $$;
revoke all on function private.app_leads_noat() from public, anon, authenticated;
drop trigger if exists app_leads_noat on public.app_leads;
create trigger app_leads_noat before update on public.app_leads for each row execute function private.app_leads_noat();

-- 2) one time: noAt from the change log (Fireberry counter increases since 16/11), only leads that are "אין מענה" in
--    Fireberry now (stage noanswer). ssEv for statuses set by the answered-call rule = the time of that call (the rule
--    may run hours after the call, when someone opens the card).
with na as (
  select lead, max(at) noat from public.fb_change_log
   where kind = 'noans' and to_v ~ '^\d{1,6}$'
     and (coalesce(nullif(from_v, ''), '0') !~ '^\d{1,6}$' or to_v::int > coalesce(nullif(from_v, ''), '0')::int)
   group by lead),
x as (
  select a.id, na.noat,
         (select n->>'x' from jsonb_array_elements(a.data->'notes') n
           where jsonb_typeof(n) = 'object' and n->>'x' like 'סטטוס:%' order by n->>'at' desc limit 1) ln
    from public.app_leads a join na on na.lead = a.id
   where a.data->>'stage' = 'noanswer')
update public.app_leads a
   set data = a.data || jsonb_build_object('noAt', to_char(x.noat at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
         || coalesce((select jsonb_build_object('ssEv', to_char(max(v.at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
                        from public.vc_calls v
                       where x.ln like '%שיחה נענתה%' and a.data->>'ss' in ('called', 'follow')
                         and v.lead_id = a.id and v.answered and v.duration > 0 and v.cdr_type not in (9) and v.direction in ('in', 'out')
                      having max(v.at) is not null), '{}'::jsonb)
  from x
 where x.id = a.id
returning a.id, a.data->>'name' as name, a.data->>'ss' as ss, a.data->>'noAt' as no_at, a.data->>'ssEv' as ss_ev;
