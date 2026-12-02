-- 0097 (Orel 2026-11-24, card "מספר נוסף לקבוצות"): a second, regular (not API) Bulldog number for WhatsApp groups.
-- The official WABA number cannot open groups or post in them (Bulldog), so when grp_phone is set, auto-wa opens the
-- support groups, adds Shoresh/Naomi, and posts the group videos through the device with that phone; private messages
-- keep going from the official number. wg_admin = 0058's version (sees_all) + grpPhone. Empty (default) = nothing changes. Only an admin sets it. Sends nothing by itself.
alter table public.wg_config add column if not exists grp_phone text;   -- private.vc_phone() form, null = one number

create or replace function public.wg_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.sees_all() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'admin', private.is_admin(),
    'cfg', (select jsonb_build_object('mode', c.mode, 'testPhone', coalesce('0' || c.test_phone, ''), 'delay', c.delay_min, 'addRep', c.add_rep,
                    'team', c.team, 'base', c.base, 'y2', c.y2, 'projects', c.projects, 'gname', c.gname, 'gdesc', c.gdesc,
                    'welcome', c.welcome, 'welcome2', c.welcome2, 'modeAt', c.mode_at,
                    'grpPhone', coalesce('0' || c.grp_phone, ''),
                    'modeBy', (select p.full_name from public.profiles p where p.id = c.mode_by)) from public.wg_config c where c.id = 1),
    'list', coalesce((select jsonb_agg(jsonb_build_object('lead', g.lead_id, 'name', g.name, 'status', g.status, 'mode', g.mode, 'via', g.via,
                    'track', g.track, 'project', g.project, 'members', g.members, 'invite', g.invite, 'failed', g.added,
                    'note', g.note, 'at', g.created_at, 'done', g.done_at) order by g.created_at desc)
                     from (select * from public.wa_groups order by created_at desc limit 60) g), '[]')
  ) into res;
  return res;
end $$;
revoke all on function public.wg_admin() from public, anon;
grant execute on function public.wg_admin() to authenticated;

create or replace function public.wg_set_grp_phone(p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  ph := nullif(private.vc_phone(coalesce(p_phone, '')), '');
  if coalesce(btrim(p_phone), '') <> '' and ph is null then raise exception 'bad_phone' using errcode = '22023'; end if;
  update public.wg_config set grp_phone = ph, updated_at = now(), updated_by = auth.uid() where id = 1;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'update', 'wg_config', '1', jsonb_build_object('keys', jsonb_build_array('grp_phone')));
  return jsonb_build_object('grpPhone', coalesce('0' || ph, ''));
end $$;
revoke all on function public.wg_set_grp_phone(text) from public, anon;
grant execute on function public.wg_set_grp_phone(text) to authenticated;
