-- 0204 דשבורד לשון אחד לאחד כמו של מארק: שון עובר ללוח יד 2 בלבד (נכסים, לקוחות ומאצ'ים, יומן). בלי לידים ובלי מסכי תיאום.
-- Orel 2026-12-02: "תפתח לשון דשבורד אחד לאחד כמו של מארק שיהיה לו רק את זה".
-- New persona 'shon' with app role 'field' (same as Mark, 0100). Shon's login moves from 'omer' (coordinator) to 'shon'.
--   * The old 'omer' persona stays as it is (his past leads / meetings keep their owner). To undo: app_users back to ['omer'].
--   * y2 access, the 30-day פינוי בינוי reminder, alerts role and Google Calendar now go by the 'field' role, not by Mark's name,
--     so Mark and Shon get exactly the same board and alerts. Field users never read app_leads (team_viewer, 0162).
-- Fireberry is never read or written here. Nothing is sent to clients.
begin;

insert into public.app_personas(id, app_role, sees_finplan) values ('shon', 'field', false) on conflict (id) do nothing;

-- every field persona (Mark, Shon)
create or replace function private.field_personas() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(a.id order by a.id), '{}') from public.app_personas a where a.app_role = 'field'
$$;
revoke all on function private.field_personas() from public, anon;
grant execute on function private.field_personas() to authenticated;

create or replace function private.y2_can() returns boolean
language sql stable security definer set search_path to '' as $$
  select private.is_allowed() and (private.sees_all() or private.my_personas() && (array['yossi'] || private.field_personas()))
$$;

create or replace function private.gcal_can(u uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.profiles p where p.id = u and p.active
                 and p.app_users && (array['dana', 'michal', 'yossi', 'orel', 'or', 'shiran', 'omer', 'tohar', 'mark', 'shon'] || (select c.copy_to from public.gcal_cfg c where c.id = 1)))
$$;

create or replace function private.nf_prole(p text) returns text
language sql immutable set search_path to '' as $$
  select case when p in ('orel', 'or') then 'mgr' when p in ('shiran', 'omer', 'michal') then 'coord' when p = 'dana' then 'sales'
              when p = 'yossi' then 'planner' when p = 'tohar' then 'office' when p in ('mark', 'shon') then 'y2'
              when p = 'nona' then 'collect' else 'other' end
$$;

create or replace function private.mb_pname(p text) returns text
language sql immutable set search_path to '' as $$
  select case p when 'dana' then 'מור' when 'yossi' then 'שניר' when 'michal' then 'שון' when 'omer' then 'שון' when 'shon' then 'שון'
                when 'shiran' then 'תמרה' when 'orel' then 'אוראל' when 'or' then 'אור' when 'tohar' then 'טוהר'
                when 'mark' then 'מארק' else coalesce(p, '') end
$$;

create or replace function private.tm_name(p text) returns text
language sql immutable as $$
  select case p when 'shiran' then 'תמרה' when 'dana' then 'מור' when 'yossi' then 'שניר' when 'michal' then 'שון' when 'omer' then 'שון'
                when 'shon' then 'שון' when 'mark' then 'מארק' when 'orel' then 'אוראל' when 'or' then 'אור' when 'tohar' then 'טוהר' else p end $$;

create or replace function private.tm_personas() returns text[]
language sql immutable as $$ select array['shiran', 'dana', 'yossi', 'michal', 'mark', 'shon', 'orel', 'or', 'tohar'] $$;

-- the פינוי בינוי 30-day reminder goes to every field user (Mark + Shon)
create or replace function private.y2_pb_tick() returns integer
language plpgsql security definer set search_path to '' as $function$
declare r record; n int := 0; wk text := to_char(now() at time zone 'Asia/Jerusalem', 'IYYY-IW'); d date;
begin
  for r in select p.id, coalesce(p.title, p.street, 'נכס') t, p.spec #>> '{pb,updated}' u, p.created_at
             from public.y2_props p where p.kind = 'pb' and p.status not in ('signed', 'dropped') loop
    d := case when coalesce(r.u, '') ~ '^\d{4}-\d{2}-\d{2}$' then r.u::date else (r.created_at at time zone 'Asia/Jerusalem')::date end;
    if d <= (now() at time zone 'Asia/Jerusalem')::date - 30 then
      begin
        n := n + private.nf_send('y2', 'y2pb:' || r.id || ':' || wk, private.field_personas(), null, '🏗️ לעדכן מידע פינוי בינוי',
               r.t || ': המידע התכנוני עודכן לאחרונה ב-' || to_char(d, 'DD/MM/YYYY') || '. לבדוק סטטוס, אחוז חתימות וקישורים ולעדכן את התאריך', '/#y2props');
      exception when others then raise warning 'y2_pb_tick: %', sqlerrm; end;
    end if;
  end loop;
  if n > 0 then perform private.push_fire(); end if;
  return n;
end $function$;

-- Shon's login: from coordinator 'omer' to field 'shon' (role 'sales' like Mark's profile)
update public.profiles set app_users = array['shon'], role = 'sales'
 where lower(email) = 'shonmyside770@gmail.com';

commit;

-- check: shon | field, and Shon's profile
select a.id, a.app_role, p.email, p.app_users, p.role, p.active
  from public.app_personas a left join public.profiles p on p.app_users @> array[a.id]
 where a.id in ('shon', 'mark');
