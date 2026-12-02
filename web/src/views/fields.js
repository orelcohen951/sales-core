// Inputs for custom fields, driven by the custom_fields configuration.
import { h, select } from '../ui.js';
import { stage } from '../app.js';

export function customInput(f, value, onChange) {
  const set = v => onChange(f.key, v);
  switch (f.type) {
    case 'textarea': return h('textarea', { rows: 3, onchange: e => set(e.target.value || null) }, value ?? '');
    case 'number': return h('input', { type: 'number', inputmode: 'decimal', value: value ?? '', onchange: e => set(e.target.value === '' ? null : Number(e.target.value)) });
    case 'date': return h('input', { type: 'date', value: value ?? '', onchange: e => set(e.target.value || null) });
    case 'bool': return h('select', { onchange: e => set(e.target.value === '' ? null : e.target.value === 'true') },
      h('option', { value: '' }, '—'), h('option', { value: 'true', selected: value === true }, 'כן'), h('option', { value: 'false', selected: value === false }, 'לא'));
    case 'select': return select([['', '—'], ...f.options.map(o => [o, o])], value ?? '', { onchange: e => set(e.target.value || null) });
    case 'multiselect': {
      const cur = new Set(value || []);
      return h('div', { class: 'multi' }, f.options.map(o => h('label', { class: 'pill' + (cur.has(o) ? ' on' : '') },
        h('input', { type: 'checkbox', checked: cur.has(o), onchange: e => {
          e.target.checked ? cur.add(o) : cur.delete(o); e.target.parentElement.classList.toggle('on', e.target.checked); set([...cur]);
        } }), o)));
    }
    case 'phone': return h('input', { type: 'tel', dir: 'ltr', value: value ?? '', onchange: e => set(e.target.value || null) });
    case 'email': return h('input', { type: 'email', dir: 'ltr', value: value ?? '', onchange: e => set(e.target.value || null) });
    case 'url': return h('input', { type: 'url', dir: 'ltr', value: value ?? '', onchange: e => set(e.target.value || null) });
    default: return h('input', { type: 'text', value: value ?? '', onchange: e => set(e.target.value || null) });
  }
}

export function displayValue(f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (f.type === 'bool') return v ? 'כן' : 'לא';
  if (Array.isArray(v)) return v.join(', ');
  if (f.type === 'number') return Number(v).toLocaleString('he-IL');
  return String(v);
}

export const requiredHint = f => f.required_from_stage ? `חובה משלב "${stage(f.required_from_stage)?.label || f.required_from_stage}"` : null;
