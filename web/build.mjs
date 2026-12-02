#!/usr/bin/env node
// Builds the web app into ONE self-contained index.html (+ _headers for Cloudflare Pages).
//   node web/build.mjs --url https://<ref>.supabase.co --anon <public anon key> --out <dir>
//   node web/build.mjs --demo businesses/example-clinic.json --out web/dist/demo     (no server, sample data)
// The same build serves any business: branding, roles, stages and fields are read from the database at runtime.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../tools/lib/config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const out = resolve(arg('--out') || join(HERE, 'dist', 'app'));
const demoFile = arg('--demo');
const url = arg('--url'), anon = arg('--anon');

let boot;
if (demoFile) {
  const cfg = JSON.parse(readFileSync(demoFile, 'utf8'));
  const errs = validate(cfg);
  if (errs.length) { console.error('config errors:\n- ' + errs.join('\n- ')); process.exit(1); }
  boot = { demo: cfg };
} else {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url || '') || !anon) { console.error('need --url https://<ref>.supabase.co and --anon <key> (or --demo <config.json>)'); process.exit(1); }
  if (/service_role/.test(Buffer.from((anon.split('.')[1] || ''), 'base64url').toString())) { console.error('refusing: that is the SERVICE ROLE key, never put it in a website'); process.exit(1); }
  boot = { url, anon };
}

const res = await build({ entryPoints: [join(HERE, 'src', 'main.js')], bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none' });
const js = `window.__SC=${JSON.stringify(boot)};\n` + res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync(join(HERE, 'src', 'styles.css'), 'utf8');
const sha = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
const supa = url ? `${url} ${url.replace('https://', 'wss://')}` : '';
const cspList = [`default-src 'none'`, `script-src ${sha(js)}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: https:`,
  `connect-src 'self' ${supa}`.trim(), `font-src 'self'`, `base-uri 'none'`, `form-action 'self'`, `manifest-src 'self'`];
const csp = cspList.join('; ');                                        // <meta> (frame-ancestors is ignored there)
const cspHeader = [...cspList, `frame-ancestors 'none'`].join('; ');   // _headers
const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>CRM</title>
<style>${css}</style>
</head>
<body>
<div id="app"><div class="loading">טוען…</div></div>
<script>${js}</script>
</body>
</html>
`;
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, '_headers'), `/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: ${cspHeader}
  Cache-Control: no-cache
`);
console.log(`✓ built ${join(out, 'index.html')} (${(html.length / 1024).toFixed(0)} KB${demoFile ? ', demo mode' : ''})`);
