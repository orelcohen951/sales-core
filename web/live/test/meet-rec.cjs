// HOOK for e2e.cjs (meet-rec.js, 0094): MR=1 WHO=orel,mor HOOK=live/test/meet-rec.cjs node live/test/e2e.cjs <outdir> --shots
// Opens a client card, "הקלטת פגישה" starts recording at once; records ~4 s from Chromium's fake mic;
// "סיום ושמירה" uploads the audio part and finishes; the card lists the recording; bell digest (orel).
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.MR_N = (global.MR_N || 0) + 1, log = (...a) => console.log('MR', n, ...a), W = (ms = 700) => page.waitForTimeout(ms);
  const shots = process.argv.includes('--shots');
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB, P = { orel: null, mor: 'dana' }[['orel', 'mor'][n - 1]];
  const lead = [...DB.app_leads.values()].find((r) => r.id !== '__added' && r.data && r.data.name && (!P || r.data.rep === P)).id;
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead);
  await W(1500);
  log('button', await page.$eval('.mr-a', (b) => b.innerText.trim()).catch(() => 'MISSING'));
  global.MRF_EXTRA = [{ id: 'old1', lead, kind: 'first', by: 'מור', at: new Date(Date.now() - 864e5).toISOString(), secs: 3120, st: 'done', consent: 'yes', tx: true,
    sum: 'מי הלקוח:\n- בן 34, מהנדס תוכנה, גר בראשון לציון, נשוי + 2\nמטרות:\n- דירה להשקעה תוך שנה\nמה סוכם:\n- נכנס לליווי, מקדמה שולמה',
    score: 74, sd: { rubric: 'm1', kind: 'first', path: 'deal', path_name: 'מתקדמים לעסקה (נכנס לליווי)', share: 0.57, got: 74, max: 100, items: [
      { id: 'A1', sec: 'פתיחה', t: 'קבלת פנים אישית', st: 'done', pts: 3, max: 3, q: 'איזה כיף שהגעתם', at: '0:12' },
      { id: 'D1', sec: 'אופניים, רכב, מטוס', t: 'עבר עם הלקוח על אופניים, רכב ומטוס עם המספרים שלו', st: 'partial', pts: 2.5, max: 5, q: 'בוא נראה איפה אתה במטוס', at: '21:40' },
      { id: 'E2', sec: 'מחיר והתנגדויות', t: 'טיפל בהתנגדויות', st: 'na', pts: null, max: 4, q: '', at: '' },
      { id: 'G3', sec: 'סיכום ואישור', t: 'סיכם את הקריטריונים לעסקה והלקוח אישר', st: 'not_done', pts: 0, max: 5, q: '', at: '' }] } }];
  await page.click('.mr-a');
  await page.waitForSelector('#mrBar', { timeout: 8000 }).catch(() => {});
  await W(4200);
  log('bar', await page.$eval('#mrBar', (b) => b.innerText.replace(/\s+/g, ' ')).catch(() => 'MISSING'));
  if (shots) await page.screenshot({ path: path.join(out, `mr-recording-${n}.png`) });
  await page.click('#mrBar [data-mrx="stop"]');
  await page.waitForFunction(() => !document.getElementById('mrBar'), null, { timeout: 15000 }).catch(() => {});
  await W(1200);
  const F = global.MRF || { recs: [], parts: [] };
  log('uploaded', JSON.stringify(F.parts), '| rec', JSON.stringify(F.recs.map((r) => ({ st: r.st, parts: r.parts, secs: r.secs, kind: r.kind, mime: r.mime }))));
  log('toast', await page.$eval('#toast', (x) => x.textContent));
  log('card', await page.$eval('.mr-card', (c) => c.hidden ? 'HIDDEN' : c.innerText.replace(/\s+/g, ' ').slice(0, 220)).catch(() => 'MISSING'));
  await page.evaluate(() => { document.querySelectorAll('.mr-card details').forEach((s) => { s.open = true; }); const c = document.querySelector('.mr-card'); if (c) c.scrollIntoView(); }); await W(300);
  if (shots) await page.screenshot({ path: path.join(out, `mr-card-${n}.png`) });
  await page.click('.mr-card [data-mrx="tx"]').catch(() => {}); await W(600);
  log('transcript', await page.$eval('#mrDlg', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 120)).catch(() => 'MISSING'));
  await page.keyboard.press('Escape'); await W(200);
  // bell digest
  global.MRF_DIG = [{ lead, name: 'דני לוי', rep: 'מור', b: '- בן 34, מהנדס, נשוי + 2\n- רוצה דירה להשקעה תוך שנה\n- חושש מריבית\n- נכנס היום לליווי', m: 'היי דני, כאן אור ממיי סייד. שמחתי לשמוע שהצטרפת אלינו. המטרה שלך לדירה ראשונה להשקעה תוך שנה מדויקת, ואנחנו איתך לאורך כל הדרך.', n: 2 }];
  global.MRF_WAIT = ['רונית ברק'];
  await page.click('#bellBtn').catch(() => {}); await W(1200);
  log('digest', await page.$eval('.mr-dig', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 200)).catch(() => 'NONE'));
  if (shots && await page.$('.mr-dig')) { await page.$eval('.mr-dig', (x) => x.scrollIntoView()); await page.screenshot({ path: path.join(out, `mr-digest-${n}.png`) }); }
  log('errors', errors.join(' | ').slice(0, 600));
};
