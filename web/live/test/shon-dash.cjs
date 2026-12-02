// HOOK for e2e.cjs (Orel 2/12 "תפתח לשון דשבורד אחד לאחד כמו של מארק שיהיה לו רק את זה", 0204):
// WHO=shon,mark HOOK=live/test/shon-dash.cjs node live/test/e2e.cjs <outdir> --shots
// Shon (persona 'shon', role field) gets exactly Mark's menu; leads / coordinator screens fall back to his y2 dashboard.
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms), R = {};
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'y2dash'; }); await W(1500);
  global.SHN = (global.SHN || 0) + 1; R.me = ['shon', 'mark'][global.SHN - 1] || 'run' + global.SHN; R.name = await page.evaluate(() => (document.querySelector('.who, .me, .user-name, #meName, .side-foot') || {}).textContent || '').then((t) => t.replace(/\s+/g, ' ').slice(0, 80));
  R.menu = await page.$$eval('#nav a[href]', (a) => a.map((x) => x.getAttribute('href')));
  R.bnav = await page.$$eval('.bnav a[href]', (a) => a.map((x) => x.getAttribute('href'))).catch(() => []);
  R.dash = await page.evaluate(() => !!document.querySelector('.y2-grid'));
  if (process.argv.includes('--shots')) await page.screenshot({ path: out + '/dash-' + R.me.split('/')[0] + '.png', fullPage: true });
  for (const h of ['leads', 'newleads', 'mydash', 'home', 'tasks', 'client-FB-K1', 'y2props', 'y2clients', 'cal']) {
    await page.evaluate((x) => { location.hash = x; }, h); await W(600);
    R['go_' + h] = await page.evaluate(() => location.hash + ' | ' + ((document.querySelector('.main h1, .main h2') || {}).textContent || '').trim().slice(0, 40));
  }
  R.search = await page.evaluate(() => !!document.querySelector('#gsearch, .gs-box, [data-gs]'));
  console.log('SHON', JSON.stringify(R, null, 1));
};
