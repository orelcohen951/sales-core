// HOOK for e2e.cjs (Orel 2026-12-01 "אז תרשום לי על מי זה"): WHO=orel HOOK=live/test/task-owner.cjs node live/test/e2e.cjs <outdir> --shots
// the client card's "המשימה הבאה" strip and every task row say whose the task is ("באחריות מור"), also a task without "who".
const path = require('path');
module.exports = async (page, out) => {
  const log = (...a) => console.log('TOWN', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(1000); };
  await go('leads');
  const DB = global.FAKE_DB;
  const row = [...DB.app_leads.values()].find((r) => r.data && r.data.rep === 'dana' && !['won'].includes(r.data.stage));
  const id = row.id;
  await go('client-' + id); await W(500);
  await page.fill(`[id="nt-text-${id}"]`, 'פולואפ בר');
  await page.click(`[id="nt-who-${id}"] summary`);
  await page.uncheck(`input[name="nt-who-${id}"][value="orel"]`); await page.check(`input[name="nt-who-${id}"][value="dana"]`);
  await page.click(`[data-x="tadd"][data-id="${id}"]`); await W(1500);
  log('saved', JSON.stringify(((DB.app_leads.get(id) || {}).data || {}).tasks));
  await go('client-' + id); await W(500);
  log('strip', JSON.stringify(await page.$eval('.cc-next small', (x) => x.textContent.trim()).catch((e) => 'ERR ' + e)));
  await page.evaluate(() => { const d = document.querySelector('details.cc-sec[data-cc="tasks"]'); if (d) d.open = true; });
  log('rows', JSON.stringify(await page.$$eval('.task .t-meta', (x) => x.map((y) => y.textContent.trim()))));
  await page.evaluate(() => window.scrollTo(0, 0)); await W(200);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'task-owner-top.png') });
  const t = await page.$('details.cc-sec[data-cc="tasks"]'); if (t) { await t.scrollIntoViewIfNeeded(); await W(200); if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'task-owner-list.png') }); }
  await go('leads');
  log('leads cell', JSON.stringify(await page.$$eval('td', (x) => (x.find((y) => /פולואפ בר/.test(y.textContent)) || {}).textContent || '-')));
};
