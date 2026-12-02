// HOOK for e2e.cjs (Orel 2026-11-26: "אין מענה" with its attempt number in the status list):
// WHO=orel HOOK=live/test/noans-num.cjs node live/test/e2e.cjs <outdir> --shots
// opens a client card, picks אין מענה -> 3, checks the header label, the note, the saved lead, then 5, then back to פולואפ (number cleared).
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('NOANS', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  await go('leads');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  await go('client-' + ids[0]);
  const lbl = () => page.$eval('.ss-dd > summary b', (x) => x.textContent);
  const lead = async () => { await W(1500); const r = global.FAKE_DB.app_leads.get(ids[0]); const l = r && (r.data || r); return l ? { ss: l.ss, ssNa: l.ssNa, note: (l.notes || []).slice(-1)[0]?.x } : 'not saved'; };
  log('before', await lbl());
  await page.click('.ss-dd > summary'); await W(200);
  await page.click('.ss-na > summary'); await W(200);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'noans-pick.png') });
  await page.click('[data-ccna="3"]'); await W(500);
  log('after 3:', await lbl(), JSON.stringify(await lead()));
  await page.click('.ss-dd > summary'); await W(200);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'noans-open.png') });
  log('on button:', await page.$eval('[data-ccna].on', (x) => x.textContent).catch(() => 'none'));
  await page.click('[data-ccna="8"]'); await W(500);
  log('after 8:', await lbl(), JSON.stringify(await lead()));
  await page.click('.ss-dd > summary'); await W(200);
  await page.click('[data-ccss="follow"]'); await W(500);
  log('after follow:', await lbl(), JSON.stringify(await lead()));
  log('chip in list:', await (async () => { await go('leads'); return page.$$eval('.ss-chip', (x) => x.slice(0, 3).map((y) => y.textContent)); })());
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
