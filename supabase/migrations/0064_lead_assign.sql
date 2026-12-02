-- 0064: managers hand leads to any team member as "ליד חדש" (Orel 2026-11-22: "תן לי את היכולת כמנהל להעביר להם לידים
-- ולהגדיר אותם כליד חדש" ... "כולם"). Replaces the coordinators' automatic "לטפל עכשיו" list with the leads handed to them.
--
-- What one hand-over does (public.lead_assign, managers only = private.is_manager(): Orel, Or):
--   * data.rep (seller) or data.coord (coordinator) = the chosen persona, by its app role
--   * status in our system = "ליד חדש" (data.ss = 'new', same fields the card writes), next step = first call today
--   * a note on the client: "הועבר אל X כליד חדש (מנהל)"
--   * data.asg = { to, as, at, by, byName, fbRep, fbCoord }: the hand-over, with what Fireberry had at that moment
--   * one phone push to the person it was handed to (if they turned pushes on)
-- The Fireberry stage (data.stage) is NOT changed, so no WhatsApp automation starts or stops because of a hand-over.
--
-- Fireberry: never written. The 30-second sync writes Fireberry's rep/coord over the row; the guard below keeps the
-- hand-over while Fireberry still shows what it showed when the lead was handed over. When someone changes that person
-- in Fireberry after the hand-over, Fireberry's choice wins and the hand-over is dropped (latest change wins, like statuses).
-- data.asg can change only through lead_assign: any other save (a browser, the sync) keeps the stored one.
begin;

alter table public.push_queue add column if not exists to_personas text[];

-- ---------------------------------------------------------------- guard
create or replace function private.app_leads_asg_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a jsonb; f text; v text; snap text;
begin
  if current_setting('myside.asg', true) = '1' then return new; end if;
  -- only lead_assign changes the hand-over
  a := old.data->'asg';
  if a is null or jsonb_typeof(a) <> 'object' then
    if new.data ? 'asg' then new.data := new.data - 'asg'; end if;
    return new;
  end if;
  new.data := jsonb_set(new.data, '{asg}', a);
  f := case when a->>'as' = 'coord' then 'coord' else 'rep' end;
  v := coalesce(new.data->>f, '');
  if v = coalesce(a->>'to', '') then return new; end if;
  snap := coalesce(a->>(case f when 'coord' then 'fbCoord' else 'fbRep' end), '');
  if auth.uid() is null and v <> snap then
    -- the sync brought a different person than Fireberry had at the hand-over: someone changed it there, Fireberry wins
    new.data := new.data - 'asg';
  else
    new.data := jsonb_set(new.data, array[f], to_jsonb(a->>'to'));
  end if;
  return new;
end $$;
drop trigger if exists app_leads_asg_guard on public.app_leads;
create trigger app_leads_asg_guard before update on public.app_leads
  for each row execute function private.app_leads_asg_guard();
-- an insert never carries a hand-over (a restored lead keeps the one it had: mgr_restore runs as myside.restore)
create or replace function private.app_leads_asg_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('myside.restore', true) = '1' or current_setting('myside.asg', true) = '1' then return new; end if;
  if new.data ? 'asg' then new.data := new.data - 'asg'; end if;
  return new;
end $$;
drop trigger if exists app_leads_asg_ins on public.app_leads;
create trigger app_leads_asg_ins before insert on public.app_leads
  for each row execute function private.app_leads_asg_ins();

-- ---------------------------------------------------------------- the hand-over
create or replace function public.lead_assign(p_ids text[], p_to text, p_fresh boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.app_personas; f text; d jsonb; a jsonb; prev jsonb; nm text; who text; at timestamptz := now();
        n int := 0; out jsonb := '[]'; lid text; note jsonb; patch jsonb; key text; first_nm text;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('n', 0, 'leads', out); end if;
  if cardinality(p_ids) > 500 then raise exception 'too_many' using errcode = '22023'; end if;
  select * into r from public.app_personas p where p.id = p_to and p.app_role in ('seller', 'coord');
  if not found then raise exception 'bad_persona' using errcode = '22023'; end if;
  f := case r.app_role when 'coord' then 'coord' else 'rep' end;
  who := coalesce(private.my_name(), 'מנהל');
  select coalesce(nullif(btrim(p.full_name), ''), p_to) into nm from public.profiles p
   where p.active and p_to = any(p.app_users) order by p.created_at limit 1;
  nm := coalesce(nm, p_to);
  perform set_config('myside.asg', '1', true);
  foreach lid in array p_ids loop
    if lid is null or lid !~ '^[A-Za-z0-9_.-]{1,80}$' then continue; end if;
    select l.data into d from public.app_leads l where l.id = lid for update;
    if not found then continue; end if;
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
  if n > 0 then
    begin
      select nullif(btrim(left(l.data->>'name', 60)), '') into first_nm from public.app_leads l where l.id = (out->0->>'id');
      insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
      values ('deal', case when n = 1 then out->0->>'id' end,
              case when n = 1 then '📋 ליד חדש הועבר אליך: ' || coalesce(first_nm, 'לקוח') else '📋 ' || n || ' לידים חדשים הועברו אליך' end,
              'מ' || who || ' · לחץ כדי לפתוח', case when n = 1 then '/#client-' || (out->0->>'id') else '/#mydash' end,
              array[p_to]);
      perform private.push_fire();
    exception when others then raise warning 'lead_assign push: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('n', n, 'leads', out, 'name', nm);
end $$;

revoke all on function private.app_leads_asg_guard(), private.app_leads_asg_ins() from public, anon, authenticated;
revoke all on function public.lead_assign(text[], text, boolean) from public, anon;
grant execute on function public.lead_assign(text[], text, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
