// HOOK for e2e.cjs (Orel 2026-11-30: reasons for status 6 "הגיע ולא חתם"):
// WHO=orel HOOK=live/test/nosign-reasons.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('NOSIGN', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  await go('leads');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  await go('client-' + ids[0]);
  const lbl = () => page.$eval('.ss-dd > summary b', (x) => x.textContent);
  const lead = async () => { await W(1500); const r = global.FAKE_DB.app_leads.get(ids[0]); const l = r && (r.data || r); return l ? { ss: l.ss, ssWhy: l.ssWhy, note: (l.notes || []).slice(-1)[0]?.x } : 'not saved'; };
  await page.click('.ss-dd > summary'); await W(200);
  await page.click('.ss-ns > summary'); await W(200);
  log('reasons:', JSON.stringify(await page.$$eval('.ss-ns [data-ccreason]', (x) => x.map((y) => y.dataset.r))));
  await page.$eval('.ss-ns', (x) => x.scrollIntoView({ block: 'center' })); await W(200);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'nosign-reasons.png') });
  await page.click('[data-ccreason="nosign"][data-r="פחד"]'); await W(500);
  log('after פחד:', await lbl(), JSON.stringify(await lead()));
  await page.click('.ss-dd > summary'); await W(300);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'nosign-picked.png') });
  await page.click('[data-ccreason="nosign"][data-r="יקר"]'); await W(500);
  log('after יקר:', await lbl(), JSON.stringify(await lead()));
  await page.click('.ss-dd > summary'); await W(200);
  await page.click('[data-ccss="follow"]'); await W(500);
  log('after follow:', await lbl(), JSON.stringify(await lead()));
  log('chip in list:', await (async () => { await go('leads'); return page.$$eval('.ss-chip', (x) => x.slice(0, 2).map((y) => y.textContent)); })());
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
