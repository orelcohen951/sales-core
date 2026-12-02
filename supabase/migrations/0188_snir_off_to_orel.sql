-- 0188 העברת 35 לקוחות מהלוח של שניר לאוראל (אוראל 1/12). לא מוחק כלום, לא כותב לפיירברי.
-- data.sOff = {at, by, byName, rep, fbRep}: the client is off Snir's "לקוחות בליווי" board + dashboard (trk.js / fin-plan.js).
-- rep=true: the card's rep was Snir -> now Orel. The guard keeps Orel while Fireberry still sends the same person it had
-- at the move (fbRep); if someone changes the person in Fireberry, Fireberry wins (like lead_assign 0064). sOff itself stays.

create or replace function private.app_leads_soff_guard()
returns trigger language plpgsql set search_path to '' as $$
declare a jsonb; v text;
begin
  if current_setting('myside.soff', true) = '1' then return new; end if;
  a := old.data->'sOff';
  if a is null or jsonb_typeof(a) <> 'object' then
    if new.data ? 'sOff' then new.data := new.data - 'sOff'; end if;   -- only this migration (or a later manager tool) sets it
    return new;
  end if;
  new.data := jsonb_set(new.data, '{sOff}', a);
  if coalesce((a->>'rep')::boolean, false) then
    v := coalesce(new.data->>'rep', '');
    if v <> 'orel' then
      if auth.uid() is null and v <> coalesce(a->>'fbRep', '') then
        new.data := jsonb_set(new.data, '{sOff}', a - 'rep' - 'fbRep');   -- Fireberry changed the person: Fireberry wins
      elsif auth.uid() is null then
        new.data := jsonb_set(new.data, '{rep}', '"orel"');               -- the sync re-sent Snir: keep Orel
      end if;                                                             -- a person in the app changed it on purpose: keep theirs
    end if;
  end if;
  return new;
end $$;

drop trigger if exists app_leads_b4_soff on public.app_leads;
create trigger app_leads_b4_soff before update on public.app_leads
  for each row execute function private.app_leads_soff_guard();

-- the move itself
select set_config('myside.soff', '1', true);
with ids(id) as (values
  ('FB-70BFC1DF-C3ED-4792-96C0-BD768D3FE96B'),('FB-CB141B2A-F053-405E-A5A7-B85340D19D55'),('FB-AA991F03-C421-4B14-A1CA-6DB252F75610'),
  ('FB-C28C1702-ADB8-434D-9A13-0269834B57D1'),('FB-88C8C0F6-6D02-4DAA-B4C5-69A7A9BE9EB9'),('FB-2E5766CF-6F32-4976-9441-272C48FAE492'),
  ('FB-50C49C0A-F5BA-4957-8565-353CE1243151'),('FB-78EDFF56-C211-4AAA-8841-AFCF3B6ED0D0'),('FB-4ED68C80-4BF1-4691-9C97-127B242B8682'),
  ('FB-8F2E12F8-007B-4B2B-B6C2-C792E5AB71A6'),('FB-E0560402-616A-4A2E-AAEF-0643F115447C'),('FB-BF8D1EF7-7B58-4C62-BDC0-B13E3681CA7B'),
  ('FB-4B49A59E-4D3B-46EB-B14F-7CFBDFB36DA7'),('FB-01DF8F6A-C3BD-466B-9920-0DB08D258C4C'),('FB-E47FA856-3D18-4DB8-A502-209301798D5C'),
  ('FB-67D76A18-562C-4322-B693-AC483B62D84C'),('FB-C85F640A-B1BC-4AA3-B468-8FFADE2D8C39'),('FB-B834F000-282D-4B4F-974C-1FC1974EE683'),
  ('FB-21C631D0-59E4-46A2-B245-9490A6C245BB'),('FB-72F43B2E-1BF1-4112-B900-0E87F49CF406'),('FB-8B016F4F-07C8-48E2-87DC-9E221117AEF7'),
  ('FB-AA5B97DA-E5DE-45B3-B6D1-152DC574E75B'),('FB-1E00F78C-7FEC-46FC-95A4-B576D4735C7C'),('FB-D33BA3DC-945C-4238-B68E-389BAEBCA557'),
  ('FB-1761DC31-43BC-491F-A803-E7A7388C9A3A'),('FB-6D22E976-439B-4EE1-9831-67B2E7B60A71'),('FB-085783CF-CB34-423D-BDDB-F32AC7CEACF9'),
  ('FB-1DA6B323-395F-4509-BE56-AC3E95DA321B'),('FB-88042189-33A7-43A5-BF85-62195927053C'),('FB-6ED674E8-F357-4141-80A2-5DF6E12834BE'),
  ('FB-F233255E-B71E-4ADD-ACD3-AF9CD6C3D132'),('FB-9FACE3CD-B774-46D2-A78D-7D53AC3DA631'),('FB-D045CAEE-2E52-445A-898A-0166E8FAB169'),
  ('FB-18BEF09D-0825-4FA2-BF35-02C7321D036A'),('FB-0E454D31-92EA-448B-81BA-856EE9D6378B'))
update public.app_leads l set data =
  (case when l.data->>'rep' = 'yossi' then jsonb_set(l.data, '{rep}', '"orel"') else l.data end)
  || jsonb_build_object('sOff', jsonb_build_object('at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
       'by', 'orel', 'byName', 'אוראל כהן', 'rep', l.data->>'rep' = 'yossi', 'fbRep', case when l.data->>'rep' = 'yossi' then 'yossi' end))
  || jsonb_build_object('notes', coalesce(l.data->'notes', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
       'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 't', to_char(now() at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI'),
       'x', case when l.data->>'rep' = 'yossi' then 'הוסר מהלוח של שניר והועבר לאוראל (כולל נציג בכרטיס)' else 'הוסר מהלוח של שניר והועבר לאוראל' end)))
 from ids where l.id = ids.id;

select count(*) filter (where data ? 'sOff') as "הוסרו משניר", count(*) filter (where (data->'sOff'->>'rep')::boolean) as "נציג הועבר לאוראל"
  from public.app_leads where data ? 'sOff';
