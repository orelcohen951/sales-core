// HOOK for e2e.cjs (resched.js "שינוי מועד", Orel 30/11): WHO=tamara FBK=1 HOOK=live/test/rs-move.cjs node live/test/e2e.cjs <outdir> --shots
// A client asked on WhatsApp to postpone. "שינוי מועד" in the request box must open the real move (meet_move) of the
// meeting, not only write a note; after the move the request is closed (resched_done moved). No mId -> old behaviour.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('RSM', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  const DB = global.FAKE_DB, ids = [...DB.app_leads.keys()].filter((k) => k !== '__added'); console.log('RSM ids', ids.length, ids.slice(0, 3));
  const A = ids[0], B = ids[ids.length - 1], tom = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const a = DB.app_leads.get(A);
  const fwd = (m) => new Date(Date.now() + m * 6e4).toISOString(), marks = [], moves = [];
  let items = [{ id: 21, lead: A, name: a.data.name, start: fwd(26 * 60), seller: 'dana', coord: 'shiran', intent: 'move', body: 'אצטרך לדחות', n: 1, at: fwd(-5), last: fwd(-5), mine: true },
               { id: 22, lead: B, name: 'לקוח ב', start: fwd(50 * 60), seller: 'dana', coord: 'shiran', intent: 'move', body: 'אפשר לדחות?', n: 1, at: fwd(-5), last: fwd(-5), mine: true }];
  await page.route('**/rest/v1/rpc/resched_due', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ now: new Date().toISOString(), items }) }));
  await page.route('**/rest/v1/rpc/resched_done', (r) => { const b = r.request().postDataJSON(); marks.push(b); items = items.filter((x) => x.id !== b.p_id); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  page.on('request', (r) => { if (r.url().includes('/rpc/meet_move')) moves.push(r.postDataJSON()); });
  // book a meeting here first (meet_book fake gives it a system id)
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; });
  let A2 = '';
  for (const id of ids) { if (A2) break;
    await page.evaluate((id) => { const b = document.createElement('button'); b.dataset.x = 'qbook'; b.dataset.id = id; document.body.appendChild(b); b.click(); b.style.display = 'none'; }, id); await W(700);
    log('fbk?', !!(await page.$('.fbk')), await page.$eval('.fbk', (c) => c.textContent.replace(/\\s+/g, ' ').slice(0, 300)).catch(() => '')); if (await page.$('.fbk') && !(await page.$('.fbk .cb-warn'))) A2 = id; }
  await W(1500); items[0].lead = A2; items[0].name = 'N-lead ' + A2; log('lead', A2);
  const s0 = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[1] || b[0]; return x ? x.dataset.d + ' ' + x.dataset.t : ''; });
  if (s0) { const [sd, st] = s0.split(' '); await page.click(`[data-x="fbkslot"][data-d="${sd}"][data-t="${st}"]`); await W(400); await page.click('[data-x="fbkok"]'); await W(2500); }
  log('booked', s0, 'card has move btn', !!(await page.$('[data-x="fbkmove"]')));
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); window.__rs.tick(true); }); await W(1500);
  log('box', await page.evaluate(() => (document.getElementById('rsBox') || {}).innerText));
  await page.click('#rsBox [data-rsans="moved"]'); await W(1800);
  log('after click: hash', await page.evaluate(() => location.hash), 'move card', !!(await page.$('.fbk')), 'marks', JSON.stringify(marks));
  log('card head', await page.$eval('.fbk', (c) => c.textContent.replace(/\s+/g, ' ').slice(0, 160)).catch(() => 'none'));
  if (shots) await page.screenshot({ path: path.join(out, 'rsm-move.png') });
  const s = await page.$$eval('[data-x="fbkslot"]:not(.busy)', (b) => { const x = b[3] || b[0]; return x ? x.dataset.d + ' ' + x.dataset.t : ''; });
  log('slot', s);
  if (s) { const [sd, st] = s.split(' '); await page.click(`[data-x="fbkslot"][data-d="${sd}"][data-t="${st}"]`); await W(400); await page.click('[data-x="fbkok"]'); await W(2500); }
  log('moves', JSON.stringify(moves), 'marks', JSON.stringify(marks), 'toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''));
  log('box now', await page.evaluate(() => (document.getElementById('rsBox') || {}).innerText));
  // B has no system meeting -> old behaviour (marks only)
  await page.evaluate(() => { location.hash = '#home'; delete (JSON.parse(localStorage.getItem('myside-rs-snooze') || '{}')); window.__rs.tick(true); }); await W(1500);
  const bBtn = await page.$('#rsBox [data-rsans="moved"]');
  if (bBtn) { await bBtn.click(); await W(1500); }
  log('B marks', JSON.stringify(marks), 'toast', await page.$eval('#toast', (x) => x.textContent).catch(() => ''));
  log('errs', JSON.stringify(errors.filter((e) => !/403|Failed to load/.test(e))).slice(0, 800));
};
