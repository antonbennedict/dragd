// Walks through the garage in mobile WebKit (iPhone 11 landscape) and saves screenshots.
// Usage: node tools/shots/garage.mjs [baseUrl] [outDir]   (needs `npx vite preview` running)
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots/garage';
mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
const ctx = await browser.newContext({ viewport: { width: 896, height: 414 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const click = async (name, opts = {}) => { await page.getByRole('button', { name, exact: true, ...opts }).first().click(); await page.waitForTimeout(350); };
const tab = async (name) => { await page.getByRole('tab', { name }).click(); await page.waitForTimeout(900); };

await page.goto(base);
await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await page.locator('.boot').click();
await page.waitForSelector('.menu');
await page.evaluate(() => { window.__dd.save.data.settings.freeParts = true; });
// Unlock every tier so all parts can be fitted.
await page.evaluate(() => { const g = window.__dd; g.save.data.career.bosses = ['street', 'provincial', 'shop', 'pro', 'king']; g.showMenu(); });
await page.waitForTimeout(300);
await page.getByRole('button', { name: /^Garage/ }).click();
await page.waitForSelector('.garage', { timeout: 20000 });
await page.waitForTimeout(2200);
await shot('01-parts');

// Air: big single turbo, front mount intercooler, aluminium pipes.
await page.locator('.gleft .card', { hasText: 'Turbo' }).first().click();
await page.waitForTimeout(300);
await page.locator('.gright .card', { hasText: /^Big single/ }).click();
await page.waitForTimeout(300);
await shot('02-turbo-compare');
await page.locator('.gright .btn.primary').click();
await page.waitForTimeout(400);
await page.locator('.gleft .card', { hasText: 'Intercooler' }).click();
await page.waitForTimeout(300);
await page.locator('.gright .card', { hasText: /^Front mount/ }).click();
await page.locator('.gright .btn.primary').click();
await page.waitForTimeout(1500);
await shot('03-fmic');
await click('Chassis');
await page.locator('.gleft .card', { hasText: 'Roll cage' }).click();
await page.locator('.gright .card', { hasText: '6-point' }).click();
await page.locator('.gright .btn.primary').click();
await page.locator('.gleft .card', { hasText: 'Suspension' }).click();
await page.locator('.gright .card', { hasText: 'coilovers' }).click();
await page.locator('.gright .btn.primary').click();
await page.waitForTimeout(1500);
await shot('04-cage');

await tab('ECU');
await shot('05-ecu-easy');
await page.getByRole('button', { name: /^Pro/ }).click();
await page.waitForTimeout(600);
await shot('06-ecu-pro');

await tab('Dyno');
await click('Run pull');
await page.waitForTimeout(1800);
await shot('07-dyno-mid');
await page.waitForTimeout(2600);
await shot('08-dyno-done');

await tab('Look');
await click('Signal red');
await click('pearl');
await page.waitForTimeout(800);
await shot('09-paint');
await click('Wrap');
await click('stripes');
await click('Attitude black');
await page.waitForTimeout(1500);
await shot('10-wrap');
await click('Decals and number');
await page.locator('.gright .seg.two button').nth(1).click();
await click('Add');
await page.waitForTimeout(1500);
await shot('11-decals');
await click('Two-tone');
await page.locator('.gright .seg.two button').nth(1).click();
await page.waitForTimeout(1500);
await shot('12-twotone');
await click('Exhaust exit');
await click('Hood stack');
await page.waitForTimeout(1500);
await shot('13-stack');
await click('Side exit');
await page.waitForTimeout(1500);
await shot('14-side');
await click('Ride height and camber');
await page.waitForTimeout(1500);
await shot('15-stance');
await click('Apply', { exact: false });

await tab('Repair');
await shot('16-service');
console.log(logs.filter((l) => !l.startsWith('debug')).slice(0, 30).join('\n'));
await browser.close();
