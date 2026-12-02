// HOOK for e2e.cjs (Orel 30/11): status 12 "בקשה לשת״פ" only for Tamara (and managers): status list, leads filter, bulk change.
// WHO=tamara HOOK=live/test/ss-collab.cjs node live/test/e2e.cjs <outdir> --shots   (and WHO=mor / WHO=orel)
const path = require('path');
module.exports = async (page, out, errors) => {
  const W = (ms = 600) => page.waitForTimeout(ms), shots = process.argv.includes('--shots'), r = {};
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  await go('leads');
  r.bar = await page.$$eval('[data-s]', (x) => x.map((y) => y.textContent.trim().replace(/\s+/g, ' ')).slice(-3));
  r.bulk = await page.$$eval('#blk-stage option', (x) => x.map((y) => y.textContent).slice(-2)).catch(() => 'no bulk');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  if (ids.length) {
    await go('client-' + ids[0]);
    await page.click('.ss-dd > summary'); await W(300);
    r.options = await page.$$eval('.ss-pop [data-ccss]', (x) => x.map((y) => y.textContent.trim()).slice(-3));
    if (shots) await page.screenshot({ path: path.join(out, 'ss-collab-pick.png') });
    if (r.options.some((o) => o.includes('שת'))) { await page.click('[data-ccss="collab"]'); await W(1500); const x = global.FAKE_DB.app_leads.get(ids[0]); r.saved = x ? (x.data || x).ss : 'nodb:' + ids[0]; r.lbl = await page.$eval('.ss-dd > summary b', (y) => y.textContent).catch(() => '?'); }
  }
  console.log('SSC', JSON.stringify(r), 'errors', JSON.stringify(errors.filter((e) => !/403|Failed to load/.test(e)).slice(0, 3)));
};
