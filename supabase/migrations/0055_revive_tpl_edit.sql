-- 0055 (Orel 2026-11-22): "ובדיוור תתן אופציה לערוך את הדיוור לפני ששולחים".
-- WhatsApp Business only lets us send a Meta-approved template to a lead who did not write to us in the last 24h, so an
-- edited text cannot go out on the spot. Flow:
--   1. A manager edits the text of a revive group in the blast box (placeholders {first} and {rep} only).
--   2. revive_tpl_prep (as the manager) checks the text and books a new template name; the edge function revive-tpl
--      submits it to Meta through Bulldog (key stays server side) and records the answer with revive_tpl_set_status.
--   3. revive-tpl "sync" (runs when the screen is open) reads Meta's status. On APPROVED the group's step switches to
--      the new text + template at once (blasts that are still queued go out with the new text). REJECTED keeps the old one.
-- Nothing is sent to anyone here. Fireberry is not touched.

create table if not exists public.revive_tpls(
  id         bigserial primary key,
  grp        text not null,
  flow       text not null,
  name       text not null unique,
  body       text not null,             -- with {first} / {rep}, as the engine fills it
  vars       text[] not null default '{}',
  meta_text  text not null,             -- with {{1}} / {{2}}, as Meta sees it
  status     text not null default 'SUBMITTING',
  reason     text,
  by_uid     uuid,
  at         timestamptz not null default now(),
  checked_at timestamptz,
  applied_at timestamptz
);
alter table public.revive_tpls enable row level security;
alter table public.revive_tpls force row level security;
revoke all on table public.revive_tpls from public, anon, authenticated;
revoke all on sequence public.revive_tpls_id_seq from public, anon, authenticated;

create or replace function private.rv_flow(p_grp text) returns text language sql immutable set search_path = '' as $$
  select case p_grp when 'met' then 'revive_met' when 'nomeet' then 'revive_nomeet' when 'noowner' then 'revive_web' when 'other' then 'revive_other' end
$$;

-- managers: check the text and book a template name. Returns what the edge function submits.
create or replace function public.revive_tpl_prep(p_grp text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fl text; b text; v text[] := '{}'; m text; t text; nm text; rid bigint; i int;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  fl := private.rv_flow(p_grp);
  if fl is null then raise exception 'bad_group'; end if;
  b := btrim(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E' \n\t');
  b := regexp_replace(b, E'\n{3,}', E'\n\n', 'g');
  if length(b) < 20 then raise exception 'too_short'; end if;
  if length(b) > 900 then raise exception 'too_long'; end if;
  if b ~ E'\t' or b ~ ' {4,}' then raise exception 'bad_spaces'; end if;
  if b ~ '\{\{|\}\}' then raise exception 'bad_var'; end if;
  -- only {first} / {rep}, each at most once, not at the very start or end (Meta rules)
  for t in select (regexp_matches(b, '\{([^}]*)\}', 'g'))[1] loop
    if t not in ('first', 'rep') then raise exception 'bad_var'; end if;
    if t = any(v) then raise exception 'dup_var'; end if;
    v := v || t;
  end loop;
  if b ~ '^\{(first|rep)\}' or b ~ '\{(first|rep)\}[[:space:][:punct:]]*$' then raise exception 'var_edge'; end if;
  if exists (select 1 from public.revive_tpls where flow = fl and ((status = 'PENDING' and at > now() - interval '7 days') or (status = 'SUBMITTING' and at > now() - interval '10 minutes'))) then
    raise exception 'pending_exists';
  end if;
  m := b;
  for i in 1 .. coalesce(array_length(v, 1), 0) loop m := replace(m, '{' || v[i] || '}', '{{' || i || '}}'); end loop;
  nm := 'myside_rv_' || p_grp || '_' || to_char(now() at time zone 'Asia/Jerusalem', 'YYMMDDHH24MISS');
  insert into public.revive_tpls(grp, flow, name, body, vars, meta_text, by_uid) values (p_grp, fl, nm, b, v, m, auth.uid()) returning id into rid;
  insert into public.audit_log(actor_id, action, table_name, record_id, details)
  values (auth.uid(), 'insert', 'revive_tpls', rid::text, jsonb_build_object('grp', p_grp, 'name', nm));
  return jsonb_build_object('id', rid, 'name', nm, 'meta_text', m, 'vars', to_jsonb(v), 'flow', fl);
end $$;
revoke all on function public.revive_tpl_prep(text, text) from public, anon;
grant execute on function public.revive_tpl_prep(text, text) to authenticated;

-- service role only (edge function): record Meta's answer; APPROVED switches the group's step to the new text.
create or replace function public.revive_tpl_set_status(p_id bigint, p_status text, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.revive_tpls; st text := upper(coalesce(p_status, ''));
begin
  select * into r from public.revive_tpls where id = p_id for update;
  if not found then return 'missing'; end if;
  if st not in ('PENDING', 'APPROVED', 'REJECTED', 'FAILED', 'PAUSED', 'DISABLED') then st := 'PENDING'; end if;
  update public.revive_tpls set status = st, reason = nullif(left(coalesce(p_reason, ''), 300), ''), checked_at = now() where id = p_id;
  if st = 'APPROVED' and r.applied_at is null then
    -- a newer approved edit of the same group may already be live: never go back to an older one
    if not exists (select 1 from public.revive_tpls where flow = r.flow and applied_at is not null and id > r.id) then
      update public.auto_steps set body = r.body, tpl = r.name, tpl_vars = r.vars where flow = r.flow and n = 1;
      update public.revive_tpls set applied_at = now() where id = p_id;
      insert into public.audit_log(actor_id, action, table_name, record_id, details)
      values (r.by_uid, 'update', 'auto_steps', r.flow, jsonb_build_object('tpl', r.name, 'from', 'revive_tpls'));
      return 'applied';
    end if;
  end if;
  return st;
end $$;
revoke all on function public.revive_tpl_set_status(bigint, text, text) from public, anon, authenticated;
grant execute on function public.revive_tpl_set_status(bigint, text, text) to service_role;

-- managers: per group the text in use now + the latest edit and its Meta status
create or replace function public.revive_tpls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(g.grp, jsonb_build_object(
           'body', s.body, 'tpl', s.tpl,
           'edit', (select jsonb_build_object('id', t.id, 'status', t.status, 'reason', t.reason, 'body', t.body, 'at', t.at,
                      'applied', t.applied_at is not null, 'by', (select p.full_name from public.profiles p where p.id = t.by_uid))
                    from public.revive_tpls t where t.flow = s.flow order by t.id desc limit 1))), '{}')
    into res
  from (values ('met'), ('nomeet'), ('noowner'), ('other')) g(grp)
  join public.auto_steps s on s.flow = private.rv_flow(g.grp) and s.n = 1;
  return res;
end $$;
revoke all on function public.revive_tpls() from public, anon;
grant execute on function public.revive_tpls() to authenticated;

-- service role only (edge function sync): the edits still waiting for Meta
create or replace function public.revive_tpls_open() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'status', status) order by id), '[]')
  from public.revive_tpls where status in ('SUBMITTING', 'PENDING', 'PAUSED') and at > now() - interval '30 days'
$$;
revoke all on function public.revive_tpls_open() from public, anon, authenticated;
grant execute on function public.revive_tpls_open() to service_role;

notify pgrst, 'reload schema';
