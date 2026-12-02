// HOOK for e2e.cjs (meet-brief.js, 0148): WHO=orel,mor,tamara HOOK=live/test/meet-brief.cjs node live/test/e2e.cjs <outdir> --shots
// OFF (default): Orel (manager) sees "תדריך לפגישה" in the client card, Mor and Tamara do not. MBON=mor: Mor sees it too.
// Orel: opens it (no brief yet), presses "בניית תדריך", the page polls and shows the brief + the plan numbers.
const path = require('path');
module.exports = async (page, out, errors) => {
  const n = global.MB_N = (global.MB_N || 0) + 1, W = (ms = 700) => page.waitForTimeout(ms);
  const who = (process.env.WHO || 'orel').split(',')[n - 1], log = (...a) => console.log('MB', who, ...a);
  const shots = process.argv.includes('--shots');
  global.MBF_ON = (process.env.MBON || '').split(',').filter(Boolean);
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const DB = global.FAKE_DB, P = { orel: null, mor: 'dana', tamara: null }[who];
  const lead = [...DB.app_leads.values()].find((r) => r.id !== '__added' && r.data && r.data.name && (!P || r.data.rep === P) && (who !== 'tamara' || r.data.coord === 'shiran')).id;
  await page.evaluate((id) => { location.hash = 'client-' + id; }, lead);
  await W(1800);
  const has = await page.$('.mbf-a');
  log('button', has ? await page.$eval('.mbf-a', (b) => b.innerText.trim()) : 'NONE');
  if (!has) return;
  global.MBF_BRIEF = { id: 1, st: 'done', at: new Date().toISOString(), meet_at: new Date(Date.now() + 36e5).toISOString(), atype: '301', owner: 'מור', src: 'btn',
    n: { q: 1, notes: 4, calls: 2, wa: 6, meets: 1 },
    plan: { ok: true, P: 1070000, M: 802500, pay: 4691, rent: 3388, cf: -1303, taxAmt: 0, need: 305000, range: [760000, 1430000], limit: 'ההון העצמי', ltv: .75 },
    brief: { headline: 'זוג צעיר מראשון, הון של כ-375 אלף, רוצים דירה מניבה ראשונה ומפחדים מהריבית.',
      who: ['בן 34, מהנדס תוכנה, נשוי + 2 (שאלון)', 'הגיע מקמפיין הפודקאסט (כרטיס)'], goal: 'לבנות הכנסה פסיבית של 3,000 ₪ בחודש תוך 5 שנים, "כדי שהילדים יקבלו יותר" (שיחה עם תמרה 20.11)',
      money: ['הון עצמי 250-500 אלף (שאלון)', 'הכנסה נטו 15-25 אלף (שאלון)'], so_far: ['20.11 שיחת תיאום עם תמרה: שאל על ריבית', '22.11 וואטסאפ: אישר את הפגישה'],
      opening: 'דני, תמרה סיפרה לי שהמטרה שלך היא שהילדים יקבלו יותר. בוא נתחיל משם: מה זה אומר בשבילך במספרים?',
      questions: ['כמה מההון נזיל היום?', 'האם רונית מגיעה לפגישה?'],
      objections: [{ obj: 'הריבית גבוהה, אולי לחכות', why: 'שאל על ריבית בשיחה עם תמרה', answer: 'מראים לו את התזרים עם ריבית של היום ומה קורה אם היא יורדת, בלי להבטיח.' }],
      watch: ['ההחלטה משותפת עם בת הזוג'], missing: ['אין מידע על הלוואות'] } };
  await page.click('.mbf-a'); await W(900);
  log('dialog', await page.$eval('#mbfDlg', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 140)).catch(() => 'MISSING'));
  await page.click('#mbfDlg [data-mbfx="build"]'); await W(1200);
  log('busy', await page.$eval('#mbfDlg .mbf-b', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 80)).catch(() => 'MISSING'));
  await page.waitForFunction(() => document.querySelector('#mbfDlg .mbf-head'), null, { timeout: 20000 }).catch(() => {});
  log('brief', await page.$eval('#mbfDlg .mbf-b', (x) => x.innerText.replace(/\s+/g, ' ').slice(0, 260)).catch(() => 'MISSING'));
  log('requests', JSON.stringify((global.MBFF || {}).req));
  if (shots) {
    // the build button in day + night (Orel 30/11: it was a bright unstyled pill in night mode)
    const acts = await page.$('#mbfDlg .mr-acts');
    if (acts) { await acts.scrollIntoViewIfNeeded(); await acts.screenshot({ path: path.join(out, `mb-acts-day-${who}.png`) });
      await page.evaluate(() => document.documentElement.setAttribute('data-ui-theme', 'night')); await W(300);
      await acts.screenshot({ path: path.join(out, `mb-acts-night-${who}.png`) });
      log('build btn night', await page.$eval('#mbfDlg [data-mbfx="build"]', (b) => { const c = getComputedStyle(b); return c.backgroundColor + ' / ' + c.color; }));
      await page.evaluate(() => document.documentElement.removeAttribute('data-ui-theme')); }
    await page.screenshot({ path: path.join(out, `mb-brief-${who}.png`) }); await page.setViewportSize({ width: 390, height: 844 }); await W(400); await page.screenshot({ path: path.join(out, `mb-brief-${who}-phone.png`) }); await page.setViewportSize({ width: 1400, height: 900 }); }
  await page.keyboard.press('Escape'); await W(200);
  log('closed', await page.$('#mbfDlg') ? 'NO' : 'yes');
};
