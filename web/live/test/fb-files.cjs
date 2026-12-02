// HOOK for e2e.cjs (fb-files.js, 0171): WHO=snir,mark HOOK=live/test/fb-files.cjs node live/test/e2e.cjs <outdir>
// Opens one of Snir's client cards (סקירה): the notes card ends with "קבצים מפיירברי" + download buttons; a click asks
// for a signed link with download=<file name>. Mark (limited role) gets an empty list -> nothing shown.
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.FBF_N = (global.FBF_N || 0) + 1, log = (...a) => console.log('FBF', n, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB;
  const lead = ([...DB.app_leads.values()].find((r) => r.data && r.data.name && r.data.rep === 'yossi') || [...DB.app_leads.values()].find((r) => r.data && r.data.name)).id;
  global.FBF_FILES = { [lead]: [
    { n: 'צ׳ק פיקדון.jpeg', t: 'jpeg', b: 268493, at: '2026-02-12T12:26:31+02:00', p: lead + '/a1.jpeg' },
    { n: 'הסכם ליווי חתום.pdf', t: 'pdf', b: 1843200, at: '2026-02-10T18:39:55+02:00', p: lead + '/a2.pdf' },
    { n: 'תלושי שכר 3 חודשים.pdf', t: 'pdf', b: 912000, at: '2026-01-28T10:02:00+02:00', p: lead + '/a3.pdf' },
    { n: 'WhatsApp Image 2026-01-20 at 15.47.06.jpeg', t: 'jpeg', b: 178600, at: '2026-01-20T15:50:00+02:00', p: lead + '/a4.jpeg' }] };
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead);
  await W(2500);
  const box = await page.$('.fbf:not([hidden])');
  log('who', process.env.WHO, 'lead', lead, 'box', !!box, 'rows', await page.$$eval('.fbf-i', (x) => x.length));
  if (box) {
    await box.scrollIntoViewIfNeeded(); await W(400);
    const card = await page.$('.cn'); await (card || box).screenshot({ path: path.join(out, `fbf-notes-${n}.png`) });
    await page.screenshot({ path: path.join(out, `fbf-page-${n}.png`) });
    await page.click('.fbf-i [data-fbf="dl"]'); await W(1200);
    log('signed', JSON.stringify(global.FBFS || []));
  }
  log('rpc', JSON.stringify(global.FBFQ || []), 'errors', errors.length, errors.slice(0, 3).join(' | '));
};
