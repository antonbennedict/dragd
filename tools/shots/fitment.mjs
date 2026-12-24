// Close-up checks of the add-on visuals (intercooler, cage, side exit, hood stack) on a car model.
// Usage: node tools/shots/fitment.mjs [baseUrl] [outDir] [carId]   (needs `npx vite preview` running)
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots/fitment';
const carId = process.argv[4] ?? null;
mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
const ctx = await browser.newContext({ viewport: { width: 896, height: 414 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(base);
await page.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await page.locator('.boot').click();
await page.waitForSelector('.home2');
await page.evaluate((car) => {
  const g = window.__dd;
  g.save.data.settings.freeParts = true;
  if (car) {
    if (!g.save.data.owned.includes(car)) g.save.data.owned.push(car);
    g.save.data.settings.carId = car;
    g.carSave(car);
  }
}, carId);
await page.locator('.mitem', { hasText: 'My garage' }).first().click();
await page.waitForSelector('.garage2', { timeout: 20000 });
await page.waitForTimeout(1500);
// Fit everything visual and a clear tint straight through the debug hook.
await page.evaluate(() => {
  const g = window.__dd;
  const cs = g.save.data.cars[g.save.data.settings.carId];
  Object.assign(cs.build.parts, { intercooler: 2, cage: 1, suspension: 2, hood: 1, tires: 2, brakes: 1, nitrous: 4, waterMeth: 1, exhaust: 2, wheels: 1 });
  cs.livery.tint = 0;
  g.menuVisual.applyLivery(cs.livery, new Set(['fmic', 'cage', 'coilovers', 'carbonHood', 'slicks', 'calipers', 'n2oTwin', 'wmTank', 'tip4', 'forged']));
  // Hide the panels so the whole frame shows the car.
  document.querySelector('.garage2').style.visibility = 'hidden';
  g.renderer.setCenterOffset(0);
});
const view = async (name, az, el, dist, t, exit) => {
  await page.evaluate(([az, el, dist, t, exit]) => {
    const g = window.__dd;
    if (exit) {
      const cs = g.save.data.cars[g.save.data.settings.carId];
      cs.livery.exhaustExit = exit;
      g.menuVisual.applyLivery(cs.livery, new Set(['fmic', 'cage', 'coilovers', 'carbonHood', 'slicks', 'calipers', 'n2oTwin', 'wmTank', 'tip4', 'forged']));
    }
    const c = g.garageCam;
    c.goal = { az, el, dist, t: new (g.renderer.camera.position.constructor)(...t) };
    c.az = az; c.el = el; c.dist = dist; c.target.set(...t); c.idle = 0;
  }, [az, el, dist, t, exit]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${name}.png` });
};
await view('fmic-front', 0.05, 0.05, 3.2, [2.2, 0.55, 0], null);
await view('fmic-low', 0.35, -0.05, 2.6, [2.2, 0.5, 0], null);
await view('cage-side', 1.57, 0.12, 4.2, [-0.3, 1.2, 0], null);
await view('cage-rear3q', 2.3, 0.18, 4.5, [-0.4, 1.2, 0], null);
await view('side-exit', 1.3, 0.05, 2.6, [-0.4, 0.45, 0.9], 'side');
await view('stack', 0.7, 0.35, 3.5, [1.0, 1.2, 0.4], 'stack');
await view('stack-side', 1.57, 0.05, 4.5, [0.8, 1.2, 0], 'stack');
await view('hood', 0.3, 0.6, 4.2, [1.4, 1.0, 0], 'rear');
await view('wheels', 1.5, 0.05, 2.6, [-1.3, 0.42, 0.8], null);
await view('rear-tips', 2.9, 0.12, 3.2, [-2.2, 0.5, 0.3], null);
await view('cargo', 2.6, 0.35, 3.6, [-1.6, 1.0, 0], null);
await browser.close();
