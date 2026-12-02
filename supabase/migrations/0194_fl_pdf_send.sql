-- 0194 שליחת PDF אישי של "אופניים, רכב, מטוס" ללקוח מכרטיס הלקוח (וואטסאפ מהקו הרשמי ו/או מייל). מתחיל במצב בדיקה: הכל הולך לאוראל.
-- Orel 2026-12-01: "ותן להם אופציה לשלוח pdf של האופניים רכב מטוס בצורה אישית ללקוח".
-- The browser draws the client's personal summary (fl-send.js) and posts the PDF to the Edge Function fl-pdf, which:
--   1. checks the sender may message this client (wa_send_prep, 0032: login, 2FA, sees the lead, rate limit),
--   2. stores the PDF in the PRIVATE bucket lead-files (0174) and lists it in the client's files (lead_files row),
--   3. sends a WhatsApp from the official Bulldog line with a 60-day link, and/or an email (Resend) with the PDF attached,
--   4. writes one row here (fl_pdf_sent).
-- Mode (fl_pdf_config): 'test' (default) = every message goes ONLY to test_phone / test_email (Orel); 'live' = to the client;
-- 'off' = nothing is sent. Orel switches it: update public.fl_pdf_config set mode = 'live';
begin;

create table if not exists public.fl_pdf_config(
  id          int primary key default 1 check (id = 1),
  mode        text not null default 'test' check (mode in ('off', 'test', 'live')),
  test_phone  text,                                    -- private.vc_phone() form (no leading 0)
  test_email  text,
  link_days   int not null default 60 check (link_days between 1 and 365)
);
insert into public.fl_pdf_config(id, mode, test_phone, test_email)
values (1, 'test', (select h.test_phone from public.ho_config h where h.id = 1), 'orelmyside770@gmail.com')
on conflict (id) do nothing;
alter table public.fl_pdf_config enable row level security;   -- no policies: Edge Function (service role) only
revoke all on public.fl_pdf_config from public, anon, authenticated;

create table if not exists public.fl_pdf_sent(
  id       bigint generated always as identity primary key,
  lead_id  text not null,
  file_id  uuid,                                       -- lead_files.id
  by_id    uuid not null,
  by_name  text not null default '',
  via      text not null check (via in ('wa', 'mail')),
  mode     text not null,                              -- 'test' = went to Orel, not the client
  ok       boolean not null,
  err      text not null default '',
  at       timestamptz not null default now()
);
create index if not exists fl_pdf_sent_lead on public.fl_pdf_sent(lead_id, at desc);
alter table public.fl_pdf_sent enable row level security;
revoke all on public.fl_pdf_sent from public, anon, authenticated;

commit;

-- check
select (select mode || ' ' || coalesce(test_phone, '-') || ' ' || coalesce(test_email, '-') from public.fl_pdf_config) cfg,
       (select count(*) from pg_tables where schemaname = 'public' and tablename in ('fl_pdf_config', 'fl_pdf_sent')) tbls;
