// HOOK for e2e.cjs (notif.js, 0138): WHO=orel,mor HOOK=live/test/notif.cjs node live/test/e2e.cjs <outdir> --shots
// Bell box "ההתראות שלי" -> list with role defaults; a switch saves at once; "pre" minutes; quiet hours; Orel switches to Tamara's list.
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.NF_N = (global.NF_N || 0) + 1, who = ['orel', 'mor'][n - 1], log = (...a) => console.log('NF', who, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  const shots = process.argv.includes('--shots');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await W(2500);
  await page.click('#bellBtn'); await W(1200);
  log('box', await page.$eval('.nf-box', (x) => x.innerText.replace(/\s+/g, ' ')).catch(() => 'NONE'));
  if (shots) await page.screenshot({ path: path.join(out, `nf-bell-${who}.png`) });
  await page.click('.nf-box [data-nf="open"]'); await W(1200);
  const on = () => page.$$eval('#nfModal input[data-nfk]', (xs) => xs.filter((x) => x.checked).map((x) => x.dataset.nfk).join(','));
  log('on', await on());
  if (shots) await page.screenshot({ path: path.join(out, `nf-list-${who}.png`) });
  await page.click('#nfModal input[data-nfk="rec"]', { force: true }); await W(900);
  log('after rec click', await on(), '| msg', await page.$eval('.nf-msg', (x) => x.textContent));
  await page.selectOption('#nfModal [data-nfpre]', '15'); await W(900);
  log('pre', await page.$eval('#nfModal [data-nfpre]', (x) => x.value));
  if (who === 'orel') {
    await page.selectOption('#nfModal [data-nfu]', 'tamara'); await W(1200);
    log('tamara on', await on(), '| title who', await page.$eval('#nfModal [data-nfu]', (x) => x.value));
    await page.click('#nfModal input[data-nfk="wa"]', { force: true }); await W(900);
    if (shots) await page.screenshot({ path: path.join(out, `nf-orel-tamara.png`) });
  }
  log('sets', (global.NFF && global.NFF.sets || []).join(' | '));
  await page.keyboard.press('Escape'); await W(500);
  log('closed', await page.$('#nfModal') ? 'NO' : 'yes');
  log('errors', errors.join(' | ').slice(0, 400));
};
