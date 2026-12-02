// HOOK for e2e.cjs (0160 delete request, Orel 2026-11-29): WHO=mor (then WHO=orel, separate run) HOOK=live/test/del-req.cjs node live/test/e2e.cjs <outdir> --shots
// mor (team): "מחיקה" on her own client card -> dialog with a reason -> the client leaves her lists, moves to orel with a note.
// orel (manager): the request is at the top of סל מחזור and on the client card (red strip) -> "החזרה" gives it back to mor.
const path = require('path');
module.exports = async (page, out, errors) => {
  const log = (...a) => console.log('DRQ', ...a);
  const W = (ms = 600) => page.waitForTimeout(ms);
  const go = async (h) => { await page.evaluate((x) => { const t = document.getElementById('tourBox'); if (t) t.remove(); location.hash = x; }, h); await W(900); };
  const n = (sel) => page.$$eval(sel, (x) => x.length);
  await go('trash'); await page.waitForFunction(() => document.getElementById('view').innerText.trim().length > 20, null, { timeout: 15000 }).catch(() => {}); await W(600);
  const mgr = await page.evaluate(() => { const t = document.getElementById('view').innerText; return location.hash === '#trash' && !t.includes('למנהלים בלבד') && /סל מחזור|טוען את סל/.test(t); });
  log('mgr?', mgr, await page.evaluate(() => location.hash + ' ' + document.getElementById('view').innerText.slice(0, 80).replace(/\s+/g, ' ')));
  if (!mgr) {
    await go('leads');
    const ids = await page.$$eval('[data-client]', (x) => [...new Set(x.map((y) => y.dataset.client))]);
    const id = ids[0]; await go('client-' + id);
    // the sample clients live in the page; give the fake server its copy of this one (as the real server has it)
    if (!global.FAKE_DB.app_leads.has(id)) global.FAKE_DB.app_leads.set(id, { id, data: { id, name: 'לקוח לבדיקה', rep: 'dana', coord: 'shiran', notes: [] } });
    log('team: drq button', await n('[data-drq]'), 'real delete buttons', await n('[data-mdk]'));
    await page.click('[data-drq]'); await W(300);
    log('dialog', await page.$eval('.md-box h3', (x) => x.textContent));
    await page.screenshot({ path: path.join(out, 'drq-dialog.png') });
    await page.fill('.drq-why textarea', 'ליד כפול');
    await page.click('[data-dq="yes"]'); await W(400); log('toast', await page.$$eval('.toast, #toast', (x) => x.map((y) => y.textContent).join('|'))); await W(500);
    const hash = await page.evaluate(() => location.hash); await go('leads');
    const st = { hash, inList: (await page.$$eval('[data-client]', (x) => x.map((y) => y.dataset.client))).includes(id) };
    const srv = (global.FAKE_DB.app_leads.get(id) || {}).data || {};
    log('after: in my leads', st.inList, 'hash', st.hash, 'server rep', srv.rep, 'why', srv.delreq && srv.delreq.why, 'note', ((srv.notes || []).slice(-1)[0] || {}).x);
    global.DRQ_ID = id; global.DRQ_ROW = JSON.parse(JSON.stringify(global.FAKE_DB.app_leads.get(id)));
    return;
  }
  // (one persona per run: the harness does not support a second persona in the same run) a request Mor made, on the server
  await go('leads');
  const id = (await page.$$eval('[data-client]', (x) => x.map((y) => y.dataset.client)))[0];
  const at = new Date().toISOString();
  global.FAKE_DB.app_leads.set(id, { id, updated_at: at, data: { id, name: 'אלון פרידמן', rep: 'orel', coord: 'orel', stage: 'new', _ord: 1, notes: [],
    delreq: { at, by: 'u-mor', byName: 'מור', byP: 'dana', why: 'ליד כפול', prevRep: 'dana', prevCoord: 'shiran', prevAsg: null } } });
  await page.click('#syncBtn'); await W(1500);
  await go('trash'); await W(600);
  log('mgr: requests card rows', await n('.drq-card .md-row'), 'title', await page.$eval('.drq-card h3', (x) => x.textContent).catch(() => '-'));
  await page.screenshot({ path: path.join(out, 'drq-trash.png') });
  await go('client-' + id);
  log('strip', await n('.drq-strip'), 'text', await page.$eval('.drq-strip b', (x) => x.textContent).catch(() => '-'), 'delete btn in strip', await n('.drq-strip [data-mdk="lead"]'));
  await page.screenshot({ path: path.join(out, 'drq-card.png') });
  await page.click('.drq-strip [data-drr]'); await W(900);
  const srv = global.FAKE_DB.app_leads.get(id).data;
  log('after return: rep', srv.rep, 'delreq', !!srv.delreq, 'strip', await n('.drq-strip'), 'note', ((srv.notes || []).slice(-1)[0] || {}).x);
};
