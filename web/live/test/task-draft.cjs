// HOOK (Orel 2026-11-26 "מחזיר כל הזמן להיום"): WHO=orel,mor HOOK=live/test/task-draft.cjs node live/test/e2e.cjs <outdir>
// mor: type a task, pick next week + 15:30 + Snir, force a redraw (sync button), the form keeps it; add -> saved with that date.
module.exports = async (page) => {
  const step = global.TD_N = (global.TD_N || 0) + 1; if (step === 1) return;
  const log = (...a) => console.log('TASKDRAFT', ...a), W = (ms = 600) => page.waitForTimeout(ms), DB = global.FAKE_DB;
  const row = [...DB.app_leads.values()].find((r) => r.data && r.data.rep === 'dana'); if (!row) return log('no lead');
  await page.evaluate((x) => { location.hash = 'client-' + x; }, row.id); await W(1200);
  const q = (k) => `[id="nt-${k}-${row.id}"]`;
  const nd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  await page.fill(q('text'), 'בדיקה שבוע הבא'); await page.fill(q('date'), nd); await page.fill(q('time'), '15:30');
  await page.click(`${q('who')} summary`); await page.check(`input[name="nt-who-${row.id}"][value="yossi"]`);
  await page.click('body', { position: { x: 5, y: 5 } }); await page.click('#syncBtn'); await W(2500);
  log('after redraw', await page.$eval(q('text'), (x) => x.value), await page.$eval(q('date'), (x) => x.value), await page.$eval(q('time'), (x) => x.value),
    await page.$$eval(`input[name="nt-who-${row.id}"]:checked`, (x) => x.map((y) => y.value).join(',')), 'expected date', nd);
  await page.click(`[data-x="tadd"][data-id="${row.id}"]`); await W(1500);
  const t = (DB.app_leads.get(row.id).data.tasks || []).filter((x) => x.text === 'בדיקה שבוע הבא');
  log('saved', JSON.stringify(t.map((x) => [x.at, x.who])));
  log('form after add', await page.$eval(q('date'), (x) => x.value), JSON.stringify(await page.$eval(q('text'), (x) => x.value)));
};
