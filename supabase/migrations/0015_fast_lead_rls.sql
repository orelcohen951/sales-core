-- 0015: fast login, part 2. Same lead permissions, checked once per request instead of once per lead.
-- The old policies called private.can_see_lead(...) on every row; it re-read the user's profile, 2FA state and personas
-- each time (~2 ms x 12,000 leads). Here the per-user checks are scalar subqueries, which Postgres runs once per query
-- (InitPlan). The rule itself is unchanged: active user with 2FA, and manager / own rep / own coordinator / finplan.
begin;

drop policy if exists app_leads_read on public.app_leads;
create policy app_leads_read on public.app_leads for select to authenticated
  using ((select private.is_allowed()) and (
       (select private.is_manager())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and (data ? 'fp' or data ->> 'stage' in ('meeting','proposal','won')))
  ));

drop policy if exists app_leads_update on public.app_leads;
create policy app_leads_update on public.app_leads for update to authenticated
  using ((select private.is_allowed()) and (
       (select private.is_manager())
    or rep   = any((select private.my_personas())::text[])
    or coord = any((select private.my_personas())::text[])
    or ((select private.sees_finplan()) and (data ? 'fp' or data ->> 'stage' in ('meeting','proposal','won')))
  ))
  with check (private.can_see_lead(data ->> 'rep', data ->> 'coord', data));

drop policy if exists app_leads_delete on public.app_leads;
create policy app_leads_delete on public.app_leads for delete to authenticated
  using ((select private.is_manager()));

commit;
