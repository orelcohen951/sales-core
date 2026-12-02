-- Sales Core: small helpers the web app and Edge Functions use.
begin;

-- What the signed-in user may do (drives which buttons/screens the app shows; the DB still enforces).
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'full_name', p.full_name, 'role', p.role, 'role_label', r.label,
    'mfa_ok', private.mfa_ok(),
    'permissions', case when r.key = 'admin' then (select jsonb_agg(key) from public.permissions)
                        else to_jsonb(r.permissions) end)
  from public.profiles p join public.roles r on r.key = p.role
  where p.id = auth.uid() and p.active
$$;
grant execute on function public.my_access() to authenticated;

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.has_perm(p) $$;
grant execute on function public.has_perm(text) to authenticated;

-- Re-inquiry: a known phone came in again (used by lead-intake). Service role only.
create or replace function public.lead_reinquiry(p_lead uuid, p_source text) returns void
language sql security definer set search_path = '' as $$
  insert into public.activities(lead_id, actor_id, kind, data) values (p_lead, null, 'reinquiry', jsonb_build_object('source', p_source));
  update public.leads set updated_at = now() where id = p_lead;
$$;
revoke all on function public.lead_reinquiry(uuid, text) from public, anon, authenticated;

-- Due automation jobs (service role only), oldest first.
create or replace function public.claim_automation_jobs(p_limit int default 50)
returns setof public.automation_queue
language sql security definer set search_path = '' as $$
  update public.automation_queue q set result = 'running'
  where q.id in (select id from public.automation_queue where done_at is null and run_at <= now()
                 and coalesce(result, '') <> 'running' order by run_at limit p_limit for update skip locked)
  returning q.*
$$;
revoke all on function public.claim_automation_jobs(int) from public, anon, authenticated;

commit;
