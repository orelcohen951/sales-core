// HOOK for e2e.cjs (0163 guest invite): WHO=tamara FBK=1 HOOK=live/test/meet-guest.cjs node live/test/e2e.cjs <outdir> --shots
// Client card -> קביעת פגישה -> slot -> type a guest email -> book. Checks meet_book then meet_guest with that email, and the toast.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('MG', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  await page.evaluate(() => { location.hash = '#home'; }); await W(1000);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; });
  let ID = '';
  for (let i = 0; i < 30 && !ID; i++) { const id = i ? 'N' + i : 'FB-0F6B1C2E-1111-4222-8333-44445555FBK1';
    await page.evaluate((id) => { const b = document.createElement('button'); b.dataset.x = 'qbook'; b.dataset.id = id; document.body.appendChild(b); b.click(); b.style.display = 'none'; }, id); await W(700);
    if (await page.$('.fbk') && !(await page.$('.fbk .cb-warn'))) ID = id; }
  log('lead', ID); await W(1200);
  log('field', !!(await page.$('#fbkGuest')), await page.$eval('#fbkGuest', (i) => i.placeholder).catch(() => 'none'));
  const s = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[1] || b[0]; return x.dataset.d + ' ' + x.dataset.t; });
  const [sd, st] = s.split(' ');
  await page.click(`[data-x="fbkslot"][data-d="${sd}"][data-t="${st}"]`); await W(400);
  await page.fill('#fbkGuest', 'bad@'); await W(200);
  log('bad hint shown', await page.$eval('.fbk-gerr', (x) => !x.hidden));
  await page.click('[data-x="fbkok"]'); await W(500);
  log('blocked', JSON.stringify(global.FBKF || []).length < 5 ? 'no book' : 'booked', await page.textContent('#toast'));
  await page.fill('#fbkGuest', 'Client.Test@gmail.com'); await W(200);
  log('hint hidden', await page.$eval('.fbk-gerr', (x) => x.hidden), 'focus kept', await page.evaluate(() => document.activeElement && document.activeElement.id));
  if (shots) await page.screenshot({ path: path.join(out, 'mg-card.png') });
  await page.click('[data-x="fbkok"]'); await W(2000);
  log('booked', JSON.stringify((global.FBKF || []).map((x) => [x.p_owner, x.p_date, x.p_time])));
  log('guest', JSON.stringify(global.FBKG || []));
  log('toast', await page.textContent('#toast'));
  log('errors', JSON.stringify(errors));
};
