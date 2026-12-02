// HOOK for e2e.cjs (0082 merge, 0093 everyone): DUPM=1 WHO=orel,mor (the first run only seeds) / WHO=orel,orel,shon HOOK=live/test/lmerge.cjs node live/test/e2e.cjs <outdir>
// orel: the "ליד כפול" chip opens the comparison, "מיזוג" -> pick the card that stays -> one card; an old link to the merged card
//       opens the one that stayed; סל מחזור -> שחזור brings both back. mor (seller of both cards): merges too (0093). shon (coordinator of neither): comparison only, no merge button.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('LMERGE', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(1000); };
  const n = (sel) => page.$$eval(sel, (x) => x.length);
  await W(2500); await go('leads'); log('in list', await page.evaluate(() => document.body.innerText.includes('בר מיארה')), 'persona', await page.evaluate(() => document.body.innerText.slice(0, 0)));
  await go('client-IG-259548800');
  log('hash', await page.evaluate(() => location.hash), 'dup chips', await n('.dup-chip'), 'cc', await n('.cc-tags'), 'tags', await page.$eval('.cc-tags', (x) => x.textContent).catch(() => '-'));
  if (!(await n('.dup-chip'))) { log('no duplicate on screen (first run seeds the demo data)'); return; }
  await page.screenshot({ path: path.join(out, 'lm-card.png') });
  await page.click('.dup-chip'); await W(500);
  log('compare cols', await n('#lmOv .lm-col'), 'merge buttons', await n('#lmOv [data-lmmerge]'));
  await page.screenshot({ path: path.join(out, 'lm-compare.png') });
  const canMerge = (await n('#lmOv [data-lmmerge]')) > 0;
  if (!canMerge) { await page.click('#lmOv [data-lmopen]'); await W(900); log('open other ->', await page.evaluate(() => location.hash)); return; }
  await page.click('#lmOv [data-lmmerge]'); await W(400);
  log('choose: options', await n('input[name="lmKeep"]'), 'default', await page.$eval('input[name="lmKeep"]:checked', (x) => x.value));
  await page.screenshot({ path: path.join(out, 'lm-choose.png') });
  // cancel first: nothing happens
  await page.click('[data-lm="no"]'); await W(300);
  log('after cancel calls', (global.MERGE_LOG || []).length);
  await page.click('.dup-chip'); await W(300); await page.click('#lmOv [data-lmmerge]'); await W(300);
  await page.click('[data-lm="yes"]'); await W(1200);
  log('merged', JSON.stringify(global.MERGE_LOG || []), 'hash', await page.evaluate(() => location.hash), 'toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''));
  log('leads with phone', JSON.stringify([...(global.MERGES || [])]));
  log('dup chips now', await n('.dup-chip'), 'merged chip', await page.$eval('.lm-from', (x) => x.textContent).catch(() => 'none'));
  await page.screenshot({ path: path.join(out, 'lm-after.png') });
  // an old link to the merged card
  const keep = (global.MERGE_LOG || [[]])[0][0], drop = (global.MERGE_LOG || [[]])[0][1];
  await go('leads'); await go('client-' + drop); await W(1500);
  log('old link', drop, '->', await page.evaluate(() => location.hash), 'expected #client-' + keep);
  // undo
  await go('trash'); await W(800);
  log('bin rows', await n('.md-row'), await page.$eval('.md-row', (x) => x.textContent.replace(/\s+/g, ' ').trim()).catch(() => ''));
  await page.screenshot({ path: path.join(out, 'lm-trash.png') });
  await page.click('[data-mdr]'); await W(900);
  log('after undo toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''), 'leads', JSON.stringify([...(global.MERGES || [])]));
  await go('client-' + keep); log('dup chips after undo', await n('.dup-chip'), 'merged chip', await n('.lm-from'));
};
