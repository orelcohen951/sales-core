// The system's people are "role slots": each slot carries behaviour (who gets new leads, who closes,
// who handles collections...). A business maps each slot to a real person, or leaves it out.
// `forms` = how the original person's name appears in the UI texts (with the Hebrew prefixes that are safe to touch).
export const SLOTS = {
  orel:   { role: 'מנהל מערך מכירות (מנהל ראשי)', login: 'orel', forms: [{ text: 'אוראל כהן', full: true, prefixes: [''] }, { text: 'אוראל', prefixes: ['', 'ל', 'ו', 'ש', 'מ'] }] },
  or:     { role: 'בעל העסק', login: 'or', forms: [{ text: 'אור דמרי', full: true, prefixes: ['', 'ל', 'ו'] },
                                       { text: 'אור', prefixes: ['', 'ל', 'ש', 'ו'], skipFiles: ['purchase-req.js', 'pj-rayk-data.js'] }] },
  dana:   { role: 'איש/אשת מכירות (פגישות)', login: 'mor', forms: [{ text: 'מור', prefixes: ['', 'ל', 'ו'] }] },
  yossi:  { role: 'סגירות / תכנון פיננסי', login: 'snir', forms: [{ text: 'שניר', prefixes: ['', 'ל', 'ו', 'מ', 'ב', 'ש', 'וה', 'ול'] }] },
  michal: { role: 'מתאם/ת + מכירות (תפקיד כפול)', login: 'shon', forms: [{ text: 'שון הררי', full: true, prefixes: ['', 'ל', 'ו'] },
                                       { text: 'שון', prefixes: ['', 'ו', 'ל', 'מה'] }] },
  shiran: { role: 'מתאמת פגישות (מקבלת לידים חדשים)', login: 'tamara', forms: [{ text: 'תמרה', prefixes: ['', 'ל', 'ו', 'ש', 'מ'] }] },
  mark:   { role: 'איש שטח / נכסים', forms: [{ text: 'מארק מריאנסקי', full: true, prefixes: [''] },
                                       { text: 'מארק', prefixes: ['', 'ל', 'ו', 'מ', 'ש', 'כש'] }] },
  nona:   { role: 'גבייה', forms: [{ text: 'נונה', prefixes: ['', 'ל', 'ו', 'ול'] }] },
  tohar:  { role: 'מנהלת משרד', forms: [{ text: 'טוהר', prefixes: ['', 'ל', 'ו', 'ול', 'מ'] }] },
  kobi:   { role: 'פרויקטים / יד ראשונה', forms: [{ text: 'קובי', prefixes: ['', 'ו', 'ל'] }] },
};

// Everything business-specific that a new business changes lives in businesses/<slug>.json.
// Missing optional fields fall back to neutral placeholders (never to the original business).
export function businessDefaults(cfg) {
  const b = cfg.brand || {}, l = cfg.links || {};
  const domain = b.domain || `${cfg.slug}.example`;
  return {
    domain,
    email: b.email || `office@${domain}`,
    phone: b.phone || '03-0000000',
    app: (l.app || `https://app.${domain}`).replace(/\/$/, ''),
    vsl: (l.vsl || `https://${domain}/vsl`).replace(/\/$/, ''),
    project_vsl: (l.project_vsl || l.vsl || `https://${domain}/vsl`).replace(/\/$/, ''),
    marketing: (l.marketing || `https://${domain}`).replace(/\/$/, ''),
    // ids used for browser storage keys and WhatsApp (Meta) template names
    key: cfg.slug,
    tpl: (b.wa_template_prefix || cfg.slug).replace(/-/g, '_'),
  };
}

// Brand strings in the original UI -> config fields. Order matters: specific strings first.
// Each entry: [original text, (brand, defaults) => replacement]
export const BRAND_STRINGS = [
  // contact details of the original business
  ['Myside2021@gmail.com', (b, d) => d.email],
  ['055-9729374', (b, d) => d.phone],
  // original business links (landing pages, app host, marketing flow)
  ['https://vslpage.myside2021.workers.dev', (b, d) => d.vsl],
  ['https://gat.myside.co.il/vsl', (b, d) => d.vsl],
  ['https://avo.myside.co.il/vsl', (b, d) => d.project_vsl],
  ['https://myside-live.pages.dev', (b, d) => d.app],
  ['https://myside-marketing-flow.base44.app', (b, d) => d.marketing],
  ['bit.me/myside-199', (b, d) => `${d.domain}/pay`],
  ['https://pay…/myside', (b, d) => `https://pay…/${d.key}`],
  // short links in message templates (myside.co.il/q, /b/<id>, /r/<code>)
  ['myside.co.il', (b, d) => d.domain],
  // WhatsApp template names (must match the names approved in the business's own Meta account)
  ['myside_', (b, d) => d.tpl + '_'],
  // display names
  ['MY SIDE', b => b.latin_upper || b.name.toUpperCase()],
  ['My Side', b => b.name],
  ['MySide', b => b.name.replace(/\s+/g, '')],
  ['מיי סייד', b => b.name_he || b.name],
  // WhatsApp provider (My Side uses Bulldog); label is configurable per business
  ['בולדוג', b => b.wa_provider_he || 'ספק הוואטסאפ'],
  ['Bulldog', b => b.wa_provider || 'WhatsApp API'],
  // external CRM My Side syncs from (Fireberry)
  ['פיירברי', b => b.crm_he || 'מערכת ה-CRM'],
  ['Fireberry', b => b.crm || 'CRM'],
  // "Myside" spelling used in message texts ("שלום מMyside", "חברת Myside")
  ['Myside', b => b.name.replace(/\s+/g, '')],
  // anything left in lowercase is an internal id (storage keys, file names): use the slug
  ['myside', (b, d) => d.key],
];

// The build fails if any of these survive in the output, so no original branding leaks to a new business.
export const LEAK_RE = /my\s?side|מיי סייד|055-?9729374/gi;
export const ORIGINAL_LOGO_MARK = '\u0000never\u0000'; // logo is replaced by regex below
export const LOGO_RE = /data:image\/png;base64,iVBORw0KGgoAAAANSUhEUgAAAaQAAADCCAY[A-Za-z0-9+/=]+/g;

export function validate(cfg) {
  const e = [];
  if (!/^[a-z0-9-]{3,40}$/.test(cfg.slug || '')) e.push('slug: lowercase letters, digits, dashes');
  if (!cfg.brand?.name) e.push('brand.name is required');
  for (const slot of Object.keys(SLOTS)) {
    const p = cfg.people?.[slot];
    if (!p?.name) e.push(`people.${slot}.name is required (use a placeholder if the slot is unused)`);
  }
  for (const k of Object.keys(cfg.people || {})) if (!SLOTS[k]) e.push(`people.${k}: unknown slot`);
  const s = JSON.stringify(cfg);
  if (/sk-ant-|service_role|eyJhbGciOi[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZ/.test(s)) e.push('config contains a secret key: never put secrets here');
  if (cfg.supabase?.url && !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cfg.supabase.url)) e.push('supabase.url must be https://<ref>.supabase.co');
  if (cfg.brand?.domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cfg.brand.domain)) e.push('brand.domain: a bare domain like mybiz.co.il (no https://)');
  if (cfg.brand?.wa_template_prefix && !/^[a-z0-9_]+$/.test(cfg.brand.wa_template_prefix)) e.push('brand.wa_template_prefix: lowercase letters, digits, underscores');
  for (const [k, v] of Object.entries(cfg.links || {})) if (!/^https:\/\//.test(v)) e.push(`links.${k} must start with https://`);
  return e;
}
