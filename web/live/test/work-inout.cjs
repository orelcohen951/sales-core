// HOOK for e2e.cjs (Orel 1/12 כניסה / יציאה כמה פעמים ביום, 0183): WHO=tamara,mor,orel HOOK=live/test/work-inout.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  global.WII = (global.WII || 0) + 1; const P = { tamara: 'shiran', mor: 'dana', orel: 'orel' }[process.env.WHO.split(',')[global.WII - 1]]; R.who = P;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  const btn = async () => page.evaluate(() => { const b = document.getElementById('wkBtn'); return b && !b.hidden ? b.className + ' | ' + b.innerText.replace(/\s+/g, ' ') : 'none'; });
  const dlg = async () => page.evaluate(() => { const o = document.querySelector('.wk-ov'); return o ? o.innerText.replace(/\s+/g, ' ').slice(0, 400) : 'none'; });
  const shot = async (n) => { if (shots) await page.screenshot({ path: out + '/io-' + P + '-' + n + '.png' }); };
  if (P === 'shiran') {
    // a morning already done today (07:30-09:45 Israel), so the day shows "יצאה באמצע וחזרה"
    const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    global.WKF.shifts.push({ id: 900, persona: 'shiran', start: t + 'T05:30:00.000Z', end: t + 'T07:45:00.000Z', how: 'btn' });
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); }); await W(1200);
    R.btn0 = await btn(); await shot('0-btn');
    await page.click('#wkBtn'); await W(400); R.dlg0 = await dlg(); await shot('1-dialog-in');
    await page.click('.wk-ov [data-wc="in"]'); await W(900); R.btnIn = await btn(); await shot('2-btn-in');
    await page.click('#wkBtn'); await W(400); R.dlgIn = await dlg(); await shot('3-dialog-out');
    await page.click('.wk-ov [data-wc="out"]'); await W(900); R.btnOut = await btn();
    await page.click('#wkBtn'); await W(400); await page.click('.wk-ov [data-wc="in"]'); await W(900); R.btnIn2 = await btn();
    await page.click('#wkBtn'); await W(400); R.todayRows = await page.$$eval('.wk-ov .wk-rec', (r) => r[0] ? r[0].innerText.replace(/\s+/g, ' ') : '');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 }); await W(300); await shot('4-phone-btn'); await page.click('#wkBtn'); await W(400); await shot('5-phone-dialog');
    await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1400, height: 900 });
  }
  if (P === 'dana') {
    R.btn0 = await btn(); await shot('0-btn-stale');
    await page.click('#wkBtn'); await W(400); R.dlg0 = await dlg(); await shot('1-stale-dialog');
    await page.fill('.wk-ov [data-wf="e"]', '17:00'); await page.click('.wk-ov [data-wq="yes"]'); await W(900); R.after = await btn();
    await page.click('#wkBtn'); await W(400); R.dlg1 = await dlg();
    await page.keyboard.press('Escape');
  }
  if (P === 'orel') {
    await page.evaluate(() => { location.hash = '#hours'; }); await W(1500);
    R.hours = await page.evaluate(() => (document.querySelector('.wk-grid') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 500));
    await shot('6-hours');
  }
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => !['work_me', 'work_month'].includes(c[0])).map((c) => c[0] + ':' + JSON.stringify(c[1])).slice(-6);
  console.log('WORKINOUT', JSON.stringify(R, null, 1));
};
