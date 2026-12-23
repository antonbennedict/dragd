// Plays one full race in mobile WebKit (iPhone 11 landscape size) and saves screenshots.
// Usage: node tools/shots/run.mjs [baseUrl] [outDir]
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots';
mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
// PORTRAIT=1 plays the race with the phone held upright.
const vp = process.env.PORTRAIT ? { width: 414, height: 896 } : { width: 896, height: 414 };
const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const phase = () => page.evaluate(() => window.__dd?.race?.phase ?? null);
const player = () => page.evaluate(() => { const s = window.__dd?.race?.player.vehicle.state; return s ? { x: s.x, v: s.v, staged: window.__dd.race.player.staged, tyre: s.tireTempC } : null; });
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });

await page.goto(base);
await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await shot('01-boot');
await page.locator('.boot').click();
await page.waitForSelector('.home2');
// FORCE_Q=medium|high pins the quality (headless WebKit is slow and would auto-drop to low).
if (process.env.FORCE_Q) await page.evaluate((q) => { const r = window.__dd.renderer; r.setQuality(q); r.trackFps = () => {}; }, process.env.FORCE_Q);
await page.waitForTimeout(1500);
await shot('02-menu');
await page.locator('.mitem', { hasText: 'Showroom' }).first().click();
await page.waitForTimeout(1200);
await shot('02b-cars');
await page.locator('.plate.back, [aria-label="Back to menu"]').first().click();
await page.waitForSelector('.home2');
if (process.env.SOLO) {
  await page.locator('.mitem', { hasText: 'Test and tune' }).first().click();
} else {
  await page.locator('.mitem', { hasText: 'Career' }).first().click();
  await page.waitForTimeout(500);
  await shot('02c-career');
  await page.getByRole('button', { name: /^Race / }).click();
}
await page.waitForSelector('.hud');
// First race shows the tutorial: capture it, then skip.
if (await page.locator('.tut').count()) {
  await page.waitForTimeout(400);
  await shot('02d-tutorial');
  await page.getByRole('button', { name: 'Skip' }).click();
}
await page.waitForTimeout(500);
// Burnout: brake + gas (line lock).
await page.keyboard.down('KeyS');
await page.keyboard.down('KeyW');
await page.waitForTimeout(1800);
await shot('03-burnout');
await page.waitForTimeout(1000);
await page.keyboard.up('KeyW');
await page.keyboard.up('KeyS');
console.log('after burnout', await player());
await page.getByRole('button', { name: 'Stage' }).click();
// Creep in.
for (let i = 0; i < 400; i++) {
  const p = await player();
  if (!p || p.staged) break;
  if (p.x > -0.6 && p.v > 0.4) { await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS'); await page.waitForTimeout(40); await page.keyboard.up('KeyS'); }
  else { await page.keyboard.down('KeyW'); await page.waitForTimeout(40); }
}
await page.keyboard.up('KeyW');
await page.keyboard.down('KeyS');
console.log('staged', await player());
await shot('04-staged');
// Build boost on the tree.
await page.keyboard.down('KeyW');
await page.waitForFunction(() => (window.__dd?.race?.ambersShown ?? 0) >= 2, null, { timeout: 15000 });
await shot('05-tree');
await page.waitForFunction(() => window.__dd?.race?.greenT !== null, null, { timeout: 15000 });
await page.keyboard.up('KeyS');
await page.waitForTimeout(500);
await shot('06-launch');
// Manual shifting near the green mark.
const t0 = Date.now();
let n = 7;
while (Date.now() - t0 < 30000 && (await phase()) === 'racing') {
  const s = await page.evaluate(() => { const v = window.__dd.race.player.vehicle; return { rpm: v.state.engineRpm, gear: v.state.gear, opt: v.optimalShift[v.state.gear - 1] ?? 99999, shifting: v.state.shiftTimer > 0, x: v.state.x }; });
  if (!s.shifting && s.rpm > s.opt - 80) await page.keyboard.press('KeyE');
  if (n === 7 && s.x > 40) { await shot('06b-knob-gear2'); }
  if (n === 7 && s.x > 120) { await shot('07-chase'); console.log('stats', JSON.stringify(await page.evaluate(() => window.__dd.renderer.stats()))); n++; }
  if (n === 8 && s.x > 260) { await shot('07b-chase-fast'); n++; }
  if (n === 9 && s.x > 380) { await shot('08-finish'); n++; }
  await page.waitForTimeout(30);
}
await page.keyboard.up('KeyW');
await page.waitForSelector('.slip', { timeout: 20000 });
await page.waitForTimeout(400);
await shot('09-timeslip');
console.log('career', JSON.stringify(await page.evaluate(() => ({ career: window.__dd.save.data.career, cash: window.__dd.save.data.cash }))));
const slip = await page.evaluate(() => window.__dd.race?.lanes.map((l) => ({ name: l.setup.name, ...l.timer.slip, shifts: l.vehicle.state.shiftLog.map((s) => s.grade + '@' + s.rpm) })));
console.log(JSON.stringify(slip, null, 1));
console.log(logs.filter((l) => !l.startsWith('debug')).slice(0, 30).join('\n'));
await browser.close();
