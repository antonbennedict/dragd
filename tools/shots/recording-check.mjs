// Loads an engine recording through Settings and checks the race uses it (Chromium: Windows WebKit has no Web Audio).
// Usage: node tools/shots/recording-check.mjs <audio-or-video-file> [url]
import { chromium } from 'playwright';
const file = process.argv[2];
const url = process.argv[3] ?? 'http://localhost:4173/?debug';
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await (await b.newContext({ viewport: { width: 896, height: 414 }, hasTouch: true })).newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(url);
await p.waitForFunction(() => document.querySelector('.boot .tap')?.style.visibility === 'visible', null, { timeout: 60000 });
await p.locator('.boot').click();
await p.waitForSelector('.home2');
await p.getByRole('button', { name: 'Settings' }).click();
await p.locator('.sheet input[type=file][accept*="audio"]').setInputFiles(file);
await p.waitForTimeout(4000);
console.log('after load', JSON.stringify(await p.evaluate(() => {
  const a = window.__dd.audio;
  const r = a.recording;
  return { setting: window.__dd.save.data.settings.engineSound, error: a.recordingError, cuts: r?.cuts, idleS: r?.idle.duration.toFixed(2), boostS: r?.boost.duration.toFixed(2), launchS: r?.launch?.duration.toFixed(2) };
})));
await p.locator('.mitem', { hasText: 'Test and tune' }).first().click();
await p.waitForSelector('.hud', { timeout: 20000 });
await p.waitForTimeout(1500);
console.log('in race', JSON.stringify(await p.evaluate(() => { const a = window.__dd.audio; return { state: a.ctx?.state, voices: a.voices.length, playerUsesRecording: !!a.voices[0]?.rec }; })));
await b.close();
