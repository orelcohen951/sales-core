// HOOK for e2e.cjs (Orel 30/11 "לידים שנכנסו היום" on Tamara's dashboard): WHO=tamara HOOK=live/test/today-leads.cjs node live/test/e2e.cjs <outdir> --shots
// Leads entered today stay on the panel whatever their status; yesterday's don't show; a lead that arrives mid-day is added.
const path = require('path');
module.exports = async (page, out, errors) => {
  const DB = global.FAKE_DB, W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots'), r = {};
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); const yest = d.toISOString().slice(0, 10);
  const mk = (id, name, hm, day, extra) => DB.app_leads.set(id, { id, updated_at: new Date().toISOString(), data: Object.assign({ id, name, phone: '050-55500' + id.slice(-2), rep: null, coord: 'shiran', stage: 'new', source: 'fb', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: 0, touch: 0, notes: [], _ts: Date.now(), fb: { id: id, status: '6', createdAt: day + 'T' + hm + ':00Z', srcName: 'פייסבוק - יד שנייה' } }, extra || {}) });
  mk('FB-TD01', 'יוסי לוי', '08:12', today);
  mk('FB-TD02', 'רונית כהן', '09:40', today, { ss: 'noans', rep: null });
  mk('FB-TD03', 'אבי מזרחי', '10:05', today, { ss: 'booked', rep: 'dana', stage: 'meeting' });
  mk('FB-TD04', 'מיכל ברק', '10:55', today, { ss: 'follow' });
  mk('FB-YD01', 'ליד של אתמול', '18:00', yest);
  mk('FB-OT01', 'ליד של שון', '09:00', today, { coord: 'omer' });
  await page.evaluate(() => document.getElementById('syncBtn') && document.getElementById('syncBtn').click()); await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'mydash'; }); await W(2500);
  const rows = () => page.$$eval('#view .md-today tbody tr[data-client]', (t) => t.map((x) => x.dataset.client));
  r.first = await rows();
  r.kpis = await page.$$eval('#view .md-today .card.kpi .val', (v) => v.map((x) => x.textContent));
  if (shots) await (await page.$('#view .md-today')).screenshot({ path: path.join(out, 'today-leads.png') });
  if (shots) await page.screenshot({ path: path.join(out, 'today-leads-full.png') });
  mk('FB-TD05', 'ליד שנכנס עכשיו', '11:30', today);
  await page.evaluate(() => document.getElementById('syncBtn') && document.getElementById('syncBtn').click()); await W(2500);
  await page.evaluate(() => { location.hash = 'home'; }); await W(500); await page.evaluate(() => { location.hash = 'mydash'; }); await W(1500);
  r.after = await rows();
  const td = (a) => a.filter((x) => /^FB-/.test(x));
  r.ok = JSON.stringify(td(r.first)) === JSON.stringify(['FB-TD04', 'FB-TD03', 'FB-TD02', 'FB-TD01']) && r.after[0] === 'FB-TD05' && td(r.after).length === 5;
  console.log('TL', JSON.stringify(r), 'errors', JSON.stringify(errors));
};
