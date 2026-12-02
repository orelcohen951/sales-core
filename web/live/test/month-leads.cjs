// HOOK for e2e.cjs (Orel 2/12 "לידים שנכנסו החודש" for Tamara + himself from 1.12): WHO=tamara|orel HOOK=live/test/month-leads.cjs node live/test/e2e.cjs <outdir> --shots
// newleads screen: this month by default, month picker to last month; Tamara sees only her leads and the menu item.
const path = require('path');
module.exports = async (page, out, errors) => {
  const DB = global.FAKE_DB, W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots'), r = {};
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const m1 = today.slice(0, 7) + '-01'; const d = new Date(m1 + 'T12:00:00Z'); d.setUTCDate(0); const prevDay = d.toISOString().slice(0, 10);
  const mk = (id, name, hm, day, extra) => DB.app_leads.set(id, { id, updated_at: new Date().toISOString(), data: Object.assign({ id, name, phone: '050-55500' + id.slice(-2), rep: null, coord: 'shiran', stage: 'new', source: 'fb', _ord: 1, next: { d: 0, type: 'call', text: '' }, created: 0, touch: 0, notes: [], _ts: Date.now(), fb: { id: id, status: '6', createdAt: day + 'T' + hm + ':00Z', srcName: 'פייסבוק - יד שנייה' } }, extra || {}) });
  mk('FB-MN01', 'ליד החודש א', '08:12', m1);
  mk('FB-MN02', 'ליד החודש ב', '09:40', today, { ss: 'booked', rep: 'dana', stage: 'meeting' });
  mk('FB-PV01', 'ליד חודש קודם', '18:00', prevDay);
  mk('FB-OT01', 'ליד של שון', '09:00', today, { coord: 'omer' });
  await page.evaluate(() => document.getElementById('syncBtn') && document.getElementById('syncBtn').click()); await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'newleads'; }); await W(2500);
  r.hash = await page.evaluate(() => location.hash);
  r.menu = await page.$$eval('#nav a[href="#newleads"]', (a) => a.length);
  const rows = () => page.$$eval('#view tbody tr[data-client]', (t) => t.map((x) => x.dataset.client).filter((x) => /^FB-/.test(x)));
  r.cur = await rows();
  r.months = await page.$$eval('#nlmon option', (o) => o.map((x) => x.textContent));
  r.kpi = await page.$eval('#view .nl-kpis .card.kpi .lbl', (x) => x.textContent).catch(() => '');
  if (shots) await page.screenshot({ path: path.join(out, 'month-leads.png') });
  if (r.months.length > 1) { await page.selectOption('#nlmon', { index: 1 }); await W(800); r.prev = await rows(); }
  console.log('ML', JSON.stringify(r), 'errors', JSON.stringify(errors));
};
