// HOOK for e2e.cjs (search anything -> client card): GSRCH=1 WHO=orel,orel,tamara HOOK=live/test/gsearch.cjs node live/test/e2e.cjs <outdir>
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('GS', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await W(900); log('landing', await page.evaluate(() => location.hash));
  const pop = () => page.evaluate(() => { const p = document.getElementById('gsPop'); return !p || p.hidden ? '(closed)' : [...p.querySelectorAll('.gs-row')].map((r) => r.dataset.gs + ' | ' + r.innerText.replace(/\s+/g, ' ').trim()).join('\n   ') || p.innerText.trim(); });
  const typeIn = async (sel, q) => { await page.fill(sel, ''); await page.click(sel); await page.type(sel, q, { delay: 15 }); await W(900); };
  log('home box', await page.$$eval('#gsHomeQ', (x) => x.length), 'errors', errors.slice(0, 3).join(' | '));
  if (!(await page.$$eval('#gsHomeQ', (x) => x.length))) return;
  const cases = [['טסטרמן', 'name'], ['טסטרמן עומרי', 'words reversed'], ['0507778899', 'phone digits'], ['+972 50-777-8899', 'phone intl'], ['972507778899', 'phone 972'], ['omri.test@', 'email'], ['9f3a77c2', 'fireberry id'], ['זיקוקים', 'note text (server)'], ['052-333-4444', 'hidden lead phone'], ['hidden@example', 'hidden lead email']];
  await typeIn('#gsHomeQ', 'עומרי'); if (!(await page.$$eval('#gsPop .gs-row', (x) => x.length)) && !process.env.GS_HIDDEN_ONLY) { log('no test lead in the browser (first run seeds)'); }
  for (const [q, what] of cases) { await typeIn('#gsHomeQ', q); log(`[${what}] "${q}" ->\n   ` + (await pop())); }
  if (!(await page.$$eval('#gsPop .gs-row', (x) => x.length)) && (await pop()).includes('לא נמצא')) { await typeIn('#gsHomeQ', 'טסטרמן'); if ((await pop()).includes('לא נמצא')) { log('test lead not visible to this user: stop'); return; } }
  await typeIn('#gsHomeQ', 'טסטרמן'); await page.screenshot({ path: path.join(out, 'gs-home.png') });
  await page.keyboard.press('Enter'); await W(1200);
  log('Enter on one match ->', await page.evaluate(() => location.hash), 'card name', await page.$eval('#view h1, #view .cc-name', (x) => x.textContent.trim()).catch(() => '?'));
  // top bar: click a row
  await typeIn('#q', '050-777'); await page.screenshot({ path: path.join(out, 'gs-top.png') });
  await page.click('#gsPop .gs-row'); await W(1200);
  log('click row ->', await page.evaluate(() => location.hash));
  // top bar: several matches + Enter -> list
  await typeIn('#q', 'זיקוקים'); await page.keyboard.press('Enter'); await W(1000);
  log('Enter on many ->', await page.evaluate(() => location.hash), 'list filter box', await page.$eval('#lq', (x) => x.value).catch(() => '?'));
  log('server calls', global.LSEARCH || 0, 'errors', errors.length, errors.slice(0, 3).join(' | '));
};
