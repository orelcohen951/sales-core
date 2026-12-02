// HOOK for e2e.cjs: the גאנט שיווק screen (gantt.js). WHO=orel HOOK=live/test/gantt.cjs node live/test/e2e.cjs /tmp/out --shots
module.exports = async (page, OUT, errors) => {
  const ev = (f, a) => page.evaluate(f, a);
  await ev(() => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = 'gantt'; }); await page.waitForTimeout(800);
  const out = [];
  out.push('link=' + await ev(() => !!document.querySelector('a[href="https://myside-marketing-flow.base44.app/"]')));
  // webinar date 10 days ago -> early steps late, last ones upcoming
  const d = new Date(); d.setDate(d.getDate() + 5); const ymd = d.toISOString().slice(0, 10);
  await page.fill('[data-gtev="web:date"]', ymd); await page.dispatchEvent('[data-gtev="web:date"]', 'change'); await page.waitForTimeout(400);
  out.push('webSteps=' + await ev(() => document.querySelectorAll('[data-gtdone^="web:"]').length));
  out.push('late=' + await ev(() => document.querySelectorAll('.chip.late').length));
  await page.check('[data-gtdone="web:0"]'); await page.waitForTimeout(300);
  out.push('lateAfter=' + await ev(() => document.querySelectorAll('.chip.late').length));
  // "טיוטה" on a step fills the AI card, then write a draft (mocked fn)
  await page.click('[data-gtx="draft"][data-k="web"]'); await page.waitForTimeout(300);
  out.push('kind=' + await ev(() => document.querySelector('[data-gtai="kind"]').value));
  await page.click('[data-gtx="ai"]'); await page.waitForTimeout(1200);
  out.push('draft=' + await ev(() => (document.getElementById('gtDraft') || {}).value));
  out.push('score=' + await ev(() => (document.querySelector('.chip.ok') || {}).textContent));
  out.push('calls=' + (global.GTAI || []).join(','));
  const card = await ev(() => { const h = [...document.querySelectorAll('h3')].find((x) => x.textContent.includes('מהגאנט')); return h ? h.closest('.card').innerText.replace(/\s+/g, ' ') : 'NO CARD'; });
  out.push('b44=' + card.slice(0, 420));
  // Orel 2026-11-30: "X לידים" opens a window with those leads; a name opens the client card
  await ev(() => { location.hash = 'leads'; }); await page.waitForTimeout(800);
  const lid = await ev(() => { const r = document.querySelector('#view tr[data-lead]'); return r ? r.dataset.lead : ''; });
  const pop = await ev((lid) => {
    const d = new Date(); d.setDate(d.getDate() - 3); d.setHours(12, 30, 0, 0);
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d) + 'T' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) + ':00Z';
    window.__gtS.testLeads = [{ id: lid, name: 'ליד בדיקה', fb: { createdAt: iso, srcName: 'אורגני - אינסטגרם' } }];
    location.hash = 'gantt'; return 'ok ' + lid;
  }, lid); await page.waitForTimeout(900);
  out.push('inject=' + pop);
  await page.waitForTimeout(300);
  out.push('chip=' + await ev(() => { const b = document.querySelector('[data-gtx="leads"]'); return b ? b.textContent : 'NONE'; }));
  await page.click('[data-gtx="leads"]'); await page.waitForTimeout(300);
  out.push('popup=' + await ev(() => { const d = document.querySelector('[data-gtx="popx"] [role="dialog"]'); return d ? d.innerText.replace(/\s+/g, ' ').slice(0, 160) : 'NONE'; }));
  if (process.argv.includes('--shots')) await page.screenshot({ path: `${OUT}/gantt-pop.png` });
  await page.click('[data-gtx="popx"] [data-gtx="lead"]'); await page.waitForTimeout(600);
  out.push('drawer=' + await ev(() => { const d = document.getElementById('drawer'); return !!(d && d.classList.contains('open')) + ' popGone=' + !document.querySelector('[data-gtx="popx"]') + ' pop=' + window.__gtS.pop + ' hash=' + location.hash; }));
  console.log('GANTT: ' + out.join(' | '));
  console.log('GANTT-ERR: ' + errors.join(' | ').slice(0, 500));
  if (process.argv.includes('--shots')) await page.screenshot({ path: `${OUT}/gantt.png`, fullPage: true });
};
