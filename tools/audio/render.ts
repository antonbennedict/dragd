// Offline render of the real in-game engine voice (worklet + all layers) over a scripted drag run.
// Driven by tools/audio/render.mjs through the Vite dev server.
import { EngineVoice, type EngineVoiceParams } from '../../src/audio/audio';

export interface Key { t: number; rpm: number; load: number; turbo: number; shaftHz?: number; limiter?: boolean }

/** A drag run like the reference: idle, building boost on the line, launch, three shifts, lift. */
export function dragRun(): Key[] {
  const k: Key[] = [];
  const add = (t: number, rpm: number, load: number, turbo: number, shaftHz = 0) => k.push({ t, rpm, load, turbo, shaftHz });
  add(0, 780, 0.04, 0.02);
  add(2.5, 800, 0.05, 0.03);
  add(3.0, 1900, 0.85, 0.2); // foot on the brake, fuel in: boost starts to build
  add(8.0, 2500, 0.9, 1.0);
  add(8.6, 2600, 0.95, 1.1); // green
  add(8.9, 2150, 1, 1.05, 10);
  // Three gears: pull to 4100, clutch and lift for a moment, land at the next gear's revs.
  const gears: [number, number][] = [[2150, 2.0], [2800, 2.4], [3000, 2.9]];
  let t = 8.9;
  gears.forEach(([, dur], g) => {
    add(t + dur, 4100, 1, 1.25, 25 + g * 15);
    add(t + dur + 0.12, 4020, 0.05, 1.1, 25 + g * 15);
    t += dur + 0.25;
    add(t, gears[g + 1]?.[0] ?? 3100, 1, 1.0, 25 + g * 15);
  });
  add(t + 0.2, 3600, 1, 1.2, 40);
  add(t + 0.6, 3400, 0.02, 0.9, 40); // lift at the line
  add(t + 3, 900, 0.02, 0.1, 20);
  return k;
}

function at(keys: Key[], t: number): Key {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!, b = keys[i + 1]!;
  const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t)));
  const m = (x: number, y: number) => x + (y - x) * u;
  return { t, rpm: m(a.rpm, b.rpm), load: m(a.load, b.load), turbo: m(a.turbo, b.turbo), shaftHz: m(a.shaftHz ?? 0, b.shaftHz ?? 0) };
}

async function render(opts: { worklet: string; drag: boolean; secs?: number }) {
  const sr = 44100;
  const keys = dragRun();
  const secs = opts.secs ?? keys[keys.length - 1]!.t;
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * secs), sr);
  await ctx.audioWorklet.addModule(opts.worklet);
  const noise = ctx.createBuffer(1, sr, sr);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);
  const voice = new EngineVoice(ctx as unknown as AudioContext, master, 4, noise);
  const sound = { pipe: 0.35, intake: 0.4, turboPitch: 1, turboVol: 1.6 }; // a built drag Fortuner
  const step = 1 / 60;
  const apply = (t: number) => {
    const s = at(keys, t);
    const p: EngineVoiceParams = { rpm: s.rpm, load: s.load, turbo: s.turbo, limiter: false, pan: 0, volume: 0.95, shaftHz: s.shaftHz, sound, drag: opts.drag };
    voice.set(p, () => undefined);
  };
  apply(0);
  for (let t = step; t < secs; t += step) {
    void ctx.suspend(t).then(() => { apply(t); void ctx.resume(); });
  }
  const buf = await ctx.startRendering();
  return Array.from(buf.getChannelData(0));
}

(window as unknown as { renderRun: typeof render }).renderRun = render;
(window as unknown as { ready: boolean }).ready = true;
