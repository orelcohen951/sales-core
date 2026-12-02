-- Supabase's "Enable automatic RLS" option creates public.rls_auto_enable() (SECURITY DEFINER),
-- callable through the API by anyone. It is only needed by the event trigger, so remove API access.
-- (Event triggers do not need EXECUTE grants on their function.)
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
