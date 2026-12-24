/**
 * "Your recording" engine voice: the player loads a recording of a real car (video or audio file) on their
 * own device. It is cut into an idle loop, a boost loop and a launch hit, and played in races pitched to
 * the live rpm. The file only ever lives in this device's storage: nothing is shipped with the game.
 */

export interface RecordingVoiceData {
  idle: AudioBuffer;
  boost: AudioBuffer;
  launch: AudioBuffer | null;
  /** Where the pieces were cut from, in seconds (for the settings hint). */
  cuts: { idle: [number, number]; boost: [number, number]; launch: [number, number] | null };
}

function mono(buf: AudioBuffer): Float32Array {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i]! += d[i]! / buf.numberOfChannels;
  }
  return out;
}

function rms(x: Float32Array, a: number, b: number): number {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / Math.max(1, b - a));
}

/** A copy of [a, b) seconds, loudness-matched, either with a seamless crossfaded loop or soft ends. */
function cut(ctx: BaseAudioContext, src: AudioBuffer, a: number, b: number, loop: boolean, targetRms: number): AudioBuffer {
  const sr = src.sampleRate;
  const s = Math.max(0, Math.floor(a * sr));
  const e = Math.min(src.length, Math.floor(b * sr));
  const xf = loop ? Math.min(Math.floor(0.25 * sr), Math.floor((e - s) / 4)) : 0;
  const len = e - s - xf;
  const out = ctx.createBuffer(src.numberOfChannels, Math.max(1, len), sr);
  const m = mono(src);
  const level = rms(m, s, e);
  const gain = level > 1e-5 ? Math.min(8, targetRms / level) : 1;
  for (let c = 0; c < src.numberOfChannels; c++) {
    const d = src.getChannelData(c);
    const o = out.getChannelData(c);
    for (let i = 0; i < len; i++) o[i] = d[s + i]! * gain;
    if (loop) {
      // Blend the tail into the head so the loop point has no click.
      for (let i = 0; i < xf; i++) {
        const k = i / xf;
        o[i] = (d[s + i]! * k + d[s + len + i]! * (1 - k)) * gain;
      }
    } else {
      const f = Math.min(Math.floor(0.02 * sr), Math.floor(len / 4));
      for (let i = 0; i < f; i++) { o[i]! *= i / f; o[len - 1 - i]! *= i / f; }
    }
  }
  return out;
}

/**
 * Cut a decoded recording into the three pieces. The launch is the loudest moment; the boost loop is the
 * stretch just before it (engine held up on the line); the idle loop is the opening second.
 */
export function analyseRecording(ctx: BaseAudioContext, buf: AudioBuffer): RecordingVoiceData {
  const sr = buf.sampleRate;
  const x = mono(buf);
  const dur = buf.duration;
  // Loudness in 0.25 s steps.
  const win = Math.floor(0.25 * sr);
  const env: number[] = [];
  for (let i = 0; i + win <= x.length; i += win) env.push(rms(x, i, i + win));
  const at = (t: number) => env[Math.max(0, Math.min(env.length - 1, Math.floor(t / 0.25)))] ?? 0;
  const peak = Math.max(...env, 1e-6);
  // The launch: the LAST loud moment (within 6 dB of the loudest) that is followed by the car leaving,
  // i.e. the level falling at least 8 dB in the next 3 seconds. A loud rev earlier in the clip is not it.
  let launchT: number | null = null;
  for (let k = env.length - 1; k >= 0; k--) {
    const t = k * 0.25;
    if (env[k]! < peak * 0.5 || t < 2) continue;
    const after = Math.min(...env.slice(k + 2, k + 14).concat([peak]));
    if (after < env[k]! * 0.4) { launchT = t; break; }
  }
  const launch: [number, number] | null = launchT !== null ? [Math.max(0, launchT - 0.8), Math.min(dur, launchT + 1.4)] : null;
  // The boost loop: the 3 s held on the line just before the launch (or the loudest steady 3 s without one).
  let boost: [number, number];
  if (launch) boost = [Math.max(0.8, launch[0] - 3.4), Math.max(1.8, launch[0] - 0.3)];
  else {
    let bestT = 0.8, best = 0;
    for (let t = 0.8; t + 3 <= dur; t += 0.25) {
      let s = 0;
      for (let u = t; u < t + 3; u += 0.25) s += at(u);
      if (s > best) { best = s; bestT = t; }
    }
    boost = [bestT, Math.min(dur, bestT + 3)];
  }
  // The idle loop: the 1.2 s before the boost loop with the darkest tone (fewest zero crossings): an idling
  // diesel is all low rumble, the build is full of whistle and hiss.
  const zcr = (t: number) => {
    const a = Math.floor(t * sr), b = Math.min(x.length, Math.floor((t + 1.2) * sr));
    let z = 0;
    for (let i = a + 1; i < b; i++) if ((x[i - 1]! < 0) !== (x[i]! < 0)) z++;
    return z / Math.max(1, b - a);
  };
  let idleT = 0.1, dark = Infinity;
  for (let t = 0.1; t + 1.2 <= Math.max(1.3, boost[0]); t += 0.25) {
    const z = zcr(t);
    if (z < dark) { dark = z; idleT = t; }
  }
  const idle: [number, number] = [idleT, Math.min(dur, idleT + 1.2)];
  return {
    idle: cut(ctx, buf, idle[0], idle[1], true, 0.18),
    boost: cut(ctx, buf, boost[0], boost[1], true, 0.26),
    launch: launch ? cut(ctx, buf, launch[0], launch[1], false, 0.32) : null,
    cuts: { idle, boost, launch },
  };
}

/** Plays a recording as an engine: idle and boost loops crossfaded by throttle and pitched by rpm. */
export class RecordingLayer {
  private readonly idleSrc: AudioBufferSourceNode;
  private readonly boostSrc: AudioBufferSourceNode;
  private readonly idleGain: GainNode;
  private readonly boostGain: GainNode;

  /** refs: the car's idle rpm (the idle loop plays at 1x there) and its launch rpm (the boost loop's 1x). */
  constructor(private readonly ctx: AudioContext, private readonly dest: AudioNode, private readonly data: RecordingVoiceData,
    private readonly refs: { idle: number; boost: number }) {
    const loop = (b: AudioBuffer, g: GainNode) => {
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.loop = true;
      s.connect(g).connect(dest);
      s.start(0, Math.random() * b.duration);
      return s;
    };
    this.idleGain = ctx.createGain();
    this.boostGain = ctx.createGain();
    this.idleGain.gain.value = 0;
    this.boostGain.gain.value = 0;
    this.idleSrc = loop(data.idle, this.idleGain);
    this.boostSrc = loop(data.boost, this.boostGain);
  }

  set(rpm: number, load: number, turbo: number, volume: number) {
    const t = this.ctx.currentTime;
    const w = Math.max(0, Math.min(1, load * 1.25 - 0.1 + Math.max(0, turbo) * 0.3));
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    this.idleSrc.playbackRate.setTargetAtTime(clamp(rpm / this.refs.idle, 0.7, 2.2), t, 0.03);
    this.boostSrc.playbackRate.setTargetAtTime(clamp(rpm / this.refs.boost, 0.6, 1.7), t, 0.03);
    this.idleGain.gain.setTargetAtTime(volume * (1 - w), t, 0.06);
    this.boostGain.gain.setTargetAtTime(volume * w * 1.1, t, 0.06);
  }

  /** The launch roar, once, on the green. */
  hit(volume: number) {
    if (!this.data.launch) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.data.launch;
    const g = this.ctx.createGain();
    g.gain.value = volume * 1.1;
    s.connect(g).connect(this.dest);
    s.start();
  }

  stop() {
    const t = this.ctx.currentTime;
    this.idleGain.gain.setTargetAtTime(0, t, 0.1);
    this.boostGain.gain.setTargetAtTime(0, t, 0.1);
    setTimeout(() => {
      try { this.idleSrc.stop(); this.boostSrc.stop(); } catch { /* already gone */ }
    }, 600);
  }
}
