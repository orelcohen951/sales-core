#!/usr/bin/env node
// Sales Core — set up a new business from one config file.
//
//   node tools/new-business.mjs validate businesses/acme.json
//   node tools/new-business.mjs sql      businesses/acme.json [--out build/acme]
//   node tools/new-business.mjs local    businesses/acme.json          (local Postgres, for testing)
//   node tools/new-business.mjs deploy   businesses/acme.json [--dry-run] [--region eu-central-1]
//
// deploy needs these environment variables (never put them in the config file):
//   SUPABASE_ACCESS_TOKEN   personal access token of the Supabase account that will own the project
//   SUPABASE_ORG_ID         Supabase organization id (or slug)
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   for the website (Cloudflare Pages)
// Optional: SUPABASE_DB_PASSWORD (otherwise generated and printed ONCE), plus the integration
// secrets listed in docs/SETUP.md, which are copied into the new project's Edge Function secrets.
//
// The run is resumable: finished steps are recorded in build/<slug>/state.json (no secrets in it).

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate, configSql, peopleSql, localUsersSql } from './lib/config.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = join(ROOT, 'supabase', 'migrations');
const FUNCTIONS = ['invite-user', 'lead-intake', 'automation-runner', 'wa-send'];
const SECRET_ENV = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'RESEND_API_KEY',
  'LEAD_INTAKE_SECRET', 'ANTHROPIC_API_KEY'];

const [cmd, file, ...rest] = process.argv.slice(2);
const flag = (name, def) => { const i = rest.indexOf(name); return i < 0 ? def : (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true); };
const die = msg => { console.error(`✗ ${msg}`); process.exit(1); };
const ok = msg => console.log(`✓ ${msg}`);

if (!cmd || !file) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd ? 1 : 0);
}

const cfg = JSON.parse(readFileSync(file, 'utf8'));
const errors = validate(cfg);
if (errors.length) die(`config has ${errors.length} problem(s):\n  - ${errors.join('\n  - ')}`);
ok(`config "${cfg.slug}" is valid (${cfg.roles.length} roles, ${cfg.stages.length} stages, ${(cfg.custom_fields || []).length} custom fields)`);

const migrations = () => readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()
  .map(f => ({ name: f, sql: readFileSync(join(MIGRATIONS, f), 'utf8') }));

if (cmd === 'validate') process.exit(0);

if (cmd === 'sql') {
  const out = resolve(flag('--out', join(ROOT, 'build', cfg.slug)));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, '10_config.sql'), configSql(cfg));
  writeFileSync(join(out, '20_people.sql'), peopleSql(cfg));
  ok(`wrote ${out}/10_config.sql and 20_people.sql`);
  process.exit(0);
}

if (cmd === 'local') {
  const db = flag('--db', `salescore_${cfg.slug.replace(/-/g, '_')}`);
  const out = join(ROOT, 'build', cfg.slug);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, '10_config.sql'), configSql(cfg));
  writeFileSync(join(out, '15_local_users.sql'), localUsersSql(cfg));
  writeFileSync(join(out, '20_people.sql'), peopleSql(cfg));
  const psql = (args) => execFileSync('psql', ['-q', '-X', '-v', 'ON_ERROR_STOP=1', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  psql(['-d', 'postgres', '-c', `drop database if exists ${db}`, '-c', `create database ${db}`]);
  for (const f of [join(ROOT, 'tests', '00_shim.sql'), ...migrations().map(m => join(MIGRATIONS, m.name)),
    join(out, '10_config.sql'), join(out, '15_local_users.sql'), join(out, '20_people.sql')]) psql(['-d', db, '-f', f]);
  ok(`local database "${db}" ready with ${cfg.slug}'s configuration and ${1 + (cfg.users || []).length} users`);
  process.exit(0);
}

if (cmd !== 'deploy') die(`unknown command "${cmd}"`);

// ---------------------------------------------------------------------------
// deploy
// ---------------------------------------------------------------------------
const dry = !!flag('--dry-run', false);
const region = flag('--region', 'eu-central-1');
const outDir = join(ROOT, 'build', cfg.slug);
mkdirSync(outDir, { recursive: true });
const statePath = join(outDir, 'state.json');
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { done: [] };
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));

const env = k => process.env[k];
if (!dry) for (const k of ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_ORG_ID']) if (!env(k)) die(`missing environment variable ${k}`);

async function api(method, path, body) {
  const res = await fetch(`https://api.supabase.com${path}`, {
    method, headers: { Authorization: `Bearer ${env('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const query = sql => api('POST', `/v1/projects/${state.ref}/database/query`, { query: sql });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const steps = [
  ['create Supabase project', async () => {
    const dbPass = env('SUPABASE_DB_PASSWORD') || randomBytes(24).toString('base64url');
    const p = await api('POST', '/v1/projects', { name: `${cfg.slug}`, organization_id: env('SUPABASE_ORG_ID'), region, db_pass: dbPass });
    state.ref = p.id || p.ref;
    if (!env('SUPABASE_DB_PASSWORD')) console.log(`  ! database password (store it in your password manager, it is not saved): ${dbPass}`);
  }],
  ['wait until the project is healthy', async () => {
    for (let i = 0; i < 90; i++) {
      const p = await api('GET', `/v1/projects/${state.ref}`);
      if (p.status === 'ACTIVE_HEALTHY') return;
      await sleep(10000);
    }
    throw new Error('project did not become healthy within 15 minutes');
  }],
  ['apply database migrations', async () => {
    for (const m of migrations()) {
      if (state.migrations?.includes(m.name)) continue;
      await query(m.sql);
      (state.migrations ||= []).push(m.name); save();
      console.log(`    ${m.name}`);
    }
  }],
  ['apply business configuration', async () => { await query(configSql(cfg)); }],
  ['secure auth settings', async () => {
    await api('PATCH', `/v1/projects/${state.ref}/config/auth`, {
      disable_signup: true, site_url: cfg.business.site_url || `https://${cfg.slug}.pages.dev`,
      mfa_totp_enroll_enabled: true, mfa_totp_verify_enabled: true, password_min_length: 12,
      password_required_characters: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789',
      security_refresh_token_reuse_interval: 10, sessions_timebox: 0,
    });
  }],
  ['read project API keys', async () => {
    const keys = await api('GET', `/v1/projects/${state.ref}/api-keys`);
    state.url = `https://${state.ref}.supabase.co`;
    state.anon = (keys.find(k => k.name === 'anon') || {}).api_key;   // public key, safe to store
    if (!state.anon) throw new Error('anon key not found');
  }],
  ['invite users (admin first)', async () => {
    const keys = await api('GET', `/v1/projects/${state.ref}/api-keys?reveal=true`);
    const service = (keys.find(k => k.name === 'service_role') || {}).api_key;   // used in memory only
    const people = [{ ...cfg.admin, role: 'admin' }, ...(cfg.users || [])];
    for (const u of people) {
      if (state.invited?.includes(u.email)) continue;
      const res = await fetch(`${state.url}/auth/v1/invite`, {
        method: 'POST', headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: u.email, data: { full_name: u.full_name } }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(`invite ${u.email}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
      const q = s => `'${String(s).replace(/'/g, "''")}'`;
      await query(`insert into public.profiles(id, full_name, email, role) values (${q(body.id)}, ${q(u.full_name)}, ${q(u.email.toLowerCase())}, ${q(u.role)}) on conflict (id) do nothing;`);
      (state.invited ||= []).push(u.email); save();
      console.log(`    invited ${u.email} (${u.role})`);
    }
  }],
  ['routing rules and targets', async () => { await query(peopleSql(cfg)); }],
  ['Edge Function secrets', async () => {
    const secrets = SECRET_ENV.filter(env).map(name => ({ name, value: env(name) }));
    if (secrets.length) await api('POST', `/v1/projects/${state.ref}/secrets`, secrets);
    console.log(`    set ${secrets.length} secret(s): ${secrets.map(s => s.name).join(', ') || 'none (integrations stay off)'}`);
  }],
  ['deploy Edge Functions', async () => {
    for (const fn of FUNCTIONS) {
      execFileSync('npx', ['--yes', 'supabase@2', 'functions', 'deploy', fn, '--project-ref', state.ref, '--use-api'],
        { cwd: ROOT, stdio: 'inherit', env: { ...process.env } });
    }
  }],
  ['build website', async () => {
    execFileSync('node', [join(ROOT, 'web', 'build.mjs'), '--url', state.url, '--anon', state.anon, '--out', join(outDir, 'site')],
      { stdio: 'inherit' });
  }],
  ['publish website (Cloudflare Pages)', async () => {
    for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) if (!env(k)) throw new Error(`missing ${k}`);
    const project = `${cfg.slug}-crm`;
    try { execFileSync('npx', ['--yes', 'wrangler@3', 'pages', 'project', 'create', project, '--production-branch', 'main'], { stdio: 'inherit' }); }
    catch { /* already exists */ }
    execFileSync('npx', ['--yes', 'wrangler@3', 'pages', 'deploy', join(outDir, 'site'), '--project-name', project, '--branch', 'main'], { stdio: 'inherit' });
    state.site = `https://${project}.pages.dev`;
  }],
];

(async () => {
  console.log(`${dry ? 'DRY RUN — nothing will be created. ' : ''}Setting up "${cfg.business.name}" (${cfg.slug}) in ${region}`);
  for (const [name, fn] of steps) {
    if (state.done.includes(name)) { ok(`${name} (already done)`); continue; }
    if (dry) { console.log(`• would: ${name}`); continue; }
    process.stdout.write(`… ${name}\n`);
    await fn();
    state.done.push(name); save();
    ok(name);
  }
  if (dry) { writeFileSync(join(outDir, '10_config.sql'), configSql(cfg)); ok(`config SQL preview: build/${cfg.slug}/10_config.sql`); return; }
  ok(`done. Site: ${state.site}  Supabase: ${state.ref}. Every automation and integration is OFF until switched on in Settings.`);
})().catch(e => { save(); die(e.message + '\n  (run the same command again to resume from this step)'); });
