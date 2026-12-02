// HOOK: WHO=orel,tamara HOOK=live/test/owner-drawer.cjs node live/test/e2e.cjs <out> --shots : the quick card (drawer) has the button and it works
const path = require('path');
module.exports = async (page, out) => {
  const step = global.OD_N = (global.OD_N || 0) + 1; if (step === 1) return;
  const log = (...a) => console.log('OWNERDRAWER', ...a), W = (ms = 600) => page.waitForTimeout(ms), DB = global.FAKE_DB;
  const row = [...DB.app_leads.values()].find((r) => r.data && r.data.coord === 'shiran' && r.data.rep !== 'dana'); if (!row) return log('no lead');
  await page.evaluate((x) => { const a = document.createElement('a'); a.dataset.lead = x; a.id = 'odTest'; a.textContent = 'x'; document.querySelector('#view').appendChild(a); }, row.id); await page.click('#odTest'); await W(1200);
  log('drawer button', await page.$eval(`#drawer [data-la-one="${row.id}"]`, (x) => x.textContent.trim()).catch(() => 'NONE'));
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'owner-drawer.png') });
  await page.click(`#drawer [data-la-one="${row.id}"]`); await W(400);
  await page.check('input[name="laTo"][value="dana"]'); await page.click('[data-la="yes"]'); await W(1500);
  const d = DB.app_leads.get(row.id).data; log('after rep', d.rep, 'asg', d.asg && d.asg.to);
  log('drawer now', await page.$eval('#drawer .kv', (x) => x.textContent.replace(/\s+/g, ' ')).catch(() => '-'));
};
