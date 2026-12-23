// Checks that a finger drag is allowed inside scrolling panels and blocked on the 3D view.
// Usage: node tools/shots/scroll-check.mjs [baseUrl]   (needs `npx vite preview` running)
import { webkit } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const browser = await webkit.launch();
const ctx = await browser.newContext({ viewport: { width: 667, height: 375 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(base);
await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await page.locator('.boot').click();
await page.waitForSelector('.screen.home');
// true = the page let the drag through (scroll allowed), false = blocked.
const drag = (sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return 'missing';
  return el.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true }));
}, sel);
await page.getByRole('button', { name: 'Career', exact: true }).click();
await page.waitForTimeout(500);
console.log('career racer list scrolls:', await drag('.screen.career .pbody .card'));
console.log('crew chips scroll sideways:', await drag('.screen.career .chips button'));
console.log('3D view blocked:', !(await drag('#scene')));
await browser.close();
