// HOOK for e2e.cjs (0059 manager delete): WHO=orel,tohar HOOK=live/test/mdel.cjs node live/test/e2e.cjs <outdir>
// orel: delete a note, a task, the meeting, an agreement and the client (each after the confirmation), then restore from סל מחזור.
// tohar (office manager) and the team: no delete buttons, no recycle bin.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MDEL', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  const n = (sel) => page.$$eval(sel, (x) => x.length);
  await go('leads');
  const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
  await go('client-' + ids[0]); const me = (await n('.md-lead')) > 0;
  log('canDelete', me, 'leads on screen', ids.length);
  if (!me) {
    await go('client-' + ids[0]);
    log('no buttons on card:', await n('[data-mdk]'));
    await go('trash'); log('trash route ->', await page.evaluate(() => location.hash), 'bin rows', await n('.md-row'));
    return;
  }
  // a client with notes + tasks + meeting
  let id = null;
  for (const x of ids) { await go('client-' + x); const f = [await n('.cn-h .md-x'), await n('.cc-meet + .md-x'), await n('#cnHist .cn-i')]; log('lead', x, 'noteBtns/meetBtn/rows', f.join('/')); if (f[0] && !id) id = x; }
  await go('client-' + id);
  log('client', id);
  await page.screenshot({ path: path.join(out, 'md-card.png') });
  // note: cancel first, then delete
  const notes0 = await n('#cnHist .cn-i');
  await page.click('#cnHist .cn-h .md-x'); await W(300);
  await page.screenshot({ path: path.join(out, 'md-confirm.png') });
  log('dialog', await page.$eval('.md-box h3', (x) => x.textContent));
  await page.click('[data-md="no"]'); await W(300);
  log('after cancel notes', await n('#cnHist .cn-i'), '=', notes0, 'calls', (global.MDEL_LOG || []).length);
  await page.click('#cnHist .cn-h .md-x'); await W(200); await page.click('[data-md="yes"]'); await W(900);
  log('after delete notes', await n('#cnHist .cn-i'), '(was', notes0 + ')', 'toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''));
  // task
  await page.evaluate(() => { const d = document.querySelector('details.cc-sec[data-cc="tasks"]'); if (d) d.open = true; }); await W(500);
  const t0 = await n('.task .md-x'); log('task buttons', t0);
  if (t0) { await page.click('.task .md-x'); await W(200); await page.click('[data-md="yes"]'); await W(900); await page.evaluate(() => { const d = document.querySelector('details.cc-sec[data-cc="tasks"]'); if (d) d.open = true; }); await W(400); log('task buttons after', await n('.task .md-x')); }
  // meeting
  if (await n('.cc-meet + .md-x')) { await page.click('.cc-meet + .md-x'); await W(200); } else log('no meeting on this client');
  if (await n('.md-ov')) { await page.click('[data-md="yes"]'); await W(900);
  log('meeting after', await page.$eval('.cc-meet b', (x) => x.textContent)); }
  // agreements tab
  await page.click('[data-x="ctab"][data-t="contracts"]').catch(() => {}); await W(900);
  log('agreement buttons', await n('.ct-row .md-x'));
  await page.screenshot({ path: path.join(out, 'md-contracts.png') });
  if (await n('.ct-row .md-x')) { const c0 = await n('.ct-row'); await page.click('.ct-row .md-x'); await W(200); await page.click('[data-md="yes"]'); await W(900); log('agreements', c0, '->', await n('.ct-row')); }
  // the client itself
  await go('client-' + id);
  await page.click('.md-lead'); await W(200); await page.click('[data-md="yes"]'); await W(1200);
  log('after lead delete hash', await page.evaluate(() => location.hash), 'still in list', await n(`[data-id="${id}"]`));
  // recycle bin
  await go('trash');
  log('bin rows', await n('.md-row'), 'kinds', await page.$$eval('.md-row .chip:first-child', (x) => x.map((y) => y.textContent).join(',')));
  await page.screenshot({ path: path.join(out, 'md-trash.png') });
  await page.click('.md-row [data-mdr]'); await W(900);   // newest first = the client
  await go('client-' + id);
  log('restored client card', await n('.cc-nm h1'), 'errors', errors.filter((e) => !/HTTP 4/.test(e)).join(' | ').slice(0, 800));
  log('server calls', (global.MDEL_LOG || []).join(','));
};
