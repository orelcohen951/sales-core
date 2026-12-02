// Screenshot the demo and the live build on the same screens (manager), for a 1:1 comparison.
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs');
const OUT = '/tmp/cmp'; fs.mkdirSync(OUT, { recursive: true });
const views = process.argv.slice(2);
(async () => {
  const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1400, height: 900 } });
  const d = await ctx.newPage(); await d.route(/^https?:/, (r) => r.abort());
  await d.goto('file://' + path.resolve('live/demo-source.html'));
  await d.fill('#lu', 'orel'); await d.fill('#lp', '1234'); await d.click('#loginForm button[type=submit]');
  await d.waitForTimeout(800); await d.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  for (const v of views) { await d.evaluate((v) => location.hash = v, v); await d.waitForTimeout(1200); await d.screenshot({ path: `${OUT}/demo-${v}.png` }); }
  await br.close();
})();
