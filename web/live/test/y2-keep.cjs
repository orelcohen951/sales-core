// HOOK for e2e.cjs (Orel 2/12: "מארק רושם נכס וזה מרענן את המערכת ומאפס לו את הנכס באמצע"):
// WHO=mark HOOK=live/test/y2-keep.cjs node live/test/e2e.cjs <outdir> --shots
module.exports = async (page, out, errors) => {
  const W = (ms = 600) => page.waitForTimeout(ms), R = {}, shots = process.argv.includes('--shots');
  page.on('dialog', (d) => d.accept());
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'y2props'; }); await page.waitForSelector('.y2-board'); await W(300);
  const calls = () => (global.Y2F.calls || []).filter((c) => c[0] === 'y2_board').length;
  // 1. new property: type, blur (as if Mark went to the camera), fire the 2-minute and the reminder refresh
  await page.click('[data-y2="padd"]'); await W(300);
  await page.fill('[data-y2form="new"] [data-f="title"]', '3 חד׳ בדיקה'); await page.fill('[data-y2form="new"] [data-f="street"]', 'הרצל 9'); await page.fill('[data-y2form="new"] [data-f="price"]', '880000');
  await page.selectOption('[data-y2form="new"] [data-f="city"]', { index: 2 });
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  const c0 = calls();
  R.typing = await page.evaluate(() => __y2keep.typing());
  await page.evaluate(() => { __y2keep.bg(); __y2keep.remind(); }); await W(800);
  R.bgSkipped = calls() === c0;
  R.keptAfterBg = await page.inputValue('[data-y2form="new"] [data-f="street"]');
  // 2. a forced refresh (the רענון button) redraws, the draft brings it back
  await page.click('[data-y2="reload"]'); await W(1200);
  R.afterForced = [await page.inputValue('[data-y2form="new"] [data-f="title"]'), await page.inputValue('[data-y2form="new"] [data-f="street"]'), await page.inputValue('[data-y2form="new"] [data-f="price"]'), await page.inputValue('[data-y2form="new"] [data-f="city"]')].join(' | ');
  R.note = await page.evaluate(() => (document.querySelector('.y2-drafted') || {}).innerText || '');
  if (shots) await page.screenshot({ path: out + '/keep-1-restored.png' });
  // 3. full page reload: the draft survives
  await page.reload(); await W(2500); await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'y2props'; }); await page.waitForSelector('.y2-board'); await W(300);
  await page.click('[data-y2="padd"]'); await W(500);
  R.afterReload = await page.inputValue('[data-y2form="new"] [data-f="street"]');
  // 4. save clears the draft; the board refreshes normally again
  await page.click('[data-y2form="new"] [data-y2="psave"]'); await W(1200);
  R.draftAfterSave = await page.evaluate(() => localStorage.getItem('myside-y2-draft-new'));
  R.typingAfterSave = await page.evaluate(() => __y2keep.typing());
  // 5. field form: type, refresh, still there; close clears
  await page.click('[data-y2="back"]'); await W(400);
  await page.click('[data-y2f="open"]'); await W(300); await page.fill('[data-y2form="field"] [data-f="street"]', 'הנביאים 3');
  await page.click('[data-y2="reload"]'); await W(1200);
  R.fieldAfter = await page.inputValue('[data-y2form="field"] [data-f="street"]');
  await page.click('[data-y2f="close"]'); await W(300); R.fieldDraftAfterClose = await page.evaluate(() => localStorage.getItem('myside-y2-draft-field'));
  // 6. app-ver sees it as unsaved work
  await page.click('[data-y2f="open"]'); await W(300); await page.fill('[data-y2form="field"] [data-f="street"]', 'x'); R.avDirty = await page.evaluate(() => __y2keep.av());
  console.log('Y2KEEP', JSON.stringify(R, null, 1));
};
