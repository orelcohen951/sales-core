// End-to-end check of the live build against an in-memory fake of the Supabase API (no network, sample data only).
// For each persona: log in, open every screen in the nav, collect console errors and CSP violations, save screenshots.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
let FILE = 'file://' + path.resolve(__dirname, '../../dist/MySide-Live.html');
// PUSH=1: the built site (web/site) served over http://localhost, so the service worker (/sw.js) can register
const PUSHS = { subs: [], unsub: 0, tests: 0, key: require('crypto').createECDH('prime256v1').generateKeys().toString('base64url') };
if (process.env.PUSH) { const root = path.resolve(__dirname, '../../site'), T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/manifest+json', '.png': 'image/png' };
  require('http').createServer((q, r) => { const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
    if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8799).unref();
  FILE = 'http://localhost:8799/'; }
const OUT = process.argv[2] || '/tmp/live-e2e'; fs.mkdirSync(OUT, { recursive: true });
const VP = process.env.VP ? { width: +process.env.VP.split('x')[0], height: +process.env.VP.split('x')[1] } : { width: 1400, height: 900 };
const VP_H = () => VP.height;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, aal) => b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub, aal, amr: [{ method: 'password', timestamp: 1 }, ...(aal === 'aal2' ? [{ method: 'totp', timestamp: 2 }] : [])], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' }) + '.sig';
const DB = { app_state: new Map(), app_leads: new Map(), app_events: new Map() }; let evId = 1; const PATCHES = { n: 0 };
global.FAKE_DB = DB;   // hooks (live-sync.cjs) add server rows while the page runs
const LEADCALLS = {}, LEADWA = {}; const BOUGHT = [];   // lead_wa (0029) fake: lead id -> messages oldest first; lead_calls (0028) fake: lead id -> calls newest first
const RVT = {};    // revive template edits (0055)
const RVBF = [];   // revive_blast fake history
const PAYH = {};   // pay_hours fake (0056)
const LEADPAGES = { n: 0 }, NOTEREQ = { n: 0 };
const ESF = { tpls: [], calls: [], sent: [], state: {} };
const MCF = { items: [], marks: [] };   // meet_due / meet_mark fake (0041)
const RSF = { items: [], marks: [] };   // resched_due / resched_done fake (0073)
// DEALS=1: closed deals for invoicing (0043) in the bell popup
const DEALF = { marks: [], items: [
  { id: 1, lead: 'L1', kind: 'agr', name: 'דני לוי', idn: '123456782', phone: '', amount: 5770, total: 6808.6, rep: 'מור', via: 'Fireberry', at: new Date().toISOString(), done: null, how: null },
  { id: 2, lead: 'L2', kind: 'apt', name: 'רונית ברק', idn: '', phone: '', amount: 24000, total: 28320, rep: 'שון', via: 'סטטוס במערכת', at: new Date().toISOString(), done: null, how: null }] };
// same merge as the SQL trigger: every stored note stays in place, notes the browser added come after
const nkey = (n) => (n && n.fbId ? 'f:' + n.fbId : n && n.tv ? 't:' + n.tv : 'n:' + JSON.stringify(n));
function keepNotes(old, nu) {
  const tag = (arr) => { const c = {}; return (arr || []).map((n) => { const k = nkey(n); c[k] = (c[k] || 0) + 1; return [k + '#' + c[k], n]; }); };
  const o = tag(old.notes), c = new Map(tag(nu.notes)), ok = new Set(o.map((x) => x[0]));
  return { ...nu, notes: o.map(([k, n]) => (c.has(k) ? c.get(k) : n)).concat([...c].filter(([k]) => !ok.has(k)).map((x) => x[1])) };
}
// FBA=1: a Fireberry facts snapshot for the analytics screens (deterministic)
const FAKE_FBA = (() => { const L = [], M = [], d0 = new Date(); d0.setDate(1); d0.setMonth(d0.getMonth() - 1);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let r = 7; const R = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 400; i++) { const c = new Date(d0); c.setDate(1 + Math.floor(R() * 40)); if (c > new Date()) continue; const cd = iso(c);
    let f = R() < .1 ? 64 : 1; if (f & 1 && R() < .3) f |= 2; if (f & 2 && R() < .7) f |= 4; if (f & 4 && R() < .35) f |= 8; if (f & 8 && R() < .3) f |= 16; if (!(f & 2) && f & 1 && R() < .5) f |= 128;
    const e = new Date(c); e.setDate(e.getDate() + 5); const ed = f & 8 && e <= new Date() ? iso(e) : f & 8 ? cd : null;
    L.push([cd, Math.floor(R() * 5), f, ed, f & 16 ? ed : null, null]);
    if (f & 2) M.push([cd, f & 8 ? '9' : f & 4 ? '1' : R() < .5 ? '2' : '3', ['dana', 'yossi', 'michal'][i % 3], ['shiran', 'omer'][i % 2]]); }
  return { at: new Date().toISOString(), S: ['פייסבוק', 'וובינר <b>קריית גת</b>', 'גוגל', 'חבר מביא חבר', 'אתר'], L, M }; })();
// manager KPIs (mgr_kpis / mgr_feed): deterministic sample shaped like the RPC output
const FAKE_KPI = (() => { const t = (d, h) => new Date(Date.now() - d * 864e5 - (h || 0) * 36e5).toISOString(); const leads = [], meets = [], calls = [];
  const st = ['6', '6', '8', '9', '10', '50', '24', '9', '6', '10'];
  for (let i = 0; i < 30; i++) leads.push({ id: 'FB-K' + i, name: 'ליד בדיקה ' + i, created: t(i % 2, i), status: st[i % 10], coord: i % 7 === 0 ? 'omer' : i % 11 === 0 ? null : 'shiran', rep: null, noans: i % 3 ? String(i % 4) : '', src: ['פייסבוק', 'גוגל', 'וובינר'][i % 3], camp: i % 2 ? 'c1' : null,
    rFirst: st[i % 10] === '8' ? '3' : null, rNotrel: st[i % 10] === '10' ? '2' : null, rNotrel2: null, rInvalid: st[i % 10] === '50' ? '1' : null, notes: i % 5, lastNote: t(0, 1) });
  for (let i = 0; i < 14; i++) meets.push({ id: 'M' + i, lead: 'FB-K' + i, name: 'ליד בדיקה ' + i, start: t(i % 2 ? 0 : 1, -2 + i % 3), created: t(1 + i % 2, 3), status: ['9', '10', '8', '1', '2', '3', '11'][i % 7], seller: ['dana', 'yossi', 'michal'][i % 3], coord: i % 4 ? 'shiran' : 'omer', noBuy: i % 7 === 1 || i % 7 === 2 ? '1' : null, cancel: i % 7 === 4 ? '2' : null, src: 'פייסבוק', camp: 'c1', prior: i % 5 === 0 ? 1 : 0, signedAt: i === 3 ? t(5) : null, createdBy: 'shiran' });
  for (let i = 0; i < 40; i++) calls.push([t(i % 2, i % 8), i % 5 ? 'shiran' : 'omer', 30 + i * 17, i % 3 ? '1' : '3', '2', 'FB-K' + (i % 30), '']);
  return { at: t(0), from: '2026-11-16', to: '2026-11-30', P: { campaign: { c1: 'קמפיין נובמבר' }, reason_first: { 3: 'רוצה לחשוב על זה' }, reason_notrel: { 2: 'טימינג' }, reason_invalid: { 1: 'לא ענה מעולם לטלפון' }, reason_nobuy: { 1: 'טיימינג' }, reason_cancel: { 2: 'ביטל בזמן (יש זיכוי)' }, meet_status: { 1: 'התקיימה', 2: 'בוטלה', 3: 'נקבעה', 8: 'פולואפ', 9: 'הגיע וחתם', 10: 'הגיע ולא חתם', 11: 'לתאם מחדש' }, process: { 1: 'התחלת תהליך - ממתין לתכנית כלכלית', 5: 'בתהליך - טיוטת חוזה' } },
    ST: { 6: 'חדש 🔥', 8: 'בוצעה שיחה ראשונית ✴️', 9: 'תואמה פגישה 📒', 10: 'לא רלוונטי ⛔', 24: 'תיאום פגישה מחדש', 50: 'ליד לא תקין' }, leads, meets, calls, callsSynced: t(0),
    process: [{ id: 'FB-P1', name: 'לקוח בתהליך', process: '5', rep: 'yossi', start: t(40), stageSince: null }, { id: 'FB-P2', name: 'לקוח 2', process: '1', rep: 'yossi', start: t(120), stageSince: t(0, 2) }], logSince: t(0, 5) }; })();
// company_dash (0017): deterministic daily counts from 2026-05-01 to today, tiles and one saved target
const FAKE_CD = (() => { const iso = (d) => d.toISOString().slice(0, 10), today = new Date(), t = iso(today), days = {}; let r = 11; const R = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  const base = { leads: 4, m_set: 1.2, m_held: .8, agr: .3, fp: .05, y1: .12, y2: .05, y1all: .15, y2all: .07 };
  for (const k in base) { days[k] = {}; for (let d = new Date('2026-05-01T12:00:00Z'); iso(d) <= t; d.setUTCDate(d.getUTCDate() + 1)) { const n = Math.floor(R() * base[k] * 2 + (R() < base[k] % 1 ? 1 : 0)); if (n) days[k][iso(d)] = n; } }
  const mp = []; let j = 0; for (const d in days.m_set) for (let i = 0; i < days.m_set[d]; i++, j++) { const md = new Date(d + 'T12:00:00Z'); md.setUTCDate(md.getUTCDate() + 3);
    mp.push([d, iso(md), ['9', '10', '8', '2', '3'][j % 5], ['dana', 'yossi'][j % 2], ['shiran', 'omer'][j % 2]]); }
  const tl = (n) => ({ n, rows: Array.from({ length: n }, (_, i) => ['FB-K' + i, 'ליד בדיקה ' + i, t]) });
  return { at: today.toISOString(), today: t, month: t.slice(0, 8) + '01', from: '2026-05-01', days, mp, targets: { m_set: { v: 40, at: today.toISOString() }, deals: { v: 11, at: today.toISOString() }, agr: { v: 12, at: today.toISOString() }, m_held: { v: 35, at: today.toISOString() } },
    tiles: (() => { const m0 = t.slice(0, 8) + '01', d0 = new Date(m0 + 'T12:00:00Z'); d0.setUTCMonth(d0.getUTCMonth() - 1); const mp = iso(d0);
      const sum = (k, a, b) => { let n = 0; for (const x in days[k] || {}) if (x >= a && x < b) n += days[k][x]; return n; };
      const T = { m_future: tl(10), drafts: tl(10), inproc: tl(17) };
      for (const k of ['leads', 'm_set', 'm_held', 'agr', 'fp', 'y1', 'y2']) { T[k] = tl(sum(k, m0, '9999')); T[k + '_prev'] = tl(sum(k, mp, m0)); }
      return T; })() }; })();
// company_dash_falls (0030): the real shape and mix since 1.5.26 (65 agreements: יד 1 19 bought / 4 fell / 9 open, יד 2 9 / 10 / 14), no names
const FAKE_FALLS = (() => { const R = [['1','11',19],['1','12',4],['1','10',9],['2','5',9],['2','7',10],['2','8',14]], out = []; let i = 0;
  const PN = { 1: 'התחלת תהליך - ממתין לתכנית כלכלית', 3: 'בתהליך - ממתין למאצ׳', 5: 'בתהליך - סגר עסקה ממתין למפתח', 7: 'ירד מליווי', 8: 'STAND BY', 10: 'עסקה ספציפית', 11: 'רכש פריסייל', 12: 'ירד מפריסייל' };
  for (const [t, p, n] of R) for (let j = 0; j < n; j++, i++) { const d = new Date(Date.UTC(2026, 4, 1 + (i * 3) % 196)).toISOString().slice(0, 10), o = p === '7' || p === '12' ? 'fell' : p === '11' || p === '5' ? 'bought' : 'open';
    const fd = p === '7' ? new Date(Date.parse(d) + (20 + j * 9) * 864e5).toISOString().slice(0, 10) : null;
    out.push(['D' + i, 'FB-K' + (i % 30), 'ליד בדיקה ' + (i % 30), t, d, p, o, fd, o === 'bought' ? d : null, 'yossi', PN[p]]); }
  // REAL_FALLS=<file>: rows "id|type|process|agreement|bought|left|..|mst" exported by hand, for a screenshot with the real mix (file never committed)
  if (process.env.REAL_FALLS) return fs.readFileSync(process.env.REAL_FALLS, 'utf8').trim().split('\n').map((l, i) => { const [id, t, p, d, bd, fd] = l.split('|'), o = p === '7' || p === '12' ? 'fell' : p === '5' || p === '6' || p === '11' ? 'bought' : 'open';
    return [id, 'FB-K' + (i % 30), 'לקוח ' + (i + 1), t, d, p, o, fd || null, bd || null, null, PN[p] || p]; });
  return out; })();
// vc_metrics: Tamara's real talk minutes 15-17/11 (44, 52, 78) -> daily average 58 min; Shon's calls sit under 'omer'
const FAKE_VC = [['2026-11-15', 'shiran', 44], ['2026-11-16', 'shiran', 52], ['2026-11-17', 'shiran', 78], ['2026-11-16', 'omer', 30], ['2026-11-16', 'dana', 12], ['2026-11-16', 'x:רוין', 500]]
  .map(([day, who, m]) => ({ day, who, dials: 40, answered: 20, talk: m * 60, incoming: 5, missed: 1, leads: 15 }));
const FAKE_FEED = FAKE_KPI.leads.slice(0, 12).map((l, i) => ({ at: new Date(Date.now() - i * 9e5).toISOString(), kind: ['status', 'noans', 'meet_new', 'meet_status', 'process'][i % 5], lead: l.id, name: l.name, from: '6', to: ['9', '2', '3', '10', '5'][i % 5], coord: l.coord, rep: 'dana', seller: 'dana', mcoord: 'shiran', mstart: new Date().toISOString(), noBuy: '1' }));
const PROFILES = { orel: { role: 'admin', app_users: ['orel'] }, mor: { role: 'sales', app_users: ['dana'] }, tamara: { role: 'coordinator', app_users: ['shiran'] }, shon: { role: 'sales', app_users: ['shon'] }, snir: { role: 'sales', app_users: ['yossi'] }, tohar: { role: 'office', app_users: ['tohar'] }, mark: { role: 'sales', app_users: ['mark'] }, nona: { role: 'sales', app_users: ['nona'] } };

async function persona(browser, who, shots) {
  const page = await browser.newPage(process.env.VP ? { viewport: VP, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: VP, colorScheme: process.env.DARK ? 'dark' : 'light', deviceScaleFactor: process.env.DSF ? +process.env.DSF : 1 });
  if (process.env.CPUALL && who === (process.env.IDLEWHO || 'mor')) { const c0 = await page.context().newCDPSession(page); await c0.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPUALL }); }
  const errors = [];
  if (process.env.PUSH && who === 'orel') await page.context().grantPermissions(['notifications'], { origin: 'http://localhost:8799' });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + (process.env.STACK ? ' @@ ' + String(e.stack).split('\n').slice(1, 4).join(' ').replace(/file:[^ ]*:/g, 'L:') : '')));
  page.on('response', (r) => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname + ' ' + (r.request().postData() || '').slice(0, 80)); });
  const P = PROFILES[who];
  const me = { id: 'u-' + who, full_name: who, role: P.role, active: true, mfa: true, app_users: P.app_users };
  const visible = (l) => P.role === 'admin' || P.role === 'office' || P.app_users.includes(l.rep) || P.app_users.includes(l.coord)
    || (Array.isArray(l.tasks) && l.tasks.some((t) => t && t.who && P.app_users.includes(t.who)))   // 0110: data.tw (a task given to me)
    || (Array.isArray(l.mw) && l.mw.some((x) => P.app_users.includes(x)));   // 0193: a meeting was set with me
  await page.route('https://xinyjqjlkxhryzzclgze.supabase.co/**', async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const user = { id: me.id, email: who + '@example.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
    if (p === '/auth/v1/token') return json({ access_token: jwt(me.id, 'aal2'), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    if (p === '/auth/v1/user') return json(user);
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p === '/rest/v1/rpc/my_profile') return json(me);
    if (p === '/rest/v1/rpc/meet_due') return json({ now: new Date().toISOString(), items: MCF.items.filter((x) => DB.app_leads.has(x.lead) && visible(DB.app_leads.get(x.lead).data)) });
    if (p === '/rest/v1/rpc/resched_due') return json({ now: new Date().toISOString(), items: RSF.items.filter((x) => DB.app_leads.has(x.lead) && visible(DB.app_leads.get(x.lead).data)) });
    if (p === '/rest/v1/rpc/resched_done') { const b = req.postDataJSON(); RSF.marks.push(b); RSF.items = RSF.items.filter((x) => x.id !== b.p_id); return json(b.p_how === 'cancel' ? { ok: true, cancelled: 'MID-RS' } : { ok: true }); }   // 0173: cancel returns the cancelled meeting
    if (p === '/rest/v1/rpc/meet_mark') { const b = req.postDataJSON(); MCF.marks.push(b); MCF.items = MCF.items.filter((x) => x.id !== b.p_id); return json({ ok: true }); }
    // lead_deals (0040) fake: deterministic Fireberry deals for the visible clients in stage won / meeting (types 1/2/3, several processes)
    if (p === '/rest/v1/rpc/lead_deals') { const P3 = [['2', '8'], ['2', '3'], ['2', '4'], ['2', '5'], ['1', '10', '4'], ['1', '1', '2'], ['3', '13'], ['2', '7'], ['1', '11', '4'], ['2', '1']];
      const PN = { 1: 'התחלת תהליך - ממתין לתכנית כלכלית', 3: 'בתהליך - ממתין למאצ׳', 4: 'בתהליך - טיוטת חוזה', 5: 'בתהליך - סגר עסקה ממתין למפתח', 7: 'ירד מליווי', 8: 'STAND BY', 10: 'עסקה ספציפית', 11: 'רכש פריסייל', 13: 'ממתין לתכנון פיננסי בלבד' };
      const out = []; let i = 0; for (const [id, r] of DB.app_leads) { if (!visible(r.data) || !['won', 'meeting'].includes(r.data.stage)) continue; if (i % 3 === 2) { i++; continue; } const [t, pr, pj] = P3[i % P3.length];
        out.push([id, 'D-' + id, t, pr, PN[pr], pj || null, pj === '4' ? 'נתיבות' : pj === '2' ? 'קריית אתא שכונת אבוקדו סיבוב שני' : null, new Date(Date.now() - (40 + i) * 864e5).toISOString(), new Date(Date.now() - (3 + i % 20) * 864e5).toISOString(), 'yossi']); i++; }
      return json(out); }
    // fp_dash (0099) fake: יד 1 / יד 2 deals over the last ~8 months; some bought this month, some agreements from Snir's meetings
    if (p === '/rest/v1/rpc/fp_dash') { if (!['orel', 'snir'].includes(who)) return json({ message: 'forbidden' }, 403);
      const day = (n) => { const d = new Date(Date.now() - n * 864e5); return d.toISOString().slice(0, 10); }, out = []; let i = 0;
      for (const [id, r] of DB.app_leads) { if (!['won', 'meeting'].includes(r.data.stage)) continue; const t = i % 2 ? '2' : '1', age = 10 + (i * 17) % 230;
        const bought = i % 4 === 0 ? day(Math.max(0, age - 40 - (i % 30))) : i % 7 === 1 ? day(1 + i % 3) : null, pr = bought ? (t === '1' ? '11' : '5') : ['1', '3', '4', '8', '7'][i % 5];
        out.push(['D-' + id, id, t, pr, day(age), bought, i % 3 ? 'yossi' : 'dana', i % 5 ? '9' : '10', i % 2 ? 'yossi' : 'dana', visible(r.data) ? r.data.name : null]); i++; }
      return json(out); }
    if (p === '/rest/v1/rpc/push_status') return json(who === 'orel' ? { allowed: true, key: PUSHS.key, devices: PUSHS.subs.length } : { allowed: false });
    if (p === '/rest/v1/rpc/push_subscribe') { PUSHS.subs.push(req.postDataJSON()); return json({ ok: true }); }
    if (p === '/rest/v1/rpc/push_unsubscribe') { PUSHS.unsub++; return json({ removed: 1 }); }
    if (p === '/rest/v1/rpc/push_test') { PUSHS.tests++; return json({ ok: true }); }
    if (p === '/rest/v1/rpc/deal_list') return json(who === 'orel' ? { allowed: true, items: DEALF.items } : { allowed: false });
    // 0162 collect_list / collect_pay / collect_void (Nona's "יתרות לגבייה"); same rule as the server: nona + admin/office
    if (p.startsWith('/rest/v1/rpc/collect_')) { const P = PROFILES[who], ok = ['admin', 'office'].includes(P.role) || P.app_users.includes('nona'); if (!ok) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden","code":"42501"}' });
      const C = global.COLF || (global.COLF = { n: 3, items: [{ id: 5, kind: 'apt', name: 'יהודה רייזמן', idn: '', phone: '0525448902', amount: 36230, vat: 0.18, total: 42751.4, rep: 'שניר עיני', at: new Date(Date.now() - 864e5).toISOString(), inv: false, pays: [] },
        { id: 6, kind: 'agr', name: 'דני לוי', idn: '123456782', phone: '0501234567', amount: 5770, vat: 0.18, total: 6808.6, rep: 'מור', at: new Date(Date.now() - 3 * 864e5).toISOString(), inv: true, pays: [{ id: 1, amount: 3000, method: 'credit', on: new Date().toISOString().slice(0, 10), note: 'תשלום 1 מתוך 2', by: 'נונה' }] },
        { id: 7, kind: 'agr', name: 'רונית ברק', idn: '', phone: '', amount: 5770, vat: 0.18, total: 6808.6, rep: 'מור', at: new Date(Date.now() - 9 * 864e5).toISOString(), inv: true, pays: [{ id: 2, amount: 6808.6, method: 'transfer', on: new Date(Date.now() - 8 * 864e5).toISOString().slice(0, 10), note: null, by: 'נונה' }] }], calls: [] });
      const fn = p.slice('/rest/v1/rpc/'.length), b = req.postDataJSON() || {}; C.calls.push([fn, b]);
      const calc = () => C.items.forEach((x) => { x.paid = Math.round(x.pays.reduce((s, q) => s + q.amount, 0) * 100) / 100; x.bal = Math.round((x.total - x.paid) * 100) / 100; });
      if (fn === 'collect_pay') { const x = C.items.find((i) => i.id === b.p_alert); if (!x) return json({ message: 'not_found' }, 400); x.pays.push({ id: C.n++, amount: b.p_amount, method: b.p_method, on: b.p_on, note: b.p_note, by: 'נונה' }); return json({ ok: true }); }
      if (fn === 'collect_void') { C.items.forEach((x) => { x.pays = x.pays.filter((q) => q.id !== b.p_id); }); return json({ ok: true }); }
      calc(); return json({ items: C.items }); }
    // 0187 dev_list / dev_fee_save / dev_fee_cancel / dev_pay / dev_void / dev_project_save ("גבייה מקבלן"): global.DVF, same calc as the server
    if (p.startsWith('/rest/v1/rpc/dev_')) { const P = PROFILES[who], ok = ['admin', 'office'].includes(P.role) || P.app_users.includes('nona'); if (!ok) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden","code":"42501"}' });
      const dd = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const F = global.DVF || (global.DVF = { n: 100, calls: [], projects: [
          { id: 1, name: 'קריית אתא שכונת אבוקדו סיבוב שני', developer: 'אבוקדו נדל״ן', fb: '2', kind: 'pct', pct: 2, fixed: null, min: 22000, days: 30, terms: 'משולם אחרי 15% מהתמורה, נגד חשבונית', contact: 'יעל 050-1111111', active: true },
          { id: 2, name: 'נוף ים כרמל', developer: null, fb: '8', kind: 'pct', pct: null, fixed: null, min: null, days: null, terms: null, contact: null, active: true },
          { id: 3, name: 'אקווה אשדוד', developer: 'אקווה בנייה', fb: '6', kind: 'fixed', pct: null, fixed: 30000, min: null, days: 45, terms: null, contact: null, active: true }],
        fees: [
          { id: 11, lead: 'FB-R', name: 'יהודה רייזמן', pid: null, apt: null, price: null, manual: null, vat: 0.18, signed: dd(2), due_manual: null, inv_no: null, inv_on: null, note: null, rep: 'שניר עיני', via: 'auto', fb: true, cx: false, pays: [] },
          { id: 12, lead: 'L2', name: 'דני לוי', pid: 1, apt: 'בניין 1 דירה 7, 4 חד׳', price: 1500000, manual: null, vat: 0.18, signed: dd(40), due_manual: null, inv_no: '1043', inv_on: dd(35), note: null, rep: 'שניר עיני', via: 'fb', fb: true, cx: false, pays: [{ id: 1, amount: 10000, method: 'transfer', on: dd(5), note: 'תשלום 1 מתוך 2', by: 'נונה' }] },
          { id: 13, lead: 'L3', name: 'רונית ברק', pid: 3, apt: 'דירה 22', price: 2100000, manual: null, vat: 0.18, signed: dd(10), due_manual: null, inv_no: null, inv_on: null, note: null, rep: 'מור', via: 'auto', fb: true, cx: false, pays: [] },
          { id: 14, lead: 'L4', name: 'משה כהן', pid: 1, apt: 'בניין 2 דירה 3', price: 1200000, manual: 25000, vat: 0.18, signed: dd(90), due_manual: null, inv_no: '1001', inv_on: dd(80), note: null, rep: 'שניר עיני', via: 'fb', fb: true, cx: false, pays: [{ id: 2, amount: 29500, method: 'transfer', on: dd(50), note: null, by: 'נונה' }] }],
        cands: [{ deal: 'D-90', lead: 'L9', name: 'אבי מזרחי', project: 'פתח תקווה', pid: null, on: dd(120) }, { deal: 'D-91', lead: 'L8', name: 'שירה לוי', project: 'נוף ים כרמל', pid: 2, on: dd(9) }] });
      const fn = p.slice('/rest/v1/rpc/'.length), b = req.postDataJSON() || {}; F.calls.push([fn, b]); const today = dd(0);
      if (fn === 'dev_project_save') { const q = b.p; const row = { name: q.name, developer: q.developer || null, kind: q.kind, pct: q.pct ? +q.pct : null, fixed: q.fixed ? +q.fixed : null, min: q.min ? +q.min : null, days: q.days ? +q.days : null, terms: q.terms || null, contact: q.contact || null };
        if (q.id) Object.assign(F.projects.find((x) => x.id === q.id), row, q.active === undefined ? {} : { active: q.active }); else F.projects.push(Object.assign({ id: F.n++, fb: null, active: true }, row)); return json({ ok: true }); }
      if (fn === 'dev_fee_save') { const q = b.p, row = { pid: q.pid ? +q.pid : null, apt: q.apt || null, price: q.price ? +q.price : null, manual: q.amount ? +q.amount : null, signed: q.signed || null, due_manual: q.due || null, inv_no: q.inv_no || null, inv_on: q.inv_on || null, note: q.note || null };
        if (q.id) Object.assign(F.fees.find((x) => x.id === q.id), row);
        else if (q.deal) { const c = F.cands.find((x) => x.deal === q.deal); F.cands = F.cands.filter((x) => x !== c); F.fees.push({ id: F.n++, lead: c.lead, name: c.name, pid: c.pid, apt: null, price: null, manual: null, vat: 0.18, signed: c.on, due_manual: null, inv_no: null, inv_on: null, note: null, rep: null, via: 'fb', fb: true, cx: false, pays: [] }); }
        else F.fees.push(Object.assign({ id: F.n++, lead: null, name: q.name, vat: 0.18, rep: null, via: 'manual', fb: false, cx: false, pays: [] }, row)); return json({ ok: true }); }
      if (fn === 'dev_fee_cancel') { F.fees.find((x) => x.id === b.p_id).cx = b.p_on; return json({ ok: true }); }
      if (fn === 'dev_pay') { F.fees.find((x) => x.id === b.p_fee).pays.push({ id: F.n++, amount: b.p_amount, method: b.p_method, on: b.p_on, note: b.p_note, by: 'נונה' }); return json({ ok: true }); }
      if (fn === 'dev_void') { F.fees.forEach((x) => { x.pays = x.pays.filter((q) => q.id !== b.p_id); }); return json({ ok: true }); }
      const items = F.fees.map((f) => { const pr = F.projects.find((x) => x.id === f.pid) || {}; const calc = pr.kind === 'fixed' ? pr.fixed || null : pr.pct && f.price ? Math.round(Math.max(f.price * pr.pct / 100, pr.min || 0) * 100) / 100 : null;
        const fee = f.manual != null ? f.manual : calc, total = fee == null ? null : Math.round(fee * (1 + f.vat) * 100) / 100, paid = f.pays.reduce((s, q) => s + q.amount, 0);
        const due = f.due_manual || (f.signed && pr.days != null ? new Date(new Date(f.signed).getTime() + pr.days * 864e5).toISOString().slice(0, 10) : null);
        const st = f.cx ? 'cancelled' : total == null ? 'nodata' : paid >= total - 0.5 ? 'paid' : paid > 0 ? 'part' : due && due < today ? 'late' : f.inv_no || f.inv_on ? 'inv' : 'wait';
        return Object.assign({}, f, { project: pr.name || null, developer: pr.developer || null, calc, fee, total, how: f.manual != null ? 'manual' : calc == null ? null : pr.kind, due, paid, bal: total == null ? null : Math.round((total - paid) * 100) / 100, st, late: !f.cx && !!due && due < today && paid < (total || 1) - 0.5 }); });
      return json({ projects: F.projects.map((x) => Object.assign({ n: F.fees.filter((f) => f.pid === x.id && !f.cx).length }, x)), items, cands: F.cands }); }
    // 0170 work clock fake (work_me / work_start / work_stop / work_month / work_fix / work_add / work_del): global.WKF
    if (p.startsWith('/rest/v1/rpc/work_')) { const P = PROFILES[who], fn = p.slice('/rest/v1/rpc/'.length), b = req.postDataJSON() || {};
      const F = global.WKF || (global.WKF = { n: 10, calls: [], shifts: (() => { const out = [], now = Date.now(); let id = 1;
        for (let i = 1; i <= 12; i++) { const d = new Date(now - i * 864e5); if (d.getUTCDay() === 5 || d.getUTCDay() === 6) continue;
          const s = new Date(d.toISOString().slice(0, 10) + 'T06:' + String(i * 3 % 60).padStart(2, '0') + ':00Z');
          out.push({ id: id++, persona: 'shiran', start: s.toISOString(), end: new Date(s.getTime() + (8 * 60 + i * 7) * 6e4).toISOString(), how: i === 4 ? 'admin' : 'btn', note: i === 4 ? 'שכחה ללחוץ' : null, edited: i === 4 ? 'אוראל כהן' : null });
          out.push({ id: id++, persona: 'dana', start: new Date(s.getTime() + 3 * 36e5).toISOString(), end: i === 1 ? null : new Date(s.getTime() + (3 * 60 + 7 * 60 + i * 5) * 6e4).toISOString(), how: 'btn', note: null, edited: null }); }
        return out; })() });
      F.calls.push([fn, b]);
      const mine = (P.app_users || []).find((x) => ['shiran', 'dana'].includes(x)), mins = (x) => x.end ? Math.round((new Date(x.end) - new Date(x.start)) / 6e4) : 0;
      const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }), today = day(Date.now());
      const meOut = () => { const o = F.shifts.find((x) => x.persona === mine && !x.end), my = F.shifts.filter((x) => x.persona === mine && x.end);
        return { can: true, persona: mine, open: o ? { id: o.id, start: o.start, stale: day(o.start) < today } : null, today_min: my.filter((x) => day(x.start) === today).reduce((s, x) => s + mins(x), 0), month_min: my.filter((x) => day(x.start).slice(0, 7) === today.slice(0, 7)).reduce((s, x) => s + mins(x), 0), today, recent: F.shifts.filter((x) => x.persona === mine && (Date.now() - new Date(x.start)) < 8 * 864e5).sort((x, y) => y.start.localeCompare(x.start)).map((x) => ({ id: x.id, d: day(x.start), start: x.start, end: x.end, min: mins(x), how: x.how, open: !x.end })) }; };
      const deny = () => route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden","code":"42501"}' });
      if (fn === 'work_me') return json(mine ? meOut() : { can: false });
      if (fn === 'work_report') { if (!mine) return deny(); const isoOf = (d, t) => new Date(new Date(d + 'T' + t + ':00Z').getTime() - 2 * 36e5).toISOString(); const st = isoOf(b.p_day, b.p_start); let en = isoOf(b.p_day, b.p_end); if (en <= st) en = new Date(new Date(en).getTime() + 864e5).toISOString();
        const x = b.p_id ? F.shifts.find((i) => i.id === b.p_id && i.persona === mine) : F.shifts.find((i) => i.persona === mine && !i.end && day(i.start) === b.p_day);
        if (x) Object.assign(x, { start: st, end: en, how: 'self' }); else F.shifts.push({ id: F.n++, persona: mine, start: st, end: en, how: 'self' }); return json(meOut()); }
      if (fn === 'work_unreport') { if (!mine) return deny(); F.shifts = F.shifts.filter((i) => !(i.id === b.p_id && i.persona === mine)); return json(meOut()); }
      if (fn === 'work_in') { if (!mine) return deny(); if (F.shifts.some((x) => x.persona === mine && !x.end)) return json({ message: 'open_exists', code: '22023' }, 400); F.shifts.push({ id: F.n++, persona: mine, start: new Date(new Date(b.p_day + 'T' + b.p_start + ':00Z').getTime() - 2 * 36e5).toISOString(), end: null, how: 'self' }); return json(meOut()); }
      if (fn === 'work_out') { if (!mine) return deny(); const o = F.shifts.find((x) => x.persona === mine && !x.end); if (!o) return json({ message: 'no_open', code: 'P0002' }, 400); let en = new Date(new Date(day(o.start) + 'T' + b.p_end + ':00Z').getTime() - 2 * 36e5); if (en <= new Date(o.start)) en = new Date(en.getTime() + 864e5); o.end = en.toISOString(); o.how = 'self'; return json(meOut()); }
      if (fn === 'work_start') { if (!mine) return deny(); const o = F.shifts.find((x) => x.persona === mine && !x.end); if (o && day(o.start) < today) return json({ message: 'open_stale', code: '22023' }, 400); if (!o) F.shifts.push({ id: F.n++, persona: mine, start: new Date().toISOString(), end: null, how: 'btn' }); return json(meOut()); }
      if (fn === 'work_stop') { if (!mine) return deny(); const o = F.shifts.find((x) => x.persona === mine && !x.end); if (o) { o.end = b.p_end || new Date(Math.max(Date.now(), new Date(o.start).getTime() + 6e4)).toISOString(); o.how = b.p_end ? 'self' : 'btn'; } return json(meOut()); }
      const view = P.role === 'admin' || P.app_users.includes('nona'), edit = P.role === 'admin';
      if (fn === 'work_month') { if (!view) return deny(); const m = b.p_month || today.slice(0, 7);
        return json({ month: m, can_edit: edit, today, people: [['shiran', 'תמרה'], ['dana', 'מור']].map(([pp, name]) => { const S = F.shifts.filter((x) => x.persona === pp && day(x.start).slice(0, 7) === m).sort((x, y) => x.start.localeCompare(y.start)); const D = {};
          S.forEach((x) => { const d = day(x.start); (D[d] = D[d] || []).push(x); });
          const days = Object.keys(D).sort().map((d) => ({ d, min: D[d].reduce((s, x) => s + mins(x), 0), open: D[d].some((x) => !x.end), shifts: D[d].map((x) => ({ id: x.id, start: x.start, end: x.end, min: mins(x), how: x.how, note: x.note || null, edited: x.edited || null, open: !x.end })) }));
          return { persona: pp, name, total_min: days.reduce((s, x) => s + x.min, 0), days_n: days.filter((x) => x.min > 0).length, open_n: S.filter((x) => !x.end).length, days }; }) }); }
      if (!edit) return deny();
      if (fn === 'work_fix') { const x = F.shifts.find((i) => i.id === b.p_id); Object.assign(x, { start: b.p_start, end: b.p_end, note: b.p_note, how: 'admin', edited: 'אוראל כהן' }); return json({ ok: true }); }
      if (fn === 'work_add') { F.shifts.push({ id: F.n++, persona: b.p_persona, start: b.p_start, end: b.p_end, note: b.p_note, how: 'admin', edited: 'אוראל כהן' }); return json({ ok: true }); }
      if (fn === 'work_del') { F.shifts = F.shifts.filter((i) => i.id !== b.p_id); return json({ ok: true }); }
      return json(null); }
    if (p === '/rest/v1/rpc/deal_mark') { const b = req.postDataJSON(); DEALF.marks.push(b); const x = DEALF.items.find((i) => i.id === b.p_id); if (x) { x.done = b.p_how === 'open' ? null : new Date().toISOString(); x.how = b.p_how === 'open' ? null : b.p_how; } return json({ ok: true }); }
    // pre-meeting brief (0148) fake: global.MBF_ON = who may use it; MBF_ROWS[lead] = the stored brief; a request finishes on the next get
    if (p.startsWith('/rest/v1/rpc/mb_')) { const F = global.MBFF = global.MBFF || { rows: {}, req: [] }; const b = m === 'POST' ? (req.postDataJSON() || {}) : {};
      const can = P.role === 'admin' || (global.MBF_ON || []).includes(who);
      if (p.endsWith('/mb_me')) return json({ on: !!(global.MBF_ON || []).length, can, min: 60 });
      if (!can) return json({ message: 'forbidden' }, 403);
      if (p.endsWith('/mb_request')) { F.req.push(b.p_lead); F.rows[b.p_lead] = Object.assign({}, F.rows[b.p_lead] || { st: 'queued' }, { busy: true, pend: 1 }); return json({ ok: true, id: F.req.length }); }
      if (p.endsWith('/mb_get')) { const r = F.rows[b.p_lead]; if (r && r.pend && r.pend++ > 1 && global.MBF_BRIEF) { F.rows[b.p_lead] = Object.assign({}, global.MBF_BRIEF, { busy: false }); } return json(F.rows[b.p_lead] || null); }
      return json(null); }
    // meeting recordings (0095) fake: global.MRF keeps what the page did
    // 0171 fb_files_of + signed link for bucket fb-files (Mark / Nona get an empty list, like private.limited_role())
    // 0174 client files fake: lf_list / lf_slot / lf_done / lf_del + bucket lead-files (Mark: nothing; Nona: only deals)
    if (p.startsWith('/rest/v1/rpc/lf_') || p.startsWith('/storage/v1/object/lead-files/')) { const F = global.DPHF = global.DPHF || { rows: [], up: [], calls: [] };
      const fn = p.split('/').pop(), b = p.startsWith('/rest/') ? (req.postDataJSON() || {}) : {}; F.calls.push([who, p.startsWith('/storage/') ? m + ' ' + p.replace('/storage/v1/object/lead-files/', '') : fn, b]);
      const lead = b.p_lead || (b.p_alert != null ? 'A-' + b.p_alert : null), can = !['mark', 'nona', 'shon'].includes(who);
      if (p.startsWith('/storage/')) { const name = p.replace('/storage/v1/object/lead-files/', '');
        if (m === 'POST') { F.up.push({ name, bytes: (req.postDataBuffer() || Buffer.alloc(0)).length, type: req.headers()['content-type'] }); return json({ Key: 'lead-files/' + name }); }
        const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8sP7/fwAJLwPTpd8OrgAAAABJRU5ErkJggg==', 'base64');
        return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }); }
      if (fn === 'lf_list') return json(can ? { lead, can: true, items: F.rows.filter((r) => r.lead === lead && r.done && !r.del).map((r) => ({ id: r.id, p: r.path, n: r.n, m: r.m, b: r.b, by: r.by, at: r.at, mine: r.who === who })) } : { lead: null, can: false, items: [] });
      if (fn === 'lf_slot') { if (['mark', 'nona', 'shon'].includes(who)) return json({ message: 'forbidden', code: '42501' }, 403); const id = 'u' + (F.rows.length + 1); const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf', 'image/heic': 'heic' }[b.p_mime] || 'bin';
        F.rows.push({ id, lead: b.p_lead, path: id + '.' + ext, n: b.p_name, m: b.p_mime, b: b.p_bytes, by: PROFILES[who].full_name || who, who, at: new Date().toISOString() }); return json({ id, path: id + '.' + ext }); }
      if (fn === 'lf_done') { const r = F.rows.find((x) => x.id === b.p_id); if (!r || !F.up.some((u) => u.name === r.path)) return json({ message: 'not_uploaded' }, 400); r.done = 1; return json({ ok: true }); }
      if (fn === 'lf_del') { const r = F.rows.find((x) => x.id === b.p_id); if (r) r.del = 1; return json({ ok: true }); }
      return json(null); }
    if (p === '/rest/v1/rpc/fb_files_of') { const id = (req.postDataJSON() || {}).p_id; (global.FBFQ = global.FBFQ || []).push([who, id]);
      return json(['mark', 'nona', 'shon'].includes(who) ? [] : ((global.FBF_FILES || {})[id] || [])); }
    if (p.startsWith('/storage/v1/object/sign/fb-files/')) { const b = req.postDataJSON() || {}; (global.FBFS = global.FBFS || []).push({ who, path: p.slice('/storage/v1/object/sign/fb-files/'.length), b });
      return json({ signedURL: '/object/sign/fb-files/' + p.slice('/storage/v1/object/sign/fb-files/'.length) + '?token=t' }); }
    if (p.startsWith('/rest/v1/rpc/mr_') || p.startsWith('/storage/v1/object/meet-rec/')) { const F = global.MRF = global.MRF || { recs: [], parts: [], calls: [] }; const b = m === 'POST' && p.startsWith('/rest/') ? (req.postDataJSON() || {}) : {};
      F.calls.push(p.split('/').pop());
      if (p.startsWith('/storage/')) { F.parts.push({ name: p.replace('/storage/v1/object/meet-rec/', ''), bytes: (req.postDataBuffer() || Buffer.alloc(0)).length, type: req.headers()['content-type'] }); return json({ Key: 'meet-rec/' + p }); }
      if (p.endsWith('/mr_cfg')) return json({ consent: 'נוסח אישור מהשרת: מקליטים לצורך סיכום בלבד. בסדר מבחינתך?', keep: 30 });
      if (p.endsWith('/mr_start')) { const r = { id: '00000000-0000-4000-8000-00000000000' + F.recs.length, kind: b.p_kind, lead: b.p_lead, by: who, at: new Date().toISOString(), secs: 0, mine: true, st: b.p_consent === 'yes' ? 'rec' : 'refused', consent: b.p_consent, mime: b.p_mime }; F.recs.push(r); return json({ id: r.id, status: r.st }); }
      if (p.endsWith('/mr_part')) { const r = F.recs.find((x) => x.id === b.p_id); if (r) { r.secs = b.p_secs; r.parts = Math.max(r.parts || 0, b.p_n + 1); } return json({ ok: !!r }); }
      if (p.endsWith('/mr_finish')) { const r = F.recs.find((x) => x.id === b.p_id); if (r) { r.st = b.p_cancel ? 'cancelled' : 'queued'; r.parts = b.p_parts; r.secs = b.p_secs; } return json({ ok: !!r }); }
      if (p.endsWith('/mr_list')) return json(F.recs.filter((x) => x.lead === b.p_lead).concat(global.MRF_EXTRA ? global.MRF_EXTRA.filter((x) => x.lead === b.p_lead) : []).reverse());
      if (p.endsWith('/mr_scores')) return json((global.MRF_SC || []).filter((x) => P.role === 'admin' || x.who === P.app_users[0]));   // 0137
      if (p.endsWith('/mr_transcript')) return json({ t: [{ s: 0, sp: 'speaker_0', x: 'שלום, תודה שהגעתם' }, { s: 4.2, sp: 'speaker_1', x: 'בשמחה' }] });
      if (p.endsWith('/mr_digest')) return json(who === 'orel' ? { allowed: true, hour: 19, items: global.MRF_DIG || [], wait: global.MRF_WAIT || [] } : { allowed: false });
      return json({ message: 'unknown ' + p }, 404); }
    if (p === '/rest/v1/rpc/lead_bought') return json(BOUGHT.filter(([id]) => DB.app_leads.has(id) && visible(DB.app_leads.get(id).data)));
    if (p === '/rest/v1/rpc/lead_wa') { const id = (req.postDataJSON() || {}).p_id; const l = DB.app_leads.get(id); if (!l || !visible(l.data)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' }); return json(LEADWA[id] || []); }
    if (p === '/rest/v1/rpc/wa_my_alerts') { const items = (global.WA_ALERT && !global.WA_ALERT.sent) ? (global.WA_ALERT.sent = 1, [global.WA_ALERT.item]) : []; return json({ now: new Date().toISOString(), items }); }
    // 0141 fakes: per-user screen settings + partial questionnaire (global.QPF = { lead: row })
    if (p === '/rest/v1/rpc/my_ui_get') { const U = global.UIF = global.UIF || {}; return json(U[who] || {}); }
    if (p === '/rest/v1/rpc/my_ui_set') { const U = global.UIF = global.UIF || {}, b = req.postDataJSON() || {}; U[who] = { ...(U[who] || {}), [b.p_key]: b.p_val }; (global.UISETS = global.UISETS || []).push([who, b.p_key, b.p_val]); return json(U[who]); }
    if (p === '/rest/v1/q_partial') { const m = /^eq\.(.+)$/.exec(u.searchParams.get('lead') || ''), id = m && decodeURIComponent(m[1]), l = id && DB.app_leads.get(id), r = id && (global.QPF || {})[id];
      const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || ''), v = r && l && visible(l.data) ? r : null; (global.QPREQ = global.QPREQ || []).push([id, one]);
      return one ? (v ? json(v) : json({ code: 'PGRST116', message: 'no rows' }, 406)) : json(v ? [v] : []); }
    // 0138 notifications center fake: global.NFF = { prefs: {uid: {k: bool}}, sets: [] } (same role defaults as private.nf_def)
    if (p === '/rest/v1/rpc/notif_get' || p === '/rest/v1/rpc/notif_set') {
      const F = global.NFF = global.NFF || { prefs: {}, pre: {}, q: {}, sets: [] }, b = req.postDataJSON() || {}, uid = b.p_user || who;
      if (uid !== who && who !== 'orel') return json({ code: '42501', message: 'forbidden' }, 403);
      const K = ['newlead', 'assign', 'stale', 'wa', 'q', 'rs', 'pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw', 'team', 'task_at', 'task_new', 'overdue', 'esign', 'deal', 'gantt', 'y2'];
      const R = { orel: 'mgr', tamara: 'coord', shon: 'y2', mor: 'sales', snir: 'planner', tohar: 'office', mark: 'y2' }[uid] || 'other';
      const T = ['task_at', 'task_new', 'overdue'], M = ['pre', 'rec', 'arrive', 'sum', 'booked', 'tmrw'], C = ['newlead', 'assign', 'wa', 'rs', 'q', 'stale', ...T];
      const D = { mgr: K.filter((k) => k !== 'wa'), coord: C, coord_s: [...C, ...M], sales: [...M, 'esign', 'rs', ...T], planner: [...M, 'esign', 'rs', 'deal', ...T], office: ['deal', 'esign', 'gantt', 'team', ...T], y2: ['y2', 'pre', ...T], other: T }[R];
      if (p.endsWith('_set')) { F.sets.push(who + '>' + uid + ':' + JSON.stringify(b.p_prefs) + ':' + b.p_pre + ':' + b.p_q_on); F.prefs[uid] = Object.assign(F.prefs[uid] || {}, b.p_prefs || {}); if (b.p_pre) F.pre[uid] = b.p_pre; if (b.p_q_on != null) F.q[uid] = b.p_q_on; }
      const on = {}, def = {}; K.forEach((k) => { def[k] = D.includes(k); on[k] = k in (F.prefs[uid] || {}) ? F.prefs[uid][k] : def[k]; });
      return json({ user: uid, role: R, on, def, pre_min: F.pre[uid] || 30, q_on: F.q[uid] != null ? F.q[uid] : true, q_from: 21, q_to: 8, newlead_list: ['orel', 'tamara'].includes(uid), devices: uid === 'orel' ? 1 : 0,
        team: who === 'orel' ? [['orel', 'אוראל כהן', 'mgr'], ['tamara', 'תמרה', 'coord'], ['mor', 'מור', 'sales'], ['snir', 'שניר', 'planner'], ['tohar', 'טוהר', 'office']].map(([id, name, role]) => ({ id, name, role, devices: 0, on: 9 })) : null }); }
    // 0120 Google Calendar fake: global.GCF = { connected: {who: email}, calls: [] }
    if (p === '/rest/v1/rpc/gcal_me') { const G = global.GCF = global.GCF || { connected: {}, calls: [] }; const can = who !== 'tamara';
      return json({ can, on: true, connected: !!G.connected[who], email: G.connected[who] || null, err: null, n: G.connected[who] ? 3 : 0,
        team: who === 'orel' ? [{ name: 'אוראל כהן', on: !!G.connected.orel }, { name: 'מור', on: !!G.connected.mor }, { name: 'שניר', on: false }] : null }); }
    if (p === '/functions/v1/gcal') { const G = global.GCF = global.GCF || { connected: {}, calls: [] }; const b = req.postDataJSON() || {}; G.calls.push(who + ':' + b.action);
      if (b.action === 'start') return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?state=test' });
      if (b.action === 'disconnect') { delete G.connected[who]; return json({ ok: true }); } return json({ error: 'bad_request' }, 400); }
    if (p === '/rest/v1/rpc/c2c_me') return json(who === 'orel' ? null : 'EXT-' + who);   // 0065 fake: everyone but Orel has an extension
    if (p === '/functions/v1/fz-ai') { const b = req.postDataJSON() || {}; (global.FZAI = global.FZAI || []).push(b.mode + ':' + (b.task || (b.parts || []).length)); if (b.task === 'city') global.FZHINT = b.hint || '';
      const O = { files: { idc: [{ key: 'contractor', value: 'עמרם אברהם', src: 'מצגת עמ 3' }, { key: 'occDate', value: '06/2029', src: 'בקשת רכישה' }, { key: 'index', value: 'צמוד למדד תשומות הבנייה על 40% מהיתרה', src: 'בקשת רכישה' }],
          crit: [{ id: 't_pay', s: 'y', ev: '10% בחתימה', src: 'בקשת רכישה' }, { id: 'l_permit', s: 'y', ev: 'היתר 2025', src: 'מצגת' }], deal: { occYears: 2.5, indexShare: 0.4, tracks: [{ label: '10/90', sign: 0.1 }] },
          cols: { our: 'מחיר קבוצה', val: 'דוח 0', area: 'שטח', rooms: 'חדרים', building: 'בניין', floor: 'קומה', apt: 'דירה', type: null, dir: null, balcony: null, note: 'כותרת "מחיר קבוצה"' }, summary: 'פרויקט בדיקה', facts: ['2 בניינים'], missing: ['נסח טאבו'] },
        fin: { fin: { cap: 300, cash: 50, cr: 1.4, de: 1.9, rev1: 100, rev2: 120, rev3: 140, np1: 5, np2: 6, np3: 7 }, finSrc: 'דוח 2025 מאיה', crit: [{ id: 'd_fin', s: 'y', ev: 'ליווי בנקאי', src: 'https://maya.tase.co.il/x' }], sources: [{ label: 'מאיה', url: 'https://maya.tase.co.il/x', date: '2026-03-01' }] },
        city: { crit: [{ id: 'm_umb', s: 'y', ev: 'הסכם גג 2022', src: 'https://www.gov.il/x' }, { id: 'm_rail', s: 'y', ev: 'רכבת 600 מ', src: 'https://x' }, { id: 'l_permit', s: 'n', ev: 'טרום היתר', src: 'https://old' }], ur: { pop: 100000, exec: 1500, permits: 500 }, urSrc: 'הרשות להתחדשות עירונית', plinks: { m_umb: 'https://www.gov.il/x' } },
        market: { comps: [{ desc: 'רחוב א 4 חד', sqm: 100, price: 2500000, date: '09/2026', url: 'https://www.nadlan.gov.il/x' }, { desc: 'רחוב ב 4 חד', sqm: 95, price: 2300000, date: '08/2026', url: 'https://www.nadlan.gov.il/y' }], rent: { 4: { y2: 6200, n: 14, md: 5900 } }, rentSrc: 'יד2, מדל"ן' } };
      return json({ ok: true, out: b.mode === 'files' ? O.files : O[b.task] }); }
    if (p === '/functions/v1/b44') { if (!['orel', 'tohar'].includes(who)) return json({ error: 'unauthorized' }, 419); const D = (n, h) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
      return json({ ok: true, tasks: [{ id: 'a', title: 'שישי פיננסי', at: D(-3, 10), status: 'published', done: true, who: 'טוהר' }, { id: 'b', title: 'סטורי חתימה', at: D(-2, 13), status: 'planned', done: false, who: 'טוהר' },
        { id: 'c', title: 'פרק חדש בפודקאסט', at: D(1, 20), status: 'planned', done: false, who: 'אור דמרי' }, { id: 'd', title: 'רעיון', at: D(2, 9), status: 'planned', idea: true }] }); }
    if (p === '/functions/v1/gantt-ai') { const b = req.postDataJSON() || {}; (global.GTAI = global.GTAI || []).push(who + ':' + b.kind); if (!['orel', 'tohar'].includes(who)) return json({ error: 'unauthorized' }, 419); return json({ ok: true, draft: 'טיוטה לבדיקה: ' + b.kind + ' | ' + String(b.topic || '').slice(0, 40), score: 92, missing: ['לינק לפרק'] }); }
    if (p === '/functions/v1/vc-click2call') { const b = req.postDataJSON() || {}; const l = DB.app_leads.get(b.lead); (global.C2CF = global.C2CF || []).push({ who, lead: b.lead });
      if (!l || !visible(l.data)) return json({ error: 'forbidden' }, 403); if (global.C2C_FAIL) return json({ error: 'ext_offline' }, 409); return json({ ok: true }); }
    // meet_book / meet_cancel (0068) fakes: records what the card sent; FBK_FAIL answers like the server when the slot was just taken
    if (p === '/rest/v1/rpc/meet_book') { const b = req.postDataJSON() || {}; const l = DB.app_leads.get(b.p_lead); if (!l || !visible(l.data)) return json({ code: '42501', message: 'forbidden' }, 403);
      (global.FBKF = global.FBKF || []).push({ who, ...b }); if (global.FBK_FAIL) return json({ code: '22023', message: 'busy' }, 400);
      return json({ id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', subject: 'פגישת אפיון כללית ' + l.data.name + ' (תמרה)', coord: P.app_users[0] }); }
    // meet_guest (0163) fake: records the guest email; bad ones refused like the server
    if (p === '/rest/v1/rpc/meet_guest') { const b = req.postDataJSON() || {}; (global.FBKG = global.FBKG || []).push(b); const e = String(b.p_email || '').trim().toLowerCase();
      if (e && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) return json({ code: '22023', message: 'bad_email' }, 400); return json({ ok: true, email: e || null, via: 'מור' }); }
    if (p === '/rest/v1/rpc/meet_cancel') { (global.FBKC = global.FBKC || []).push((req.postDataJSON() || {}).p_id); return json(true); }
    // meet_move (0140) fake: records the move; notified only when asked
    if (p === '/rest/v1/rpc/meet_move') { const b = req.postDataJSON() || {}; (global.FBKM = global.FBKM || []).push(b); return json({ id: b.p_id, owner: b.p_owner, notified: !!b.p_notify }); }
    if (p === '/functions/v1/fl-pdf') { const b = req.postDataJSON() || {}; const l = DB.app_leads.get(b.lead); if (!l || !visible(l.data)) return json({ error: 'forbidden' }, 403); (global.FLPDF = global.FLPDF || []).push(b);
      if (b.act === 'mode') return json({ mode: global.FLPDF_MODE || 'test', hasPhone: !!l.data.phone, hasEmail: /@/.test(l.data.email || '') });
      return json({ ok: true, mode: global.FLPDF_MODE || 'test', file: 'f1', ...(b.via.includes('wa') ? { wa: global.FLPDF_WA || 'ok' } : {}), ...(b.via.includes('mail') ? { mail: 'ok' } : {}) }); }
    if (p === '/functions/v1/wa-send') { const b = req.postDataJSON() || {}; const l = DB.app_leads.get(b.lead); if (!l || !visible(l.data)) return json({ error: 'forbidden' }, 403); global.WA_OPENER = (global.WA_OPENER || 0) + (b.opener ? 1 : 0); if (b.opener === 'hi') global.WA_HI = (global.WA_HI || 0) + 1; (LEADWA[b.lead] = LEADWA[b.lead] || []).push({ at: new Date().toISOString(), dir: 'out', body: b.opener === 'hi' ? 'היי, מה שלומך?' : b.opener === true ? 'היי, כאן ' + (me.full_name || who) + ' מ-My Side 👋' : b.text, agent: me.full_name || who, status: 'sent' }); return json({ ok: true }); }
    // WhatsApp group for clients entering support (0047): fake settings kept in memory so the tab can be edited and saved
    if (/^\/rest\/v1\/rpc\/wg_(admin|set|set_mode|queue|set_grp_phone)$/.test(p)) { if (!['admin', 'manager'].includes(P.role)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.WGS = global.WGS || { cfg: { mode: 'off', testPhone: '', delay: 5, addRep: true, team: [], base: [], y2: [], projects: {}, gname: 'מיי סייד · {name}', gdesc: 'הקבוצה של {name}', welcome: 'היי {first}, ברוכים הבאים', welcome2: '' },
        list: [{ lead: 'FB-K2', name: 'ליד בדיקה 2', status: 'queued', mode: null, via: 'auto', track: 'y2', project: '', members: [], invite: null, failed: [], note: '', at: new Date().toISOString(), done: null }] };
      const b = req.postDataJSON() || {}, W = global.WGS;
      if (p.endsWith('wg_set')) { const q = b.p || {}; Object.assign(W.cfg, q); W.cfg.team = (q.team || W.cfg.team).map((m) => ({ ...m, phone: String(m.phone || '').replace(/\D/g, '').replace(/^0+/, '') })); W.saves = (W.saves || 0) + 1; return json(null); }
      if (p.endsWith('wg_set_grp_phone')) { if (P.role !== 'admin') return json({ message: 'forbidden' }, 403); W.cfg.grpPhone = b.p_phone || ''; W.grpSaves = (W.grpSaves || 0) + 1; return json({ grpPhone: W.cfg.grpPhone }); }
      if (p.endsWith('wg_set_mode')) { if (P.role !== 'admin') return json({ message: 'forbidden' }, 403); W.cfg.mode = b.p_mode; return json({ mode: b.p_mode }); }
      if (p.endsWith('wg_queue')) { W.list[0].status = 'queued'; return json({ ok: true }); }
      return json({ admin: P.role === 'admin', cfg: W.cfg, list: W.list }); }
    // videos into the support group (0095): fake list kept in memory
    if (/^\/rest\/v1\/rpc\/gv_(admin|set_steps|set_on)$/.test(p)) { if (!['admin', 'manager'].includes(P.role)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.GVS = global.GVS || { on: false, steps: [{ n: 1, on: true, anchor: 'meet', wait: -720, hour: null, title: 'ככה השכירות', url: 'https://youtu.be/YJNZJs5K0TA', body: 'היי {first} {url}' },
        { n: 2, on: true, anchor: 'meet', wait: 10080, hour: 10, title: 'לפני שאתם קונים', url: 'https://youtu.be/BpKtRoLAT9s', body: 'בוקר טוב {first} {url}' }],
        queue: [{ id: 1, lead: 'FB-K2', name: 'ליד בדיקה 2', n: 1, due: new Date().toISOString(), status: 'wait', mode: null, note: '', done: null }] };
      const b = req.postDataJSON() || {}, G = global.GVS;
      if (p.endsWith('gv_set_steps')) { G.steps = b.p || []; G.saves = (G.saves || 0) + 1; return json(null); }
      if (p.endsWith('gv_set_on')) { if (P.role !== 'admin') return json({ message: 'forbidden' }, 403); G.on = !!b.p_on; return json({ on: G.on, queued: 0 }); }
      return json({ admin: P.role === 'admin', on: G.on, steps: G.steps, queue: G.queue }); }
    // supplier hand-overs (0096): fake settings + one Shoresh case waiting for the deposit
    if (/^\/rest\/v1\/rpc\/ho_(admin|set|set_mode|paid|queue)$/.test(p)) { if (!['admin', 'manager'].includes(P.role)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.HOS = global.HOS || { cfg: { mode: 'off', testPhone: '', shOn: false, insOn: false, needPaid: true, delay: 10, toharPhone: '', shName: 'שורש משכנתאות', shPhone: '', shHow: 'msg', shJoin: 'שלום לכולם', naomiPhone: '',
          shGname: 'אישור עקרוני · {name}', shWelcome: 'שלום לכולם', shMsg: 'היי, כאן מיי סייד', shTpl: '', insName: 'אריאל מרציאנו', insPhone: '0509901437', insMsg: 'היי אריאל', insClient: '', insTpl: '' },
        list: [{ id: 1, lead: 'FB-K2', kind: 'shoresh', name: 'ליד בדיקה 2', status: 'wait_pay', mode: null, via: 'auto', sent: [], note: '', at: new Date().toISOString(), done: null }] };
      const b = req.postDataJSON() || {}, H = global.HOS;
      if (p.endsWith('ho_set')) { Object.assign(H.cfg, b.p || {}); H.saves = (H.saves || 0) + 1; return json(null); }
      if (p.endsWith('ho_set_mode')) { if (P.role !== 'admin') return json({ message: 'forbidden' }, 403); Object.assign(H.cfg, { mode: b.p_mode, shOn: b.p_sh, insOn: b.p_ins }); return json({ mode: b.p_mode }); }
      if (p.endsWith('ho_paid')) { H.list[0].status = 'queued'; return json({ ok: true }); }
      if (p.endsWith('ho_queue')) { H.list[0].status = 'queued'; return json({ ok: true }); }
      return json({ admin: P.role === 'admin', manager: true, cfg: H.cfg, list: H.list }); }
    // client automations (0036): a fake engine state; mode changes are kept so the screen can be clicked through
    // 0149 WhatsApp agent: a fake state; mode / FAQ changes are kept so the tab can be clicked through
    if (p.startsWith('/rest/v1/rpc/la_')) {
      const L = global.LAGF = global.LAGF || { mode: 'off', calls: [], faq: [{ id: 1, sort: 1, q: 'איפה המשרד?', a: 'דוד סחרוב 3, ראשון לציון', on: true, ok: false }, { id: 2, sort: 2, q: 'כמה עולה הפגישה?', a: 'הפגישה הראשונה ללא עלות', on: true, ok: true }],
        runs: [{ id: 9, lead: 'X', name: 'דנה לוי', kind: 'new', mode: 'draft', st: 'draft', at: new Date().toISOString(), in: 'היי, ראיתי את הפרסומת. איפה אתם?', reply: 'היי דנה! המשרד שלנו בראשון לציון 🙂\nמה המטרה שלך בהשקעה?', answers: { goal: 'דירה ראשונה' }, summary: 'פנתה מהפרסומת, שאלה איפה המשרד', handoff: false, human: false, why: 'ענתה מה-faq ושאלה שאלה 1', faq: [1] }] };
      const b = m === 'POST' ? (req.postDataJSON() || {}) : {}; L.calls.push([p.slice(13), b]);
      if (p === '/rest/v1/rpc/la_admin') { if (!['admin', 'manager'].includes(P.role)) return json({ message: 'forbidden' }, 403);
        return json({ admin: P.role === 'admin', cfg: { mode: L.mode, debounce: 90, maxReplies: 8, cap: 300, questionsOk: !!L.qok, questions: [{ k: 'goal', q: 'מה המטרה שלך בהשקעה?' }, { k: 'capital', q: 'בערך כמה הון עצמי יש לך?' }] },
          faq: L.faq, stats: { drafts7: 1, sent7: 0, hand7: 0, skip7: 0, fail7: 0, tin30: 25000, tout30: 3000 }, runs: L.runs }); }
      if (p === '/rest/v1/rpc/la_set_mode') { if (P.role !== 'admin') return json({ message: 'forbidden' }, 403); L.mode = b.p_mode; return json({ ok: true, mode: b.p_mode }); }
      if (p === '/rest/v1/rpc/la_faq_save') { const f = L.faq.find((x) => x.id === b.p.id); if (b.p.ok && P.role !== 'admin') return json({ message: 'forbidden' }, 403); if (f) Object.assign(f, { q: b.p.q, a: b.p.a, ok: !!b.p.ok, on: b.p.on === undefined ? f.on : b.p.on }); return json({ ok: true }); }
      if (p === '/rest/v1/rpc/la_questions_save') { L.qok = !!b.p_ok; return json({ ok: true }); }
      if (p === '/rest/v1/rpc/la_lead') { const l = DB.app_leads.get(b.p_id); if (!l || !visible(l.data)) return json(null); return json(global.LAG_LEAD && global.LAG_LEAD[b.p_id] || null); }
    }
    if (p === '/rest/v1/rpc/auto_admin') { if (!['admin', 'manager', 'office'].includes(P.role)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.AWS = global.AWS || { mode: 'off', on: {} }; const ago = (m) => new Date(Date.now() - m * 6e4).toISOString();
      const F = [['newlead', 'A1 A3', 'ליד חדש: הודעת פתיחה ושיחה תוך 15 דקות', 1, [['wa', 0, 'start', 'היי {first}, כאן {coord} מ-My Side 👋'], ['alert', 15, 'start', 'ליד חדש {name} עדיין לא קיבל שיחה']]],
                 ['noans', 'A7 A9 A10', 'אין מענה', 1, [['wa', 2, 'start', 'ניסיתי להשיג אותך'], ['task', 10080, 'start', 'ניסיון אחרון']]],
                 ['booked', 'A16', 'תזכורת לפני פגישה', 2, [['wa', -120, 'meet', 'נתראה ב-{meet_time}']]],
                 ['signed', 'A24 A25 A26', 'נחתם ליווי', 3, [['wa', 0, 'start', 'ברוך הבא'], ['wa', 5, 'start', 'דמי פתיחה: {pay_link}']]]];
      // CJREAL=1: the real steps (cj-our.js) in shadow mode with only newlead on, as in prod on 2026-11-20 (for צד הלקוח screenshots)
      if (process.env.CJREAL) { const OUR = new Function(fs.readFileSync(path.resolve(__dirname, '../cj-our.js'), 'utf8') + ';return CJ_OUR;')();
        global.AWS.mode = 'shadow'; global.AWS.on.newlead = true; F.length = 0;
        [...new Set(OUR.map((x) => x.flow))].forEach((id) => F.push([id, '', id, 1, OUR.filter((x) => x.flow === id).map((x) => [x.ch, x.wait, x.anchor, x.body, x.cond])])); }
      return json({ admin: P.role === 'admin', cfg: { mode: global.AWS.mode, testPhone: '0501234567', cap: 150, perRun: 6, vars: { address: 'דוד סחרוב 3', pay_link: '' }, holidays: [], modeAt: ago(30), modeBy: 'אוראל כהן', open: true },
        flows: F.map(([id, code, name, wave, st], i) => ({ id, code, name, wave, trig: 'טריגר', stops: 'עצירה', on: !!global.AWS.on[id], cfg: {}, steps: st.map(([ch, wait, anchor, body, cond], n) => ({ n: n + 1, ch, wait, anchor, cond: cond || '', body, on: true })), stats: { runs: 12 - i, sent: 10 - i, replied: 4, waiting: 2, shadow: 0, test: 0 } })),
        queue: [{ id: 1, flow: 'noans', n: 2, ch: 'wa', lead: 'FB-K1', name: 'ליד בדיקה 1', due: ago(-60), status: 'wait' }],
        done: [{ id: 2, flow: 'newlead', n: 1, ch: 'wa', lead: 'FB-K2', name: 'ליד בדיקה 2', at: ago(5), status: 'shadow', note: '', body: 'היי דני, כאן תמרה מ-My Side' }, { id: 3, flow: 'signed', n: 2, ch: 'wa', lead: 'FB-K3', name: 'ליד בדיקה 3', at: ago(9), status: 'skipped', note: 'חסר קישור או פרט בהגדרות', body: '' }],
        today: { sent: 0, test: 0, shadow: 1, skipped: 1, failed: 0 }, optouts: 0 }); }
    if (p === '/rest/v1/rpc/auto_set_mode') { if (P.role !== 'admin') return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' }); global.AWS.mode = (req.postDataJSON() || {}).p_mode; return json({ mode: global.AWS.mode }); }
    if (p === '/rest/v1/rpc/auto_set_flow') { const b = req.postDataJSON() || {}; global.AWS.on[b.p_flow] = b.p_on; return json(null); }
    if (['/rest/v1/rpc/auto_set_step', '/rest/v1/rpc/auto_set_vars'].includes(p)) return json(null);
    if (p === '/rest/v1/rpc/auto_tpls') return json({ lang: 'he', steps: [{ flow: 'newlead', n: 1, tpl: 'myside_new_lead', vars: ['first', 'coord'] }, { flow: 'noans', n: 1, tpl: null, vars: ['first', 'coord'] }, { flow: 'noans', n: 2, tpl: null, vars: ['first'] }] });
    if (p === '/rest/v1/rpc/auto_set_tpl') { global.AWT = JSON.parse(req.postData() || '{}'); return json(null); }
    // 0094 consent for the follow-up (fake: per lead, visible leads only)
    if (p === '/rest/v1/rpc/mkt_consent_get' || p === '/rest/v1/rpc/mkt_consent_set') { const b = req.postDataJSON() || {}; const l = DB.app_leads.get(b.p_lead);
      if (!l || !visible(l.data)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.FUC = global.FUC || {}; if (p.endsWith('_set')) { (global.FUSET = global.FUSET || []).push(b); global.FUC[b.p_lead] = { wa: b.p_wa, mail: b.p_mail, src: b.p_src, note: b.p_note, at: new Date().toISOString(), by: 'אוראל כהן' }; }
      const c = global.FUC[b.p_lead] || {}; return json({ wa: !!c.wa, mail: !!c.mail, src: c.src || null, note: c.note || '', at: c.at || null, by: c.by || null, mailOff: null, waOff: null, optout: false, email: !!l.data.email, run: null }); }
    if (p === '/rest/v1/rpc/auto_my_alerts') return json({ now: new Date().toISOString(), items: [] });
    if (p === '/rest/v1/rpc/lead_search') { const q = String((req.postDataJSON() || {}).p_q || '').trim().toLowerCase(); global.LSEARCH = (global.LSEARCH || 0) + 1;   // 0092 fake: full notes, RLS-visible only
      const out = []; if (q.length >= 3) for (const [id, r] of DB.app_leads) { if (!visible(r.data)) continue; const n = (r.data.notes || []).find((x) => x && String(x.x || '').toLowerCase().includes(q)); if (n) out.push([id, n.x]); if (out.length >= 20) break; }
      return json(out); }
    // 0157 fakes: lead_find / lead_view (security definer: any team member, every client)
    if (p === '/rest/v1/rpc/lead_find') { const q = String((req.postDataJSON() || {}).p_q || '').trim().toLowerCase(), d = q.replace(/\D/g, '').replace(/^972/, '0'); global.LFIND = (global.LFIND || 0) + 1; const out = [];
      if (q.length >= 2) for (const [id, r] of DB.app_leads) { const x = r.data, ph = String(x.phone || '').replace(/\D/g, '');
        const hit = /^[\d\s()+\-.]+$/.test(q) ? d.length >= 4 && ph.includes(d.replace(/^0+/, '')) : q.split(/\s+/).every((w) => String(x.name || '').toLowerCase().includes(w)) || String(x.email || '').toLowerCase() === q;
        if (hit) out.push([id, x.name, x.phone, x.stage, x.rep, x.coord]); if (out.length >= 20) break; }
      return json(out); }
    // 0169 fake: lead_save_ext (Tamara only): keys she changed, the server keeps id/rep/coord/fb; tw from the tasks' "who"
    if (p === '/rest/v1/rpc/lead_save_ext') { const b = req.postDataJSON() || {}, r = DB.app_leads.get(b.p_id); (global.LSAVE = global.LSAVE || []).push(b);
      if (!P.app_users.includes('shiran')) return json({ message: 'forbidden' }, 403); if (!r) return json({ message: 'not_found' }, 404);
      const set = { ...(b.p_set || {}) }; ['id', 'rep', 'coord', 'tw', 'asg', 'delreq', 'fb', 'fbx'].forEach((k) => delete set[k]);
      const d = { ...r.data, ...set }; (b.p_del || []).forEach((k) => { if (!['id', 'rep', 'coord', 'fb'].includes(k)) delete d[k]; });
      const tw = [...new Set((d.tasks || []).map((t) => t && t.who).filter(Boolean))]; if (tw.length) d.tw = tw; else delete d.tw;
      r.data = d; return json({ id: b.p_id, tw, updated_at: new Date().toISOString() }); }
    // 0185 fake: lead_rename (team viewers on any client; field/collect only their own)
    if (p === '/rest/v1/rpc/lead_rename') { const b = req.postDataJSON() || {}, r = DB.app_leads.get(b.p_id); (global.LREN = global.LREN || []).push(b);
      if (!r) return json({ message: 'not_found' }, 404); const nm = String(b.p_name || '').replace(/\s+/g, ' ').trim();
      if (nm.length < 2 || nm.length > 80) return json({ message: 'bad_name' }, 400);
      r.data = { ...r.data, name: nm }; return json({ id: b.p_id, name: nm, updated_at: new Date().toISOString() }); }
    if (p === '/rest/v1/rpc/lead_view') { const id = (req.postDataJSON() || {}).p_id; global.LVIEW = (global.LVIEW || []).concat(id); const r = DB.app_leads.get(id); return json(r ? JSON.parse(JSON.stringify(r.data)) : null); }
    if (p === '/rest/v1/rpc/lead_calls') { const id = (req.postDataJSON() || {}).p_id; const l = DB.app_leads.get(id); if (!l || !visible(l.data)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' }); return json(LEADCALLS[id] || []); }
    if (p === '/rest/v1/rpc/center_month') return json({ month: '2026-11-01', today: '2026-11-17', m_set: 61, m_held: 22, dials: 812 });
    // 0095 "נכסים יד 2" / "דשבורד מארק" fake: one shared board (managers, office, Snir, Mark)
    if (p === '/functions/v1/y2-ai') { const b = req.postDataJSON() || {}; (global.Y2AI = global.Y2AI || []).push(b.mode + ':' + (b.parts || []).length);   // 2/12 round 2: tabu reader
      if (b.mode === 'tabu') return json({ ok: true, out: { summary: 'נסח עם משכנתא אחת והערת אזהרה לטובת הבנק', extract_date: '2026-11-20', gush: '10812', helka: '45', sub_helka: '7', rights: 'בעלות', area_sqm: 72, owners: [{ name: 'ישראל ישראלי', share: '1/1', src: 'א' }], mortgages: [{ to: 'בנק לאומי', amount: 400000, date: '2015-03-01', src: 'ב' }], liens: [], warnings: [{ favor: 'בנק לאומי', date: '2015-03-01', note: null, src: 'ב' }], attachments: [{ what: 'חניה 7', note: null, src: 'ג' }], other: [], red_flags: ['משכנתא לטובת בנק לאומי: לבקש מכתב כוונות לסילוק'] } });
      return json({ error: 'mode' }, 400); }
    if (p === '/functions/v1/y2-share') { const b = req.postDataJSON() || {}; (global.Y2SH = global.Y2SH || []).push(b); if (!/^[A-Za-z0-9_-]{20,40}$/.test(b.token || '')) return json({ error: 'bad_request' }, 400); return json(b.act === 'mode' ? { mode: 'test' } : { ok: true, mode: 'test', wa: 'ok' }); }
    if (p.startsWith('/rest/v1/rpc/y2_') || p.startsWith('/storage/v1/object/y2-docs') || p.startsWith('/storage/v1/object/sign/y2-docs')) {
      const F = global.Y2F = global.Y2F || (() => { const ago = (d) => new Date(Date.now() - d * 864e5).toISOString(), inD = (d, h) => new Date(Date.now() + d * 864e5 + (h || 0) * 36e5).toISOString();
        const props = [
          { id: '11111111-1111-4111-8111-111111111111', status: 'ready', title: '3 חד׳ בהדר, משופצת', city: 'חיפה', hood: 'הדר', street: 'הרצל 40', rooms: 3, sqm: 72, floor: '2', price: 920000, rent: 3900, kind: 'regular', source: 'broker', contact: 'יוסי מתווך', sale_reason: 'ירושה, שלושה אחים רוצים לחלק', owner_deadline: inD(9).slice(0, 10), pros: 'קרוב לטכניון\nמשופצת', cons: 'בלי מעלית', quote: null, pinui: null, note: null, area: {}, cma: null, nego: { ask: 920000, open: 860000 }, tour: {}, created_at: ago(11), by_name: 'מארק', status_at: ago(3), updated_at: ago(1), docs: [{ id: 'd1', name: 'נסח טאבו.pdf', mime: 'application/pdf', size: 120000, path: '11111111-1111-4111-8111-111111111111/abc123.pdf', at: ago(10), by: 'מארק' }] },
          { id: '22222222-2222-4222-8222-222222222222', status: 'new', title: '4 חד׳ בקריית ביאליק', city: 'קריית ביאליק', hood: null, street: 'ירושלים 5', rooms: 4, sqm: 95, price: 1250000, rent: 4600, kind: 'regular', source: 'private', sale_reason: 'מעבר לחו״ל', owner_deadline: null, area: {}, cma: null, nego: {}, tour: {}, created_at: ago(2), by_name: 'מארק', status_at: ago(2), updated_at: ago(2), docs: [] },
          { id: '33333333-3333-4333-8333-333333333333', status: 'nego', title: 'דירה בפינוי בינוי בנווה שאנן', city: 'חיפה', hood: 'נווה שאנן', price: 1050000, rent: 3600, kind: 'pb', pinui: 'הוכרז מתחם, 70% חתימות', area: {}, cma: { summary: 'הנכס במחיר סביר מול העסקאות בבניין.', value_low: 1000000, value_high: 1120000, price_sqm: 15000, rent_est: 3600, comps: [{ desc: 'דירה זהה קומה 3', price: 1080000, sqm: 70, date: '2026-08', src: 'עסקאות.pdf' }], pros: ['מתחם מוכרז'], cons: ['בניין ישן'], risks: ['הערת אזהרה'], facts: [], missing: ['היתר בנייה'], offer_hint: 'לפתוח ב-980 אלף', at: ago(1), n: 2 }, nego: {}, tour: {}, created_at: ago(20), by_name: 'מארק', status_at: ago(2), updated_at: ago(2), docs: [] }];
        const clients = [{ lead: 'FB-Y1', status: 'matched', kinds: ['regular'], budget: 1000000, equity: 420000, area: 'חיפה', max_neg: 1500, character: 'אנליטי, שואל הרבה, חשוב לו ביטחון', note: null, wa_link: null, shared_at: ago(6), shared_by: 'שניר', status_at: ago(1), name: 'אבי כהן (בדיקה)', phone: '050-1234567', rep: 'yossi', goal: 'הכנסה פסיבית' },
          { lead: 'FB-Y2', status: 'wait_match', kinds: [], budget: 1300000, equity: 500000, area: 'קריית ביאליק, קריית מוצקין', max_neg: 0, character: 'מחליטה מהר, לא אוהבת שיפוצים', wa_link: 'https://chat.whatsapp.com/AbCdEfGhIj12', shared_at: ago(1), shared_by: 'שניר', status_at: ago(1), name: 'מיכל לוי (בדיקה)', phone: '052-7654321', rep: 'yossi', qCls: ['y2'] },
          { lead: 'FB-Y3', status: 'no_match', kinds: ['div'], budget: 700000, area: 'קריית ים', max_neg: 500, shared_at: ago(25), shared_by: 'אורל', status_at: ago(5), name: 'דוד מזרחי (בדיקה)', phone: '054-1112222', rep: 'yossi' }];
        const matches = [{ id: 'm1', prop_id: props[0].id, lead: 'FB-Y1', status: 'tour', score: 85, tour_at: inD(1, 2), note: null, created_at: ago(4), status_at: ago(1) }, { id: 'm2', prop_id: props[2].id, lead: 'FB-Y1', status: 'nego', score: 70, tour_at: ago(3), created_at: ago(8), status_at: ago(2) }, { id: 'm3', prop_id: props[1].id, lead: 'FB-Y2', status: 'tour', score: 90, tour_at: ago(0.2), created_at: ago(1), status_at: ago(1) }];
        const tasks = [{ id: 't1', title: 'לבקש מהמתווך נסח טאבו', due: ago(1), owner: 'mark', lead: null, prop_id: props[1].id, postponed: 2, done_at: null }, { id: 't2', title: 'להתקשר לאבי אחרי הסיור', due: inD(1, 4), owner: 'mark', lead: 'FB-Y1', prop_id: null, postponed: 0, done_at: null }];
        return { props, clients, matches, tasks, log: [{ id: 1, at: ago(1), kind: 'client', ref: 'FB-Y2', text: 'תיק לקוח הועבר למארק: מיכל לוי (בדיקה)', by_name: 'שניר' }], cfg: { match_days: 14, targets: { tours: 12, sent: 20 }, jokes: ['שוב דחית? יא שמן, הדירה לא תחכה לך 😄', 'עוד דחייה ואני מספר לשניר 👀'] }, calls: [] }; })();
      const can = ['admin', 'office'].includes(P.role) || P.app_users.includes('yossi') || P.app_users.includes('mark') || P.app_users.includes('shon'), share = ['admin', 'office'].includes(P.role) || P.app_users.includes('yossi');
      if (!can) return json({ code: '42501', message: 'forbidden' }, 403);
      if (p.startsWith('/storage/') && p.includes('/sign/')) { const q = m === 'POST' ? (req.postDataJSON() || {}) : {}; if (Array.isArray(q.paths)) { (global.Y2SIGN = global.Y2SIGN || []).push(q); return json(q.paths.map((x) => ({ path: x, signedURL: '/object/sign/y2-docs/' + x + '?token=t', error: null }))); } return json({ signedURL: '/storage/v1/object/sign/y2-docs/x?token=t' }); }
      if (p.startsWith('/storage/')) return m === 'GET' ? route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: '%PDF-1.4 fake' }) : json({ Key: 'y2-docs/x' });
      const b = req.postDataJSON() || {}, fn = p.slice('/rest/v1/rpc/'.length); F.calls.push([fn, b]);
      if (fn === 'y2_board') return json({ now: new Date().toISOString(), edit: true, share, mgr: P.role === 'admin', cfg: F.cfg, props: F.props, clients: F.clients, matches: F.matches, tasks: F.tasks, log: F.log, msgs: F.msgs || [{ id: 1, at: new Date(Date.now() - 36e5).toISOString(), kind: 'msg', ref: 'FB-Y1', text: 'אבי מעדיף קומה נמוכה, אמא שלו תגור שם בהמשך', by_name: 'שניר' }] });
      if (fn === 'y2_find_clients') return json([...DB.app_leads.values()].filter((r) => String(r.data.name || '').includes(b.p_q || '~')).slice(0, 10).map((r) => ({ id: r.id, name: r.data.name, phone: r.data.phone, shared: F.clients.some((c) => c.lead === r.id) })));
      if (fn === 'y2_share_make') { const x = F.props.find((y) => y.id === b.p_prop); if (!x) return json({ message: 'no such property' }, 400); const token = 'Tk' + Math.random().toString(36).slice(2).padEnd(22, 'x'); (F.shares = F.shares || []).unshift({ token, prop: b.p_prop, lead: b.p_lead || null, snap: b.p_snap, at: new Date().toISOString(), by: me.full_name, views: 0 }); return json({ token, expires: new Date(Date.now() + 30 * 864e5).toISOString() }); }   // 0200
      if (fn === 'y2_share_list') return json((F.shares || []).filter((x) => x.prop === b.p_prop).map((x) => { const c = F.clients.find((y) => y.lead === x.lead); return { token: x.token, lead: x.lead, name: c ? c.name : null, at: x.at, by: x.by, views: x.views, sent: (global.Y2SH || []).some((q) => q.token === x.token && !q.act) ? x.at : null }; }));
      if (fn === 'y2_prop_spec') { const x = F.props.find((y) => y.id === b.p_id); if (!x) return json({ message: 'no such property' }, 400); x.spec = b.p_spec; return json(null); }   // 0199
      if (fn === 'y2_prop_save') { const q = b.p || {}; let x = F.props.find((y) => y.id === q.id); if (!x) { x = { id: 'aaaaaaaa-0000-4000-8000-' + String(F.props.length).padStart(12, '0'), status: 'new', kind: 'regular', area: {}, nego: {}, tour: {}, docs: [], created_at: new Date().toISOString(), status_at: new Date().toISOString(), by_name: me.full_name }; F.props.unshift(x); } Object.assign(x, q); return json(x.id); }
      if (fn === 'y2_client_save') { if (!share && Object.keys(b.p || {}).some((k) => ['kinds', 'budget', 'equity', 'area', 'max_neg', 'character'].includes(k))) return json({ code: '42501', message: 'forbidden' }, 403);
        let c = F.clients.find((y) => y.lead === b.p_lead); if (!c) { if (!share) return json({ code: '42501', message: 'forbidden' }, 403); const l = DB.app_leads.get(b.p_lead); c = { lead: b.p_lead, status: 'wait_match', shared_at: new Date().toISOString(), shared_by: me.full_name, name: l ? l.data.name : b.p_lead, phone: l ? l.data.phone : '' }; F.clients.push(c); }
        Object.assign(c, b.p || {}); ['budget', 'equity', 'max_neg', 'rooms_min'].forEach((k) => { if (c[k] === '') c[k] = null; else if (c[k] != null) c[k] = +c[k]; }); return json(null); }
      if (fn === 'y2_match_save') { let x = F.matches.find((y) => y.prop_id === b.p_prop && y.lead === b.p_lead); if (!x) { x = { id: 'm' + (F.matches.length + 1), prop_id: b.p_prop, lead: b.p_lead, status: 'suggested', created_at: new Date().toISOString(), status_at: new Date().toISOString() }; F.matches.push(x); } Object.assign(x, b.p || {}); if (b.p && b.p.status) x.status_at = new Date().toISOString(); return json(x.id); }
      if (fn === 'y2_task_save') { const q = b.p || {}; const x = { id: 't' + (F.tasks.length + 1), title: q.title, due: q.due, owner: q.owner || 'mark', lead: q.lead || null, postponed: 0, done_at: null }; F.tasks.push(x); return json(x.id); }
      if (fn === 'y2_task_done') { const x = F.tasks.find((y) => y.id === b.p_id); if (x) x.done_at = b.p_done ? new Date().toISOString() : null; return json(null); }
      if (fn === 'y2_task_postpone') { const x = F.tasks.find((y) => y.id === b.p_id); if (!x) return json(0); x.due = b.p_due; x.postponed++; return json(x.postponed); }
      if (fn === 'y2_doc_add') { const x = F.props.find((y) => y.id === b.p_prop); x.docs.push({ id: 'd' + Date.now(), name: b.p_name, mime: b.p_mime, size: b.p_size, path: b.p_path, at: new Date().toISOString(), by: me.full_name }); return json('d'); }
      if (fn === 'y2_doc_del') { F.props.forEach((x) => { x.docs = x.docs.filter((d) => d.id !== b.p_id); }); return json('p'); }
      if (fn === 'y2_msg') { (F.msgs = F.msgs || []).push({ id: Date.now(), at: new Date().toISOString(), kind: 'msg', ref: b.p_lead, text: b.p_text, by_name: me.full_name }); return json(null); }
      if (fn === 'y2_cfg_set') { const q = b.p || {}, snir = (P.app_users || []).includes('yossi'); if (P.role !== 'admin' && !(snir && !('targets' in q) && !('jokes' in q) && !('match_days' in q))) return json({ code: '42501', message: 'forbidden' }, 403);
        if (Array.isArray(q.pinui)) { F.cfg.pinui = q.pinui; F.cfg.pinui_meta = { file: q.pinui_file, n: q.pinui.length, at: new Date().toISOString(), by: me.full_name }; } if ('cma_list' in q) F.cfg.cma_list = q.cma_list;
        ['targets', 'jokes', 'match_days'].forEach((k) => { if (k in q) F.cfg[k] = q[k]; }); return json(null); }
      if (fn === 'y2_prop_loc') { const x = F.props.find((y) => y.id === b.p_id); if (x) x.loc = b.p_loc; return json(null); }
      return json({ message: 'unknown ' + fn }, 404);
    }
    if (p === '/rest/v1/rpc/sup_clients') return json([{ id: 'FB-P1', name: 'לקוח בתהליך', process: '5', rep: 'yossi', status: '53' }]);
    if (['/rest/v1/rpc/sup_assign', '/rest/v1/rpc/sup_set', '/rest/v1/rpc/sup_save_supplier'].includes(p)) return json(null);
    if (p === '/rest/v1/rpc/sup_board') { const ed = P.role === 'admin' || P.app_users.includes('yossi'); const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
      const sup = [['s1', 'lawyer', 'עו״ד ענבל קורן'], ['s2', 'mortgage', 'שורש משכנתאות'], ['s3', 'mortgage_complex', 'קמינסקי'], ['s4', 'property', 'כנרת ניהול נכסים'], ['s5', 'insurance', 'הראל מרציאנו'], ['s6', 'accountant', 'יניב קרן']].map(([id, kind, name]) => ({ id, kind, name, contact: id === 's2' ? 'בר בן גיגי, נומי' : null, note: null, active: true }));
      const rows = [['FB-P1', 's1', 'working', 40], ['FB-P2', 's2', 'wait_client', 18], ['FB-P1', 's2', 'sent', 3], ['FB-P2', 's4', 'wait_us', 9]].map(([lead, s, stage, d], i) => ({ id: 'cs' + i, lead, name: lead === 'FB-P1' ? 'לקוח בתהליך' : 'לקוח 2', sup: s, stage, sent: ago(d), stageAt: ago(Math.min(d, 2)), due: i === 0 ? '2026-11-10' : null, note: i === 1 ? 'מחכים לתלושי שכר' : null, owner: 'yossi', closed: null, rep: 'yossi', process: '5', log: [[ago(d), null, 'sent', null, 'אורל כהן'], [ago(2), 'sent', stage, null, 'שניר']] }));
      return json({ at: ago(0), edit: ed, suppliers: sup, rows: ed ? rows : [] }); }
    // pay_hours (0054) fake: {persona: hours} for the month; a team member sees/writes only their own personas
    if (p === '/rest/v1/rpc/pay_hours_get') { const out = {}; for (const [k, v] of Object.entries(PAYH)) if (P.role === 'admin' || P.app_users.includes(k)) out[k] = v; return json(out); }
    if (p === '/rest/v1/rpc/pay_hours_set') { const q = req.postDataJSON() || {}; if (P.role !== 'admin' && !P.app_users.includes(q.p_persona)) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      if (q.p_hours == null) delete PAYH[q.p_persona]; else PAYH[q.p_persona] = q.p_hours; return json(null); }
    if (p === '/rest/v1/rpc/my_kpis' && process.env.PAYREAL) { const as = (req.postDataJSON() || {}).p_as; const me2 = as && P.role === 'admin' ? (['michal', 'omer'].includes(as) ? ['michal', 'omer'] : [as]) : P.app_users;
      // the real November counts (prod, 21/11): Tamara set 19, 17 took place, 4 signed; Shon set 4, 3 took place
      const mk = (coord, set, held, won) => Array.from({ length: set }, (_, i) => { const d = new Date(); d.setDate(Math.max(1, Math.min(d.getDate() - 1, 2 + i))); const st = new Date(d); if (i >= held) st.setDate(new Date().getDate() + 2);
        return { id: coord + i, lead: 'FB-K' + i, name: 'לקוח ' + (i + 1), start: st.toISOString(), created: d.toISOString(), status: i >= held ? '3' : i < won ? '9' : i % 2 ? '10' : '1', seller: 'dana', coord, atype: '301' }; });
      return json({ ...FAKE_KPI, me: me2, leads: [], process: [], meets: [...mk('shiran', 19, 17, 4), ...mk('omer', 4, 3, 0)].filter((x) => me2.includes(x.coord)) }); }
    // team_meet_* (0130): internal meetings, kept in memory
    if (p === '/rest/v1/rpc/team_meet_list') return json((global.TMF || []).filter((x) => x.st === 'set').map((x) => [x.id, x.s, x.e, x.who, x.title, x.zoom, x.note, x.by, true, x.kind, x.guests || null, x.sid || null, x.rule || null]));
    if (p === '/rest/v1/rpc/team_meet_guests') { const b = req.postDataJSON() || {}; (global.TMG = global.TMG || []).push(b); return json({ ok: true, guests: b.p_emails, via: 'אוראל' }); }
    if (p === '/rest/v1/rpc/team_meet_book') { const q = req.postDataJSON() || {}; global.TMF = global.TMF || []; const id = '00000000-0000-4000-8000-' + String(global.TMF.length + 1).padStart(12, '0');
      const s = new Date(`${q.p_date}T${q.p_time}:00+02:00`), kn = { team: 'ישיבת צוות', training: 'הדרכה', personal: 'שיחה אישית', work: 'ישיבת עבודה', other: 'פגישה פנימית' };
      const row = { id, s: s.toISOString(), e: new Date(+s + q.p_dur * 6e4).toISOString(), who: q.p_who, title: (q.p_title || '').trim() || kn[q.p_kind], zoom: q.p_zoom, note: q.p_note, by: 'אוראל', kind: q.p_kind, st: 'set', q };
      global.TMF.push(row); return json({ id, title: row.title, who: row.who }); }
    // 0175 series fake: weekly / 2w only (monthly not needed here); one row per occurrence, same sid
    if (p === '/rest/v1/rpc/team_meet_book_series') { const q = req.postDataJSON() || {}; global.TMF = global.TMF || []; global.TMS = (global.TMS || []).concat([q]);
      const step = q.p_freq === '2w' ? 14 : 7, rows = []; let sid = '';
      for (let i = 0; i < 26; i++) { const d = new Date(Date.parse(q.p_date + 'T12:00:00Z') + step * i * 864e5).toISOString().slice(0, 10); if (d > q.p_until) break;
        const id = '00000000-0000-4000-8000-' + String(global.TMF.length + 1).padStart(12, '0'); if (!sid) sid = id;
        const st = new Date(`${d}T${q.p_time}:00+02:00`); const row = { id, s: st.toISOString(), e: new Date(+st + q.p_dur * 6e4).toISOString(), who: q.p_who, title: (q.p_title || '').trim() || 'ישיבת צוות', zoom: q.p_zoom, note: q.p_note, by: 'אוראל', kind: q.p_kind, st: 'set', q, sid, rule: q.p_freq };
        global.TMF.push(row); rows.push(d); }
      return json({ id: sid, title: (q.p_title || '').trim() || 'ישיבת צוות', who: q.p_who, count: rows.length, last: rows[rows.length - 1] }); }
    if (p === '/rest/v1/rpc/team_meet_cancel_series') { const q = req.postDataJSON() || {}; const r0 = (global.TMF || []).find((x) => x.id === q.p_id); let n = 0; (global.TMF || []).forEach((x) => { if (r0 && x.sid === r0.sid && x.st === 'set' && Date.parse(x.s) > Date.now()) { x.st = 'cancel'; n++; } }); return json(n); }
    if (p === '/rest/v1/rpc/team_meet_cancel') { const q = req.postDataJSON() || {}; const r0 = (global.TMF || []).find((x) => x.id === q.p_id); if (r0) r0.st = 'cancel'; return json(true); }
    // gcal_busy_range (0122): Orel's Google events; the title only for Orel himself
    if (p === '/rest/v1/rpc/gcal_busy_range') { const t = new Date(), d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`, me = P.app_users.includes('orel');
      const at = (h) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00+02:00`).toISOString(), d1 = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
      if (process.env.GBREAL) return json([['g8f3', '2026-11-22T08:00:00+00:00', '2026-11-22T09:00:00+00:00', 'orel', false, me ? 'ישיבת צוות! 10:00 💪' : null], ['g6c4', '2026-11-25T09:00:00+00:00', '2026-11-25T10:00:00+00:00', 'orel', false, me ? 'פגישה | אוראל + טוהר ' : null]]);
      return json([['gaa', at(12), at(13), 'orel', false, me ? 'רופא שיניים' : null], ['gbb', d1 + 'T00:00:00+02:00', new Date(Date.parse(d1 + 'T00:00:00+02:00') + 864e5).toISOString(), 'orel', true, me ? 'חופש' : null]]); }
    // cal_team (0060): today's appointments of the team; the name only for a viewer who may see the client (here: managers and dana)
    if (p === '/rest/v1/rpc/cal_team') { const t = new Date(), d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      const at = (h, m) => new Date(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+02:00`).toISOString(), sees = P.role === 'admin' || P.app_users.includes('dana');
      // FBKN: like prod (Orel 2026-11-24, Tamara): ~300 appointments in the 3 weeks the card reads, many on clients
      if (process.env.FBKN) { const ow = ['dana', 'michal', 'yossi', 'or', null], rows = [];
        for (let i = 0; i < 300; i++) { const s = new Date(Date.now() + (i % 21 - 7) * 864e5); s.setUTCHours(6 + (i % 12), 0, 0, 0);
          rows.push(['CTN' + i, s.toISOString(), new Date(+s + 36e5).toISOString(), ow[i % 5] || 'dana', null, i % 3 ? '301' : null, '3', i % 2 ? 'FBN' + i : null, null, !!(i % 2)]); }
        return json(rows); }
      return json([['CT1', at(20, 0), at(22, 0), 'dana', 'shiran', '301', '3', null, sees ? 'לקוח יומן' : null, true], ['CT2', at(16, 0), at(17, 30), 'yossi', null, '307', '3', null, sees ? 'תכנון בדיקה' : null, true],
        ['CT3', at(12, 0), at(13, 0), 'dana', null, '301', '2', null, null, true], ['CT4', at(21, 0), at(21, 30), 'x:קובי', null, null, '3', null, null, false],
        // not on a client (a personal calendar event): busy time in the calendar, never a meeting (Orel 2026-11-22)
        ['CT5', at(9, 0), at(10, 0), 'or', null, null, '3', null, P.role === 'admin' ? 'שיעור' : null, false], ['CT6', at(11, 0), at(12, 0), 'dana', null, null, '3', null, null, false]]); }
    if (p === '/rest/v1/rpc/my_goal') return json({ agr: 6, deals: 7 });   // 0126 "היעד שלי": company-wide counts only
    if (p === '/rest/v1/rpc/my_kpis') { const me2 = P.app_users, fin = me2.includes('yossi'); return json({ ...FAKE_KPI, me: me2, fin, leads: FAKE_KPI.leads.filter((l) => me2.includes(l.coord) || me2.includes(l.rep)),
      meets: FAKE_KPI.meets.filter((x) => me2.includes(x.seller) || me2.includes(x.coord)).map((x, i) => ({ ...x, atype: i % 2 ? '307' : '301' })), process: FAKE_KPI.process.filter((x) => fin || me2.includes(x.rep)) }); }
    if (p === '/rest/v1/rpc/mgr_kpis') return P.role === 'admin' ? json(FAKE_KPI) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    // revive_blast (0053) fake: dry -> counts + samples; real -> history row; RVB_MODE=shadow|test|live (default shadow)
    if (p === '/rest/v1/rpc/revive_blast') { const b = req.postDataJSON() || {}; const ids = b.p_ids || []; const mode = process.env.RVB_MODE || 'shadow';
      if (b.p_dry) return json({ mode, flow: 'revive_' + b.p_grp, flow_on: true, tpl: 'myside_revive_met', asked: ids.length, ok: Math.max(0, ids.length - 1), skipped: ids.length > 1 ? { optout: 1 } : {}, per_day: b.p_per_day, samples: ids.slice(0, 2).map((id) => ({ lead: id, name: (DB.app_leads.get(id) || { data: {} }).data.name, text: 'היי לקוח, כאן מור מ-My Side.\nשורה שנייה' })) });
      RVBF.push({ id: RVBF.length + 1, grp: b.p_grp, mode, per_day: b.p_per_day, n: ids.length - 1, at: new Date().toISOString(), by: 'אוראל כהן', wait: ids.length - 1, sent: 0, shadow: 0, test: 0, skipped: 0, failed: 0, replied: 0, stopped: null });
      return json({ id: RVBF.length, mode, enrolled: ids.length - 1, skipped: {}, first_due: new Date().toISOString(), last_due: new Date(Date.now() + 864e5).toISOString() }); }
    if (p === '/rest/v1/rpc/revive_blasts') return json([...RVBF].reverse());
    // revive_tpls + revive-tpl function (0055) fakes: RVT holds the edit per group; submit -> PENDING, sync -> RVT_APPROVE=1 approves
    if (p === '/rest/v1/rpc/revive_tpls') return json(Object.fromEntries(['met', 'nomeet', 'noowner', 'other'].map((g) => [g, { body: (RVT[g] && RVT[g].applied ? RVT[g].body : 'היי {first}, כאן {rep} מ-My Side. נפגשנו לפני זמן מה.\n(להסרה אפשר לענות "הסר")'), tpl: 'myside_revive_' + g, edit: RVT[g] || null }])));
    if (p === '/functions/v1/revive-tpl') { const b = req.postDataJSON() || {};
      if (b.action === 'submit') { if (!/\{first\}/.test(b.text || '')) return json({ error: 'bad_var' }, 422); RVT[b.grp] = { id: 1, status: 'PENDING', body: b.text, at: new Date().toISOString(), by: 'אוראל כהן', applied: false }; return json({ ok: true, status: 'PENDING' }); }
      let changed = 0; if (process.env.RVT_APPROVE) Object.values(RVT).forEach((x) => { if (x.status === 'PENDING') { x.status = 'APPROVED'; x.applied = true; changed++; } }); return json({ ok: true, changed }); }
    if (p === '/rest/v1/rpc/revive_blast_stop') { const b = req.postDataJSON() || {}; const x = RVBF.find((y) => y.id === b.p_id); const n = x ? x.wait : 0; if (x) { x.skipped += x.wait; x.wait = 0; x.stopped = new Date().toISOString(); } return json(n); }
    // revive_calls (0052) fake: last outgoing / answered / count / incoming per lead; REVIVE_FAIL=1 -> 403
    if (p === '/rest/v1/rpc/revive_calls') return process.env.REVIVE_FAIL ? route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' })
      : json({ since: '2026-11-01', now: new Date().toISOString(), calls: { 'FB-R2': [new Date(Date.now() - 9 * 864e5).toISOString(), null, 3, null], 'FB-R5': ['2026-11-03T09:00:00Z', '2026-11-03T09:00:00Z', 1, null] } });
    if (p === '/rest/v1/rpc/vc_last_calls') return true ? json([{ who: 'shiran', out: new Date(Date.now() - 42 * 6e4).toISOString(), ans: new Date(Date.now() - 50 * 6e4).toISOString(), inc: null, outToday: 31 }, { who: 'omer', out: new Date(Date.now() - 5 * 6e4).toISOString(), ans: null, inc: null, outToday: 12 }]) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    if (p === '/rest/v1/rpc/vc_metrics') return json(P.role === 'admin' ? FAKE_VC : FAKE_VC.filter((r) => P.app_users.includes(r.who)));
    if (p === '/rest/v1/rpc/mgr_feed') return P.role === 'admin' ? json(FAKE_FEED) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    if (p === '/rest/v1/rpc/ca_list') return json([{ id: 'C1', ty: 4, at: '2026-11-17T09:00:00Z', who: 'shiran', lead: 'FB-NT', name: 'לקוח לדוגמה', dur: 420, st: 'done', sum: '- סיכום לדוגמה', out: 'booked', share: 0.42, score: null, r: { facts: { age: '40' }, next_step: { text: 'פגישה', when: 'חמישי' }, objections: [{ text: 'יקר', handled: 'yes', quote: 'יקר לי' }], red_flags: [], quality: 'good' } }, { id: 'C2', ty: 4, at: '2026-11-17T10:00:00Z', who: 'omer', lead: 'FB-NT', name: 'לקוח לדוגמה', dur: 600, st: 'done', sum: '- סיכום 2', out: 'warm', share: 0.55, score: 81, rb: 'v1', r: { facts: {}, next_step: { text: '', when: '' }, objections: [], red_flags: [], quality: 'partial', score_detail: { rubric: 'v1', scorable: true, path: 'warm', got: 46.5, max: 57, items: [{ id: 'A1', st: 'partial', pts: 1.5, max: 3, q: 'יש לך דקה?', at: '0:05' }, { id: 'B6', st: 'manager', pts: null, max: 8, q: '', at: '' }, { id: 'W3', st: 'done', pts: 7, max: 7, q: 'ביום שלישי בשש', at: '6:40' }] } } }].filter((x) => P.role === 'admin' || P.app_users.includes(x.who)));   // 0137: own calls only
    if (p === '/rest/v1/rpc/company_dash' && process.env.CD_FAIL_ONCE && !global.__cdFailed) { global.__cdFailed = true; return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"timeout"}' }); }   // first call fails, like a slow login
    // meta_report (0032): META_FILE = a report produced by the real SQL function from sample data (no real data)
    if (p === '/rest/v1/rpc/meta_report' || p === '/rest/v1/rpc/meta_report2') return P.role === 'admin' && process.env.META_FILE ? json(JSON.parse(fs.readFileSync(process.env.META_FILE, 'utf8'))) : P.role === 'admin' ? json({ config: { enabled: false }, campaigns: [], totals: {}, recon: {} }) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    if (p === '/rest/v1/rpc/set_meta_source') return json(null);
    // weekly campaign report (0150): KWK_FILE = { list, preview } (preview = private.kwk_data output); without it the RPCs don't exist yet
    if (p === '/rest/v1/rpc/kwk_list' || p === '/rest/v1/rpc/kwk_preview') { if (P.role !== 'admin') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
      if (!process.env.KWK_FILE) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Could not find the function public.kwk_list in the schema cache"}' });
      const K = JSON.parse(fs.readFileSync(process.env.KWK_FILE, 'utf8')); return json(p.endsWith('kwk_list') ? K.list : K.preview); }
    if (p === '/rest/v1/rpc/company_dash') return P.role === 'admin' ? json(FAKE_CD) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    if (p === '/rest/v1/rpc/company_dash_falls') return P.role === 'admin' ? json(FAKE_FALLS) : route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
    if (p === '/rest/v1/rpc/set_company_target') { const a = JSON.parse(req.postData() || '{}'); if (a.p_monthly == null) delete FAKE_CD.targets[a.p_metric]; else FAKE_CD.targets[a.p_metric] = { v: a.p_monthly, at: new Date().toISOString() }; return json(null); }
    if (p === '/rest/v1/rpc/company_dash_rows') { if (P.role !== 'admin') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"forbidden"}' });
      // rows = the tile's number for tile ranges, else the day counts in the range; kinds shaped like the SQL
      const a = JSON.parse(req.postData() || '{}'), k = a.p_key, tiles = FAKE_CD.tiles, isPrev = a.p_to === FAKE_CD.month, yr = a.p_from.endsWith('-01-01') && (k === 'drafts' || k === 'inproc');
      let n = 0; if (!FAKE_CD.days[k]) n = (tiles[isPrev ? k + '_prev' : k] || { n: 0 }).n;
      else { const d = FAKE_CD.days[k]; for (const x in d) if (x >= a.p_from && x < a.p_to) n += d[x]; }
      const lid = (i) => FAKE_KPI.leads[i % FAKE_KPI.leads.length].id, day = a.p_from;
      return json(Array.from({ length: n }, (_, i) => k === 'leads' ? { id: 'L' + i, lead: lid(i), d: day }
        : /^m_/.test(k) ? { id: 'M' + i, lead: lid(i), d: day, st: 'הגיע וחתם', seller: 'dana', coord: 'shiran', cr: day, at: day }
        : { id: 'D' + i, lead: i % 3 ? lid(i) : null, d: day, st: 'סגר עסקה ממתין למפתח', ty: 'יד 1', owner: i % 2 ? 'dana' : 'x:דורי רחמילוב', cr: day, at: day, am: 47200 })); }
    if (p === '/rest/v1/rpc/fb_analytics') return process.env.FBA ? json(FAKE_FBA) : json(null);
    if (p === '/rest/v1/rpc/app_leads_page') {   // same as the SQL: by id, after p_after, notes left out except auto ones
      const a = JSON.parse(req.postData() || '{}');
      const rows = [...DB.app_leads.values()].filter((r) => visible(r.data) && r.id > (a.p_after || '')).sort((x, y) => (x.id < y.id ? -1 : 1)).slice(0, Math.min(a.p_n || 3000, 3000));
      LEADPAGES.n++;
      return json(rows.map((r) => [r.id, Array.isArray(r.data.notes) && r.data.notes.length ? { ...r.data, _nP: 1, notes: r.data.notes.filter((n) => n && n.auto) } : r.data]));
    }
    if (p === '/rest/v1/rpc/app_lead_notes') { const a = JSON.parse(req.postData() || '{}'); const r = DB.app_leads.get(a.p_id); NOTEREQ.n++; return json(r && visible(r.data) && Array.isArray(r.data.notes) ? r.data.notes : []); }
    // PowerDoc signing (0026 + edge function powerdoc): server state kept in ESF, same rules as the SQL trigger
    if (p === '/rest/v1/rpc/es_linked') return json(ESF.tpls.filter((x) => x.hooked).map((x) => x.tpl));
    if (p === '/rest/v1/rpc/es_templates_list') return P.role === 'admin' ? json(ESF.tpls) : json({ message: 'managers only' }, 400);
    if (p === '/rest/v1/rpc/es_template_set') { if (P.role !== 'admin') return json({ message: 'managers only' }, 400); const a = JSON.parse(req.postData() || '{}'); ESF.tpls = ESF.tpls.filter((x) => x.tpl !== a.p_tpl); if (a.p_form) ESF.tpls.push({ tpl: a.p_tpl, form_id: a.p_form, form_name: a.p_name, fmap: a.p_fmap, hooked: false }); return json(null); }
    if (p === '/functions/v1/powerdoc') {
      const a = JSON.parse(req.postData() || '{}'); ESF.calls.push(a.action);
      if (a.action === 'forms') return json({ forms: [{ id: 'f0000000-0000-0000-0000-000000000001', name: 'הסכם ליווי כללי', folder: 'הסכמים' }] });
      if (a.action === 'fields') return json({ fields: [{ key: '0:10001', name: 'שם המשקיע', type: 'TextBox' }, { key: '0:10002', name: 'ת.ז', type: 'TextBox' }, { key: '0:10003', name: 'הערה חופשית', type: 'TextBox' }] });
      if (a.action === 'hook') { const t0 = ESF.tpls.find((x) => x.tpl === a.tpl); if (t0) t0.hooked = true; return json({ ok: true }); }
      if (a.action === 'send') { const r = DB.app_leads.get(a.lead); const c = r && (r.data.contracts || []).find((x) => x.id === a.cid); if (!c) return json({ error: 'not_allowed' }, 403); ESF.sent.push(a); ESF.state[a.cid] = { sid: 's-' + a.cid, st: 'sent', to: a.target, sent: new Date().toISOString() }; return json({ ok: true, sid: 's-' + a.cid, target: a.target, link: 'https://pd.example/x' }); }
      if (a.action === 'file') return json({ url: 'about:blank#signed-' + a.cid });
      if (a.action === 'resend') return json({ ok: true, target: 'Phone' });
      return json({ error: 'bad_action' }, 400);
    }
    if (p === '/rest/v1/app_leads' && (u.searchParams.get('select') || '').startsWith('contracts:')) {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, ''); const r = DB.app_leads.get(id);
      return json(r ? { contracts: (r.data.contracts || []).map((c) => ESF.state[c.id] ? { ...c, pd: ESF.state[c.id], ...(ESF.state[c.id].st === 'signed' ? { status: 'signed', signedAt: '17.11.2026 18:30' } : {}) } : c) } : null);
    }
    // 0064 lead_assign fake (same as the SQL: managers only, person by role, status "ליד חדש", note; stage untouched)
    if (p === '/rest/v1/rpc/lead_assign') {
      // 0133: the team too, only for clients that are theirs (rep/coord), up to 20; none of theirs = forbidden
      const mgrLA = ['admin', 'manager'].includes(P.role), mineLA = (d) => typeof visible === 'function' ? visible(d) : true;   // 0139: any client they can open
      const b = req.postDataJSON() || {}, R = { dana: 'rep', yossi: 'rep', michal: 'rep', shiran: 'coord', omer: 'coord' }, f = R[b.p_to];
      if (!f) return json({ message: 'bad_persona' }, 400);
      const at = new Date().toISOString(), out = [];
      (b.p_ids || []).forEach((id) => { const r = DB.app_leads.get(id); if (!r || (!mgrLA && !mineLA(r.data))) return; const d = r.data, pa = d.asg;
        const a = { to: b.p_to, as: f, at, by: P.id, byName: who, fbRep: pa ? pa.fbRep : d.rep ?? null, fbCoord: pa ? pa.fbCoord : d.coord ?? null };
        const patch = { [f]: b.p_to, asg: a, ...(b.p_fresh ? { ss: 'new', ssAt: at, ssFb: String((d.fb && d.fb.status) || d.stage || ''), done: false, touch: 0.05, next: { d: 0, type: 'call', text: 'שיחה ראשונה' } } : {}) };
        const note = { t: 'עכשיו', at, x: 'הועבר אל ' + b.p_to + (b.p_fresh ? ' כליד חדש' : '') + ' (' + who + ')' };
        Object.assign(d, patch); if (b.p_fresh) delete d.ssWhy; (d.notes = d.notes || []).push(note); out.push({ id, patch, note }); });
      if (!out.length && !mgrLA) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      global.LA_LOG = (global.LA_LOG || []).concat([[b.p_to, out.length]]);
      return json({ n: out.length, leads: out, name: b.p_to });
    }
    // 0160 delete request fake (same as the SQL: the client's own people ask, it moves to orel + note; managers give it back)
    if (p === '/rest/v1/rpc/lead_del_request' || p === '/rest/v1/rpc/lead_del_return') {
      const b = req.postDataJSON() || {}, r = DB.app_leads.get(b.p_id), mgrD = ['admin', 'manager'].includes(P.role);
      const deny = () => route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      if (!r) return json({ message: 'not_found' }, 400); const d = r.data, at = new Date().toISOString();
      if (p === '/rest/v1/rpc/lead_del_request') {
        if (!mgrD && !(typeof visible === 'function' ? visible(d) : true)) return deny();
        if (d.delreq) return json({ already: true, data: d });
        d.delreq = { at, by: P.id, byName: who, byP: P.app_users[0], why: b.p_why || null, prevRep: d.rep ?? null, prevCoord: d.coord ?? null, prevAsg: d.asg || null };
        delete d.asg; d.rep = 'orel'; if (d.coord) d.coord = 'orel';
        (d.notes = d.notes || []).push({ t: 'עכשיו', at, x: 'בקשת מחיקה מ' + who + (b.p_why ? ': ' + b.p_why : '') + '. הליד הועבר לאוראל (מנהל מערכת)' });
        global.DRQ_LOG = (global.DRQ_LOG || []).concat([[b.p_id, b.p_why || '']]);
        return json({ ok: true, data: d });
      }
      if (!mgrD) return deny();
      if (!d.delreq) return json({ message: 'no_request' }, 400);
      const a = d.delreq; delete d.delreq; d.rep = a.prevRep; d.coord = a.prevCoord; if (a.prevAsg) d.asg = a.prevAsg;
      (d.notes = d.notes || []).push({ t: 'עכשיו', at, x: 'בקשת המחיקה נדחתה, הליד הוחזר אל ' + (a.prevRep || a.prevCoord) + ' (' + who + ')' });
      return json({ ok: true, data: d, name: a.prevRep || a.prevCoord });
    }
    // 0082 merge two cards of the same person (fake of the SQL: managers only, same phone, undo from the bin)
    if (p === '/rest/v1/rpc/lead_merge_map') return json((global.MERGES || []).map((x) => [x[0], x[1]]));
    if (p === '/rest/v1/rpc/mgr_merge') {
      const b = req.postDataJSON() || {}, k = DB.app_leads.get(b.p_keep), d = DB.app_leads.get(b.p_drop);
      // 0093: managers / office any card; everyone else only cards where they are the seller or coordinator of both
      const mine = (x) => !x || P.app_users.some((u) => u === x.data.rep || u === x.data.coord);
      if (!['admin', 'manager', 'office'].includes(P.role) && !(mine(k) && mine(d))) return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      if (!k || !d) return json({ message: 'not_found' }, 400);
      const ph = (x) => String(x || '').replace(/\D/g, '').replace(/^972/, '').slice(-9);
      if (!ph(k.data.phone) || ph(k.data.phone) !== ph(d.data.phone)) return json({ message: 'not_dup' }, 400);
      const before = JSON.parse(JSON.stringify(k.data)), D = d.data, K = k.data;
      const have = new Set((K.notes || []).map(nkey));
      K.notes = (K.notes || []).concat((D.notes || []).filter((n) => !have.has(nkey(n))), [{ t: 'עכשיו', at: new Date().toISOString(), ch: 'sys', merge: b.p_drop, x: '🔗 מוזג לכרטיס הזה: ' + D.name }]);
      const tid = new Set((K.tasks || []).map((t) => String(t.id))); K.tasks = (K.tasks || []).concat((D.tasks || []).filter((t) => !tid.has(String(t.id))));
      if (!K.email && D.email) K.email = D.email;
      K.mergedFrom = (K.mergedFrom || []).concat([{ id: b.p_drop, name: D.name, src: (D.fb && D.fb.srcName) || D.source, created: D.fb && D.fb.createdAt, at: new Date().toISOString() }]);
      global.TRASH = global.TRASH || [];
      global.TRASH.push({ id: global.TRASH.length + 1, kind: 'merge', lead_id: b.p_drop, label: D.name + ' ← מוזג לתוך ' + K.name, deleted_by_name: who, deleted_at: new Date().toISOString(), restored_at: null, data: D, extra: { into: b.p_keep, before } });
      DB.app_leads.delete(b.p_drop); (global.MERGES = global.MERGES || []).push([b.p_drop, b.p_keep]);
      global.MERGE_LOG = (global.MERGE_LOG || []).concat([[b.p_keep, b.p_drop]]);
      return json({ ok: true, keep: b.p_keep, drop: b.p_drop, data: K });
    }
    if (p === '/rest/v1/rpc/mgr_restore' && (global.TRASH || []).some((x) => x.id === (req.postDataJSON() || {}).p_id && x.kind === 'merge' && !x.restored_at)) {
      const row = global.TRASH.find((x) => x.id === req.postDataJSON().p_id); row.restored_at = new Date().toISOString();
      DB.app_leads.set(row.lead_id, { id: row.lead_id, data: row.data }); DB.app_leads.get(row.extra.into).data = row.extra.before;
      global.MERGES = (global.MERGES || []).filter((x) => x[0] !== row.lead_id);
      return json({ ok: true, kind: 'merge', lead: row.lead_id, into: row.extra.into, data: row.data, intoData: row.extra.before });
    }
    // 0059 manager delete + recycle bin (fake of the SQL: managers only, a copy goes to the bin, restore puts it back)
    if (p === '/rest/v1/rpc/mgr_delete' || p === '/rest/v1/rpc/mgr_restore' || p === '/rest/v1/app_trash') {
      const deny = () => route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"forbidden"}' });
      if (!['admin', 'manager'].includes(P.role)) return p === '/rest/v1/app_trash' ? json([]) : deny();
      global.TRASH = global.TRASH || []; const TR = global.TRASH;
      if (p === '/rest/v1/app_trash') return json(TR.map(({ data, extra, ...r }) => r).reverse());
      const b = req.postDataJSON() || {};
      if (p === '/rest/v1/rpc/mgr_delete') {
        const r = DB.app_leads.get(b.p_lead); if (!r) return json({ message: 'not_found' }, 400); const d = r.data;
        const row = { id: TR.length + 1, kind: b.p_kind, lead_id: b.p_lead, label: d.name, deleted_by_name: who, deleted_at: new Date().toISOString(), restored_at: null };
        if (b.p_kind === 'lead') { row.data = d; DB.app_leads.delete(b.p_lead); TR.push(row); return json({ ok: true, kind: 'lead' }); }
        if (b.p_kind === 'note') { const i = b.p_item ? (d.notes || []).findIndex((n) => JSON.stringify(n) === JSON.stringify(b.p_item) || (b.p_item.fbId && n.fbId === b.p_item.fbId)) : -1; if (i < 0 && !b.p_extra) return json({ message: 'not_found' }, 400); row.data = i >= 0 ? d.notes.splice(i, 1)[0] : null;
          if (b.p_extra) { const j = (d.cnotes || []).findIndex((c) => JSON.stringify(c) === JSON.stringify(b.p_extra)); if (j >= 0) row.extra = d.cnotes.splice(j, 1)[0]; } }
        if (b.p_kind === 'task') { const i = (d.tasks || []).findIndex((t) => String(t.id) === b.p_key); if (i < 0) return json({ message: 'not_found' }, 400); row.data = d.tasks.splice(i, 1)[0]; }
        if (b.p_kind === 'meet') { row.data = { meet: d.meet, mst: d.mst }; delete d.meet; delete d.mst; }
        if (b.p_kind === 'contract') { const i = (d.contracts || []).findIndex((c) => c.id === b.p_key); if (i < 0) return json({ message: 'not_found' }, 400); row.data = d.contracts.splice(i, 1)[0]; }
        TR.push(row); global.MDEL_LOG = (global.MDEL_LOG || []).concat(b.p_kind); return json({ ok: true, kind: b.p_kind, data: d });
      }
      const row = TR.find((x) => x.id === b.p_id && !x.restored_at); if (!row) return json({ message: 'not_found' }, 400);
      row.restored_at = new Date().toISOString();
      if (row.kind === 'lead') DB.app_leads.set(row.lead_id, { id: row.lead_id, data: row.data });
      else { const d = DB.app_leads.get(row.lead_id).data; if (row.kind === 'note') { if (row.data) d.notes.push(row.data); if (row.extra) (d.cnotes = d.cnotes || []).push(row.extra); } if (row.kind === 'task') d.tasks.push(row.data); if (row.kind === 'meet') Object.assign(d, row.data); if (row.kind === 'contract') d.contracts.unshift(row.data); }
      return json({ ok: true, kind: row.kind, lead: row.lead_id, data: DB.app_leads.get(row.lead_id).data });
    }
    // realistic tours (pj-bake.js, 0196): public Storage pj-tours/<project>-<type>/<file>; TB_ROOT = a folder of pipeline outputs
    if (p.startsWith('/storage/v1/object/public/pj-tours/')) { const rel = p.slice('/storage/v1/object/public/pj-tours/'.length).split('/');
      const f = path.join(process.env.TB_ROOT || '/nonexistent', rel[0], rel[1] || ''); (global.TBF = global.TBF || { req: [] }).req.push(rel.join('/'));
      if (!fs.existsSync(f)) return json({ error: 'not found' }, 404);
      const ct = { glb: 'model/gltf-binary', webp: 'image/webp', jpg: 'image/jpeg', json: 'application/json' }[f.split('.').pop()] || 'application/octet-stream';
      return route.fulfill({ status: 200, contentType: ct, headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }); }
    const t = p.replace('/rest/v1/', ''); const tab = DB[t];
    if (!tab) return json({ message: 'unknown ' + p }, 404);
    const keyCol = t === 'app_state' ? 'key' : 'id';
    if (m === 'GET') {
      let rows = [...tab.values()];
      if (t === 'app_leads' && P.role !== 'admin') rows = rows.filter((r) => visible(r.data));
      { const ua = u.searchParams.get('updated_at'); if (ua && ua.startsWith('gt.')) { if (global.FRESH_FAIL) { global.FRESH_FAIL.n++; return json({ message: 'canceling statement due to statement timeout' }, 500); } rows = rows.filter((r) => r.updated_at && r.updated_at > ua.slice(3)); } }
      { const f = u.searchParams.get('id'); if (f && f.startsWith('in.(')) { const want = new Set(f.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, ''))); rows = rows.filter((r) => want.has(r.id)); } }
      const off = +(u.searchParams.get('offset') || 0), lim = +(u.searchParams.get('limit') || 1000);
      return json(rows.slice(off, off + lim));
    }
    if (m === 'POST') {
      const rows = [].concat(JSON.parse(req.postData()));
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
      if (t === 'app_leads' && patch.data && patch.data._nP) patch.data = { ...keepNotes(cur.data, patch.data) };
      if (t === 'app_leads' && patch.data) { delete patch.data._nP; delete patch.data._nAll; }
      tab.set(id, { ...cur, ...patch, [keyCol]: id }); PATCHES.n++; (global.PATCHED = global.PATCHED || []).push(id); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    }
    if (m === 'DELETE') { const ids = (u.searchParams.get(keyCol) || '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); ids.forEach((i) => tab.delete(t === 'app_events' ? +i : i)); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
    return json({}, 405);
  });
  if (process.env.DUPM && !DB.app_leads.has('FB-DUP-OLD')) {   // 0082: the same person twice (an old Fireberry card + a new Instagram card)
    DB.app_leads.set('FB-DUP-OLD', { id: 'FB-DUP-OLD', data: { id: 'FB-DUP-OLD', name: 'בר מיארה', phone: '054-555-1212', email: 'bar@example.com', rep: 'dana', coord: 'shiran', stage: 'lost', source: 'fb', _ord: 1, created: 400, touch: 1, next: { d: 0, type: 'call', text: '' },
      notes: [{ t: '01.10.2025 10:00', at: '2025-10-01T10:00:00Z', ch: 'fb', fbId: 'DN1', x: 'Admin Admin: לא רלוונטי כרגע' }], tasks: [], fb: { id: 'DUP-OLD', status: '10', srcName: 'פייסבוק - יד ראשונה', createdAt: '2025-09-30T09:00:00Z' } } });
    DB.app_leads.set('IG-259548800', { id: 'IG-259548800', data: { id: 'IG-259548800', name: 'בר מיארה', phone: '0545551212', rep: 'dana', coord: 'shiran', stage: 'new', source: 'ig', srcLabel: 'אינסטגרם - דיירקט של אור', _ord: 0, created: 0, touch: 0, next: { d: 0, type: 'call', text: '' },
      notes: [{ t: 'היום', at: new Date().toISOString(), x: 'הודעה באינסטגרם: מעוניין לשמוע על השקעה' }], tasks: [{ id: 'tg1', text: 'להתקשר', type: 'call', d: 0, done: false }], createdAt: new Date().toISOString() } });
  }
  if (process.env.GSRCH && !DB.app_leads.has('FB-GS1')) {   // search anything (0092): email, Fireberry id, phone formats, a note only the server has
    const base = { stage: 'new', source: 'fb', created: 3, touch: 1, next: { d: 0, type: 'call', text: '' }, tasks: [] };
    DB.app_leads.set('FB-GS1', { id: 'FB-GS1', data: { ...base, id: 'FB-GS1', name: 'עומרי טסטרמן', phone: '050-777-8899', email: 'omri.test@example.com', rep: 'dana', coord: 'shiran', _ord: 0,
      notes: [{ t: '01.11.2026 10:00', at: '2026-11-01T10:00:00Z', ch: 'fb', fbId: 'GSN1', x: 'Admin: מתעניין בפרויקט זיקוקים בקריית גת, רוצה 4 חדרים' }], fb: { id: '9f3a77c2-1b2c-4d5e-8f90-a1b2c3d4e5f6', status: '1', createdAt: '2026-11-01T09:00:00Z' } } });
    DB.app_leads.set('FB-GS2', { id: 'FB-GS2', data: { ...base, id: 'FB-GS2', name: 'סתיו מוסתרת', phone: '052-333-4444', email: 'hidden@example.com', rep: 'yossi', coord: null, _ord: 1,
      notes: [{ t: '01.11.2026 11:00', at: '2026-11-01T11:00:00Z', ch: 'fb', fbId: 'GSN2', x: 'Admin: מתעניינת בפרויקט זיקוקים' }], fb: { id: '11112222-3333-4444-5555-666677778888', status: '1' } } });
  }
  if (process.env.FBKN) for (let i = 0; i < +process.env.FBKN; i++) { const id = 'FBN' + i, dd = new Date(Date.now() + (i % 30 - 10) * 864e5).toISOString().slice(0, 10);
    DB.app_leads.set(id, { id, data: { id, name: 'לקוח ' + i, phone: '050' + String(1000000 + i), rep: ['dana', 'michal', 'yossi'][i % 3], coord: 'shiran', stage: i % 3 ? 'meeting' : 'new', source: 'fb', _ord: 10 + i, created: 0, touch: 1,
      ...(i % 3 ? { meet: { date: dd, time: '17:30', dur: 60, fbId: 'FBN' + i, fbStatus: '3', fbType: '301', with: 'dana' } } : {}), next: { d: 1, type: 'call', text: '' }, notes: [] } }); }
  if (process.env.MWT && !DB.app_leads.has('FB-MW1')) DB.app_leads.set('FB-MW1', { id: 'FB-MW1', data: { id: 'FB-MW1', name: 'תמר פגישה', phone: '050-5550001', rep: null, coord: 'shiran', mw: ['dana'], stage: 'meeting', source: 'fb', _ord: 2, created: 1, touch: 1,
    meet: { date: new Date().toISOString().slice(0, 10), time: '18:30', dur: 90, with: 'dana', withName: 'מור', type: 'office' }, next: { d: 0, type: 'call', text: '' }, notes: [], tasks: [] } });
  if (process.env.FBK) { const id = 'FB-0F6B1C2E-1111-4222-8333-44445555FBK1'; if (!DB.app_leads.has(id)) DB.app_leads.set(id, { id, data: { id, name: 'דניאל בדיקה', phone: '050-1234567', rep: 'dana', coord: 'shiran', stage: 'new', source: 'fb', _ord: 1, created: 0, touch: 1, next: { d: 0, type: 'call', text: '' }, notes: [] } }); }
  if ((process.env.FPPDF || process.env.PRQ) && !DB.app_leads.has('FB-Q1')) DB.app_leads.set('FB-Q1', { id: 'FB-Q1', data: { id: 'FB-Q1', name: 'לקוח עם שאלון', rep: 'yossi', coord: 'shiran', stage: 'won', source: 'fb', _ord: 99, next: { d: 0, type: 'call', text: '' }, created: 30, touch: 5, notes: [], _ts: Date.now(), fb: { id: 'Q1', status: '53', createdAt: '2026-09-01T10:00:00Z' },
    q: { at: '18/11', a: { equity: 450000, income: 22000, loans: 3000, owns: 'one', budget: 1400000, horizon: '7', size: ['4'], cond: 'light', cls: ['y2'], goal: 'cash', bogus: 'x' } } } });
  // REVIVE=1: stuck leads for "החייאת לידים" (revive.js): met / no-show / new without a call / without owner / other / not stuck
  if (process.env.REVIVE) { const D = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) + 'T00:00:00.000Z'; };
    const R = [['FB-R1', 'meeting', 'dana', 'shiran', { statusChangedAt: D(45), arrivedAt: D(46), createdAt: D(80) }],
      ['FB-R2', 'meeting', 'yossi', 'shiran', { statusChangedAt: D(120), arrivedAt: D(121), createdAt: D(150) }],
      ['FB-R3', 'meeting', 'dana', 'omer', { statusChangedAt: D(60), createdAt: D(70) }],
      ['FB-R4', 'meeting', 'dana', 'omer', { statusChangedAt: D(60), createdAt: D(70), nextMeetAt: D(-3) }],            // future meeting -> not stuck
      ['FB-R5', 'new', null, 'shiran', { createdAt: '2026-11-03T08:00:00.000Z' }],                                  // called -> not in "בלי שיחה"
      ['FB-R6', 'new', null, 'shiran', { createdAt: D(2) }],                                                       // no call
      ['FB-R7', 'new', null, null, { createdAt: '2026-05-20T00:00:00.000Z', srcName: 'וובינר- הדרכה 27.5.26' }],     // no owner
      ['FB-R8', 'qualify', 'michal', 'shiran', { statusChangedAt: D(40), createdAt: D(90) }],                        // other
      ['FB-R9', 'meeting', 'dana', 'shiran', { statusChangedAt: D(5), arrivedAt: D(5), createdAt: D(20) }],          // fresh -> not stuck
      ['FB-R10', 'meeting', 'dana', 'shiran', { statusChangedAt: D(50), arrivedAt: D(50), signedAt: D(49), createdAt: D(60) }]];   // signed -> out
    R.forEach(([id, stage, rp, co, fb], i) => DB.app_leads.set(id, { id, data: { id, name: 'תקוע ' + (i + 1), phone: '050-000-00' + String(i).padStart(2, '0'), rep: rp, coord: co, stage, source: 'fb', _ord: 200 + i, next: { d: 0, type: 'call', text: '' }, created: 30, touch: 5, notes: [], tasks: [], _ts: Date.now(), fb: { id, status: '9', srcName: 'פייסבוק', ...fb } }, rep: rp, coord: co })); }
  if (process.env.TRK) for (let i = 0; i < 30; i++) { const id = 'FB-T' + i; if (!DB.app_leads.has(id)) DB.app_leads.set(id, { id, data: { id, name: 'לקוח מסלול ' + i, rep: ['dana', 'yossi', 'michal'][i % 3], coord: 'shiran', stage: i % 5 === 4 ? 'meeting' : 'won', source: 'fb', _ord: 100 + i, next: { d: 0, type: 'call', text: '' }, created: 30, touch: 5, notes: [], _ts: Date.now(), fb: { id: 'T' + i, status: '53', createdAt: '2026-09-01T10:00:00Z' } } }); }
  await page.goto(FILE);
  await page.fill('#lu', who + '@example.test'); await page.fill('#lp', 'x'); let cdp = null; if (process.env.PROF) { cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  const T0 = Date.now(); await page.click('#loginForm button[type=submit]');
  await page.waitForSelector('#app:not([hidden])', { timeout: 15000 }).catch((e) => { console.log('ERRORS', who, errors.join(' | ').slice(0, 2000)); throw e; });
  if (process.env.LOGINPERF) {   // login speed: time to the first screen, then how many rows the browser writes back on its own
    const shown = Date.now() - T0, p0 = PATCHES.n;
    if (cdp) { const { profile } = await cdp.send('Profiler.stop'); const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, i) => { const n = byId.get(id), k = n.callFrame.functionName + ':' + n.callFrame.lineNumber; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
      console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${Math.round(v / 1000)}ms ${k}`).join('\n')); } await page.waitForTimeout(6000);
    console.log(`LOGINPERF ${who} leads=${DB.app_leads.size}: first screen after ${shown} ms; lead/state writes after login without any user action: ${PATCHES.n - p0}`);
    return { who, views: [], errors };
  }
  await page.waitForTimeout(800);
  if (process.env.CALT) { await page.evaluate(() => location.hash = 'cal'); await page.waitForTimeout(1500);
      console.log('CALT ' + who + ': ' + await page.$$eval('.cal-col.on .cal-e, .cal-e', (x) => x.map((y) => y.textContent.trim()).filter((t) => /אפיון|תכנון|פגישה/.test(t)).join(' | ')));
      if (process.argv.includes('--shots')) await page.screenshot({ path: `${OUT}/calt-${who}.png` }); await page.evaluate(() => location.hash = ''); await page.waitForTimeout(400);
      // "פגישות היום" counts only meetings on a client (Orel 2026-11-22): CT5/CT6 (personal events) never count
      if (who === 'orel') console.log('CALT-TILE ' + await page.evaluate(() => { const b = [...document.querySelectorAll('.b4')].find((x) => /פגישות היום/.test(x.textContent)); return b ? b.textContent.replace(/\s+/g, ' ').trim() : 'none'; })); }
  if (who === 'orel') {   // right after login, before any screen loads the dashboard itself: the home header must already have 4 tiles (Orel 2026-11-17)
    if (process.env.CD_FAIL_ONCE) await page.waitForTimeout(3500);
    console.log('HOME0: hash=' + await page.evaluate(() => location.hash) + ' err=' + errors.join(' | ').slice(0, 600) + ' tiles=' + await page.$$eval('.big4 .b4', (x) => x.length) + ' labels=' + await page.$$eval('.big4 .b4 span', (x) => x.map((y) => y.textContent).join('/')));
  }
  for (let i = 0; i < 4; i++) await page.evaluate(() => { const b = [...document.querySelectorAll('#tourBox button')].find((x) => x.textContent.trim() === 'דלג'); if (b) b.click(); });
  if (who === 'orel') {   // "צוות ושכר" (Orel 2026-11-23): one row per person, each against their own target on real data
    await page.evaluate(() => { location.hash = 'team'; }); await page.waitForTimeout(2500);
    console.log('TEAM: ' + await page.$$eval('.tbl-wrap tbody tr', (r) => r.length + ' rows | ' + r.map((x) => [...x.cells].slice(0, 4).map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' / ')).join(' || ')));
    if (process.argv.includes('--shots')) await page.screenshot({ path: `${OUT}/team.png`, fullPage: true });
    await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(400);
  }
  if (process.env.HOOK) { await require(path.resolve(process.env.HOOK))(page, OUT, errors); return { who, views: [], errors }; }   // HOOK=<file.cjs>: run a custom check after login (module exports async (page, out, errors))
  if (process.env.NAVGRP) {   // group headers in the side menu open and close on click
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await page.waitForTimeout(700);
    if (process.env.VP) await page.click('#bnav button:last-of-type');
    const st = () => page.$$eval('#nav .nav-grp', (b) => b.map((x) => x.textContent.trim() + '=' + (x.classList.contains('open') ? 1 : 0)).join(' '));
    const out = [await st()];
    for (const g of ['ראשי', 'לקוחות ומכירות', 'אחרי חתימה', 'לקוחות ומכירות']) { await page.click(`#nav [data-navgrp="${g}"]`); await page.waitForTimeout(250); out.push(g + ' -> ' + await st() + (process.env.VP ? ' menuOpen=' + await page.evaluate(() => document.body.classList.contains('nav-open')) : '')); }
    await page.click('#nav [data-navgrp="לקוחות ומכירות"]'); await page.waitForTimeout(200); await page.evaluate(() => location.hash = 'projects'); await page.waitForTimeout(500); out.push('closed + go to projects -> ' + await st());
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800); out.push('reload -> ' + await st());
    console.log(out.join('\n')); return { who, views: [], errors };
  }
  if (process.env.MEETFIX) {   // Fireberry meeting result vs the client's status: the newest wins; an older meeting is history
    const r = {}, vis = [...DB.app_leads.values()].filter((x) => x.data && x.data.name && x.id !== '__added').slice(0, 5);
    const set = (x, st, mst, fb, meet) => Object.assign(x.data, { stage: st, mst, ss: undefined, ssFb: undefined, noN: 0, attended: null, fb: Object.assign({}, x.data.fb, { id: 'MF' + x.id, arrivedAt: '' }, fb), meet: Object.assign({ time: '10:00', type: 'office' }, meet) });
    set(vis[0], 'new', 'signed', { status: '6', createdAt: '2026-10-01T10:00:00Z', statusChangedAt: '' }, { date: '2026-10-05', fbCreated: '2026-10-02T09:00:00Z' });
    set(vis[1], 'noanswer', 'nosign', { status: '6', createdAt: '2026-03-01T10:00:00Z', statusChangedAt: '2026-09-01T10:00:00Z' }, { date: '2026-05-12', fbCreated: '2026-05-01T09:00:00Z' });
    set(vis[2], 'new', 'cancel', { status: '6', createdAt: '2026-10-01T10:00:00Z' }, { date: '2026-10-05', fbCreated: '2026-10-02T09:00:00Z' });
    set(vis[3], 'contact', 'set', { status: '8', createdAt: '2026-10-01T10:00:00Z', statusChangedAt: '2026-10-03T10:00:00Z' }, { date: '2026-12-01', fbCreated: '2026-11-10T09:00:00Z' });
    set(vis[4], 'won', null, { status: '51', createdAt: '2026-01-01T10:00:00Z' }, {});
    DB.app_leads.set('FB-B1', { id: 'FB-B1', data: { id: 'FB-B1', name: 'קנה דירה', rep: 'dana', coord: 'shiran', stage: 'meeting', mst: 'set', source: 'fb', _ord: 10, next: { d: 0, type: 'call', text: '' }, created: 60, touch: 5, notes: [], _ts: Date.now(), meet: { date: '2026-06-01', time: '10:00' }, fb: { id: 'B1', status: '9', createdAt: '2026-05-01T10:00:00Z' } } }); BOUGHT.push(['FB-B1', '2026-11-10']);
    DB.app_leads.set('FB-P1', { id: 'FB-P1', data: { id: 'FB-P1', name: 'לקוח בתהליך', rep: 'dana', coord: 'shiran', stage: 'won', source: 'fb', _ord: 9, next: { d: 0, type: 'call', text: '' }, created: 30, touch: 5, notes: [], _ts: Date.now(), fb: { id: 'P1', status: '53', createdAt: '2026-09-01T10:00:00Z' } } });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(1500); const p0 = PATCHES.n;
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await page.waitForTimeout(1200);
    const row = (id) => page.evaluate((id) => { const tr = document.querySelector(`#view tr[data-lead="${id}"]`); return tr ? tr.querySelector('.ss-chip').textContent : null; }, id);
    r.a = await row(vis[0].id); r.b = await row(vis[1].id); r.c = await row(vis[2].id); r.d = await row(vis[3].id); r.e = await row(vis[4].id); r.sup = await row('FB-P1'); r.bought = await row('FB-B1');
    if (shots) await page.screenshot({ path: `${OUT}/statuses-supp.png` });
    await page.click('[data-x="lmet"]'); await page.waitForTimeout(600);
    r.met = await page.$$eval('#view tbody tr[data-lead]', (t) => t.map((x) => x.dataset.lead)); r.metWant = [vis[0].id, vis[1].id, 'FB-B1'].sort(); r.met.sort(); r.ids = vis.map((x) => x.id); r.other = r.met.filter((id) => !r.ids.includes(id)).map((id) => [DB.app_leads.get(id).data.stage, DB.app_leads.get(id).data.mst, DB.app_leads.get(id).data.attended]);
    await page.click('[data-x="lmet"]'); await page.waitForTimeout(400);
    await page.waitForTimeout(1500); r.writes = PATCHES.n - p0;
    r.ok = JSON.stringify(r.met) === JSON.stringify(r.metWant) && r.a === '6. בליווי' && r.b === '2. אין מענה' && r.c === '3. פולואפ · לפני פגישה' && r.d === '4. נקבעה פגישת אפיון · 01/12' && r.e === '7. חוזה נחתם' && r.sup === '6. בליווי' && r.bought === '7. חוזה נחתם · 10/11/2026' && r.writes === 0;
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.META) {   // "Meta: קמפיינים": totals, reconciliation warning, campaign -> ad set -> ad drill-down, source table
    await page.evaluate(() => { location.hash = 'meta'; }); await page.waitForTimeout(900);
    const r = {};
    r.kpis = await page.$$eval('.card.kpi .val', (x) => x.map((e) => e.textContent.trim()));
    r.alert = await page.$$eval('.ma-alert', (x) => x.map((e) => e.textContent.trim().slice(0, 80)));
    r.camps = await page.$$eval('tr.ma-camp', (x) => x.length);
    r.fb = await page.$$eval('.ma-fbl li', (x) => x.map((e) => e.className + ': ' + e.textContent.trim().replace(/\s+/g, ' ')));
    r.now = await page.$$eval('.ma-run', (x) => x.map((e) => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 140)));
    r.stuck = await page.$$eval('.ma-stuck li', (x) => x.map((e) => e.textContent.trim()));
    r.verdicts = await page.$$eval('tr.ma-camp', (x) => x.map((e) => e.querySelector('.ma-cn b').textContent + ' => ' + e.lastElementChild.textContent.trim()));
    r.good = r.fb;
    r.fbKpis = await page.$$eval('.ma-fb .card.kpi .val', (x) => x.map((e) => e.textContent.trim()));
    if (shots && r.good.length) { await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(200); await (await page.$('.ma-fb')).screenshot({ path: `${OUT}/meta-feedback.png` }); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/meta-phone.png`, fullPage: true }); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(200); }
    if (shots) await page.screenshot({ path: `${OUT}/meta.png`, fullPage: true });
    if (r.camps) { await page.click('tr.ma-camp'); await page.waitForTimeout(200); r.sets = await page.$$eval('tr.ma-set', (x) => x.length);
      if (r.sets) { await page.click('tr.ma-set'); await page.waitForTimeout(200); } r.ads = await page.$$eval('tr.ma-ad', (x) => x.length);
      if (shots) await page.screenshot({ path: `${OUT}/meta-open.png`, fullPage: true }); }
    if (await page.$('[data-ma-range="7"]')) { await page.click('[data-ma-range="7"]'); await page.waitForTimeout(400); r.after7 = await page.$$eval('tr.ma-camp', (x) => x.length); }
    if (await page.$('[data-ma-cmp]')) { await page.click('[data-ma-cmp]'); await page.waitForTimeout(700);
      r.cmp = await page.$$eval('.ma-cmp .ma-tbl tbody tr', (x) => x.map((e) => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 140)));
      r.cmpHead = await page.$eval('.ma-cmp .ma-h', (e) => e.textContent.trim()).catch(() => '');
      if (shots) { const el = await page.$('.ma-cmp'); if (el) await el.screenshot({ path: `${OUT}/meta-compare.png` }); }
      await page.click('[data-ma-cmpm="wk"]'); await page.waitForTimeout(700); r.cmpWk = await page.$eval('.ma-cmp .ma-h', (e) => e.textContent.trim()).catch(() => '');
      r.convHead = await page.$$eval('.ma-tbl thead th', (x) => x.map((e) => e.textContent.trim()).filter((t) => /←/.test(t)));
      await page.click('[data-ma-cmp]'); await page.waitForTimeout(300); }
    await page.evaluate(() => { location.hash = 'marketing'; }); await page.waitForTimeout(700);
    r.mk = await page.$$eval('.ma-tbl tbody tr', (x) => x.map((e) => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 160)));
    r.mkKpis = await page.$$eval('.card.kpi .val', (x) => x.map((e) => e.textContent.trim()));
    if (shots) await page.screenshot({ path: `${OUT}/marketing.png`, fullPage: true });
    r.errors = errors; console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.QSTEP) {   // שאלון: one question per page, % left, required check, answers saved 1:1 (Orel 2026-11-18)
    const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); };
    const r = { steps: [] }; const lead = [...DB.app_leads.values()].find((x) => x.data && x.data.name && !x.data.q && x.id !== '__added');
    await page.evaluate((id) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'q-' + id; }, lead.id); await page.waitForTimeout(800);
    const info = () => page.evaluate(() => { const f = document.querySelector('#pub #qForm'); const vis = [...f.querySelectorAll('fieldset.qq')].filter((x) => x.offsetParent);
      return { n: f.querySelectorAll('fieldset.qq').length, vis: vis.length, legend: vis[0] && vis[0].querySelector('legend').textContent.trim(), prog: f.querySelector('.qs-prog-t').textContent, bar: f.querySelector('.qs-track i').style.width,
        type: vis[0] && (vis[0].querySelector('input.fo-in') ? 'short' : vis[0].querySelector('input[type=number]') ? 'num' : vis[0].querySelector('textarea') ? 'text' : vis[0].querySelector('input[type=checkbox]') ? 'many' : 'one'), req: !!(vis[0] && vis[0].dataset.req), err: !!document.querySelector('.qs-err'),
        submit: !f.querySelector('button[type=submit]').hidden, next: !f.querySelector('.qs-next').hidden, back: !f.querySelector('.qs-back').hidden }; });
    let s = await info(); r.total = s.n; await shot('q-step1');
    if (s.req) { await page.click('#pub .qs-next'); await page.waitForTimeout(200); r.reqBlocks = (await info()).err && (await info()).legend === s.legend; }
    for (let i = 0; i < s.n; i++) { s = await info(); r.steps.push(`${i + 1}:${s.vis}:${s.type}:${s.prog}:${s.bar}`);
      if (i === 3) await shot('q-step4');
      if (s.type === 'one') { await page.click('#pub fieldset.qs-cur .opts label:last-child'); await page.waitForTimeout(500); }
      else if (s.type === 'many') { await page.click('#pub fieldset.qs-cur .opts label:first-child'); await page.click('#pub .qs-next'); await page.waitForTimeout(250); }
      else if (s.type === 'short') { await page.fill('#pub fieldset.qs-cur input.fo-in', s.legend.includes('מייל') ? 'test@example.com' : s.legend.includes('פלאפון') ? '0501234567' : String(1000 + i)); await page.click('#pub .qs-next'); await page.waitForTimeout(250); }
      else if (s.type === 'num') { await page.fill('#pub fieldset.qs-cur input', String(100000 + i)); if (i === 2) { await page.press('#pub fieldset.qs-cur input', 'Enter'); } else await page.click('#pub .qs-next'); await page.waitForTimeout(250); }
      else { await page.fill('#pub fieldset.qs-cur textarea', 'בדיקה ' + i); if (i < s.n - 1) { await page.click('#pub .qs-next'); await page.waitForTimeout(250); } }
      if (i === s.n - 2) { const a = await info(); r.lastButtons = { submit: a.submit, next: a.next }; }
    }
    await page.click('#pub .qs-back'); await page.waitForTimeout(300); r.backKeeps = await page.evaluate(() => !!document.querySelector('#pub fieldset.qs-cur input:checked, #pub fieldset.qs-cur input[type=number]:not([value=""])'));
    await page.click('#pub .qs-next'); await page.waitForTimeout(500); await shot('q-last');
    await page.click('#pub #qForm button[type=submit]'); await page.waitForTimeout(2500); await shot('q-done');
    r.thanks = await page.evaluate(() => (document.querySelector('#pub .pub-card h2') || {}).textContent);
    await page.evaluate((id) => { location.hash = 'client-' + id; }, lead.id); await page.waitForTimeout(1500);
    r.card = await page.evaluate(() => { const c = [...document.querySelectorAll('.qm')].pop(); return c ? { all: c.querySelectorAll('.fo-a').length, secs: [...c.querySelectorAll('.fo-h')].map((x) => x.textContent) } : null; });
    await page.evaluate(() => { const c = [...document.querySelectorAll('.qm')].pop(); if (c) c.scrollIntoView(); }); await shot('q-card');
    r.notifs = await page.evaluate(() => [...document.querySelectorAll('#notifPop .np-i b')].slice(0, 3).map((x) => x.textContent));
    const q = DB.app_leads.get(lead.id).data.q; r.saved = q ? Object.keys(q.a).length : 0; r.sample = q && JSON.stringify(q.a).slice(0, 400);
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.NAVCLICK) {   // click the real sidebar item (Orel 2026-11-23: "לידים חדשים" in the right menu does nothing)
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await page.waitForTimeout(600);
    const r = {};
    if (process.env.NL_N) { const base = [...DB.app_leads.values()].filter((x) => x.data && x.data.name && x.id !== '__added'); const N = +process.env.NL_N;
      for (let i = 0; i < N; i++) { const b = base[i % base.length], id = 'FB-PX' + i, rec = i < 400, d = new Date(Date.now() - (i % 9) * 864e5 - i * 6e4).toISOString();
        DB.app_leads.set(id, { id, updated_at: rec ? d : '2025-01-01T00:00:00Z', data: { ...JSON.parse(JSON.stringify(b.data)), id, name: 'ליד ' + i, fb: { id: 'PX' + i, createdAt: rec ? d.slice(0, 19) + 'Z' : '2025-01-01T10:00:00Z', modifiedAt: rec ? d : '2025-02-01T10:00:00Z', srcName: ['פייסבוק', 'גוגל', 'אינסטגרם'][i % 3] }, _ord: 2000 + i } }); }
      await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(3000);
      await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await page.waitForTimeout(1500); }
    if (process.env.NL_IG) {   // the server-made Instagram card (0072): created = epoch ms (it made the screen throw)
      const ms = Date.now() - 5 * 6e4; DB.app_leads.set('IG-test.user', { id: 'IG-test.user', updated_at: new Date().toISOString(), data: { id: 'IG-test.user', name: '@test.user', phone: '', rep: null, coord: null, stage: 'new', source: 'ig', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: ms, touch: 0, notes: [], _ts: ms } });
      await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(2500);
      await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await page.waitForTimeout(800); }
    if (process.env.NL_RELOAD) { await page.evaluate(() => { location.hash = 'newleads'; }); await page.waitForTimeout(800); await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(2500);
      r.afterReload = { hash: await page.evaluate(() => location.hash), h1: await page.$eval('#view .head h1', (x) => x.textContent).catch(() => 'none'), view: (await page.$eval('#view', (x) => x.innerText).catch(() => '')).slice(0, 200), rows: await page.$$eval('#view tbody tr', (x) => x.length) };
      if (shots) await page.screenshot({ path: `${OUT}/nl-reload.png` }); }
    r.items = await page.$$eval('#nav *', (x) => x.filter((e) => /^\s*לידים חדשים\s*$/.test(e.textContent) && e.children.length === 0).map((e) => e.tagName + '.' + e.className + ' parent=' + (e.closest('[data-go],a,button') || {}).outerHTML?.slice(0, 200)));
    const el = await page.$('#nav [data-go="newleads"]') || await page.$('#nav >> text=לידים חדשים');
    r.found = !!el; if (el) { r.box = await el.boundingBox(); const t0 = Date.now(); try { await el.click({ timeout: 4000 }); await page.waitForFunction(() => /לידים חדשים/.test((document.querySelector('#view .head h1') || {}).textContent || ''), null, { timeout: 30000 }); r.ms = Date.now() - t0; } catch (e) { r.clickErr = String(e.message).slice(0, 600); } }
    await page.waitForTimeout(1200); r.hash = await page.evaluate(() => location.hash); r.ig = await page.$eval('#view tr[data-client="IG-test.user"]', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 120)).catch(() => 'none'); r.h1 = await page.$eval('#view .head h1', (x) => x.textContent).catch(() => 'none');
    if (shots) await page.screenshot({ path: `${OUT}/navclick.png` });
    console.log('NAVCLICK ' + JSON.stringify(r) + ' ERR ' + errors.join(' | ').slice(0, 1500)); return { who, views: [], errors };
  }
  if (process.env.NEWLEADS) {   // "לידים חדשים": leads from 15/11 on, newest first, and a lead that arrives after login
    const r = {}, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
    const vis = [...DB.app_leads.values()].filter((x) => x.data && x.data.name && x.id !== '__added');
    vis.forEach((x, i) => { x.data.fb = Object.assign({}, x.data.fb, { createdAt: i === 0 ? '2026-11-14T23:59:00Z' : i === 1 ? '2026-11-15T00:01:00Z' : i === 2 ? today + 'T09:15:00Z' : '2026-10-01T10:00:00Z' }); });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800);
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'newleads'; }); await page.waitForTimeout(1500);
    const rows = () => page.$$eval('#view tbody tr[data-client]', (t) => t.map((x) => x.dataset.client));
    r.inMenu = await page.evaluate(() => !!document.querySelector('#nav [data-go="newleads"], #nav [href="#newleads"], #nav [data-v="newleads"]') || /לידים חדשים/.test(document.querySelector('#nav').innerText));
    r.first = await rows(); r.want = [vis[2].id, vis[1].id];
    r.kpis = await page.$$eval('#view .card.kpi .val', (v) => v.map((x) => x.textContent));
    const p0 = PATCHES.n;
    DB.app_leads.set('FB-NEWLEAD', { id: 'FB-NEWLEAD', updated_at: new Date().toISOString(), data: { id: 'FB-NEWLEAD', name: 'ליד שנכנס עכשיו', phone: '050-0000000', rep: 'dana', coord: 'shiran', stage: 'new', source: 'fb', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: 0, touch: 0, notes: [], _ts: Date.now(), fb: { id: 'NEWLEAD', createdAt: today + 'T10:30:00Z', srcName: 'פייסבוק' } } });
    await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(16000);
    await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(2500);
    r.after = await rows(); r.writes = PATCHES.n - p0;
    await page.evaluate(() => document.querySelector('#view tr[data-client="FB-NEWLEAD"]').click()); await page.waitForTimeout(900);
    r.cardOpened = await page.evaluate(() => location.hash);
    r.ok = JSON.stringify(r.first) === JSON.stringify(r.want) && r.after[0] === 'FB-NEWLEAD' && r.after.length === 3 && r.writes === 0 && r.kpis[0] === '2' && r.kpis[1] === '1' && r.cardOpened === '#client-FB-NEWLEAD';
    // 2026-11-19: "לפי עדכון אחרון" = Fireberry's "עודכן בתאריך" order, and a lead already on screen that the sync changed is refreshed
    await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(600);
    const old = DB.app_leads.get(vis[3].id);
    DB.app_leads.set(vis[3].id, { ...old, updated_at: new Date().toISOString(), data: { ...old.data, name: 'ליד ישן שעודכן היום', fb: { ...old.data.fb, modifiedAt: today + 'T23:58:00Z' } } });
    await page.click('#nlmU'); await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(16000);
    await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(2500);
    r.upd = await page.evaluate(() => { const t = document.querySelector('#view tbody tr[data-client]'); return t && { id: t.dataset.client, txt: t.innerText.replace(/\s+/g, ' ').slice(0, 120), th: [...document.querySelectorAll('#view thead th')].map((x) => x.textContent).slice(0, 3).join('|') }; });
    r.updWrites = PATCHES.n - p0;
    r.ok = r.ok && r.upd && r.upd.id === vis[3].id && /ליד ישן שעודכן היום/.test(r.upd.txt) && /23:58/.test(r.upd.txt) && r.upd.th === 'עודכן|נוצר|לקוח' && r.updWrites === 0;
    if (shots) await page.screenshot({ path: `${OUT}/newleads-updated.png` });
    await page.click('#nlmC'); await page.waitForTimeout(400);
    // a failing check must not loop (2026-11-18: endless fetch + redraw made the screen flicker and unusable)
    await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(500);
    global.FRESH_FAIL = { n: 0 }; await page.waitForTimeout(15500);
    await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(6000);
    r.failCalls = global.FRESH_FAIL.n; r.failChip = await page.evaluate(() => !!document.querySelector('#view .chip.late')); global.FRESH_FAIL = null;
    r.ok = r.ok && r.failCalls >= 1 && r.failCalls <= 2 && r.failChip;
    // 2026-11-22 (Orel: "הליד הזה לא נכנס"): an old Fireberry account that filled a form again today (inqAt, 0067) shows today, marked
    DB.app_leads.set('FB-RET', { id: 'FB-RET', updated_at: new Date().toISOString(), data: { id: 'FB-RET', name: 'לקוח שחזר', phone: '052-3329219', rep: null, coord: 'shiran', stage: 'new', source: 'web', _ord: 2, next: { d: 0, type: 'call', text: '' }, created: 806, touch: 0, notes: [], _ts: Date.now(), inqAt: today + 'T11:00:00.000Z', fb: { id: 'RET', status: '6', createdAt: '2024-09-01T10:53:40.000Z', srcName: 'גוגל' } } });
    await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(16000);
    await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(2500);
    r.ret = await page.evaluate(() => { const t = document.querySelector('#view tr[data-client="FB-RET"]'); let p = t && t.previousElementSibling; while (p && !p.classList.contains('nl-day')) p = p.previousElementSibling;
      return t && { txt: t.innerText.replace(/\s+/g, ' ').slice(0, 140), day: p && p.innerText }; });
    r.ok = r.ok && !!r.ret && /פנייה חוזרת · מ-1\/9\/2024/.test(r.ret.txt) && /11:00/.test(r.ret.txt) && /היום/.test(r.ret.day || '');
    if (shots) { await page.evaluate(() => location.hash = 'newleads'); await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/newleads.png` }); }
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.DEALS) {   // closed deals list in the bell popup (deal-alert.js, 0043)
    const r = { who }; const box = () => page.evaluate(() => { const b = document.querySelector('#notifPop .deal-box'); return b ? b.innerText.replace(/\s+/g, ' ') : null; });
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector('#bellBtn').click()); await page.waitForTimeout(800);
    r.box = await box();
    if (who === 'orel') {
      if (shots) await page.locator('#notifPop').screenshot({ path: `${OUT}/deals-bell.png` });
      await page.click('[data-deal="invoiced"][data-id="1"]'); await page.waitForTimeout(800);
      r.marks = JSON.stringify(DEALF.marks); r.after = await box();
      r.popOpen = await page.evaluate(() => !document.querySelector('#notifPop').hidden);
      if (shots) await page.locator('#notifPop').screenshot({ path: `${OUT}/deals-bell-after.png` });
    }
    r.ok = who === 'orel' ? /עסקאות לחשבונית 2/.test(r.box || '') && /123456782/.test(r.box) && /חסרה בכרטיס/.test(r.box) && /6,808\.6/.test(r.box) && /28,320/.test(r.box)
                          && r.marks === '[{"p_id":1,"p_how":"invoiced"}]' && /עסקאות לחשבונית 1/.test(r.after || '') && /הופקה חשבונית ✓ החזרה/.test(r.after) && r.popOpen
                          : r.box === null;
    console.log('DEALS', JSON.stringify(r)); return { who, views: [], errors };
  }
  if (process.env.PUSH) {   // phone push (push.js + site/sw.js, 0039): switch in the bell popup, subscribe -> server, test, off, SW shows the push
    const r = { who }; const box = () => page.evaluate(() => { const b = document.querySelector('#notifPop .push-box'); return b ? b.innerText.replace(/\s+/g, ' ') : null; });
    r.swActive = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((x) => !!x.active), new Promise((ok) => setTimeout(() => ok(false), 5000))])).catch(() => 'no sw api');
    await page.waitForTimeout(2000);
    await page.evaluate(() => document.querySelector('#bellBtn').click()); await page.waitForTimeout(300);
    r.boxOff = await box(); console.log('PUSH box', r.swActive, r.boxOff);
    if (who === 'orel') {
      // headless Chromium has no push service: stand in for the browser's subscribe(), keep the call shape
      await page.evaluate(() => { PushManager.prototype.subscribe = function (o) { this._o = o; const s = { endpoint: 'https://web.push.apple.com/TEST123456789', toJSON: () => ({ endpoint: s.endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }), unsubscribe: () => Promise.resolve(true) };
        window.__keyLen = o && o.applicationServerKey && o.applicationServerKey.length; return Promise.resolve(s); }; });
      await page.click('[data-push="on"]'); await page.waitForTimeout(800);
      r.keyLen = await page.evaluate(() => window.__keyLen); r.subs = PUSHS.subs.length; r.subEndpoint = PUSHS.subs[0] && PUSHS.subs[0].p_endpoint; r.testsAfterOn = PUSHS.tests; r.boxOn = await box();
      if (shots) await page.screenshot({ path: `${OUT}/push-on.png` });
      await page.click('[data-push="test"]'); await page.waitForTimeout(500); r.testsAfterTest = PUSHS.tests;
      await page.click('[data-push="off"]'); await page.waitForTimeout(500); r.unsub = PUSHS.unsub; r.boxAfterOff = await box();
      // the service worker turns a push into a phone notification (CDP delivers a push like Apple/Google would)
      const cdp = await page.context().newCDPSession(page); let regId = null;
      cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { for (const x of e.registrations) if (!x.isDeleted) regId = x.registrationId; });
      await cdp.send('ServiceWorker.enable'); await page.waitForTimeout(500);
      if (regId) await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:8799', registrationId: regId, data: JSON.stringify({ title: '🆕 ליד חדש: דני לוי', body: 'מקור: פייסבוק', url: '/#client-FB-1', tag: 'lead-FB-1' }) });
      await page.waitForTimeout(1200);
      r.shown = await page.evaluate(() => navigator.serviceWorker.ready.then((g) => g.getNotifications()).then((n) => n.map((x) => x.title + ' | ' + x.body + ' | ' + (x.data && x.data.url))));
    }
    r.ok = who === 'orel' ? r.swActive === true && /הפעלה/.test(r.boxOff || '') && r.keyLen === 65 && r.subs === 1 && r.testsAfterOn === 1 && /פועלות/.test(r.boxOn || '') && r.testsAfterTest === 2 && r.unsub === 1 && /הפעלה/.test(r.boxAfterOff || '') && (r.shown || []).some((x) => x.includes('דני לוי') && x.includes('/#client-FB-1'))
                          : r.boxOff === null;
    console.log('PUSH', JSON.stringify(r)); return { who, views: [], errors };
  }
  if (process.env.WA) {   // WhatsApp tab (wa-tab.js): messages from Bulldog in the client card
    const ids = [...DB.app_leads.values()].filter((x) => visible(x.data) && x.id !== '__added').map((x) => x.id), A = ids[ids.length - 1], ago = (m) => new Date(Date.now() - m * 6e4).toISOString();
    LEADWA[A] = [{ at: ago(1500), dir: 'in', body: 'היי, ראיתי את הפרסום שלכם. אפשר פרטים?', kind: 'text' }, { at: ago(1490), dir: 'out', body: 'בשמחה! מתי נוח לדבר?', agent: 'תמרה', status: 'read', line: '972501112233', lineName: 'המספר המשותף' },
      { at: ago(30), dir: 'in', body: 'מחר ב-10 מתאים', kind: 'text' }, { at: ago(29), dir: 'in', body: '', kind: 'document', media: 'https://example.com/x.pdf' }];
    await page.evaluate((id) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'client-' + id; }, A); await page.waitForTimeout(1200);
    await page.click('[data-x="ctab"][data-t="wa"]'); await page.waitForTimeout(1200);
    await page.fill('#waTxt', 'שלום'); const href = await page.getAttribute('#waGo', 'href');
    const n = await page.evaluate(() => document.querySelectorAll('.wa-m').length);
    await page.click('#waSend'); await page.waitForTimeout(1500);
    const sent = await page.evaluate(() => ({ n: document.querySelectorAll('.wa-m').length, last: (document.querySelector('.wa-m.out:last-of-type .wa-b') || {}).textContent, txt: document.getElementById('waTxt').value, note: (document.getElementById('waNote') || {}).textContent }));
    global.WA_ALERT = { item: { id: 'AL1', ts: new Date().toISOString(), at: new Date().toISOString(), body: 'מעולה, תודה!', kind: 'text', name: 'לקוח בדיקה', lead: A } };
    await page.waitForTimeout(6500);
    const alert = await page.evaluate(() => ({ toast: (document.getElementById('toast') || {}).textContent, bell: (document.querySelector('#bellBtn .dot') || {}).style ? document.querySelector('#bellBtn .dot').style.display : 'nodot' }));
    let alertNew = null;
    if (who === 'orel') {   // manager: sees every incoming message and the new-leads screen
    // 0037: a new number writes -> the WA lead exists on the server, the alert says "ליד חדש" and the lead is pulled in at once
    DB.app_leads.set('WA-547770001', { id: 'WA-547770001', updated_at: new Date().toISOString(), data: { id: 'WA-547770001', name: 'דני מווטסאפ', phone: '0547770001', rep: null, coord: 'shiran', stage: 'new', source: 'wa', _ord: 1, next: { d: 0, type: 'call', text: 'ליד חדש מווטסאפ: לחזור אליו עכשיו' }, created: 0, touch: 0, notes: [], _ts: Date.now(), wa: { firstAt: new Date().toISOString() } } });
    global.WA_ALERT = { item: { id: 'AL2', ts: new Date().toISOString(), at: new Date().toISOString(), body: 'מתעניין בהשקעה', kind: 'text', name: 'דני מווטסאפ', lead: 'WA-547770001', why: 'all', isNew: true } };
    await page.waitForTimeout(6500);
    const toastNew = await page.evaluate(() => (document.getElementById('toast') || {}).textContent);
    await page.evaluate(() => { location.hash = 'newleads'; }); await page.waitForTimeout(1200);
    alertNew = { toast: toastNew, inNewLeads: await page.evaluate(() => !!document.querySelector('tr[data-client="WA-547770001"]')) };
    await page.evaluate(() => { location.hash = 'client-' + 'WA-547770001'; }); await page.waitForTimeout(300);
    }
    global.WA_ALERT = null;
    // "פתיחת שיחה" (Orel 2026-11-23): only when the client has not written in 24h; sends {opener:true}, no text
    if (ids.length > 1) {
    const openWhenOpen = await page.evaluate((id) => { location.hash = 'client-' + id; return 0; }, A).then(() => page.waitForTimeout(800)).then(() => page.evaluate(() => !!document.getElementById('waOpen')));
    const B = ids[ids.length - 2]; LEADWA[B] = [{ at: ago(3000), dir: 'in', body: 'תחזרו אליי', kind: 'text' }];
    await page.evaluate((id) => { location.hash = 'client-' + id; }, B); await page.waitForTimeout(1000);
    if (!(await page.$('#waTxt'))) { await page.click('[data-x="ctab"][data-t="wa"]'); await page.waitForTimeout(1200); }
    const callsBefore = global.WA_OPENER || 0;
    const opBefore = await page.evaluate(() => ({ btn: !!document.getElementById('waOpen'), hiBtn: !!document.getElementById('waHi'), prev: (document.querySelector('.wa-open-prev') || {}).textContent }));
    await page.evaluate(() => { const e = document.querySelector('.wa-open'); if (e) e.scrollIntoView({ block: 'center' }); });
    await page.screenshot({ path: OUT + '/wa-open-' + who + '.png', fullPage: false });
    if (opBefore.btn) { await page.click('#waOpen'); await page.waitForTimeout(1500); }
    const opener = { whenOpen: openWhenOpen, ...opBefore, calls: (global.WA_OPENER || 0) - callsBefore, wait: await page.evaluate(() => (document.querySelector('.wa-open-wait') || {}).textContent || ''), n: (LEADWA[B] || []).length };
    console.log('WA', JSON.stringify({ msgs: n, href, sent, alert, alertNew, opener }));
    console.log('WAOPEN:' + (opener.whenOpen === false && opener.btn && opener.hiBtn && opener.calls === 1 && opener.n === 2 && /מחכים/.test(opener.wait) ? 'OK' : 'FAIL'));
    } else console.log('WA', JSON.stringify({ msgs: n, href, sent, alert, alertNew }));
    await page.screenshot({ path: OUT + '/wa-' + who + '.png', fullPage: false });
    await page.click('[data-x="ctab"][data-t="overview"]'); await page.evaluate(() => { location.hash = 'home'; cLast = null; }); await page.waitForTimeout(600);
  }
  if (process.env.REVIVE && process.env.RVT && who === 'orel' && ((global.RVT_RUNS = (global.RVT_RUNS || 0) + 1) === 2)) {   // edit the blast text (0055)
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'reactivate'; }); await page.waitForTimeout(1500);
    await page.click('#rvtEdit'); await page.waitForTimeout(400);
    const v0 = await page.inputValue('#rvtTxt');
    await page.fill('#rvtTxt', 'היי {first}, כאן {rep} מ-My Side. נוסח ערוך.\nמתאים לך שיחה קצרה השבוע?\n(להסרה אפשר לענות "הסר")'); await page.waitForTimeout(300);
    const prev = await page.evaluate(() => (document.getElementById('rvtPrev') || {}).textContent || '');
    if (shots) await page.screenshot({ path: `${OUT}/rvt-edit.png`, fullPage: true });
    await page.click('#rvtSub'); await page.waitForTimeout(1200);
    const after = await page.evaluate(() => ({ pending: !!document.querySelector('.rv-tpl .chip.warm'), editDisabled: !!(document.getElementById('rvtEdit') || {}).disabled, msg: (document.querySelector('.rv-tpl .chip.ok') || {}).textContent || '' }));
    if (shots) await page.screenshot({ path: `${OUT}/rvt-pending.png`, fullPage: true });
    console.log('RVT', JSON.stringify({ v0: v0.slice(0, 20), prev: prev.slice(0, 40), after }));
  }
  if (process.env.LAG && (who === 'orel' || who === 'tamara')) {   // 0149 WhatsApp agent: automations tab (managers) + the draft in the WA tab
    const r = {}; let L;
    const vis = [...DB.app_leads.values()].filter((x) => visible(x.data) && x.id !== '__added').map((x) => x.id), A = vis[vis.length - 1];
    global.LAG_LEAD = { [A]: { id: 9, at: new Date().toISOString(), st: 'draft', mode: 'draft', reply: 'היי! מה המטרה שלך בהשקעה?', summary: 'ליד חדש מהפרסומת', handoff: false, human: false, answers: { goal: 'דירה ראשונה' } } };
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
    if (who === 'orel') {
      await page.evaluate(() => { location.hash = 'automations'; }); await page.waitForTimeout(1500);
      await page.click('[data-aw="tab"][data-t="agent"]'); await page.waitForTimeout(1200); L = global.LAGF;
      r.tab = await page.evaluate(() => ({ top: !!document.querySelector('.lag-top'), faq: document.querySelectorAll('.lag-f').length, runs: document.querySelectorAll('.lag-run').length, out: (document.querySelector('.lag-run .lag-out') || {}).textContent || '', noLink: !/קישור לקביעת/.test(document.querySelector('.lag-top').textContent) }));
      if (shots) await page.screenshot({ path: `${OUT}/lag-tab.png`, fullPage: true });
      page.once('dialog', (d) => d.accept());
      await page.click('[data-lag="mode"][data-m="draft"]'); await page.waitForTimeout(1500);
      r.mode = L.mode;
      await page.click('[data-lag="fok"][data-id="1"]'); await page.waitForTimeout(1200);
      r.approved = L.faq[0].ok;
      r.liveBtn = await page.evaluate(() => !!document.querySelector('[data-lag="mode"][data-m="live"]'));
    }
    await page.evaluate((id) => { location.hash = 'client-' + id; }, A); await page.waitForTimeout(1000);
    if (!(await page.$('#waTxt'))) { await page.click('[data-x="ctab"][data-t="wa"]'); await page.waitForTimeout(1500); }
    await page.waitForTimeout(800);
    r.box = await page.evaluate(() => (document.querySelector('.lag-box') || {}).textContent || '');
    if (await page.$('[data-lag="copy"]')) { await page.click('[data-lag="copy"]'); await page.waitForTimeout(300); }
    r.copied = await page.evaluate(() => (document.getElementById('waTxt') || {}).value || '');
    if (shots) await page.screenshot({ path: `${OUT}/lag-wa-${who}.png`, fullPage: false });
    const ok = /טיוטה של הסוכן/.test(r.box) && r.copied === 'היי! מה המטרה שלך בהשקעה?' && (who !== 'orel' || (r.tab.top && r.tab.faq === 2 && r.tab.runs === 1 && r.tab.noLink && r.mode === 'draft' && r.approved === true && r.liveBtn === false));
    console.log('LAG', JSON.stringify(r)); console.log('LAG:' + (ok ? 'OK' : 'FAIL'));
    await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(500);
  }
  if (process.env.AW && who === 'orel') {   // client automations screen (auto-wa.js, 0036)
    global.AWS = { mode: 'off', on: {} };
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'automations'; }); await page.waitForTimeout(1500);
    const r0 = await page.evaluate(() => ({ h1: (document.querySelector('.head h1') || {}).textContent, mode: (document.querySelector('.aw-mode h3') || {}).textContent, flows: document.querySelectorAll('.aw-flow').length, waves: document.querySelectorAll('.aw-wave').length, demo: !!document.querySelector('.aw-demo') }));
    if (shots) await page.screenshot({ path: `${OUT}/aw-off.png`, fullPage: true });
    await page.click('[data-aw="mode"][data-m="shadow"]'); await page.waitForTimeout(1200);
    await page.click('[data-aw="flow"][data-f="newlead"]'); await page.waitForTimeout(1200);
    const r1 = await page.evaluate(() => ({ mode: (document.querySelector('.aw-mode h3') || {}).textContent, on: document.querySelectorAll('.aw-flow.on').length }));
    if (shots) await page.screenshot({ path: `${OUT}/aw-shadow.png`, fullPage: true });
    await page.click('[data-aw="edit"][data-f="noans"]'); await page.waitForTimeout(500);
    const ed = await page.evaluate(() => document.querySelectorAll('.aw-step.edit textarea').length);
    const tplIn = await page.evaluate(() => document.querySelectorAll('[data-aw-t]').length);
    await page.fill('[data-aw-t="1"]', 'MySide_NoAns_1'); await page.click('[data-aw="save"][data-f="noans"]'); await page.waitForTimeout(800);
    const tplSaved = global.AWT || null;
    const tplUi = await page.evaluate(() => ({ banner: !!document.querySelector('.aw-24h'), noTpl: (document.querySelector('.aw-24h .sup-due-late') || {}).textContent || '', ok: document.querySelectorAll('.aw-step .chip.ok').length, warn: document.querySelectorAll('.aw-step .chip.warm').length }));
    await page.click('[data-aw="tab"][data-t="done"]'); await page.waitForTimeout(500);
    const done = await page.evaluate(() => document.querySelectorAll('.aw-done').length);
    if (shots) await page.screenshot({ path: `${OUT}/aw-done.png`, fullPage: false });
    await page.click('[data-aw="tab"][data-t="vars"]'); await page.waitForTimeout(500);
    const vars = await page.evaluate(() => document.querySelectorAll('[data-aw-v]').length);
    page.once('dialog', (d) => d.accept());
    await page.click('[data-aw="mode"][data-m="live"]'); await page.waitForTimeout(1200);
    const live = await page.evaluate(() => (document.querySelector('.aw-mode h3') || {}).textContent);
    await page.click('[data-aw="tab"][data-t="flows"]');
    console.log('AW', JSON.stringify({ r0, r1, ed, tplIn, tplSaved, tplUi, done, vars, live, mode: global.AWS.mode }));
    await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(500);
    // צד הלקוח: every message in journey order (client-journey.js)
    global.AWS.mode = 'shadow';
    await page.evaluate(() => { location.hash = 'clientview'; }); await page.waitForTimeout(1500);
    const cj = await page.evaluate(() => ({ h1: (document.querySelector('.head h1') || {}).textContent, stages: document.querySelectorAll('.cj-stage').length,
      msgs: document.querySelectorAll('.cj-msg').length, our: document.querySelectorAll('.cj-msg.cj-our').length, fb: document.querySelectorAll('.cj-msg.cj-fb').length,
      camp: document.querySelectorAll('.cj-msg.cj-camp').length, phones: document.querySelectorAll('.cj-phone').length, team: document.querySelectorAll('.cj-team').length,
      shadow: [...document.querySelectorAll('.cj-msg .chip')].filter((c) => c.textContent.includes('צל')).length,
      raw: [...document.querySelectorAll('.cj-bub')].filter((b) => /\{\{?\w+\}\}?/.test(b.textContent)).length,
      live: (document.querySelector('.cj-top .sub') || {}).textContent.includes('נקראים עכשיו') }));
    if (shots) await page.screenshot({ path: `${OUT}/cj-all.png`, fullPage: true });
    await page.click('[data-cj="f"][data-v="fb"]'); await page.waitForTimeout(400);
    cj.fbOnly = await page.evaluate(() => ({ our: document.querySelectorAll('.cj-msg.cj-our').length, fb: document.querySelectorAll('.cj-msg.cj-fb').length }));
    await page.click('[data-cj="f"][data-v="all"]'); await page.waitForTimeout(300);
    console.log('CJ', JSON.stringify(cj));
    await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(500);
  }
  if (process.env.MC) {   // "הגיע?" an hour after a meeting (meet-check.js, 0040)
    const r = {}, ids = [...DB.app_leads.values()].filter((x) => visible(x.data) && x.id !== '__added').map((x) => x.id), A = ids[0], B = ids[1];
    for (const id of [A, B]) Object.assign(DB.app_leads.get(id).data, { stage: 'meeting', ss: undefined, ssAt: undefined, mst: 'set' });
    const ago = (m) => new Date(Date.now() - m * 6e4).toISOString();
    MCF.items = [{ id: 'm-a', lead: A, start: ago(75), type: '301', seller: 'dana', coord: 'shiran', name: DB.app_leads.get(A).data.name, mine: true },
                 { id: 'm-b', lead: B, start: ago(140), type: '307', seller: 'yossi', coord: null, name: DB.app_leads.get(B).data.name, mine: false }];
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); window.__mc.tick(true); }); await page.waitForTimeout(1200);
    r.pill = await page.evaluate(() => (document.getElementById('mcBox') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/mc-pill.png` });
    await page.click('#mcBox [data-mcopen]'); await page.waitForTimeout(300);
    r.box = await page.evaluate(() => (document.getElementById('mcBox') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/mc-box.png` });
    await page.click('#mcBox [data-mcans="noshow"]'); await page.waitForTimeout(1500);
    r.marks1 = JSON.stringify(MCF.marks); const dA = DB.app_leads.get(A).data; r.A = [dA.ss, (dA.next || {}).text, (dA.notes || []).slice(-1)[0].x];
    r.box2 = await page.evaluate(() => (document.getElementById('mcBox') || {}).innerText);
    await page.click('#bellBtn'); await page.waitForTimeout(500);
    r.bell = await page.evaluate(() => (document.querySelector('#notifPop .mc-bell') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/mc-bell.png` });
    await page.click('#notifPop .mc-bell [data-mcans="came"]'); await page.waitForTimeout(1500);
    const dB = DB.app_leads.get(B).data; r.B = [dB.ss, (dB.notes || []).slice(-1)[0].x];
    r.boxGone = await page.evaluate(() => !document.getElementById('mcBox'));
    r.notifs = await page.evaluate(() => window.__mc.notifs().map((x) => x.text).join(' | '));
    await page.evaluate(() => { const p = document.getElementById('notifPop'); if (p) p.hidden = true; });
    // "הגיע, פולואפ" (Orel 2026-11-24): took place -> status פולואפ · אחרי פגישה, server keeps 'came'
    const C = ids[2]; Object.assign(DB.app_leads.get(C).data, { stage: 'meeting', ss: undefined, ssAt: undefined, mst: 'set' });
    MCF.items = [{ id: 'm-c', lead: C, start: ago(70), type: '301', seller: 'dana', coord: 'shiran', name: DB.app_leads.get(C).data.name, mine: true }];
    await page.evaluate(() => window.__mc.tick(true)); await page.waitForTimeout(1200);
    await page.evaluate(() => window.__mc.open()); await page.waitForTimeout(300);
    r.boxC = await page.evaluate(() => (document.getElementById('mcBox') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/mc-fup.png` });
    await page.click('#mcBox [data-mcans="fup"]'); await page.waitForTimeout(1500);
    const dC = DB.app_leads.get(C).data; r.C = [dC.ss, dC.attended, (dC.next || {}).text, (dC.notes || []).slice(-1)[0].x]; r.marksC = JSON.stringify(MCF.marks.slice(-1));
    console.log('MC', JSON.stringify(r, null, 1));
  }
  if (process.env.RS) {   // client asked on WhatsApp to postpone (resched.js, 0073)
    const r = {}, ids = [...DB.app_leads.values()].filter((x) => visible(x.data) && x.id !== '__added').map((x) => x.id), A = ids[0], B = ids[1];
    const fwd = (m) => new Date(Date.now() + m * 6e4).toISOString();
    RSF.items = [{ id: 11, lead: A, name: DB.app_leads.get(A).data.name, start: fwd(26 * 60), seller: 'dana', coord: 'shiran', intent: 'move', body: 'היי / אצטרך לדחות את הפגישה', n: 2, at: fwd(-5), last: fwd(-5), mine: true },
                 { id: 12, lead: B, name: DB.app_leads.get(B).data.name, start: fwd(3 * 24 * 60), seller: 'yossi', coord: null, intent: 'cancel', body: 'אני רוצה לבטל', n: 1, at: fwd(-30), last: fwd(-30), mine: false }];
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); window.__rs.tick(true); }); await page.waitForTimeout(1200);
    r.box = await page.evaluate(() => (document.getElementById('rsBox') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/rs-box.png` });
    await page.click('#rsBox [data-rsans="moved"]'); await page.waitForTimeout(1500);
    r.marks1 = JSON.stringify(RSF.marks); r.A = (DB.app_leads.get(A).data.notes || []).slice(-1)[0].x;
    r.box2 = await page.evaluate(() => (document.getElementById('rsBox') || {}).innerText);
    await page.click('#bellBtn'); await page.waitForTimeout(500);
    r.bell = await page.evaluate(() => (document.querySelector('#notifPop .rs-bell') || {}).innerText);
    if (shots) await page.screenshot({ path: `${OUT}/rs-bell.png` });
    await page.click('#notifPop .rs-bell [data-rsans="cancel"]'); await page.waitForTimeout(1500);
    const dB = DB.app_leads.get(B).data; r.B = [(dB.next || {}).text, (dB.notes || []).slice(-1)[0].x]; r.Bmeet = dB.meet === undefined ? 'undef' : JSON.stringify(dB.meet); r.Bmst = dB.mst; r.toast = await page.$eval('#toast', (x) => x.textContent).catch(() => '');
    r.boxGone = await page.evaluate(() => !document.getElementById('rsBox'));
    r.notifs = await page.evaluate(() => window.__rs.notifs().map((x) => x.text).join(' | '));
    await page.evaluate(() => { const p = document.getElementById('notifPop'); if (p) p.hidden = true; });
    console.log('RS', JSON.stringify(r, null, 1));
  }
  if (process.env.SS) {   // smart statuses (smart-status.js)
    const r = {}, ago = (m) => new Date(Date.now() - m * 6e4).toISOString();
    const go = async (id) => { await page.evaluate((id) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; setTimeout(() => { location.hash = 'client-' + id; }, 200); }, id); await page.waitForTimeout(1500); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); };
    const st = () => page.evaluate(() => (document.querySelector('.ss-dd > summary b') || {}).textContent);
    const nx = () => page.evaluate(() => (document.querySelector('.cc-next b') || {}).textContent);
    const saved = (id) => { const d = DB.app_leads.get(id).data; return [d.ss, d.ssWhy || '', (d.notes || []).filter((n) => /^סטטוס: /.test(n.x || '')).length]; };
    const ids = [...DB.app_leads.values()].filter((x) => visible(x.data) && x.id !== '__added').map((x) => x.id);
    const A = ids[0], B = ids[1], C = ids[2];
    for (const id of [A, B, C]) Object.assign(DB.app_leads.get(id).data, { stage: 'new', ss: undefined, ssAt: undefined, meet: null, mst: null });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(800);
    // 1. unanswered call -> אין מענה (automatic), with the attempts count
    // short ring (under 20 s) does nothing
    LEADCALLS[A] = [{ at: ago(5), dir: 'out', ans: false, sec: 0, ring: 8, who: 'shiran' }];
    await go(A); r.shortRingIgnored = await st();
    await page.reload(); await page.waitForSelector('#app:not([hidden])');
    LEADCALLS[A] = [{ at: ago(4), dir: 'out', ans: false, sec: 0, ring: 25, who: 'shiran' }, { at: ago(5), dir: 'out', ans: false, sec: 0, ring: 8, who: 'shiran' }, { at: ago(60), dir: 'out', ans: false, sec: 0, ring: 31, who: 'shiran' }];
    await go(A); r.autoNoAns = await st(); r.autoNoAnsNext = await nx(); await page.waitForTimeout(500); r.autoNoAnsSaved = saved(A);
    r.callBox = await page.evaluate(() => (document.querySelector('.vc small') || {}).textContent);
    if (shots) await page.screenshot({ path: `${OUT}/ss-auto-noans.png` });
    // 2. answered call later -> נוצר קשר (after the 60 s cache: reload)
    LEADCALLS[A] = [{ at: ago(-0.2), dir: 'out', ans: true, sec: 95, who: 'shiran' }].concat(LEADCALLS[A]);
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(A); r.autoContact = await st(); r.autoContactNext = await nx();
    // 3. by hand: open the list, pick נכנס לליווי
    await page.click('.ss-dd > summary'); await page.waitForTimeout(300); if (shots) await page.screenshot({ path: `${OUT}/ss-list.png` });
    r.listItems = await page.$$eval('.ss-pop .ss-o', (b) => b.map((x) => x.textContent.replace(/[✓▾]/g, '').trim()).join(' / '));
    await page.click('.ss-pop [data-ccss="supp"]'); await page.waitForTimeout(500); r.manual = await st(); r.manualNext = await nx();
    // 4. close with a reason
    await page.click('.ss-dd > summary'); await page.waitForTimeout(200); await page.click('.ss-close summary'); await page.waitForTimeout(200);
    if (shots) await page.screenshot({ path: `${OUT}/ss-reasons.png` });
    await page.click('.ss-rs [data-r="לא רלוונטי: בחר בחברה אחרת"]'); await page.waitForTimeout(600); r.closed = await st(); r.closedSaved = saved(A); r.closedDone = DB.app_leads.get(A).data.done;
    // 5. תיאם פגישת ייעוץ without a meeting opens the calendar
    await go(B); await page.click('.ss-dd > summary'); await page.click('.ss-pop [data-ccss="booked"]'); await page.waitForTimeout(500);
    r.bookOpensCal = await page.evaluate(() => /קביעת פגישה ·/.test(document.querySelector('#view').innerText)); r.bookStatusUnchanged = await st();
    // 6. "הגיע?" after the meeting time
    const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    Object.assign(DB.app_leads.get(C).data, { ss: 'booked', ssAt: ago(3000), meet: { date: y, time: '10:00', type: 'office' } });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(C);
    r.ask = await page.evaluate(() => !!document.querySelector('.ss-ask')); if (shots) await page.screenshot({ path: `${OUT}/ss-ask.png` });
    await page.click('[data-ccmeet="no"]'); await page.waitForTimeout(600); r.noShow = await st(); r.noShowNext = await nx(); r.askGone = await page.evaluate(() => !document.querySelector('.ss-ask'));
    r.overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    // 6b. came to the meeting and signed -> נכנס לליווי; came, did not sign -> פולואפ · אחרי פגישה
    Object.assign(DB.app_leads.get(B).data, { ss: 'booked', ssAt: ago(3000), ssFb: undefined, meet: { date: y, time: '10:00', type: 'office' } });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(B); await page.click('[data-ccmeet="fu"]'); await page.waitForTimeout(600); r.cameFollow = await st();
    Object.assign(DB.app_leads.get(B).data, { ss: 'booked', ssAt: ago(3000), ssFb: undefined, attended: undefined, meet: { date: y, time: '10:00', type: 'office' } });
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(B); await page.click('[data-ccmeet="fup"]'); await page.waitForTimeout(600); r.cameFup = [await st(), (DB.app_leads.get(B).data.next || {}).text, DB.app_leads.get(B).data.attended];
    // 6c. the clients list: one status chip per client, pills by the 8 statuses
    await page.evaluate(() => { location.hash = 'leads'; }); await page.waitForTimeout(900);
    r.listHead = await page.$$eval('#view thead th', (t) => t.map((x) => x.textContent.trim()).filter(Boolean).join('/'));
    r.listChips = await page.evaluate((ids) => ids.map((id) => { const tr = document.querySelector(`#view tr[data-lead="${id}"]`); return tr ? tr.querySelector('.ss-chip').textContent : null; }), [A, B, C]);
    r.pills = await page.$$eval('#view .pills button', (b) => b.map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    if (shots) await page.screenshot({ path: `${OUT}/ss-leads.png` });
    // 7. latest change wins: Fireberry unchanged keeps ours; Fireberry moved after our status -> the card follows Fireberry
    await page.waitForTimeout(400); await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(A); r.fbSameKeepsOurs = await st();
    { const d = DB.app_leads.get(C).data; r.ssFbStored = d.ssFb != null; d.fb = Object.assign({}, d.fb, { status: 'FB-WON-TEST' }); d.stage = 'won'; }
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await go(C); r.fbMovedWins = await st(); await page.waitForTimeout(500);
    { const d = DB.app_leads.get(C).data; r.fbMovedSaved = [d.ss, (d.notes || []).slice(-1)[0].x]; }
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.FBK && process.env.FBK === who) {   // booking card (book-fb.js, 0068): 3 steps, free slots only, sent to fb-book; a taken slot shows why
    const id = 'FB-0F6B1C2E-1111-4222-8333-44445555FBK1';
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
    await page.waitForTimeout(1500); await page.evaluate((x) => { location.hash = 'client-' + x; }, id); await page.waitForTimeout(1500);
    const r = { btn0: await page.$('.cc-acts .fbk-a') != null }; await page.waitForTimeout(2500); const t0 = Date.now(); await page.click('.cc-acts .fbk-a');
    await page.waitForSelector('.fbk .fbk-days:not([hidden]) .fbk-s', { timeout: 120e3 }); r.openMs = Date.now() - t0;
    r.renderMs = await page.evaluate(() => { const t = performance.now(); document.querySelector('[data-x="fbkzoom"][data-z="0"]').click(); return Math.round(performance.now() - t); });
    console.log('FBK-TIMING', JSON.stringify({ openMs: r.openMs, renderMs: r.renderMs, leads: process.env.FBKN || 'sample' }));
    r.card = await page.$('.fbk') != null; r.loading = await page.$('.fbk-load') != null; await page.waitForTimeout(2500);
    r.types = await page.$$eval('.fbk [data-x="fbktype"]', (b) => b.map((x) => x.textContent + (x.classList.contains('on') ? '*' : '')).join('|'));
    r.who = await page.$$eval('.fbk .fbk-p', (b) => b.map((x) => x.textContent.replace(/\s+/g, ' ').trim() + (x.classList.contains('on') ? '*' : '')).join('|'));
    await page.waitForSelector('.fbk .fbk-days:not([hidden])'); r.today = await page.$$eval('.fbk .fbk-day:first-child .fbk-s', (b) => b.map((x) => x.textContent.trim()).join(','));
    r.btnOff = await page.$eval('.fbk-go', (b) => b.disabled);
    if (shots) await page.screenshot({ path: `${OUT}/fbk-card.png` });
    await page.waitForSelector('.fbk .fbk-s.best'); await page.click('.fbk .fbk-s.best'); await page.waitForTimeout(300); r.btn = await page.$eval('.fbk-go', (b) => b.textContent.trim() + (b.disabled ? ' (off)' : ''));
    r.ends = await page.$$eval('.fbk .fbk-ends .pill', (b) => b.map((x) => x.textContent + (x.classList.contains('on') ? '*' : '')).join(',')); await page.click('.fbk .fbk-ends .pill'); await page.waitForTimeout(200); r.btnEnd = await page.$eval('.fbk-go', (b) => b.textContent.trim());
    if (shots) await page.locator('.fbk').screenshot({ path: `${OUT}/fbk-picked.png` });
    global.FBK_FAIL = 1; await page.click('.fbk-go'); await page.waitForTimeout(800); r.failToast = await page.textContent('#toast'); r.cardAfterFail = await page.$('.fbk') != null; global.FBK_FAIL = 0;
    await page.click(process.env.FBKN ? '.fbk .fbk-s:not(.best)' : '.fbk .fbk-day:nth-child(2) .fbk-s'); await page.waitForTimeout(200);
    await page.click('[data-x="fbkzoom"][data-z="1"]'); await page.waitForTimeout(200);
    await page.click('.fbk-go'); await page.waitForTimeout(1200);
    r.sent = (global.FBKF || []).slice(-1)[0]; r.toast = await page.textContent('#toast'); r.cardGone = await page.$('.fbk') == null;
    await page.waitForTimeout(800); { const d = DB.app_leads.get(id).data; r.saved = d.meet && [d.meet.date, d.meet.time, d.meet.fbId, d.meet.with, d.meet.type, d.stage, (d.notes || []).slice(-1)[0].x].join(' / '); }
    if (shots) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/fbk-done.png` }); }
    // second card on the same client: refused here already (a meeting is set)
    r.btnHiddenAfter = await page.$('.cc-acts .fbk-a') == null;
    const cb = await page.$('[data-x="fbkcancel"]'); r.cancelBtn = !!cb;
    if (cb) { await cb.click(); await page.waitForTimeout(200); await page.click('[data-x="fbkcancel"]'); await page.waitForTimeout(800); r.cancelSent = global.FBKC; r.cancelToast = await page.textContent('#toast'); r.btnBack = await page.$('.cc-acts .fbk-a') != null; }
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  if (process.env.C2C) {   // Click2Call (c2c.js, 0065): "שיחה" in the card goes to vc-click2call with the lead id; a failure lets the next press dial normally
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await page.waitForTimeout(700);
    const id = await page.evaluate(() => { const e = document.querySelector('[data-client]'); return e && e.dataset.client; });
    await page.evaluate((x) => { location.hash = 'client-' + x; }, id); await page.waitForTimeout(1200);
    const r = { id, before: (global.C2CF || []).length }; let nav = 0; page.on('framenavigated', () => nav++);
    await page.evaluate(() => { window.__telNav = 0; document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href^="tel:"]'); if (a && !e.defaultPrevented) { window.__telNav++; e.preventDefault(); } }); });
    await page.click('.cc-acts a.cc-a.call'); await page.waitForTimeout(800);
    r.sent = (global.C2CF || []).slice(r.before); r.toast = await page.textContent('#toast'); r.telAfterOk = await page.evaluate(() => window.__telNav);
    global.C2C_FAIL = 1; await page.waitForTimeout(5100); await page.click('.cc-top a.cc-ph'); await page.waitForTimeout(800); r.failToast = await page.textContent('#toast');
    await page.click('.cc-top a.cc-ph'); await page.waitForTimeout(300); r.telAfterFail = await page.evaluate(() => window.__telNav); global.C2C_FAIL = 0;
    if (shots) await page.screenshot({ path: `${OUT}/c2c-${who}.png` });
    console.log(JSON.stringify(r)); return { who, views: [], errors };
  }
  if (process.env.CNAV) {   // previous / next lead arrows in the client card (client-nav.js) + "עדכון אחרון" column
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await page.waitForTimeout(800);
    const r = {}; const rowIds = () => page.evaluate(() => [...document.querySelectorAll('#view tbody tr[data-lead]')].map((t) => t.dataset.lead));
    r.leadsHead = await page.evaluate(() => [...document.querySelectorAll('#view thead th')].map((h) => h.textContent.trim()).filter(Boolean));
    r.updCells = await page.evaluate(() => [...document.querySelectorAll('#view td.nl-upd')].slice(0, 3).map((t) => t.textContent.trim() + ' [' + t.dataset.sort + ']'));
    const th = await page.$(`xpath=//th[contains(., "עדכון אחרון")]`); if (th && await th.isVisible()) { await th.click(); await page.waitForTimeout(300); }
    r.updSorted = await page.evaluate(() => [...document.querySelectorAll('#view td.nl-upd')].map((t) => t.closest('tr').dataset.lead + ':' + t.dataset.sort));
    const ids = await rowIds(); r.n = ids.length; r.first4 = ids.slice(0, 4);
    await page.click(`#view tbody tr[data-lead="${ids[1]}"] [data-client]`); await page.waitForTimeout(1000);
    r.counter = await page.evaluate(() => (document.querySelector('.cnav-n') || {}).textContent || null);
    if (shots) await page.screenshot({ path: `${OUT}/cnav-top-${VP.width}.png` });
    await page.click('.cnav [data-cnav="next"]'); await page.waitForTimeout(800);
    r.afterNext = await page.evaluate(() => location.hash); r.okNext = r.afterNext === '#client-' + ids[2];
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(800); r.okKeyPrev = (await page.evaluate(() => location.hash)) === '#client-' + ids[1];
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(800); r.okKeyNext = (await page.evaluate(() => location.hash)) === '#client-' + ids[2];
    r.counter2 = await page.evaluate(() => (document.querySelector('.cnav-n') || {}).textContent || null);
    await page.click('.cc-back'); await page.waitForTimeout(800); r.backTo = await page.evaluate(() => location.hash);
    await page.click(`#view tbody tr[data-lead="${ids[0]}"] [data-client]`); await page.waitForTimeout(900);
    r.firstPrevDisabled = await page.evaluate(() => { const b = document.querySelector('.cnav [data-cnav="prev"]'); return b && b.disabled; });
    r.overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    r.overflowNoNav = await page.evaluate(() => { const n = document.querySelector('.cnav'); if (n) n.style.display = 'none'; const o = document.documentElement.scrollWidth > innerWidth + 1; if (n) n.style.display = ''; return o; });
    // new leads screen
    await page.evaluate(() => { location.hash = 'newleads'; }); await page.waitForTimeout(1200);
    r.nlHead = await page.evaluate(() => [...document.querySelectorAll('#view thead th')].map((h) => h.textContent.trim()).filter(Boolean));
    r.nlCells = await page.evaluate(() => [...document.querySelectorAll('#view td.nl-upd')].slice(0, 3).map((t) => t.textContent.trim()));
    const nl = await page.evaluate(() => [...new Set([...document.querySelectorAll('#view tbody tr[data-client]')].map((t) => t.dataset.client))]);
    r.nlN = nl.length;
    if (nl.length > 1) { await page.click(`#view tbody tr[data-client="${nl[0]}"] td:nth-child(3)`); await page.waitForTimeout(900); r.nlCounter = await page.evaluate(() => (document.querySelector('.cnav-n') || {}).textContent || null); }
    if (shots) await page.screenshot({ path: `${OUT}/cnav-nl-${VP.width}.png` });
    console.log(JSON.stringify(r)); return { who, views: [], errors };
  }
  if (process.env.CC) {   // client card (client-card.js): header, quick actions, sections; full-page shots
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await page.waitForTimeout(700);
    const ids = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-client]')].map((e) => e.dataset.client))]);
    const pick = process.env.CC === '1' ? ids[0] : process.env.CC;
    await page.evaluate((id) => { location.hash = 'client-' + id; }, pick); await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({ top: !!document.querySelector('.cc-top'), acts: document.querySelectorAll('.cc-acts .cc-a').length, secs: [...document.querySelectorAll('.cc-sec')].map((d) => d.dataset.cc + (d.open ? '+' : '-')), notes: !!document.getElementById('cnText'), fin: !!document.querySelector('[data-t="fin"]'), overflow: document.documentElement.scrollWidth > innerWidth + 1, wa: (() => { const a = document.querySelector('.cc-acts a.cc-a.wa'); return a ? a.getAttribute('href') + ' ' + a.target : null; })(), waTab: !!document.querySelector('.ctabs [data-t="wa"]') }));
    if (shots) await page.screenshot({ path: `${OUT}/cc-full.png`, fullPage: true });
    if (shots) await page.screenshot({ path: `${OUT}/cc-top.png` });
    { const row = DB.app_leads.get(pick); if (row) { row.data.fb = Object.assign(row.data.fb || {}, { id: '0f6b1c2e-1111-4222-8333-444455556666' }); await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.evaluate((id) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'client-' + id; }, pick); await page.waitForTimeout(1200); } }
    if (shots) await page.screenshot({ path: `${OUT}/cc-top.png` });
    r.status = await page.evaluate(() => (document.querySelector('.cc-stsel b') || {}).textContent);
    r.fbLink = await page.evaluate(() => (document.querySelector('.cc-fb') || {}).href || null);
    r.noStatusButtons = await page.evaluate(() => !document.querySelector('.cc-top [data-x="lstat"], .cc-top select, .cc-top [data-ccstage]'));
    if (shots) await page.screenshot({ path: `${OUT}/cc-status.png` });
    await page.click('[data-ccx="note"]'); await page.waitForTimeout(700); r.noteFocus = await page.evaluate(() => document.activeElement && document.activeElement.id);
    const sec = await page.$('.cc-sec[data-cc="want"] > summary'); if (sec) { await sec.click(); await page.waitForTimeout(200); }
    await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(1200);
    r.afterReload = await page.evaluate(() => location.hash + ' ' + !!document.querySelector('.ctabs')); r.wantAfterReload = await page.evaluate(() => { const d = document.querySelector('.cc-sec[data-cc="want"]'); return d && d.open; });
    await page.evaluate((id) => { location.hash = 'leads'; setTimeout(() => location.hash = 'client-' + id, 300); }, pick); await page.waitForTimeout(1200);
    for (const t of ['timeline', 'plan', 'contracts', 'docs', 'deal', 'handoff', 'fin']) { await page.click(`.ctabs [data-t="${t}"]`); await page.waitForTimeout(300); r['tab_' + t] = (await page.textContent('#view')).trim().length > 200; }
    console.log(JSON.stringify(r)); return { who, views: [], errors };
  }
  if (process.env.MEET) {   // מצב פגישה: the header button hides the menu + internal bits, survives a reload, and brings them back
    const vis = () => page.evaluate(() => { const v = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
      return { side: v('.side'), bnav: v('.bnav'), search: v('.top .search'), bell: v('#bellBtn'), btn: v('#meetBtn'), label: document.getElementById('meetBtn').textContent, wide: document.querySelector('#view').getBoundingClientRect().width, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; });
    await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'projects'; }); await page.waitForTimeout(900);
    const r = { before: await vis() }; if (shots) await page.screenshot({ path: `${OUT}/meet-0-off.png` });
    await page.click('#meetBtn'); await page.waitForTimeout(300); r.on = await vis(); if (shots) await page.screenshot({ path: `${OUT}/meet-1-on.png` });
    await page.keyboard.press('/'); r.searchFocused = await page.evaluate(() => document.activeElement && document.activeElement.id === 'q');
    await page.reload(); await page.waitForSelector('#app:not([hidden])', { timeout: 15000 }); await page.waitForTimeout(800); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); r.reload = await vis();
    await page.click('#meetBtn'); await page.waitForTimeout(300); r.off = await vis(); if (shots) await page.screenshot({ path: `${OUT}/meet-2-back.png` });
    console.log(JSON.stringify(r, null, 1)); return { who, views: [], errors };
  }
  const views = await page.$$eval('#nav a[href^="#"]', (as) => as.map((a) => a.getAttribute('href').slice(1)));
  // open "more tools" so every view is listed
  await page.keyboard.press('Escape'); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); const m = document.querySelector('#nav [data-x="navmore"]'); if (m) m.click(); }); await page.waitForTimeout(300);
  const all = await page.$$eval('#nav a[href^="#"]', (as) => as.map((a) => a.getAttribute('href').slice(1)));
  const res = [];
  if (process.env.Y2 && (process.env.Y2 === "1" || process.env.Y2 === who)) {   // "דשבורד מארק" + "נכסים יד 2" (y2.js, 0100)
    const e0 = errors.length, F = () => global.Y2F, go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(700); };
    await go('y2dash'); await page.waitForSelector('.y2-tiles');
    const dash = await page.evaluate(() => ({ tiles: document.querySelectorAll('.y2-tiles .card').length, pace: [...document.querySelectorAll('.y2-tiles .chg')].map((x) => x.textContent).join('|'), alerts: document.querySelectorAll('.y2-al').length, cl: document.querySelectorAll('.y2-cl').length, tasks: document.querySelectorAll('.y2-task').length, h1: document.querySelector('#view h1').textContent }));
    if (shots) await page.screenshot({ path: `${OUT}/${who}-y2dash.png`, fullPage: true });
    const deb = await page.$$eval('.y2-deb-r', (x) => x.length); await page.fill('[data-deb-t="m3"]', 'אהבה את המטבח'); await page.click('[data-y2d="love"][data-m="m3"]'); await page.waitForTimeout(900);
    const love = { snirTask: global.Y2F.tasks.some((t) => t.owner === 'yossi' && t.lead === 'FB-Y2'), msg: global.Y2F.calls.some((c) => c[0] === 'y2_msg'), nego: global.Y2F.matches.find((m) => m.id === 'm3').status };
    // postpone a task -> joke banner + counter
    await page.click('.y2-task:not(.done) .y2-pmenu summary'); await page.click('.y2-task:not(.done) [data-y2="tpost"][data-h="tom"]'); await page.waitForTimeout(900);
    const joke = await page.evaluate(() => (document.querySelector('.y2-joke b') || {}).textContent || '');
    if (shots) await page.screenshot({ path: `${OUT}/${who}-y2joke.png` });
    const pp = F().tasks.find((t) => t.id === 't1').postponed;
    // properties board + one property + tabs
    await go('y2props'); if (shots) await page.screenshot({ path: `${OUT}/${who}-y2props.png`, fullPage: true });
    const cards = await page.$$eval('.y2-card', (x) => x.length);
    await page.click('.y2-card'); await page.waitForTimeout(500);
    const tabs = {}; for (const t of ['info', 'tour', 'docs', 'quote', 'area', 'nego', 'match']) { await page.click(`[data-y2="tab"][data-k="${t}"]`); await page.waitForTimeout(250); tabs[t] = await page.evaluate(() => document.querySelector('.y2-pane').textContent.length > 40); if (shots && ['tour', 'match', 'nego'].includes(t)) await page.screenshot({ path: `${OUT}/${who}-y2p-${t}.png`, fullPage: true }); }
    // offer to a client from the matches tab
    const ms = await page.$('[data-y2="msend"]'); if (ms) { await ms.click(); await page.waitForTimeout(700); }
    // a new property
    await page.click('[data-y2="back"]'); await page.waitForTimeout(300); await page.click('[data-y2="padd"]'); await page.waitForTimeout(300);
    await page.fill('[data-y2form="new"] [data-f="title"]', 'נכס בדיקה'); await page.fill('[data-y2form="new"] [data-f="price"]', '800000'); await page.fill('[data-y2form="new"] [data-f="sale_reason"]', 'גירושין');
    await page.click('[data-y2="psave"][data-id=""]'); await page.waitForTimeout(900);
    const added = F().props.some((x) => x.title === 'נכס בדיקה' && x.sale_reason === 'גירושין');
    await go('y2clients'); if (shots) await page.screenshot({ path: `${OUT}/${who}-y2clients.png`, fullPage: true });
    await page.click('[data-y2="cl"]'); await page.waitForTimeout(500); if (shots) await page.screenshot({ path: `${OUT}/${who}-y2client.png`, fullPage: true });
    const shareBtn = await page.$('[data-y2="snew"]');
    console.log('Y2', who, JSON.stringify({ dash, deb, love, joke, pp, cards, tabs, offered: F().calls.filter((c) => c[0] === 'y2_match_save').length, added, shareBtn: !!shareBtn }), 'errors', errors.slice(e0).join(' | ').slice(0, 800) || 'none');
  }
  if (process.env.Y2F && process.env.Y2F.split(',').includes(who)) {   // Mark's board, rest of the spec (y2-field.js, 0125): field mode, lists, pinui, calendar
    const e0 = errors.length, F = () => global.Y2F, go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(800); }, R = {};
    if (who === 'mark') {
      await go('y2dash'); await page.waitForSelector('.y2-tiles'); R.fbtn = !!(await page.$('[data-y2f="open"]'));
      await page.click('[data-y2f="open"]'); await page.waitForTimeout(300);
      await page.fill('[data-y2form="field"] [data-f="street"]', 'הרצל 7'); await page.fill('[data-y2form="field"] [data-f="rooms"]', '3'); await page.fill('[data-y2form="field"] [data-f="price"]', '950000');
      await page.fill('[data-y2form="field"] [data-f="contact"]', 'יוסי 052-1234567');
      await page.click('[data-y2f="why"][data-k="ירושה"]'); await page.waitForTimeout(200); R.kept = await page.inputValue('[data-y2form="field"] [data-f="street"]');
      if (shots) await page.screenshot({ path: `${OUT}/${who}-y2field.png`, fullPage: true });
      if (shots) { const vp = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); await page.evaluate(() => document.querySelector('[data-y2form="field"]').scrollIntoView()); await page.screenshot({ path: `${OUT}/${who}-y2field-phone.png` }); await page.setViewportSize(vp); await page.waitForTimeout(300); }
      await page.click('[data-y2f="save"]'); await page.waitForTimeout(1200);
      const np = F().props.find((x) => x.street === 'הרצל 7'); R.saved = np ? [np.title, np.sale_reason, np.source, np.price].join('|') : null; R.hash = await page.evaluate(() => location.hash);
      R.seller = await page.$$eval('.y2-seller a', (x) => x.map((a) => a.getAttribute('href')).join(' '));
      if (shots) await page.screenshot({ path: `${OUT}/${who}-y2field-saved.png`, fullPage: true });
      await go('cal'); await page.waitForTimeout(600); R.cal = await page.evaluate(() => ({ tour: document.querySelectorAll('.k-tour').length, task: document.querySelectorAll('.k-task').length }));
      if (shots) await page.screenshot({ path: `${OUT}/${who}-y2cal.png`, fullPage: true });
      R.lists = !!(await page.$('.y2-lists'));
    } else {
      await go('y2props'); await page.waitForSelector('.y2-board'); R.lists = !!(await page.$('.y2-lists'));
      await page.click('.y2-lists summary'); await page.fill('[data-y2cma]', 'נסח טאבו\nהיתר'); await page.click('[data-y2f="cmasave"]'); await page.waitForTimeout(700); R.cma = F().cfg.cma_list;
      const csv = '\ufeffעיר,רחוב,מספרי בתים,שם מתחם,שלב\nחיפה,הרצל,1-20,מתחם הרצל,הפקדה\nקריית ביאליק,הנרקיס,,נרקיס,תכנון';
      await page.setInputFiles('[data-y2pb]', { name: 'pb.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await page.waitForTimeout(500);
      R.prev = await page.evaluate(() => (document.querySelector('.y2-pbprev') || document.querySelector('.y2-lists .nudge') || {}).textContent || '');
      await page.click('[data-y2f="pbsave"]'); await page.waitForTimeout(900); R.pinui = (F().cfg.pinui || []).map((r) => [r.city, r.street, r.from, r.to, r.name].join('/')).join(' ; ');
      R.chips = await page.$$eval('.y2-card .chip.warm', (x) => x.map((c) => c.textContent).filter((t) => /מהרשימה/.test(t)).length);
      if (shots) await page.screenshot({ path: `${OUT}/${who}-y2lists.png`, fullPage: true });
    }
    console.log('Y2F', who, JSON.stringify(R), 'errors', errors.slice(e0).join(' | ').slice(0, 800) || 'none');
  }
  if (process.env.FPPDF && (process.env.FPPDF === "1" || process.env.FPPDF === who)) {   // (run WHO=orel,snir FPPDF=snir: the first persona loads the demo seed) תכנון פיננסי phase 2: no auto-fill on open; "מילוי מהשאלון" fills only empty fields; PDF sheet has every section
    await page.evaluate(() => { window.print = () => { const b = document.getElementById('fpPrint'); window.__pr = b ? [b.innerText.length, [...b.querySelectorAll('h2')].map((h) => h.textContent).join('|'), getComputedStyle(b).display] : null; }; location.hash = 'client-FB-Q1/fin'; }); await page.waitForTimeout(700);
    await page.click('[data-x="fpnewpick"][data-id="FB-Q1"]'); await page.waitForTimeout(700);
    console.log('FPPDF dbg', JSON.stringify(await page.evaluate(() => [location.hash, document.querySelectorAll('[data-fpx]').length, !!document.querySelector('.fpr-bar'), [...document.querySelectorAll('.ctabs button')].map((b) => b.dataset.t + (b.classList.contains('on') ? '*' : '')).join(','), !!document.querySelector('[data-x=fpnewpick]')])));
    const r0 = DB.app_leads.get('FB-Q1').data.fp; console.log('FPPDF open', who, 'net=' + (r0 && r0.st && r0.st.net), 'w0=' + JSON.stringify(r0 && r0.w && r0.w[0]));
    await page.fill('[data-fpx="st.save"]', '4000'); await page.dispatchEvent('[data-fpx="st.save"]', 'change');
    await page.click('[data-x="fpqfill"]'); await page.waitForTimeout(700);
    const r1 = DB.app_leads.get('FB-Q1').data.fp; console.log('FPPDF fill', who, 'net=' + r1.st.net, 'save=' + r1.st.save, 'w=' + JSON.stringify(r1.w), await page.textContent('#toast'));
    await page.click('[data-x="fprsub"][data-k="deal"]'); await page.waitForTimeout(200); await page.click('[data-x="fpradd"][data-k="y2"]'); await page.waitForTimeout(300); await page.click('[data-x="fpradd"][data-k="y1"]'); await page.waitForTimeout(300);
    await page.click('[data-x="fppdf"]'); await page.waitForTimeout(400);
    console.log('FPPDF print', who, JSON.stringify(await page.evaluate(() => window.__pr)), 'pdfAt=' + !!DB.app_leads.get('FB-Q1').data.fp.pdfAt);
    if (shots) { await page.emulateMedia({ media: 'print' }); await page.pdf({ path: `${OUT}/${who}-fp-client.pdf`, format: 'A4', printBackground: true }); await page.emulateMedia({ media: 'screen' }); }
    console.log('FPPDF errors', who, errors.length ? errors.join(' | ').slice(0, 1500) : 'none');
  }
  if (process.env.WG && (process.env.WG === "1" || process.env.WG === who)) {   // קבוצת ווטסאפ לנכנסים לליווי (wa-group.js, 0045)
    const errs0 = errors.length;
    await page.evaluate(() => { location.hash = '#automations'; }); await page.waitForTimeout(900);
    await page.click('[data-aw="tab"][data-t="groups"]'); await page.waitForTimeout(700);
    const v = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-wg-row]').length, mode: (document.querySelector('.aw-mode h3') || {}).textContent, list: document.querySelectorAll('.card .list .li').length }));
    console.log('WG tab', who, JSON.stringify(v));
    await page.fill('[data-wg-row="0"] .wg-p', '052-222-2222'); await page.check('[data-wg-row="0"] .wg-y2');
    await page.click('[data-wg="addp"]'); await page.waitForTimeout(300);
    await page.fill('[data-wg-proj="0"] .wg-pn', 'קריית גת'); await page.fill('[data-wg-proj="0"] .wg-px', 'עו"ד היזם, 050-444-4444, עו"ד היזם');
    await page.click('[data-wg="addm"]'); await page.waitForTimeout(300);
    const kept = await page.evaluate(() => ({ ph: document.querySelector('[data-wg-row="0"] .wg-p').value, pn: document.querySelector('[data-wg-proj="0"] .wg-pn').value }));
    await page.click('[data-wg="save"]'); await page.waitForTimeout(900);
    const W = global.WGS || {};
    console.log('WG saved', who, JSON.stringify({ kept, saves: W.saves, team0: W.cfg && W.cfg.team[0], y2: W.cfg && W.cfg.y2, proj: W.cfg && W.cfg.projects }));
    if (await page.$('[data-wg="grp"]')) { await page.fill('#wgGrpPh', '053-123-4567'); await page.click('[data-wg="grp"]'); await page.waitForTimeout(800); }
    console.log('WG grp', who, JSON.stringify({ saves: W.grpSaves || 0, ph: W.cfg && W.cfg.grpPhone, field: await page.$eval('#wgGrpPh', (e) => e.value).catch(() => 'none') }));
    await page.screenshot({ path: path.join(OUT, `wg-${who}.png`), fullPage: true });
    // 0094 videos card: shows the 2 videos, edit video 2 to 21 days, add a 3rd, save
    const gv = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-gv-row]').length, h: (document.querySelector('.gv-card h3') || {}).textContent, q: document.querySelectorAll('.gv-card .list .li').length }));
    await page.fill('[data-gv-row="1"] .gv-amt', '21'); await page.click('[data-wg="gvadd"]'); await page.waitForTimeout(300);
    await page.fill('[data-gv-row="2"] .gv-u', 'https://youtu.be/xyz'); await page.click('[data-wg="gvsave"]'); await page.waitForTimeout(700);
    const G = global.GVS || {};
    const gvOk = gv.rows === 2 && /כבוי/.test(gv.h || '') && gv.q === 1 && G.saves === 1 && G.steps.length === 3 && G.steps[1].wait === 30240 && G.steps[1].hour === 10 && G.steps[0].wait === -720 && G.steps[2].url === 'https://youtu.be/xyz';
    console.log('GVIDS:' + (gvOk ? 'OK' : 'FAIL'), who, JSON.stringify({ gv, saves: G.saves, steps: (G.steps || []).map((x) => [x.n, x.wait, x.hour]) }));
    await page.screenshot({ path: path.join(OUT, `wg-${who}.png`), fullPage: true });
    console.log('WG errors', who, errors.slice(errs0).join(' | ') || 'none');
  }
  if (process.env.HO && (process.env.HO === "1" || process.env.HO === who)) {   // שורש וביטוח (handoff.js, 0094)
    const errs0 = errors.length;
    await page.evaluate(() => { location.hash = '#automations'; }); await page.waitForTimeout(900);
    await page.click('[data-aw="tab"][data-t="ho"]'); await page.waitForTimeout(700);
    const v = await page.evaluate(() => ({ mode: (document.querySelector('.aw-mode h3') || {}).textContent, paidBtn: !!document.querySelector('[data-ho="paid"]'), ins: (document.getElementById('hoInsPh') || {}).value }));
    console.log('HO tab', who, JSON.stringify(v));
    await page.fill('#hoShPh', '054-111-2222'); await page.fill('#hoToharPh', '053-333-4444'); await page.click('[data-ho="save"]'); await page.waitForTimeout(700);
    await page.click('[data-ho="paid"]'); await page.waitForTimeout(700);
    const H = global.HOS || {};
    console.log('HO saved', who, JSON.stringify({ saves: H.saves, sh: H.cfg && H.cfg.shPhone, tohar: H.cfg && H.cfg.toharPhone, st: H.list && H.list[0].status }));
    await page.screenshot({ path: path.join(OUT, `ho-${who}.png`), fullPage: true });
    console.log('HO errors', who, errors.slice(errs0).join(' | ') || 'none');
  }
  if (process.env.PRQ && (process.env.PRQ === "1" || process.env.PRQ === who)) {   // בקשת רכישה (purchase-req.js): in the agreements list, optional fields, total = price + 6,979, demo sign skips onboarding
    const before = errors.length;
    await page.evaluate(() => { location.hash = 'client-FB-Q1/contracts'; }); await page.waitForTimeout(900);
    await page.evaluate(() => { const b = document.querySelector('[data-x="ctab"][data-t="contracts"]'); if (b && !document.getElementById('ctTpl')) b.click(); }); await page.waitForTimeout(400);
    const opts = await page.evaluate(() => [...document.querySelectorAll('#ctTpl option')].map((o) => o.value + ':' + o.textContent));
    await page.selectOption('#ctTpl', 'kg1090'); await page.waitForTimeout(200);
    const vis = await page.evaluate(() => getComputedStyle(document.getElementById('prqBox')).display);
    await page.fill('[data-prq="price"]', '1,200,000'); await page.dispatchEvent('[data-prq="price"]', 'change');
    await page.fill('[data-prq="apt"]', '14'); await page.dispatchEvent('[data-prq="apt"]', 'change'); await page.waitForTimeout(300);
    const sum = await page.textContent('#prqSum');
    await page.evaluate(() => { const s = document.getElementById('ctTpl'); s.value = 'kg1090'; document.querySelector('[data-x="ctprev"]').click(); }); await page.waitForTimeout(300);
    const prev = await page.evaluate(() => { const d = document.querySelector('#ctPreview .contract-doc'); return d ? { t: d.querySelector('.ct-title').textContent, blanks: d.querySelectorAll('.blank').length, filled: [...d.querySelectorAll('.blank')].filter((b) => b.textContent.trim()).map((b) => b.dataset.k + '=' + b.textContent.trim()).join(','), err: /שגיאה/.test(d.textContent), s6: /בסעיף 8, הסכום/.test(d.textContent) } : null; });
    const keys = 'n/a';
    console.log('PRQ form', who, JSON.stringify({ opts: opts.filter((o) => /^kg/.test(o)), vis, sum, prev, keys }));
    const ok = await page.evaluate(() => { const b = document.querySelector('[data-x="ctsend"]'); if (!b || b.style.display === 'none') return 'no demo send (linked)'; document.getElementById('ctTpl').value = 'kg1090'; b.click(); return 'sent'; }); await page.waitForTimeout(900);
    const row = DB.app_leads.get('FB-Q1').data, c = (row.contracts || [])[0];
    console.log('PRQ sent', who, ok, c && JSON.stringify({ tpl: c.tpl, total: c.fields.total, apt: c.fields.apt, price: c.fields.price, idn: c.fields.idn || '', date: c.fields.date }), 'stage', row.stage, 'prq', JSON.stringify(row.prq));
    if (c && c.tpl === 'kg1090') {
      const flowsBefore = (row.notes || []).length;
      await page.evaluate((cid) => { location.hash = 'sign-' + cid; }, c.id); await page.waitForTimeout(700);
      const signed = await page.evaluate(() => { const f = document.getElementById('signForm'); if (!f) return 'no form'; f.elements.idn.value = '000000018'; if (f.elements.name && !f.elements.name.value) f.elements.name.value = 'לקוח עם שאלון'; if (f.elements.address) f.elements.address.value = 'רחוב 1'; if (f.elements.email) f.elements.email.value = 'a@example.test'; if (f.elements.agree) f.elements.agree.checked = true; return 'filled'; });
      await page.evaluate(() => { const cv = document.getElementById('pad1'); const r = cv.getBoundingClientRect(); const ev = (t, x, y) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: r.left + x, clientY: r.top + y })); ev('pointerdown', 10, 10); for (let k = 1; k < 10; k++) ev('pointermove', 10 + k * 12, 10 + (k % 2) * 20); ev('pointerup', 130, 20); });
      await page.evaluate(() => document.getElementById('signForm').requestSubmit()); await page.waitForTimeout(1200);
      const r2 = DB.app_leads.get('FB-Q1').data, c2 = r2.contracts.find((x) => x.id === c.id);
      console.log('PRQ signed', who, signed, await page.evaluate(() => (document.getElementById('sErr') || {}).textContent || ''), c2 && c2.status, 'signedFlow', !!r2.signedFlow, 'prq.signedAt', !!(r2.prq && r2.prq.signedAt), 'notes+', r2.notes.slice(flowsBefore).map((n) => n.x).join(' | ').slice(0, 400));
    }
    if (shots) { await page.evaluate(() => { location.hash = 'client-FB-Q1/contracts'; }); await page.waitForTimeout(600); await page.selectOption('#ctTpl', 'kg1090'); await page.evaluate(() => document.querySelector('[data-x="ctprev"]').click()); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${who}-prq.png`, fullPage: true }); }
    console.log('PRQ errors', who, errors.length > before ? errors.slice(before).join(' | ').slice(0, 1500) : 'none');
  }
  if (process.env.PJY) {   // תשואה שמרנית נטו (pjCons): yield tab card + sliders + מס שבח box, client slide
    const before = errors.length;
    await page.evaluate(() => { location.hash = 'proj-kg1/yield'; }); await page.waitForTimeout(1200);
    const v1 = await page.evaluate(() => { const c = document.querySelector('.pj-cons'); return c ? c.innerText : null; });
    console.log('PJY card', who, JSON.stringify((v1 || 'MISSING').slice(0, 300)));
    await page.screenshot({ path: `${OUT}/pjy-tab.png`, fullPage: true });
    await page.evaluate(() => { const i = document.querySelector('[data-x="projcgt"]'); i.click(); }); await page.waitForTimeout(800);
    const v2 = await page.evaluate(() => document.querySelector('.pj-cons b').textContent);
    console.log('PJY with cgt', who, v2, 'checked', await page.evaluate(() => document.querySelector('[data-x="projcgt"]').checked));
    await page.evaluate(() => { const i = document.querySelector('[data-x="projcgt"]'); i.click(); }); await page.waitForTimeout(800);
    await page.evaluate(() => { const c = document.querySelector('.pj-cons'); c.scrollIntoView(); }); await page.screenshot({ path: `${OUT}/pjy-card.png` });
    console.log('PJY errors', who, errors.length > before ? errors.slice(before).join(' | ').slice(0, 1500) : 'none');
  }
  if (process.env.LY && (process.env.LY === '1' || process.env.LY === who) && ['orel', 'snir'].includes(who)) {   // 2026-11-29: drag a card between columns on לקוחות בליווי + התאמת תצוגה (ly.js)
    const e0 = errors.length;
    await page.evaluate(() => { location.hash = 'trk'; }); await page.waitForTimeout(1200);
    await page.evaluate(() => { const t = document.querySelector('[data-x="trktab"][data-k="t2"]'); if (t) t.click(); }); await page.waitForTimeout(400);
    const pick = await page.evaluate(() => { const cols = [...document.querySelectorAll('.trk-col')]; const from = cols.find((c) => c.querySelector('.trk-mini')); if (!from) return null;
      const to = cols.find((c) => c !== from); const m = from.querySelector('.trk-mini'); m.scrollIntoView({ block: 'center' }); return { id: m.dataset.id, from: from.dataset.st, to: to.dataset.st, cols: cols.map((c) => c.dataset.st).join(',') }; });
    console.log('LY cols', who, JSON.stringify(pick));
    if (pick) {
      const bm = await page.locator(`.trk-mini[data-id="${pick.id}"]`).boundingBox(), bt = await page.locator(`.trk-col[data-st="${pick.to}"]`).boundingBox();
      await page.mouse.move(bm.x + 20, bm.y + 20); await page.mouse.down(); await page.mouse.move(bm.x + 40, bm.y + 30, { steps: 4 });
      await page.mouse.move(bt.x + bt.width / 2, bt.y + 60, { steps: 12 }); await page.waitForTimeout(150);
      const over = await page.evaluate(() => !!document.querySelector('.trk-col.over') && !!document.querySelector('.trk-ghost'));
      if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-drag.png` });
      await page.mouse.up(); await page.waitForTimeout(900);
      const row = DB.app_leads.get(pick.id), k = row && row.data.ftrk;
      const inCol = await page.evaluate((p) => { const c = document.querySelector(`.trk-col[data-st="${p.to}"]`); return !!(c && c.querySelector(`.trk-mini[data-id="${p.id}"]`)); }, pick);
      console.log('LY drag', who, 'over', over, 'saved', k && k.st, 'want', pick.to, 'shown in col', inCol, 'panel opened', await page.evaluate(() => !!document.querySelector('.trk-panel')), 'note', row && row.data.notes.slice(-1).map((n) => n.x).join(''), 'toast', await page.textContent('#toast'));
      // a plain click still opens the panel
      await page.locator(`.trk-mini[data-id="${pick.id}"]`).click(); await page.waitForTimeout(300);
      console.log('LY click opens', who, await page.evaluate(() => !!document.querySelector('.trk-panel')));
    }
    // edit the view: hide the first column, move the last one first
    await page.evaluate(() => document.querySelector('[data-ly="edit"]').click()); await page.waitForTimeout(300);
    const ed = await page.evaluate(() => ({ bar: !!document.querySelector('.ly-bar'), tools: document.querySelectorAll('.ly-tb').length, colTools: document.querySelectorAll('.trk-col > .ly-tb').length }));
    console.log('LY edit', who, JSON.stringify(ed));
    if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-edit.png`, fullPage: true });
    await page.evaluate(() => document.querySelector('.trk-col > .ly-tb [data-ly="hide"]').click()); await page.waitForTimeout(250);
    await page.evaluate(() => { const t = [...document.querySelectorAll('.trk-col > .ly-tb')]; t[t.length - 1].querySelector('[data-ly="up"]').click(); }); await page.waitForTimeout(250);
    await page.evaluate(() => document.querySelector('.ly-bar [data-ly="edit"]').click()); await page.waitForTimeout(1200);
    const after = await page.evaluate(() => ({ visible: [...document.querySelectorAll('.trk-col')].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.dataset.st).join(','), btn: document.querySelector('.ly-btn').textContent }));
    console.log('LY after', who, JSON.stringify(after), 'server', JSON.stringify((global.UISETS || []).filter((x) => x[0] === who && x[1] === 'layout').slice(-1).map((x) => x[2])));
    if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-after.png`, fullPage: true });
    // the search box rebuilds the board: the hidden column stays hidden
    await page.fill('#trkQ', 'א'); await page.waitForTimeout(300); await page.fill('#trkQ', ''); await page.waitForTimeout(300);
    console.log('LY after search', who, await page.evaluate(() => [...document.querySelectorAll('.trk-col')].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.dataset.st).join(',')));
    // a dashboard: hide one section, move one tile, reset
    await page.evaluate(() => { location.hash = 'mydash'; }); await page.waitForTimeout(1500);
    const n0 = await page.evaluate(() => [...document.querySelectorAll('#view > *')].filter((e) => getComputedStyle(e).display !== 'none').length);
    await page.evaluate(() => document.querySelector('[data-ly="edit"]').click()); await page.waitForTimeout(300);
    const dt = await page.evaluate(() => ({ blocks: document.querySelectorAll('#view > .ly-ed').length, tiles: document.querySelectorAll('.ly-tb.ly-sm').length }));
    if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-mydash-edit.png`, fullPage: true });
    await page.evaluate(() => { const t = [...document.querySelectorAll('#view > .ly-ed > .ly-tb')]; t[1].querySelector('[data-ly="hide"]').click(); }); await page.waitForTimeout(250);
    await page.evaluate(() => { const t = document.querySelectorAll('.ly-tb.ly-sm'); if (t[1]) t[1].querySelector('[data-ly="up"]').click(); }); await page.waitForTimeout(250);
    await page.evaluate(() => document.querySelector('.ly-bar [data-ly="edit"]').click()); await page.waitForTimeout(300);
    const n1 = await page.evaluate(() => [...document.querySelectorAll('#view > *')].filter((e) => getComputedStyle(e).display !== 'none').length);
    console.log('LY mydash', who, JSON.stringify(dt), 'visible before', n0, 'after hide', n1, 'btn', await page.textContent('.ly-btn'));
    // leave and come back: kept
    await page.evaluate(() => { location.hash = 'cal'; }); await page.waitForTimeout(700); await page.evaluate(() => { location.hash = 'mydash'; }); await page.waitForTimeout(1200);
    console.log('LY mydash back', who, await page.evaluate(() => [...document.querySelectorAll('#view > *')].filter((e) => getComputedStyle(e).display !== 'none').length));
    await page.evaluate(() => document.querySelector('[data-ly="edit"]').click()); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('[data-ly="reset"]').click()); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('.ly-bar [data-ly="edit"]').click()); await page.waitForTimeout(300);
    console.log('LY mydash reset', who, await page.evaluate(() => [...document.querySelectorAll('#view > *')].filter((e) => getComputedStyle(e).display !== 'none').length), 'btn', await page.textContent('.ly-btn'));
    if (who === 'snir') {   // full mode: rename a section + a menu item, hide a menu item, move one
      await page.evaluate(() => document.querySelector('[data-ly="edit"]').click()); await page.waitForTimeout(300);
      const nv = await page.evaluate(() => ({ navTools: document.querySelectorAll('#nav a .ly-tb').length, pen: document.querySelectorAll('[data-ly="name"]').length }));
      await page.evaluate(() => document.querySelectorAll('#view > .ly-ed > .ly-tb [data-ly="name"]')[1].click()); await page.waitForTimeout(150);
      await page.fill('#view .ly-tb input', 'הכי חשוב לי'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
      await page.evaluate(() => document.querySelector('#nav a[href="#cal"] [data-ly="name"]').click()); await page.waitForTimeout(150);
      await page.fill('#nav .ly-tb input', 'היומן של שניר'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
      await page.evaluate(() => document.querySelector('#nav a[href="#insights"] [data-ly="hide"]').click()); await page.waitForTimeout(200);
      await page.evaluate(() => document.querySelector('#nav a[href="#cal"] [data-ly="up"]').click()); await page.waitForTimeout(200);
      if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-full-edit.png` });
      await page.evaluate(() => document.querySelector('.ly-bar [data-ly="edit"]').click()); await page.waitForTimeout(400);
      const r = await page.evaluate(() => ({ nav: [...document.querySelectorAll('#nav a')].filter((a) => getComputedStyle(a).display !== 'none').map((a) => a.textContent.trim()).slice(0, 6).join(','), sec: [...document.querySelectorAll('#view > *')].map((e) => e.textContent).join(' ').includes('הכי חשוב לי') }));
      if (shots) await page.screenshot({ path: `${OUT}/${who}-ly-full-after.png` });
      console.log('LY full', who, JSON.stringify(nv), JSON.stringify(r));
      await page.evaluate(() => { location.hash = 'insights'; }); await page.waitForTimeout(700);
      console.log('LY hidden item still opens', who, await page.evaluate(() => location.hash));
    }
    console.log('LY errors', who, errors.length > e0 ? errors.slice(e0).join(' | ').slice(0, 1500) : 'none');
  }
  if (process.env.TRK) {   // דשבורד לקוחות בליווי (trk.js): tracks from Fireberry deals, one-click stage move, checklist, back to Mor, unassigned
    await page.evaluate(() => { location.hash = 'trk'; }); await page.waitForTimeout(1200);
    const info = await page.evaluate(() => ({ tiles: [...document.querySelectorAll('.trk-tile')].map((t) => t.querySelector('.val').textContent), cols: document.querySelectorAll('.trk-col').length, minis: document.querySelectorAll('.trk-mini').length, tabs: [...document.querySelectorAll('.trk-bar2 .seg button')].map((b) => b.textContent) }));
    console.log('TRK board', who, JSON.stringify(info));
    if (shots) await page.screenshot({ path: `${OUT}/${who}-trk-board.png`, fullPage: true });
    const id = await page.evaluate(() => { const b = document.querySelector('.trk-mini'); if (!b) return null; b.click(); return b.dataset.id; }); await page.waitForTimeout(400);
    if (id) {
      if (shots) await page.screenshot({ path: `${OUT}/${who}-trk-panel.png`, fullPage: true });
      await page.evaluate(() => { const b = [...document.querySelectorAll('.trk-panel [data-x="trkset"][data-t="t2"]')].find((x) => !x.classList.contains('on')); b.click(); }); await page.waitForTimeout(300);
      await page.evaluate(() => { const c = document.querySelector('.trk-panel input[data-trkchk]:not([disabled]):not(:checked)'); c.click(); }); await page.waitForTimeout(900);
      const row = DB.app_leads.get(id); console.log('TRK saved', who, JSON.stringify(row && row.data && row.data.ftrk && { t: row.data.ftrk.t, st: row.data.ftrk.st, hist: row.data.ftrk.hist.length, chk: Object.keys(row.data.ftrk.chk || {}) }), 'notes+', row && row.data.notes.slice(-2).map((n) => n.x).join(' | '));
    }
    await page.evaluate(() => { const t = document.querySelector('[data-x="trktab"][data-k="t1"]'); if (t) t.click(); }); await page.waitForTimeout(300);
    const t1 = await page.evaluate(() => { const b = document.querySelector('.trk-mini'); if (!b) return null; b.click(); return b.dataset.id; }); await page.waitForTimeout(300);
    if (t1) { await page.evaluate(() => document.querySelector('[data-x="trkmor"]').click()); await page.waitForTimeout(900); const r = DB.app_leads.get(t1).data; console.log('TRK mor', who, r.ftrk.st, JSON.stringify((r.tasks || []).slice(-1)), r.next && r.next.text, await page.textContent('#toast')); }
    await page.evaluate(() => { const t = document.querySelector('[data-x="trktab"][data-k="un"]'); if (t) t.click(); }); await page.waitForTimeout(300);
    const un = await page.evaluate(() => { const b = document.querySelector('[data-x="trkset"][data-t="t3"]'); if (!b) return null; const id = b.dataset.id; b.click(); return id; }); await page.waitForTimeout(900);
    if (un) { const r = DB.app_leads.get(un).data; console.log('TRK assign', who, r.ftrk && r.ftrk.t, r.ftrk && r.ftrk.st); }
    if (shots) await page.screenshot({ path: `${OUT}/${who}-trk-after.png`, fullPage: true });
    console.log('TRK errors', who, errors.length ? errors.join(' | ').slice(0, 1500) : 'none');
  }
  if (process.env.VIEWAS && P.role === 'admin') {   // "צפייה כמו עובד" (view-as.js): whole system as a team member, nothing written
    const W = []; page.on('request', (q) => { const u = new URL(q.url()); if (u.host.startsWith('xinyjqjlkxhryzzclgze') && !['GET', 'OPTIONS', 'HEAD'].includes(q.method()) && !u.pathname.startsWith('/auth/')) W.push(q.method() + ' ' + u.pathname); });
    for (const id of (process.env.VIEWAS === '1' ? ['shiran', 'omer', 'michal', 'dana', 'yossi', 'tohar'] : process.env.VIEWAS.split(','))) {
      const r = { id };
      await page.evaluate(() => { location.hash = 'mydash'; }); await page.waitForTimeout(700);
      r.picker = await page.$$eval('[data-va="go"]', (b) => b.map((x) => x.dataset.v).join('/'));
      const p0 = PATCHES.n; W.length = 0;
      await page.click(`[data-va="go"][data-v="${id}"]`); await page.waitForTimeout(1500);
      r.bar = await page.$eval('#vaBar', (b) => b.innerText.replace(/\s+/g, ' ').trim()).catch(() => 'NO BAR');
      r.h1 = await page.$eval('#view h1', (h) => h.textContent.trim()).catch(() => '');
      r.me = await page.$eval('#meName', (h) => h.textContent.trim());
      r.nav = await page.$$eval('#nav a', (a) => a.map((x) => x.getAttribute('href').slice(1)).join(','));
      if (shots) await page.screenshot({ path: `${OUT}/va-${id}-home.png` });
      await page.evaluate(() => { location.hash = 'leads'; }); await page.waitForTimeout(900);
      r.leadsAll = await page.$eval('#view [data-s="all"] em', (x) => x.textContent).catch(() => '?');
      const want = [...DB.app_leads.values()].map((x) => x.data).filter((l) => l && l.id && (id === 'shiran' || id === 'omer' ? l.coord === id : id === 'tohar' ? true : l.rep === id)).length;
      r.leadsWant = want;
      if (shots) await page.screenshot({ path: `${OUT}/va-${id}-leads.png` });
      if (id === 'tohar') {   // Orel 2026-11-29: the "מהגאנט" card reads (fn b44 'list' is read-only) while viewing as Tohar
        await page.evaluate(() => { location.hash = 'gantt'; }); await page.waitForTimeout(1500);
        r.gantt = await page.evaluate(() => { const h = [...document.querySelectorAll('h3')].find((x) => x.textContent.includes('מהגאנט')); return h ? h.closest('.card').innerText.replace(/\s+/g, ' ').slice(0, 200) : 'NO CARD'; });
        if (shots) await page.screenshot({ path: `${OUT}/va-tohar-gantt.png`, fullPage: true });
      }
      for (const h of r.nav.split(',').concat(['tasks'])) { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(350); }
      r.toastBefore = await page.$eval('#toast', (t) => t.classList.contains('show') ? t.textContent : '').catch(() => '');
      // try to write: tick a task done (the demo saves on it) -> nothing may reach the server
      r.tdone = await page.evaluate(() => { const b = document.querySelector('[data-x="tdone"]'); if (!b) return 'none'; b.click(); return 'clicked'; }); await page.waitForTimeout(900);
      r.toastAfter = await page.$eval('#toast', (t) => t.classList.contains('show') ? t.textContent : '').catch(() => '');
      r.writes = W.filter((w) => !/rpc\/(team_meet_list|lead_search|lead_bought|sup_board|meet_due|wa_my_alerts|pay_hours_get|lead_deals|my_kpis|meta_report|auto_tpls|auto_admin|revive_calls|revive_tpls|revive_blasts|wg_admin|ho_admin|gv_admin|cal_team|company_dash|lead_calls|lead_wa|deal_list|push_status|c2c_me|es_linked|es_templates_list|fb_analytics|auto_my_alerts|app_lead_notes|app_leads_page|center_month|sup_clients)$/.test(w)); r.patches = PATCHES.n - p0;
      await page.click('[data-va="end"]'); await page.waitForTimeout(3500);
      r.back = await page.$eval('#meName', (h) => h.textContent.trim()).catch(() => '?') + ' bar=' + !!(await page.$('#vaBar'));
      console.log('VIEWAS', JSON.stringify(r));
    }
    console.log('VIEWAS errors', errors.length ? [...new Set(errors)].join(' | ').slice(0, 2000) : 'none');
    return { who, views: [], errors };
  }
  if (process.env.PAY) {   // "השכר שלי" on real data (pay-live.js, 0054): menu, numbers, daily hours report
    const go = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(900); };
    const r = { inMenu: all.includes('pay') };
    if (P.role === 'admin') { await page.evaluate(() => { payOf = 'shiran'; location.hash = 'pay'; }); await page.waitForTimeout(400); await page.evaluate(() => { location.hash = 'team'; }); await page.waitForTimeout(200); await page.evaluate(() => document.querySelector('[data-payof="shiran"]') && document.querySelector('[data-payof="shiran"]').click()); }
    else await go('pay');
    await page.waitForTimeout(1200);
    const rd = () => page.evaluate(() => { const v = document.getElementById('view'); return { pace: [...v.querySelectorAll('.card')].map((c) => c.innerText).find((t) => t.includes('מול הקצב')) || '', h1: (v.querySelector('h1') || {}).textContent, src: (v.querySelector('.more-note') || {}).textContent || '', hrs: !!document.getElementById('payHrs'), brk: [...v.querySelectorAll('.brk .r')].slice(0, 5).map((x) => x.innerText.replace(/\s+/g, ' ')), hist: v.innerText.includes('(שולם)'), wait: v.innerText.includes('עוד בהכנה'), fake: v.innerText.includes('מודל זמני') }; });
    r.a = await rd();
    if (shots) await page.screenshot({ path: `${OUT}/${who}-pay.png`, fullPage: true });
    if (r.a.hrs) { await page.fill('#payHrs', '150'); await page.click('[data-payx="hrs"]'); await page.waitForTimeout(800); r.saved = JSON.stringify(PAYH); r.b = await rd(); if (shots) await page.screenshot({ path: `${OUT}/${who}-pay-hours.png`, fullPage: true }); }
    if (process.env.PAYPUB && P.role === 'admin') { await page.click('[data-payx="pub"]'); await page.waitForTimeout(1500); r.pub = await page.evaluate(() => (document.querySelector('[data-payx="pub"]') || {}).textContent); if (shots) await page.screenshot({ path: `${OUT}/${who}-pay-published.png` }); }
    console.log('PAY', who, JSON.stringify(r, null, 1)); console.log('PAY errors', who, errors.length ? [...new Set(errors)].join(' | ').slice(0, 1500) : 'none');
    return { who, views: [], errors };
  }
  if (process.env.IDLEPERF && who === (process.env.IDLEWHO || 'mor')) {   // Mor speed (2026-11-29): CPUALL=4 IDLEPERF=1 [IPROF=1] PERF=12000 WHO=orel,mor2: paint + CPU of idle, screens, typing
    const cd = await page.context().newCDPSession(page); await cd.send('Performance.enable');
    const busy = async () => { const { metrics } = await cd.send('Performance.getMetrics'); const g = (n) => (metrics.find((m) => m.name === n) || {}).value || 0; return { task: g('TaskDuration') * 1000, script: g('ScriptDuration') * 1000, layout: g('LayoutDuration') * 1000, style: g('RecalcStyleDuration') * 1000 }; };
    const prof = !!process.env.IPROF; if (prof) { await cd.send('Profiler.enable'); await cd.send('Profiler.setSamplingInterval', { interval: 500 }); }
    const step = async (name, fn, wait) => { if (prof) await cd.send('Profiler.start'); const b0 = await busy(), t0 = Date.now(); await fn(); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); const a = Date.now() - t0; await page.waitForTimeout(wait); const b1 = await busy();
      console.log(`IDLE ${who} ${name}: paint ${a} ms; CPU ${Math.round(b1.task - b0.task)} ms (script ${Math.round(b1.script - b0.script)}, style ${Math.round(b1.style - b0.style)}, layout ${Math.round(b1.layout - b0.layout)}) over ${a + wait} ms`);
      if (prof) { const { profile } = await cd.send('Profiler.stop'); const self = {}, dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n])); profile.samples.forEach((id, i) => { const n = byId.get(id), k = n.callFrame.functionName + ':' + n.callFrame.lineNumber; self[k] = (self[k] || 0) + (dt[i] || 0) / 1000; });
        console.log(Object.entries(self).filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `   ${Math.round(v)}ms ${k}`).join('\n')); } };
    console.log('DOM', JSON.stringify(await page.evaluate(async () => { const r = {}; for (const h of ['mydash', 'leads', 'cal']) { location.hash = h; await new Promise((x) => setTimeout(x, 800)); r[h] = { all: document.getElementsByTagName('*').length, view: document.querySelectorAll('#view *').length, anim: document.getAnimations().length, styles: document.styleSheets.length, rules: [...document.styleSheets].reduce((a, s) => { try { return a + s.cssRules.length; } catch (_) { return a; } }, 0) }; } return r; })));
    await step('idle mydash 20s', async () => { await page.evaluate(() => { location.hash = 'mydash'; }); }, 20000);
    await step('leads screen', async () => { await page.evaluate(() => { location.hash = 'leads'; }); }, 1500);
    for (const ch of ['ש', 'ר', 'ה']) await step('type ' + ch, async () => { await page.type('#lq', ch); }, 400);
    await step('clear search', async () => { await page.fill('#lq', ''); }, 400);
    await step('idle leads 20s', async () => {}, 20000);
    const id = await page.evaluate(() => document.querySelector('tr[data-lead]').dataset.lead);
    await step('scroll leads', async () => { const fr = await page.evaluate(async () => { let n = 0, worst = 0, last = performance.now(); let on = true; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f);
      for (let i = 0; i < 20; i++) { window.scrollBy(0, 120); await new Promise((r) => setTimeout(r, 50)); } on = false; return { frames: n, worst: Math.round(worst) }; }); console.log('SCROLL frames in 1s', JSON.stringify(fr)); }, 300);
    await step('open client card', async () => { await page.evaluate((id) => { location.hash = 'client-' + id; }, id); }, 1500);
    await step('idle card 20s', async () => {}, 20000);
    await step('back to leads', async () => { await page.evaluate(() => { location.hash = 'leads'; }); }, 1500);
    await step('cal', async () => { await page.evaluate(() => { location.hash = 'cal'; }); }, 1500);
    await step('contracts', async () => { await page.evaluate(() => { location.hash = 'contracts'; }); }, 1500);
    return { who, views: [], errors };
  }
  if (process.env.ONLYX) all.length = 0;
  for (const v of all) {
    const before = errors.length;
    const ms = await page.evaluate(async (v) => { const t = performance.now(); location.hash = v; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t); }, v);
    if (process.env.PERF && ms > 300) console.log(`SLOW ${who} ${v} ${ms}ms`);
    await page.waitForTimeout(process.env.VP ? 1100 : 450);
    const txt = (await page.textContent('#view')).trim().length;
    if (shots && !process.env.VP) await page.screenshot({ path: `${OUT}/${who}-${v}.png`, fullPage: !!process.env.FULL });
    if (shots && process.env.VP) { await page.evaluate(() => { const b = document.querySelector('#tourBox'); if (b) b.remove(); }); const H = await page.evaluate(() => document.documentElement.scrollHeight); for (let i = 0; i < Math.min(3, Math.ceil(H / VP_H())); i++) { await page.evaluate((y) => window.scrollTo(0, y), i * (VP_H() - 120)); await page.waitForTimeout(150); if (i) { const bn = await page.evaluate(() => { const n = document.querySelector('.bnav'); if (!n || getComputedStyle(n).display === 'none') return null; const r = n.getBoundingClientRect(); return Math.round(innerHeight - r.bottom); }); if (bn !== null && bn !== 0) console.log('BNAV not at bottom', who, v, i, bn); } await page.screenshot({ path: `${OUT}/${who}-${v}-${i}.png` }); } await page.evaluate(() => window.scrollTo(0, 0)); }
    let ov = '';
    if (process.env.VP) ov = await page.evaluate(() => { const W = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth; const bad = []; document.querySelectorAll('#view *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && (r.left < -2 || r.right > W + 2) && getComputedStyle(e).position !== 'fixed') { let p = e.parentElement, clip = false; while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { clip = true; break; } p = p.parentElement; } if (!clip) bad.push((e.className || e.tagName).toString().slice(0, 30) + '@' + Math.round(r.left) + '..' + Math.round(r.right)); } }); return (sw > W ? ' SCROLLX=' + sw : '') + (bad.length ? ' OVER[' + bad.length + ']:' + [...new Set(bad)].slice(0, 4).join('|') : ''); });
    res.push(`${v}:${txt > 50 ? 'ok' : 'EMPTY'}${errors.length > before ? ' ERR' : ''}${ov}`);
    if (v === 'insights') res.push('AISCORE:' + await page.evaluate(() => { const t = document.body.innerText, h = document.body.innerHTML; return [h.includes('ציון לפי הקריטריונים · מסלול חימום · 46.5 מתוך 57'), h.includes('לבדיקת מנהל'), h.includes('"ביום שלישי בשש" (6:40)'), /ציון ממוצע/.test(t)].map((x) => x ? 1 : 0).join(''); }));
  }
  if (process.env.PERF) { const t0 = Date.now(); await page.evaluate(() => { location.hash = 'leads'; }); await page.waitForTimeout(200);
    console.log('PERF rows', await page.$$eval('tr[data-lead]', (x) => x.length), 'ms', Date.now() - t0, 'errors', errors.slice(0, 3).join(' | ')); }
  if (process.env.FPPERF && who === 'orel') {   // תכנון פיננסי speed: open screen, search, open record, type, switch tabs (Orel 2026-11-19 "תשפר את מהירות התכנון")
    const cdpf = await page.context().newCDPSession(page); await cdpf.send('Performance.enable'); if (process.env.CPU) await cdpf.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU });
    const busy = async () => { const m = (await cdpf.send('Performance.getMetrics')).metrics; const g = (k) => m.find((x) => x.name === k).value * 1000; return { task: g('TaskDuration'), script: g('ScriptDuration') }; };
    const step = async (name, fn, wait = 600) => { if (process.env.FPPROF) { await cdpf.send('Profiler.enable'); await cdpf.send('Profiler.start'); } const b0 = await busy(), t0 = Date.now(); await fn(); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); const a = Date.now() - t0;
      await page.waitForTimeout(wait); const b1 = await busy(); if (process.env.FPPROF) { const { profile } = await cdpf.send('Profiler.stop'); const self = {}, dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n])); profile.samples.forEach((id, i) => { const n = byId.get(id), k = n.callFrame.functionName + ':' + n.callFrame.lineNumber; self[k] = (self[k] || 0) + (dt[i] || 0) / 1000; });
        console.log('  top:', Object.entries(self).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => k + ' ' + Math.round(v)).join(' | ')); }
      console.log(`FPPERF ${name}: ${a} ms to paint; CPU busy ${Math.round(b1.task - b0.task)} ms (script ${Math.round(b1.script - b0.script)} ms)`); };
    const target = [...DB.app_leads.values()].map((r) => r.data).find((d) => d.name && d.name.length > 3 && !d.fp);
    await step('open screen', () => page.evaluate(() => { location.hash = 'finplan'; }));
    await step('click חדש', () => page.click('[data-x="fpnew"]'));
    await step('search 4 letters', () => page.type('#fpNewQ', target.name.slice(0, 4), { delay: 60 }));
    await step('pick client -> record', () => page.click(`#fpNewRes [data-x="fpnewpick"][data-id="${target.id}"]`), 1500);
    await step('type 8 digits in a money field', () => page.type('[data-fpx="st.assets.0.g"]', '12345678', { delay: 80 }), 1500);
    await step('type 8 digits again', () => page.type('[data-fpx="st.net"]', '23456789', { delay: 80 }), 1500);
    await step('tab WANTED', () => page.click('[data-x="fprsub"][data-k="w"]'));
    await step('tab deals', () => page.click('[data-x="fprsub"][data-k="deal"]'));
    await step('add y2 plan', () => page.click('[data-x="fpradd"][data-k="y2"]'), 1500);
    await step('type in y2 price', () => page.type('[data-fpx="deals.0.F.price"]', '1500000', { delay: 80 }), 1500);
    await step('tab strategy', () => page.click('[data-x="fprsub"][data-k="st"]'));
    await step('back to list', () => page.evaluate(() => { location.hash = 'finplan'; }));
    console.log('FPPERF writes total', PATCHES.n, 'errors', errors.slice(0, 3).join(' | '));
  }
  if (who === 'orel' && !process.env.PERF) {   // manager KPIs: every person tab, open every list, feed filters
    const before = errors.length; await page.evaluate(() => { location.hash = 'kpi'; }); await page.waitForTimeout(500); const kr = [];
    for (const t of ['all', 'shiran', 'dana', 'yossi', 'shon']) { await page.click(`[data-k="tab"][data-v="${t}"]`); await page.waitForTimeout(200);
      if (t === 'all') kr.push('newfol=' + (await page.$$eval('.card.kpi', (c) => ['פגישות חדשות שנקבעו', 'פגישות המשך שנקבעו'].map((l) => (c.find((x) => x.querySelector('.lbl') && x.querySelector('.lbl').textContent.trim() === l) || { querySelector: () => ({ textContent: 'none' }) }).querySelector('.val').textContent.trim()).join('/'))));
      kr.push(t + '-idle=' + (await page.$$eval('.k-idle [data-ago]', (x) => x.map((e) => e.textContent.replace(/\s+/g, '')).join('/'))));
      kr.push(t + '-talk=' + await page.$$eval('.card.kpi', (c) => (c.find((x) => x.textContent.includes('זמן שיחה ממוצע ליום')) )?.querySelector('.val').textContent || 'none'));
      await page.$$eval('details.k-row', (d) => d.forEach((x) => { x.open = true; })); const n = await page.$$eval('#view tbody tr', (r) => r.length);
      if (shots) await page.screenshot({ path: `${OUT}/kpi-${t}.png`, fullPage: true }); kr.push(t + ':' + n); }
    for (const f of ['shiran', 'shon', 'all']) { await page.click(`[data-k="fwho"][data-v="${f}"]`); await page.waitForTimeout(150); kr.push('feed-' + f + ':' + await page.$$eval('.k-ev', (x) => x.length)); }
    res.push('KPI:' + kr.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'orel' && !process.env.PERF) {   // company dashboard: 13 tiles, open a tile, targets tab, weekly + monthly chart, edit a target
    const before = errors.length, cr = [];
    { await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(process.env.CD_FAIL_ONCE ? 4000 : 500);   // always: the 4 tiles must not depend on fb_analytics (Orel 2026-11-17)
      const shown = await page.$$eval('.b4 b', (x) => x.slice(0, 4).map((y) => y.textContent.replace(/\s+/g, ' ').trim()).join('|'));
      const want = await page.evaluate(() => { const h = window.__cdHome();   /* meetings tile = today's calendar meetings (PR #91), not company_dash: not compared here */ return h ? `${h.newToday}|*|${h.agr} מתוך ${h.agrT}|${h.sig} מתוך ${h.sigT}` : 'none'; });
      if (shots) await page.screenshot({ path: `${OUT}/home-real.png` });
      cr.push('home=' + (shown.replace(' / ', ' מתוך ').replace(/^([^|]*)\|[^|]*\|/, '$1|*|') === want ? 'ok' : 'MISMATCH ' + shown + ' vs ' + want) + ',tiles' + await page.$$eval('.big4 .b4', (x) => x.length));
      // Orel 2026-11-23: order לידים, פגישות, כניסות לליווי, סגירות; targets 12 / 11 / 35; every tile opens its records (count = number)
      cr.push('order=' + await page.$$eval('.big4 .b4', (x) => x.map((y) => y.dataset.hd || '-').join(',')), 'tg=' + await page.evaluate(() => { const h = window.__cdHome(); return h ? h.agrT + '/' + h.sigT + '/' + h.heldT : 'none'; }));
      for (const k of ['leads', 'meet', 'agr', 'sig']) { const b = await page.$(`.big4 [data-hd="${k}"]`); if (!b) { cr.push('hd-' + k + '=MISSING'); continue; } await b.click(); await page.waitForTimeout(500);
        cr.push('hd-' + k + '=' + await page.$$eval('#hdDD tbody tr', (x) => x.length) + (k === 'meet' ? '' : (await page.$('#hdDD .chip.ok') ? 'ok' : 'MISMATCH')));
        if (shots && k === 'agr') await page.screenshot({ path: `${OUT}/home-dd-agr.png` }); }
      await page.click('#hdDD [data-hd="close"]'); await page.waitForTimeout(200); cr.push('hdClosed=' + !(await page.$('#hdDD'))); }
    await page.evaluate(() => { location.hash = 'targets'; }); await page.waitForTimeout(600);
    cr.push('tiles=' + await page.$$eval('.cd-tile', (x) => x.length), 'first=' + await page.$eval('.cd-tile .cd-n', (x) => x.textContent));
    await page.click('[data-cd="open"][data-v="m_set"]'); await page.waitForTimeout(500); cr.push('list=' + await page.$$eval('.cd-list tbody tr', (x) => x.length) + (await page.$('.cd-list .chip.ok') ? 'ok' : 'MISMATCH'));
    await page.click('[data-cd="open"][data-v="leads"]'); await page.waitForTimeout(500); cr.push('leadsList=' + await page.$$eval('.cd-list tbody tr', (x) => x.length) + (await page.$('.cd-list .chip.ok') ? 'ok' : 'MISMATCH'));
    await page.click('[data-cd="open"][data-v="y1_prev"]'); await page.waitForTimeout(500); cr.push('y1prev=' + await page.$$eval('.cd-list tbody tr', (x) => x.length) + (await page.$('.cd-list .chip.ok') ? 'ok' : 'MISMATCH'));
    if (shots) await page.screenshot({ path: `${OUT}/targets-tiles.png`, fullPage: true });
    // "נשירה מליווי": tile on the snapshot -> the metric card in "יעדים וקצב" (no own tab), stacked chart, יד 1 / יד 2 switch, list of fallen deals
    cr.push('fallTile=' + await page.$eval('.cd-tile[data-cd="tofalls"]', (x) => x.textContent.replace(/\s+/g, ' ').trim()));
    await page.click('.cd-tile[data-cd="tofalls"]'); await page.waitForTimeout(400);
    cr.push('falls=' + await page.$eval('.cd-m[data-v="falls"] .cd-m-v', (x) => x.textContent.replace(/\s+/g, ' ').trim()), 'fallFacts=' + await page.$eval('#cfPanel .cd-facts', (x) => x.textContent.replace(/\s+/g, ' ').trim().slice(0, 140)), 'listRows=' + await page.$$eval('.cd-list', (x) => x.map((l) => l.querySelectorAll('tbody tr').length).join('+')));
    { const u = await page.$('[data-cd="cfu"][data-v="num"]'); if (u) { await u.click(); await page.waitForTimeout(300); cr.push('fallsNum=' + await page.$eval('.cd-m[data-v="falls"] .cd-m-v', (x) => x.textContent.replace(/\s+/g, ' ').trim())); if (shots) await page.screenshot({ path: `${OUT}/targets-falls-num.png`, fullPage: true }); await page.click('[data-cd="cfu"][data-v="pct"]'); await page.waitForTimeout(300); } else cr.push('fallsNum=NOSEG'); }
    if (shots) await page.screenshot({ path: `${OUT}/targets-falls-week.png`, fullPage: true });
    await page.click('#cfPanel [data-cd="gran"][data-v="month"]'); await page.waitForTimeout(200); cr.push('fallMonths=' + await page.$$eval('#cfPanel .cd-bar', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/targets-falls-month.png`, fullPage: true });
    await page.click('[data-cd="cfk"][data-v="2"]'); await page.waitForTimeout(200); cr.push('y2lists=' + await page.$$eval('.cd-list', (x) => x.map((l) => l.querySelectorAll('tbody tr').length).join('+')));
    if (shots) await page.screenshot({ path: `${OUT}/targets-falls-y2.png`, fullPage: true });
    await page.click('[data-cd="cfk"][data-v="all"]'); await page.click('[data-cd="gran"][data-v="week"]'); await page.click('[data-cd="metric"][data-v="m_set"]'); await page.waitForTimeout(100);
    await page.click('[data-cd="tab"][data-v="now"]'); await page.waitForTimeout(100);
    await page.click('[data-cd="tab"][data-v="goals"]'); await page.waitForTimeout(300);
    cr.push('cards=' + await page.$$eval('.cd-m', (x) => x.length), 'bars=' + await page.$$eval('.cd-bar', (x) => x.length), 'msetT=' + await page.$eval('.cd-m[data-v="m_set"] .cd-m-t', (x) => x.textContent.trim()));
    if (shots) await page.screenshot({ path: `${OUT}/targets-week.png`, fullPage: true });
    await page.click('[data-cd="gran"][data-v="month"]'); await page.waitForTimeout(200); cr.push('months=' + await page.$$eval('.cd-bar', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/targets-month.png`, fullPage: true });
    { const c = await page.$('.cd-bd [data-cd="cell"][data-m="m_held"]'); const n = await c.getAttribute('data-n'); await c.click(); await page.waitForTimeout(500);
      cr.push('cell=' + n + '/' + await page.$$eval('#cdDD tbody tr', (x) => x.length) + (await page.$('#cdDD .chip.ok') ? 'ok' : 'MISMATCH'));
      const c2 = await page.$('.cd-bd tbody tr:nth-child(2) [data-cd="cell"][data-m="deals"]'); const n2 = await c2.getAttribute('data-n'); await c2.click(); await page.waitForTimeout(500);
      cr.push('dealsCell=' + n2 + '/' + await page.$$eval('#cdDD tbody tr', (x) => x.length) + (await page.$('#cdDD .chip.ok') ? 'ok' : 'MISMATCH'));
      const c3 = await page.$('.cd-bd tbody tr:nth-child(2) [data-cd="cell"][data-m="rev"]'); const n3 = await c3.getAttribute('data-n'); await c3.click(); await page.waitForTimeout(500);
      cr.push('revCell=' + n3 + '/' + await page.$$eval('#cdDD tbody tr', (x) => x.length) + (await page.$('#cdDD .chip.ok') ? 'ok' : 'MISMATCH'));
      cr.push('revCard=' + await page.$eval('.cd-m[data-v="rev"] .cd-m-v', (x) => x.textContent.trim()));
      if (shots) await page.screenshot({ path: `${OUT}/targets-drill.png`, fullPage: true }); }
    await page.click('[data-cd="metric"][data-v="leads"]'); await page.waitForTimeout(100); await page.click('[data-cd="edit"][data-v="leads"]'); await page.fill('[data-cd-in="leads"]', '120'); await page.click('[data-cd="save"][data-v="leads"]'); await page.waitForTimeout(800);
    cr.push('leadsT=' + await page.$eval('.cd-m[data-v="leads"] .cd-m-t', (x) => x.textContent.trim()));
    if (shots) await page.screenshot({ path: `${OUT}/targets-simple.png`, fullPage: true });
    await page.evaluate(() => { location.hash = 'data'; }); await page.waitForTimeout(500);
    const sel = await page.$('select[data-anam]'); cr.push('picker=' + (sel ? (await page.$$eval('select[data-anam] option', (o) => o.filter((x) => x.value).length)) : 'none'));
    if (sel) { await page.selectOption('select[data-anam]', 'm:2026-10'); await page.waitForTimeout(500);
      cr.push('oct=' + await page.$eval('.kpi .val', (x) => x.textContent.trim()) + '/' + (await page.$$eval('.cd-bd tr.cd-now td:first-child', (x) => x.map((y) => y.textContent).join(''))));
      if (shots) await page.screenshot({ path: `${OUT}/data-october.png`, fullPage: true }); }
    await page.evaluate(() => { location.hash = 'overview'; }); await page.waitForTimeout(500);
    cr.push('ctrlRev=' + await page.$$eval('.kpi .lbl', (x) => { const l = x.find((y) => y.textContent.trim() === 'הכנסות החודש'); return l ? l.parentElement.querySelector('.val').textContent.trim() + '|' + l.parentElement.querySelector('.hint').textContent.trim().slice(0, 40) : 'none'; }));
    if (shots) await page.screenshot({ path: `${OUT}/control-rev.png`, fullPage: true });
    res.push('TARGETS:' + cr.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'orel' && !process.env.PERF && process.env.FBA) {   // "דוח לאור" (needs FBA=1: without Fireberry facts the screen is the demo report): real counts per day / week / month, checked against the fakes
    const before = errors.length, cr = [], D = FAKE_CD, t = D.today, add = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const sum = (k, a, b) => Object.entries(D.days[k] || {}).reduce((n, [d, c]) => n + (d >= a && d <= b ? c : 0), 0);
    const ws = add(t, -new Date(t + 'T12:00:00Z').getUTCDay()), m0 = t.slice(0, 8) + '01';
    const val = (lbl) => page.$$eval('.wk .kpi', (cs, l) => { const c = cs.find((x) => x.querySelector('.lbl').textContent.trim().startsWith(l)); return c ? c.querySelector('.val').textContent.trim() : 'none'; }, lbl);
    await page.evaluate(() => { location.hash = 'weekly'; }); await page.waitForTimeout(700);
    cr.push('h1=' + await page.$eval('#view h1', (x) => x.textContent.trim()), 'nav=' + (await page.$$eval('.nav a, nav a, [data-go]', (x) => x.some((y) => y.textContent.trim() === 'דוח לאור')) ? 'ok' : 'MISSING'));
    const chk = async (tag, a, b) => { const exp = { leads: sum('leads', a, b), set: sum('m_set', a, b), agr: sum('agr', a, b), deals: sum('y1all', a, b) + sum('y2all', a, b) };
      const rev = exp.agr * 5770 + exp.deals * 24000, got = { leads: await val('לידים שנכנסו'), set: await val('פגישות שנקבעו'), agr: await val('הסכמי ליווי'), deals: await val('דירות שנקנו'), rev: await val('הכנסות') };
      const ok = +got.leads === exp.leads && +got.set === exp.set && +got.agr === exp.agr && +got.deals === exp.deals && got.rev.replace(/[^\d]/g, '') === String(rev);
      cr.push(tag + '=' + (ok ? 'ok' : 'MISMATCH ' + JSON.stringify({ exp, rev, got }))); };
    await chk('week', ws, t);
    if (shots) await page.screenshot({ path: `${OUT}/or-report-week.png`, fullPage: true });
    // talk: this week, team lines only (רוין out); days with calls between Sunday and today
    { const rows = FAKE_VC.filter((r) => !r.who.startsWith('x:') && r.who !== 'yossi' && r.day >= ws && r.day <= t), n = new Set(rows.map((r) => r.who + r.day)).size, tot = rows.reduce((a, r) => a + r.talk, 0);
      const m = n ? Math.round(tot / n / 60) : 0, exp = n ? (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳` : `${m} דק׳`) : '—';
      const got = await val('זמן שיחה'); cr.push('talk=' + (got === exp ? 'ok(' + got + ')' : 'MISMATCH ' + got + ' vs ' + exp)); }
    await page.click('[data-or="kind"][data-v="day"]'); await page.waitForTimeout(300); await chk('day', t, t);
    const yd = add(t, -1); await page.selectOption('select[data-or="key"]', yd); await page.waitForTimeout(300); await chk('yesterday', yd, yd);
    await page.click('[data-or="kind"][data-v="month"]'); await page.waitForTimeout(300); await chk('month', m0, t);
    await page.selectOption('select[data-or="key"]', '2026-10-01'); await page.waitForTimeout(300); await chk('oct', '2026-10-01', '2026-10-31');
    cr.push('octTalk=' + await val('זמן שיחה'));
    if (shots) await page.screenshot({ path: `${OUT}/or-report-oct.png`, fullPage: true });
    await page.click('[data-or="kind"][data-v="week"]'); await page.waitForTimeout(300);
    await page.evaluate(() => { window.print = () => {}; }); await page.click('[data-or="pdf"]'); await page.waitForTimeout(200);
    cr.push('pdfSheet=' + (await page.$eval('#orPrint', (x) => x.querySelectorAll('.o-k').length).catch(() => 0)));
    if (shots) await page.setViewportSize({ width: 690, height: 900 });
    if (shots) { await page.pdf({ path: `${OUT}/or-report.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true }); }
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); cr.push('pdfClean=' + ((await page.$('#orPrint')) ? 'LEFT' : 'ok'));
    res.push('ORREPORT:' + cr.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'mor' && !process.env.PERF) {   // אופניים, רכב, מטוס: the sheet's numbers, pick a client (saved on the lead), personal quote prefilled
    const before = errors.length, fr = []; await page.evaluate(() => { location.hash = 'flight'; }); await page.waitForTimeout(500);
    fr.push('locked=' + (await page.$('.fl-lock') ? 1 : 0));
    for (const [k, v] of [['age', '35'], ['cap', '360000'], ['inc', '12000'], ['exp', '8000'], ['tInc', '24000'], ['tWork', '15000']]) await page.fill(`[data-fl="${k}"]`, v);
    fr.push('stillLocked=' + (await page.$('.fl-lock') ? 1 : 0)); await page.fill('[data-fl="years"]', '10'); await page.waitForTimeout(100); fr.push('open=' + (await page.$('.fl-lock') ? 0 : 1));
    const yrs = () => page.$$eval('.fl-rr .fl-t', (x) => x.map((t) => t.querySelector('.fl-age').textContent + ' ' + t.querySelector('.fl-y').textContent).join('/'));
    fr.push('goal=' + await page.textContent('#fl-o-goal'), 'gap=' + await page.textContent('#fl-o-gap'), 'years=' + await yrs());
    for (const k of ['txCg', 'txSh', 'txLev', 'txBuy', 'txFix']) { await page.check(`[data-flt="${k}"]`); await page.waitForTimeout(80); fr.push(k + '=' + await yrs()); }
    if (shots) await page.screenshot({ path: `${OUT}/flight-tax.png`, fullPage: true });
    for (const k of ['txCg', 'txSh', 'txLev', 'txBuy', 'txFix']) await page.uncheck(`[data-flt="${k}"]`);
    fr.push('need=' + await page.$eval('.fl-need', (p) => p.textContent.replace(/\s+/g, ' ').trim()));
    const mine = [...DB.app_leads.values()].find((r) => r.data.rep === 'dana' && r.data.name);
    await page.fill('#flQ', mine ? mine.data.name.slice(0, 3) : 'xx'); await page.waitForTimeout(200);
    const hit = await page.$('[data-flpick]');
    fr.push('hits=' + (hit ? 1 : 0));
    if (hit) { await hit.click(); await page.waitForTimeout(300); await page.fill('[data-fl="cap"]', '500000'); await page.waitForTimeout(1500);
      fr.push('client=' + (await page.$('.fl-cl a[href^="#client-"]') ? 1 : 0));
      fr.push('unitsInvest=' + (await page.$$('[data-flq]')).length); await page.selectOption('[data-fl="buyer"]', 'first'); await page.waitForTimeout(200);
      fr.push('unitsFirst=' + (await page.$$('[data-flq]')).length, 'max=' + await page.$eval('.fl-planes', (x) => x.closest('.card').querySelector('.sub b').textContent));
      if (shots) await page.screenshot({ path: `${OUT}/flight-full.png`, fullPage: true });
      const q = await page.$('[data-flq]');
      if (q) { await q.click(); await page.waitForTimeout(300); fr.push('quoteName=' + await page.$eval('.pj-qov [name=name]', (x) => x.value)); if (shots) await page.screenshot({ path: `${OUT}/flight-quote.png` }); await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('.pj-qov').forEach((x) => x.remove())); } }
    fr.push('saved=' + [...DB.app_leads.values()].some((r) => r.data.flight && r.data.flight.cap === 500000));
    // Orel 2026-11-19: plane 15%; the numbers sit in the client's file (card section) and move into financial planning
    const fl = [...DB.app_leads.values()].find((r) => r.data.flight && r.data.flight.cap === 500000);
    if (fl) { fr.push('rPlane=' + fl.data.flight.rPlane);
      await page.evaluate((id) => { location.hash = 'client-' + id; }, fl.data.id); await page.waitForTimeout(600);
      fr.push('ccGoals=' + await page.$eval('.cc-main .fl-g', (x) => x.querySelector('.sub').textContent + ' | ' + [...x.querySelectorAll('.fl-gk b')].map((b) => b.textContent).join('/') + ' | ' + [...x.querySelectorAll('.fl-gv b')].map((b) => b.textContent).join('/')).catch(() => 'NONE'));
      if (shots) await page.screenshot({ path: `${OUT}/flight-in-card.png`, fullPage: true });
      await page.click('[data-x="ctab"][data-t="fin"]'); await page.waitForTimeout(600);
      fr.push('fpStartGoals=' + (await page.$('#view .fl-g + .card [data-x="fpnewpick"]') ? 1 : 0));
      const pick = await page.$('[data-x="fpnewpick"]'); fr.push('pick=' + (pick ? 1 : 0)); if (pick) { await pick.click(); await page.waitForTimeout(1500); } fr.push('hash=' + await page.evaluate(() => location.hash));
      const st = (DB.app_leads.get(fl.data.id) || fl).data.fp; fr.push('fpSt=' + (st ? [st.st.passive, st.st.net, st.st.save, st.st.startY, st.st.endY].join('/') : 'NONE'), 'fpGoals=' + (await page.$('.fl-g + .fpr-bar') ? 1 : 0));
      if (shots) await page.screenshot({ path: `${OUT}/flight-in-finplan.png`, fullPage: true });
      await page.click('[data-flopen]'); await page.waitForTimeout(500); fr.push('reopen=' + await page.$eval('[data-fl="cap"]', (x) => x.value).catch(() => 'NONE')); }
    res.push('FLIGHT:' + fr.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'orel' && !process.env.PERF) {   // תכנון פיננסי: empty list, "חדש" -> search -> record; Excel numbers on screen; saved to the server
    const before = errors.length, fr = []; await page.evaluate(() => { location.hash = 'finplan'; }); await page.waitForTimeout(500);
    fr.push('h1=' + await page.$eval('#view h1', (x) => x.textContent), 'rows=' + await page.$$eval('#view tbody tr td.empty', (x) => x.length));
    const target = [...DB.app_leads.values()].map((r) => r.data).find((d) => d.name && d.name.length > 3 && !d.fp);
    await page.click('[data-x="fpnew"]'); await page.waitForTimeout(200); await page.fill('#fpNewQ', target.name.slice(0, 4)); await page.waitForTimeout(200);
    fr.push('hits=' + await page.$$eval('#fpNewRes tbody tr', (x) => x.length), 'signedChip=' + await page.$$eval('#fpNewRes .chip', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/fin-search.png`, fullPage: true });
    fr.push('qColor=' + await page.$eval('#fpNewQ', (x) => getComputedStyle(x).color + '/' + getComputedStyle(x).backgroundColor));
    await page.click(`#fpNewRes [data-x="fpnewpick"][data-id="${target.id}"]`); await page.waitForTimeout(900);
    fr.push('hash=' + (await page.evaluate(() => location.hash)).slice(0, 8));
    const setv = async (path, v) => { await page.fill(`[data-fpx="${path}"]`, String(v)); await page.dispatchEvent(`[data-fpx="${path}"]`, 'change'); };
    await setv('st.assets.0.g', '100000'); await setv('st.assets.12.g', '900000'); await setv('st.liab.0.amt', '400000'); await setv('st.net', '20000'); await setv('st.liab.0.pay', '3000');
    await page.waitForTimeout(200);
    fr.push('J23=' + await page.$eval('[data-fpo="J23"]', (x) => x.textContent), 'J10=' + await page.$eval('[data-fpo="J10"]', (x) => x.textContent));
    if (shots) await page.screenshot({ path: `${OUT}/fin-strategy.png`, fullPage: true });
    await page.click('[data-x="fprsub"][data-k="w"]'); await page.waitForTimeout(200); await page.fill('[data-fpx="w.0"]', 'תשואה'); 
    await page.click('[data-x="fprsub"][data-k="deal"]'); await page.waitForTimeout(200); await page.click('[data-x="fpradd"][data-k="y2"]'); await page.waitForTimeout(300);
    fr.push('y2equity=' + await page.$eval('[data-fpo="equity"]', (x) => x.textContent), 'y2roeY1=' + await page.$eval('[data-fpo="roeY1"]', (x) => x.textContent));
    if (shots) await page.screenshot({ path: `${OUT}/fin-y2.png`, fullPage: true });
    await page.click('[data-x="fpradd"][data-k="y1"]'); await page.waitForTimeout(300);
    await setv('deals.1.F.xf1r', '6'); await page.waitForTimeout(200);
    fr.push('y1F8=' + await page.$eval('[data-fpo="F8"]', (x) => x.textContent), 'y1I36=' + await page.$eval('[data-fpo="I36"]', (x) => x.textContent), 'y1IRR=' + await page.$eval('[data-fpo="I35"]', (x) => x.textContent), 'fixChips=' + await page.$$eval('.fpr-fix', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/fin-y1.png`, fullPage: true });
    await page.waitForTimeout(1500);
    const fp = (DB.app_leads.get(target.id) || {}).data?.fp || {};
    fr.push('saved=' + !!(fp.rec && fp.rec.by === 'orel' && fp.st && fp.st.assets[12].g === 900000 && fp.w && fp.w[0] === 'תשואה' && fp.deals && fp.deals.length === 2 && fp.deals[1].F.xf1r === 0.06));
    await page.evaluate(() => { location.hash = 'finplan'; }); await page.waitForTimeout(400); fr.push('listRows=' + await page.$$eval('#view tbody tr', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/fin-list.png`, fullPage: true });
    res.push('FINPLAN:' + fr.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'orel' && !process.env.PERF) {   // PowerDoc: link an agreement as manager, send from the card, signed -> stage won + PDF button
    const before = errors.length, er = [];
    const target = [...DB.app_leads.values()].map((r) => r.data).find((d) => d.name && d.phone && d.stage !== 'won' && !(d.contracts || []).length && d.id !== '__added');
    await page.evaluate((id) => { location.hash = 'client-' + id; }, target.id); await page.waitForTimeout(500);
    await page.click('[data-x="ctab"][data-t="contracts"]'); await page.waitForTimeout(500);
    er.push('box=' + !!await page.$('#esBox'), 'pdBtnHidden=' + await page.$eval('#esRow', (x) => x.style.display === 'none'));
    await page.click('[data-x="esadmin"]'); await page.waitForTimeout(800);
    await page.selectOption('[data-esform="general"]', 'f0000000-0000-0000-0000-000000000001'); await page.waitForTimeout(900);
    er.push('guess=' + await page.$$eval('[data-esfield="general"]', (xs) => xs.map((x) => x.value || '-').join('/')));
    if (shots) await page.screenshot({ path: `${OUT}/esign-admin.png`, fullPage: true });
    await page.click('[data-x="essave"][data-t="general"]'); await page.waitForTimeout(800);
    er.push('linked=' + JSON.stringify(ESF.tpls.map((x) => [x.tpl, x.hooked, x.fmap])));
    await page.click('[data-x="esclose"]'); await page.waitForTimeout(300);
    await page.selectOption('#ctTpl', 'general'); await page.waitForTimeout(200);
    er.push('pdBtnShown=' + await page.$eval('#esRow', (x) => x.style.display !== 'none'), 'demoBtnHidden=' + await page.$eval('[data-x="ctsend"]', (x) => x.style.display === 'none'));
    await page.click('[data-x="essend"]'); await page.waitForTimeout(1500);
    const sent = ESF.sent[0] || {}; const saved = (DB.app_leads.get(target.id).data.contracts || [])[0] || {};
    er.push('sent=' + (sent.lead === target.id && sent.target === 'WhatsApp'), 'savedBeforeSend=' + (saved.id === sent.cid), 'row=' + await page.$$eval('.ct-row small', (x) => x[0] && x[0].textContent.includes('PowerDoc')));
    if (shots) await page.screenshot({ path: `${OUT}/esign-sent.png`, fullPage: true });
    ESF.state[sent.cid] = { ...ESF.state[sent.cid], st: 'signed', signed: new Date().toISOString(), file: 1 };
    await page.waitForTimeout(10500); await page.click('[data-x="ctab"][data-t="overview"]'); await page.waitForTimeout(300); await page.click('[data-x="ctab"][data-t="contracts"]'); await page.waitForTimeout(2500);
    const d = DB.app_leads.get(target.id).data;
    er.push('stage=' + d.stage, 'pdDone=' + !!(d.contracts[0] || {}).pdDone, 'pdfBtn=' + !!await page.$('[data-x="esfile"]'), 'doc=' + !!((d.deal || {}).docs || []).find((x) => x.pd));
    er.push('steps=' + await page.$eval('.es-steps', (x) => x.querySelectorAll('.es-st.on').length + ':' + x.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
    if (shots) await page.screenshot({ path: `${OUT}/esign-signed.png`, fullPage: true });
    await page.evaluate(() => { location.hash = 'contracts'; }); await page.waitForTimeout(600);
    er.push('tiles=' + await page.$$eval('.es-tiles .card.kpi .val', (x) => x.map((v) => v.textContent).join('/')), 'listSteps=' + await page.$$eval('#view .ct-row .es-steps', (x) => x.length));
    if (shots) await page.screenshot({ path: `${OUT}/esign-track.png`, fullPage: true });
    res.push('ESIGN:' + er.join(',') + (errors.length > before ? ' ERR ' + errors.slice(before).join(' | ') : ''));
  }
  if (who === 'orel' && !process.env.PERF) {   // manager bulk tool: tick 2 leads, set coordinator + stage, check it persisted
    page.once('dialog', (d) => d.accept());
    await page.evaluate(() => { location.hash = 'leads'; }); await page.waitForTimeout(500);
    const ids = await page.$$eval('input[data-blk]:not([data-blk="all"])', (xs) => xs.slice(0, 2).map((x) => x.dataset.blk));
    for (const id of ids) { await page.click(`input[data-blk="${id}"]`); await page.waitForTimeout(150); }
    await page.selectOption('#blk-coord', 'shiran'); await page.selectOption('#blk-stage', 'follow');
    await page.click('[data-blkx="apply"]'); await page.waitForTimeout(1500);
    const ok = ids.length === 2 && ids.every((id) => { const d = (DB.app_leads.get(id) || {}).data || {}; return d.coord === 'shiran' && d.stage === 'follow'; });
    const all = await page.$$eval('input[data-blk]', (xs) => xs.length);
    res.push(`BULK:${ok ? 'ok' : 'FAIL'} rows=${all - 1}`);
    // SORT=1-free check: click a column header on list tables (tbl-sort.js), 2026-11-23
    { const sr = [];
      for (const [hash, col] of [['newleads', 'מתאמת'], ['newleads', 'יועץ'], ['newleads', 'מקור'], ['leads', 'מקור'], ['leads', 'סטטוס']]) {
        await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(700);
        const th = page.locator('#view table thead th.ts-h', { hasText: col }).first();
        if (!await th.count()) { sr.push(`${hash}/${col}:noth`); continue; }
        const read = () => page.evaluate((c) => { const t = document.querySelector('#view table'); const hs = [...t.tHead.rows[0].cells].map((x) => x.textContent.trim()); const i = hs.findIndex((x) => x.startsWith(c));
          return { v: [...t.tBodies[0].rows].filter((r) => !r.classList.contains('ts-grp') && r.offsetParent && r.cells.length > 1).map((r) => r.cells[i].textContent.replace(/\s+/g, ' ').trim()), g: t.querySelectorAll('tr.ts-grp').length, a: t.tHead.rows[0].cells[i].getAttribute('aria-sort') }; }, col);
        const before = await read(); await th.click(); await page.waitForTimeout(250); const up = await read();
        if (shots) await page.screenshot({ path: `${OUT}/sort-${hash}-${up.a}.png`, fullPage: true });
        await th.click(); await page.waitForTimeout(250); const dn = await read(); await th.click(); await page.waitForTimeout(250); const back = await read();
        const coll = new Intl.Collator('he', { numeric: true, sensitivity: 'base' }), sorted = (v, d) => v.every((x, i) => !i || x === '—' || v[i - 1] === '—' || coll.compare(v[i - 1], x) * d <= 0);
        sr.push(`${hash}/${col}:rows=${up.v.length},asc=${up.a === 'ascending' && sorted(up.v, 1)},desc=${dn.a === 'descending' && sorted(dn.v, -1)},groups=${up.g},back=${back.a === 'none' && back.v.join() === before.v.join()}`);
      }
      // grouping: a table with repeating sources gets one title row per source + count; sums stay last; day rows hide
      const g = await page.evaluate(async () => { const v = document.querySelector('#view'); const d = document.createElement('div');
        d.innerHTML = '<table id="tsx"><thead><tr><th>נכנס</th><th>מקור</th><th>סכום</th><th></th></tr></thead><tbody><tr><td colspan="4">יום א</td></tr>'
          + [['23/11/2026 09:00', 'פייסבוק', '₪1,200'], ['21/11/2026 10:00', 'גוגל', '₪300'], ['22/11/2026 08:00', 'פייסבוק', '₪50'], ['20/11/2026 12:00', '—', '₪9,000'], ['19/11/2026 12:00', 'גוגל', '₪10']].map((r) => '<tr>' + r.map((x) => '<td>' + x + '</td>').join('') + '<td>x</td></tr>').join('')
          + '<tr><td>סה"כ</td><td></td><td>₪10,560</td><td></td></tr></tbody></table>'; v.appendChild(d);
        await new Promise((r) => setTimeout(r, 100)); const t = document.getElementById('tsx'), rd = (c) => [...t.tBodies[0].rows].filter((r) => r.offsetParent || r.style.display !== 'none').filter((r) => !r.classList.contains('ts-hide')).map((r) => r.classList.contains('ts-grp') ? '[' + r.textContent + ']' : r.cells[c].textContent).join('|');
        const h = t.tHead.rows[0].cells; h[1].click(); const src = rd(1); h[2].click(); h[2].click(); const sum = rd(2); h[0].click(); const day = rd(0); const last = h[3].classList.contains('ts-h'); d.remove(); return { src, sum, day, last }; });
      sr.push('GROUPS=' + JSON.stringify(g));
      res.push('SORT:' + sr.join(' ')); }
    // Orel 2026-11-22: mark exactly N, then "חצי" of what is left, hand each part to one person (lead_assign), no overlap
    { const er = []; global.LA_LOG = [];
      const sel = () => page.$eval('.blk-n', (x) => parseInt(x.textContent, 10));
      const total = await page.$eval('[data-blkx="all"]', (x) => parseInt(x.textContent.replace(/\D/g, ''), 10));
      await page.fill('#blk-num', '1'); await page.press('#blk-num', 'Enter'); await page.waitForTimeout(300);
      er.push('n1=' + await sel(), 'keepNum=' + await page.$eval('#blk-num', (x) => x.value));
      const first = await page.$$eval('input[data-blk]:checked:not([data-blk="all"])', (xs) => xs.map((x) => x.dataset.blk));
      // the first in list order, skipping the 2 the bulk test above already updated in this session
      const top = (await page.$$eval('input[data-blk]:not([data-blk="all"])', (xs) => xs.map((x) => x.dataset.blk))).filter((id) => !ids.includes(id)).slice(0, 1);
      er.push('firstN=' + (first.join() === top.join()));
      page.once('dialog', (d) => d.accept());
      await page.selectOption('#blk-coord', 'shiran'); await page.click('[data-blkx="apply"]'); await page.waitForTimeout(1200);
      const A = first.every((id) => { const d = DB.app_leads.get(id).data; return d.coord === 'shiran' && d.ss === 'new' && d.asg && d.asg.to === 'shiran' && d.next.type === 'call'; });
      er.push('handA=' + A, 'calls=' + JSON.stringify(global.LA_LOG));
      await page.click('[data-blkx="half"]'); await page.waitForTimeout(300);
      const half = await sel(); er.push('half=' + half + '/' + Math.ceil((total - 3) / 2));
      const hids = await page.$$eval('input[data-blk]:checked:not([data-blk="all"])', (xs) => xs.map((x) => x.dataset.blk));
      er.push('noOverlap=' + !hids.some((id) => first.includes(id)));
      page.once('dialog', (d) => d.accept());
      await page.selectOption('#blk-rep', 'dana'); await page.click('[data-blkx="apply"]'); await page.waitForTimeout(1500);
      er.push('handB=' + (global.LA_LOG.slice(-1)[0] || []).join(':'));
      await page.click('[data-blkx="half"]'); await page.waitForTimeout(300); er.push('rest=' + await sel());
      if (shots) await page.screenshot({ path: `${OUT}/bulk-count.png`, clip: { x: 0, y: 0, width: VP.width, height: 420 } });
      res.push('BULKN:' + er.join(','));
    }
  }
  if (who === 'orel' && !DB.app_leads.has('__added')) {   // create a lead through the real UI, then check it persisted
    await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector('[data-act="newlead"]').click());
    await page.fill('#f-name', 'בדיקה חדשה'); await page.fill('#f-phone', '050-1111111');
    await page.evaluate(() => document.querySelector('#leadForm button[type=submit]').click());
    await page.waitForTimeout(1200);
    const found = [...DB.app_leads.values()].find((r) => r.data.name === 'בדיקה חדשה');
    res.push('ADD-LEAD:' + (found ? 'saved rep=' + found.data.rep + ' coord=' + found.data.coord + ' ord=' + found.data._ord : 'NOT SAVED'));
    // ליד כפול (2026-11-22): the same number again (other format) is stopped, "add anyway" saves it with a note, the card shows the chip
    { const n0 = DB.app_leads.size;
      await page.evaluate(() => document.querySelector('[data-act="newlead"]').click());
      await page.fill('#f-name', 'בדיקה כפולה'); await page.fill('#f-phone', '+972 50 111 1111');
      await page.evaluate(() => document.querySelector('#leadForm button[type=submit]').click()); await page.waitForTimeout(600);
      const warn = await page.$eval('#dupWarn', (x) => x.textContent).catch(() => ''), blocked = DB.app_leads.size === n0;
      await page.evaluate(() => document.querySelector('[data-dupadd]').click()); await page.waitForTimeout(1500);
      const dup = [...DB.app_leads.values()].find((r) => r.data.name === 'בדיקה כפולה');
      await page.evaluate((id) => location.hash = 'client-' + id, dup ? dup.id : ''); await page.waitForTimeout(800);
      const chip = await page.$eval('.dup-chip', (x) => x.textContent).catch(() => 'none');
      if (shots) await page.screenshot({ path: `${OUT}/dup-card.png` });
      res.push('DUP:' + [blocked && warn.includes('ליד כפול') ? 'warn=ok' : 'warn=FAIL ' + warn, dup ? 'added=ok' : 'added=FAIL', dup && (dup.data.notes || []).some((x) => /ליד כפול/.test(x.x)) ? 'note=ok' : 'note=FAIL', 'chip=' + chip].join(',')); }
    DB.app_leads.set('__added', { id: '__added', data: { id: '__added', rep: 'none', coord: 'none', _ord: 999 } });
  }
  if (who === 'orel' && !process.env.PERF && DB.app_leads.has('FB-NT')) {   // fast login: notes come only when the card opens, and a save keeps them all
    const before = NOTEREQ.n;
    const inPage = await page.evaluate(() => document.body.innerText.includes('הערת פיירברי 12'));
    await page.evaluate(() => { const d = document.createElement('div'); d.dataset.lead = 'FB-NT'; document.querySelector('#view').appendChild(d); d.click(); });
    await page.waitForTimeout(900);
    const shown = await page.evaluate(() => { const t = document.querySelectorAll('#drawer .tl'); return t.length ? t[t.length - 1].innerText : ''; });
    await page.fill('#d-note', 'הערה חדשה מהבדיקה');
    await page.evaluate(() => document.querySelector('[data-a="note"], [data-x="note"], [data-act="note"]')?.click());
    await page.waitForTimeout(1200);
    const n = (DB.app_leads.get('FB-NT').data.notes || []);
    res.push(`NOTES:${!inPage && NOTEREQ.n === before + 1 && shown.includes('הערת פיירברי 12') && shown.includes('הערת פיירברי 1\n') ? 'lazy-ok' : 'FAIL'} saved=${n.length} last=${(n[n.length - 1] || {}).x || ''} flags=${'_nP' in DB.app_leads.get('FB-NT').data}`);
    await page.keyboard.press('Escape');
    // the client card's notes panel lists every note (Fireberry + team + system), newest first
    await page.evaluate(() => { location.hash = 'client-FB-NT'; }); await page.waitForTimeout(1200);
    if (shots) { await page.evaluate(() => document.getElementById('cnHist')?.closest('.card')?.scrollIntoView()); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/notes-card.png` }); }
    const card = await page.evaluate(() => { const h = document.getElementById('cnHist'); return h ? h.innerText : 'NO-HIST'; });
    await page.evaluate(() => document.querySelector('[data-cnf="all"]')?.click()); await page.waitForTimeout(200);
    const all = await page.evaluate(() => document.getElementById('cnHist')?.innerText || '');
    const first = card.indexOf('הערה חדשה מהבדיקה'), fb12 = card.indexOf('הערת פיירברי 12'), fb1 = card.lastIndexOf('הערת פיירברי 1');
    const at = (DB.app_leads.get('FB-NT').data.notes || []).slice(-1)[0].at;
    res.push(`NOTES-CARD:${first >= 0 && first < fb12 && fb12 < fb1 && !card.includes('אוטו') && all.includes('אוטו') ? 'ok' : 'FAIL ' + JSON.stringify(card.slice(0, 600))} newAt=${/^\d{4}-/.test(at || '')}`);
  }
  if (process.env.VP && shots && who === 'orel') {   // phone: windows and panels
    const shot = async (n) => { await page.waitForTimeout(1100); await page.screenshot({ path: `${OUT}/x-${n}.png` }); };
    const esc = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(400); };
    await page.evaluate(() => location.hash = 'leads'); await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('[data-client]').click()); await shot('client-0');
    await page.evaluate(() => window.scrollTo(0, 800)); await shot('client-1');
    await page.evaluate(() => location.hash = 'leads'); await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('tbody tr').click()); await shot('drawer-0');
    await page.evaluate(() => { const d = document.querySelector('.drawer .dr-body, .drawer [class*=body]') || document.querySelector('.drawer'); d.scrollTop = 900; }); await shot('drawer-1');
    await esc(); await page.evaluate(() => { const c = document.querySelector('.drawer [data-x="close"], .drawer .close, .drawer button[aria-label*="סגיר"]'); if (c) c.click(); });
    await page.evaluate(() => location.hash = 'home'); await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector('[data-act="newlead"]').click()); await shot('newlead'); await esc();
    await page.click('[data-x="morenav"]'); await shot('more'); await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('[data-x="morenav"]').click()); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('#bellBtn').click()); await shot('bell'); await page.evaluate(() => document.querySelector('#bellBtn').click()); await esc();
    await page.evaluate(() => document.querySelector('#meAva').click()); await shot('me'); await page.evaluate(() => document.querySelector('#meAva').click()); await esc();
    await page.evaluate(() => location.hash = 'projects'); await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector('.pj-card').click()); await shot('proj-0');
    await page.evaluate(() => window.scrollTo(0, 800)); await shot('proj-1');
    await page.evaluate(() => window.scrollTo(0, 1600)); await shot('proj-2');
    const tb = await page.evaluate(() => { const b = [...document.querySelectorAll('#view button, #view a')].find((x) => /סיור/.test(x.textContent)); if (b) { b.click(); return b.textContent.trim(); } return null; });
    console.log('tour button:', tb); await page.waitForTimeout(2500); await shot('tour'); await esc();
  }
  const names = await page.evaluate(() => { location.hash = 'leads'; return new Promise((r) => setTimeout(() => r(document.querySelector('#view').innerText), 500)); });
  res.push('SEES-NEW-LEAD:' + names.includes('בדיקה חדשה'));
  if (who === 'tohar') {   // office manager (0058): manager-only screens bounce to her first screen; no money tabs in the client card
    const land = [];
    for (const h of ['home', 'kpi', 'pay', 'team', 'paymodel', 'insights', 'finplan', 'mydash', 'targets', 'weekly', 'newleads', 'data', 'marketing', 'meta', 'feas', 'qedit', 'reactivate', 'trk', 'automations']) {
      await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(250);
      land.push(h + '>' + await page.evaluate(() => document.querySelector('#nav a.on')?.getAttribute('href')?.slice(1) || '?'));
    }
    const lid = [...DB.app_leads.keys()].find((k) => k !== '__added');
    await page.evaluate((id) => { location.hash = 'client-' + id; }, lid); await page.waitForTimeout(500);
    const tabs = await page.$$eval('.ctabs [data-t]', (b) => b.map((x) => x.dataset.t).join(','));
    const money = await page.evaluate(() => [...document.querySelectorAll('.cc-stats small')].map((x) => x.textContent).join('/'));
    const pdLink = await page.evaluate(() => !!document.querySelector('[data-x="esadmin"]'));
    const bnav = await page.evaluate(() => [...document.querySelectorAll('.bnav a, #bnav a')].map((a) => a.getAttribute('href')).join(','));
    res.push('OFFICE:' + land.join(' ') + ' | tabs=' + tabs + ' | stats=' + money + ' | pdAdmin=' + pdLink + ' | bnav=' + bnav);
  }
  if (process.env.FZ && who === 'orel') {   // ניתוח כדאיות (Orel 2026-11-24): stages, ID card, developer finances, renewal numbers, Yad2 rent, comps
    const OUTF = process.env.FZ_OUT || OUT;
    await page.evaluate(() => { location.hash = 'feas'; }); await page.waitForTimeout(700);
    const score = () => page.evaluate(() => { const r = document.querySelector('.fz-hero .fz-rv'); return r ? r.textContent : '?'; });
    const s0 = await score();
    const secs = await page.$$eval('[data-fz-sec]', (d) => d.map((x) => x.dataset.fzSec).join(','));
    await page.screenshot({ path: OUTF + '/fz-top.png', fullPage: false });
    // open every section
    await page.evaluate(() => document.querySelectorAll('[data-fz-sec]').forEach((d) => { d.open = true; })); await page.waitForTimeout(200);
    await page.click('[data-fz="stg"][data-i="0"]'); await page.waitForTimeout(300);
    const stg = await page.$eval('[data-fz-sec="stg"] summary b', (b) => b.textContent);
    const setX = async (path, v) => { await page.fill(`[data-fz-x="${path}"]`, String(v)); await page.dispatchEvent(`[data-fz-x="${path}"]`, 'change'); await page.waitForTimeout(150); };
    await setX('idc.contractor', 'עמרם אברהם'); await setX('idc.floorDiff', '10,000');
    const idc = await page.$eval('[data-fz-sec="idc"] summary b', (b) => b.textContent);
    for (const [k, v] of [['cap', 281], ['cash', 60], ['cr', 1.35], ['de', 2.1], ['rev1', 150], ['rev2', 180], ['rev3', 210], ['np1', 12], ['np2', -10.25], ['np3', 16.3]]) await setX('fin.' + k, v);
    const s1 = await score();
    for (const [k, v] of [['pop', 200000], ['exec', 2500], ['permits', 1200], ['done', 900], ['planned', 5000]]) await setX('ur.' + k, v);
    const s2 = await score();
    await setX('rent.4.y2', 6400); await setX('rent.4.md', 5600);
    const gap = await page.$eval('.fz-rr:nth-of-type(2) .fz-gap', (g) => g.textContent).catch(() => '?');
    const s3 = await score();
    const finEv = await page.$$eval('[data-fz-sec="fin"] .fz-ul li', (l) => l.map((x) => x.textContent).join(' | '));
    await page.screenshot({ path: OUTF + '/fz-full.png', fullPage: true });
    await page.click('[data-fz="vmode"][data-v="zero"]'); await page.waitForTimeout(300); const sZ = await score();
    const irr = await page.$eval('.fz-irr b', (b) => b.textContent);
    await page.click('[data-fz="vmode"][data-v="mkt"]'); await page.waitForTimeout(300);
    await page.waitForTimeout(2500); await page.reload(); await page.waitForTimeout(2500); await page.evaluate(() => { location.hash = 'feas'; }); await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelectorAll('[data-fz-sec]').forEach((d) => { d.open = true; }));
    const kept = await page.evaluate(() => ['idc.contractor', 'fin.cap', 'ur.pop', 'rent.4.y2'].map((k) => (document.querySelector(`[data-fz-x="${k}"]`) || {}).value).join('/') + '/' + (document.querySelector('[data-fz-sec="stg"] summary b') || {}).textContent + '/score=' + (document.querySelector('.fz-hero .fz-rv') || {}).textContent);
    // nadlan.gov.il paste (26.11): deals table + rent tab, partial deal skipped, rent median per rooms
    const NAD = "מספר סידורי\tכתובת\tשטח במ\"ר\tתאריך העסקה\tמחיר העסקה\tגוש/חלקה/תת-חלקה\tסוג נכס\tחדרים\tקומה\tמגמת שינוי\t\n1\tעין גדי 4\t40.7\t13/10/2026\t\n~ ₪2,880,000\nעסקה בחלקים\n\t7127-86-30\tדירה בבית קומות\t2\tחמישית\t\t\n\n2\tהערבה 18\t62.4\t01/09/2026\t1,670,000 ₪\t7127-32-71\tדירה בבית קומות\t3\tחמישית\t\n51.8% ב 6.2 שנים\n\t\n\n3\tאילת 70\t59.5\t13/07/2026\t1,615,000 ₪\t7127-53-33\tדירה בבית קומות\t3\tרביעית\t\n\t\n\nמחיר השכרה חציוני שנתי\n\nמשוקלל כלל החדרים: 4,100 ₪\n\n3 חדרים: 4,250 ₪\n\n4 חדרים: 6,000 ₪\n";
    const cp0 = await page.$$eval('.fz-cp', (d) => d.length);
    await page.click('[data-fz="paste"]'); await page.waitForTimeout(200); await page.fill('[data-fz-paste]', NAD); await page.click('[data-fz="pastego"]'); await page.waitForTimeout(400);
    const nadToast = await page.evaluate(() => [...document.querySelectorAll('.toast,[class*="toast"]')].map((t) => t.textContent).join(' ').slice(0, 200));
    await page.evaluate(() => document.querySelectorAll('[data-fz-sec]').forEach((d) => { d.open = true; }));
    const nad = await page.evaluate(() => (document.querySelectorAll('.fz-cp').length) + '/gv4=' + (document.querySelector('[data-fz-x="rent.4.gv"]') || {}).value + '/gv3=' + (document.querySelector('[data-fz-x="rent.3.gv"]') || {}).value + '/src=' + ((document.querySelector('.fz-hero') || {}).textContent || '').includes('חציון'));
    await page.click('[data-fz="paste"]'); await page.fill('[data-fz-paste]', NAD); await page.click('[data-fz="pastego"]'); await page.waitForTimeout(400);
    const nad2 = await page.$$eval('.fz-cp', (d) => d.length);
    res.push(`FZNAD:before=${cp0},after=${nad},again=${nad2},toast=${nadToast}`);
    await page.screenshot({ path: OUTF + '/fz-nadlan.png', fullPage: true });
    // AI: new analysis from a name + files (fake fz-ai)
    await page.evaluate(() => { location.hash = 'feas'; }); await page.waitForTimeout(500);
    await page.click('[data-fz="new"]'); await page.waitForTimeout(300);
    await page.fill('[data-fz-n="name"]', 'פרויקט AI'); await page.dispatchEvent('[data-fz-n="name"]', 'input');
    const XLSXbuf = await page.evaluate(() => { const ws = XLSX.utils.aoa_to_sheet([['בניין', 'קומה', 'דירה', 'חדרים', 'שטח', 'דוח 0', 'מחיר קבוצה'], [1, 2, 5, 4, 100, 2600000, 2300000], [1, 3, 9, 5, 120, 3100000, 2750000]]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'מחירון'); return Array.from(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))); });
    await page.setInputFiles('[data-fz-ainew]', [{ name: 'מחירון.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(XLSXbuf) }, { name: 'בקשה.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }, { name: 'מצגת.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(13e6, 65) }]);
    await page.waitForTimeout(400); await page.click('[data-fz="aicreate"]'); await page.waitForTimeout(4000);
    const ai = await page.evaluate(() => ({ pend: (document.querySelector('.fz-aic .chip') || {}).textContent, tags: document.querySelectorAll('.fz-ai').length, units: (document.querySelector('.fz-t tbody') || { children: [] }).children.length,
      score: (document.querySelector('.fz-hero .fz-rv') || {}).textContent, comps: document.querySelectorAll('.fz-cp').length }));
    await page.evaluate(() => document.querySelectorAll('[data-fz-sec]').forEach((d) => { d.open = true; }));
    await page.screenshot({ path: OUTF + '/fz-ai.png', fullPage: true });
    await page.click('[data-fz="aiok"]'); await page.waitForTimeout(300);
    const after = await page.evaluate(() => document.querySelectorAll('.fz-ai').length + '/aix=' + document.querySelectorAll('.fz-aix').length + '/box=' + document.querySelectorAll('.fz-aicf .fz-aicr').length);
    res.push(`FZAI:calls=${(global.FZAI || []).join(',')},pend=${ai.pend},tags=${ai.tags},units=${ai.units},score=${ai.score},comps=${ai.comps},afterOk=${after},hint=${global.FZHINT}`);
    res.push(`FZ:s0=${s0},secs=${secs},stg=${stg},idc=${idc},afterFin=${s1},afterUR=${s2},gap=${gap},afterRent=${s3},zeroMode=${sZ},irrZero=${irr},kept=${kept},fin=${finEv}`);
  }
  if (process.env.SDSHOT && who === 'snir') {   // Snir's dashboard (Orel 25/11): prep, waiting for a planning meeting, board cleanup; desktop + phone
    await page.evaluate(() => { location.hash = 'mydash'; }); await page.waitForTimeout(2500);
    const a = await page.evaluate(() => ({ prep: !!document.querySelector('.sd-prep'), wait: document.body.innerText.includes('ממתינים לפגישת תכנון'), stale: !!document.querySelector('.sd-stale'), acc: document.body.innerText.includes('רואי חשבון'), wide: document.documentElement.scrollWidth > innerWidth + 2 }));
    await page.screenshot({ path: `${OUT}/sd-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(800);
    const m = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth + 2, over: [...document.querySelectorAll('#view *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 2 && getComputedStyle(e).position !== 'fixed').slice(0, 6).map((e) => e.className || e.tagName) }));
    await page.screenshot({ path: `${OUT}/sd-phone.png`, fullPage: true });
    res.push(`SDSHOT:${JSON.stringify(a)} phone=${JSON.stringify(m)}`);
  }
  await page.waitForTimeout(600);
  await page.close();
  return { who, views: res, errors };
}

(async () => {
  const browser = await chromium.launch(process.env.PUSH ? { channel: 'chromium' } : process.env.MR ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } : {});   // new headless: grants notifications
  const shots = process.argv.includes('--shots');
  const seedNT = () => DB.app_leads.set('FB-NT', { id: 'FB-NT', data: { id: 'FB-NT', name: 'ליד הערות', rep: 'dana', coord: 'shiran', stage: 'contact', source: 'fb', _ord: 5,
    next: { d: 0, type: 'call', text: '' }, created: 3, touch: 5, notes: Array.from({ length: 12 }, (_, i) => ({ t: '2026-11-0' + ((i % 9) + 1), x: 'הערת פיירברי ' + (i + 1), ch: 'fb', fbId: 'N' + i, at: '2026-11-01T10:0' + (i % 10) + ':00Z' })).concat([{ t: 'עכשיו', x: 'אוטו', auto: 'x' }]) } });
  for (const who of (process.env.WHO ? process.env.WHO.split(',') : ['orel', 'mor', 'tamara', 'shon', 'snir'])) {
    if (process.env.NOTES && DB.app_state.size && !DB.app_leads.has('FB-NT')) seedNT();
    if (process.env.PERF && /2$/.test(who)) {   // scale test: clone the sample leads to PERF rows, then time the heavy screens
      const base = [...DB.app_leads.values()].filter((r) => r.id !== '__added'); const n = +process.env.PERF;
      for (let i = 0; DB.app_leads.size < n; i++) { const b = base[i % base.length]; const id = 'FB-P' + i;
        DB.app_leads.set(id, { id, data: { ...JSON.parse(JSON.stringify(b.data)), id, fb: { id: 'P' + i, createdAt: '2025-01-01T10:00:00Z' }, meet: i % 5 ? null : { date: new Date(Date.now() + ((i * 37) % 800 - 400) * 864e5).toISOString().slice(0, 10), time: ['10:00', '13:00', '17:30', '19:00'][i % 4], dur: 60, type: 'office', with: ['dana', 'yossi', 'shiran', 'omer'][i % 4], fbStatus: String([1, 2, 3, 9, 10][i % 5]), title: '' }, _ts: Date.now() - 2 * 864e5, stage: ['new','lost','invalid','meeting','contact'][i % 5], _ord: 1000 + i, ...(process.env.FPPERF && i >= 20 ? { fp: undefined } : {}) } }); }
    }
    const r = await persona(browser, who.replace(/2$/, ''), shots);
    console.log(`\n== ${who}: ${r.views.join('  ')}`);
    if (r.errors.length) console.log('ERRORS:\n  ' + [...new Set(r.errors)].slice(0, 15).join('\n  '));
    console.log(`patches=${PATCHES.n} db: state=${DB.app_state.size} leads=${DB.app_leads.size} events=${DB.app_events.size}`);
  }
  await browser.close();
})();
