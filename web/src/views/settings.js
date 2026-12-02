// Settings (stage 2): everything business-specific is edited here, nothing is hard-coded.
import { h, clear, select, field, input, modal, toast, errMsg, confirmBox, slugKey, monthKey, fmtDT, chip } from '../ui.js';
import { app, can, me, applyBranding, personName, stage, go } from '../app.js';

const TABS = [
  ['business', 'עסק ומיתוג', 'manage_settings'], ['roles', 'תפקידים והרשאות', 'manage_users'], ['users', 'משתמשים', 'manage_users'],
  ['stages', 'שלבי מכירה', 'manage_settings'], ['fields', 'שדות בכרטיס', 'manage_settings'], ['lists', 'מקורות וסיבות אובדן', 'manage_settings'],
  ['products', 'מוצרים ומחירים', 'manage_settings'], ['routing', 'חלוקת לידים', 'manage_settings'], ['targets', 'יעדים', 'manage_settings'],
  ['messages', 'תבניות ואוטומציות', 'manage_settings'], ['integrations', 'חיבורים', 'manage_settings'], ['booking', 'קישור קביעה עצמית', null],
  ['deletes', 'בקשות מחיקה', 'approve_delete'], ['audit', 'יומן שינויים', 'manage_users'],
];
const FIELD_TYPES = [['text', 'טקסט'], ['textarea', 'טקסט ארוך'], ['number', 'מספר'], ['date', 'תאריך'], ['select', 'בחירה אחת'], ['multiselect', 'בחירה מרובה'],
  ['bool', 'כן/לא'], ['phone', 'טלפון'], ['email', 'מייל'], ['url', 'קישור']];
const TRIGGERS = [['lead_created', 'ליד חדש נכנס'], ['stage_entered', 'ליד נכנס לשלב'], ['meeting_booked', 'נקבעה פגישה'], ['meeting_reminder', 'תזכורת לפני פגישה']];

const reloadCfg = async () => { app.cfg = await app.api.loadConfig(); applyBranding(app.cfg.settings); };
const run = async (fn, msg = 'נשמר') => { try { await fn(); await reloadCfg(); toast(msg); return true; } catch (e) { toast(errMsg(e), 'err'); await reloadCfg(); return false; } };

export async function settingsView(view, tab) {
  const tabs = TABS.filter(([, , p]) => !p || can(p));
  if (!tabs.length) { clear(view, h('p', null, 'אין הרשאה')); return; }
  tab = tabs.find(t => t[0] === tab) ? tab : tabs[0][0];
  const body = h('div', { class: 'settings-body' });
  clear(view, h('div', { class: 'page-head' }, h('h1', null, 'הגדרות')),
    h('div', { class: 'settings' }, h('nav', { class: 'settings-nav' }, tabs.map(([k, l]) => h('a', { href: '#/settings/' + k, class: k === tab ? 'on' : '' }, l))), body));
  const again = () => settingsView(view, tab);
  await ({ business, roles, users, stages, fields, lists, products, routing, targets, messages, integrations, booking, deletes, audit })[tab](body, again);
}

// ---------------------------------------------------------------------------
async function business(el, again) {
  const s = app.cfg.settings;
  const v = { ...s, colors: { ...s.colors }, booking: { ...s.booking }, features: { ...s.features } };
  const preview = () => applyBranding({ ...v, locale: v.locale });
  const color = k => h('input', { type: 'color', value: v.colors[k], oninput: e => { v.colors[k] = e.target.value; preview(); } });
  const feat = (k, l) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!v.features[k], onchange: e => { v.features[k] = e.target.checked; } }), l);
  const days = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
  clear(el,
    h('section', { class: 'box' }, h('h2', null, 'שם ומיתוג'), h('div', { class: 'form-grid' },
      field('שם העסק', input({ value: v.business_name, oninput: e => { v.business_name = e.target.value; } })),
      field('שם קצר (לתפריט)', input({ value: v.short_name, oninput: e => { v.short_name = e.target.value; } })),
      field('קישור ללוגו', input({ type: 'url', dir: 'ltr', value: v.logo_url || '', oninput: e => { v.logo_url = e.target.value || null; } }), 'כתובת https לקובץ תמונה'),
      field('צבע ראשי', color('primary')), field('צבע משני', color('accent')), field('צבע רקע', color('bg')),
      field('שפה וכיוון', select([['he', 'עברית (ימין לשמאל)'], ['en', 'English (LTR)']], v.locale, { onchange: e => { v.locale = e.target.value; } })),
      field('אזור זמן', input({ dir: 'ltr', value: v.timezone, oninput: e => { v.timezone = e.target.value; } })),
      field('מטבע', input({ dir: 'ltr', value: v.currency, maxlength: 3, oninput: e => { v.currency = e.target.value.toUpperCase(); } })),
      field('מע״מ %', input({ type: 'number', value: v.vat_percent, oninput: e => { v.vat_percent = Number(e.target.value); } })),
      field('שם השולח במייל', input({ value: v.email_from_name || '', oninput: e => { v.email_from_name = e.target.value; } })),
      field('כתובת השולח', input({ type: 'email', dir: 'ltr', value: v.email_from_address || '', oninput: e => { v.email_from_address = e.target.value || null; } }), 'הדומיין צריך להיות מאומת אצל ספק המייל'),
      field('כתובת האתר', input({ type: 'url', dir: 'ltr', value: v.site_url || '', oninput: e => { v.site_url = e.target.value || null; } })))),
    h('section', { class: 'box' }, h('h2', null, 'מודולים'), h('div', { class: 'checks' },
      feat('booking', 'קביעה עצמית ללקוחות'), feat('deals', 'עסקאות ומוצרים בכרטיס'), feat('targets', 'יעדים'), feat('whatsapp', 'הודעות וואטסאפ/מייל מהכרטיס'),
      feat('automations', 'אוטומציות (מפעיל את המנוע; כל אוטומציה מודלקת בנפרד)'))),
    h('section', { class: 'box' }, h('h2', null, 'אבטחה'), h('div', { class: 'checks' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.require_mfa, onchange: e => { v.require_mfa = e.target.checked; } }), 'חובה אימות דו-שלבי לכל המשתמשים (מומלץ מאוד)'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.search_opens_card, onchange: e => { v.search_opens_card = e.target.checked; } }), 'כל עובד יכול לפתוח כרטיס שמצא בחיפוש (נרשם ביומן השינויים)'))),
    h('section', { class: 'box' }, h('h2', null, 'שעות לקביעה עצמית'), h('div', { class: 'form-grid' },
      field('אורך פגישה (דקות)', input({ type: 'number', value: v.booking.slot_minutes, oninput: e => { v.booking.slot_minutes = Number(e.target.value); } })),
      field('כמה ימים קדימה', input({ type: 'number', value: v.booking.days_ahead, oninput: e => { v.booking.days_ahead = Number(e.target.value); } })),
      field('התראה מינימלית (שעות)', input({ type: 'number', value: v.booking.min_notice_hours, oninput: e => { v.booking.min_notice_hours = Number(e.target.value); } })),
      field('משעה', input({ type: 'time', value: v.booking.day_start, oninput: e => { v.booking.day_start = e.target.value; } })),
      field('עד שעה', input({ type: 'time', value: v.booking.day_end, oninput: e => { v.booking.day_end = e.target.value; } })),
      field('ימי עבודה', h('div', { class: 'multi' }, days.map((d, i) => h('label', { class: 'pill' + (v.booking.work_days.includes(i) ? ' on' : '') },
        h('input', { type: 'checkbox', checked: v.booking.work_days.includes(i), onchange: e => {
          v.booking.work_days = e.target.checked ? [...new Set([...v.booking.work_days, i])].sort() : v.booking.work_days.filter(x => x !== i);
          e.target.parentElement.classList.toggle('on', e.target.checked);
        } }), d)))))),
    h('div', { class: 'save-bar' }, h('button', { class: 'btn primary', onclick: async () => {
      const { id, updated_at, ...patch } = v;
      if (await run(() => app.api.updateSettings(patch))) { document.querySelector('.brand span:last-child').textContent = v.short_name; again(); }
    } }, 'שמירת הגדרות'), h('button', { class: 'btn', onclick: () => { applyBranding(app.cfg.settings); again(); } }, 'ביטול שינויים')));
}

// ---------------------------------------------------------------------------
async function roles(el, again) {
  const perms = app.cfg.permissions;
  const used = r => app.cfg.people.filter(p => p.role === r.key).length;
  clear(el, h('section', { class: 'box' }, h('h2', null, 'תפקידים'),
    h('p', { class: 'hint' }, 'הרשאות ניתנות לתפקיד, לא לאדם. "מנהל מערכת" תמיד מקבל הכל. עובד בלי "רואה את כל הלקוחות" רואה רק את הלקוחות שלו, את מי שנקבעה לו איתם פגישה, ומה שמצא בחיפוש.'),
    h('div', { class: 'table-scroll' }, h('table', { class: 'grid small perm' },
      h('thead', null, h('tr', null, h('th', null, 'תפקיד'), h('th', null, 'מקבל לידים'), perms.map(p => h('th', { title: p.label }, p.label)), h('th', null, 'עובדים'), h('th', null, ''))),
      h('tbody', null, app.cfg.roles.map(r => h('tr', null,
        h('td', null, h('input', { value: r.label, 'aria-label': 'שם התפקיד', onchange: e => run(() => app.api.cfgUpdate('roles', r.key, { label: e.target.value })) })),
        h('td', null, h('input', { type: 'checkbox', checked: r.receives_leads, 'aria-label': 'מקבל לידים', onchange: e => run(() => app.api.cfgUpdate('roles', r.key, { receives_leads: e.target.checked })) })),
        perms.map(p => h('td', null, h('input', { type: 'checkbox', 'aria-label': p.label, checked: r.key === 'admin' || r.permissions.includes(p.key), disabled: r.key === 'admin',
          onchange: e => run(() => app.api.cfgUpdate('roles', r.key, { permissions: e.target.checked ? [...r.permissions, p.key] : r.permissions.filter(x => x !== p.key) })) }))),
        h('td', { class: 'num' }, used(r)),
        h('td', null, r.key !== 'admin' && !used(r) ? h('button', { class: 'link danger', onclick: async () => {
          if (await confirmBox('מחיקת תפקיד', `למחוק את "${r.label}"?`, 'מחיקה', true)) { await run(() => app.api.cfgDelete('roles', r.key), 'נמחק'); again(); }
        } }, 'מחיקה') : null)))))),
    h('button', { class: 'btn', onclick: async () => {
      const label = input({ placeholder: 'למשל: נציג שירות' });
      const ok = await modal('תפקיד חדש', field('שם התפקיד', label), [{ label: 'ביטול' }, { label: 'הוספה', primary: true, run: () => {
        if (!label.value.trim()) throw new Error('חסר שם');
        return app.api.cfgInsert('roles', { key: slugKey(label.value) || 'role_' + Date.now().toString(36), label: label.value.trim(), permissions: [], sort: app.cfg.roles.length });
      } }]);
      if (ok) { await reloadCfg(); again(); }
    } }, '+ תפקיד')));
}

async function users(el, again) {
  const roleOpts = app.cfg.roles.map(r => [r.key, r.label]);
  clear(el, h('section', { class: 'box' }, h('h2', null, 'משתמשים'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['שם', 'מייל', 'תפקיד', 'פעיל'].map(x => h('th', null, x)))),
      h('tbody', null, app.cfg.people.map(p => h('tr', { class: p.active ? '' : 'inactive' },
        h('td', null, p.full_name), h('td', { dir: 'ltr' }, p.email || ''),
        h('td', null, select(roleOpts, p.role, { 'aria-label': 'תפקיד', onchange: e => run(() => app.api.setUserRole(p.id, e.target.value, p.active)).then(again) })),
        h('td', null, h('input', { type: 'checkbox', checked: p.active, 'aria-label': 'פעיל', disabled: p.id === me().user_id,
          onchange: e => run(() => app.api.setUserRole(p.id, p.role, e.target.checked), e.target.checked ? 'הופעל' : 'הושבת').then(again) })))))),
    h('p', { class: 'hint' }, 'משתמש מושבת לא יכול להיכנס ולא רואה נתונים. היסטוריה שלו נשמרת.'),
    h('button', { class: 'btn primary', onclick: async () => {
      const v = { full_name: '', email: '', role: app.cfg.roles.find(r => r.key !== 'admin')?.key };
      const ok = await modal('הזמנת משתמש', h('div', { class: 'form-grid' },
        field('שם מלא', input({ oninput: e => { v.full_name = e.target.value; } })),
        field('מייל', input({ type: 'email', dir: 'ltr', oninput: e => { v.email = e.target.value; } })),
        field('תפקיד', select(roleOpts, v.role, { onchange: e => { v.role = e.target.value; } }))),
        [{ label: 'ביטול' }, { label: 'שליחת הזמנה', primary: true, run: () => app.api.inviteUser(v) }]);
      if (ok) { toast('ההזמנה נשלחה במייל'); await reloadCfg(); again(); }
    } }, '+ הזמנת משתמש')));
}

// ---------------------------------------------------------------------------
async function stages(el, again) {
  const list = [...app.cfg.stages].sort((a, b) => a.sort - b.sort);
  const swap = async (i, j) => {
    const a = list[i], b = list[j];
    await run(async () => { await app.api.cfgUpdate('stages', a.key, { sort: b.sort }); await app.api.cfgUpdate('stages', b.key, { sort: a.sort }); }, 'הסדר עודכן');
    again();
  };
  clear(el, h('section', { class: 'box' }, h('h2', null, 'שלבי מכירה'),
    h('p', { class: 'hint' }, 'הסדר כאן הוא הסדר בלוח ובכרטיס. "זמן מקסימלי" מסמן ⏱ על לקוח שתקוע בשלב יותר מזה. שלב שהושבת נשאר אצל לקוחות שכבר בו, אבל לא מוצג לבחירה.'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['', 'שם', 'סוג', 'צבע', 'זמן מקסימלי (ימים)', 'פעיל', ''].map(x => h('th', null, x)))),
      h('tbody', null, list.map((s, i) => h('tr', { class: s.active ? '' : 'inactive' },
        h('td', null, chip(s.label, s.color)),
        h('td', null, h('input', { value: s.label, 'aria-label': 'שם', onchange: e => run(() => app.api.cfgUpdate('stages', s.key, { label: e.target.value })) })),
        h('td', null, select([['open', 'פתוח'], ['won', 'נסגר בהצלחה'], ['lost', 'אבוד']], s.kind, { onchange: e => run(() => app.api.cfgUpdate('stages', s.key, { kind: e.target.value })) })),
        h('td', null, h('input', { type: 'color', value: s.color, 'aria-label': 'צבע', onchange: e => run(() => app.api.cfgUpdate('stages', s.key, { color: e.target.value })).then(again) })),
        h('td', null, h('input', { type: 'number', class: 'w-num', value: s.max_days ?? '', onchange: e => run(() => app.api.cfgUpdate('stages', s.key, { max_days: e.target.value ? Number(e.target.value) : null })) })),
        h('td', null, h('input', { type: 'checkbox', checked: s.active, onchange: e => run(() => app.api.cfgUpdate('stages', s.key, { active: e.target.checked })).then(again) })),
        h('td', null, i > 0 ? h('button', { class: 'icon', 'aria-label': 'למעלה', onclick: () => swap(i, i - 1) }, '▲') : null,
          i < list.length - 1 ? h('button', { class: 'icon', 'aria-label': 'למטה', onclick: () => swap(i, i + 1) }, '▼') : null)))))),
    h('button', { class: 'btn', onclick: async () => {
      const label = input({ placeholder: 'שם השלב' });
      const ok = await modal('שלב חדש', field('שם', label), [{ label: 'ביטול' }, { label: 'הוספה', primary: true, run: () => {
        if (!label.value.trim()) throw new Error('חסר שם');
        const lastOpen = list.filter(s => s.kind === 'open').at(-1);
        return app.api.cfgInsert('stages', { key: slugKey(label.value) || 's_' + Date.now().toString(36), label: label.value.trim(), kind: 'open', sort: (lastOpen?.sort ?? 0) + 5, color: '#64748B' });
      } }]);
      if (ok) { await reloadCfg(); again(); }
    } }, '+ שלב'));
}

async function fields(el, again) {
  const list = [...app.cfg.custom_fields].sort((a, b) => a.sort - b.sort);
  const stageOpts = [['', 'לא חובה'], ...app.cfg.stages.filter(s => s.kind !== 'lost').sort((a, b) => a.sort - b.sort).map(s => [s.key, 'חובה משלב: ' + s.label])];
  const editField = async (f) => {
    const v = f ? { ...f, options: [...(f.options || [])] } : { label: '', type: 'text', options: [], required_from_stage: '', section: 'פרטים נוספים', show_in_list: false };
    const opts = h('textarea', { rows: 3, placeholder: 'אפשרות בכל שורה' }, v.options.join('\n'));
    const optsField = field('אפשרויות', opts);
    const typeSel = select(FIELD_TYPES, v.type, { disabled: !!f, onchange: e => { v.type = e.target.value; optsField.hidden = !['select', 'multiselect'].includes(v.type); } });
    optsField.hidden = !['select', 'multiselect'].includes(v.type);
    const sections = [...new Set(list.map(x => x.section))];
    const ok = await modal(f ? 'עריכת שדה' : 'שדה חדש', h('div', { class: 'form-grid' },
      field('שם השדה', input({ value: v.label, oninput: e => { v.label = e.target.value; } })),
      field('סוג', typeSel, f ? 'אי אפשר לשנות סוג של שדה קיים' : null), optsField,
      field('אזור בכרטיס', h('input', { value: v.section, list: 'sec-list', oninput: e => { v.section = e.target.value; } }), h('datalist', { id: 'sec-list' }, sections.map(s => h('option', { value: s })))),
      field('חובה', select(stageOpts, v.required_from_stage || '', { onchange: e => { v.required_from_stage = e.target.value || null; } }), 'אי אפשר להעביר לקוח לשלב הזה (או אחריו) בלי למלא את השדה'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.show_in_list, onchange: e => { v.show_in_list = e.target.checked; } }), 'להציג כעמודה ברשימת הלקוחות')),
      [{ label: 'ביטול' }, { label: 'שמירה', primary: true, run: () => {
        if (!v.label.trim()) throw new Error('חסר שם');
        const options = opts.value.split('\n').map(x => x.trim()).filter(Boolean);
        if (['select', 'multiselect'].includes(v.type) && !options.length) throw new Error('צריך לפחות אפשרות אחת');
        const row = { label: v.label.trim(), options, required_from_stage: v.required_from_stage || null, section: v.section || 'פרטים נוספים', show_in_list: v.show_in_list };
        return f ? app.api.cfgUpdate('custom_fields', f.key, row)
          : app.api.cfgInsert('custom_fields', { key: slugKey(v.label) || 'f_' + Date.now().toString(36), type: v.type, sort: list.length, ...row });
      } }]);
    if (ok) { await reloadCfg(); toast('נשמר'); again(); }
  };
  clear(el, h('section', { class: 'box' }, h('h2', null, 'שדות בכרטיס לקוח'),
    h('p', { class: 'hint' }, 'כל עסק מוסיף את השדות שלו. המערכת בודקת את סוג הערך ואת שדות החובה גם בשרת.'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['שם', 'סוג', 'אזור', 'חובה', 'ברשימה', 'פעיל', ''].map(x => h('th', null, x)))),
      h('tbody', null, list.map((f, i) => h('tr', { class: f.active ? '' : 'inactive' },
        h('td', null, f.label), h('td', null, FIELD_TYPES.find(t => t[0] === f.type)?.[1]), h('td', null, f.section),
        h('td', null, f.required_from_stage ? 'משלב ' + (stage(f.required_from_stage)?.label || f.required_from_stage) : '—'),
        h('td', null, f.show_in_list ? '✓' : ''),
        h('td', null, h('input', { type: 'checkbox', checked: f.active, 'aria-label': 'פעיל', onchange: e => run(() => app.api.cfgUpdate('custom_fields', f.key, { active: e.target.checked })).then(again) })),
        h('td', null, h('button', { class: 'link', onclick: () => editField(f) }, 'עריכה'),
          i > 0 ? h('button', { class: 'icon', 'aria-label': 'למעלה', onclick: async () => {
            await run(async () => { await app.api.cfgUpdate('custom_fields', f.key, { sort: list[i - 1].sort }); await app.api.cfgUpdate('custom_fields', list[i - 1].key, { sort: f.sort }); }); again();
          } }, '▲') : null)))))),
    h('button', { class: 'btn', onclick: () => editField(null) }, '+ שדה'));
}

function simpleList(title, table, rows, hint) {
  return h('section', { class: 'box' }, h('h2', null, title), hint ? h('p', { class: 'hint' }, hint) : null,
    h('ul', { class: 'simple-list' }, rows.map(r => h('li', { class: r.active === false ? 'inactive' : '' },
      h('input', { value: r.label, 'aria-label': 'שם', onchange: e => run(() => app.api.cfgUpdate(table, r.key, { label: e.target.value })) }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.active !== false, onchange: e => run(() => app.api.cfgUpdate(table, r.key, { active: e.target.checked })) }), 'פעיל')))),
    h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault(); const v = e.target.elements.l.value.trim(); if (!v) return;
      if (await run(() => app.api.cfgInsert(table, { key: slugKey(v) || 'k_' + Date.now().toString(36), label: v }), 'נוסף')) e.target.closest('.settings-body') && settingsView(document.getElementById('view'), 'lists');
    } }, h('input', { name: 'l', placeholder: 'הוספה…' }), h('button', { class: 'btn' }, 'הוספה')));
}
async function lists(el) {
  clear(el, simpleList('מקורות לידים', 'sources', app.cfg.sources, 'המפתח באנגלית (key) הוא מה שהטפסים והחיבורים שולחים בשדה source.'),
    h('p', { class: 'hint' }, app.cfg.sources.map(s => `${s.label} = ${s.key}`).join(' · ')),
    simpleList('סיבות אובדן', 'lost_reasons', app.cfg.lost_reasons, 'חובה לבחור סיבה כשמעבירים לקוח לשלב אבוד.'));
}

async function products(el, again) {
  const cur = app.cfg.settings.currency;
  clear(el, h('section', { class: 'box' }, h('h2', null, 'מוצרים ומחירים'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['מוצר', `מחיר (${cur})`, 'כולל מע״מ', 'פעיל'].map(x => h('th', null, x)))),
      h('tbody', null, app.cfg.products.map(p => h('tr', { class: p.active ? '' : 'inactive' },
        h('td', null, h('input', { value: p.label, onchange: e => run(() => app.api.cfgUpdate('products', p.key, { label: e.target.value })) })),
        h('td', null, h('input', { type: 'number', class: 'w-num', value: p.price, onchange: e => run(() => app.api.cfgUpdate('products', p.key, { price: Number(e.target.value) || 0 })) })),
        h('td', null, h('input', { type: 'checkbox', checked: p.price_includes_vat, onchange: e => run(() => app.api.cfgUpdate('products', p.key, { price_includes_vat: e.target.checked })) })),
        h('td', null, h('input', { type: 'checkbox', checked: p.active, onchange: e => run(() => app.api.cfgUpdate('products', p.key, { active: e.target.checked })).then(again) })))))),
    h('form', { class: 'inline-form', onsubmit: async e => {
      e.preventDefault(); const l = e.target.elements.l.value.trim(), pr = Number(e.target.elements.p.value) || 0; if (!l) return;
      if (await run(() => app.api.cfgInsert('products', { key: slugKey(l) || 'p_' + Date.now().toString(36), label: l, price: pr, sort: app.cfg.products.length }), 'נוסף')) again();
    } }, h('input', { name: 'l', placeholder: 'שם המוצר' }), h('input', { name: 'p', type: 'number', placeholder: 'מחיר', class: 'w-num' }), h('button', { class: 'btn' }, 'הוספה'))));
}

async function routing(el, again) {
  const roleOpts = [['', '—'], ...app.cfg.roles.map(r => [r.key, 'תפקיד: ' + r.label])];
  const userOpts = [['', '—'], ...app.cfg.people.filter(p => p.active).map(p => [p.id, p.full_name])];
  const srcOpts = [['', 'כל מקור'], ...app.cfg.sources.map(s => [s.key, s.label])];
  clear(el, h('section', { class: 'box' }, h('h2', null, 'חלוקת לידים'),
    h('p', { class: 'hint' }, 'ליד חדש בלי אחראי עובר על החוקים מלמעלה למטה. חוק עם מקור ספציפי קודם לחוק "כל מקור". תפקיד = סבב בין כל העובדים הפעילים בתפקיד.'),
    h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['מקור', 'למי', 'פעיל', ''].map(x => h('th', null, x)))),
      h('tbody', null, app.cfg.routing.map(r => h('tr', { class: r.active ? '' : 'inactive' },
        h('td', null, select(srcOpts, r.source || '', { onchange: e => run(() => app.api.cfgUpdate('routing_rules', r.id, { source: e.target.value || null }, 'id')) })),
        h('td', null, r.assign_to_user ? personName(r.assign_to_user) : app.cfg.roles.find(x => x.key === r.assign_to_role)?.label + ' (סבב)'),
        h('td', null, h('input', { type: 'checkbox', checked: r.active, onchange: e => run(() => app.api.cfgUpdate('routing_rules', r.id, { active: e.target.checked }, 'id')) })),
        h('td', null, h('button', { class: 'link danger', onclick: async () => { await run(() => app.api.cfgDelete('routing_rules', r.id, 'id'), 'נמחק'); again(); } }, 'מחיקה')))))),
    (() => {
      const v = { source: '', role: '', user: '' };
      return h('form', { class: 'inline-form', onsubmit: async e => {
        e.preventDefault();
        if (!v.role && !v.user) { toast('בחרו תפקיד או עובד', 'err'); return; }
        if (await run(() => app.api.cfgInsert('routing_rules', { source: v.source || null, assign_to_role: v.user ? null : v.role, assign_to_user: v.user || null, sort: app.cfg.routing.length }), 'נוסף')) again();
      } }, select(srcOpts, '', { 'aria-label': 'מקור', onchange: e => { v.source = e.target.value; } }),
        select(roleOpts, '', { 'aria-label': 'תפקיד', onchange: e => { v.role = e.target.value; } }), 'או',
        select(userOpts, '', { 'aria-label': 'עובד', onchange: e => { v.user = e.target.value; } }), h('button', { class: 'btn' }, '+ חוק'));
    })()));
}

async function targets(el) {
  let month = monthKey();
  const box = h('div');
  const metrics = [['new_leads', 'לידים חדשים'], ['meetings_held', 'פגישות שהתקיימו'], ['won', 'נסגרו'], ['revenue', 'הכנסות']];
  const paint = async () => {
    const rows = await app.api.targets(month);
    const val = (u, m) => rows.find(t => (t.user_id ?? null) === u && t.metric === m)?.value ?? '';
    const cell = (u, m) => h('td', null, h('input', { type: 'number', class: 'w-num', value: val(u, m), 'aria-label': m, onchange: e => {
      if (e.target.value === '') return;
      app.api.saveTarget({ month: month + '-01', user_id: u, metric: m, value: Number(e.target.value) }).then(() => toast('היעד נשמר'), er => toast(errMsg(er), 'err'));
    } }));
    clear(box, h('table', { class: 'grid small' }, h('thead', null, h('tr', null, h('th', null, ''), metrics.map(([, l]) => h('th', null, l)))),
      h('tbody', null, h('tr', { class: 'strong' }, h('td', null, 'כל החברה'), metrics.map(([m]) => cell(null, m))),
        app.cfg.people.filter(p => p.active).map(p => h('tr', null, h('td', null, p.full_name), metrics.map(([m]) => cell(p.id, m)))))));
  };
  const months = []; for (let i = -1; i < 6; i++) { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - i); months.push(monthKey(x)); }
  clear(el, h('section', { class: 'box' }, h('h2', null, 'יעדים חודשיים'),
    select(months.map(m => [m, m.split('-').reverse().join('/')]), month, { onchange: e => { month = e.target.value; paint(); } }), box));
  paint();
}

async function messages(el, again) {
  const editTpl = async t => {
    const v = t ? { ...t } : { key: '', channel: 'whatsapp', label: '', subject: '', body: '', provider_template_name: '' };
    const ok = await modal(t ? 'עריכת תבנית' : 'תבנית חדשה', h('div', { class: 'form-grid' },
      field('שם', input({ value: v.label, oninput: e => { v.label = e.target.value; } })),
      field('ערוץ', select([['whatsapp', 'וואטסאפ'], ['email', 'מייל'], ['sms', 'SMS']], v.channel, { onchange: e => { v.channel = e.target.value; } })),
      field('נושא (למייל)', input({ value: v.subject || '', oninput: e => { v.subject = e.target.value; } })),
      field('שם תבנית מאושרת אצל הספק', input({ dir: 'ltr', value: v.provider_template_name || '', oninput: e => { v.provider_template_name = e.target.value; } }), 'בוואטסאפ רשמי: הודעה ללקוח שלא כתב ב-24 השעות האחרונות חייבת תבנית מאושרת'),
      h('label', { class: 'field full' }, h('span', { class: 'lbl' }, 'תוכן'), h('textarea', { rows: 5, oninput: e => { v.body = e.target.value; } }, v.body),
        h('small', { class: 'hint' }, 'משתנים: {{first_name}} {{full_name}} {{business}} {{owner_name}} {{owner_phone}} {{meeting_day}} {{meeting_time}} {{meeting_location}}'))),
      [{ label: 'ביטול' }, { label: 'שמירה', primary: true, run: () => {
        if (!v.label.trim() || !v.body.trim()) throw new Error('חסר שם או תוכן');
        const row = { channel: v.channel, label: v.label.trim(), subject: v.subject || null, body: v.body, provider_template_name: v.provider_template_name || null };
        return t ? app.api.cfgUpdate('message_templates', t.key, row) : app.api.cfgInsert('message_templates', { key: slugKey(v.label) || 't_' + Date.now().toString(36), ...row });
      } }]);
    if (ok) { await reloadCfg(); toast('נשמר'); again(); }
  };
  const tplOpts = app.cfg.templates.map(t => [t.key, t.label]);
  clear(el,
    h('section', { class: 'box' }, h('h2', null, 'תבניות הודעה'),
      h('ul', { class: 'simple-list' }, app.cfg.templates.map(t => h('li', null, h('b', null, t.label), h('span', { class: 'muted' }, ` (${t.channel}) `), h('span', { class: 'clip' }, t.body),
        h('button', { class: 'link', onclick: () => editTpl(t) }, 'עריכה')))),
      h('button', { class: 'btn', onclick: () => editTpl(null) }, '+ תבנית')),
    h('section', { class: 'box' }, h('h2', null, 'אוטומציות'),
      !app.cfg.settings.features.automations ? h('p', { class: 'warn' }, 'מנוע האוטומציות כבוי (עסק ומיתוג ← מודולים). אפשר להכין כאן, שום דבר לא יישלח עד שמדליקים.') : null,
      h('p', { class: 'hint' }, 'כל אוטומציה נוצרת כבויה. מומלץ להדליק קודם את "מצב בדיקה" בחיבור, כדי שכל ההודעות יגיעו למספר פנימי.'),
      h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['שם', 'מתי', 'שלב', 'השהיה (דקות)', 'תבנית', 'פעילה'].map(x => h('th', null, x)))),
        h('tbody', null, app.cfg.automations.map(a => h('tr', null, h('td', null, a.label), h('td', null, TRIGGERS.find(t => t[0] === a.trigger)?.[1] || a.trigger),
          h('td', null, a.trigger === 'stage_entered' ? select([['', 'כל שלב'], ...app.cfg.stages.map(s => [s.key, s.label])], a.stage || '', { onchange: e => run(() => app.api.cfgUpdate('automations', a.key, { stage: e.target.value || null })) }) : '—'),
          h('td', null, h('input', { type: 'number', class: 'w-num', value: a.delay_minutes, onchange: e => run(() => app.api.cfgUpdate('automations', a.key, { delay_minutes: Number(e.target.value) || 0 })) }),
            a.trigger === 'meeting_reminder' ? h('small', { class: 'muted' }, ' לפני') : null),
          h('td', null, select(tplOpts, a.template_key, { onchange: e => run(() => app.api.cfgUpdate('automations', a.key, { template_key: e.target.value })) })),
          h('td', null, h('input', { type: 'checkbox', checked: a.active, onchange: async e => {
            if (e.target.checked && !(await confirmBox('הפעלת אוטומציה', `להפעיל את "${a.label}"? מעכשיו היא תשלח הודעות אמיתיות (או למספר הבדיקה אם מצב בדיקה דולק).`, 'הפעלה'))) { e.target.checked = false; return; }
            run(() => app.api.cfgUpdate('automations', a.key, { active: e.target.checked }), e.target.checked ? 'הופעלה' : 'כובתה');
          } })))))),
      tplOpts.length ? h('button', { class: 'btn', onclick: async () => {
        const v = { label: '', trigger: 'lead_created', template_key: tplOpts[0][0], delay_minutes: 0 };
        const ok = await modal('אוטומציה חדשה', h('div', { class: 'form-grid' },
          field('שם', input({ oninput: e => { v.label = e.target.value; } })),
          field('מתי', select(TRIGGERS, v.trigger, { onchange: e => { v.trigger = e.target.value; } })),
          field('תבנית', select(tplOpts, v.template_key, { onchange: e => { v.template_key = e.target.value; } })),
          field('השהיה בדקות', input({ type: 'number', value: 0, oninput: e => { v.delay_minutes = Number(e.target.value) || 0; } }), 'בתזכורת: כמה דקות לפני הפגישה')),
          [{ label: 'ביטול' }, { label: 'הוספה', primary: true, run: () => { if (!v.label.trim()) throw new Error('חסר שם');
            return app.api.cfgInsert('automations', { key: slugKey(v.label) || 'a_' + Date.now().toString(36), ...v, label: v.label.trim(), active: false }); } }]);
        if (ok) { await reloadCfg(); again(); }
      } }, '+ אוטומציה') : null));
}

async function integrations(el, again) {
  const KNOWN = { whatsapp: 'וואטסאפ רשמי (Meta Cloud API)', email: 'מייל (Resend)', calendar: 'יומן Google', telephony: 'מרכזייה', esign: 'חתימה דיגיטלית', crm_sync: 'סנכרון CRM חיצוני', ads: 'פרסום (Meta / Google)', ai: 'בינה מלאכותית' };
  clear(el, h('section', { class: 'box' }, h('h2', null, 'חיבורים'),
    h('p', { class: 'hint' }, 'כאן רק מדליקים ומגדירים. מפתחות וסיסמאות של ספקים לא נשמרים כאן לעולם: הם נשמרים כסודות בשרת (Supabase Edge secrets) על ידי מי שמקים את המערכת.'),
    app.cfg.integrations.length ? app.cfg.integrations.map(i => {
      const cfg = JSON.stringify(Object.fromEntries(Object.entries(i.config || {}).filter(([k]) => k !== 'test_to')), null, 1);
      return h('div', { class: 'integ' + (i.enabled ? ' on' : '') },
        h('header', null, h('b', null, KNOWN[i.key] || i.key), h('span', { class: 'muted', dir: 'ltr' }, ` ${i.provider}`),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: i.enabled, onchange: e => run(() => app.api.cfgUpdate('integrations', i.key, { enabled: e.target.checked }), e.target.checked ? 'החיבור הופעל' : 'החיבור כובה').then(again) }), 'פעיל')),
        h('div', { class: 'form-grid' },
          field('מצב בדיקה: לשלוח הכל רק אל', input({ dir: 'ltr', value: i.config?.test_to || '', placeholder: 'מספר/מייל פנימי. ריק = שליחה אמיתית ללקוחות',
            onchange: e => run(() => app.api.cfgUpdate('integrations', i.key, { config: { ...i.config, test_to: e.target.value.trim() || undefined } }), e.target.value ? 'מצב בדיקה דולק' : 'מצב בדיקה כבוי') })),
          field('הגדרות נוספות (לא סודיות)', h('textarea', { dir: 'ltr', rows: 2, onchange: e => {
            let parsed; try { parsed = JSON.parse(e.target.value || '{}'); } catch { toast('JSON לא תקין', 'err'); return; }
            run(() => app.api.cfgUpdate('integrations', i.key, { config: { ...parsed, ...(i.config?.test_to ? { test_to: i.config.test_to } : {}) } }));
          } }, cfg))));
    }) : h('p', { class: 'muted' }, 'אין חיבורים מוגדרים')));
}

async function booking(el) {
  const link = await app.api.myBookingLink(me().user_id);
  const url = `${location.origin}${location.pathname}#/book/${link.token}`;
  clear(el, h('section', { class: 'box' }, h('h2', null, 'הקישור האישי שלי לקביעת פגישה'),
    !app.cfg.settings.features.booking ? h('p', { class: 'warn' }, 'הקביעה העצמית כבויה בהגדרות העסק.') : null,
    h('p', { class: 'hint' }, 'לקוח שפותח את הקישור רואה רק שעות פנויות ביומן שלך. הוא נכנס אוטומטית כלקוח שלך עם פגישה.'),
    h('div', { class: 'inline-form' }, h('input', { readonly: true, dir: 'ltr', value: url, onclick: e => e.target.select() }),
      h('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(url).then(() => toast('הועתק')) }, 'העתקה'),
      h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, 'פתיחה'))));
}

async function deletes(el, again) {
  const rows = await app.api.deleteRequests();
  clear(el, h('section', { class: 'box' }, h('h2', null, 'בקשות מחיקה'),
    rows.length ? h('ul', { class: 'simple-list' }, rows.map(r => h('li', null,
      h('a', { href: '#/lead/' + r.lead_id }, r.leads?.full_name || 'לקוח'), h('span', null, ` · ${r.reason} · ביקש/ה ${personName(r.requested_by)}`),
      h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('מחיקה', 'למחוק את הלקוח? (נשמר בארכיון, לא נמחק פיזית)', 'מחיקה', true)) { await run(() => app.api.decideDelete(r.id, true), 'נמחק'); again(); } } }, 'אישור'),
      h('button', { class: 'btn', onclick: async () => { await run(() => app.api.decideDelete(r.id, false), 'נדחה'); again(); } }, 'דחייה')))) : h('p', { class: 'muted' }, 'אין בקשות ממתינות')));
}

async function audit(el) {
  const rows = await app.api.auditLog();
  clear(el, h('section', { class: 'box' }, h('h2', null, 'יומן שינויים (לא ניתן למחיקה)'),
    rows.length ? h('table', { class: 'grid small' }, h('thead', null, h('tr', null, ['מתי', 'מי', 'פעולה', 'טבלה', 'רשומה'].map(x => h('th', null, x)))),
      h('tbody', null, rows.map(r => h('tr', null, h('td', null, fmtDT(r.at)), h('td', null, r.actor_id ? personName(r.actor_id) : 'מערכת'),
        h('td', null, r.action), h('td', null, r.table_name || ''), h('td', { dir: 'ltr' }, r.row_id || ''))))) : h('p', { class: 'muted' }, 'ריק')));
}
