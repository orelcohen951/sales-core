// HOOK for e2e.cjs (0175 recurring internal meeting): WHO=orel HOOK=live/test/team-series.cjs node live/test/e2e.cjs <outdir> --shots
// Orel books a weekly "ישיבת צוות" with Tohar until ~2 months ahead: N rows with 🔁, the card cancels one / the whole series.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('TS', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.evaluate(() => { location.hash = '#cal'; }); await W(2000);
  await page.click('[data-x="imtnew"]'); await W();
  await page.fill('#imtTitle', 'ישיבת צוות שבועית'); await W(200);
  await page.click('[data-x="imtwho"][data-w="tohar"]'); await W(200);
  const day = await page.$$eval('[data-x="imtdate"]', (b) => b[1].dataset.d); await page.click(`[data-x="imtdate"][data-d="${day}"]`); await W(300);
  await page.selectOption('#imtT', '09:00'); await W(300);
  await page.click('[data-x="imtrep"][data-r="w"]'); await W(400);
  log('default until', await page.$eval('#imtUntil', (i) => i.value), 'note', await page.$eval('.tmb .fbk-note', (x) => x.textContent.trim()).catch(() => 'none'));
  const until = await page.evaluate((d) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + 56); return x.toISOString().slice(0, 10); }, day);
  await page.fill('#imtUntil', until); await page.dispatchEvent('#imtUntil', 'change'); await W(400);
  log('note', await page.$eval('.tmb .fbk-note', (x) => x.textContent.trim()).catch(() => 'none'));
  log('btn', await page.$eval('[data-x="imtok"]', (b) => b.textContent.trim()));
  if (shots) await page.screenshot({ path: path.join(out, 'ts-form.png') });
  await page.click('[data-x="imtok"]'); await W(2500);
  log('sent', JSON.stringify(global.TMS || []), 'rows', (global.TMF || []).length);
  log('toast', await page.textContent('#toast'));
  await page.click('[data-x="calmode"][data-m="week"]').catch(() => {}); await W(500);
  await page.click('[data-x="calwho"][data-w="all"]').catch(() => {}); await W(900);
  const ev = await page.$$eval('.cal-e.k-imeet', (b) => b.map((x) => x.textContent.trim()));
  log('week events', JSON.stringify(ev));
  const e1 = await page.$('.cal-e.k-imeet'); if (e1) { await e1.click(); await W(800); }
  log('info', await page.$eval('.tmb', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
  if (shots) await page.screenshot({ path: path.join(out, 'ts-info.png') });
  const cs = await page.$('[data-x="imtcancels"]'); if (cs) { await cs.click(); await W(200); await cs.click(); await W(1500); }
  log('after cancel series', (global.TMF || []).filter((x) => x.st === 'cancel').length, await page.textContent('#toast'));
  log('errors', JSON.stringify(errors));
};
