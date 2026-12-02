// HOOK for e2e.cjs (fl-send.js, 0194): WHO=orel HOOK=live/test/fl-send.cjs node live/test/e2e.cjs <outdir>
// A client with a filled "אופניים, רכב, מטוס": the goals card shows "PDF אישי ללקוח", the dialog previews the page,
// downloads a real PDF, and sends it (fake fl-pdf: test mode, then a closed 24h window).
const path = require('path'), fs = require('fs');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('FS', ...a), W = (ms = 700) => page.waitForTimeout(ms);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB, row = [...DB.app_leads.values()].find((r) => r.data && r.data.name && r.data.phone), id = row.id;
  row.data = { ...row.data, email: 'client@example.com', flight: { age: 34, cap: 600000, inc: 22000, exp: 15000, tInc: 30000, tWork: 10000, years: 12, wd: 4, rBike: 4, rCar: 10, rPlane: 15, buyer: 'invest', txCg: true, v15n: 1, v20: 1, vfx: 1 } };
  await page.reload(); await W(5000);
  log('lead', id);
  await page.evaluate((id) => { location.hash = 'client-' + id; }, id); await W(2000);
  const btn = await page.$(`[data-fsdopen="${id}"]`); log('button on card', !!btn);
  if (!btn) return;
  await btn.scrollIntoViewIfNeeded(); await btn.click(); await W(2500);
  const st = await page.evaluate(() => ({ img: !!document.querySelector('.fsd-pv img'), mode: (document.querySelector('.fsd-mode') || {}).textContent, send: !(document.querySelector('[data-fsd="send"]') || {}).disabled }));
  log('dialog', JSON.stringify(st));
  await page.screenshot({ path: path.join(out, 'fs-dialog.png') });
  // the page image itself + the PDF bytes
  const pv = await page.evaluate(() => (document.querySelector('.fsd-pv img') || {}).src || '');
  if (pv) fs.writeFileSync(path.join(out, 'fs-page.jpg'), Buffer.from(pv.split(',')[1], 'base64'));
  await page.check('[data-fsdv="mail"]'); await page.click('[data-fsd="send"]'); await W(1500);
  log('msg', await page.evaluate(() => (document.querySelector('.fsd-msg') || {}).textContent));
  const sent = (global.FLPDF || []).filter((b) => b.pdf); if (sent[0]) fs.writeFileSync(path.join(out, 'fs.pdf'), Buffer.from(sent[0].pdf, 'base64')); log('sent calls', sent.length, JSON.stringify(sent.map((b) => b.via)));
  global.FLPDF_WA = 'window_closed'; global.FLPDF_MODE = 'live';
  await page.click('[data-fsd="send"]'); await W(1500);
  log('msg2', await page.evaluate(() => (document.querySelector('.fsd-msg') || {}).textContent));
  await page.screenshot({ path: path.join(out, 'fs-after.png') });
  await page.keyboard.press('Escape'); await W(300); log('closed', !(await page.$('.fsd-ov')));
  // flight screen button too
  await page.click(`[data-flopen="${id}"]`); await W(1500); log('flight screen button', !!(await page.$(`#view [data-fsdopen="${id}"]`)));
  log('errors', errors.length, errors.slice(0, 4).join(' | '));
};
