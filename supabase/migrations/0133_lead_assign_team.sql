-- 0133: שינוי מנהל לקוח גם לצוות (אוראל 26/11: "תן להם אופציה גם לשנות מנהל לקוח")
-- lead_assign (0064) was managers only. Now any team member may hand over a client they can write (their own: rep or
-- coord, private.can_write_lead), up to 20 at once; managers as before (any client, up to 500).
-- Same everything else: a note with who did it, the person goes in as seller/coordinator by role, the guard keeps the
-- change against the 30-second Fireberry sync (data.asg), Fireberry is never written. A client that is not theirs is skipped,
-- and if none was theirs the call is refused.
begin;

create or replace function public.lead_assign(p_ids text[], p_to text, p_fresh boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare mgr boolean := coalesce(private.is_manager(), false); lim int; r public.app_personas; f text; d jsonb; a jsonb; prev jsonb; nm text; who text; at timestamptz := now();
        n int := 0; out jsonb := '[]'; lid text; note jsonb; patch jsonb; key text; first_nm text;
begin
  -- 0133: the team too (not only managers), for clients they can write (their own: rep/coord), a few at a time
  if not mgr and not coalesce(private.is_allowed(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('n', 0, 'leads', out); end if;
  lim := 20; if mgr then lim := 500; end if;   -- (a CASE inside IF ... THEN confuses plpgsql)
  if cardinality(p_ids) > lim then raise exception 'too_many' using errcode = '22023'; end if;
  select * into r from public.app_personas p where p.id = p_to and p.app_role in ('seller', 'coord');
  if not found then raise exception 'bad_persona' using errcode = '22023'; end if;
  f := case r.app_role when 'coord' then 'coord' else 'rep' end;
  who := coalesce(private.my_name(), case when mgr then 'מנהל' else 'צוות' end);
  select coalesce(nullif(btrim(p.full_name), ''), p_to) into nm from public.profiles p
   where p.active and p_to = any(p.app_users) order by p.created_at limit 1;
  nm := coalesce(nm, p_to);
  perform set_config('myside.asg', '1', true);
  foreach lid in array p_ids loop
    if lid is null or lid !~ '^[A-Za-z0-9_.-]{1,80}$' then continue; end if;
    select l.data into d from public.app_leads l where l.id = lid for update;
    if not found then continue; end if;
    if not mgr and not private.can_write_lead(d->>'rep', d->>'coord') then continue; end if;
    prev := d->'asg';
    a := jsonb_build_object('to', p_to, 'as', f, 'at', at, 'by', auth.uid(), 'byName', who,
      -- what Fireberry had: kept from an earlier hand-over (the row then shows our person, not Fireberry's)
      'fbRep',   case when jsonb_typeof(prev) = 'object' then prev->'fbRep'   else coalesce(d->'rep',   'null') end,
      'fbCoord', case when jsonb_typeof(prev) = 'object' then prev->'fbCoord' else coalesce(d->'coord', 'null') end);
    note := jsonb_build_object('t', to_char(at at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'), 'at', at,
      'x', 'הועבר אל ' || nm || case when p_fresh then ' כליד חדש' else '' end || ' (' || who || ')');
    patch := jsonb_build_object(f, p_to, 'asg', a);
    if p_fresh then
      key := coalesce(nullif(d->'fb'->>'status', ''), d->>'stage', '');
      patch := patch || jsonb_build_object('ss', 'new', 'ssAt', at, 'ssFb', key, 'done', false, 'touch', 0.05,
        'next', jsonb_build_object('d', 0, 'type', 'call', 'text', 'שיחה ראשונה'));
    end if;
    d := (d || patch);
    if p_fresh then d := d - 'ssWhy'; end if;
    d := jsonb_set(d, '{notes}', coalesce(d->'notes', '[]') || jsonb_build_array(note));
    update public.app_leads set data = d where id = lid;
    n := n + 1;
    out := out || jsonb_build_array(jsonb_build_object('id', lid, 'patch', patch, 'note', note));
  end loop;
  perform set_config('myside.asg', '', true);
  if n = 0 and not mgr then raise exception 'forbidden' using errcode = '42501'; end if;
  if n > 0 then
    begin
      select nullif(btrim(left(l.data->>'name', 60)), '') into first_nm from public.app_leads l where l.id = (out->0->>'id');
      insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
      values ('deal', case when n = 1 then out->0->>'id' end,
              case when n = 1 then case when p_fresh then '📋 ליד חדש הועבר אליך: ' else '📋 לקוח הועבר אליך: ' end || coalesce(first_nm, 'לקוח') else '📋 ' || n || ' לידים חדשים הועברו אליך' end,
              'מ' || who || ' · לחץ כדי לפתוח', case when n = 1 then '/#client-' || (out->0->>'id') else '/#mydash' end,
              array[p_to]);
      perform private.push_fire();
    exception when others then raise warning 'lead_assign push: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('n', n, 'leads', out, 'name', nm);
end $$;

revoke all on function public.lead_assign(text[], text, boolean) from public, anon;
grant execute on function public.lead_assign(text[], text, boolean) to authenticated;

commit;
