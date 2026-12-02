-- Sales Core: permission helpers + row level security.
begin;

-- ---------------------------------------------------------------------------
-- Helpers (private schema: not exposed through the API)
-- ---------------------------------------------------------------------------
create or replace function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select not (select require_mfa from public.settings where id = 1)
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

create or replace function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active)
$$;

-- The gate every policy uses.
create or replace function private.ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and private.mfa_ok()
$$;

create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active
$$;

-- Role 'admin' always has every permission, whatever its list says.
create or replace function private.has_perm(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.ok() and exists (
    select 1 from public.profiles pr join public.roles r on r.key = pr.role
    where pr.id = auth.uid() and pr.active and (r.key = 'admin' or p = any(r.permissions)))
$$;

create or replace function private.can_see_lead(l uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.ok() and (
       private.has_perm('see_all')
    or exists (select 1 from public.leads x where x.id = l and auth.uid() in (x.owner_id, x.coordinator_id))
    or exists (select 1 from public.meetings m where m.lead_id = l and m.status <> 'cancelled' and m.owner_id = auth.uid())
    or exists (select 1 from public.meetings m join public.meeting_guests g on g.meeting_id = m.id
               where m.lead_id = l and g.user_id = auth.uid())
    or exists (select 1 from public.lead_access a where a.lead_id = l and a.user_id = auth.uid()))
$$;

create or replace function private.can_edit_lead(l uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_see_lead(l)
$$;
-- Note: anyone who may see a card may work on it (notes, tasks, stage). Ownership
-- changes are restricted separately by the guard trigger (perm 'assign').

grant execute on function private.ok(), private.has_perm(text), private.can_see_lead(uuid),
  private.can_edit_lead(uuid), private.my_role(), private.mfa_ok(), private.is_active() to authenticated;

-- ---------------------------------------------------------------------------
-- Enable + force RLS everywhere
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','permissions','roles','stages','lost_reasons','sources','products',
    'custom_fields','routing_rules','message_templates','automations','integrations','profiles','targets',
    'leads','lead_access','notes','tasks','meetings','meeting_guests','deals','messages','automation_queue',
    'activities','delete_requests','booking_links','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Configuration: readable by every active user, writable with manage_settings
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','permissions','roles','stages','lost_reasons','sources','products',
    'custom_fields','routing_rules','message_templates','automations','integrations']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy cfg_read on public.%I for select to authenticated using (private.ok())', t);
    if t <> 'permissions' then
      execute format('grant insert, update, delete on public.%I to authenticated', t);
      execute format('create policy cfg_write on public.%I for all to authenticated using (private.has_perm(%L)) with check (private.has_perm(%L))',
                     t, 'manage_settings', 'manage_settings');
    end if;
  end loop;
end $$;
-- Settings row may be updated, never inserted/deleted from the API.
revoke insert, delete on public.settings from authenticated;
-- Role changes are user management, not settings.
drop policy cfg_write on public.roles;
create policy roles_write on public.roles for all to authenticated
  using (private.has_perm('manage_users')) with check (private.has_perm('manage_users'));
grant usage on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles: team list visible to all; edits via RPC (manage_users) or own name/phone
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, color) on public.profiles to authenticated;
create policy prof_read on public.profiles for select to authenticated using (private.ok());
create policy prof_self on public.profiles for update to authenticated
  using (private.ok() and id = auth.uid()) with check (id = auth.uid());

grant select, insert, update, delete on public.targets to authenticated;
create policy tgt_read on public.targets for select to authenticated
  using (private.ok() and (user_id = auth.uid() or user_id is null or private.has_perm('see_reports')));
create policy tgt_write on public.targets for all to authenticated
  using (private.has_perm('manage_settings')) with check (private.has_perm('manage_settings'));

-- ---------------------------------------------------------------------------
-- Leads + everything hanging off a lead
-- ---------------------------------------------------------------------------
grant select, insert, update on public.leads to authenticated;   -- no delete: soft delete via RPC
create policy leads_read on public.leads for select to authenticated
  using (deleted_at is null and private.can_see_lead(id));
create policy leads_insert on public.leads for insert to authenticated
  with check (private.ok() and deleted_at is null);
create policy leads_update on public.leads for update to authenticated
  using (deleted_at is null and private.can_edit_lead(id)) with check (deleted_at is null);

grant select on public.lead_access to authenticated;
create policy la_read on public.lead_access for select to authenticated
  using (private.ok() and (user_id = auth.uid() or private.has_perm('see_all')));

grant select, insert, delete on public.notes to authenticated;
create policy notes_read on public.notes for select to authenticated using (private.can_see_lead(lead_id));
create policy notes_ins on public.notes for insert to authenticated
  with check (author_id = auth.uid() and private.can_edit_lead(lead_id));
create policy notes_del on public.notes for delete to authenticated
  using (private.ok() and author_id = auth.uid() and created_at > now() - interval '15 minutes');

grant select, insert, update, delete on public.tasks to authenticated;
create policy tasks_read on public.tasks for select to authenticated
  using (private.ok() and (assignee_id = auth.uid() or created_by = auth.uid() or private.has_perm('see_all')
         or (lead_id is not null and private.can_see_lead(lead_id))));
create policy tasks_ins on public.tasks for insert to authenticated
  with check (private.ok() and (lead_id is null or private.can_edit_lead(lead_id)));
create policy tasks_upd on public.tasks for update to authenticated
  using (private.ok() and (assignee_id = auth.uid() or created_by = auth.uid() or private.has_perm('edit_all')));
create policy tasks_del on public.tasks for delete to authenticated
  using (private.ok() and (created_by = auth.uid() or private.has_perm('edit_all')));

-- Calendar: everyone sees everyone's busy times (title shown), so meetings can be booked.
grant select, insert, update on public.meetings to authenticated;
create policy meet_read on public.meetings for select to authenticated using (private.ok());
create policy meet_ins on public.meetings for insert to authenticated
  with check (private.ok() and (owner_id = auth.uid() or private.has_perm('book_for_others'))
              and (lead_id is null or private.can_edit_lead(lead_id)));
create policy meet_upd on public.meetings for update to authenticated
  using (private.ok() and (owner_id = auth.uid() or created_by = auth.uid() or private.has_perm('book_for_others')));

grant select, insert, delete on public.meeting_guests to authenticated;
create policy mg_read on public.meeting_guests for select to authenticated using (private.ok());
create policy mg_write on public.meeting_guests for all to authenticated
  using (private.ok() and exists (select 1 from public.meetings m where m.id = meeting_id
         and (m.owner_id = auth.uid() or m.created_by = auth.uid() or private.has_perm('book_for_others'))))
  with check (private.ok() and exists (select 1 from public.meetings m where m.id = meeting_id
         and (m.owner_id = auth.uid() or m.created_by = auth.uid() or private.has_perm('book_for_others'))));

-- Money: only see_finance, or the lead's owner for their own deals.
grant select, insert, update on public.deals to authenticated;
create policy deals_read on public.deals for select to authenticated
  using (private.has_perm('see_finance') or (private.can_see_lead(lead_id)
         and exists (select 1 from public.leads l where l.id = lead_id and l.owner_id = auth.uid())));
create policy deals_write on public.deals for insert to authenticated
  with check (private.can_edit_lead(lead_id));
create policy deals_upd on public.deals for update to authenticated
  using (private.has_perm('see_finance') or (private.can_edit_lead(lead_id)
         and exists (select 1 from public.leads l where l.id = lead_id and l.owner_id = auth.uid())));

grant select on public.messages to authenticated;          -- written by Edge Functions only
create policy msg_read on public.messages for select to authenticated
  using (lead_id is not null and private.can_see_lead(lead_id));

grant select on public.activities to authenticated;        -- written by triggers only
create policy act_read on public.activities for select to authenticated using (private.can_see_lead(lead_id));

grant select, insert on public.delete_requests to authenticated;
create policy dr_read on public.delete_requests for select to authenticated
  using (private.ok() and (requested_by = auth.uid() or private.has_perm('approve_delete')));
create policy dr_ins on public.delete_requests for insert to authenticated
  with check (requested_by = auth.uid() and private.can_see_lead(lead_id));

grant select, insert, update on public.booking_links to authenticated;
create policy bl_read on public.booking_links for select to authenticated
  using (private.ok() and (user_id = auth.uid() or private.has_perm('book_for_others')));
create policy bl_write on public.booking_links for insert to authenticated
  with check (private.ok() and (user_id = auth.uid() or private.has_perm('book_for_others')));
create policy bl_upd on public.booking_links for update to authenticated
  using (private.ok() and (user_id = auth.uid() or private.has_perm('book_for_others')));

-- automation_queue: no API access at all (service role only).

grant select on public.audit_log to authenticated;
create policy audit_read on public.audit_log for select to authenticated using (private.has_perm('manage_users'));

commit;
