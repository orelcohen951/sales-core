// HOOK (Orel 1/12): "מוצרים בעסקה" shows on every client card, any stage. WHO=orel,tamara HOOK=live/test/prod-always.cjs node live/test/e2e.cjs <out>
module.exports = async (page, out) => {
  const R = {}; page.on('pageerror', (e) => console.log('STACK', String(e.stack).slice(0, 300)));
  const ids = await page.evaluate(() => [...(global = window, document.querySelectorAll('[data-id]'))].length);
  const leads = (global.FAKE_DB && [...global.FAKE_DB.app_leads.values()].map((r) => [r.id, r.data.stage]).slice(0, 6)) || [];
  for (const [id, st] of leads) { await page.evaluate((x) => { location.hash = 'client-' + x; }, id); await page.waitForTimeout(700);
    R[id + ':' + st] = await page.evaluate(() => !!document.querySelector('.prod-card')); }
  if (process.argv.includes('--shots')) await page.screenshot({ path: out + '/prod-card.png', fullPage: false });
  console.log('PROD', JSON.stringify(R));
};
