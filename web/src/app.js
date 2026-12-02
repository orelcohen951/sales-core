// Shared app state: the api, the loaded configuration and small lookups.
export const app = {
  api: null,
  cfg: null,         // result of api.loadConfig()
  route: [],
};

export const can = p => !!app.cfg?.me?.permissions?.includes(p);
export const me = () => app.cfg?.me;
export const stage = k => app.cfg.stages.find(s => s.key === k);
export const openStages = () => app.cfg.stages.filter(s => s.active);
export const person = id => app.cfg.people.find(p => p.id === id);
export const personName = id => person(id)?.full_name || 'לא משויך';
export const sourceLabel = k => app.cfg.sources.find(s => s.key === k)?.label || k || '';
export const lostLabel = k => app.cfg.lost_reasons.find(s => s.key === k)?.label || k || '';
export const feature = k => !!app.cfg?.settings?.features?.[k];
export const activeFields = () => app.cfg.custom_fields.filter(f => f.active);
export const go = hash => { location.hash = hash; };

export function applyBranding(b) {
  const c = b.colors || {};
  const r = document.documentElement.style;
  if (c.primary) r.setProperty('--primary', c.primary);
  if (c.accent) r.setProperty('--accent', c.accent);
  if (c.bg) r.setProperty('--bg', c.bg);
  document.documentElement.dir = (b.locale || 'he') === 'he' ? 'rtl' : 'ltr';
  document.documentElement.lang = b.locale || 'he';
  document.title = b.short_name || b.business_name || 'CRM';
}

// Value is "empty" for required-field purposes (same rule as the database).
export const isEmpty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
export function missingFor(lead, stageKey) {
  const st = stage(stageKey);
  if (!st || st.kind === 'lost') return [];
  return activeFields().filter(f => f.required_from_stage && (stage(f.required_from_stage)?.sort ?? 1e9) <= st.sort && isEmpty(lead.custom?.[f.key]));
}
