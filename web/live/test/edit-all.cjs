// HOOK for e2e.cjs (0169 Tamara changes every client): GSRCH=1 WHO=tamara HOOK=live/test/edit-all.cjs node live/test/e2e.cjs <outdir>
// also WHO=mor: the same card stays read only and nothing is saved
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('EA', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await W(4000);
  await page.fill('#gsHomeQ', ''); await page.click('#gsHomeQ'); await page.type('#gsHomeQ', 'סתיו', { delay: 15 }); await W(2500);
  if (!(await page.$('#gsPop .gs-row[data-gs="FB-GS2"]'))) { log('FAIL: other person row not shown'); return; }
  await page.click('#gsPop .gs-row[data-gs="FB-GS2"]'); await W(1800);
  const D = () => global.FAKE_DB.app_leads.get('FB-GS2').data;
  const st = () => page.evaluate(() => ({ hash: location.hash, ro: document.body.classList.contains('sa-ro'), banner: (document.querySelector('.sa-banner') || {}).innerText || '', dbg: window.__saDbg() }));
  log('opened', JSON.stringify(await st()));
  await page.screenshot({ path: path.join(out, 'ea-card.png') });
  // status change from the card's smart status menu
  try { await page.click('.ss-dd > summary', { timeout: 2000 }); await W(200); await page.click('[data-ccss="follow"]', { timeout: 2000 }); await W(2000); log('status clicked'); } catch (e) { log('status NOT clickable'); }
  log('after status: server ss', D().ss, 'rep', D().rep, 'saves', JSON.stringify((global.LSAVE || []).map((x) => Object.keys(x.p_set || {}))));
  // a task for herself
  try {
    await page.fill('[id="nt-text-FB-GS2"]', 'בדיקה: להתקשר ללקוח של שניר', { timeout: 2000 });
    await page.click('[data-x="tadd"][data-id="FB-GS2"]', { timeout: 2000 }); await W(2500); log('task added');
  } catch (e) { log('task NOT addable'); }
  log('after task', JSON.stringify(await st()), 'server tasks', JSON.stringify((D().tasks || []).map((t) => [t.text, t.who])), 'tw', JSON.stringify(D().tw || null));
  await page.screenshot({ path: path.join(out, 'ea-card-after.png') });
  await page.evaluate(() => { location.hash = 'tasks'; }); await W(2500);
  log('tasks screen has it', await page.$$eval('.task .t-txt', (x) => x.some((y) => /להתקשר ללקוח של שניר/.test(y.textContent))));
  log('after leaving', JSON.stringify(await st()));
  log('errors', errors.length, errors.slice(0, 3).join(' | '));
};
