// Checks the Home Screen build works offline: load once, cut the network, reload.
// Usage: node tools/shots/offline-check.mjs [url]   (serve dist built by npm run phone)
import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 896, height: 414 } });
const p = await ctx.newPage();
await p.goto(process.argv[2] ?? 'http://localhost:4173/');
await p.waitForFunction(() => navigator.serviceWorker.controller !== null || new Promise(r => setTimeout(() => r(false), 100)), null, { timeout: 30000 }).catch(() => {});
// Wait until every file in the precache list is stored (or 120 s).
const stored = () => p.evaluate(async () => {
  const want = (await (await fetch('precache.json', { cache: 'no-store' })).json()).files.length;
  let have = 0;
  for (const n of await caches.keys()) have = Math.max(have, (await (await caches.open(n)).keys()).length);
  return { want, have };
});
for (let t = 0; t < 120; t++) {
  const s = await stored();
  if (s.have >= s.want) break;
  await p.waitForTimeout(1000);
}
console.log('stored', JSON.stringify(await stored()));
console.log('caches', await p.evaluate(async () => { const n = await caches.keys(); const c = await caches.open(n[0]); return n.join(',') + ' entries=' + (await c.keys()).length; }));
await ctx.setOffline(true);
await p.reload();
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 30000 });
console.log('offline boot OK');
await b.close();
