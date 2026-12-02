// HOOK for e2e.cjs (Orel 30/11 Nona's collect-only account, 0162): WHO=nona,orel HOOK=live/test/collect.cjs node live/test/e2e.cjs <outdir> --shots
// Nona: her menu is only "יתרות לגבייה"; leads / client / search screens fall back to it; she records + cancels a payment.
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {};
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'collect'; }); await W(1500);
  global.COLN = (global.COLN || 0) + 1; R.who = 'run' + global.COLN + '/' + (await page.evaluate(() => (document.querySelector('.who, .me, .user-name, #meName') || {}).textContent || ''));
  R.menu = await page.$$eval('#nav a[href]', (a) => a.map((x) => x.getAttribute('href')));
  R.bnav = await page.$$eval('.bnav a[href]', (a) => a.map((x) => x.getAttribute('href'))).catch(() => []);
  R.rows = await page.$$eval('.col-i h3', (h) => h.map((x) => x.textContent));
  R.kpi = await page.$$eval('.col-k .kpi', (k) => k.map((x) => x.innerText.replace(/\s+/g, ' ')));
  if (process.argv.includes('--shots')) await page.screenshot({ path: out + '/collect-' + R.who.split('/')[0] + '.png', fullPage: true });
  for (const h of ['leads', 'home', 'mydash', 'newleads', 'kpi', 'client-FB-K1', 'trk']) { await page.evaluate((x) => { location.hash = x; }, h); await W(500); R['go_' + h] = await page.evaluate(() => (document.querySelector('.head h1') || {}).textContent); }
  R.search = !!(await page.$('#gsearch, .gs-box, [data-gs]'));
  await page.evaluate(() => { location.hash = 'collect'; }); await W(800);
  await page.click('[data-col="add"][data-id="5"]'); await W(300);
  if (process.argv.includes('--shots')) await page.screenshot({ path: out + '/collect-form-' + R.who.split('/')[0] + '.png', fullPage: true });
  await page.fill('[data-colform="5"] [data-cf="amount"]', '20000'); await page.selectOption('[data-colform="5"] [data-cf="method"]', 'transfer'); await page.fill('[data-colform="5"] [data-cf="note"]', 'העברה בפגישה');
  await page.click('[data-col="save"][data-id="5"]'); await W(1200);
  R.after = await page.evaluate(() => { const c = [...document.querySelectorAll('.col-i')].find((x) => x.textContent.includes('רייזמן')); return c && c.querySelector('.col-bal').innerText.replace(/\s+/g, ' '); });
  await page.click('[data-col="void"]'); await W(1200);
  R.afterVoid = await page.evaluate(() => { const c = [...document.querySelectorAll('.col-i')].find((x) => x.textContent.includes('רייזמן')); return c && c.querySelector('.col-bal').innerText.replace(/\s+/g, ' '); });
  await page.click('[data-col="tab"][data-k="done"]'); await W(300); R.done = await page.$$eval('.col-i h3', (h) => h.map((x) => x.textContent));
  R.calls = (global.COLF || { calls: [] }).calls.filter((c) => c[0] !== 'collect_list').map((c) => c[0] + ':' + JSON.stringify(c[1]));
  console.log('COLLECT', JSON.stringify(R, null, 1));
};
