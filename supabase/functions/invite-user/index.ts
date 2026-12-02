// Invite a team member (caller needs the manage_users permission). Sends the Supabase invite email.
import { cors, json, serviceClient, userClient } from '../_shared/core.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const me = userClient(req);
  const { data: allowed } = await me.rpc('has_perm', { p: 'manage_users' });
  if (!allowed) return json({ error: 'אין הרשאה' }, 403);

  const { email, full_name, role } = await req.json().catch(() => ({}));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email ?? '') || !full_name || !role) return json({ error: 'חסר מייל, שם או תפקיד' }, 400);
  const db = serviceClient();
  const { data: r } = await db.from('roles').select('key').eq('key', role).maybeSingle();
  if (!r) return json({ error: 'תפקיד לא קיים' }, 400);

  const { data: s } = await db.from('settings').select('site_url').single();
  const { data, error } = await db.auth.admin.inviteUserByEmail(email.toLowerCase(), {
    data: { full_name }, redirectTo: s?.site_url ?? undefined });
  if (error) return json({ error: error.message }, 400);
  const { error: e2 } = await db.from('profiles').insert({ id: data.user.id, full_name, email: email.toLowerCase(), role });
  if (e2) return json({ error: e2.message }, 400);
  await db.from('audit_log').insert({ actor_id: (await me.auth.getUser()).data.user?.id, action: 'invite_user', table_name: 'profiles', row_id: data.user.id, details: { email, role } });
  return json({ ok: true, id: data.user.id });
});
