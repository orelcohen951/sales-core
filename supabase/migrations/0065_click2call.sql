-- 0065 (2026-11-22): Click2Call from the client card through Voice Center.
-- Pressing "שיחה" makes Voice Center ring the user's own extension first; when they pick up it dials the client.
-- Rules:
--   1. The browser never sees the Voice Center code and cannot pick the number: c2c_prep takes a lead id, checks login + 2FA
--      + that the user sees this lead, and returns the lead's phone and the caller's own extension.
--   2. Extension per persona (vc_extensions), read from Voice Center's own CDR data (rep code -> extension id).
--   3. Every attempt is logged (c2c_log) and rate limited (10 a minute, 400 a day per user).
begin;

create table if not exists public.vc_extensions(
  persona    text primary key,
  extension  text not null check (extension ~ '^[A-Za-z0-9_-]{2,40}$'),
  rep_code   text,
  label      text,
  updated_at timestamptz not null default now()
);
alter table public.vc_extensions enable row level security;
alter table public.vc_extensions force row level security;
revoke all on public.vc_extensions from public, anon, authenticated;
grant select on public.vc_extensions to authenticated;
drop policy if exists vc_extensions_read on public.vc_extensions;
create policy vc_extensions_read on public.vc_extensions for select to authenticated using (private.is_admin());
drop trigger if exists audit_vc_extensions on public.vc_extensions;
create trigger audit_vc_extensions after insert or update or delete on public.vc_extensions
  for each row execute function private.audit_write();

-- from Voice Center pushes 15-22/11 (rep code -> the extension its Click2Call / outgoing calls ran on)
insert into public.vc_extensions(persona, extension, rep_code, label) values
  ('shiran', 'hfPIMFBl', '1012', 'תמרה אוחנה'),
  ('omer',   'VMN1ZRsc', '1023', 'שון נייד'),
  ('yossi',  'F5ZNUDrA', '1021', 'שניר עיני נייד'),
  ('dana',   'b90FsiaN', '1011', 'מור ארץ קדושה'),
  ('tohar',  'ZMvYygEG', '1017', 'טלפון משרד של טוהר')
on conflict (persona) do nothing;

create table if not exists public.c2c_log(
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  uid         uuid not null,
  lead_id     text,
  extension   text,
  ok          boolean,
  err         text,
  call_id     text
);
create index if not exists c2c_log_uid_at on public.c2c_log(uid, at desc);
alter table public.c2c_log enable row level security;
alter table public.c2c_log force row level security;
revoke all on public.c2c_log from public, anon, authenticated;
grant select on public.c2c_log to authenticated;
drop policy if exists c2c_log_read on public.c2c_log;
create policy c2c_log_read on public.c2c_log for select to authenticated using (private.is_admin());

-- as the user: may they call this lead, from which extension, to which number
create or replace function public.c2c_prep(p_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare ph text; ext text; lid bigint;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select private.vc_phone(l.data->>'phone') into ph from public.app_leads l
   where l.id = p_id and private.can_see_lead(l.rep, l.coord, l.data);
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if ph is null or length(ph) < 8 then raise exception 'no_phone' using errcode = '22023'; end if;
  select e.extension into ext from public.vc_extensions e where e.persona = any(private.my_personas()) order by e.persona limit 1;
  if ext is null then raise exception 'no_extension' using errcode = '22023'; end if;
  if (select count(*) from public.c2c_log c where c.uid = auth.uid() and c.at > now() - interval '1 minute') >= 10
  or (select count(*) from public.c2c_log c where c.uid = auth.uid() and c.at > now() - interval '1 day') >= 400
  then raise exception 'rate_limited' using errcode = '54000'; end if;
  insert into public.c2c_log(uid, lead_id, extension) values (auth.uid(), p_id, ext) returning id into lid;
  return jsonb_build_object('target', '0' || ph, 'ext', ext, 'log', lid, 'uid', auth.uid());
end $$;
revoke all on function public.c2c_prep(text) from public, anon;
grant execute on function public.c2c_prep(text) to authenticated;

-- my own extension (for the card: show the Voice Center button or plain tel:)
create or replace function public.c2c_me() returns text
language sql stable security definer set search_path = '' as $$
  select e.extension from public.vc_extensions e
   where private.is_allowed() and e.persona = any(private.my_personas()) order by e.persona limit 1
$$;
revoke all on function public.c2c_me() from public, anon;
grant execute on function public.c2c_me() to authenticated;

-- result from Voice Center (service role only)
create or replace function public.c2c_done(p_log bigint, p_ok boolean, p_err text, p_call text) returns void
language sql security definer set search_path = '' as $$
  update public.c2c_log set ok = p_ok, err = left(p_err, 120), call_id = left(p_call, 64) where id = p_log
$$;
revoke all on function public.c2c_done(bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.c2c_done(bigint, boolean, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
