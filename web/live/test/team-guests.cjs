// HOOK for e2e.cjs (0130 + 0164 guests): WHO=orel HOOK=live/test/team-guests.cjs node live/test/e2e.cjs <outdir> --shots
// Orel books "ישיבת צוות" with Tohar + Mor: it shows in each participant's column, is not counted as a meeting, can be cancelled.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('TM', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.evaluate(() => { location.hash = '#cal'; }); await W(2000);
  const head0 = await page.$eval('.head p', (p) => p.textContent).catch(() => '?');
  await page.click('[data-x="imtnew"]'); await W();
  await page.click('[data-x="imtkind"][data-k="training"]'); await W(300);
  await page.fill('#imtTitle', 'ישיבת צוות שבועית'); await W(200);
  await page.click('[data-x="imtwho"][data-w="tohar"]'); await W(200);
  await page.click('[data-x="imtwho"][data-w="dana"]'); await W(200);
  const day = await page.$$eval('[data-x="imtdate"]', (b) => b[b.length - 1].dataset.d); await page.click(`[data-x="imtdate"][data-d="${day}"]`); await W(300);
  await page.selectOption('#imtT', '10:00'); await W(300);
  await page.selectOption('#imtDur', '90'); await W(300);
  await page.fill('#imtGuests', 'bad@, ok@x.com'); await W(200);
  log('bad hint', await page.$eval('.tmb .fbk-gerr', (x) => !x.hidden && x.textContent));
  await page.fill('#imtGuests', 'Sup@Vendor.co.il, ok@x.com'); await W(200);
  log('count hint', await page.$eval('.tmb .imt-gn', (x) => !x.hidden && x.textContent), 'box index', await page.$$eval('.tmb > *', (a) => a.findIndex((x) => x.classList.contains('fbk-gbox'))));
  if (shots) await page.screenshot({ path: path.join(out, 'tm-form.png') });
  log('btn', await page.$eval('[data-x="imtok"]', (b) => b.textContent.trim()));
  await page.click('[data-x="imtok"]'); await W(2500);
  log('sent', JSON.stringify((global.TMF || []).map((x) => x.q)));
  log('guests', JSON.stringify(global.TMG || []), 'toast', await page.textContent('#toast'));
  await page.click('[data-x="calmode"][data-m="week"]').catch(() => {}); await W(500);
  await page.click('[data-x="calwho"][data-w="all"]').catch(() => {}); await W(800);
  const ev = await page.$$eval('.cal-e.k-imeet', (b) => b.map((x) => x.textContent.trim()));
  log('week-all events', JSON.stringify(ev));
  if (shots) await page.screenshot({ path: path.join(out, 'tm-week.png') });
  await page.click('[data-x="calwho"][data-w="tohar"]'); await W(800);
  log('tohar col', JSON.stringify(await page.$$eval('.cal-e.k-imeet', (b) => b.map((x) => x.textContent.trim()))));
  await page.click('[data-x="calwho"][data-w="yossi"]'); await W(800);
  log('snir col (none)', JSON.stringify(await page.$$eval('.cal-e.k-imeet', (b) => b.length)));
  log('head', head0, '->', await page.$eval('.head p', (p) => p.textContent).catch(() => '?'));
  await page.click('[data-x="calwho"][data-w="tohar"]'); await W(800);
  await page.click('.cal-e.k-imeet'); await W(800);
  log('info', await page.$eval('.tmb', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
  if (shots) await page.screenshot({ path: path.join(out, 'tm-info.png') });
  await page.click('[data-x="imtcancel"]'); await W(300); await page.click('[data-x="imtcancel"]'); await W(2500);
  log('after cancel', (global.TMF || []).map((x) => x.st).join(','), await page.$$eval('.cal-e.k-imeet', (b) => b.length));
  // client booking for Mor: blocked at that time? (re-book first)
  log('errors', errors.join(' | ').slice(0, 600));
};
