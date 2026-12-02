// Runs due automation jobs (schedule every 5 minutes with pg_cron / Supabase Cron, service role).
// Every automation is created OFF; integrations can run in test mode (config.test_to) before going live.
import { json, serviceClient, render, templateVars, sendMessage, timingSafeEqual } from '../_shared/core.ts';

Deno.serve(async (req) => {
  const auth = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!timingSafeEqual(auth, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')) return json({ error: 'unauthorized' }, 401);
  const db = serviceClient();
  const { data: settings } = await db.from('settings').select('features').single();
  if (!settings?.features?.automations) return json({ ok: true, skipped: 'automations feature off' });

  const { data: jobs, error } = await db.rpc('claim_automation_jobs', { p_limit: 50 });
  if (error) return json({ error: error.message }, 500);
  const out: Record<string, number> = {};
  for (const job of jobs ?? []) {
    let result = 'skipped';
    try {
      const { data: a } = await db.from('automations').select('*, message_templates(*)').eq('key', job.automation_key).single();
      const { data: lead } = await db.from('leads').select('id, full_name, phone, email, owner_id, deleted_at, stage').eq('id', job.lead_id).single();
      const tpl = a?.message_templates;
      if (!a?.active) result = 'automation off';
      else if (!lead || lead.deleted_at) result = 'lead gone';
      else if (a.trigger === 'stage_entered' && a.stage && lead.stage !== a.stage) result = 'stage changed';
      else if (!tpl?.active) result = 'template off';
      else {
        const text = render(tpl.body, await templateVars(db, lead, job.meeting_id));
        const r = await sendMessage(db, tpl.channel, lead, text, tpl);
        await db.from('messages').insert({ lead_id: lead.id, channel: tpl.channel, direction: 'out', body: text, template_key: tpl.key,
                                           status: r.status, provider_id: r.provider_id, error: r.error });
        result = r.status === 'failed' ? `failed: ${r.error}` : r.status;
      }
    } catch (e) { result = `error: ${(e as Error).message}`.slice(0, 300); }
    await db.from('automation_queue').update({ done_at: new Date().toISOString(), result }).eq('id', job.id);
    out[result] = (out[result] ?? 0) + 1;
  }
  return json({ ok: true, processed: jobs?.length ?? 0, results: out });
});
