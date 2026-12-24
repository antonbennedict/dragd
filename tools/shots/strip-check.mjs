// Side view with the seats stock, then stripped (side steps and roof rails should go).
// Usage: node tools/shots/strip-check.mjs [url] [outDir]
import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = process.argv[2] ?? 'http://localhost:4173/?debug';
const out = process.argv[3] ?? 'shots/strip';
mkdirSync(out, { recursive: true });
const b = await webkit.launch();
const p = await (await b.newContext({ viewport: { width: 896, height: 414 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
await p.goto(base);
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await p.locator('.boot').click();
await p.waitForSelector('.home2');
await p.waitForTimeout(3000);
for (const [name, lvl] of [['seats-stock', 0], ['seats-rear-out', 2], ['seats-stripped', 3]]) {
  const vis = await p.evaluate((lvl) => {
    const g = window.__dd;
    const cs = g.save.data.cars[g.save.data.settings.carId];
    cs.build.parts.seats = lvl;
    const v = new Set(lvl === 2 ? ['stripSteps'] : lvl === 3 ? ['stripFull'] : []);
    g.menuVisual.applyLivery(cs.livery, v);
    const r = g.menuVisual.root;
    return ['SideSteps', 'RoofRails'].map((n) => `${n}:${r.getObjectByName(n)?.visible}`).join(' ');
  }, lvl);
  console.log(name, vis);
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${out}/${name}.png` });
}
await b.close();
