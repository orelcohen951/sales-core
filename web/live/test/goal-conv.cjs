// HOOK for e2e.cjs (Orel 30/11): Tamara's "היעד שלי" shows, from the meetings she set that took place in a date range she
// picks, how many clients signed support and how many of them closed a deal.
// WHO=tamara HOOK=live/test/goal-conv.cjs node live/test/e2e.cjs <outdir> --shots
const path = require('path');
module.exports = async (page, out, errors) => {
  const DB = global.FAKE_DB, W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots'), r = {};
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const m0 = today.slice(0, 8) + '01', inMonth = (d) => ago(d).slice(0, 10) >= m0;
  const dIn = [1, 2, 3, 4, 5, 6].find(inMonth) ? 1 : 0;   // the 1st of the month: everything "this month" is today
  const L = [['FB-G1', 'דנה שלום', 'deal', '9', 1], ['FB-G2', 'עידו רז', 'support', '9', 2], ['FB-G3', 'שירן טל', 'follow', '10', 2], ['FB-G4', 'גל אור', 'support', '8', 3], ['FB-G5', 'נועם בן', 'deal', '9', 40], ['FB-G6', 'ליד של שון', 'deal', '9', 2, 'omer']];
  L.forEach(([id, name, ss, , , co]) => DB.app_leads.set(id, { id, updated_at: new Date().toISOString(), data: { id, name, phone: '050-1112233', rep: 'dana', coord: co || 'shiran', stage: 'won', ss, source: 'fb', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: 30, touch: 0, notes: [], _ts: Date.now(), fb: { id: id.slice(3), status: '9', createdAt: '2026-10-01T10:00:00Z', srcName: 'פייסבוק' } } }));
  const meets = L.map(([id, name, , st, d, co], i) => ({ id: 'M' + i, lead: id, name, start: ago(dIn ? d : 0).slice(0, 19) + 'Z', created: ago(d + 5), status: st, seller: 'dana', coord: co || 'shiran', atype: '301', src: 'פייסבוק', leadStatus: '9' }));
  await page.route('**/rest/v1/rpc/my_kpis', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ at: new Date().toISOString(), me: ['shiran'], fin: false, leads: [], meets: meets.filter((m) => m.coord === 'shiran'), calls: [], open: [], process: [] }) }));
  await page.evaluate(() => document.getElementById('syncBtn') && document.getElementById('syncBtn').click()); await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'goal'; }); await W(3000);
  const kp = () => page.$$eval('#view .goal-conv .card.kpi .val', (v) => v.map((x) => x.textContent));
  r.month = await kp();
  if (shots) await page.screenshot({ path: path.join(out, 'goal-conv.png'), fullPage: true });
  await page.click('#view .goal-conv [data-goalc^="' + today.slice(0, 4) + '-01-01"]'); await W(2000);
  r.year = await kp();
  await page.evaluate(() => { const d = document.querySelector('#view .goal-conv details.k-row'); if (d) d.open = true; }); await W(300);
  if (shots) await (await page.$('#view .goal-conv')).screenshot({ path: path.join(out, 'goal-conv-card.png') });
  r.ok = JSON.stringify(r.month) === JSON.stringify(['4', '3', '1']) && JSON.stringify(r.year) === JSON.stringify(['5', '4', '2']);
  console.log('GC', JSON.stringify(r), 'errors', JSON.stringify(errors.filter((e) => !/403|Failed to load/.test(e))));
};
