// HOOK for e2e.cjs (0193 a meeting set with me makes the client mine): MWT=1 WHO=mor HOOK=live/test/meet-with.cjs node live/test/e2e.cjs <outdir>
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MW', ...a); const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'leads'; }); await W(2500);
  log('dbg', JSON.stringify(await page.evaluate(() => { const d = window.__saDbg(); return d; })));
  log('in my list', await page.evaluate(() => document.getElementById('view').innerText.includes('תמר פגישה')), 'mine', JSON.stringify(await page.evaluate(() => window.__saDbg().mine.filter((x) => x === 'FB-MW1'))));
  await page.evaluate(() => { location.hash = 'client-FB-MW1'; }); await W(2500);
  log('hash', await page.evaluate(() => location.hash), 'card has name', await page.evaluate(() => document.getElementById('view').innerText.includes('תמר פגישה')), 'read only', await page.evaluate(() => document.body.classList.contains('sa-ro')));
  await page.screenshot({ path: path.join(out, 'mw-card.png') });
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
