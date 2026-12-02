// HOOK for e2e.cjs (Orel 2/12: she writes date + כניסה + יציאה herself, any past day, 0198): WHO=tamara,mor HOOK=live/test/work-free.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  global.WFI = (global.WFI || 0) + 1; const P = { tamara: 'shiran', mor: 'dana' }[process.env.WHO.split(',')[global.WFI - 1]]; R.who = P;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  const btn = async () => page.evaluate(() => { const b = document.getElementById('wkBtn'); return b && !b.hidden ? b.className + ' | ' + b.innerText.replace(/\s+/g, ' ') : 'none'; });
  const shot = async (n) => { if (shots) await page.screenshot({ path: out + '/wf-' + P + '-' + n + '.png' }); };
  R.btn0 = await btn(); await shot('0-btn');
  await page.click('#wkBtn'); await W(400); R.dlgDay = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value + ' min=' + x.min);
  await shot('1-dialog');
  const today = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value), past = new Date(new Date(today + 'T12:00:00Z').getTime() - 20 * 864e5).toISOString().slice(0, 10);
  await page.fill('.wk-ov [data-wf="day"]', past); await page.fill('.wk-ov [data-wf="s"]', '09:00'); await page.fill('.wk-ov [data-wf="e"]', '13:00'); await W(200);
  R.tot = await page.$eval('.wk-ov [data-wf="tot"]', (x) => x.textContent);
  await page.click('.wk-ov [data-wq="yes"]'); await W(900);
  R.reopened = await page.evaluate(() => !!document.querySelector('.wk-ov [data-wf="day"]'));
  R.keptDay = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value); await page.fill('.wk-ov [data-wf="s"]', '14:00'); await page.fill('.wk-ov [data-wf="e"]', '18:30');
  await page.click('.wk-ov [data-wq="yes"]'); await W(900);
  await page.fill('.wk-ov [data-wf="day"]', today); await page.fill('.wk-ov [data-wf="s"]', '08:30'); await page.fill('.wk-ov [data-wf="e"]', '12:00'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
  R.list = await page.$$eval('.wk-ov .wk-rec > div', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')).slice(0, 6));
  R.btn1 = await btn(); await shot('2-after');
  await page.setViewportSize({ width: 390, height: 844 }); await W(300); await shot('3-phone'); await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1400, height: 900 });
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => c[0] === 'work_report').map((c) => JSON.stringify(c[1])).slice(-3);
  console.log('WORKFREE', JSON.stringify(R, null, 1));
};
