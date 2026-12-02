// HOOK for e2e.cjs (Orel 2026-12-01): Rayk purchase request "rk" is in the agreements list, its sum line has no registration add-on,
// the preview renders the developer's text with the fixed 17.3 reference, and a demo send stores price / 7% / no +6,979 total.
module.exports = async (page, OUT, errors) => {
  const before = errors.length;
  await page.evaluate(() => { location.hash = 'client-FB-Q1/contracts'; }); await page.waitForTimeout(900);
  await page.evaluate(() => { const b = document.querySelector('[data-x="ctab"][data-t="contracts"]'); if (b && !document.getElementById('ctTpl')) b.click(); }); await page.waitForTimeout(400);
  const opts = await page.evaluate(() => [...document.querySelectorAll('#ctTpl option')].map((o) => o.value + ':' + o.textContent));
  console.log('OPTS', JSON.stringify(opts));
  if (!opts.some((o) => o.startsWith('rk:'))) { console.log('NO RK'); return; }
  await page.selectOption('#ctTpl', 'rk'); await page.waitForTimeout(200);
  await page.fill('[data-prq="price"]', '1,540,000'); await page.dispatchEvent('[data-prq="price"]', 'change');
  await page.fill('[data-prq="apt"]', '14'); await page.dispatchEvent('[data-prq="apt"]', 'change'); await page.waitForTimeout(300);
  console.log('SUM', await page.textContent('#prqSum'));
  await page.selectOption('#ctTpl', 'kg1090'); await page.waitForTimeout(200);
  console.log('SUM kg', await page.textContent('#prqSum'));
  await page.selectOption('#ctTpl', 'rk'); await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-x="ctprev"]').click()); await page.waitForTimeout(400);
  const prev = await page.evaluate(() => { const d = document.querySelector('#ctPreview .contract-doc'); return d ? d.innerText : null; });
  console.log('PREV len', prev && prev.length, 'has 17.3 fix', !!prev && prev.includes('המועד הנקוב בסעיף 7 להלן'), 'broken', !!prev && prev.includes('שגיאה'), 'apt', !!prev && prev.includes('דירה מס\' 14'));
  await page.screenshot({ path: OUT + '/prq-rk.png', fullPage: true });
  const ok = await page.evaluate(() => { const b = document.querySelector('[data-x="ctsend"]'); if (!b || b.style.display === 'none') return 'no demo send'; document.getElementById('ctTpl').value = 'rk'; b.click(); return 'sent'; }); await page.waitForTimeout(800);
  const row = global.FAKE_DB.app_leads.get('FB-Q1').data, c = (row.contracts || [])[0];
  console.log('SENT', ok, c && JSON.stringify({ tpl: c.tpl, total: c.fields.total, price: c.fields.price, pay1: c.fields.pay1, apt: c.fields.apt }));
  console.log('ERRORS', errors.length > before ? errors.slice(before).join(' | ').slice(0, 1500) : 'none');
};
