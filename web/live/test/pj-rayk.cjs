// HOOK for e2e.cjs (Orel 2026-11-29): the real project "רייק טירת הכרמל" is seeded, its building shows, a 3-room unit opens a tour,
// and a 4A unit (no apartment plan in the folder) shows the note instead of crashing.
module.exports = async (page, OUT, errors) => {
  await page.evaluate(() => { location.hash = 'projects'; const tb = document.querySelector('#tourBox'); if (tb) tb.style.display = 'none'; });
  await page.waitForTimeout(900);
  const cards = await page.$$eval('.pj-card[href^="#proj-"]', (a) => a.map((x) => x.getAttribute('href') + ' ' + x.textContent.replace(/\s+/g, ' ').slice(0, 90)));
  console.log('CARDS', JSON.stringify(cards));
  await page.screenshot({ path: OUT + '/rayk-list.png' });
  await page.evaluate(() => { location.hash = 'proj-rayk1'; }); await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/rayk-proj.png', fullPage: false });
  const tabs = await page.$$eval('[data-x="projtab"]', (a) => a.map((x) => x.dataset.t + ':' + x.textContent.trim()));
  console.log('TABS', JSON.stringify(tabs));
  for (const t of ['building', 'prices', 'tour']) { const b = await page.$(`[data-x="projtab"][data-t="${t}"]`); if (b) { await b.click(); await page.waitForTimeout(1500); await page.screenshot({ path: OUT + '/rayk-tab-' + t + '.png', fullPage: true }); } }
  for (const k of ['1-1', '1-3', '3-0']) {
    const b0 = await page.$('[data-x="projtab"][data-t="building"]'); if (b0) { await b0.click(); await page.waitForTimeout(800); }
    const u = await page.$(`[data-x="projunit"][data-k="${k}"]`);
    console.log('UNITBTN', k, !!u);
    if (!u) continue;
    await u.click(); await page.waitForTimeout(1800);
    await page.screenshot({ path: OUT + '/rayk-unit-' + k + '.png', fullPage: true });
    const txt = await page.evaluate(() => (document.querySelector('#view') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 700));
    console.log('UNIT', k, txt);
  }
  console.log('ERRORS', JSON.stringify(errors));
};
