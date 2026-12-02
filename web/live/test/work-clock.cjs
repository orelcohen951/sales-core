// HOOK for e2e.cjs (Orel 30/11 שעון נוכחות, 0170): WHO=tamara,mor,orel,nona,shon HOOK=live/test/work-clock.cjs node live/test/e2e.cjs <outdir> --shots
// Tamara: start -> stop. Mor: stale open session -> writes the end time -> starts. Orel: #hours, fix + add. Nona: #hours read only. Shon: no button.
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); }); await W(2500);
  global.WKI = (global.WKI || 0) + 1; const P = { tamara: 'shiran', mor: 'dana', orel: 'orel', nona: 'nona', shon: 'omer' }[process.env.WHO.split(',')[global.WKI - 1]]; R.who = P;
  const btn = async () => page.evaluate(() => { const b = document.getElementById('wkBtn'); return b && !b.hidden ? b.className + ' | ' + b.innerText.replace(/\s+/g, ' ') : 'none'; });
  R.btn0 = await btn();
  if (P === 'shiran') {
    if (shots) await page.screenshot({ path: out + '/wk-tamara-off.png' });
    await page.click('#wkBtn'); await W(900); R.afterStart = await btn();
    if (shots) await page.screenshot({ path: out + '/wk-tamara-on.png' });
    await page.click('#wkBtn'); await W(400);
    if (shots) await page.screenshot({ path: out + '/wk-tamara-stop-ask.png' });
    await page.click('.wk-ov [data-wq="yes"]'); await W(900); R.afterStop = await btn();
    await page.evaluate(() => { location.hash = 'hours'; }); await W(600); R.hoursRoute = await page.evaluate(() => (document.querySelector('.head h1') || {}).textContent);
  }
  if (P === 'dana') {
    if (shots) await page.screenshot({ path: out + '/wk-mor-stale.png' });
    await page.click('#wkBtn'); await W(400);
    if (shots) await page.screenshot({ path: out + '/wk-mor-fix.png' });
    await page.fill('.wk-ov [data-wf="end"]', '18:30'); await page.click('.wk-ov [data-wq="yes"]'); await W(900);
    R.afterFix = await btn();
    await page.click('#wkBtn'); await W(900); R.afterStart = await btn();
  }
  if (P === 'orel' || P === 'nona') {
    R.menu = await page.$$eval('#nav a[href]', (a) => a.map((x) => x.getAttribute('href')).filter((h) => /hours|collect/.test(h)));
    await page.evaluate(() => { location.hash = 'hours'; }); await W(1500);
    R.h1 = await page.evaluate(() => (document.querySelector('.head h1') || {}).textContent);
    R.sum = await page.evaluate(() => (document.querySelector('.wk-sum') || {}).innerText);
    R.cards = await page.$$eval('.wk-p', (c) => c.map((x) => x.querySelector('h3').textContent + ' ' + x.querySelector('.wk-k').innerText.replace(/\s+/g, ' ')));
    R.editBtns = await page.$$eval('[data-wka="edit"]', (b) => b.length);
    if (shots) await page.screenshot({ path: out + '/wk-hours-' + P + '.png', fullPage: true });
    if (P === 'orel') {
      await page.click('[data-wka="edit"]'); await W(300);
      await page.fill('.wk-form [data-wk="e"]', '17:15'); await page.fill('.wk-form [data-wk="note"]', 'תיקון בדיקה');
      if (shots) await page.screenshot({ path: out + '/wk-hours-edit.png', fullPage: true });
      await page.click('.wk-form [data-wka="save"]'); await W(1200);
      await page.click('[data-wka="add"][data-p="dana"]'); await W(300);
      await page.fill('.wk-form [data-wk="s"]', '10:00'); await page.fill('.wk-form [data-wk="e"]', '14:00'); await page.click('.wk-form [data-wka="save"]'); await W(1200);
      await page.click('[data-wka="mon"][data-n="-1"]'); await W(1200); R.prevMonth = await page.evaluate(() => document.querySelector('.wk-mon b').textContent);
      await page.setViewportSize({ width: 390, height: 844 }); await page.click('[data-wka="mon"][data-n="1"]'); await W(1200);
      if (shots) await page.screenshot({ path: out + '/wk-hours-phone.png', fullPage: true });
      await page.setViewportSize({ width: 1400, height: 900 });
    }
  }
  if (P === 'shiran') { await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { location.hash = 'mydash'; }); await W(800); if (shots) await page.screenshot({ path: out + '/wk-tamara-phone.png' }); await page.setViewportSize({ width: 1400, height: 900 }); }
  R.calls = (global.WKF || { calls: [] }).calls.filter((c) => !['work_me', 'work_month'].includes(c[0])).map((c) => c[0] + ':' + JSON.stringify(c[1])).slice(-6);
  console.log('WORKCLOCK', JSON.stringify(R, null, 1));
};
