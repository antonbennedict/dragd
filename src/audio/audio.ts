import type { AudioSessionControl } from '../platform/types';
import { analyseRecording, RecordingLayer, type RecordingVoiceData } from './recording';

export interface EngineVoiceParams {
  rpm: number;
  load: number;
  turbo: number;
  limiter: boolean;
  /** -1 left .. 1 right */
  pan: number;
  /** 0..1 */
  volume: number;
  /** Driveshaft speed in rev/s: transmission whine. */
  shaftHz?: number;
  /** 0..1 tyre slip smoke: squeal. */
  squeal?: number;
  /** m/s: wind, only on the player's voice. */
  wind?: number;
  nitrous?: boolean;
  /** What the exhaust, turbo and intake parts do to the sound. */
  sound?: { pipe: number; intake: number; turboPitch: number; turboVol: number };
  /** Drag-turbo voice (player only): loud rising whistle, boost air rush, more open pipe. */
  drag?: boolean;
}

/** Looping filtered-noise layer with its own gain (squeal, wind, nitrous hiss, crowd). */
function noiseLayer(ctx: AudioContext, buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, dest: AudioNode) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = 0;
  src.connect(f).connect(g).connect(dest);
  src.start();
  return { src, filter: f, gain: g };
}

class EngineVoice {
  private readonly node: AudioWorkletNode;
  private readonly gain: GainNode;
  private readonly panner: StereoPannerNode;
  private lastLoad = 0;
  private readonly whine: OscillatorNode;
  private readonly whineGain: GainNode;
  private readonly squeal: ReturnType<typeof noiseLayer>;
  private readonly wind: ReturnType<typeof noiseLayer>;
  private readonly hiss: ReturnType<typeof noiseLayer>;
  private readonly intake: ReturnType<typeof noiseLayer>;
  private readonly rush: ReturnType<typeof noiseLayer>;

  /** The player's own recording, when that engine sound is chosen (voice 0 only). */
  readonly rec: RecordingLayer | null;

  constructor(private readonly ctx: AudioContext, dest: AudioNode, cylinders: number, noise: AudioBuffer, recording: RecordingVoiceData | null = null,
    recordingRefs = { idle: 800, boost: 2600 }) {
    this.node = new AudioWorkletNode(ctx, 'diesel-engine', { outputChannelCount: [2] });
    this.node.parameters.get('cylinders')!.value = cylinders;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner = ctx.createStereoPanner();
    this.node.connect(this.gain).connect(this.panner).connect(dest);
    // Straight-cut gear whine from the transfer case / gearbox.
    this.whine = ctx.createOscillator();
    this.whine.type = 'triangle';
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.panner);
    this.whine.start();
    this.squeal = noiseLayer(ctx, noise, 'bandpass', 1500, 6, this.panner);
    this.wind = noiseLayer(ctx, noise, 'lowpass', 500, 0.7, this.panner);
    this.hiss = noiseLayer(ctx, noise, 'highpass', 3500, 0.7, this.panner);
    this.intake = noiseLayer(ctx, noise, 'bandpass', 650, 1.2, this.panner);
    // Compressor air rush: the hiss that rises with boost in a big-turbo diesel.
    this.rush = noiseLayer(ctx, noise, 'bandpass', 4500, 0.9, this.panner);
    this.rec = recording ? new RecordingLayer(ctx, this.panner, recording, recordingRefs) : null;
  }

  set(p: EngineVoiceParams, flutter: (vol: number, pan: number) => void) {
    const t = this.ctx.currentTime;
    this.node.parameters.get('rpm')!.setTargetAtTime(p.rpm, t, 0.02);
    this.node.parameters.get('load')!.setTargetAtTime(p.load, t, 0.03);
    this.node.parameters.get('turbo')!.setTargetAtTime(p.turbo, t, 0.05);
    this.node.parameters.get('limiter')!.value = p.limiter ? 1 : 0;
    const snd = p.sound ?? { pipe: 0, intake: 0, turboPitch: 1, turboVol: 1 };
    // Drag-turbo voice, tuned from a reference recording of a built 1KD on a strip: the whistle is the
    // loudest thing while boost builds and sweeps about 2.4 kHz -> 11 kHz; an air rush rides on top.
    const drag = !!p.drag && !!p.sound;
    this.node.parameters.get('straightPipe')!.setTargetAtTime(Math.min(1, snd.pipe + (drag ? 0.5 : 0)), t, 0.1);
    this.node.parameters.get('whistlePitch')!.setTargetAtTime(snd.turboPitch * (drag ? 1.35 : 1), t, 0.1);
    this.node.parameters.get('whistleVol')!.setTargetAtTime(snd.turboVol * (drag ? 4 : 1), t, 0.1);
    const tb = Math.max(0, p.turbo);
    this.rush.filter.frequency.setTargetAtTime(3500 + 4500 * Math.min(1.2, tb), t, 0.08);
    this.rush.gain.gain.setTargetAtTime(drag ? p.volume * 0.14 * Math.pow(Math.min(1.2, tb), 1.5) * (0.35 + 0.65 * p.load) : 0, t, 0.06);
    // Induction roar: louder with a big intake, opening up with rpm and load.
    this.intake.filter.frequency.setTargetAtTime(400 + p.rpm * 0.12, t, 0.05);
    this.intake.gain.gain.setTargetAtTime(p.volume * snd.intake * 0.22 * p.load * Math.min(1, p.rpm / 3500), t, 0.05);
    // A free-flowing exhaust is simply louder. With the player's recording playing, the synth stays
    // underneath at a third so shifts and the limiter still read through the loops.
    this.gain.gain.setTargetAtTime(p.volume * (1 + 0.35 * snd.pipe) * (this.rec ? 0.32 : 1), t, 0.05);
    this.rec?.set(p.rpm, p.load, p.turbo, p.volume);
    this.panner.pan.setTargetAtTime(p.pan, t, 0.05);
    const shaft = p.shaftHz ?? 0;
    this.whine.frequency.setTargetAtTime(Math.max(20, shaft * 31), t, 0.03);
    this.whineGain.gain.setTargetAtTime(p.volume * Math.min(0.05, shaft / 1500) * (0.3 + 0.7 * p.load), t, 0.05);
    const sq = p.squeal ?? 0;
    this.squeal.filter.frequency.setTargetAtTime(1200 + 700 * sq, t, 0.05);
    this.squeal.gain.gain.setTargetAtTime(p.volume * 0.35 * sq, t, 0.04);
    const w = p.wind ?? 0;
    this.wind.gain.gain.setTargetAtTime(Math.min(0.25, (w * w) / 9000), t, 0.2);
    this.wind.filter.frequency.setTargetAtTime(300 + w * 12, t, 0.2);
    this.hiss.gain.gain.setTargetAtTime(p.nitrous ? p.volume * 0.18 : 0, t, 0.03);
    // Compressor flutter on a sharp lift with boost in the pipes.
    if (this.lastLoad > 0.7 && p.load < 0.3 && p.turbo > 0.5) flutter(p.volume, p.pan);
    this.lastLoad = p.load;
  }

  stop() {
    const t = this.ctx.currentTime;
    this.rec?.stop();
    this.gain.gain.setTargetAtTime(0, t, 0.1);
    this.whineGain.gain.setTargetAtTime(0, t, 0.1);
    for (const l of [this.squeal, this.wind, this.hiss, this.intake, this.rush]) l.gain.gain.setTargetAtTime(0, t, 0.1);
    setTimeout(() => {
      try {
        this.node.disconnect();
        this.whine.stop();
        for (const l of [this.squeal, this.wind, this.hiss, this.intake, this.rush]) l.src.stop();
      } catch { /* already gone */ }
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

  /**
   * iPhone: Web Audio follows the ring/silent switch unless a media element is playing, so a silent,
   * looping <audio> runs alongside the game. That moves the audio session to "playback" on iOS
   * versions without navigator.audioSession, and the engines are heard with the switch on silent too.
   */
  private keepAlive: HTMLAudioElement | null = null;
  private playKeepAlive() {
    if (!this.keepAlive) {
      const a = document.createElement('audio');
      a.src = URL.createObjectURL(silentWav());
      a.loop = true;
      a.setAttribute('playsinline', '');
      a.preload = 'auto';
      this.keepAlive = a;
    }
    void this.keepAlive.play().catch(() => undefined);
  }

  /** Must be called from inside a user gesture. Safe to call again on later taps. */
  async unlock() {
    this.session.setPlayback();
    this.playKeepAlive();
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
        await this.decodeRecording();
        if (this.wanted) this.setEngines(this.wanted.cylinders, this.wanted.crowd);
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
    if (this.keepAlive?.paused) this.playKeepAlive();
    const state = this.ctx.state as AudioContextState | 'interrupted';
    if (state === 'suspended' || state === 'interrupted') await this.ctx.resume().catch(() => undefined);
  }

  suspend() {
    void this.ctx?.suspend().catch(() => undefined);
    this.keepAlive?.pause();
  }

  /** Short mechanical tick for button taps. */
  click(strong = false) {
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter();
    o.type = 'square';
    o.frequency.setValueAtTime(strong ? 1400 : 2100, t);
    o.frequency.exponentialRampToValueAtTime(strong ? 300 : 900, t + 0.05);
    f.type = 'bandpass';
    f.frequency.value = strong ? 900 : 1800;
    g.gain.setValueAtTime(strong ? 0.22 : 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (strong ? 0.09 : 0.05));
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  // ---------- the player's own recording ----------
  /** Play the loaded recording for the player's car (set from Settings > Engine sound). */
  useRecording = false;
  /** The player car's idle and launch rpm: where the recording's loops play at their own pitch. */
  recordingRefs = { idle: 800, boost: 2600 };
  recording: RecordingVoiceData | null = null;
  private recordingBytes: ArrayBuffer | null = null;
  recordingError: string | null = null;

  /** Keep the file's bytes; decode as soon as there is an audio context (it needs the first tap). */
  setRecordingFile(bytes: ArrayBuffer | null): Promise<void> {
    this.recordingBytes = bytes;
    this.recording = null;
    this.recordingError = null;
    return this.decodeRecording();
  }

  private async decodeRecording() {
    if (!this.ctx || !this.recordingBytes || this.recording) return;
    try {
      const buf = await this.ctx.decodeAudioData(this.recordingBytes.slice(0));
      this.recording = analyseRecording(this.ctx, buf);
      if (this.wanted) this.setEngines(this.wanted.cylinders, this.wanted.crowd);
    } catch {
      this.recordingError = 'This file could not be read as audio. Try an .mp4, .m4a, .mp3 or .wav.';
    }
  }

  /** The launch roar from the recording, on the green. */
  launchHit() {
    const v = this.voices[0];
    if (v?.rec) v.rec.hit(0.95);
  }

  /** What the game asked for: applied as soon as the worklet is loaded, even if that is after the call. */
  private wanted: { cylinders: number[]; crowd: boolean } | null = null;
  setEngines(cylinders: number[], crowd = true) {
    this.wanted = { cylinders, crowd };
    for (const v of this.voices) v.stop();
    this.voices = [];
    if (!this.ctx || !this.master || !this.ready) return;
    this.voices = cylinders.map((c, i) => new EngineVoice(this.ctx!, this.master!, c, this.noise!, i === 0 && this.useRecording ? this.recording : null, this.recordingRefs));
    if (crowd) this.startCrowd();
  }

  update(params: EngineVoiceParams[]) {
    params.forEach((p, i) => this.voices[i]?.set(p, (vol, pan) => this.flutter(vol, pan)));
  }

  stopEngines() {
    this.wanted = null;
    for (const v of this.voices) v.stop();
    this.voices = [];
    this.stopCrowd();
  }

  private crowd: ReturnType<typeof noiseLayer> | null = null;
  private startCrowd() {
    if (!this.ctx || !this.master || !this.noise || this.crowd) return;
    this.crowd = noiseLayer(this.ctx, this.noise, 'bandpass', 700, 0.6, this.master);
    this.crowd.gain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 1);
  }

  private stopCrowd() {
    if (!this.crowd || !this.ctx) return;
    const c = this.crowd;
    c.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    setTimeout(() => { try { c.src.stop(); } catch { /* gone */ } }, 1500);
    this.crowd = null;
  }

  /** Crowd swells when the tree drops and as cars cross the line. */
  crowdSwell(amount: number) {
    if (!this.crowd || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.crowd.gain.gain.setTargetAtTime(0.035 + 0.09 * amount, t, 0.15);
    this.crowd.gain.gain.setTargetAtTime(0.035, t + 1.2, 1.2);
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

/** One second of 8 kHz mono silence as a WAV blob (keeps the iOS audio session in playback mode). */
function silentWav(): Blob {
  const rate = 8000, n = rate;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return new Blob([buf], { type: 'audio/wav' });
}
