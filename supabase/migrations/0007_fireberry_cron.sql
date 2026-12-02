-- Fireberry sync schedule (Supabase only: needs pg_cron, pg_net, vault).
-- A random secret is generated INSIDE the database and kept in vault. The 5-minute job sends it to the
-- edge function, which asks fb_check_cron whether it matches. Nobody types it or sees it.
-- Part A (this block) is safe to apply any time. Part B (cron.schedule) is run only after the first
-- 10 records were checked by hand.
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'fb_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'fb_cron_secret', 'fireberry-sync schedule');
  end if;
end $$;

create or replace function public.fb_check_cron(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(s) = 64 and s = (select decrypted_secret from vault.decrypted_secrets where name = 'fb_cron_secret'), false)
$$;
revoke all on function public.fb_check_cron(text) from public, anon, authenticated;
grant execute on function public.fb_check_cron(text) to service_role;

commit;

-- ---- Part B: run separately, after the first 10 records were approved
-- select cron.schedule('fireberry-sync', '*/5 * * * *', $job$
--   select net.http_post(
--     url := 'https://xinyjqjlkxhryzzclgze.supabase.co/functions/v1/fireberry-sync',
--     headers := jsonb_build_object('content-type', 'application/json',
--                'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fb_cron_secret')),
--     body := '{}'::jsonb, timeout_milliseconds := 55000)
-- $job$);
