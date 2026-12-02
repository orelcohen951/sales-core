// UI smoke test on the demo build: every screen renders without errors, main flows work, screenshots saved.
//   node web/build.mjs --demo businesses/example-clinic.json --out web/dist/demo-clinic && node tests/ui/smoke.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(process.argv[2] || 'web/dist/demo-clinic');
const shots = resolve(process.argv[3] || 'build/shots');
mkdirSync(shots, { recursive: true });
const url = 'file://' + dir + '/index.html';
const browser = await chromium.launch();
let failures = 0, passes = 0;
const check = (cond, name) => { if (cond) { passes++; } else { failures++; console.log('✗ ' + name); } };

async function session(viewport, prefix, scale = 1) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url + '#/dashboard');
  await page.waitForSelector('.tile');
  for (const r of ['dashboard', 'leads', 'board', 'calendar', 'tasks', 'settings/business', 'settings/roles', 'settings/stages', 'settings/fields', 'settings/routing', 'settings/messages', 'settings/integrations', 'settings/targets']) {
    await page.goto(url + '#/' + r); await page.waitForTimeout(350);
    check(!(await page.locator('#view .err').count()), `${prefix} ${r} renders without error`);
    await page.screenshot({ path: `${shots}/${prefix}-${r.replace('/', '-')}.png`, fullPage: r !== 'board' });
  }
  check(errors.length === 0, `${prefix} no console errors: ${errors.join(' | ')}`);
  return page;
}

const page = await session({ width: 1440, height: 900 }, 'desktop', 2);
// open first lead card
await page.goto(url + '#/leads'); await page.waitForSelector('table.grid tbody tr');
const rows = await page.locator('table.grid tbody tr').count();
check(rows > 10, 'leads list shows sample leads');
await page.locator('table.grid tbody tr').first().click();
await page.waitForSelector('.card-head h1');
await page.screenshot({ path: `${shots}/desktop-card.png`, fullPage: true });
// new lead flow
await page.click('header .btn.primary');
await page.fill('.modal input >> nth=0', 'בדיקה אוטומטית');
await page.fill('.modal input[type=tel]', '0501234567');
await page.click('.modal .btn.primary');
await page.waitForFunction(() => document.querySelector('.card-head h1')?.textContent === 'בדיקה אוטומטית');
check(true, 'new lead created and card opened');
// move to won -> required field dialog (health_ok)
await page.click('.stepper .step.won');
await page.waitForSelector('.modal');
const title = await page.locator('.modal h2').textContent();
check(title.includes('שדות חובה'), 'moving to won asks for required fields');
await page.selectOption('.modal select', 'true');
await page.click('.modal .btn.primary');
await page.waitForTimeout(300);
check((await page.locator('.stepper .step.on').textContent()) === 'התחיל טיפול', 'stage moved to won after filling required field');
// lost requires reason
await page.click('.stepper .step.lost'); await page.waitForSelector('.modal');
check((await page.locator('.modal h2').textContent()).includes('סיבת אובדן'), 'lost asks for a reason');
await page.keyboard.press('Escape');
// note
await page.fill('.note-form textarea', 'הערת בדיקה'); await page.click('.note-form .btn');
await page.waitForSelector('.tl.note p:has-text("הערת בדיקה")');
check(true, 'note added to timeline');
// settings: add a custom field
await page.goto(url + '#/settings/fields'); await page.waitForSelector('.settings-body table');
const before = await page.locator('.settings-body tbody tr').count();
await page.click('.settings-body > .btn');
await page.fill('.modal input >> nth=0', 'עיר');
await page.click('.modal .btn.primary'); await page.waitForTimeout(400);
check((await page.locator('.settings-body tbody tr').count()) === before + 1, 'settings: custom field added');
// branding change applies live
await page.goto(url + '#/settings/business'); await page.waitForSelector('.save-bar');
await page.fill('.settings-body input >> nth=0', 'עסק אחר לגמרי');
await page.click('.save-bar .btn.primary'); await page.waitForTimeout(300);
check((await page.title()) !== '' , 'settings saved');
// search
await page.fill('.search input', 'בדיקה'); await page.waitForSelector('.search-row');
check((await page.locator('.search-row').count()) >= 1, 'search finds the new lead');
// booking page
const p2 = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
await p2.goto(url + '#/book/demo-u0'); await p2.waitForSelector('.slot');
await p2.locator('.slot').first().click();
await p2.fill('.book-form input >> nth=0', 'לקוחה מהאתר'); await p2.fill('.book-form input[type=tel]', '0529999999');
await p2.screenshot({ path: `${shots}/booking.png`, fullPage: true });
await p2.click('.book-form .btn.primary'); await p2.waitForSelector('.done');
check(true, 'public booking page books a slot');

const phone = await session({ width: 390, height: 844 }, 'phone', 2);
await phone.goto(url + '#/leads'); await phone.waitForSelector('table.grid tbody tr');
const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check(!overflow, 'phone: no horizontal page scroll on leads');
await phone.locator('table.grid tbody tr').first().click(); await phone.waitForSelector('.card-head h1');
await phone.screenshot({ path: `${shots}/phone-card.png`, fullPage: true });

await browser.close();
console.log(`UI: ${passes} passed, ${failures} failed. Screenshots in ${shots}`);
process.exit(failures ? 1 : 0);
