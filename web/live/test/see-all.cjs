// HOOK for e2e.cjs (0157 every card for the team, read only): GSRCH=1 WHO=mor HOOK=live/test/see-all.cjs node live/test/e2e.cjs <outdir>
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('SA', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'home'; }); await W(4000);
  const pop = () => page.evaluate(() => { const p = document.getElementById('gsPop'); return !p || p.hidden ? '(closed)' : [...p.querySelectorAll('.gs-row')].map((r) => r.dataset.gs + ' | ' + r.innerText.replace(/\s+/g, ' ').trim()).join('\n   '); });
  const typeIn = async (sel, q) => { await page.fill(sel, ''); await page.click(sel); await page.type(sel, q, { delay: 15 }); await W(1100); };
  log('start', JSON.stringify(await page.evaluate(() => window.__saDbg())));
  await typeIn('#gsHomeQ', 'סתיו'); await W(1500); log('search "סתיו" ->\n   ' + await pop());
  await page.screenshot({ path: path.join(out, 'sa-search.png') });
  const has = await page.$$eval('#gsPop .gs-row[data-gs="FB-GS2"]', (x) => x.length); log('other person row shown', has);
  if (!has) return;
  log('pop now', await pop()); await page.click('#gsPop .gs-row[data-gs="FB-GS2"]', { timeout: 5000 }); await W(1500);
  log('hash', await page.evaluate(() => location.hash), 'banner', await page.$eval('.sa-banner', (x) => x.innerText).catch(() => '(none)'), 'ro', await page.evaluate(() => document.body.classList.contains('sa-ro')));
  log('card name', await page.$eval('#view h1, #view .cc-name', (x) => x.textContent.trim()).catch(() => '?'), 'dbg', JSON.stringify(await page.evaluate(() => window.__saDbg())));
  log('styles', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#view button')].slice(0, 6).map((b) => [b.textContent.trim().slice(0, 12), getComputedStyle(b).opacity, getComputedStyle(b).pointerEvents, !!b.closest('#view')]))));
  await page.screenshot({ path: path.join(out, 'sa-card.png') });
  // try to type into the card: inputs are off
  const inp = await page.$('#view input:not([type=hidden]), #view textarea'); if (inp) { try { await inp.click({ timeout: 1500 }); log('input clickable (BAD?)'); } catch (_) { log('input not clickable (ok)'); } }
  await W(1500); log('server name', global.FAKE_DB.app_leads.get('FB-GS2').data.name, 'patches to GS2', (global.PATCHED || []).filter((x) => x === 'FB-GS2').length);
  await page.evaluate(() => { location.hash = 'home'; }); await W(4000);
  log('after leaving', JSON.stringify(await page.evaluate(() => window.__saDbg())));
  log('views', JSON.stringify(global.LVIEW || []), 'finds', global.LFIND || 0, 'errors', errors.length, errors.slice(0, 3).join(' | '));
};
