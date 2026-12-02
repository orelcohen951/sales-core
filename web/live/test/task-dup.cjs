// HOOK for e2e.cjs (Orel 2026-11-30, "אצל תמרה זה מקפיץ כל משימה פעמיים"):
// WHO=orel,tamara HOOK=live/test/task-dup.cjs node live/test/e2e.cjs <outdir>
// tamara: open a lead in the quick view, then "כניסה לכרטיס לקוח מלא", add a task for "לי" -> exactly ONE copy is saved.
module.exports = async (page) => {
  global.TD_N = (global.TD_N || 0) + 1; if (global.TD_N === 1) return;   // orel: loads the demo seed
  const W = (ms = 800) => page.waitForTimeout(ms);
  const log = (...a) => console.log('TASKDUP', ...a);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; location.hash = 'leads'; }); await W(1500);
  for (const e of (await page.$$('[data-lead]')).slice(0, 15)) {
    try { await e.click({ timeout: 1500 }); } catch (_) { continue; } await W(1000);
    if (!(await page.$eval('#drawer', (d) => d.classList.contains('open')))) continue;
    const id = await page.$eval('#drawer', (d) => d.dataset.id);
    await page.click('#drawer [data-x="opendeal"]'); await W(1500);
    log('checked boxes on page', await page.$$eval(`input[name="nt-who-${id}"]:checked`, (x) => x.length));
    const tasksOf = () => (((global.FAKE_DB.app_leads.get(id) || {}).data || {}).tasks || []);
    const before = tasksOf().length;
    await page.fill(`[id="nt-text-${id}"]:not(#drawer *)`, 'בדיקה כפולה');
    await page.click(`[data-x="tadd"][data-id="${id}"]:not(#drawer *)`); await W(2500);
    const nu = tasksOf().slice(before);
    log('new copies', nu.length, nu.map((t) => t.who).join(','), nu.length === 1 ? 'PASS' : 'FAIL');
    return;
  }
  log('FAIL no drawer');
};
