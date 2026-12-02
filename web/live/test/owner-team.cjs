// HOOK (Orel 2026-11-26 "תן להם אופציה גם לשנות מנהל לקוח"): WHO=orel,tamara HOOK=live/test/owner-team.cjs node live/test/e2e.cjs <outdir> --shots
// tamara: her client's card has "שינוי מנהל לקוח"; she picks Mor -> rep=dana, asg, note; status untouched (no "ליד חדש").
const path = require('path');
module.exports = async (page, out) => {
  const step = global.OT_N = (global.OT_N || 0) + 1; if (step === 1) return;
  const log = (...a) => console.log('OWNERTEAM', ...a), W = (ms = 600) => page.waitForTimeout(ms), DB = global.FAKE_DB;
  const row = [...DB.app_leads.values()].find((r) => r.data && r.data.coord === 'shiran' && r.data.rep !== 'dana'); if (!row) return log('no lead');
  const ss0 = row.data.ss;
  await page.evaluate((x) => { location.hash = 'client-' + x; }, row.id); await W(1500);
  log('button', await page.$eval(`[data-la-one="${row.id}"]`, (x) => x.textContent.trim()).catch(() => 'NONE'));
  if (process.argv.includes('--shots')) { await page.evaluate((x) => { const b = document.querySelector(`[data-la-one="${x}"]`); if (b) b.style.outline = '3px solid #e5484d'; }, row.id); await page.screenshot({ path: path.join(out, 'owner-btn.png'), clip: { x: 0, y: 0, width: 1400, height: 520 } }); await page.evaluate((x) => { const b = document.querySelector(`[data-la-one="${x}"]`); if (b) b.style.outline = ''; }, row.id); }
  await page.click(`[data-la-one="${row.id}"]`); await W(400);
  log('people', await page.$$eval('.la-p', (x) => x.map((y) => y.textContent.trim()).join(' | ')));
  log('fresh checked by default?', await page.$eval('#laFresh', (x) => x.checked));
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'owner-pick.png') });
  await page.check('input[name="laTo"][value="dana"]'); await page.click('[data-la="yes"]'); await W(1500);
  const d = DB.app_leads.get(row.id).data;
  log('after: rep', d.rep, 'coord', d.coord, 'asg.to', d.asg && d.asg.to, 'ss same?', d.ss === ss0, 'note', JSON.stringify((d.notes || []).slice(-1)));
  log('toast', await page.$eval('#toast', (x) => x.textContent).catch(() => '-'));
  log('header', await page.$$eval('.cc-top', (x) => (x[0] ? x[0].textContent.match(/מוכר \/ מתאם\s*[^מ]*/) : null) + ''));
};
