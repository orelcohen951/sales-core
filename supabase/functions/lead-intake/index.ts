// Generic lead webhook: forms, landing pages, Zapier/Make, ad platforms.
// POST JSON {full_name|name, phone, email?, source?, custom?} with header x-intake-secret: <LEAD_INTAKE_SECRET>.
// A phone already in the system is NOT duplicated: it is logged as a re-inquiry on the existing card.
import { cors, json, serviceClient, timingSafeEqual, normalizePhone } from '../_shared/core.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!timingSafeEqual(req.headers.get('x-intake-secret') ?? '', Deno.env.get('LEAD_INTAKE_SECRET') ?? '')) return json({ error: 'unauthorized' }, 401);

  const b = await req.json().catch(() => null);
  if (!b) return json({ error: 'bad json' }, 400);
  const full_name = String(b.full_name ?? b.name ?? '').trim().slice(0, 200);
  const phone = normalizePhone(b.phone);
  const email = b.email ? String(b.email).trim().toLowerCase().slice(0, 200) : null;
  if (!full_name || (!phone && !email)) return json({ error: 'name and phone or email required' }, 400);

  const db = serviceClient();
  let source: string | null = null;
  if (b.source) {
    const { data } = await db.from('sources').select('key').eq('key', String(b.source)).maybeSingle();
    source = data?.key ?? null;
  }
  const existing = phone
    ? await db.from('leads').select('id').eq('phone', phone).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
    : await db.from('leads').select('id').eq('email', email).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (existing.data) {
    await db.rpc('lead_reinquiry', { p_lead: existing.data.id, p_source: source });
    return json({ ok: true, id: existing.data.id, duplicate: true });
  }
  // custom fields: keep only known keys, the DB validates types
  const { data: fields } = await db.from('custom_fields').select('key').eq('active', true);
  const known = new Set((fields ?? []).map((f: { key: string }) => f.key));
  const custom = Object.fromEntries(Object.entries(b.custom ?? {}).filter(([k]) => known.has(k)));

  const { data, error } = await db.from('leads').insert({ full_name, phone, email, source, custom }).select('id').single();
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, id: data.id });
});
