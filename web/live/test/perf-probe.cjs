// HOOK for e2e.cjs (perf-probe.js, 0152): WHO=mor HOOK=live/test/perf-probe.cjs node live/test/e2e.cjs <outdir>
// opens a few screens, hides the tab, and checks that one perf_log row is sent with screens + device and no lead data
module.exports = async (page, out, errors) => {
  const rows = [];
  page.on('request', (r) => { if (r.url().includes('/rest/v1/perf_log') && r.method() === 'POST') rows.push(r.postData()); });
  for (const h of ['leads', 'cal', 'mydash']) { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(500); }
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(800);
  const j = rows[0] ? JSON.parse(rows[0]) : null, d = j && (j.data || (Array.isArray(j) && j[0].data));
  console.log('PPROBE rows', rows.length, 'screens', d ? Object.keys(d.screens).join(',') : '-', 'dev', d ? JSON.stringify(d.dev).slice(0, 140) : '-', 'leads', d && d.leads, 'size', rows[0] ? rows[0].length : 0);
  console.log('PPROBE errors', errors.filter((e) => !/kwk_|my_agr|Failed to load/.test(e)).join(' | ') || 'none');
};
