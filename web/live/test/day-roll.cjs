// HOOK for e2e.cjs (Orel 2026-11-29: counters reset at midnight): WHO=orel HOOK=live/test/day-roll.cjs node live/test/e2e.cjs <outdir>
// checks the day guard sees the same day as TODAY_ISO (no reload loop), then moves the clock past midnight and expects one reload.
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('DAYROLL', ...a);
  let loads = 0; page.on('load', () => loads++);
  await page.waitForTimeout(2500);
  log('loads before', loads);
  await page.evaluate(() => { const D = Date; const shift = 26 * 3600e3; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + shift); } static now() { return D.now() + shift; } }; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(4000);
  log('loads after day change', loads);
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
