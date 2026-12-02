// HOOK for e2e.cjs (0185 everyone renames a client): GSRCH=1 WHO=mor HOOK=live/test/lead-rename.cjs node live/test/e2e.cjs <outdir>
// 1) someone else's client from the search (read only card): ✎ works, nothing else is saved  2) one of their own clients
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('LR', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await W(4000);
  await page.fill('#gsHomeQ', ''); await page.click('#gsHomeQ'); await page.type('#gsHomeQ', 'סתיו', { delay: 15 }); await W(2500);
  if (!(await page.$('#gsPop .gs-row[data-gs="FB-GS2"]'))) { log('FAIL: other person row not shown'); return; }
  await page.click('#gsPop .gs-row[data-gs="FB-GS2"]'); await W(1800);
  const D = (id) => global.FAKE_DB.app_leads.get(id).data;
  log('ro', await page.evaluate(() => document.body.classList.contains('sa-ro')), 'btn', !!(await page.$('.cc-nm [data-lrn="open"]')));
  await page.click('.cc-nm [data-lrn="open"]'); await W(400);
  await page.screenshot({ path: path.join(out, 'lr-edit.png') });
  await page.fill('.cc-nm input[data-lrn="in"]', '  סתיו   כהן בדיקה '); await page.keyboard.press('Enter'); await W(1500);
  log('other: h1', await page.$eval('.cc-nm h1', (h) => h.textContent.replace('✎', '').trim()), 'server', D('FB-GS2').name, 'calls', JSON.stringify(global.LREN || []), 'other saves', JSON.stringify(global.LSAVE || []));
  await page.screenshot({ path: path.join(out, 'lr-after.png') });
  // Esc cancels
  await page.click('.cc-nm [data-lrn="open"]'); await W(300); await page.fill('.cc-nm input[data-lrn="in"]', 'לא נשמר'); await page.keyboard.press('Escape'); await W(500);
  log('esc: h1', await page.$eval('.cc-nm h1', (h) => h.textContent.replace('✎', '').trim()), 'calls', (global.LREN || []).length);
  // own client
  const own = (await page.evaluate(() => window.__saDbg().mine)).find((id) => global.FAKE_DB.app_leads.has(id));
  if (!own) { log('own: no fake-server client for this persona, skipped'); log('errors', errors.length); return; }
  await page.evaluate((id) => { location.hash = '#client-' + id; }, own); await W(1800);
  log('own', own, await page.evaluate(() => location.hash), !!(await page.$('.cc-nm h1'))); await page.screenshot({ path: path.join(out, 'lr-own0.png') });
  await page.click('.cc-nm [data-lrn="open"]'); await W(300); await page.fill('.cc-nm input[data-lrn="in"]', 'שם חדש לבדיקה'); await page.click('.cc-nm [data-lrn="ok"]'); await W(3500);
  log('own toast', await page.$eval('#toast', (t) => t.textContent), 'h1', await page.$$eval('.cc-nm h1', (h) => h.map((x) => x.textContent.replace('✎', '').trim())), 'server', (global.FAKE_DB.app_leads.get(own) || {}).data?.name);
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
