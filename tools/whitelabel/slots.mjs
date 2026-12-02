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

// Brand strings in the original UI -> config.brand fields
export const BRAND_STRINGS = [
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
];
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
  return e;
}
