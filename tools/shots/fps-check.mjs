// Frame rate on each main screen (headless WebKit is far slower than a phone; compare runs, not absolutes).
// Usage: node tools/shots/fps-check.mjs [url] [quality]
import { webkit } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:4173/?debug';
const q = process.argv[3] ?? 'high';
const b = await webkit.launch();
const p = await (await b.newContext({ viewport: { width: 896, height: 414 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
await p.goto(url);
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await p.locator('.boot').click();
await p.waitForSelector('.home2');
await p.evaluate((q) => { const r = window.__dd.renderer; r.setQuality(q); r.trackFps = () => {}; }, q);
const fps = async (label) => {
  await p.waitForTimeout(2500);
  const n = await p.evaluate(() => new Promise((res) => { let k = 0; const t0 = performance.now(); const f = () => { k++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(k / 2); }; requestAnimationFrame(f); }));
  const st = await p.evaluate(() => window.__dd.renderer.stats());
  console.log(label, 'fps', n, 'calls', st.calls, 'tris', st.triangles);
};
await fps('home');
await p.locator('.mitem', { hasText: 'Test and tune' }).first().click();
await p.waitForSelector('.hud', { timeout: 20000 });
await fps('race-start');
await b.close();
