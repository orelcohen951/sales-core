// HOOK for e2e.cjs (Orel 30/11 14:44 דיווח שעות בסוף היום, 0178): WHO=orel,tamara,mor HOOK=live/test/work-report.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  global.WRI = (global.WRI || 0) + 1; const P = { tamara: 'shiran', mor: 'dana', orel: 'orel' }[process.env.WHO.split(',')[global.WRI - 1]]; R.who = P;
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  const btn = async () => page.evaluate(() => { const b = document.getElementById('wkBtn'); return b && !b.hidden ? b.className + ' | ' + b.innerText.replace(/\s+/g, ' ') : 'none'; });
  R.btn0 = await btn();
  if (P === 'shiran' || P === 'dana') {
    if (shots) await page.screenshot({ path: out + '/wr-' + P + '-btn.png' });
    await page.click('#wkBtn'); await W(400);
    R.prefill = await page.evaluate(() => [...document.querySelectorAll('.wk-ov [data-wf]')].map((x) => x.dataset.wf + '=' + (x.value || x.textContent)).join(' '));
    await page.fill('.wk-ov [data-wf="s"]', '09:00'); await page.fill('.wk-ov [data-wf="e"]', '17:30'); await W(200);
    R.tot = await page.evaluate(() => document.querySelector('.wk-ov [data-wf="tot"]').textContent);
    if (shots) await page.screenshot({ path: out + '/wr-' + P + '-dialog.png' });
    await page.click('.wk-ov [data-wq="yes"]'); await W(900); R.after = await btn();
    await page.click('#wkBtn'); await W(400);
    R.recent = await page.$$eval('.wk-ov .wk-ri', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')).slice(0, 3));
    if (shots) await page.screenshot({ path: out + '/wr-' + P + '-week.png' });
    await page.click('.wk-ov [data-wr="edit"]'); await W(400); await page.fill('.wk-ov [data-wf="e"]', '18:00'); await page.click('.wk-ov [data-wq="yes"]'); await W(900); R.afterEdit = await btn();
    await page.setViewportSize({ width: 390, height: 844 }); await W(300); await page.click('#wkBtn'); await W(400);
    if (shots) await page.screenshot({ path: out + '/wr-' + P + '-phone.png' });
    await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1400, height: 900 });
  }
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => !['work_me', 'work_month'].includes(c[0])).map((c) => c[0] + ':' + JSON.stringify(c[1])).slice(-4);
  console.log('WORKREPORT', JSON.stringify(R, null, 1));
};
