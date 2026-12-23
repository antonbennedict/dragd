// Responsive audit: every main screen at several phone sizes (landscape), mobile WebKit.
// Usage: node tools/shots/audit.mjs [baseUrl] [outDir] [sizes]   (needs `npx vite preview` running)
// sizes: comma list of names below, default all.
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots/audit';
const SIZES = {
  se: { width: 667, height: 375, dpr: 2 },
  android: { width: 740, height: 360, dpr: 3 },
  mini: { width: 812, height: 375, dpr: 3 },
  i11: { width: 896, height: 414, dpr: 2 },
  max: { width: 932, height: 430, dpr: 3 },
  ipad: { width: 1180, height: 820, dpr: 2 },
  'se-p': { width: 375, height: 667, dpr: 2 },
  'android-p': { width: 360, height: 780, dpr: 3 },
  'i11-p': { width: 414, height: 896, dpr: 2 },
  'max-p': { width: 430, height: 932, dpr: 3 },
};
const pick = (process.argv[4] ?? Object.keys(SIZES).join(',')).split(',');
const browser = await webkit.launch();
for (const name of pick) {
  const s = SIZES[name];
  const dir = `${out}/${name}`;
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: `${dir}/${n}.png` });
  // Report anything that overflows the viewport or text that is clipped inside its box.
  const overflow = (tag) => page.evaluate((tag) => {
    const W = innerWidth, H = innerHeight, bad = [];
    for (const el of document.querySelectorAll('#ui *')) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('.pbody, .chips, .sheet, .slip, .tabs')) {
        // inside scrollers only check horizontal overflow of the scroller itself
      } else if (r.right > W + 1 || r.bottom > H + 1 || r.left < -1 || r.top < -1) bad.push(`out ${el.className || el.tagName} ${r.left|0},${r.top|0},${r.right|0},${r.bottom|0}`);
      if ((el.tagName === 'BUTTON') && (r.height < 40 || r.width < 40) && !el.closest('.dots')) bad.push(`small-target "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}" ${r.width|0}x${r.height|0}`);
      if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll' && el.children.length === 0 && cs.textOverflow !== 'ellipsis') bad.push(`clipX "${el.textContent.trim().slice(0, 24)}"`);
      const fs = parseFloat(cs.fontSize);
      if (el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && fs < 12) bad.push(`tiny-text ${fs}px "${el.textContent.trim().slice(0, 20)}"`);
    }
    return [...new Set(bad)].slice(0, 25).map((b) => `${tag}: ${b}`);
  }, tag);
  const issues = [];
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
  await shot('00-boot');
  await page.locator('.boot').click();
  await page.waitForSelector('.home2');
  await page.evaluate(() => {
    const g = window.__dd;
    const d = g.save.data;
    d.career = { wins: { jun_kalaw: 2, mimi_pascual: 1, carla_dimaculangan: 1, rodel_bautista: 1, boyet_salonga: 1 }, bosses: ['street'] };
    d.cash = 215000;
    d.settings.tutorialDone = true;
    g.showMenu();
  });
  await page.waitForTimeout(1400);
  await shot('01-menu'); issues.push(...await overflow('menu'));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(400);
  await shot('02-settings'); issues.push(...await overflow('settings'));
  await page.keyboard.press('Escape');
  await page.locator('.mitem', { hasText: 'Career' }).first().click();
  await page.waitForTimeout(600);
  await shot('03-career'); issues.push(...await overflow('career'));
  await page.locator('.plate.back, [aria-label="Back to menu"]').first().click();
  await page.locator('.mitem', { hasText: 'Showroom' }).first().click();
  await page.waitForTimeout(1200);
  await shot('04-cars'); issues.push(...await overflow('cars'));
  await page.locator('.plate.back, [aria-label="Back to menu"]').first().click();
  await page.locator('.mitem', { hasText: 'My garage' }).first().click();
  await page.waitForSelector('.garage2', { timeout: 20000 });
  await page.waitForTimeout(2200);
  await shot('05-garage-parts'); issues.push(...await overflow('garage'));
  await page.locator('.glist .card', { hasText: 'Turbo' }).first().click();
  await page.waitForTimeout(400);
  await shot('06-garage-part'); issues.push(...await overflow('garage-part'));
  for (const [i, t] of ['ECU', 'Dyno', 'Looks', 'Health'].entries()) {
    const tab = page.getByRole('tab', { name: t });
    if (await tab.count()) { await tab.click(); await page.waitForTimeout(900); await shot(`0${7 + i}-garage-${t.toLowerCase()}`); issues.push(...await overflow(`garage-${t}`)); }
  }
  await page.locator('.plate.back, [aria-label="Back to menu"]').first().click();
  await page.waitForSelector('.home2');
  await page.locator('.mitem', { hasText: 'Test and tune' }).first().click();
  await page.waitForSelector('.hud', { timeout: 20000 });
  await page.waitForTimeout(900);
  await shot('11-hud'); issues.push(...await overflow('hud'));
  await page.keyboard.down('KeyS'); await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await shot('12-burnout'); issues.push(...await overflow('burnout'));
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyS');
  console.log(name, errors.length ? errors.join('\n') : 'no page errors');
  console.log(issues.join('\n') || `${name}: no layout issues`);
  await ctx.close();
}
await browser.close();
