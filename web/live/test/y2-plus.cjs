// HOOK for e2e.cjs (Orel 2/12 round 2: missing filter + counter, auto yield, pinui-binui 30 days, AI tabu reader, client page, 0200):
// WHO=mark HOOK=live/test/y2-plus.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 600) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  const shot = async (n) => { if (shots) await page.screenshot({ path: out + '/y2p-' + n + '.png', fullPage: false }); };
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'y2props'; }); await page.waitForSelector('.y2-board'); await W(400);
  // fixture: property 1 complete (photo, apartment video, tabu PDF, condition, renovation); pinui-binui property 3 updated 45 days ago
  const F = global.Y2F, ago = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), p1 = F.props[0], p3 = F.props[2];
  const doc = (n, mime, path) => ({ id: 'd' + n, name: n, mime, size: 120000, path, at: new Date().toISOString(), by: 'מארק' });
  p1.docs = [doc('salon.jpg', 'image/jpeg', p1.id + '/media_salon.jpg'), doc('dira.mp4', 'video/mp4', p1.id + '/video_dira.mp4'), doc('nesach.pdf', 'application/pdf', p1.id + '/tabu_nesach.pdf')];
  p1.spec = { cond: 'light', reno: { desc: 'צבע ומטבח', cost: 60000, weeks: 4 }, arnona: 450 };
  p3.spec = { cond: 'good', pb: { compound: 'נווה שאנן מערב', plan: 'deposit', signed: 70, updated: ago(45) } };
  p3.docs = [doc('p3.jpg', 'image/jpeg', p3.id + '/media_p3.jpg'), doc('p3.mp4', 'video/mp4', p3.id + '/video_p3.mp4')];
  await page.click('[data-y2="reload"]'); await W(900);

  // 1. filter + counter
  R.missBtn = await page.$eval('[data-y2plus="missf"]', (b) => b.innerText.replace(/\s+/g, ' '));
  R.cardsAll = await page.$$eval('.y2-board .y2-card', (x) => x.length);
  await page.click('[data-y2plus="missf"]'); await W(300);
  R.cardsMiss = await page.$$eval('.y2-board .y2-card', (x) => x.map((c) => c.querySelector('b').innerText));
  await shot('1-filter'); await page.click('[data-y2plus="missf"]'); await W(300);
  // 3. chips on the board
  R.chips = await page.$$eval('.y2-board .y2-card', (x) => x.map((c) => [...c.querySelectorAll('.chip')].map((s) => s.innerText).filter((t) => /תשואה|פינוי בינוי: לעדכן/.test(t)).join(' | ')));

  // 2. yield on the property page, live while typing
  await page.click(`.y2-card[data-id="${p1.id}"]`); await W(500);
  R.yield0 = await page.$eval('[data-y2yield]', (b) => b.innerText.replace(/\s+/g, ' '));
  await page.fill(`[data-y2form="${p1.id}"] [data-f="rent"]`, '4500'); await W(200);
  R.yield1 = await page.$eval('[data-y2yield] .y2-yv b', (b) => b.innerText);
  await page.fill(`[data-y2form="${p1.id}"] [data-f="rent"]`, '3900'); await W(100);
  await page.evaluate(() => document.querySelector('[data-y2yield]').scrollIntoView({ block: 'center' })); await shot('2-yield');

  // 4. tabu reader (in the tabu slot of the details form)
  await page.evaluate(() => document.querySelector('[data-y2slotbox$=":tabu"]').scrollIntoView({ block: 'center' }));
  R.tabuBtn = await page.$eval('[data-y2plus="tabu"]', (b) => b.innerText + (b.disabled ? ' (disabled)' : ''));
  await page.click('[data-y2plus="tabu"]'); await W(1500);
  R.tabu = await page.$eval('.y2-tabu', (b) => b.innerText.replace(/\s+/g, ' ').slice(0, 220));
  R.tabuDate = await page.inputValue(`[data-y2spec="${p1.id}"] [data-sp="tabu_date"]`);
  R.tabuSaved = !!(p1.spec && p1.spec.tabu_ai && p1.spec.tabu_ai.gush === '10812'); R.ai = global.Y2AI;
  await shot('3-tabu');

  // 5. client page: from the header button, pick a client, make, send in WhatsApp
  await page.click('.head [data-y2plus="shopen"]'); await W(500);
  R.panel = await page.$eval('[data-y2share]', (b) => b.innerText.replace(/\s+/g, ' ').slice(0, 260));
  await page.selectOption('[data-y2shlead]', 'FB-Y1'); await W(200);
  await page.click('[data-y2plus="shmake"]'); await W(1200);
  R.link = await page.$eval('[data-y2shlink]', (x) => x.value);
  const sh = (F.shares || [])[0] || {}; R.snapKeys = Object.keys(sh.snap || {}).join(',');
  R.snapLeak = ['contact', 'sale_reason', 'owner_deadline', 'nego', 'tabu_ai', 'tenants'].filter((k) => JSON.stringify(sh.snap || {}).includes('"' + k + '"') || JSON.stringify(sh.snap || {}).includes('יוסי מתווך'));
  R.snapMedia = { pics: (sh.snap.pics || []).length, vids: (sh.snap.vids || []).map((v) => v.n).join(',') }; R.signCalls = (global.Y2SIGN || []).map((q) => q.paths.length + '@' + q.expiresIn);
  await page.click('[data-y2plus="shwa"]'); await W(900);
  R.waMsg = await page.$eval('[data-y2share]', (b) => (b.querySelector('.nudge') || {}).innerText || '');
  R.shList = await page.$$eval('.y2-shl', (x) => x.map((r) => r.innerText.replace(/\s+/g, ' ')));
  R.shCalls = global.Y2SH;
  await page.evaluate(() => document.querySelector('[data-y2share]').scrollIntoView({ block: 'center' })); await shot('4-share');
  // the matches tab has the button per client
  await page.click('[data-y2="tab"][data-k="match"]'); await W(400); R.matchBtns = await page.$$eval('.y2-mrow [data-y2plus="shopen"]', (x) => x.length);

  // 3. pinui-binui reminder: chip on the page + dashboard alert, and the "missing" alert jumps to the filtered board
  await page.click('[data-y2="back"]'); await W(300); await page.click(`.y2-card[data-id="${p3.id}"]`); await W(400);
  R.pbNudge = await page.evaluate(() => { const n = [...document.querySelectorAll('.nudge')].find((x) => /פינוי בינוי עודכן/.test(x.innerText)); return n ? n.innerText : ''; });
  await page.evaluate(() => { location.hash = 'y2dash'; }); await W(700);
  R.alerts = await page.$$eval('.y2-al', (x) => x.map((a) => a.innerText).filter((t) => /פרטי חובה|פינוי בינוי/.test(t)));
  await shot('5-dash');
  const missAl = await page.$('.y2-al[data-k="miss"]'); if (missAl) { await missAl.click(); await W(500); R.afterAlert = await page.evaluate(() => location.hash + ' ' + (document.querySelector('[data-y2plus="missf"]') || {}).getAttribute?.('aria-pressed')); }
  // phone width
  await page.setViewportSize({ width: 390, height: 844 }); await W(300); await shot('6-phone'); await page.setViewportSize({ width: 1400, height: 900 });
  require('fs').writeFileSync(out + '/y2p-snap.json', JSON.stringify(Object.assign({}, sh.snap, { expires: new Date(Date.now() + 30 * 864e5).toISOString() })));
  console.log('Y2PLUS', JSON.stringify(R, null, 1));
};
