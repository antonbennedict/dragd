// Walks through the garage in mobile WebKit and saves screenshots.
// Usage: node tools/shots/garage.mjs [baseUrl] [outDir]   (needs `npx vite preview` running)
// PORTRAIT=1 holds the phone upright.
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots/garage';
mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
const vp = process.env.PORTRAIT ? { width: 414, height: 896 } : { width: 896, height: 414 };
const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const click = async (name, opts = {}) => { await page.locator('.garage2').getByRole('button', { name, exact: true, ...opts }).first().click(); await page.waitForTimeout(350); };
const tab = async (name) => { await page.getByRole('tab', { name }).click(); await page.waitForTimeout(900); };
// Open an item from a tab's list (drills into its detail), and go back to the list.
const open = async (text) => { await page.locator('.glist .pbody .card', { hasText: text }).first().click(); await page.waitForTimeout(400); };
const back = async () => { await page.locator('.gdetail .pnav').click(); await page.waitForTimeout(300); };
const fit = async (level) => { await page.locator('.gdetail .card', { hasText: level }).first().click(); await page.locator('.gdetail .btn.primary').first().click(); await page.waitForTimeout(400); };

await page.goto(base);
await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await page.locator('.boot').click();
await page.waitForSelector('.home2');
await page.evaluate(() => { window.__dd.save.data.settings.freeParts = true; });
// Unlock every tier so all parts can be fitted.
await page.evaluate(() => { const g = window.__dd; g.save.data.career.bosses = ['street', 'provincial', 'shop', 'pro', 'king']; g.showMenu(); });
await page.waitForTimeout(300);
await page.locator('.mitem', { hasText: 'My garage' }).first().click();
await page.waitForSelector('.garage2', { timeout: 20000 });
await page.waitForTimeout(2200);
await shot('01-parts');

// Air: big single turbo, front mount intercooler.
await open('Turbo');
await page.locator('.gdetail .card', { hasText: /^Big single/ }).click();
await page.waitForTimeout(300);
await shot('02-turbo-compare');
await page.locator('.gdetail .btn.primary').first().click();
await page.waitForTimeout(400);
await back();
await open('Intercooler');
await fit(/^Front mount/);
await page.waitForTimeout(1200);
await shot('03-fmic');
await back();
await page.locator('.glist .chips button', { hasText: 'Chassis' }).click();
await page.waitForTimeout(300);
await open('Roll cage');
await fit('6-point');
await back();
await open('Suspension');
await fit('coilovers');
await page.waitForTimeout(1200);
await shot('04-cage');

await tab('ECU');
await shot('05-ecu-list');
await open('Map 1');
await shot('05b-ecu-stages');
await back();
await click(/^Pro/, { exact: false });
await page.waitForTimeout(600);
await open('Map 1');
await shot('06-ecu-pro');

await tab('Dyno');
await click('Run pull');
await page.waitForTimeout(1800);
await shot('07-dyno-mid');
await page.waitForTimeout(2600);
await shot('08-dyno-done');

await tab('Look');
await shot('09a-look-list');
await open('Paint');
await click('Signal red');
await click('pearl');
await page.waitForTimeout(800);
await shot('09-paint');
await back();
await open('Wrap');
await click('stripes');
await click('Attitude black');
await page.waitForTimeout(1500);
await shot('10-wrap');
await back();
await open('Decals and number');
await page.locator('.gdetail .seg.two button').nth(1).click();
await click('Add');
await page.waitForTimeout(1500);
await shot('11-decals');
await back();
await open('Two-tone');
await page.locator('.gdetail .seg.two button').nth(1).click();
await page.waitForTimeout(1500);
await shot('12-twotone');
await back();
await open('Exhaust exit');
await click('Hood stack');
await page.waitForTimeout(1500);
await shot('13-stack');
await click('Side exit');
await page.waitForTimeout(1500);
await shot('14-side');
await back();
await open('Ride height and camber');
await page.waitForTimeout(1500);
await shot('15-stance');
await click('Apply', { exact: false });

await tab('Repair');
await shot('16-service');
console.log(logs.filter((l) => !l.startsWith('debug')).slice(0, 30).join('\n') || 'no console errors');
await browser.close();
