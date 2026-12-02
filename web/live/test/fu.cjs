// HOOK for e2e.cjs (0094 follow-up consent): WHO=orel HOOK=live/test/fu.cjs node live/test/e2e.cjs <outdir>
// opens a client card, the "הסכמה לדיוור" side section loads, ticks WhatsApp + mail, saves, and the section header updates.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('FU', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  const id = [...global.FAKE_DB.app_leads.keys()][0];
  await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'client-' + x; }, id); await W(1500);
  log('lead', id, 'section', await page.$$eval('details.cc-sec[data-cc="fu"]', (x) => x.length), 'meta', await page.$eval('details.cc-sec[data-cc="fu"] .cc-sm', (x) => x.textContent).catch(() => '-'));
  await page.evaluate(() => { const d = document.querySelector('details.cc-sec[data-cc="fu"]'); if (d) { d.open = true; d.scrollIntoView(); } }); await W(400);
  log('checkboxes', await page.$$eval('.fu-c input[type=checkbox]', (x) => x.length));
  await page.check('.fu-c [data-fu-wa]'); await page.check('.fu-c [data-fu-mail]'); await page.selectOption('.fu-c [data-fu-src]', 'meeting');
  await page.fill('.fu-c [data-fu-note]', 'אמר כן בפגישה');
  await page.click('.fu-c [data-fu-save]'); await W(800);
  log('saved', JSON.stringify(global.FUSET || []), 'meta now', await page.$eval('details.cc-sec[data-cc="fu"] .cc-sm', (x) => x.textContent).catch(() => '-'), 'toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''));
  log('updated line', await page.$eval('.fu-c', (x) => x.innerText.replace(/\s+/g, ' ').slice(-80)).catch(() => '-'));
  const el = await page.$('details.cc-sec[data-cc="fu"]'); if (el) await el.screenshot({ path: path.join(out, 'fu-consent.png') });
  log('errors', JSON.stringify(errors.slice(0, 5)));
};
