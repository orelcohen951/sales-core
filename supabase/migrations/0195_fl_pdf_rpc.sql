-- 0195 תיקון ל-0194: הפונקציה fl-pdf קוראת וכותבת דרך פונקציות מסד (כמו בשאר המערכת), כי למפתח השרת אין גישה ישירה לטבלאות.
-- Found in the first real test 2026-12-01: service_role has no SELECT/INSERT on public tables in this project, so the Edge Function
-- saw no config (mode looked "off"). These three functions are service_role only.
begin;

-- what the function needs about one client + the mode
create or replace function public.fl_pdf_ctx(p_lead text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mode', coalesce((select c.mode from public.fl_pdf_config c where c.id = 1), 'off'),
    'test_phone', (select c.test_phone from public.fl_pdf_config c where c.id = 1),
    'test_email', (select c.test_email from public.fl_pdf_config c where c.id = 1),
    'link_days', coalesce((select c.link_days from public.fl_pdf_config c where c.id = 1), 60),
    'name', (select l.data->>'name' from public.app_leads l where l.id = p_lead),
    'email', (select l.data->>'email' from public.app_leads l where l.id = p_lead))
$$;

-- the stored PDF shows in the client's files (0174)
create or replace function public.fl_pdf_file(p_id uuid, p_lead text, p_path text, p_name text, p_bytes bigint, p_uid uuid, p_by text)
returns void language sql security definer set search_path = '' as $$
  insert into public.lead_files(id, lead_id, path, name, mime, bytes, by_id, by_name, done_at)
  values (p_id, p_lead, p_path, left(p_name, 160), 'application/pdf', p_bytes, p_uid, left(coalesce(p_by, ''), 120), now())
  on conflict (id) do nothing
$$;

create or replace function public.fl_pdf_log(p_lead text, p_file uuid, p_uid uuid, p_by text, p_via text, p_mode text, p_ok boolean, p_err text)
returns void language sql security definer set search_path = '' as $$
  insert into public.fl_pdf_sent(lead_id, file_id, by_id, by_name, via, mode, ok, err)
  values (p_lead, p_file, p_uid, left(coalesce(p_by, ''), 120), p_via, p_mode, p_ok, left(coalesce(p_err, ''), 120))
$$;

revoke all on function public.fl_pdf_ctx(text), public.fl_pdf_file(uuid, text, text, text, bigint, uuid, text),
  public.fl_pdf_log(text, uuid, uuid, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.fl_pdf_ctx(text), public.fl_pdf_file(uuid, text, text, text, bigint, uuid, text),
  public.fl_pdf_log(text, uuid, uuid, text, text, text, boolean, text) to service_role;

commit;

-- check
select count(*) fns from pg_proc where proname in ('fl_pdf_ctx', 'fl_pdf_file', 'fl_pdf_log');
