-- 0125 (Orel 2026-11-25: "שיהיה אצלו הכל מהכל"): Mark's board, the remaining items of Orel's spec.
--   cma_list   Snir's CMA checklist (one item per line). The AI CMA checks every item. Managers + Snir edit it.
--   pinui      the pinui-binui / urban-renewal list from Shon or Snir's Excel: [{city, street, from, to, name, stage, note}].
--              Every property on a street in the list is flagged automatically. Managers + Snir upload it.
--   y2_props.loc   "lat,lng" taken from Mark's phone in field mode (a Google Maps link is built from it).
-- Only adds columns and replaces y2_cfg_set; nothing existing changes.
alter table public.y2_cfg add column if not exists cma_list text not null default '' check (length(cma_list) <= 3000);
alter table public.y2_cfg add column if not exists pinui jsonb not null default '[]' check (jsonb_typeof(pinui) = 'array');
alter table public.y2_cfg add column if not exists pinui_meta jsonb not null default '{}' check (jsonb_typeof(pinui_meta) = 'object');
alter table public.y2_props add column if not exists loc text check (loc is null or loc ~ '^-?[0-9]{1,3}\.[0-9]+,-?[0-9]{1,3}\.[0-9]+$');

-- y2_prop_save keeps working as before; loc is saved through this small helper (field mode)
create or replace function public.y2_prop_loc(p_id uuid, p_loc text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.y2_props set loc = nullif(btrim(coalesce(p_loc, '')), '') where id = p_id;
end $$;

-- targets, match days and joke lines: managers only (as before). Snir's CMA checklist and the pinui list: managers + Snir.
create or replace function public.y2_cfg_set(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare mgr boolean := private.is_manager();
begin
  if not (mgr or private.y2_can_share()) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not mgr and (p ? 'targets' or p ? 'jokes' or p ? 'match_days') then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p -> 'pinui') = 'array' and jsonb_array_length(p -> 'pinui') > 5000 then raise exception 'too_many' using errcode = '22023'; end if;
  update public.y2_cfg set
    match_days = coalesce(nullif(p ->> 'match_days', '')::int, match_days),
    targets = case when jsonb_typeof(p -> 'targets') = 'object' then p -> 'targets' else targets end,
    jokes = case when jsonb_typeof(p -> 'jokes') = 'array' then p -> 'jokes' else jokes end,
    cma_list = case when p ? 'cma_list' then left(coalesce(p ->> 'cma_list', ''), 3000) else cma_list end,
    pinui = case when jsonb_typeof(p -> 'pinui') = 'array' then p -> 'pinui' else pinui end,
    pinui_meta = case when jsonb_typeof(p -> 'pinui') = 'array'
      then jsonb_build_object('file', left(coalesce(p ->> 'pinui_file', ''), 200), 'n', jsonb_array_length(p -> 'pinui'), 'at', now(),
        'by', (select full_name from public.profiles where id = auth.uid()))
      else pinui_meta end,
    updated_at = now()
  where id = 1;
  insert into public.y2_log(kind, text, by_name)
  select 'cfg', case when jsonb_typeof(p -> 'pinui') = 'array' then 'רשימת פינוי בינוי עודכנה (' || jsonb_array_length(p -> 'pinui') || ' שורות)'
    when p ? 'cma_list' then 'הצ׳קליסט ל-CMA עודכן' else 'הגדרות מארק עודכנו' end, private.y2_who();
end $$;

revoke all on function public.y2_prop_loc(uuid, text) from public, anon;
grant execute on function public.y2_prop_loc(uuid, text) to authenticated;
revoke all on function public.y2_cfg_set(jsonb) from public, anon;
grant execute on function public.y2_cfg_set(jsonb) to authenticated;
