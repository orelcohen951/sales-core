// HOOK for e2e.cjs (Orel 2026-11-29: two new "לא רלוונטי" reasons):
// WHO=orel HOOK=live/test/lost-reasons.cjs node live/test/e2e.cjs <outdir> --shots
// opens a client card, opens סגור, checks the two new reasons are listed, picks "לא מעוניין בעסקה", checks label + saved reason + note.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('LOST', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  await go('leads');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  await go('client-' + ids[0]);
  await page.click('.ss-dd > summary'); await W(200);
  await page.click('.ss-close:not(.ss-na):not(.ss-ns) > summary'); await W(200);
  log('reasons:', JSON.stringify(await page.$$eval('[data-ccreason]', (x) => x.map((y) => y.dataset.r))));
  await page.$eval('[data-r="לא רלוונטי: לא מעוניין בנדל״ן"]', (x) => x.scrollIntoView({ block: 'center' })); await W(200);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'lost-reasons.png') });
  await page.click('[data-r="לא רלוונטי: לא מעוניין בעסקה"]'); await W(1500);
  const r = global.FAKE_DB.app_leads.get(ids[0]); const l = r && (r.data || r);
  log('label:', await page.$eval('.ss-dd > summary b', (x) => x.textContent));
  log('saved:', JSON.stringify(l ? { ss: l.ss, ssWhy: l.ssWhy, note: (l.notes || []).slice(-1)[0]?.x } : 'not saved'));
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
