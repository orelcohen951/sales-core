// HOOK for e2e.cjs (Orel 1/12 "גבייה מקבלן", 0187): WHO=nona,orel HOOK=live/test/dev-collect.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shot = async (n) => { if (process.argv.includes('--shots')) await page.screenshot({ path: out + '/' + n + '.png', fullPage: true }); };
  page.on('dialog', (d) => d.accept()); page.on('pageerror', (e) => console.log('STACK', String(e.stack).slice(0, 600)));
  global.DVN = (global.DVN || 0) + 1; const run = 'r' + global.DVN;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'collect'; }); await W(1500);
  R.side = await page.$$eval('.col-side button', (b) => b.map((x) => x.textContent));
  await page.click('[data-col="side"][data-k="dev"]'); await W(1000);
  R.kpi = await page.$$eval('.col-k .kpi', (k) => k.map((x) => x.innerText.replace(/\s+/g, ' ')));
  R.devs = await page.$$eval('.dv-dev', (k) => k.map((x) => x.innerText.replace(/\s+/g, ' ')));
  R.rows = await page.$$eval('.dv-i', (r) => r.map((x) => x.querySelector('h3').innerText.replace(/\s+/g, ' ') + ' | ' + x.querySelector('.col-bal').innerText.replace(/\s+/g, ' ')));
  await shot('dev-' + run);
  // Reizman: pick project + price -> calculated
  await page.click('[data-dv="edit"][data-id="11"]'); await W(300);
  await page.selectOption('[data-dvform="11"] [data-dvf="pid"]', '1'); await page.fill('[data-dvform="11"] [data-dvf="price"]', '1650000'); await page.fill('[data-dvform="11"] [data-dvf="apt"]', 'בניין 3 דירה 14');
  await shot('dev-edit-' + run);
  await page.click('[data-dv="fsave"][data-id="11"]'); await W(1200);
  R.reizman = await page.evaluate(() => { const c = document.querySelector('[data-dvrow="11"]'); return c && c.innerText.replace(/\s+/g, ' ').slice(0, 400); });
  await page.click('[data-dv="pay"][data-id="11"]'); await W(300); await page.fill('[data-dvpay="11"] [data-dvp="amount"]', '10000'); await page.click('[data-dv="psave"][data-id="11"]'); await W(1200);
  R.reizmanPaid = await page.evaluate(() => { const c = document.querySelector('[data-dvrow="11"]'); return c && c.querySelector('.col-bal').innerText.replace(/\s+/g, ' ') + ' ' + c.querySelector('h3').innerText; });
  await page.click('[data-dv="fold"][data-k="proj"]'); await W(300);
  await page.click('[data-dv="jedit"][data-id="2"]'); await W(300);
  await page.fill('[data-dvproj="2"] [data-dvj="developer"]', 'כרמל יזמות'); await page.fill('[data-dvproj="2"] [data-dvj="pct"]', '1.5'); await page.fill('[data-dvproj="2"] [data-dvj="days"]', '60');
  await page.click('[data-dv="jsave"][data-id="2"]'); await W(1200);
  await page.click('[data-dv="fold"][data-k="cand"]'); await W(300);
  R.cbtn = await page.$$eval('[data-dv="cadd"]', (b) => b.map((x) => x.outerHTML.slice(0, 120))); await W(3000); await page.click('[data-dv="cadd"][data-fbdeal="D-91"]'); await W(1500);
  await shot('dev-after-' + run);
  R.rows2 = await page.$$eval('.dv-i h3', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
  R.calls = (global.DVF || { calls: [] }).calls.filter((c) => c[0] !== 'dev_list').map((c) => c[0] + ':' + JSON.stringify(c[1]).slice(0, 160));
  await page.click('[data-col="side"][data-k="client"]'); await W(600); R.clientRows = await page.$$eval('.col-i h3', (h) => h.map((x) => x.textContent));
  console.log('DEVCOL', JSON.stringify(R, null, 1));
};
