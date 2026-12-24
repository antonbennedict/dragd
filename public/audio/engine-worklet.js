// Diesel engine synth. Runs on the audio thread. Driven by AudioParams so changes are smooth.
// Firing frequency = rpm / 60 * cylinders / 2. Each firing is a short pressure pulse plus
// injector/combustion clatter (strongest at idle and light load: the signature diesel knock).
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
    this.cyl = 0;
    this.env = 0;
    this.clat = 0;
    this.lp = 0;
    this.lp2 = 0;
    this.hp = 0;
    this.whPhase = 0;
    this.seed = 22222;
    this.rpmSmooth = 750;
    this.cutCount = 0;
    // Per-cylinder character so it is not a perfect buzz.
    this.cylGain = [1, 0.86, 0.95, 0.8, 0.92, 0.88, 1, 0.9];
  }

  noise() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 2147483648 - 1;
  }

  process(_inputs, outputs, p) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const rpmT = p.rpm[0];
    const load = p.load[0];
    const turbo = p.turbo[0];
    const cyls = Math.round(p.cylinders[0]);
    const pipe = p.straightPipe[0];
    const limiter = p.limiter[0] > 0.5;
    const wPitch = p.whistlePitch[0];
    const wVol = p.whistleVol[0];
    const sr = sampleRate;
    for (let i = 0; i < L.length; i++) {
      this.rpmSmooth += (rpmT - this.rpmSmooth) * 0.0015;
      const rpm = this.rpmSmooth;
      const fire = (rpm / 60) * (cyls / 2);
      this.phase += fire / sr;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.cyl = (this.cyl + 1) % cyls;
        // Limiter: fuel cut drops firings.
        const cut = limiter && this.cutCount++ % 3 !== 0;
        const g = this.cylGain[this.cyl % this.cylGain.length] * (0.9 + 0.2 * Math.random());
        this.env = cut ? 0.15 : g * (0.35 + 0.65 * load);
        // Clatter: loud at idle and light load, buried under load.
        this.clat = cut ? 0 : g * (0.55 - 0.35 * load) * (1.2 - Math.min(1, rpm / 3500));
      }
      const decay = Math.exp(-(fire * 5.5) / sr);
      this.env *= decay;
      this.clat *= Math.exp(-2600 / sr);
      const pulse = this.env * (1 - 2 * this.phase);
      // Exhaust body: low-passed pulse. Opens up with load and a straight pipe.
      const cutoff = 260 + 900 * load + 700 * pipe + rpm * 0.12;
      const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
      this.lp += (pulse - this.lp) * a;
      this.lp2 += (this.lp - this.lp2) * a;
      const n = this.noise();
      this.hp += (n - this.hp) * 0.35;
      const clatter = (n - this.hp) * this.clat * 0.5;
      // Turbo whistle rises with shaft speed.
      const wf = (1800 + 6200 * Math.pow(Math.min(1.4, turbo), 1.2)) * wPitch;
      this.whPhase += wf / sr;
      if (this.whPhase > 1) this.whPhase -= 1;
      const whistle = Math.sin(2 * Math.PI * this.whPhase) * 0.05 * wVol * turbo * turbo * (0.4 + 0.6 * load);
      // The whistle is added after the exhaust saturation so a loud one stays a clean, pure tone.
      const s = Math.tanh((this.lp2 * 2.2 + clatter) * 1.6) * 0.6 + whistle * 0.6;
      L[i] = s;
      R[i] = s;
    }
    return true;
  }
}

registerProcessor('diesel-engine', DieselEngine);
