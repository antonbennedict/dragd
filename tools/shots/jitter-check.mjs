// Measures how steady the player's car is on screen in the chase camera: frame-to-frame change of its
// projected position (should be smooth; spikes mean the camera and car disagree).
// Usage: node tools/shots/jitter-check.mjs [url]
import { webkit } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:4173/?debug';
const b = await webkit.launch();
const p = await (await b.newContext({ viewport: { width: 896, height: 414 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })).newPage();
await p.goto(url);
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await p.locator('.boot').click();
await p.waitForSelector('.home2');
await p.evaluate(() => { const r = window.__dd.renderer; r.setQuality('low'); r.trackFps = () => {}; window.__dd.save.data.settings.shiftMode = 'auto'; });
await p.locator('.mitem', { hasText: 'Test and tune' }).first().click();
await p.waitForSelector('.hud', { timeout: 20000 });
// Skip straight to a launched run.
await p.evaluate(() => { const g = window.__dd; g.save.data.settings.tutorialDone = true; });
if (await p.locator('.tut').count()) await p.getByRole('button', { name: 'Skip' }).click();
await p.getByRole('button', { name: 'Stage' }).click();
await p.keyboard.down('KeyW');
await p.waitForFunction(() => window.__dd?.race?.phase === 'racing' || window.__dd?.race?.greenT !== null, null, { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(3000);
const r = await p.evaluate(() => new Promise((res) => {
  const g = window.__dd;
  const cam = g.renderer.camera;
  const pts = [];
  const f = () => {
    const v = g.visuals[0].root.position.clone();
    v.y = 0.9;
    v.x += 2.4;
    v.project(cam);
    pts.push([v.x * 448, v.y * 207]);
    if (pts.length < 120) requestAnimationFrame(f); else res(pts);
  };
  requestAnimationFrame(f);
}));
const d = r.slice(1).map((q, i) => Math.hypot(q[0] - r[i][0], q[1] - r[i][1]));
const dd = d.slice(1).map((x, i) => Math.abs(x - d[i]));
const v = await p.evaluate(() => (window.__dd.race.player.vehicle.state.v * 3.6).toFixed(0));
console.log('speed km/h', v, 'frames', r.length, 'mean move px', (d.reduce((a, b) => a + b, 0) / d.length).toFixed(3), 'max jerk px', Math.max(...dd).toFixed(3), 'mean jerk px', (dd.reduce((a, b) => a + b, 0) / dd.length).toFixed(3));
await b.close();
