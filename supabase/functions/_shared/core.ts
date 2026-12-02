// Shared helpers for Sales Core Edge Functions. Secrets come ONLY from Deno.env (Edge Function secrets).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('SITE_URL') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-intake-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}
// Client acting as the caller: every query goes through RLS.
export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function normalizePhone(p: string | null | undefined): string | null {
  const d = (p ?? '').replace(/[^0-9+]/g, '');
  return d.length >= 9 ? d : null;
}
// Israeli local 05x -> 9725x for WhatsApp; other numbers must already be international.
export function waNumber(p: string): string {
  const d = p.replace(/\D/g, '');
  return d.startsWith('0') ? '972' + d.slice(1) : d;
}

export function render(body: string, vars: Record<string, string | undefined>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k) => vars[k] ?? '');
}

export type Lead = { id: string; full_name: string; phone: string | null; email: string | null; owner_id: string | null };

export async function templateVars(db: SupabaseClient, lead: Lead, meetingId?: string | null) {
  const { data: s } = await db.from('settings').select('business_name, timezone').single();
  const vars: Record<string, string | undefined> = {
    first_name: lead.full_name.split(/\s+/)[0], full_name: lead.full_name, business: s?.business_name,
  };
  if (lead.owner_id) {
    const { data: o } = await db.from('profiles').select('full_name, phone').eq('id', lead.owner_id).single();
    vars.owner_name = o?.full_name; vars.owner_phone = o?.phone ?? undefined;
  }
  if (meetingId) {
    const { data: m } = await db.from('meetings').select('starts_at, location').eq('id', meetingId).single();
    if (m) {
      const d = new Date(m.starts_at), tz = s?.timezone ?? 'Asia/Jerusalem';
      vars.meeting_day = d.toLocaleDateString('he-IL', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'numeric' });
      vars.meeting_time = d.toLocaleTimeString('he-IL', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
      vars.meeting_location = m.location ?? '';
    }
  }
  return vars;
}

type SendResult = { status: 'sent' | 'failed' | 'test'; provider_id?: string; error?: string };

// Channel adapters. Add providers here; the provider name comes from the integrations table.
export async function sendMessage(db: SupabaseClient, channel: string, to: { phone?: string | null; email?: string | null },
  text: string, tpl?: { provider_template_name?: string | null; subject?: string | null }): Promise<SendResult> {
  const { data: integ } = await db.from('integrations').select('provider, enabled, config').eq('key', channel).maybeSingle();
  if (!integ?.enabled) return { status: 'failed', error: `${channel} integration is off` };
  // Test mode: everything goes to one internal number/address until the business approves going live.
  const testTo = integ.config?.test_to as string | undefined;

  if (channel === 'whatsapp' && integ.provider === 'meta_cloud') {
    const phone = testTo ?? to.phone;
    if (!phone) return { status: 'failed', error: 'no phone' };
    const token = Deno.env.get('WHATSAPP_TOKEN'), pid = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? integ.config?.phone_number_id;
    if (!token || !pid) return { status: 'failed', error: 'WhatsApp secrets missing' };
    const body = tpl?.provider_template_name
      ? { messaging_product: 'whatsapp', to: waNumber(phone), type: 'template',
          template: { name: tpl.provider_template_name, language: { code: integ.config?.language ?? 'he' },
                      components: [{ type: 'body', parameters: [{ type: 'text', text }] }] } }
      : { messaging_product: 'whatsapp', to: waNumber(phone), type: 'text', text: { body: text } };
    const r = await fetch(`https://graph.facebook.com/v21.0/${pid}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { status: 'failed', error: JSON.stringify(j).slice(0, 300) };
    return { status: testTo ? 'test' : 'sent', provider_id: j?.messages?.[0]?.id };
  }

  if (channel === 'email' && integ.provider === 'resend') {
    const email = testTo ?? to.email;
    if (!email) return { status: 'failed', error: 'no email' };
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) return { status: 'failed', error: 'RESEND_API_KEY missing' };
    const { data: s } = await db.from('settings').select('email_from_name, email_from_address').single();
    if (!s?.email_from_address) return { status: 'failed', error: 'sender address not set in settings' };
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${s.email_from_name} <${s.email_from_address}>`, to: [email], subject: tpl?.subject ?? s.email_from_name,
                             html: `<div dir="rtl" style="font-family:Arial,sans-serif;white-space:pre-wrap">${text.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!))}</div>` }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { status: 'failed', error: JSON.stringify(j).slice(0, 300) };
    return { status: testTo ? 'test' : 'sent', provider_id: j?.id };
  }
  return { status: 'failed', error: `no adapter for ${channel}/${integ.provider}` };
}
