// HOOK for e2e.cjs (0122): WHO=orel,tamara HOOK=live/test/gbusy.cjs node live/test/e2e.cjs <outdir> --shots
// Orel's Google events in our calendar: Orel sees the title, Tamara only "תפוס ביומן Google"; never counted as a meeting.
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.GB_N = (global.GB_N || 0) + 1, who = ['orel', 'tamara'][n - 1], log = (...a) => console.log('GB', who, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.evaluate(() => { location.hash = '#cal'; }); await W(2500);
  const r = await page.evaluate(() => [...document.querySelectorAll('.cal-e')].map((b) => b.getAttribute('title') + ' || ' + b.textContent.trim()).filter((t) => /Google|רופא|חופש/.test(t)));
  log('dom', JSON.stringify(r));
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, `gbusy-${who}.png`) });
  log('errors', errors.join(' | ').slice(0, 400));
};
