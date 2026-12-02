// HOOK for e2e.cjs: "הסקירות שלי" (0137). WHO=mor HOOK=live/test/own-review.cjs node live/test/e2e.cjs /tmp/out --shots
const SD = { rubric: 'm1', kind: 'first', path: 'deal', path_name: 'מתקדמים לעסקה', share: 0.58, got: 40, max: 50, items: [{ id: 'A1', sec: 'א. פתיחה', t: 'פתיחה וחיבור', st: 'done', pts: 3, max: 3, q: 'נעים מאוד', at: '0:10' }, { id: 'G1', sec: 'ז. סגירה', t: 'מטרה', st: 'partial', pts: 2, max: 4, q: '', at: '' }] };
global.MRF_SC = [{ id: 'M1', lead: 'FB-NT', name: 'לקוח לדוגמה', kind: 'first', by: 'מור', who: 'dana', at: new Date().toISOString(), secs: 3600, score: 80, sd: SD },
  { id: 'M2', lead: 'FB-NT', name: 'לקוח לדוגמה', kind: 'finplan', by: 'שניר', who: 'yossi', at: new Date().toISOString(), secs: 3000, score: 70, sd: Object.assign({}, SD, { got: 35 }) }];
module.exports = async (page, OUT, errors) => {
  const ev = (f, a) => page.evaluate(f, a);
  await ev(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); });
  const out = ['menu=' + await ev(() => !!document.querySelector('#nav a[href="#insights"]'))];
  await ev(() => { location.hash = 'insights'; }); await page.waitForTimeout(1200);
  out.push('h1=' + await ev(() => (document.querySelector('.head h1') || {}).textContent));
  out.push('pplFilter=' + await ev(() => document.querySelectorAll('[data-ca="who"]').length));
  out.push('calls=' + await ev(() => document.querySelectorAll('details.k-row').length));
  out.push('meets=' + await ev(() => document.querySelectorAll('.mr-sc').length));
  out.push('from=' + await ev(() => (document.querySelector('[data-ca="from"]') || {}).value));
  out.push('nudge=' + await ev(() => (document.querySelector('.nudge') || {}).textContent || ''));
  console.log('OWNREV: ' + out.join(' | '));
  console.log('OWNREV-ERR: ' + errors.join(' | ').slice(0, 500));
  if (process.argv.includes('--shots')) await page.screenshot({ path: `${OUT}/own-review-${process.env.WHO}.png`, fullPage: true });
};
