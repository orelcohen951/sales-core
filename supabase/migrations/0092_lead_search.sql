-- Orel 2026-11-24: the search box finds a client by anything, also by the text of their notes.
-- Names, phones, emails and Fireberry ids are searched in the browser (every visible lead is already loaded there).
-- Full note history is NOT in the browser (0014 loads it per card), so this RPC searches it on the server.
-- security invoker: the app_leads RLS (private.can_see_lead) applies, so a coordinator only finds leads they may see.
-- Read only. Returns up to p_n rows [id, snippet] (snippet = the first matching note, cut around the match).
create or replace function public.lead_search(p_q text, p_n int default 20)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with q as (select btrim(coalesce(p_q, '')) s),
  pat as (select '%' || replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_') || '%' p, s from q where length(s) >= 3)
  select coalesce(jsonb_agg(jsonb_build_array(h.id, h.snip)), '[]'::jsonb) from (
    select l.id, (
             select left(substr(n->>'x', greatest(1, strpos(lower(n->>'x'), lower(pat.s)) - 40)), 140)
               from jsonb_array_elements(case when jsonb_typeof(l.data->'notes') = 'array' then l.data->'notes' else '[]'::jsonb end) n
              where (n->>'x') ilike pat.p limit 1) snip
      from public.app_leads l, pat
     where jsonb_typeof(l.data->'notes') = 'array' and (l.data->'notes')::text ilike pat.p
     limit least(greatest(coalesce(p_n, 20), 1), 50)
  ) h where h.snip is not null
$$;
revoke all on function public.lead_search(text, int) from public, anon;
grant execute on function public.lead_search(text, int) to authenticated;
