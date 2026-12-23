import type { RacePhase } from '../sim/race';
import type { ShiftGrade, VehicleState } from '../sim/types';
import { h, ICON } from './dom';
import type { Controls } from './input';


export interface HudOptions {
  redline: number;
  optimalShift: number[];
  hasNitrous: boolean;
  nitrousKg: number;
  tireOptC: number;
  tireRangeC: number;
  manual: boolean;
  solo: boolean;
  /** Daily challenge (or other) goal shown for the whole run. */
  goal?: string;
  onQuit(): void;
  onStage(): void;
}

/** Race HUD: tree, prompt, tach + gauges at the bottom centre, thumb controls at the edges. */
export class Hud {
  readonly el: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly bulbs: Record<string, HTMLElement> = {};
  private readonly tachFill: HTMLElement;
  private readonly tachMark: HTMLElement;
  private readonly knob: HTMLElement;
  private lastGear = 1;
  private readonly rpmText: HTMLElement;
  private readonly gearText: HTMLElement;
  private readonly speedText: HTMLElement;
  private readonly boostText: HTMLElement;
  private readonly boostBar: HTMLElement;
  private readonly egtText: HTMLElement;
  private readonly egtBar: HTMLElement;
  private readonly grade: HTMLElement;
  private readonly warn: HTMLElement;
  private readonly tire: HTMLElement;
  private readonly tireFill: HTMLElement;
  private readonly stageBtn: HTMLElement;
  private readonly nosBar: HTMLElement | null;
  private gradeTimer = 0;
  private maxRpm: number;
  private readonly leds: HTMLElement[] = [];
  private blink = 0;

  constructor(private readonly opts: HudOptions, controls: Controls) {
    this.maxRpm = Math.ceil((opts.redline + 400) / 500) * 500;
    const bulb = (key: string, cls: string, small = false) => (this.bulbs[key] = h(`span.bulb.${cls}${small ? '.small' : ''}`));
    const tree = h('div.tree', { 'aria-label': 'Christmas tree' },
      h('div.col', {}, bulb('pre0', 'w', true), bulb('st0', 'w', true), bulb('a0_0', 'y'), bulb('a1_0', 'y'), bulb('a2_0', 'y'), bulb('g0', 'g'), bulb('r0', 'r')),
      ...(opts.solo ? [] : [h('div.col', {}, bulb('pre1', 'w', true), bulb('st1', 'w', true), bulb('a0_1', 'y'), bulb('a1_1', 'y'), bulb('a2_1', 'y'), bulb('g1', 'g'), bulb('r1', 'r'))]),
    );
    this.prompt = h('div.prompt', { role: 'status', 'aria-live': 'polite' }, '');

    // Tach: one slim bar across the top of the screen, where it only covers sky, never the car.
    // Amber fill, red zone past the redline, a green tick at the best shift point, LEDs above it.
    this.tachFill = h('i.tfill');
    this.tachMark = h('i.tmark');
    const redFrac = opts.redline / this.maxRpm;
    const ticks = h('div.tticks', { 'aria-hidden': 'true' }, ...Array.from({ length: Math.floor(this.maxRpm / 1000) + 1 }, (_, k) =>
      h('span', { style: `left:${((k * 1000) / this.maxRpm) * 100}%` }, String(k))));
    const tachBar = h('div.tbar', { role: 'img', 'aria-label': 'Rev counter' },
      h('i.tred', { style: `left:${redFrac * 100}%` }), this.tachFill, this.tachMark);
    this.rpmText = h('span.num', {}, '0');
    this.gearText = h('span.num.gearnum', {}, '1');
    this.speedText = h('span.num', {}, '0');
    this.boostText = h('span.num', {}, '0.0');
    this.boostBar = h('i');
    this.egtText = h('span.num', {}, '200');
    this.egtBar = h('i');
    // Shift light: fills green → amber → red toward the best shift point, all flash at it.
    const shiftLight = h('div.shiftlight', { 'aria-hidden': 'true' }, ...Array.from({ length: 12 }, (_, i) => {
      const led = h(`i.${i < 5 ? 'g' : i < 9 ? 'a' : 'r'}`);
      this.leds.push(led);
      return led;
    }));
    const cluster = h('div.racebar', {},
      h('div.rb-speed', {}, this.speedText, h('span.unit', {}, 'km/h')),
      h('div.rb-tach', {}, opts.manual ? shiftLight : null, tachBar, ticks, h('div.rb-rpm', {}, this.rpmText, h('span.unit', {}, ' rpm'))),
      h('div.rb-gauges', {},
        h('div.gline', {}, h('span.unit', {}, 'Boost'), h('span', {}, this.boostText, h('span.unit', {}, ' bar'))), h('div.bar', {}, this.boostBar),
        h('div.gline', {}, h('span.unit', {}, 'EGT'), h('span', {}, this.egtText, h('span.unit', {}, ' °C'))), h('div.bar', {}, this.egtBar)),
    );

    // Controls (≥ 56 px targets, thumb zones).
    const brake = h('button.ctl.big.brake', { 'aria-label': 'Brake', html: `${ICON.pedal}<span>Brake</span>` });
    const down = h('button.ctl.shift.down', { 'aria-label': 'Shift down', html: `${ICON.down}` });
    // The gear knob: a shifter head with the H-pattern engraved, the current gear on top. Tap it to shift up.
    this.knob = h('button.ctl.knob', { 'aria-label': 'Shift up' },
      h('span.kpattern', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 40 28" width="40" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 4v20M20 4v20M34 4v20M6 14h28"/></svg>' }),
      this.gearText,
      h('span.kup', { html: ICON.up }));
    const up = this.knob;
    const gas = h('button.ctl.big.gas', { 'aria-label': 'Gas', html: `${ICON.pedal}<span>Gas</span>` });
    const nos = h('button.ctl.mid.nos', { 'aria-label': 'Nitrous', disabled: !opts.hasNitrous, html: `${ICON.bottle}<span class="sub">${opts.hasNitrous ? 'NOS' : 'NO KIT'}</span>` });
    this.nosBar = opts.hasNitrous ? h('i', { style: 'width:100%' }) : null;
    controls.bindHold(gas, (v) => (controls.gas = v));
    controls.bindHold(brake, (v) => (controls.brake = v));
    if (opts.hasNitrous) controls.bindHold(nos, (v) => (controls.nitrous = v));
    controls.bindTap(up, 'up');
    controls.bindTap(down, 'down');

    this.grade = h('div.grade', { 'aria-live': 'polite' });
    this.warn = h('div.warn', { 'aria-live': 'assertive' });
    this.tireFill = h('div.fill');
    const zoneLo = Math.max(0, (opts.tireOptC - opts.tireRangeC * 0.35 - 20) / 120);
    const zoneHi = Math.min(1, (opts.tireOptC + opts.tireRangeC * 0.35 - 20) / 120);
    this.tire = h('div.tiremeter-wrap', {}, h('div.tiremeter', { 'aria-label': 'Tyre temperature' }, h('div.zone', { style: `left:${zoneLo * 100}%;right:${(1 - zoneHi) * 100}%` }), this.tireFill),
      h('div.label.tiremeter-label', {}, 'Tyre temp: stop in the green'));
    this.stageBtn = h('button.btn.primary.stage-btn', { onclick: () => opts.onStage() }, 'Stage');

    const quit = h('button.ctl.quit', { 'aria-label': 'Quit race', html: ICON.back, onclick: () => opts.onQuit() });
    this.el = h('div.hud', {},
      opts.goal ? h('div.goal', { role: 'note' }, opts.goal) : null,
      quit,
      h('div.hud-top', {}, this.prompt, this.tire, this.warn),
      h('div.tree-wrap', {}, tree),
      this.grade,
      h('div.hud-bar', {}, cluster),
      h('div.pad.left', {}, brake, h('div.stack.shiftstack', {}, up, down)),
      h('div.pad.right', {},
        h('div.stack.nosstack', {}, this.stageBtn, nos, this.nosBar ? h('div.nos-bar', {}, this.nosBar) : null),
        gas),
    );
  }

  setPhase(phase: RacePhase, playerStaged: boolean) {
    const text: Record<RacePhase, string> = {
      burnout: 'Burnout: hold Brake + Gas',
      staging: playerStaged ? 'Staged. Hold the brake' : 'Creep in: feather the Gas',
      tree: 'Hold Brake + Gas: build boost',
      racing: '',
      done: '',
    };
    this.prompt.textContent = text[phase];
    this.prompt.style.display = text[phase] ? '' : 'none';
    this.tire.style.display = phase === 'burnout' || phase === 'staging' ? '' : 'none';
    this.stageBtn.style.display = phase === 'burnout' ? '' : 'none';
  }

  setTree(st: { prestage: boolean[]; stage: boolean[]; ambers: number; green: boolean[]; red: boolean[] }) {
    for (let i = 0; i < 2; i++) {
      const on = (k: string, v: boolean) => this.bulbs[k]?.classList.toggle('on', v);
      on(`pre${i}`, !!st.prestage[i]);
      on(`st${i}`, !!st.stage[i]);
      for (let a = 0; a < 3; a++) on(`a${a}_${i}`, st.ambers > a && !st.green[i] && !st.red[i]);
      on(`g${i}`, !!st.green[i]);
      on(`r${i}`, !!st.red[i]);
    }
  }

  flashGrade(g: ShiftGrade) {
    this.grade.className = `grade show ${g}`;
    this.grade.textContent = g;
    this.gradeTimer = 0.9;
  }

  update(s: VehicleState, dt: number) {
    const frac = Math.min(1, s.engineRpm / this.maxRpm);
    this.tachFill.style.transform = `scaleX(${frac.toFixed(4)})`;
    const opt = this.opts.optimalShift[s.gear - 1];
    if (opt) {
      this.tachMark.style.left = `${(opt / this.maxRpm) * 100}%`;
      this.tachMark.style.display = '';
    } else this.tachMark.style.display = 'none';
    this.rpmText.textContent = String(Math.round(s.engineRpm / 10) * 10);
    // The knob shows the gear; on a change the number flips in and the knob kicks forward or back.
    if (s.gear !== this.lastGear) {
      const upShift = s.gear > this.lastGear;
      this.lastGear = s.gear;
      this.gearText.textContent = String(s.gear);
      for (const [el, cls] of [[this.gearText, 'flip'], [this.knob, upShift ? 'kick-up' : 'kick-down']] as const) {
        el.classList.remove('flip', 'kick-up', 'kick-down');
        void el.offsetWidth;
        el.classList.add(cls);
      }
    }
    this.knob.classList.toggle('shifting', s.shiftTimer > 0);
    if (this.leds.length) {
      const target = opt ?? this.opts.redline;
      const lit = Math.max(0, Math.min(10, Math.floor(((s.engineRpm - (target - 1400)) / 1400) * 10)));
      this.blink = (this.blink + dt) % 0.16;
      const flash = s.engineRpm >= target - 60;
      this.leds.forEach((l, i) => l.classList.toggle('on', flash ? this.blink < 0.08 : i < lit));
    }
    this.speedText.textContent = String(Math.round(s.v * 3.6));
    this.boostText.textContent = Math.max(0, s.boostBar).toFixed(1);
    this.boostBar.style.width = `${Math.min(100, (s.boostBar / 3) * 100)}%`;
    this.egtText.textContent = String(Math.round(s.egtC));
    this.egtBar.style.width = `${Math.min(100, ((s.egtC - 150) / 800) * 100)}%`;
    this.egtBar.parentElement!.classList.toggle('hot', s.egtC > 760);
    this.tireFill.style.width = `${Math.max(0, Math.min(100, ((s.tireTempC - 20) / 120) * 100))}%`;
    if (this.nosBar) this.nosBar.style.width = `${(s.nitrousKgLeft / Math.max(0.01, this.opts.nitrousKg)) * 100}%`;
    const w = s.warnings.join('|');
    if (this.warn.dataset.w !== w) {
      this.warn.dataset.w = w;
      this.warn.replaceChildren(...s.warnings.map((x) => h('span', {}, x)));
    }
    if (this.gradeTimer > 0) {
      this.gradeTimer -= dt;
      if (this.gradeTimer <= 0) this.grade.classList.remove('show');
    }
  }
}
