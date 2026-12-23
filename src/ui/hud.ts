import type { RacePhase } from '../sim/race';
import type { ShiftGrade, VehicleState } from '../sim/types';
import { h, ICON } from './dom';
import type { Controls } from './input';

const R = 44;
const ARC = Math.PI * 1.5;
const CIRC = R * ARC;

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
  private readonly tachFill: SVGCircleElement;
  private readonly tachMark: SVGLineElement;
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

    // Tach: 270° arc, red zone, green best-shift mark.
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 110 110');
    svg.setAttribute('width', '104');
    svg.setAttribute('height', '104');
    const mk = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>) => {
      const e = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      svg.appendChild(e);
      return e;
    };
    const arcAttrs = (color: string, width: string) => ({ cx: '55', cy: '55', r: String(R), fill: 'none', stroke: color, 'stroke-width': width, transform: 'rotate(135 55 55)', 'stroke-linecap': 'butt' });
    mk('circle', { ...arcAttrs('#2a2a31', '8'), 'stroke-dasharray': `${CIRC} 999` });
    const redFrac = 1 - opts.redline / this.maxRpm;
    mk('circle', { ...arcAttrs('#ef4444', '8'), 'stroke-dasharray': `0 ${CIRC * (1 - redFrac)} ${CIRC * redFrac} 999` });
    this.tachFill = mk('circle', { ...arcAttrs('#ffb020', '8'), 'stroke-dasharray': `0 999` });
    this.tachMark = mk('line', { x1: '55', y1: '5', x2: '55', y2: '17', stroke: '#22c55e', 'stroke-width': '3' });
    this.rpmText = h('div.num', { style: 'position:absolute;top:36px;left:0;right:0;text-align:center;font-size:22px' }, '0');
    const tachWrap = h('div', { style: 'position:relative;width:104px;height:104px' }, svg as unknown as Node, this.rpmText,
      h('div.label', { style: 'position:absolute;top:60px;left:0;right:0;text-align:center;font-size:11px' }, 'RPM'));

    this.gearText = h('div.num.gear', {}, '1');
    this.speedText = h('span.num', {}, '0');
    this.boostText = h('span.num', {}, '0.0');
    this.boostBar = h('i');
    this.egtText = h('span.num', {}, '200');
    this.egtBar = h('i');
    // Shift light: fills green → amber → red toward the best shift point, all flash at it.
    const shiftLight = h('div.shiftlight', { 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => {
      const led = h(`i.${i < 4 ? 'g' : i < 7 ? 'a' : 'r'}`);
      this.leds.push(led);
      return led;
    }));
    const cluster = h('div.cluster', {},
      opts.manual ? shiftLight : null,
      h('div.readout', {}, this.speedText, h('span.unit', {}, 'KM/H')),
      tachWrap,
      this.gearText,
      h('div.readout', {}, h('div', {}, this.boostText, h('span.unit', {}, ' BAR')), h('div.bar', {}, this.boostBar),
        h('div', { style: 'margin-top:6px' }, this.egtText, h('span.unit', {}, ' °C EGT')), h('div.bar', {}, this.egtBar)),
    );

    // Controls (≥ 56 px targets, thumb zones).
    const brake = h('button.ctl.big.brake', { 'aria-label': 'Brake', html: `${ICON.pedal}<span>Brake</span>` });
    const down = h('button.ctl.mid', { 'aria-label': 'Shift down', html: `${ICON.down}` });
    const up = h('button.ctl.mid', { 'aria-label': 'Shift up', html: `${ICON.up}` });
    const gas = h('button.ctl.big.gas', { 'aria-label': 'Gas', html: `${ICON.pedal}<span>Gas</span>` });
    const nos = h('button.ctl.mid', { 'aria-label': 'Nitrous', disabled: !opts.hasNitrous, html: `${ICON.bottle}<span class="sub">${opts.hasNitrous ? 'NOS' : 'NO KIT'}</span>` });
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
    this.tire = h('div', {}, h('div.tiremeter', { 'aria-label': 'Tyre temperature' }, h('div.zone', { style: `left:${zoneLo * 100}%;right:${(1 - zoneHi) * 100}%` }), this.tireFill),
      h('div.label.tiremeter-label', {}, 'Tyre temp: stop in the green'));
    this.stageBtn = h('button.btn.primary', { style: 'position:absolute;right:var(--gutter-r);top:calc(64px + var(--safe-t))', onclick: () => opts.onStage() }, 'Stage');

    const quit = h('button.ctl.quit', { 'aria-label': 'Quit race', html: ICON.back, onclick: () => opts.onQuit() });
    this.el = h('div.hud', {},
      opts.goal ? h('div.goal', { role: 'note' }, opts.goal) : null,
      quit,
      h('div.hud-top', {}, tree, this.prompt),
      this.warn,
      this.grade,
      this.tire,
      this.stageBtn,
      cluster,
      h('div.pad.left', {}, brake, h('div.stack', {}, up, down)),
      h('div.pad.right', {}, h('div.stack', { style: 'align-items:center' }, nos, this.nosBar ? h('div.nos-bar', {}, this.nosBar) : null), gas),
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
    this.tachFill.setAttribute('stroke-dasharray', `${CIRC * frac} 999`);
    const opt = this.opts.optimalShift[s.gear - 1];
    if (opt) {
      const a = 135 + 270 * (opt / this.maxRpm);
      this.tachMark.setAttribute('transform', `rotate(${a + 90} 55 55)`);
      this.tachMark.style.display = '';
    } else this.tachMark.style.display = 'none';
    this.rpmText.textContent = String(Math.round(s.engineRpm / 10) * 10);
    this.gearText.textContent = s.shiftTimer > 0 ? '·' : String(s.gear);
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
