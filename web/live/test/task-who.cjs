// HOOK for e2e.cjs (0110, Orel 2026-11-25): WHO=orel,mor,snir HOOK=live/test/task-who.cjs node live/test/e2e.cjs <outdir> --shots
// mor: a status change to "אין מענה" adds no task; a task for שניר is saved with who=yossi, by=dana.
// snir: that task is in his tasks screen with "ממור".
const path = require('path');
module.exports = async (page, out, errors) => {
  const step = global.TW_N = (global.TW_N || 0) + 1;
  const log = (...a) => console.log('TASKWHO', step, ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(1000); };
  const DB = global.FAKE_DB;
  const tasksOf = (id) => ((DB.app_leads.get(id) || {}).data || {}).tasks || [];
  if (step === 1) return;   // orel: loads the demo seed
  if (step === 2) {
    const row = [...DB.app_leads.values()].find((r) => r.data && r.data.rep === 'dana' && r.data.coord !== 'yossi' && r.data.rep !== 'yossi' && !r.data.fp && !['meeting', 'proposal', 'won'].includes(r.data.stage));
    if (!row) { log('no lead of Mor'); return; }
    global.TW_ID = row.id;
    await go('client-' + row.id);
    const before = tasksOf(row.id).length;
    log('picker options', await page.$$eval(`input[name="nt-who-${row.id}"]`, (x) => x.map((o) => o.value + (o.checked ? '*' : '')).join(',')));
    await page.fill(`[id="nt-text-${row.id}"]`, 'בדיקה: לבדוק תקציב');
    await page.click(`[id="nt-who-${row.id}"] summary`);
    await page.check(`input[name="nt-who-${row.id}"][value="yossi"]`); await page.check(`input[name="nt-who-${row.id}"][value="shiran"]`);
    log('summary', await page.$eval(`[id="nt-who-${row.id}"] summary`, (x) => x.textContent));
    if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'taskwho-pick.png') });
    await page.click(`[data-x="tadd"][data-id="${row.id}"]`); await W(2500);
    const t = tasksOf(row.id);
    log('tasks before', before, 'after', t.length, 'new', JSON.stringify(t.slice(before)));
    log('toast', await page.$eval('#toast', (x) => x.textContent).catch(() => '-'));
    log('card meta', await page.$$eval('.task .t-meta', (x) => x.map((y) => y.textContent.trim()).filter((s) => /לשניר|ל.ניר/.test(s)).join(' | ')));
    if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'taskwho-card.png') });
    await go('tasks');
    log('mor tasks screen has hers?', await page.$$eval('.task .t-txt', (x) => x.some((y) => /לבדוק תקציב/.test(y.textContent))));
  } else {
    await go('tasks');
    const rows = await page.$$eval('.task .t-txt', (x) => x.map((y) => y.textContent.trim()).filter((s) => /לבדוק תקציב/.test(s)));
    log('snir tasks screen', JSON.stringify(rows));
    if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'taskwho-snir.png') });
  }
};
