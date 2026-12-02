// HOOK for e2e.cjs (live-sync.js): WHO=orel,tamara,shon HOOK=live/test/live-sync.cjs node live/test/e2e.cjs <outdir> --shots
// A Fireberry lead for Tamara (coord 'shiran') enters while the page is open -> orel (manager) + tamara get the banner, shon
// does not (the fake server hides it from him, like RLS). An existing lead renamed on the server shows after the ⟳ button.
const path = require('path');
module.exports = async (page, out, errors) => {
  const who = global.LS_N = (global.LS_N || 0) + 1;
  const log = (...a) => console.log('LSYNC', who, ...a);
  const DB = global.FAKE_DB;
  const W = (ms = 600) => page.waitForTimeout(ms);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await W(1200);
  log('button', !!(await page.$('#syncBtn')));
  const ilNow = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T') + 'Z';
  const id = 'FB-LS' + who, now = new Date().toISOString();
  DB.app_leads.set(id, { id, updated_at: now, data: { id, name: 'ליד בדיקה רענון ' + who, phone: '050-1112223', rep: null, coord: 'shiran', stage: 'new', source: 'fb', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: 0, touch: 0, notes: [], _ts: Date.now(), fb: { id: 'LS' + who, createdAt: ilNow, srcName: 'פייסבוק' } } });
  // an old lead that is far from new (2025), renamed on the server: no banner, shows after refresh
  const old = [...DB.app_leads.values()].find((r) => r.data && r.data.coord === 'shiran' && !r.id.startsWith('FB-LS') && r.id !== '__added');
  if (old) DB.app_leads.set(old.id, { ...old, updated_at: new Date().toISOString(), data: { ...old.data, name: 'שם חדש מהשרת ' + who } });
  await page.waitForFunction(() => { const b = document.getElementById('nlAlert'); return b && b.classList.contains('show'); }, null, { timeout: 45000 }).catch(() => {});
  const ban = await page.evaluate(() => { const b = document.getElementById('nlAlert'); return b && b.classList.contains('show') ? b.innerText.replace(/\s+/g, ' ') : null; });
  log('banner', ban);
  if (process.argv.includes('--shots') && ban) await page.screenshot({ path: path.join(out, `ls-banner-${who}.png`) });
  log('in list without reload', await page.evaluate((x) => document.getElementById('view').innerText.includes(x), 'ליד בדיקה רענון ' + who));
  if (ban) { await page.click('[data-nla="open"]').catch(() => {}); await W(900); log('open ->', await page.evaluate(() => location.hash)); }
  // manual refresh
  if (old) DB.app_leads.set(old.id, { ...DB.app_leads.get(old.id), updated_at: new Date().toISOString(), data: { ...DB.app_leads.get(old.id).data, name: 'שם שני מהשרת ' + who } });
  await page.evaluate(() => { location.hash = 'leads'; }); await W(900);
  await page.click('#syncBtn'); await W(1500);
  log('toast', await page.$eval('#toast', (x) => x.textContent), '| renamed shown', old ? await page.evaluate((x) => document.getElementById('view').innerText.includes(x), 'שם שני מהשרת ' + who) : 'no old lead');
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, `ls-after-refresh-${who}.png`) });
  log('errors', errors.join(' | ').slice(0, 500));
};
