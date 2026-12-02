// HOOK for e2e.cjs (copy buttons in the client card, Orel 2026-11-30): WHO=mor HOOK=live/test/cc-copy.cjs node live/test/e2e.cjs <outdir>  (VP=390x844 for the phone)
// header phone copy, one copy icon per detail, "העתקת פרטים" copies every filled detail as one text.
const path = require('path');
module.exports = async (page, out) => {
  const log = (...a) => console.log('CCP', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  const clip = () => page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e));
  await go('leads');
  const id = (await page.$$eval('[data-client]', (x) => x.map((y) => y.dataset.client)))[0];
  await go('client-' + id); await W(500);
  log('buttons: head phone', await page.$$eval('.cc-phr [data-ccp="phone"]', (x) => x.length), 'all', await page.$$eval('.cc-acts [data-ccp="all"]', (x) => x.length), 'detail icons', await page.$$eval('.ccp-w .ccp', (x) => x.length));
  await page.click('.cc-phr [data-ccp="phone"]'); await W(300); log('phone ->', JSON.stringify(await clip()));
  // open the details section and type values like a rep would
  await page.evaluate(() => { const d = document.querySelector('details.cc-sec[data-cc="details"]'); if (d) d.open = true; });
  await page.fill(`input[data-pf="email"][data-id="${id}"]`, 'dani@example.com');
  await page.fill(`input[data-pf="idn"][data-id="${id}"]`, '123456782');
  await page.fill(`input[data-pf="address"][data-id="${id}"]`, 'הרצל 5, ראשון לציון');
  await page.fill(`input[data-pf="birth"][data-id="${id}"]`, '1985-04-12');
  await page.click('.ccp-w [data-ccp="email"]'); await W(300); log('email ->', JSON.stringify(await clip()));
  await page.click('.ccp-w [data-ccp="job"]'); await W(300); log('empty job toast', await page.$eval('#toast', (x) => x.textContent));
  await page.click('.cc-acts [data-ccp="all"]'); await W(300); log('all ->', JSON.stringify(await clip()), 'toast', await page.$eval('#toast', (x) => x.textContent));
  await page.evaluate(() => window.scrollTo(0, 0)); await W(200);
  await page.screenshot({ path: path.join(out, 'ccp-top.png') });
  await page.$eval('details.cc-sec[data-cc="details"]', (d) => d.scrollIntoView({ block: 'center' })); await W(300);
  await page.click('.ccp-w [data-ccp="idn"]'); await W(150);
  await page.screenshot({ path: path.join(out, 'ccp-details.png') });
};
