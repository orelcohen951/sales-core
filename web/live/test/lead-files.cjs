// HOOK for e2e.cjs (lead-files.js, 0174): WHO=orel,snir,mark HOOK=live/test/lead-files.cjs node live/test/e2e.cjs <outdir>
// Client card > סקירה > notes card: box "קבצים שהועלו". Upload once with the file picker (click) and once by drag-and-drop,
// a .txt is refused with a message, remove one. Mark (limited role) gets no box.
const path = require('path');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8sP7/fwAJLwPTpd8OrgAAAABJRU5ErkJggg==', 'base64');
async function drop(page, sel, name, type) {
  return page.evaluate(({ sel, name, type, b }) => {
    const z = document.querySelector(sel); if (!z) return 'no zone';
    const bin = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), dt = new DataTransfer(); dt.items.add(new File([bin], name, { type }));
    const o = { bubbles: true, cancelable: true, dataTransfer: dt };
    z.dispatchEvent(new DragEvent('dragenter', o)); z.dispatchEvent(new DragEvent('dragover', o));
    const over = z.classList.contains('over'); z.dispatchEvent(new DragEvent('drop', o)); return over ? 'dropped (highlight on)' : 'dropped (no highlight)';
  }, { sel, name, type, b: PNG.toString('base64') });
}
module.exports = async (page, out, errors) => {
  const who = String(process.env.WHO || '').split(',')[global.LF_N = (global.LF_N || 0)]; global.LF_N++;
  const log = (...a) => console.log('LF', who, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB, lead = global.LF_LEAD = global.LF_LEAD || ([...DB.app_leads.values()].find((r) => r.data && r.data.name && r.data.rep === 'yossi') || [...DB.app_leads.values()].find((r) => r.data && r.data.name)).id;
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead); await W(2500);
  const box = await page.$('.dph:not([hidden]) .dph-drop'); log('card', await page.evaluate(() => (document.querySelector('.cc-nm h1') || {}).textContent), 'box', !!box);
  if (box) {
    await box.scrollIntoViewIfNeeded(); await W(300); await page.screenshot({ path: path.join(out, `lf-empty-${who}.png`) });
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), box.click()]); await fc.setFiles({ name: 'תלוש שכר.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 t') }); await W(1500);   // way 1
    log('after picker', await page.$$eval('.dph-t', (x) => x.length));
    log(await drop(page, '.dph .dph-drop', 'צילום ת.ז.jpg', 'image/jpeg')); await W(1500);   // way 2
    log('after drop', await page.$$eval('.dph-t', (x) => x.length));
    log(await drop(page, '.dph .dph-drop', 'notes.txt', 'text/plain')); await W(500);
    log('toast', await page.evaluate(() => [...document.querySelectorAll('.toast, #toast')].map((t) => t.textContent).join(' | ')));
    await W(900); const cn = await page.$('.dph'); await cn.scrollIntoViewIfNeeded(); await W(300);
    const card = await page.$('.cn'); await (card || cn).screenshot({ path: path.join(out, `lf-notes-${who}.png`) }); await page.screenshot({ path: path.join(out, `lf-page-${who}.png`) });
    await page.click('.dph [data-dph="del"]'); await W(1200); log('after delete', await page.$$eval('.dph-t', (x) => x.length));
  }
  log('calls', JSON.stringify(((global.DPHF || {}).calls || []).filter((c) => c[0] === who).map((c) => c[1])));
  log('errors', errors.length, errors.slice(0, 4).join(' | '));
};
