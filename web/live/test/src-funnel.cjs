// HOOK for e2e.cjs (Orel 30/11 source funnel): WHO=orel HOOK=live/test/src-funnel.cjs node live/test/e2e.cjs <outdir> --shots
// מדדי צוות -> כל המוקד -> "לידים שנכנסו" opens with the per-source table, then the lead list.
module.exports = async (page, out, errors) => {
  const W = (ms = 700) => page.waitForTimeout(ms);
  // Facebook campaigns: two sources map to Meta campaigns (meta_report2 'sources' + 'campaigns'); later routes win in Playwright
  await page.route('**/rest/v1/rpc/meta_report2', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ campaigns: [{ id: 'c1', name: 'MY SIDE || לידים || קריית גת 250 אלף מתחת למחיר השוק' }, { id: 'c2', name: 'MY SIDE || ריטרגרט קהל חם || פגישה ישירה' }],
      sources: [{ source: '82', name: 'וובינר', campaigns: ['c1'] }, { source: '75', name: 'פייסבוק', campaigns: ['c2'] }] }) }));
  await page.evaluate(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'kpi'; }); await W(2500);
  await page.click('[data-k="tab"][data-v="all"]').catch(() => {}); await W(1200);
  const opened = await page.evaluate(() => { const d = [...document.querySelectorAll('details.k-row')].find((x) => x.querySelector('summary').innerText.includes('לידים שנכנסו')); if (!d) return false; d.open = true; d.scrollIntoView({ block: 'start' }); return true; });
  await W(1500);
  await page.click('.k-srcf [data-k="fbx"]').catch((e) => console.log('SRCF no fbx', e.message)); await W(400);
  const r = await page.evaluate(() => { const t = document.querySelector('.k-srcf'); if (!t) return null; return { head: [...t.querySelectorAll('th')].map((x) => x.innerText), rows: [...t.querySelectorAll('tbody tr')].filter((tr) => tr.style.display !== 'none').map((tr) => [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ')).join(' | ')) }; });
  console.log('SRCF opened=', opened, JSON.stringify(r, null, 1));
  const el = await page.$('details.k-row[open]');
  if (process.argv.includes('--shots')) { await page.evaluate(() => window.scrollBy(0, -80)); await page.screenshot({ path: out + '/src-funnel.png' }); if (el) await el.screenshot({ path: out + '/src-funnel-el.png' }); }
};
