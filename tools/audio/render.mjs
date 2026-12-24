// Renders the in-game engine voice over a scripted drag run to a WAV (Chromium, through Vite dev).
// Usage: node tools/audio/render.mjs <out.wav> [drag|stock] [worklet url path]
//   needs `npx vite --port 5179` running in the repo root.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const [out, mode = 'drag', worklet = '/audio/engine-worklet.js'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto('http://localhost:5179/tools/audio/render.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const data = await p.evaluate(({ w, drag }) => window.renderRun({ worklet: w, drag }), { w: worklet, drag: mode === 'drag' });
await b.close();
const N = data.length, sr = 44100;
const buf = Buffer.alloc(44 + N * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 2, 40);
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(data[i]));
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
writeFileSync(out, buf);
console.log(out, (N / sr).toFixed(1) + 's', 'peak', peak.toFixed(3));
