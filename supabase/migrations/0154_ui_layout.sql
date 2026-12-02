-- התאמת תצוגה אישית: כל משתמש שומר לעצמו סדר והסתרה של חלקים, אריחים ועמודות במסכים שלו (לא נוגע בלקוחות)
-- Orel 2026-11-29. user_ui (0142) keeps one small row of screen settings per user; my_ui_set accepted only 'cal_tasks'.
-- Adds the key 'layout': a JSON object { "<screen>[><box>]": { "hide": [keys], "order": [keys] } } written by ly.js.
-- Own row only (auth.uid()), same as before. Size-capped so a broken client cannot grow the row without limit.
create or replace function public.my_ui_set(p_key text, p_val jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key is null or p_val is null
     or not ((p_key = 'cal_tasks' and jsonb_typeof(p_val) = 'boolean')
          or (p_key = 'layout' and jsonb_typeof(p_val) = 'object' and length(p_val::text) <= 20000)) then
    raise exception 'bad_pref' using errcode = '22023'; end if;
  insert into public.user_ui as u(user_id, prefs) values (auth.uid(), jsonb_build_object(p_key, p_val))
  on conflict (user_id) do update set prefs = u.prefs || jsonb_build_object(p_key, p_val), at = now()
  returning prefs into r;
  return r;
end $$;
revoke all on function public.my_ui_set(text, jsonb) from public, anon;
grant execute on function public.my_ui_set(text, jsonb) to authenticated;
