// Reports whether audio starts: context state, worklet loaded, engine voices during a race.
// Usage: node tools/shots/audio-check.mjs [url] [chromium|webkit]
import { chromium, webkit } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:4173/?debug';
const b = await (process.argv[3] === 'webkit' ? webkit : chromium).launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await (await b.newContext({ viewport: { width: 896, height: 414 }, isMobile: process.argv[3] === 'webkit', hasTouch: true })).newPage();
p.on('console', (m) => { if (/audio|worklet/i.test(m.text())) console.log('console:', m.text()); });
await p.goto(url);
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
await p.locator('.boot').click();
await p.waitForTimeout(1500);
const st = () => p.evaluate(() => { const a = window.__dd.audio; return { state: a.ctx?.state ?? 'none', ready: a.ready, voices: a.voices.length }; });
console.log('after tap', JSON.stringify(await st()));
await p.locator('.mitem', { hasText: 'Test and tune' }).first().click();
await p.waitForSelector('.hud', { timeout: 20000 });
await p.waitForTimeout(1500);
console.log('in race', JSON.stringify(await st()));
await b.close();
