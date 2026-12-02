// HOOK for e2e.cjs (Orel 2/12: entry time typed on arrival, exit time typed on leaving, total calculated):
// WHO=tamara,orel HOOK=live/test/work-inout2.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  global.WTI = (global.WTI || 0) + 1; const P = { tamara: 'shiran', orel: 'orel' }[process.env.WHO.split(',')[global.WTI - 1]]; R.who = P;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  const shot = async (n) => { if (shots) await page.screenshot({ path: out + '/wi-' + P + '-' + n + '.png' }); };
  const btn = () => page.$eval('#wkBtn', (b) => b.innerText.replace(/\s+/g, ' '));
  if (P === 'shiran') {
    global.WKF.shifts = global.WKF.shifts.filter((x) => x.persona !== 'shiran'); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await W(1000);
    R.btn0 = await btn();
    await page.click('#wkBtn'); await W(400); await shot('1-in');
    R.inDlg = await page.$eval('.wk-ov .md-box', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 260));
    await page.fill('.wk-ov [data-wf="s"]', '00:01'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    R.btn1 = await btn(); R.open = !!global.WKF.shifts.find((x) => x.persona === 'shiran' && !x.end);
    await page.click('#wkBtn'); await W(400);
    R.outDlg = await page.$eval('.wk-ov .md-box', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 200));
    await page.fill('.wk-ov [data-wf="e"]', '00:31'); await page.dispatchEvent('.wk-ov [data-wf="e"]', 'input'); R.liveTot = await page.$eval('.wk-ov [data-wf="tot"]', (x) => x.textContent);
    await shot('2-out'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    R.btn2 = await btn();
    // a forgotten past day with both times
    await page.click('#wkBtn'); await W(400);
    const today = await page.$eval('.wk-ov [data-wf="day"]', (x) => x.value), y = new Date(new Date(today + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
    await page.fill('.wk-ov [data-wf="day"]', y); await page.fill('.wk-ov [data-wf="s"]', '09:00'); await page.fill('.wk-ov [data-wf="e"]', '17:30'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    await page.click('#wkBtn'); await W(400);
    R.list = await page.$$eval('.wk-ov .wk-rec > div', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
    await shot('3-list');
    await page.setViewportSize({ width: 390, height: 844 }); await W(300); await shot('4-phone'); await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1400, height: 900 });
  }
  if (P === 'orel') { await page.evaluate(() => { location.hash = '#hours'; }); await W(1500); R.hours = await page.evaluate(() => (document.querySelector('.wk-grid') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 300)); await shot('5-hours'); }
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => /work_(in|out|report)/.test(c[0])).map((c) => c[0] + JSON.stringify(c[1])).slice(-4);
  R.errors = errors.slice(0, 5);
  console.log('WORKIO', JSON.stringify(R, null, 1));
};
