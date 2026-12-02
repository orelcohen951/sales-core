// HOOK for e2e.cjs (Orel 30/11): statuses 10 "פגישה לאור" and 11 "תכנון פיננסי בלבד" in the status list.
// WHO=orel HOOK=live/test/ss-new.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const W = (ms = 600) => page.waitForTimeout(ms), shots = process.argv.includes('--shots'), r = {};
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  await go('leads');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  await go('client-' + ids[0]);
  const lbl = () => page.$eval('.ss-dd > summary b', (x) => x.textContent);
  const saved = async () => { await W(1500); const x = global.FAKE_DB.app_leads.get(ids[0]); const l = x && (x.data || x); return l && l.ss; };
  await page.click('.ss-dd > summary'); await W(300);
  r.options = await page.$$eval('.ss-pop [data-ccss]', (x) => x.map((y) => y.textContent.trim().replace(/\s+/g, ' ')));
  if (shots) await page.screenshot({ path: path.join(out, 'ss-new-pick.png') });
  await page.click('[data-ccss="ormeet"]'); await W(500);
  r.afterOr = [await lbl(), await saved()];
  await page.click('.ss-dd > summary'); await W(300); await page.click('[data-ccss="fponly"]'); await W(500);
  r.afterFp = [await lbl(), await saved()];
  await go('leads');
  r.bar = await page.$$eval('[data-s]', (x) => x.map((y) => y.textContent.trim().replace(/\s+/g, ' ')).slice(-4));
  if (shots) await page.screenshot({ path: path.join(out, 'ss-new-bar.png') });
  console.log('SSN', JSON.stringify(r), 'errors', JSON.stringify(errors.filter((e) => !/403|Failed to load/.test(e)).slice(0, 3)));
};
