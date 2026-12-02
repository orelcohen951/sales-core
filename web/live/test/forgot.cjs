// "שכחתי סיסמה" with a code from the mail (Orel 2026-11-26), on the BUILT file:
// login -> forgot -> mail code (verifyOtp recovery, aal1) -> 2FA code (aal2) -> new password (PUT /user) -> app.
const { chromium } = require('playwright'); const path = require('path');
const FILE = 'file://' + path.resolve(__dirname, '../../site/index.html');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (aal) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: 'u1', aal, session_id: 's1', amr: [{ method: 'otp', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }) + '.sig';
const user = { id: 'u1', email: 'tohar@example.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
const sess = (aal) => ({ access_token: jwt(aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + aal, user });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const log = []; let aal = 'aal1';
(async () => {
  const browser = await chromium.launch(); const pg = await browser.newPage();
  pg.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
  await pg.route('https://xinyjqjlkxhryzzclgze.supabase.co/**', (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method(); log.push(m + ' ' + p + ' ' + (req.postData() || ''));
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/recover') return json({});
    if (p === '/auth/v1/verify') { const b = JSON.parse(req.postData()); return b.token === '12345678' ? json(sess('aal1')) : json({ code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403); }
    if (p === '/auth/v1/factors/f1/challenge') return json({ id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (p === '/auth/v1/factors/f1/verify') { aal = 'aal2'; return json(sess('aal2')); }
    if (p === '/auth/v1/user' && m === 'PUT') return aal === 'aal2' ? json(user) : json({ code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' }, 401);
    if (p === '/auth/v1/user') return json(user);
    if (p === '/rest/v1/rpc/my_profile') return json({ id: 'u1', full_name: 'טוהר', role: 'office', active: true, mfa: true, app_users: ['tohar'] });
    return json(p.includes('/rpc/') ? null : []);
  });
  await pg.goto(FILE); await pg.waitForSelector('#lu');
  await pg.fill('#lu', 'tohar@example.test');
  await pg.click('text=שכחתי סיסמה'); await pg.waitForSelector('#fc');
  ok(log.some((x) => x.startsWith('POST /auth/v1/recover')), 'reset mail requested');
  await pg.fill('#fc', '11111111'); await pg.press('#fc', 'Enter'); await pg.waitForTimeout(600);
  ok(await pg.locator('#fc').isVisible(), 'wrong mail code stays on the code card');
  await pg.fill('#fc', '1234 5678'); await pg.press('#fc', 'Enter');
  await pg.waitForSelector('#lc', { timeout: 5000 }); ok(true, '2FA code asked after the mail code');
  await pg.fill('#lc', '123456'); await pg.press('#lc', 'Enter');
  await pg.waitForSelector('#np', { timeout: 5000 }); ok(true, 'new password asked after 2FA');
  await pg.fill('#np', 'abcdefgh'); await pg.fill('#np2', 'abcdefgh'); await pg.press('#np2', 'Enter'); await pg.waitForTimeout(1500);
  ok(log.some((x) => x.startsWith('PUT /auth/v1/user')) && !(await pg.locator('#np').isVisible().catch(() => false)), 'password saved, left the password card');
  await browser.close(); console.log(fails ? 'FAILED ' + fails : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
