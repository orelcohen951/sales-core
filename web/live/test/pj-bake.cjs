// HOOK for e2e.cjs (pj-bake.js, 0196): every baked apartment type gets the "סיור ריאליסטי" button in its 3D tour,
// the viewer loads the files from public Storage pj-tours/<project>-<type>/, renders, pickers change the materials.
//   TB_ROOT=<folder with rayk1-3D/ psk1-T1/ ...> WHO=orel HOOK=live/test/pj-bake.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), log = (...a) => console.log('TB', ...a), shots = process.argv.includes('--shots');
  const proj = process.env.TB_PROJ || 'rayk1';
  await page.evaluate((p) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'proj-' + p; }, proj); await W(1500);
  const tb = await page.$('[data-x="projtab"][data-t="tour"]'); if (tb) { await tb.click(); await W(1800); }
  await page.waitForSelector('.pj-tools [data-t="bake"]', { timeout: 20000 }).catch(() => {});
  const btn = await page.$('.pj-tools [data-t="bake"]');
  log('button', btn ? await btn.innerText() : 'NONE');
  if (!btn) { log('errors', JSON.stringify(errors.slice(0, 8))); return; }
  await btn.click();
  await page.waitForFunction(() => document.querySelector('.pjb')?.dataset.ready === '1', null, { timeout: 180000 }).catch(() => {});
  log('ready', await page.$eval('.pjb', (x) => x.dataset.ready || 'no'));
  log('files', JSON.stringify((global.TBF || {}).req || []));
  await W(3000);
  log('canvas', await page.$eval('.pjb-c', (c) => c.width + 'x' + c.height));
  if (shots) await page.screenshot({ path: path.join(out, 'tb-walk.png') });
  await page.click('.pjb-pt'); await page.click('.pjb-sw[data-g="w"] button[data-i="3"]'); await page.click('.pjb-sw[data-g="k"] button[data-i="1"]'); await W(1200);
  log('picked', await page.$$eval('.pjb-nm', (x) => x.map((e) => e.innerText).join(' | ')));
  if (shots) await page.screenshot({ path: path.join(out, 'tb-picked.png') });
  await page.click('.pjb-pt');
  await page.click('.pjb-modes [data-m="doll"]'); await W(2000); if (shots) await page.screenshot({ path: path.join(out, 'tb-doll.png') });
  await page.click('.pjb-modes [data-m="tour"]'); await W(3000); if (shots) await page.screenshot({ path: path.join(out, 'tb-tour.png') });
  await page.setViewportSize({ width: 390, height: 844 }); await page.click('.pjb-modes [data-m="walk"]'); await W(2000); if (shots) await page.screenshot({ path: path.join(out, 'tb-phone.png') });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.keyboard.press('Escape'); await W(300);
  log('closed', await page.$('.pjb') ? 'NO' : 'yes');
  log('errors', JSON.stringify(errors.filter((e) => !/favicon/.test(e)).slice(0, 8)));
};
