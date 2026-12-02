// HOOK for e2e.cjs (0141): WHO=orel HOOK=live/test/q-cal-0141.cjs node live/test/e2e.cjs <outdir> --shots
// 1) a client card with a partial questionnaire shows "התחיל ולא סיים" + the answers so far
// 2) the calendar's "המשימות שלי ביומן" tick: off = no tasks, on = my own tasks only (timed + day-only), saved per user
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('QC', ...a), W = (ms = 700) => page.waitForTimeout(ms), shots = process.argv.includes('--shots');
  const DB = global.FAKE_DB, id = [...DB.app_leads.keys()].find((k) => { const d = DB.app_leads.get(k).data; return d && !d.q; });
  global.QPF = { [id]: { answers: { agegrp: '26_35', work2: 'self', came_from: 'or_ig', p5k: 'לטוס עם הילדים' }, n_ans: 4, n_q: 20, step: 5, started_at: new Date().toISOString(), at: new Date().toISOString(), done_at: null } };
  await page.evaluate((id) => { location.hash = '#client-' + id; }, id); await W(2500);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.style.display = 'none'; });
  const qp = await page.$eval('.fo-part', (e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => 'none');
  log('lead', id, 'partial box:', qp.slice(0, 160));
  log('requests', JSON.stringify(global.QPREQ || []));
  const h = await page.$('.fo-part'); if (h && shots) { await page.evaluate(() => { const d = document.querySelector('.fo-part details'); if (d) d.open = true; document.querySelector('.fo-part').scrollIntoView({ block: 'center' }); }); await W(300); await page.screenshot({ path: path.join(out, 'q-partial.png') }); }
  // tasks: one timed task for me, one day-only for me, one for Mor
  { const d = new Date(), p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, row = DB.app_leads.get(id);
    row.data = { ...row.data, tasks: [...(row.data.tasks || []),
      { id: 'T41a', text: 'בדיקה שעה', type: 'call', at: day + 'T15:00', d: 0, by: 'orel', done: false },
      { id: 'T41b', text: 'בדיקה יום', type: 'call', at: day, d: 0, by: 'orel', done: false },
      { id: 'T41c', text: 'בדיקה של מור', type: 'call', at: day + 'T16:00', d: 0, who: 'dana', by: 'orel', done: false }] }; }
  await page.reload(); await W(3500);
  await page.evaluate(() => { location.hash = '#cal'; }); await W(1200);
  await page.click('[data-x="calmode"][data-m="week"]').catch(() => {}); await page.click('[data-x="calwho"][data-w="all"]').catch(() => {}); await W(800);
  const tasks = () => page.$$eval('.cal-e.k-task', (b) => b.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  log('tick there', !!(await page.$('[data-x="caltk"]')), 'checked', await page.$eval('[data-x="caltk"]', (c) => c.checked).catch(() => null));
  log('off: tasks', JSON.stringify(await tasks()));
  await page.click('[data-x="caltk"]'); await W(900);
  log('on: tasks', JSON.stringify(await tasks()), 'saved', JSON.stringify(global.UISETS || []));
  if (shots) await page.screenshot({ path: path.join(out, 'cal-tasks.png') });
  await page.reload(); await W(3500); await page.evaluate(() => { location.hash = '#cal'; }); await W(1500);
  await page.click('[data-x="calwho"][data-w="all"]').catch(() => {}); await W(800);
  log('after reload checked', await page.$eval('[data-x="caltk"]', (c) => c.checked).catch(() => null));
  await page.click('[data-x="caltk"]'); await W(700); log('off again: tasks', JSON.stringify(await tasks()));
  log('errors', errors.join(' | ').slice(0, 600));
};
