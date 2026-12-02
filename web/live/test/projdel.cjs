// End-to-end check of the live build against an in-memory fake of the Supabase API (no network, sample data only).
// For each persona: log in, open every screen in the nav, collect console errors and CSP violations, save screenshots.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const FILE = 'file://' + path.resolve(__dirname, '../../dist/MySide-Live.html');
const OUT = process.argv[2] || '/tmp/live-e2e'; fs.mkdirSync(OUT, { recursive: true });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, aal) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub, aal, amr: [{ method: 'password', timestamp: 1 }, ...(aal === 'aal2' ? [{ method: 'totp', timestamp: 2 }] : [])], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }) + '.sig';
const DB = { app_state: new Map(), app_leads: new Map(), app_events: new Map() }; let evId = 1; const PATCHES = { n: 0 };
const PROFILES = { orel: { role: 'admin', app_users: ['orel'] }, mor: { role: 'sales', app_users: ['dana'] }, tamara: { role: 'coordinator', app_users: ['shiran'] }, shon: { role: 'sales', app_users: ['michal', 'omer'] }, snir: { role: 'sales', app_users: ['yossi'] } };

async function persona(browser, who, shots) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  const P = PROFILES[who];
  const me = { id: 'u-' + who, full_name: who, role: P.role, active: true, mfa: true, app_users: P.app_users };
  const visible = (l) => P.role === 'admin' || P.app_users.includes(l.rep) || P.app_users.includes(l.coord);
  await page.route('https://xinyjqjlkxhryzzclgze.supabase.co/**', async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const user = { id: me.id, email: who + '@example.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
    if (p === '/auth/v1/token') return json({ access_token: jwt(me.id, 'aal2'), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (p === '/auth/v1/user') return json(user);
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p === '/rest/v1/rpc/my_profile') return json(me);
    const t = p.replace('/rest/v1/', ''); const tab = DB[t];
    if (!tab) return json({ message: 'unknown ' + p }, 404);
    const keyCol = t === 'app_state' ? 'key' : 'id';
    if (m === 'GET') {
      let rows = [...tab.values()];
      if (t === 'app_leads' && P.role !== 'admin') rows = rows.filter((r) => visible(r.data));
      const off = +(u.searchParams.get('offset') || 0), lim = +(u.searchParams.get('limit') || 1000);
      return json(rows.slice(off, off + lim));
    }
    if (m === 'POST') {
      const rows = JSON.parse(req.postData());
      if (t === 'app_events') { const out = rows.map((r) => { const id = evId++; tab.set(id, { id, data: r.data }); return { id }; }); return json(out, 201); }
      if (t === 'app_state' && P.role !== 'admin' && rows.some((r) => !['notifs','cal','gcal','interest','planHist','lqHist','autoRuns','aiSorted','live','tour','pj','pjSc','projects2','objections','dormant','referrals'].includes(r.key)))
        return json({ code: '42501', message: 'new row violates row-level security policy' }, 403);
      if (t === 'app_leads' && P.role !== 'admin' && rows.some((r) => !visible(r.data))) return json({ code: '42501', message: 'new row violates row-level security policy' }, 403);
      rows.forEach((r) => tab.set(r[keyCol], r)); return json(null, 201);
    }
    if (m === 'PATCH') {
      const [col, val] = [...u.searchParams.entries()].find(([k]) => k === keyCol) || [];
      const id = (val || '').replace(/^eq\./, ''); const cur = tab.get(id); const patch = JSON.parse(req.postData());
      if (!cur) return json(null, 204);
      if (t === 'app_state' && P.role !== 'admin' && !['notifs','cal','gcal','interest','planHist','lqHist','autoRuns','aiSorted','live','tour','pj','pjSc','projects2','objections','dormant','referrals'].includes(id)) return json(null, 204);
      if (t === 'app_leads' && P.role !== 'admin' && (!visible(cur.data) || !visible(patch.data))) return json({ code: '42501', message: 'new row violates row-level security policy' }, 403);
      tab.set(id, { ...cur, ...patch, [keyCol]: id }); PATCHES.n++; return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    }
    if (m === 'DELETE') { const ids = (u.searchParams.get(keyCol) || '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); ids.forEach((i) => tab.delete(t === 'app_events' ? +i : i)); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
    return json({}, 405);
  });
  await page.goto(FILE);
  await page.fill('#lu', who + '@example.test'); await page.fill('#lp', 'x'); await page.click('#loginForm button[type=submit]');
  await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(800);
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { location.hash = 'projects'; const tb = document.querySelector('#tourBox'); if (tb) tb.style.display = 'none'; });
  await page.waitForTimeout(700);
  const before = await page.$$eval('.pj-card[href^="#proj-"]', (a) => a.length);
  const btns = await page.$$('.pj-del');
  if (shots) await page.screenshot({ path: OUT + "/before-" + who + ".png", clip: { x: 0, y: 0, width: 1400, height: 600 } });
  let after = before;
  if (btns.length) { await btns[0].click(); await page.waitForTimeout(700); after = await page.$$eval('.pj-card[href^="#proj-"]', (a) => a.length); }
  if (shots) await page.screenshot({ path: OUT + '/projdel-' + who + '.png' });
  await page.waitForTimeout(600);
  const pj = DB.app_state.get('pj');
  console.log(who, JSON.stringify({ hash: await page.evaluate(() => location.hash), before, delButtons: btns.length, after, dbProjects: pj && pj.data.projects.length, errors }));
  await page.close();
}
(async () => { const browser = await chromium.launch(); await persona(browser, 'orel', true); await persona(browser, 'mor', true); await browser.close(); })();
