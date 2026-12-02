// HOOK for e2e.cjs (Orel 2/12: she writes only the day's total hours): WHO=tamara,orel HOOK=live/test/work-total.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  global.WTI = (global.WTI || 0) + 1; const P = { tamara: 'shiran', orel: 'orel' }[process.env.WHO.split(',')[global.WTI - 1]]; R.who = P;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  const shot = async (n) => { if (shots) await page.screenshot({ path: out + '/wt-' + P + '-' + n + '.png' }); };
  if (P === 'shiran') {
    // start clean: no rows for her in the fake
    global.WKF.shifts = global.WKF.shifts.filter((x) => x.persona !== 'shiran'); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await W(1000);
    await page.click('#wkBtn'); await W(400); await shot('1-empty');
    const today = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value), y = new Date(new Date(today + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10), y5 = new Date(new Date(today + 'T12:00:00Z').getTime() - 5 * 864e5).toISOString().slice(0, 10);
    await page.click('.wk-ov [data-wd="' + y + '"]'); R.yestBtn = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value) === y; await page.fill('.wk-ov [data-wf="h"]', '8'); await page.fill('.wk-ov [data-wf="m"]', '30'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    await page.fill('.wk-ov [data-wf="day"]', y5); await page.dispatchEvent('.wk-ov [data-wf="day"]', 'change'); await page.fill('.wk-ov [data-wf="h"]', '7'); await page.fill('.wk-ov [data-wf="m"]', ''); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    // change yesterday: 9:15 replaces 8:30
    await page.fill('.wk-ov [data-wf="day"]', y); await page.dispatchEvent('.wk-ov [data-wf="day"]', 'change'); await W(200);
    R.prefill = await page.evaluate(() => [...document.querySelectorAll('.wk-ov [data-wf]')].map((x) => x.dataset.wf + '=' + (x.value || x.textContent)).join(' | '));
    await page.fill('.wk-ov [data-wf="h"]', '9'); await page.fill('.wk-ov [data-wf="m"]', '15'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    R.list = await page.$$eval('.wk-ov .wk-rec > div', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
    R.rows = global.WKF.shifts.filter((x) => x.persona === 'shiran').length;
    await shot('2-after');
    await page.setViewportSize({ width: 390, height: 844 }); await W(300); await shot('3-phone'); await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1400, height: 900 });
  }
  if (P === 'orel') { await page.evaluate(() => { location.hash = '#hours'; }); await W(1500); R.hours = await page.evaluate(() => (document.querySelector('.wk-grid') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 300)); await shot('4-hours'); }
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => /report/.test(c[0])).map((c) => c[0] + JSON.stringify(c[1])).slice(-4);
  console.log('WORKTOTAL', JSON.stringify(R, null, 1));
};
