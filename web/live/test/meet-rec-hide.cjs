// HOOK for e2e.cjs (Orel 1/12): X hides the recording bar (recording goes on), the corner dot brings it back;
// after a page refresh the recording can be continued (same id, parts go on) or saved / deleted.
// MR=1 WHO=orel HOOK=live/test/meet-rec-hide.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MRH', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  const txt = (sel) => page.$eval(sel, (b) => b.innerText.replace(/\s+/g, ' ').trim()).catch(() => 'MISSING');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB;
  const lead = [...DB.app_leads.values()].find((r) => r.id !== '__added' && r.data && r.data.name).id;
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead); await W(1500);
  await page.click('.mr-a'); await page.waitForSelector('#mrBar', { timeout: 8000 }).catch(() => {}); await W(1500);
  log('bar', await txt('#mrBar'));
  if (shots) await page.$eval('#mrBar', (b) => b.scrollIntoView()).then(() => page.screenshot({ path: path.join(out, 'mrh-1-bar.png') }));
  await page.click('#mrBar [data-mrx="hide"]'); await W(500);
  log('hidden: bar', !!(await page.$('#mrBar')), '| mini', !!(await page.$('#mrMini')), '| header btn', await txt('.mr-a'), '| card', await txt('.mr-card'));
  if (shots) await page.screenshot({ path: path.join(out, 'mrh-2-hidden.png') });
  await page.click('#mrMini'); await W(400);
  log('shown again', await txt('#mrBar'));
  log('waiting 32 s for the first part…'); await W(32000);
  log('parts before reload', JSON.stringify((global.MRF.parts || []).map((x) => x.name)));
  page.once('dialog', (d) => d.accept().catch(() => {}));
  await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead); await W(4000);
  log('after reload bar', await txt('#mrBar'));
  log('after reload card', await txt('.mr-card'));
  if (shots) await page.screenshot({ path: path.join(out, 'mrh-3-after-reload.png') });
  await page.click('#mrBar [data-mrx="resume"]'); await W(2000);
  log('resumed bar', await txt('#mrBar'));
  await W(3000);
  await page.click('#mrBar [data-mrx="stop"]');
  await page.waitForFunction(() => !document.getElementById('mrBar'), null, { timeout: 15000 }).catch(() => {}); await W(1200);
  const F = global.MRF;
  log('parts', JSON.stringify(F.parts.map((x) => x.name)), '| recs', JSON.stringify(F.recs.map((r) => ({ id: r.id.slice(-2), st: r.st, parts: r.parts, secs: r.secs }))));
  log('local left', await page.evaluate(() => localStorage.getItem('myside-mr-cur')));
  // second: reload, then save from the card
  await page.click('.mr-a'); await W(32500);
  await page.reload(); await page.waitForSelector('#app:not([hidden])'); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead); await W(4000);
  await page.click('.mr-card [data-mrx="cfin"]'); await W(1500);
  log('saved from card: bar', !!(await page.$('#mrBar')), '| recs', JSON.stringify(F.recs.map((r) => ({ id: r.id.slice(-2), st: r.st, parts: r.parts }))));
  log('errors', errors.join(' | ').slice(0, 600));
};
