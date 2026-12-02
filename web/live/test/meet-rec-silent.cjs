// HOOK for e2e.cjs (Orel 1/12): a microphone that hears nothing shows a warning on the bar after ~20 s (and an amber dot when hidden).
// MR=1 WHO=orel HOOK=live/test/meet-rec-silent.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MRS', ...a), W = (ms = 700) => page.waitForTimeout(ms);
  const txt = (sel) => page.$eval(sel, (b) => b.innerText.replace(/\s+/g, ' ').trim()).catch(() => 'MISSING');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const lead = [...global.FAKE_DB.app_leads.values()].find((r) => r.id !== '__added' && r.data && r.data.name).id;
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead); await W(1500);
  await page.click('.mr-a'); await page.waitForSelector('#mrBar'); await W(6000);
  log('with sound (fake mic beep) after 6 s', await txt('#mrBar'));
  await page.click('#mrBar [data-mrx="stop"]'); await page.waitForFunction(() => !document.getElementById('mrBar'), null, { timeout: 15000 }).catch(() => {}); await W(800);
  await page.evaluate(() => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => { const ac = new AudioContext(), o = ac.createOscillator(), gn = ac.createGain(); gn.gain.value = 0; const d = ac.createMediaStreamDestination(); o.connect(gn).connect(d); o.start(); return d.stream; }; });
  await page.click('.mr-a'); await page.waitForSelector('#mrBar'); await W(23000);
  log('silent after 23 s', await txt('#mrBar'));
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'mrs-silent.png') });
  await page.click('#mrBar [data-mrx="hide"]'); await W(400);
  log('hidden dot warn', await page.$eval('#mrMini', (m) => m.className + ' | ' + m.title).catch(() => 'MISSING'));
  await page.click('#mrMini'); await W(300);
  await page.click('#mrBar [data-mrx="cancel"]'); await W(2500);
  log('errors', errors.join(' | ').slice(0, 600));
};
