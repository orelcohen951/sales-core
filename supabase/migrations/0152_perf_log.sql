-- מדד מהירות: כל מחשב שולח פעם בכמה דקות כמה זמן לקחו המסכים אצלו (בלי נתוני לקוחות). רק מנהלים קוראים.
-- 2026-11-29 (Orel: Mor's system is slow on her computer). Written by perf-probe.js through __LIVE.perfLog.
create table if not exists public.perf_log (
  id bigserial primary key,
  user_id uuid not null default auth.uid(),
  at timestamptz not null default now(),
  data jsonb not null,
  constraint perf_log_small check (octet_length(data::text) <= 20000)
);
create index if not exists perf_log_at on public.perf_log (at desc);
create index if not exists perf_log_user on public.perf_log (user_id, at desc);
alter table public.perf_log enable row level security;
drop policy if exists perf_log_insert on public.perf_log;
create policy perf_log_insert on public.perf_log for insert to authenticated
  with check ((select private.is_allowed()) and user_id = (select auth.uid()));
drop policy if exists perf_log_read on public.perf_log;
create policy perf_log_read on public.perf_log for select to authenticated using ((select private.is_manager()));
revoke all on public.perf_log from anon;
grant select, insert on public.perf_log to authenticated;
grant usage on sequence public.perf_log_id_seq to authenticated;
