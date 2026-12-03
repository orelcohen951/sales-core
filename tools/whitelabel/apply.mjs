#!/usr/bin/env node
// White-label build: takes the system's UI sources (web/live) and "dresses" them for one business,
// without changing the original sources. Design, screens and behaviour stay 1:1.
//
//   node tools/whitelabel/apply.mjs businesses/<slug>.json            -> build/<slug>/preview.html (offline demo, sample data)
//   node tools/whitelabel/apply.mjs businesses/<slug>.json --live     -> also build/<slug>/site/index.html (needs supabase in config)
//
// What it changes (only in the copy under build/<slug>/):
//   brand name/logo, staff names per role slot, Supabase project, hidden modules, company contact details.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOTS, BRAND_STRINGS, LOGO_RE, LEAK_RE, businessDefaults, validate } from './slots.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cfgPath, ...flags] = process.argv.slice(2);
if (!cfgPath) { console.error('usage: apply.mjs businesses/<slug>.json [--live]'); process.exit(1); }
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const errs = validate(cfg);
if (errs.length) { console.error('✗ config:\n  - ' + errs.join('\n  - ')); process.exit(1); }
const live = flags.includes('--live');
const D = businessDefaults(cfg);
const missing = ['domain', 'email', 'phone'].filter(k => !cfg.brand[k]).concat(['app', 'vsl'].filter(k => !cfg.links?.[k]).map(k => 'links.' + k));
if (missing.length) console.warn(`! using placeholders for: ${missing.join(', ')} (set them in ${cfgPath})`);
const out = join(ROOT, 'build', cfg.slug);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ---------------------------------------------------------------- text transform
const HE = '\\u0590-\\u05FF';
function renamePeople(text, file) {
  let n = 0;
  for (const [slot, def] of Object.entries(SLOTS)) {
    const person = cfg.people[slot];
    for (const form of def.forms) {
      if (form.skipFiles?.includes(file)) continue;
      const to = form.full ? person.name : (person.first || person.name.split(' ')[0]);
      const pre = form.prefixes.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const re = new RegExp(`(?<![${HE}])(${pre})${form.text}(?![${HE}])`, 'g');
      text = text.replace(re, (_, p) => { n++; return p + to; });
    }
  }
  return [text, n];
}
function rebrand(text) {
  let n = 0;
  for (const [from, key] of BRAND_STRINGS) {
    const to = key(cfg.brand, D);
    text = text.split(from).join(to); n += (text.split(to).length - 1);
  }
  if (cfg.brand.logo_data_url) text = text.replace(LOGO_RE, cfg.brand.logo_data_url);
  for (const [from, to] of Object.entries(cfg.replace || {})) text = text.split(from).join(to);
  return text;
}
// Same screens, minus the modules this business doesn't use (nav only; the code stays so nothing breaks).
const HIDE = JSON.stringify(cfg.hide_screens || []);
function hideScreens(text) {
  return text.replace('VIEWS[ME.role].forEach(v=>{', `VIEWS[ME.role].filter(v=>!${HIDE}.includes(v.id)).forEach(v=>{`);
}
// demo logins (preview only; the live system logs in by email)
function renameLogins(text) {
  for (const [slot, def] of Object.entries(SLOTS)) {
    if (!def.login) continue;
    const to = cfg.people[slot].login || ('user_' + slot);
    text = text.split(`user:'${def.login}'`).join(`user:'${to}'`);
  }
  return text;
}
function transform(text, file) {
  let [t, n] = renamePeople(text, file);
  t = rebrand(t);
  return [t, n];
}

// ---------------------------------------------------------------- preview (offline demo with sample data)
const src = readFileSync(join(ROOT, 'web', 'live', 'demo-source.html'), 'utf8');
let [prev, renamed] = transform(src, 'demo-source.html');
prev = hideScreens(renameLogins(prev));
if (cfg.brand.colors) {
  const c = cfg.brand.colors, vars = Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');
  prev = prev.replace('</style>', `:root{${vars}}\n</style>`);
}
writeFileSync(join(out, 'preview.html'), prev);
const leaks = [];
function checkLeaks(text, where) {
  for (const m of text.matchAll(LEAK_RE)) leaks.push(`${where}: …${text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}…`);
}
checkLeaks(prev, 'preview.html');
console.log(`✓ preview: build/${cfg.slug}/preview.html (${renamed} name replacements)`);

// ---------------------------------------------------------------- live build (same pipeline as the original)
if (live) {
  if (!cfg.supabase?.url || !cfg.supabase?.publishable_key) { console.error('✗ --live needs supabase.url and supabase.publishable_key'); process.exit(1); }
  const wdir = join(out, 'web');
  cpSync(join(ROOT, 'web', 'live'), join(wdir, 'live'), { recursive: true, filter: s => !s.includes('/test/') });
  mkdirSync(join(wdir, 'dist'), { recursive: true }); mkdirSync(join(wdir, 'site'), { recursive: true });
  if (!existsSync(join(wdir, 'node_modules'))) symlinkSync(join(ROOT, 'web', 'node_modules'), join(wdir, 'node_modules'));
  const ORIG_URL = 'https://xinyjqjlkxhryzzclgze.supabase.co', ORIG_KEY = 'sb_publishable_q42SRqjbhBt7NbapoxULoA_qqOPu7A0';
  let total = 0;
  for (const f of readdirSync(join(wdir, 'live'))) {
    if (!/\.(js|mjs|html|css)$/.test(f)) continue;
    const p = join(wdir, 'live', f);
    let [t, n] = transform(readFileSync(p, 'utf8'), f);
    t = t.split(ORIG_URL).join(cfg.supabase.url).split(ORIG_KEY).join(cfg.supabase.publishable_key);
    if (f === 'demo-source.html') t = hideScreens(t);
    total += n;
    writeFileSync(p, t);
    checkLeaks(t, 'web/live/' + f);
  }
  execFileSync('node', ['live/build-live.mjs'], { cwd: wdir, stdio: ['ignore', 'inherit', 'inherit'] });
  checkLeaks(readFileSync(join(wdir, 'site', 'index.html'), 'utf8'), 'web/site/index.html');
  console.log(`✓ live site: build/${cfg.slug}/web/site/index.html (${total} name replacements)`);
}

if (leaks.length) {
  console.error(`✗ original branding left in the build (${leaks.length}):\n  ` + leaks.slice(0, 20).join('\n  '));
  process.exit(1);
}
console.log('✓ no original branding left in the build');
