// HOOK (Orel 2026-11-26 "המשימות לא עוברות לשבוע הבא - של תמרה"): WHO=orel,mor HOOK=live/test/task-move.cjs node live/test/e2e.cjs <outdir> --shots
// mor: add a task for today, click its date chip, pick next week 11:15, force a redraw (editor stays), save -> task moved + note.
// then on the tasks screen: move it again from there.
const path = require('path');
module.exports = async (page, out) => {
  const step = global.TM_N = (global.TM_N || 0) + 1; if (step === 1) return;
  const log = (...a) => console.log('TASKMOVE', ...a), W = (ms = 600) => page.waitForTimeout(ms), DB = global.FAKE_DB;
  const row = [...DB.app_leads.values()].find((r) => r.data && r.data.rep === 'dana'); if (!row) return log('no lead');
  await page.evaluate((x) => { location.hash = 'client-' + x; }, row.id); await W(1200);
  await page.fill(`[id="nt-text-${row.id}"]`, 'בדיקה להזזה'); await page.click(`[data-x="tadd"][data-id="${row.id}"]`); await W(1500);
  const task = () => (DB.app_leads.get(row.id).data.tasks || []).find((x) => x.text === 'בדיקה להזזה');
  const t0 = task(); log('added', t0 && t0.at);
  await page.click(`[data-x="tkmv"][data-t="${t0.id}"]`); await W(600);
  const k = `mv-${row.id}-${t0.id}`, nd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  await page.fill(`[id="nt-date-${k}"]`, nd); await page.fill(`[id="nt-time-${k}"]`, '11:15');
  await page.click('body', { position: { x: 5, y: 5 } }); await page.click('#syncBtn'); await W(2500);
  log('editor after redraw', await page.$eval(`[id="nt-date-${k}"]`, (x) => x.value).catch(() => 'GONE'), await page.$eval(`[id="nt-time-${k}"]`, (x) => x.value).catch(() => 'GONE'), 'expected', nd);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'taskmove-edit.png') });
  await page.click(`[data-x="tkmvok"][data-t="${t0.id}"]`); await W(1500);
  const t1 = task(); log('moved', t1.at, 'by', t1.by, 'note', JSON.stringify((DB.app_leads.get(row.id).data.notes || []).slice(-1)));
  log('chip', await page.$eval(`[data-x="tkmv"][data-t="${t0.id}"]`, (x) => x.textContent).catch(() => '-'));
  await page.evaluate(() => { location.hash = 'tasks'; }); await W(1200);
  await page.click(`[data-x="tkmv"][data-t="${t0.id}"]`); await W(600);
  const nd2 = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  await page.fill(`[id="nt-date-${k}"]`, nd2); await page.click(`[data-x="tkmvok"][data-t="${t0.id}"]`); await W(1500);
  log('moved from tasks screen', task().at, 'expected', nd2);
  if (process.argv.includes('--shots')) await page.screenshot({ path: path.join(out, 'taskmove-tasks.png') });
};
