// HOOK for e2e.cjs (0064 lead_assign): WHO=orel,shon,tamara,mor HOOK=live/test/assign.cjs node live/test/e2e.cjs <outdir> --shots
// orel: one lead from the client card to Tamara, two leads from the client list (checkboxes + bar) to Shon as coordinator.
// shon / tamara / mor: "לטפל עכשיו" on their dashboard lists exactly what was handed to them; no bulk assign for them (since 0133 the card has "שינוי מנהל לקוח" for their own clients).
const path = require('path');
module.exports = async (page, out, errors) => {
  const who = global.ASSIGN_N = (global.ASSIGN_N || 0) + 1;
  const log = (...a) => console.log('ASSIGN', who, ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  const n = (sel) => page.$$eval(sel, (x) => x.length);
  await go('leads');
  const boxes = await n('[data-la-row]');
  if (!boxes) {
    log('no checkboxes in list:', boxes);
    const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
    if (ids[0]) { await go('client-' + ids[0]); log('no card button:', await n('[data-la-one]')); }
    await go('mydash'); await W(800);
    const rows = await page.$$eval('.la-mine tbody tr[data-client]', (x) => x.map((y) => y.dataset.client));
    log('mydash handed-over rows', rows.length, rows.join(','), 'old list gone:', !(await page.$$eval('.k-sub', (x) => x.some((y) => /חדשים בלי אף ניסיון/.test(y.textContent)))));
    if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, `assign-mydash-${who}.png`), fullPage: false });
    return;
  }
  log('checkboxes', boxes);
  const ids = await page.$$eval('[data-la-row]', (x) => x.map((y) => y.dataset.laRow));
  // 1) one lead from the card -> Tamara
  await go('client-' + ids[0]);
  await page.click('[data-la-one]'); await W(300);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'assign-pick.png') });
  log('dialog', await page.$eval('.la-box h3', (x) => x.textContent), 'people', await n('.la-p'));
  await page.click('.la-p input[value="shiran"]'); await page.click('[data-la="yes"]'); await W(800);
  log('toast', await page.$eval('#toast', (x) => x.textContent), '| status chip', await page.$eval('.ss-chip', (x) => x.textContent).catch(() => '-'));
  // 2) two leads from the list -> Shon (coordinator)
  await go('leads');
  await page.click(`[data-la-row="${ids[1]}"]`); await page.click(`[data-la-row="${ids[2]}"]`); await W(300);
  log('card opened by checkbox?', await page.evaluate(() => location.hash));
  log('bar', await page.$eval('#laBar', (x) => x.textContent.trim()));
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'assign-bar.png') });
  await page.click('[data-la-bulk="go"]'); await W(300);
  await page.click('.la-p input[value="omer"]'); await page.click('[data-la="yes"]'); await W(800);
  log('bulk after: toast', await page.$eval('#toast', (x) => x.textContent), 'bar gone', !(await n('#laBar')), 'log', JSON.stringify(global.LA_LOG || null));
  await go('mydash'); await W(400);
  await W(2500); log('errors', errors.join(' | ').slice(0, 500));
};
