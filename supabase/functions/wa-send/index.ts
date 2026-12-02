// Send a WhatsApp/email message to a lead from the card. The caller must be able to see the lead (RLS).
import { cors, json, serviceClient, userClient, render, templateVars, sendMessage } from '../_shared/core.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const me = userClient(req);
  const { lead_id, template_key, text, channel = 'whatsapp' } = await req.json().catch(() => ({}));
  const { data: lead } = await me.from('leads').select('id, full_name, phone, email, owner_id').eq('id', lead_id).maybeSingle();
  if (!lead) return json({ error: 'אין גישה ללקוח' }, 403);
  const db = serviceClient();
  let body = String(text ?? '').trim(), tpl = null;
  if (template_key) {
    const { data } = await db.from('message_templates').select('*').eq('key', template_key).eq('active', true).maybeSingle();
    if (!data) return json({ error: 'תבנית לא קיימת' }, 400);
    tpl = data; body = render(data.body, await templateVars(db, lead));
  }
  if (!body) return json({ error: 'הודעה ריקה' }, 400);
  const ch = tpl?.channel ?? channel;
  const r = await sendMessage(db, ch, lead, body, tpl ?? undefined);
  const uid = (await me.auth.getUser()).data.user?.id;
  await db.from('messages').insert({ lead_id, channel: ch, direction: 'out', body, template_key: tpl?.key, status: r.status,
                                     provider_id: r.provider_id, error: r.error, created_by: uid });
  return r.status === 'failed' ? json({ error: r.error }, 502) : json({ ok: true, status: r.status });
});
