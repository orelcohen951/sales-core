// HOOK for e2e.cjs (book-meet.js week picker + 0153): WHO=tamara FBK=1 HOOK=live/test/book-far.cjs node live/test/e2e.cjs <outdir> --shots
// Client card -> קביעת פגישה -> next weeks, jump to a date ~4 months ahead, book there. Checks the calendar rows load for that week
// and the card cannot go past 5 months.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('BF', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  const ct = []; page.on('request', (r) => { if (r.url().includes('/rpc/cal_team')) ct.push(JSON.parse(r.postData() || '{}')); });
  await page.evaluate(() => { location.hash = '#home'; }); await W(1000);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; });
  let ID = '';
  for (let i = 1; i < 30 && !ID; i++) { const id = 'N' + i;
    await page.evaluate((id) => { const b = document.createElement('button'); b.dataset.x = 'qbook'; b.dataset.id = id; document.body.appendChild(b); b.click(); b.style.display = 'none'; }, id); await W(700);
    if (await page.$('.fbk') && !(await page.$('.fbk .cb-warn'))) ID = id; }
  log('lead', ID); await W(1200);
  const wk = () => page.$eval('.fbk .fbk-wkt', (x) => x.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none');
  const days = () => page.$$eval('.fbk .fbk-day h4', (h) => h.map((x) => x.textContent.trim()).join(' | '));
  log('errs', JSON.stringify(errors.filter((e) => !/403|Failed to load/.test(e))).slice(0, 1500));
  log('card?', !!(await page.$('.fbk')), await page.evaluate(() => location.hash), await page.$eval('.fbk', (c) => c.textContent.slice(0, 300)).catch(() => ''));
  log('week0', await wk(), '::', await days(), 'prev disabled', await page.$eval('[data-x="fbkwk"][data-n="-1"]', (b) => b.disabled).catch(() => 'none'));
  if (shots) await page.screenshot({ path: path.join(out, 'bf-week0.png') });
  await page.click('[data-x="fbkwk"][data-n="1"]'); await W(900);
  log('week1', await wk(), '::', await days(), 'loading?', !!(await page.$('.fbk .fbk-load')));
  await page.click('[data-x="fbkwk"][data-n="1"]'); await W(900);
  log('week2', await wk());
  const far = await page.evaluate(() => { const x = new Date(); x.setDate(x.getDate() + 122); return x.toISOString().slice(0, 10); });
  await page.fill('#fbkJump', far); await page.dispatchEvent('#fbkJump', 'change'); await W(1200);
  log('jump', far, '->', await wk(), '::', await days(), 'slots', (await page.$$('[data-x="fbkslot"]')).length);
  log('cal_team ranges', JSON.stringify(ct.slice(-3).map((x) => [x.p_from, x.p_to])));
  const s = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[2] || b[0]; return x.dataset.d + ' ' + x.dataset.t; });
  const [sd, st] = s.split(' ');
  await page.click(`[data-x="fbkslot"][data-d="${sd}"][data-t="${st}"]`); await W(400);
  log('button', await page.$eval('[data-x="fbkok"]', (b) => b.textContent.trim()));
  if (shots) await page.screenshot({ path: path.join(out, 'bf-far.png') });
  const tooFar = await page.evaluate(() => { const x = new Date(); x.setMonth(x.getMonth() + 8); return x.toISOString().slice(0, 10); });
  await page.fill('#fbkJump', tooFar); await page.dispatchEvent('#fbkJump', 'change'); await W(900);
  log('clamp', await wk(), '::', await days(), 'next disabled', await page.$eval('[data-x="fbkwk"][data-n="1"]', (b) => b.disabled), 'max', await page.$eval('#fbkJump', (i) => i.max));
  log('still selected note', await page.$eval('.fbk .fbk-note', (x) => x.textContent.trim()).catch(() => 'none'));
  await page.click('[data-x="fbkok"]'); await W(2000);
  log('booked', JSON.stringify((global.FBKF || []).map((x) => [x.p_owner, x.p_date, x.p_time, x.p_dur])), 'expected', s);
  log('meet row', await page.$eval('.cc-meet', (c) => c.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none'));
  if (shots) await page.screenshot({ path: path.join(out, 'bf-booked.png') });
  log('errors', JSON.stringify(errors));
};
