// "זכור את המחשב" check (2026-11-24) on the BUILT file: password + 2FA code once, then a new tab opens signed in.
// Fake Supabase: password grant gives an aal1 session, the TOTP verify gives aal2. Data endpoints answer empty.
const { chromium } = require('playwright'); const path = require('path');
const FILE = 'file://' + path.resolve(__dirname, '../../site/index.html');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (aal) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: 'u1', aal, session_id: 's1', amr: [{ method: 'password', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }) + '.sig';
const user = { id: 'u1', email: 'orel@example.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
const sess = (aal) => ({ access_token: jwt(aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + aal, user });
const log = []; let revoked = false; let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext();
  ctx.on('page', (p) => p.on('pageerror', (e) => console.log('PAGEERROR', e.message)));
  await ctx.route('https://xinyjqjlkxhryzzclgze.supabase.co/**', (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method(); log.push(m + ' ' + p + (new URL(req.url()).search));
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/token' && revoked && new URL(req.url()).searchParams.get('grant_type') === 'refresh_token') return json({ code: 400, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }, 400);
    if (p === '/auth/v1/token') return json(sess(new URL(req.url()).searchParams.get('grant_type') === 'password' ? 'aal1' : 'aal2'));
    if (p === '/auth/v1/factors/f1/challenge') return json({ id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (p === '/auth/v1/factors/f1/verify') return json(sess('aal2'));
    if (p === '/auth/v1/user') return json(user);
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p === '/rest/v1/rpc/my_profile') return json({ id: 'u1', full_name: 'אוראל', role: 'admin', active: true, mfa: true, app_users: ['orel'] });
    if (p === '/rest/v1/rpc/app_leads_page') return json([]);
    return json(p.includes('/rpc/') ? null : []);
  });
  const st = (pg) => pg.evaluate(() => ({ rem: localStorage.getItem('myside-remember'), lk: Object.keys(localStorage).filter((k) => k.startsWith('sb-')), sk: Object.keys(sessionStorage).filter((k) => k.startsWith('sb-')) }));
  const onLogin = (pg) => pg.locator('#lu').isVisible().catch(() => false);
  async function fullLogin(remember) {
    const pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForSelector('#lu');
    await pg.fill('#lu', 'orel@example.test'); await pg.fill('#lp', 'x'); await pg.press('#lp', 'Enter');
    await pg.waitForSelector('#lc'); if (process.env.SHOT && remember) { await pg.setViewportSize({ width: 1200, height: 800 }); await pg.screenshot({ path: process.env.SHOT }); } ok(await pg.locator('#lrem').isChecked(), 'remember box shown on the code step, ticked by default');
    if (!remember) await pg.uncheck('#lrem');
    await pg.fill('#lc', '123456'); await pg.press('#lc', 'Enter'); await pg.waitForTimeout(1500);
    ok(!(await pg.locator('#lc').isVisible().catch(() => false)), 'code accepted');
    return pg;
  }
  // 1. remembered: session moves to localStorage, a new tab (no sessionStorage) is signed in with no password / code
  let pg = await fullLogin(true); let s = await st(pg);
  ok(+s.rem > Date.now() - 60e3 && +s.rem <= Date.now(), 'trusted-since = now (no end date)');
  ok(s.lk.length > 0 && s.sk.length === 0, 'session in localStorage only: ' + JSON.stringify(s));
  await pg.close(); pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForTimeout(2000);
  ok(!(await onLogin(pg)) && !(await pg.locator('#lc').isVisible().catch(() => false)), 'new tab: no password and no code asked');
  // 2. יציאה: clears this computer and ends the session on the server with scope=local
  log.length = 0; await pg.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "יציאה").click()); await pg.waitForSelector('#lu'); s = await st(pg);
  ok(!s.rem && !s.lk.length, 'after יציאה nothing stays on the computer');
  ok(log.some((x) => x.includes('/auth/v1/logout?scope=local')), 'logout is scope=local (other computers stay signed in): ' + log.filter((x) => x.includes('logout')));
  await pg.close(); pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForTimeout(1200); ok(await onLogin(pg), 'after יציאה a new tab asks for login'); await pg.close();
  // 3. not remembered: same as before (session only in this tab)
  pg = await fullLogin(false); s = await st(pg); ok(!s.rem && !s.lk.length && s.sk.length > 0, 'unticked: session in sessionStorage only');
  await pg.close(); pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForTimeout(1200); ok(await onLogin(pg), 'unticked: new tab asks for login'); await pg.close();
  // 4. security audit 30/11 (M3): a trusted device is trusted for 30 days. 31 days old -> password + code again, nothing left
  pg = await fullLogin(true); await pg.evaluate(() => localStorage.setItem('myside-remember', String(Date.now() - 31 * 864e5))); await pg.close();
  pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForTimeout(2000);
  ok(await onLogin(pg), '31 days later: login asked again'); s = await st(pg); ok(!s.rem && !s.lk.length, '31 days later: storage cleared: ' + JSON.stringify(s)); await pg.close();
  // 29 days old: still opens with no password / code
  pg = await fullLogin(true); await pg.evaluate(() => localStorage.setItem('myside-remember', String(Date.now() - 29 * 864e5))); await pg.close();
  log.length = 0; pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForTimeout(2000);
  ok(!(await onLogin(pg)) && !(await pg.locator('#lc').isVisible().catch(() => false)), '29 days later: still no password and no code');
  ok(!log.some((x) => x.includes('/auth/v1/logout')), '29 days later: session not revoked');
  ok(await pg.evaluate(() => document.querySelector('#login').hidden), 'login card hidden (app started): ' + await pg.locator('#login').textContent().catch(() => ''));
  // 5. manager disconnected this device: the next refresh fails -> back to login with a note, nothing left on the device
  revoked = true; await pg.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('auth-token')); const v = JSON.parse(localStorage.getItem(k)); v.expires_at = 1; localStorage.setItem(k, JSON.stringify(v)); });
  await pg.close(); pg = await ctx.newPage(); await pg.goto(FILE); await pg.waitForSelector('#lu', { timeout: 8000 }).catch(() => {});
  ok(await onLogin(pg), 'revoked: login asked again'); s = await st(pg); ok(!s.rem && !s.lk.length, 'revoked: storage cleared: ' + JSON.stringify(s));
  // 5b. revoked while the app is open (SIGNED_OUT event) -> login screen with the note
  revoked = false; pg = await fullLogin(true); await pg.waitForTimeout(500); revoked = true;
  await pg.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('auth-token')); const v = JSON.parse(localStorage.getItem(k)); v.expires_at = 1; localStorage.setItem(k, JSON.stringify(v)); });
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await pg.waitForSelector('#lu', { timeout: 40000 }).catch(() => {});
  ok(await onLogin(pg), 'revoked while open: back to login');
  const note = await pg.locator('.login-err').textContent().catch(() => ''); ok(/מנהל ניתק/.test(note), 'revoked note: ' + note);
  await browser.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
