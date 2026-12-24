// Diesel engine synth. Runs on the audio thread. Driven by AudioParams so changes are smooth.
//
// Built from how a real diesel makes its sound, not from samples:
// - Each firing is a combustion pressure pulse (fast rise, decay over ~a third of the firing interval).
//   Firing frequency = rpm / 60 * cylinders / 2. Cycle-to-cycle variation (timing and strength) is what
//   keeps a real engine from sounding like a buzzer; it is largest at idle.
// - The pulses travel down the exhaust, which rings like a pipe closed at the manifold and open at the
//   tip (a quarter-wave resonator, f = c / 4L, with c rising with gas temperature). A muffled pipe is long
//   and absorbs highs; a straight pipe is shorter and rings brighter.
// - Diesel knock: the sudden pressure rise when injected fuel auto-ignites excites the block's structural
//   resonances, heard as clatter around 1.5 and 3 kHz. Loud at idle and light load, buried under load.
// - The turbo whistle is blade-pass tone: shaft speed x blades, so it sweeps up as the turbo spools. The
//   exhaust pulses driving the turbine wobble its level slightly. It is mixed after the exhaust saturation
//   so a loud whistle stays a clean tone.
const FLOW = 1.0, WHOOSH = 0.16, BODY = 1.5, OUT = 0.85;
class DieselEngine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 750, minValue: 0, maxValue: 8000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'turbo', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'cylinders', defaultValue: 4, minValue: 1, maxValue: 12, automationRate: 'k-rate' },
      { name: 'straightPipe', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiter', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      // Turbo size: bigger turbos whistle lower and louder.
      { name: 'whistlePitch', defaultValue: 1, minValue: 0.4, maxValue: 2.5, automationRate: 'k-rate' },
      { name: 'whistleVol', defaultValue: 1, minValue: 0, maxValue: 8, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.phase = 0;
    this.jit = 1;
    this.cyl = 0;
    this.seed = 22222;
    this.rpmSmooth = 750;
    this.loadSmooth = 0;
    this.cutCount = 0;
    // Combustion pulse = slow envelope minus fast envelope (rise, then decay).
    this.eSlow = 0;
    this.eFast = 0;
    this.lp = 0;
    this.lp2 = 0;
    // Exhaust pipe waveguide.
    this.pipe = new Float32Array(8192);
    this.w = 0;
    this.loopLp = 0;
    // Knock: noise burst into two structural resonators.
    this.clat = 0;
    this.r1 = [0, 0];
    this.r2 = [0, 0];
    // Gas flow: exhaust turbulence that rides each pulse, and the compressor's whoosh.
    this.f1 = [0, 0];
    this.f2 = [0, 0];
    this.wh = [0, 0];
    this.hpBody = 0;
    // Turbo.
    this.whPhase = 0;
    this.wob = 0;
    this.wobPhase = 0;
    // Per-cylinder character (injector and compression spread) gives the half-order beat of a real engine.
    this.cylGain = [1, 0.84, 0.95, 0.79, 0.92, 0.87, 1, 0.9];
  }

  noise() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 2147483648 - 1;
  }

  /** Two-pole resonator (constant peak gain), state in s. */
  reso(s, x, f, bw) {
    const sr = sampleRate;
    const R = Math.exp((-Math.PI * bw) / sr);
    const y = (1 - R) * x + 2 * R * Math.cos((2 * Math.PI * f) / sr) * s[0] - R * R * s[1];
    s[1] = s[0];
    s[0] = y;
    return y;
  }

  process(_inputs, outputs, p) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const rpmT = p.rpm[0];
    const loadT = p.load[0];
    const turbo = p.turbo[0];
    const cyls = Math.round(p.cylinders[0]);
    const pipeOpen = p.straightPipe[0];
    const limiter = p.limiter[0] > 0.5;
    const wPitch = p.whistlePitch[0];
    const wVol = p.whistleVol[0];
    const sr = sampleRate;
    const fastK = Math.exp(-1 / (0.00035 * sr));
    const clatK = Math.exp(-2600 / sr);
    const buf = this.pipe;
    const mask = buf.length - 1;
    for (let i = 0; i < L.length; i++) {
      this.rpmSmooth += (rpmT - this.rpmSmooth) * 0.0015;
      this.loadSmooth += (loadT - this.loadSmooth) * 0.002;
      const rpm = this.rpmSmooth;
      const load = this.loadSmooth;
      const fire = (rpm / 60) * (cyls / 2);
      this.phase += (fire * this.jit) / sr;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.cyl = (this.cyl + 1) % cyls;
        // Cycle-to-cycle variation: rough at idle, steadier under load.
        this.jit = 1 + this.noise() * 0.022 * (1 - 0.6 * load);
        // Limiter: fuel cut drops firings.
        const cut = limiter && this.cutCount++ % 3 !== 0;
        const g = this.cylGain[this.cyl % this.cylGain.length] * (0.88 + 0.24 * Math.random());
        const a = cut ? 0.12 : g * (0.3 + 0.7 * load);
        this.eSlow += a;
        this.eFast += a;
        this.clat = cut ? 0 : g * (0.6 - 0.4 * load) * (1.2 - Math.min(1, rpm / 3500));
      }
      // Combustion and blowdown last about a third of the firing interval.
      const tau = Math.min(0.009, Math.max(0.0012, 0.3 / Math.max(1, fire)));
      this.eSlow *= Math.exp(-1 / (tau * sr));
      this.eFast *= fastK;
      const pulse = this.eSlow - this.eFast;

      // Exhaust body: the low, heavy part of the pulse. Opens up with load and a straight pipe.
      const cutoff = 220 + 800 * load + 600 * pipeOpen + rpm * 0.1;
      const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
      this.lp += (pulse - this.lp) * a;
      this.lp2 += (this.lp - this.lp2) * a;

      // Exhaust pipe: quarter-wave resonator. Hotter gas under load = faster sound = higher rings.
      const c = 20.05 * Math.sqrt(620 + 320 * load);
      const len = 3.4 - 2.6 * pipeOpen; // muffled system ~3.4 m, hood stack ~1.2 m
      const D = Math.min(buf.length - 2, (sr * 2 * len) / c);
      let rp = this.w - D;
      if (rp < 0) rp += buf.length;
      const i0 = Math.floor(rp);
      const fr = rp - i0;
      const y = buf[i0 & mask] * (1 - fr) + buf[(i0 + 1) & mask] * fr;
      this.loopLp += (y - this.loopLp) * (0.22 + 0.45 * pipeOpen);
      const v = this.lp + -(0.42 + 0.22 * pipeOpen) * this.loopLp;
      buf[this.w] = v;
      this.w = (this.w + 1) & mask;

      // Knock: structural resonances of the block, excited by the ignition burst.
      const n = this.noise();
      this.clat *= clatK;
      const burst = n * this.clat;
      const knock = this.reso(this.r1, burst, 3100, 650) * 1.4 + this.reso(this.r2, burst, 1500, 420) * 1.1;
      // Exhaust gas turbulence: broadband rasp that pulses with every firing, the "raw" in a raw diesel.
      const n2 = this.noise();
      const flow = (this.reso(this.f1, n2, 1100, 1100) * 0.7 + this.reso(this.f2, n2, 2600, 2200) * 0.9) * pulse * (0.25 + 0.75 * load) * (1 + 1.2 * pipeOpen);
      // Compressor whoosh: broadband air noise rising with boost (1.2 - 4.5 kHz band of a turbo).
      const whoosh = this.reso(this.wh, n2, 2200 + 1800 * Math.min(1.2, turbo), 2600) * turbo * turbo * (0.3 + 0.7 * load);

      // Turbo whistle: blade-pass tone, with a slight pitch drift and the exhaust pulses in its level.
      this.wobPhase += 0.7 / sr;
      if (this.wobPhase > 1) this.wobPhase -= 1;
      this.wob += (n - this.wob) * 0.0004;
      // A real compressor's blade-pass tone tops out around 11 kHz (the reference build peaked at ~11.7 kHz).
      const wf = Math.min(10800, (1800 + 6200 * Math.pow(Math.min(1.4, turbo), 1.2)) * wPitch) * (1 + 0.003 * Math.sin(2 * Math.PI * this.wobPhase) + 0.01 * this.wob);
      this.whPhase += wf / sr;
      if (this.whPhase > 1) this.whPhase -= 1;
      const h2 = 2 * wf < sr * 0.45 ? 0.16 : 0;
      const tone = Math.sin(2 * Math.PI * this.whPhase) + h2 * Math.sin(4 * Math.PI * this.whPhase);
      const am = 0.85 + 0.3 * Math.min(1, pulse * 1.6);
      const whistle = tone * am * 0.065 * wVol * turbo * turbo * (0.4 + 0.6 * load);

      // Below ~90 Hz a phone speaker only wastes headroom: keep the weight in the 100-400 Hz body.
      const body = (this.lp2 * 1.6 + v * 0.9) * BODY;
      this.hpBody += (body - this.hpBody) * ((2 * Math.PI * 90) / sr);
      const s = Math.tanh((body - this.hpBody * 0.85 + knock + flow * FLOW) * 1.6) * 0.6 + whistle * 0.6 + whoosh * WHOOSH;
      L[i] = s * OUT;
      R[i] = s * OUT;
    }
    return true;
  }
}

registerProcessor('diesel-engine', DieselEngine);
