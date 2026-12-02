-- 0069 (Orel 2026-11-23): the closings metric 'deals' (יד 1 + יד 2) may have its own monthly target (11 for Snir),
-- instead of only the sum of the יד 1 and יד 2 targets. Same function as 0019 otherwise.
begin;
alter table public.company_targets drop constraint if exists company_targets_metric_check;
alter table public.company_targets add constraint company_targets_metric_check check (metric in ('leads', 'm_set', 'm_held', 'agr', 'fp', 'y1', 'y2', 'deals'));
create or replace function public.set_company_target(p_metric text, p_monthly numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_metric not in ('leads', 'm_set', 'm_held', 'agr', 'fp', 'y1', 'y2', 'deals') then raise exception 'metric'; end if;
  if p_monthly is null then delete from public.company_targets where metric = p_metric; return; end if;
  if p_monthly < 0 or p_monthly > 100000 then raise exception 'range'; end if;
  insert into public.company_targets(metric, monthly, updated_at, updated_by) values (p_metric, round(p_monthly, 1), now(), auth.uid())
  on conflict (metric) do update set monthly = excluded.monthly, updated_at = now(), updated_by = auth.uid();
end $$;
revoke all on function public.set_company_target(text, numeric) from public, anon;
grant execute on function public.set_company_target(text, numeric) to authenticated;
notify pgrst, 'reload schema';
commit;
