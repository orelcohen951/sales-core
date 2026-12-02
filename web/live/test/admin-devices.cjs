// "מכשירים מחוברים" in admin.html (2026-11-26, 0127) on the BUILT file: list, disconnect one, disconnect all of a person.
const { chromium } = require('playwright'); const path = require('path');
const FILE = 'file://' + path.resolve(__dirname, '../../site/admin.html');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (aal) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: 'u1', aal, session_id: 's-me', exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }) + '.sig';
const user = { id: 'u1', email: 'orel@example.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
const sess = (aal) => ({ access_token: jwt(aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
let devs = [
  { session_id: 's-me', user_id: 'u1', full_name: 'אוראל כהן', device: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130 Safari/537.36', signed_in_at: '2026-11-24T10:35:00Z', last_seen: '2026-11-26T08:12:00Z', is_current: true },
  { session_id: 's2', user_id: 'u1', full_name: 'אוראל כהן', device: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605 Version/18 Mobile Safari/604.1', signed_in_at: '2026-11-24T21:30:00Z', last_seen: '2026-11-25T12:47:00Z', is_current: false },
  { session_id: 's3', user_id: 'u2', full_name: 'תמרה אוחנה', device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Safari/537.36', signed_in_at: '2026-11-24T11:17:00Z', last_seen: '2026-11-25T15:11:00Z', is_current: false },
  { session_id: 's4', user_id: 'u2', full_name: 'תמרה אוחנה', device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Safari/537.36', signed_in_at: '2026-11-26T08:24:00Z', last_seen: '2026-11-26T08:24:00Z', is_current: false },
];
const calls = [];
(async () => {
  const browser = await chromium.launch(); const pg = await browser.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.route('https://xinyjqjlkxhryzzclgze.supabase.co/**', (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method();
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/user') return json(user);
    if (p === '/auth/v1/token') return json(sess('aal2'));
    if (p === '/rest/v1/rpc/my_profile') return json({ id: 'u1', full_name: 'אוראל', role: 'admin', active: true, mfa: true, app_users: ['orel'] });
    if (p === '/rest/v1/rpc/mgr_devices') return json(devs);
    if (p === '/rest/v1/rpc/mgr_revoke_device') { const b = req.postDataJSON(); calls.push(['one', b.sid]); devs = devs.filter((d) => d.session_id !== b.sid); return json(1); }
    if (p === '/rest/v1/rpc/mgr_revoke_user_devices') { const b = req.postDataJSON(); calls.push(['all', b.target]); devs = devs.filter((d) => d.user_id !== b.target || d.is_current); return json(2); }
    return json(p.includes('/rpc/') ? null : []);
  });
  await pg.addInitScript((s) => { sessionStorage.setItem('sb-xinyjqjlkxhryzzclgze-auth-token', JSON.stringify(s)); }, sess('aal2'));
  await pg.goto(FILE); await pg.waitForTimeout(1500);
  const tab = pg.locator('button', { hasText: 'משתמשים' }).first(); await tab.click(); await pg.waitForSelector('.devices table', { timeout: 8000 });
  const t = await pg.locator('.devices').innerText(); if (process.env.SHOT) { await pg.setViewportSize({ width: 1200, height: 900 }); await pg.locator('.devices').screenshot({ path: process.env.SHOT }); }
  ok(/מחשב Mac · Chrome \(המכשיר הזה\)/.test(t), 'own current device marked');
  ok(/אייפון · Safari/.test(t) && /מחשב Windows · Chrome/.test(t), 'device names readable');
  ok((await pg.locator('.devices button', { hasText: 'ניתוק' }).count()) === 3, 'ניתוק on every device except the current one');
  await pg.locator('.devices tr', { hasText: 'אייפון' }).locator('button', { hasText: 'ניתוק' }).click(); await pg.waitForTimeout(800);
  ok(calls[0] && calls[0][0] === 'one' && calls[0][1] === 's2', 'disconnect one -> mgr_revoke_device(s2)');
  ok(!/אייפון/.test(await pg.locator('.devices').innerText()), 'list reloaded without it');
  await pg.locator('.devices button', { hasText: 'לנתק את כל 2 המכשירים' }).click(); await pg.waitForTimeout(800);
  ok(calls[1] && calls[1][0] === 'all' && calls[1][1] === 'u2', 'disconnect all of תמרה -> mgr_revoke_user_devices(u2)');
  ok(!/תמרה/.test(await pg.locator('.devices table').innerText()), 'תמרה has no devices left');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
