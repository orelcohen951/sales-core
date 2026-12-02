-- 0014: fast login. The first load no longer downloads every lead's full note history (354k Fireberry notes, ~68 MB).
--   app_leads_page  : leads in pages of up to 3,000, notes left out (only the system's own "auto" notes stay); marked _nP.
--   app_lead_notes  : one lead's full notes, fetched when its card opens.
--   keep-notes trigger: a save from a browser that holds only part of a lead's notes (_nP) can never drop the notes
--                       it did not load. Its notes are merged into the stored list; nothing is ever removed.
-- Both functions are SECURITY INVOKER: row level security on app_leads (and the 2FA check in it) applies unchanged.
begin;

create or replace function public.app_leads_page(p_after text default '', p_n int default 3000)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_array(id, d) order by id), '[]'::jsonb) from (
    select l.id,
           case when jsonb_typeof(l.data->'notes') = 'array' and jsonb_array_length(l.data->'notes') > 0
                then l.data || jsonb_build_object('_nP', 1, 'notes', coalesce((
                       select jsonb_agg(n order by o) from jsonb_array_elements(l.data->'notes') with ordinality e(n, o)
                        where jsonb_typeof(n) = 'object' and n ? 'auto'), '[]'::jsonb))
                else l.data end d
      from public.app_leads l
     where l.id > coalesce(p_after, '')
     order by l.id
     limit least(greatest(coalesce(p_n, 3000), 1), 3000)
  ) q
$$;
revoke all on function public.app_leads_page(text, int) from public, anon;
grant execute on function public.app_leads_page(text, int) to authenticated;

create or replace function public.app_lead_notes(p_id text)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce((select case when jsonb_typeof(data->'notes') = 'array' then data->'notes' else '[]'::jsonb end
                     from public.app_leads where id = p_id), '[]'::jsonb)
$$;
revoke all on function public.app_lead_notes(text) from public, anon;
grant execute on function public.app_lead_notes(text) to authenticated;

-- note identity: Fireberry id, else the client-link tag, else the note itself; repeats are matched by occurrence
create or replace function private.note_key(n jsonb) returns text language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(n) = 'object' and n ? 'fbId' then 'f:' || (n->>'fbId')
              when jsonb_typeof(n) = 'object' and n ? 'tv' then 't:' || (n->>'tv')
              else 'n:' || n::text end
$$;

create or replace function private.app_leads_keep_notes() returns trigger
language plpgsql set search_path = '' as $$
declare cn jsonb; on_ jsonb;
begin
  if not (new.data ? '_nP' or new.data ? '_nAll') then return new; end if;
  if tg_op = 'UPDATE' and new.data ? '_nP' then
    cn  := case when jsonb_typeof(new.data->'notes') = 'array' then new.data->'notes' else '[]'::jsonb end;
    on_ := case when jsonb_typeof(old.data->'notes') = 'array' then old.data->'notes' else '[]'::jsonb end;
    new.data := jsonb_set(new.data, '{notes}', coalesce((
      with o as (select n, i, private.note_key(n) k, row_number() over (partition by private.note_key(n) order by i) r
                   from jsonb_array_elements(on_) with ordinality a(n, i)),
           c as (select n, i, private.note_key(n) k, row_number() over (partition by private.note_key(n) order by i) r
                   from jsonb_array_elements(cn) with ordinality b(n, i))
      select jsonb_agg(n order by g, i) from (
        -- every stored note stays, in place (the browser's version of it if it changed it)
        select coalesce(c.n, o.n) n, 0 g, o.i from o left join c on c.k = o.k and c.r = o.r
        union all
        -- notes the browser added, after them
        select c.n, 1, c.i from c where not exists (select 1 from o where o.k = c.k and o.r = c.r)
      ) m), '[]'::jsonb));
  end if;
  new.data := new.data - '_nP' - '_nAll';
  return new;
end $$;
drop trigger if exists app_leads_keep_notes on public.app_leads;
create trigger app_leads_keep_notes before insert or update on public.app_leads
  for each row execute function private.app_leads_keep_notes();

notify pgrst, 'reload schema';
commit;
