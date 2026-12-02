// HOOK for e2e.cjs (meet-detail.js + 0140): WHO=orel FBK=1 HOOK=live/test/meet-detail.cjs node live/test/e2e.cjs <outdir> --shots
// Books a meeting for the FBK test client, opens it from the calendar (details window), moves it, then cancels it from the window.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MD', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  await page.evaluate(() => { location.hash = '#home'; }); await W(1000);
  let ID = '';
  for (let i = 1; i < 30 && !ID; i++) { const id = 'N' + i;
    await page.evaluate((id) => { const b = document.createElement('button'); b.dataset.x = 'qbook'; b.dataset.id = id; document.body.appendChild(b); b.click(); b.style.display = 'none'; }, id); await W(700);
    if (await page.$('.fbk') && !(await page.$('.fbk .cb-warn'))) ID = id; }
  const SEL = '.cal-e[data-id="' + ID + '"]'; log('lead', ID);
  const find = async () => { for (let i = 0; i < 4; i++) { const h = await page.$(SEL); if (h) return h; await page.click('[data-x="calnav"][data-n="1"]').catch(() => {}); await W(600); } return page.$(SEL); };
  const toCal = async () => { await page.evaluate(() => { location.hash = '#cal'; }); await W(1200); await page.click('[data-x="calmode"][data-m="week"]').catch(() => {}); await page.click('[data-x="calwho"][data-w="or"]').catch(() => {}); await W(800); };
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; });
  await W(1500);
  await page.click('[data-x="fbkwho"][data-w="or"]'); await W(600);
  const slot = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[b.length - 1]; return x.dataset.d + ' ' + x.dataset.t; });
  const [sd, stt] = slot.split(' ');
  await page.click(`[data-x="fbkslot"][data-d="${sd}"][data-t="${stt}"]`); await W(400);
  await page.click('[data-x="fbkok"]'); await W(2000);
  log('booked', JSON.stringify((global.FBKF || []).map((x) => [x.p_owner, x.p_date, x.p_time])));
  await toCal();
  const has = await find(); log('event in calendar', !!has);
  if (has) { await has.click(); await W(600); }
  log('window', await page.$eval('#mtdBox .mtd', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
  log('buttons', JSON.stringify(await page.$$eval('#mtdBox [data-x]', (b) => b.map((x) => x.dataset.x))));
  if (shots) await page.screenshot({ path: path.join(out, 'md-window.png') });
  log('hash still cal', await page.evaluate(() => location.hash));
  await page.keyboard.press('Escape'); await W(300); log('closed by Esc', !(await page.$('#mtdBox .mtd')));
  // reopen -> שינוי מועד -> client card with the move card
  const h1 = await page.$(SEL); if (h1) { await h1.click(); await W(500); await page.click('[data-x="mtdmove"]'); await W(1500); }
  log('move card', await page.$eval('.fbk h3', (h) => h.textContent.trim()).catch(() => 'none'), await page.evaluate(() => location.hash));
  const s2 = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[0]; return x.dataset.d + ' ' + x.dataset.t; });
  const [d2, t2] = s2.split(' ');
  await page.click(`[data-x="fbkslot"][data-d="${d2}"][data-t="${t2}"]`); await W(400);
  await page.click('[data-x="fbknotify"]'); await W(200);
  if (shots) await page.screenshot({ path: path.join(out, 'md-move.png') });
  await page.click('[data-x="fbkok"]'); await W(1500);
  log('moved', JSON.stringify(global.FBKM || []), 'to', s2);
  log('meet row', await page.$eval('.cc-meet', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
  // cancel from the window
  await toCal(); await page.click('[data-x="calnav"][data-n="0"]').catch(() => {}); await W(600);
  const h2 = await find();
  if (h2) { await h2.click(); await W(500); await page.click('[data-x="mtdcancel"]'); await W(200); await page.click('[data-x="mtdcancel"]'); await W(1500); }
  log('cancelled', JSON.stringify(global.FBKC || []), 'window closed', !(await page.$('#mtdBox .mtd')));
  // a Fireberry meeting from cal_team (today)
  await page.click('[data-x="calwho"][data-w="all"]').catch(() => {}); await page.click('[data-x="calnav"][data-n="0"]').catch(() => {}); await W(900);
  const ct = await page.$$('.cal-e.k-meet'); log('meet events', ct.length);
  if (ct[0]) { await ct[0].click(); await W(500); log('fb window', await page.$eval('#mtdBox .mtd', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none')); if (shots) await page.screenshot({ path: path.join(out, 'md-fb.png') }); await page.click('#mtdBox .mtd-bg', { position: { x: 5, y: 5 } }); await W(300); log('closed by background', !(await page.$('#mtdBox .mtd'))); }
  log('errors', errors.join(' | ').slice(0, 600));
};
