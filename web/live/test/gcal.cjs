// HOOK for e2e.cjs (gcal.js, 0120): WHO=orel,mor,tamara HOOK=live/test/gcal.cjs node live/test/e2e.cjs <outdir> --shots
// Bell box: not connected -> "חיבור ליומן Google" opens Google's consent page; connected -> email + "ניתוק"; Orel sees the team;
// a coordinator (Tamara) sees no box; back from Google (?gcal=ok) -> toast.
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.GC_N = (global.GC_N || 0) + 1, who = ['orel', 'mor', 'tamara'][n - 1], log = (...a) => console.log('GC', who, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  const shots = process.argv.includes('--shots');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const G = global.GCF = global.GCF || { connected: {}, calls: [] };
  let googled = '';
  await page.route('https://accounts.google.com/**', (r) => { googled = r.request().url(); return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>google</p>' }); });
  await page.click('#bellBtn'); await W(1500);
  log('box', await page.$eval('.gcal-box', (x) => x.innerText.replace(/\s+/g, ' ')).catch(() => 'NONE'));
  if (shots && await page.$('.gcal-box')) await page.screenshot({ path: path.join(out, `gcal-box-${who}.png`) });
  if (who === 'tamara') { log('errors', errors.join(' | ').slice(0, 400)); return; }
  await page.click('.gcal-box [data-gcal="start"]'); await W(1500);
  log('google', googled ? googled.split('?')[0] : 'NOT OPENED', '| calls', G.calls.join(','));
  // back from Google: connected
  G.connected[who] = who + '@gmail.com';
  const FILE = 'file://' + path.resolve(__dirname, '../../dist/MySide-Live.html');
  await page.goto(FILE + '?gcal=ok'); await W(3500);
  log('toast', await page.$eval('#toast', (x) => x.textContent).catch(() => 'NONE'), '| url', page.url().includes('gcal=') ? 'NOT CLEANED' : 'clean');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  await page.click('#bellBtn').catch(() => {}); await W(1500);
  log('box after', await page.$eval('.gcal-box', (x) => x.innerText.replace(/\s+/g, ' ')).catch(() => 'NONE'));
  if (shots && await page.$('.gcal-box')) await page.screenshot({ path: path.join(out, `gcal-connected-${who}.png`) });
  await page.click('.gcal-box [data-gcal="off"]').catch(() => {}); await W(1200);
  log('after off', await page.$eval('.gcal-box', (x) => x.innerText.replace(/\s+/g, ' ')).catch(() => 'NONE'), '| calls', G.calls.join(','));
  log('errors', errors.join(' | ').slice(0, 400));
};
