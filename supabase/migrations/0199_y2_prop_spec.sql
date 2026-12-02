-- 0199 מארק: שדות חובה לכל נכס יד 2 (מצב נכס, סרטון דירה, תמונות/סרטונים, טאבו, ארנונה, שיפוץ צפוי) + פינוי בינוי + דירה מחולקת
-- Orel 2026-12-02: every property Mark enters gets the full spec; "חובה" fields are enforced.
--   y2_props.spec (jsonb): cond / cond_note / reno{desc,cost} / arnona / arnona_per / tabu_date
--                          pb{compound, plan, plan_note, signed, dev, devs[{name,phone}], tenants[{name,phone}], add{sqm,balcony,parking,storage}, updated, links[]}
--                          div{units, r1, r2, r3, mgr_cost, mgr_note, rent_after}
--   Files stay in y2_docs / bucket y2-docs. The file name prefix is the "slot": media_ video_ tabu_ arn_ pbk_ mgr_ u1v_ u2v_ u3v_.
--   An untagged image / video (field mode photos, the docs tab) counts as "תמונות / סרטונים".
-- Enforcement (server): a property with a missing required item cannot move from new/docs to ready or later, and cannot be
-- sent / toured / negotiated with a client. The app shows the same list in red and blocks saving the details without the
-- required fields. Videos: the bucket now takes video files (mp4 / mov / webm / 3gp) up to 500MB.
begin;

alter table public.y2_props add column if not exists spec jsonb not null default '{}';
alter table public.y2_props drop constraint if exists y2_props_spec_chk;
alter table public.y2_props add constraint y2_props_spec_chk check (jsonb_typeof(spec) = 'object' and pg_column_size(spec) < 60000);

-- videos + iPhone heif in the property bucket
update storage.buckets set file_size_limit = 524288000,
  allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/plain', 'text/csv',
    'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'video/x-m4v']
where id = 'y2-docs';

-- the list of what is still missing (Hebrew labels, same order as the screen). kind/spec are passed so a BEFORE trigger can check the new row.
create or replace function private.y2_missing(p_id uuid, p_kind text, p_spec jsonb) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := coalesce(p_spec, '{}'::jsonb); sl text[]; media boolean; o text[] := '{}'; n int; i int; r text;
begin
  select coalesce(array_agg(distinct substring(split_part(d.path, '/', 2) from '^([a-z0-9]+)_')) filter (where split_part(d.path, '/', 2) ~ '^[a-z0-9]+_'), '{}'),
         coalesce(bool_or(split_part(d.path, '/', 2) ~ '^media_' or (split_part(d.path, '/', 2) !~ '^[a-z0-9]+_' and coalesce(d.mime, '') ~ '^(image|video)/')), false)
    into sl, media from public.y2_docs d where d.prop_id = p_id;
  if not media then o := array_append(o, 'תמונות / סרטונים של הנכס'::text); end if;
  if not ('video' = any(sl)) then o := array_append(o, 'סרטון דירה'::text); end if;
  if coalesce(btrim(s ->> 'cond'), '') = '' then o := array_append(o, 'מצב הנכס'::text); end if;
  if p_kind = 'pb' then
    if coalesce(btrim(s #>> '{pb,compound}'), '') = '' then o := array_append(o, 'מתחם פינוי בינוי'::text); end if;
    if coalesce(btrim(s #>> '{pb,plan}'), '') = '' then o := array_append(o, 'סטטוס תכנוני'::text); end if;
  elsif p_kind = 'div' then
    n := case s #>> '{div,units}' when '2' then 2 when '3' then 3 else 0 end;
    if n = 0 then o := array_append(o, 'כמה יחידות (2 או 3)'::text); n := 2; end if;
    for i in 1..n loop
      r := btrim(coalesce(s #>> array['div', 'r' || i], ''));
      if r !~ '^[0-9]+(\.[0-9]+)?$' or r::numeric <= 0 then o := array_append(o, 'שכירות יחידה ' || i); end if;
      if not (('u' || i || 'v') = any(sl)) then o := array_append(o, 'סרטון יחידה ' || i); end if;
    end loop;
  end if;
  return o;
end $$;
revoke all on function private.y2_missing(uuid, text, jsonb) from public, anon;
grant execute on function private.y2_missing(uuid, text, jsonb) to authenticated;

-- property: new/docs -> ready or later only when nothing required is missing
create or replace function private.y2_gate_prop() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text[];
begin
  if new.status in ('ready', 'tour', 'nego', 'draft', 'signed') and old.status in ('new', 'docs') then
    m := private.y2_missing(new.id, new.kind, new.spec);
    if cardinality(m) > 0 then raise exception 'y2_missing: %', array_to_string(m, ', ') using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists y2_gate_prop on public.y2_props;
create trigger y2_gate_prop before update of status on public.y2_props for each row execute function private.y2_gate_prop();

-- match: sending / touring / negotiating a property with a client only when the property is complete
create or replace function private.y2_gate_match() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m text[]; p public.y2_props;
begin
  if new.status in ('sent', 'tour', 'nego', 'won') and (tg_op = 'INSERT' or old.status in ('suggested', 'rejected')) then
    select * into p from public.y2_props where id = new.prop_id;
    m := private.y2_missing(p.id, p.kind, p.spec);
    if cardinality(m) > 0 then raise exception 'y2_missing: %', array_to_string(m, ', ') using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists y2_gate_match on public.y2_matches;
create trigger y2_gate_match before insert or update of status on public.y2_matches for each row execute function private.y2_gate_match();
revoke all on function private.y2_gate_prop(), private.y2_gate_match() from public, anon, authenticated;

-- save the spec (the screen validates the required fields before calling; the gates above are the hard stop)
create or replace function public.y2_prop_spec(p_id uuid, p_spec jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.y2_can() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_spec is null or jsonb_typeof(p_spec) <> 'object' then raise exception 'bad'; end if;
  update public.y2_props set spec = p_spec, updated_at = now() where id = p_id;
  if not found then raise exception 'no such property'; end if;
end $$;
revoke all on function public.y2_prop_spec(uuid, jsonb) from public, anon;
grant execute on function public.y2_prop_spec(uuid, jsonb) to authenticated;

commit;
