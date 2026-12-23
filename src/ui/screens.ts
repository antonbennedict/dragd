import type { CarSpec } from '../sim/types';
import type { Timeslip } from '../sim/timing';
import type { Quality, SaveData, ShiftMode } from '../game/save';
import { fmt, h } from './dom';

export function bootScreen(onTap: () => void): { el: HTMLElement; setProgress(p: number, label: string): void; ready(): void } {
  const bar = h('i');
  const label = h('div.hint', { style: 'text-align:center;margin-top:8px' }, 'Loading');
  const tap = h('div.tap', {}, 'TAP TO START');
  tap.style.visibility = 'hidden';
  const el = h('div.boot', { role: 'button', 'aria-label': 'Tap to start' },
    h('div', {}, h('h1', { html: 'DRAG<br><span>DIESEL</span>' }), h('div.progress', {}, bar), label, tap));
  let ready = false;
  el.addEventListener('pointerup', () => ready && onTap());
  return {
    el,
    setProgress(p, text) {
      bar.style.width = `${Math.round(p * 100)}%`;
      label.textContent = text;
    },
    ready() {
      ready = true;
      tap.style.visibility = 'visible';
      label.textContent = 'Sound on. Landscape. Thumbs ready.';
    },
  };
}

export interface MenuHandlers {
  onCareer(): void;
  onQuick(): void;
  onTest(): void;
  onDaily(): void;
  onGarage(): void;
  onCars(): void;
  onSettings(patch: Partial<SaveData['settings']>): void;
  onExport(): void;
  onImport(file: File): void;
}

export interface MenuInfo {
  car: CarSpec;
  real: boolean;
  whp: number;
  et: number | null;
  daily: { text: string; reward: number; done: boolean };
  /** Next thing to do in the career, in one line. */
  next: string;
}

/** Main menu: your car and the modes on the left, settings on the right, the car in the middle. */
export function menuScreen(save: SaveData, info: MenuInfo, handlers: MenuHandlers): HTMLElement {
  const s = save.settings;
  const best = save.best[info.car.id];
  const seg = <T extends string>(values: T[], current: T, onPick: (v: T) => void, labels?: string[]) => {
    const wrap = h(values.length === 2 ? 'div.seg.two' : 'div.seg');
    const draw = (cur: T) => wrap.replaceChildren(...values.map((v, i) => h('button', {
      'aria-pressed': String(v === cur), onclick: () => { onPick(v); draw(v); },
    }, labels?.[i] ?? v)));
    draw(current);
    return wrap;
  };
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none' }) as HTMLInputElement;
  fileInput.addEventListener('change', () => fileInput.files?.[0] && handlers.onImport(fileInput.files[0]));

  return h('div.menu', {},
    h('div.side.carbon', {},
      h('div.brand', { html: 'DRAG <span>DIESEL</span>' }),
      h('div.cash.num', {}, s.freeParts ? 'Free parts (testing)' : money(save.cash)),
      h('button.card.carcard', { onclick: () => handlers.onCars(), 'aria-label': `Your car: ${info.car.name}. Change car` },
        h('span.t', {}, info.car.name, h(`span.tag${info.real ? '.real' : ''}`, {}, info.real ? 'MODEL' : 'PLACEHOLDER')),
        h('span.s', {}, `${info.whp.toFixed(0)} whp · est. ${info.et?.toFixed(2) ?? '-'} s · best ${best?.quarterS ? best.quarterS.toFixed(3) : '-'}`),
        h('span.s.link', {}, 'Change car')),
      h('div.modes', {},
        h('button.btn.primary', { onclick: () => handlers.onCareer() }, 'Career'),
        h('div.hint', {}, info.next),
        h('div.seg', {},
          h('button', { onclick: () => handlers.onGarage() }, 'Garage'),
          h('button', { onclick: () => handlers.onQuick() }, 'Quick race'),
          h('button', { onclick: () => handlers.onTest() }, 'Test and Tune')),
        h('button.card.daily', { onclick: () => handlers.onDaily(), disabled: info.daily.done },
          h('span.t', {}, 'Daily challenge', info.daily.done ? h('span.tag.real', {}, 'DONE') : h('span.tag.hot', {}, money(info.daily.reward))),
          h('span.s', {}, info.daily.done ? 'Done for today. A new one comes tomorrow.' : info.daily.text)))),
    h('div', {}),
    h('div.side.carbon', {},
      h('div.label', {}, 'Shifting'), seg<ShiftMode>(['manual', 'auto'], s.shiftMode, (v) => handlers.onSettings({ shiftMode: v })),
      h('div.label', {}, 'Quality'), seg<Quality>(['low', 'medium', 'high'], s.quality, (v) => handlers.onSettings({ quality: v })),
      h('div.label', {}, 'Parts'), seg(['normal', 'free'], s.freeParts ? 'free' : 'normal', (v) => handlers.onSettings({ freeParts: v === 'free' }), ['Cost cash', 'Free (testing)']),
      h('div.label', {}, 'Dev overlay'), seg(['off', 'on'], s.devOverlay ? 'on' : 'off', (v) => handlers.onSettings({ devOverlay: v === 'on' })),
      h('div.label', {}, 'Save file'),
      h('div.seg.two', {},
        h('button', { onclick: () => handlers.onExport() }, 'Export'),
        h('button', { onclick: () => fileInput.click() }, 'Import')),
      fileInput,
      save.runs > 0 && Date.now() - save.lastExportAt > 7 * 864e5 ? h('div.hint', {}, 'It has been a week since your last save export. Export it now and keep the file somewhere safe.') : null),
  );
}

const money = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

export interface SlipView {
  title: string;
  won: boolean | null;
  you: { name: string; car: string; slip: Timeslip };
  rival: { name: string; car: string; slip: Timeslip; build: string[]; quote: string } | null;
  best: Timeslip | null;
  newBest: boolean;
  why: string[];
  payout: { label: string; amount: number }[];
  wear: { name: string; after: number }[];
  /** Unlocks, daily challenge result: one line each. */
  notes: string[];
  money(n: number): string;
  onAgain(): void;
  onMenu(): void;
}

function slipTable(slip: Timeslip, compare?: Timeslip | null): HTMLElement {
  const row = (label: string, v: number | null, d: number | null | undefined, digits = 3, unit = '', lowerBetter = true) => {
    const delta = v !== null && d !== null && d !== undefined ? v - d : null;
    const cls = delta === null || Math.abs(delta) < 1e-4 ? '' : (delta < 0) === lowerBetter ? 'better' : 'worse';
    return h('tr', {}, h('td', {}, label), h('td', {}, `${fmt(v, digits)}${unit}`,
      delta !== null && Math.abs(delta) >= 1e-4 ? h(`span.${cls}`, { style: 'font-size:13px;margin-left:6px' }, `${delta > 0 ? '+' : ''}${delta.toFixed(digits)}`) : null));
  };
  return h('table', {},
    row('Reaction', slip.redLight ? null : slip.reactionS, compare?.reactionS),
    row('60 ft', slip.sixtyFtS, compare?.sixtyFtS),
    row('1/8 mile', slip.eighthS, compare?.eighthS),
    row('1/8 speed', slip.eighthKmh, compare?.eighthKmh, 1, ' km/h', false),
    row('1/4 mile', slip.quarterS, compare?.quarterS),
    row('1/4 speed', slip.quarterKmh, compare?.quarterKmh, 1, ' km/h', false),
  );
}

export function slipScreen(v: SlipView): HTMLElement {
  const youRed = v.you.slip.redLight;
  return h('div.slip-wrap', {},
    h('div.slip.carbon', { role: 'dialog', 'aria-label': 'Timeslip' },
      h(`h2${v.won === true ? '.win' : v.won === false ? '.lose' : ''}`, {}, v.title),
      h('div', {},
        h('div.who', {}, `${v.you.name}`, h('span.tag', {}, v.you.car), v.newBest ? h('span.tag.real', {}, 'NEW BEST') : null),
        youRed ? h('div', { style: 'color:var(--danger);font-family:var(--data);font-size:22px;font-weight:700' }, 'RED LIGHT') : null,
        slipTable(v.you.slip, v.best && !v.newBest ? v.best : null),
        v.best && !v.newBest ? h('div.hint', {}, 'Small numbers compare with your best run in this car.') : null),
      v.rival ? h('div', {},
        h('div.who', {}, v.rival.name, h('span.tag', {}, v.rival.car)),
        v.rival.slip.redLight ? h('div', { style: 'color:var(--danger);font-family:var(--data);font-size:22px;font-weight:700' }, 'RED LIGHT') : null,
        slipTable(v.rival.slip),
        h('div.label', { style: 'margin-top:8px' }, 'Their build'),
        h('div.hint', {}, v.rival.build.length ? v.rival.build.join(' · ') : 'Bone stock'),
        h('div.quote', { style: 'margin-top:6px' }, `“${v.rival.quote}”`)) : h('div', {}),
      v.why.length ? h('div.why', { html: v.why.join(' ') }) : null,
      h('div.row', {},
        h('div.payout', {},
          v.payout.length ? h('div', {}, h('b', {}, `+${v.money(v.payout.reduce((a, p) => a + p.amount, 0))}`), ' ', v.payout.map((p) => `${p.label} ${v.money(p.amount)}`).join(' · ')) : null,
          ...v.notes.map((n) => h('div.better', {}, n)),
          ...v.wear.map((w) => h('div.worse', {}, w.after <= 0 ? `${w.name} broke. Repair it in the garage (Service).` : `${w.name} wore to ${Math.round(w.after * 100)}% health: it is running past its limit.`))),
        h('button.btn', { onclick: v.onMenu }, 'Menu'),
        h('button.btn.primary', { onclick: v.onAgain }, v.rival ? 'Rematch' : 'Run again')),
    ),
  );
}
