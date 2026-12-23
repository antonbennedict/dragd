import type { AudioSessionControl } from '../platform/types';

export interface EngineVoiceParams {
  rpm: number;
  load: number;
  turbo: number;
  limiter: boolean;
  /** -1 left .. 1 right */
  pan: number;
  /** 0..1 */
  volume: number;
}

class EngineVoice {
  private readonly node: AudioWorkletNode;
  private readonly gain: GainNode;
  private readonly panner: StereoPannerNode;
  private lastLoad = 0;

  constructor(private readonly ctx: AudioContext, dest: AudioNode, cylinders: number) {
    this.node = new AudioWorkletNode(ctx, 'diesel-engine', { outputChannelCount: [2] });
    this.node.parameters.get('cylinders')!.value = cylinders;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner = ctx.createStereoPanner();
    this.node.connect(this.gain).connect(this.panner).connect(dest);
  }

  set(p: EngineVoiceParams, flutter: (vol: number, pan: number) => void) {
    const t = this.ctx.currentTime;
    this.node.parameters.get('rpm')!.setTargetAtTime(p.rpm, t, 0.02);
    this.node.parameters.get('load')!.setTargetAtTime(p.load, t, 0.03);
    this.node.parameters.get('turbo')!.setTargetAtTime(p.turbo, t, 0.05);
    this.node.parameters.get('limiter')!.value = p.limiter ? 1 : 0;
    this.gain.gain.setTargetAtTime(p.volume, t, 0.05);
    this.panner.pan.setTargetAtTime(p.pan, t, 0.05);
    // Compressor flutter on a sharp lift with boost in the pipes.
    if (this.lastLoad > 0.7 && p.load < 0.3 && p.turbo > 0.5) flutter(p.volume, p.pan);
    this.lastLoad = p.load;
  }

  stop() {
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    setTimeout(() => {
      try { this.node.disconnect(); } catch { /* already gone */ }
    }, 600);
  }
}

/** Web Audio graph. Starts only after a tap (iOS rule) and resumes after calls and app switches. */
export class GameAudio {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ready = false;
  private voices: EngineVoice[] = [];
  private noise: AudioBuffer | null = null;

  constructor(private readonly session: AudioSessionControl) {}

  /** Must be called from inside a user gesture. */
  async unlock() {
    this.session.setPlayback();
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return; // No Web Audio at all: play silently.
    if (!this.ctx) {
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      this.noise = this.makeNoise();
      // Silent buffer inside the gesture: required on some iOS versions.
      const b = this.ctx.createBufferSource();
      b.buffer = this.ctx.createBuffer(1, 1, 22050);
      b.connect(this.ctx.destination);
      b.start();
      const resumed = this.resume();
      try {
        await this.ctx.audioWorklet.addModule(new URL('audio/engine-worklet.js', document.baseURI).href);
        this.ready = true;
      } catch (e) {
        console.warn('AudioWorklet unavailable', e);
      }
      await resumed;
      return;
    }
    await this.resume();
  }

  async resume() {
    if (!this.ctx) return;
    const state = this.ctx.state as AudioContextState | 'interrupted';
    if (state === 'suspended' || state === 'interrupted') await this.ctx.resume().catch(() => undefined);
  }

  suspend() {
    void this.ctx?.suspend().catch(() => undefined);
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  setEngines(cylinders: number[]) {
    for (const v of this.voices) v.stop();
    this.voices = [];
    if (!this.ctx || !this.master || !this.ready) return;
    this.voices = cylinders.map((c) => new EngineVoice(this.ctx!, this.master!, c));
  }

  update(params: EngineVoiceParams[]) {
    params.forEach((p, i) => this.voices[i]?.set(p, (vol, pan) => this.flutter(vol, pan)));
  }

  stopEngines() {
    for (const v of this.voices) v.stop();
    this.voices = [];
  }

  beep(freq: number, dur = 0.12, vol = 0.18) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Compressor flutter on lift-off. Diesels have no blow-off valve by default. */
  flutter(vol: number, pan: number) {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    for (let k = 0; k < 6; k++) {
      g.gain.setValueAtTime(0.22 * vol * (1 - k / 7), t + k * 0.045);
      g.gain.setValueAtTime(0.0001, t + k * 0.045 + 0.022);
    }
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(bp).connect(g).connect(p).connect(this.master);
    src.start(t);
    src.stop(t + 0.35);
  }
}
