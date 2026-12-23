import type { CarSpec } from '../sim/types';
import type { Timeslip } from '../sim/timing';
import type { Quality, SaveData, ShiftMode } from '../game/save';
import { fmt, h, ICON } from './dom';
import modelsJson from '../../data/models.json';

export function bootScreen(onTap: () => void): { el: HTMLElement; setProgress(p: number, label: string): void; ready(): void } {
  const bar = h('i');
  const label = h('div.ltext', {}, 'Loading');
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
  onRaceNext(racerId: string): void;
  onQuick(): void;
  onTest(): void;
  onDaily(): void;
  onGarage(): void;
  onCars(): void;
  onSettings(patch: Partial<SaveData['settings']>): void;
  onExport(): void;
  onImport(file: File): void;
  onTutorial(): void;
}

export interface MenuInfo {
  car: CarSpec;
  real: boolean;
  whp: number;
  et: number | null;
  daily: { text: string; reward: number; done: boolean };
  /** The next career race, or null when the career is complete. */
  next: { racerId: string; name: string; crew: string; car: string; quote: string; their: number | null; prize: number; boss: boolean } | null;
}

const tile = (icon: string, title: string, sub: string, onclick: () => void, cls = '') =>
  h(`button.tile${cls}`, { onclick }, h('span.ti', { html: icon }), h('span.tt', {}, h('b', {}, title), h('small', {}, sub)));

/** Main menu: modes on the left, the next race on the right, your car in the middle. */
export function menuScreen(save: SaveData, info: MenuInfo, handlers: MenuHandlers): HTMLElement {
  const s = save.settings;
  const best = save.best[info.car.id];
  const n = info.next;
  const gap = n && n.their !== null && info.et !== null ? info.et - n.their : null;
  const el = h('div.menu.home', {},
    h('div.side.carbon.slide-l', {},
      h('div.brandrow', {}, h('div.brand', { html: 'DRAG <span>DIESEL</span>' }), h('div.chip.cash.num', { 'aria-label': 'Cash' }, s.freeParts ? 'FREE' : money(save.cash))),
      h('div.tiles', {},
        tile(ICON.flag, 'Career', n ? `${n.crew} crew` : 'Champion', () => handlers.onCareer(), '.primary.wide'),
        tile(ICON.wrench, 'Garage', 'Tune and paint', () => handlers.onGarage()),
        tile(ICON.car, 'Cars', 'Buy, switch', () => handlers.onCars()),
        tile(ICON.bolt, 'Quick race', 'Any rival', () => handlers.onQuick()),
        tile(ICON.timer, 'Test and Tune', 'Solo runs', () => handlers.onTest()),
      ),
      h('button.card.daily', { onclick: () => handlers.onDaily(), disabled: info.daily.done },
        h('span.t', {}, h('span.ic', { html: ICON.calendar }), 'Daily challenge', info.daily.done ? h('span.tag.real', {}, 'DONE') : h('span.tag.hot', {}, money(info.daily.reward))),
        h('span.s', {}, info.daily.done ? 'Done for today. A new one comes tomorrow.' : info.daily.text)),
    ),
    h('div.hero', {},
      h('button.icon-btn.settings', { 'aria-label': 'Settings', html: ICON.gear, onclick: () => openSettings(save, handlers) }),
      h('div.caption', {},
        h('div.cname', {}, info.car.name, h(`span.tag${info.real ? '.real' : ''}`, {}, info.real ? 'MODEL' : 'PLACEHOLDER')),
        h('div.cstats', {},
          h('span', {}, h('b.num', {}, info.whp.toFixed(0)), ' whp'),
          h('span', {}, h('b.num', {}, info.et?.toFixed(2) ?? '-'), ' s est.'),
          h('span.best', {}, h('b.num', {}, best?.quarterS ? best.quarterS.toFixed(2) : '-'), ' s best')),
        h('button.linkbtn', { onclick: () => handlers.onCars() }, 'Change car'))),
    h('div.side.carbon.slide-r.upnext', {},
      h('div.label', {}, n ? (n.boss ? 'Boss race' : 'Up next') : 'Career complete'),
      n ? h('div', {},
        h('div.rname', {}, n.name),
        h('div.hint', {}, `${n.crew} crew · ${n.car}`),
        h('div.quote.mt', {}, `“${n.quote}”`)) : h('div.hint', {}, 'You beat every crew. Defend the crown in Quick Race.'),
      n ? h('div.versus', {},
        h('div', {}, h('small', {}, 'Them'), h('b.num', {}, n.their?.toFixed(2) ?? '-')),
        h('div.vs', {}, 'VS'),
        h('div', {}, h('small', {}, 'You'), h('b.num', { class: gap === null ? '' : gap < 0 ? 'better' : 'worse' }, info.et?.toFixed(2) ?? '-'))) : null,
      n && gap !== null ? h('div.hint.gaphint', {}, gap < 0
        ? `Your car is ${Math.abs(gap).toFixed(2)} s quicker on paper. Drive it clean.`
        : `They are ${gap.toFixed(2)} s quicker on paper. A good light helps; parts help more.`) : null,
      h('div.actions.stack.sticky', {},
        n ? h('button.btn.primary', { onclick: () => handlers.onRaceNext(n.racerId) }, h('span', { html: ICON.play }), `Race · ${money(n.prize)}`) : null,
        n && gap !== null && gap > 0.3 ? h('button.btn', { onclick: () => handlers.onGarage() }, h('span', { html: ICON.wrench }), 'Upgrade first') : null)),
  );
  return el;
}

/** 3D model credits (required by their licences): title, author, source, licence, and that we changed it. */
function credits(): HTMLElement {
  const cars = Object.values((modelsJson as { cars: Record<string, { credit?: string; creditUrl?: string; license?: string; licenseUrl?: string }> }).cars)
    .filter((c) => c.credit);
  const link = (href: string | undefined, text: string) => href ? h('a.credit-link', { href, target: '_blank', rel: 'noopener' }, text) : h('span', {}, text);
  return h('div.credits', {},
    h('div.label', {}, 'Credits'),
    ...cars.map((c) => h('div.hint', {}, link(c.creditUrl, c.credit!), c.license ? ' · ' : '', c.license ? link(c.licenseUrl, c.license) : null,
      '. Reduced and re-materialed for this game.')),
    h('div.hint', {}, 'Drag Diesel is a fan project. Car makes are trademarks of their owners; every person, crew, shop and sponsor in the game is fictional.'));
}

/** Settings sheet: a modal over the menu (Escape or the close button dismiss it). */
function openSettings(save: SaveData, handlers: MenuHandlers) {
  const s = save.settings;
  const seg = <T extends string>(values: T[], current: T, onPick: (v: T) => void, labels?: string[]) => {
    const wrap = h(values.length === 2 ? 'div.seg.two' : 'div.seg', { role: 'radiogroup' });
    const draw = (cur: T) => wrap.replaceChildren(...values.map((v, i) => h('button', {
      role: 'radio', 'aria-checked': String(v === cur), 'aria-pressed': String(v === cur), onclick: () => { onPick(v); draw(v); },
    }, labels?.[i] ?? v)));
    draw(current);
    return wrap;
  };
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none' }) as HTMLInputElement;
  fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) { close(); handlers.onImport(fileInput.files[0]); } });
  const row = (label: string, hint: string, control: HTMLElement) => h('div.srow2', {}, h('div', {}, h('div.slabel', {}, label), h('div.hint', {}, hint)), control);
  const closeBtn = h('button.icon-btn', { 'aria-label': 'Close settings', html: ICON.close, onclick: () => close() });
  const sheet = h('div.sheet.carbon', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' },
    h('div.sheethead', {}, h('h2', {}, 'Settings'), closeBtn),
    row('Shifting', 'Manual: you shift on the green mark. Auto: the gearbox does it.', seg<ShiftMode>(['manual', 'auto'], s.shiftMode, (v) => handlers.onSettings({ shiftMode: v }))),
    row('Graphics', 'Lower it if the frame rate drops. It also lowers itself after 3 slow seconds.', seg<Quality>(['low', 'medium', 'high'], s.quality, (v) => handlers.onSettings({ quality: v }))),
    row('Parts', 'Free is for testing builds: nothing costs cash.', seg(['normal', 'free'], s.freeParts ? 'free' : 'normal', (v) => handlers.onSettings({ freeParts: v === 'free' }), ['Cost cash', 'Free'])),
    row('Dev overlay', 'Frame rate, draw calls, triangles, memory.', seg(['off', 'on'], s.devOverlay ? 'on' : 'off', (v) => handlers.onSettings({ devOverlay: v === 'on' }))),
    row('Race tutorial', 'Shows the four steps before your next race.', h('button.btn', { onclick: () => { handlers.onTutorial(); close(); } }, 'Show again')),
    row('Save file', 'Home Screen apps keep their own storage. Export now and then.', h('div.seg.two', {},
      h('button', { onclick: () => handlers.onExport() }, 'Export'),
      h('button', { onclick: () => fileInput.click() }, 'Import'))),
    fileInput,
    save.runs > 0 && Date.now() - save.lastExportAt > 7 * 864e5 ? h('div.warnlist', {}, 'It has been a week since your last save export.') : null,
    credits(),
  );
  const scrim = h('div.scrim', { onclick: (e: Event) => { if (e.target === scrim) close(); } }, sheet);
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  function close() {
    window.removeEventListener('keydown', key);
    scrim.remove();
  }
  window.addEventListener('keydown', key);
  document.getElementById('ui')!.append(scrim);
  (sheet.querySelector('button[role=radio]') as HTMLElement | null)?.focus();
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
  onGarage(): void;
}

function slipTable(slip: Timeslip, compare?: Timeslip | null): HTMLElement {
  const row = (label: string, v: number | null, d: number | null | undefined, digits = 3, unit = '', lowerBetter = true) => {
    const delta = v !== null && d !== null && d !== undefined ? v - d : null;
    const cls = delta === null || Math.abs(delta) < 1e-4 ? '' : (delta < 0) === lowerBetter ? 'better' : 'worse';
    return h('tr', {}, h('td', {}, label), h('td', {}, h('span.count', { 'data-v': v ?? '', 'data-d': digits }, fmt(v, digits)), unit,
      delta !== null && Math.abs(delta) >= 1e-4 ? h(`span.delta${cls ? `.${cls}` : ''}`, {}, `${delta > 0 ? '+' : ''}${delta.toFixed(digits)}`) : null));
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

/** Timeslip numbers count up from zero (instant with reduced motion). */
function countUp(root: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const els = [...root.querySelectorAll<HTMLElement>('.count')].filter((e) => e.dataset.v);
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / 700);
    const e = 1 - Math.pow(1 - k, 3);
    for (const el of els) el.textContent = (Number(el.dataset.v) * e).toFixed(Number(el.dataset.d));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function slipScreen(v: SlipView): HTMLElement {
  const youRed = v.you.slip.redLight;
  const total = v.payout.reduce((a, p) => a + p.amount, 0);
  const why = v.why.length ? h('div.why', { html: v.why.join(' ') }) : null;
  const payout = h('div.payout', {},
    v.payout.length ? h('div', {}, h('b', {}, `+${v.money(total)}`), ' ', v.payout.map((p) => `${p.label} ${v.money(p.amount)}`).join(' · ')) : null,
    ...v.notes.map((n) => h('div.better', {}, n)),
    ...v.wear.map((w) => h('div.worse', {}, w.after <= 0 ? `${w.name} broke. Repair it in the garage (Repair tab).` : `${w.name} wore to ${Math.round(w.after * 100)}% health: it is running past its limit.`)));
  const you = h('div', {},
    h('div.who', {}, `${v.you.name}`, h('span.tag', {}, v.you.car), v.newBest ? h('span.tag.real', {}, 'NEW BEST') : null),
    youRed ? h('div.redlight', {}, 'RED LIGHT') : null,
    slipTable(v.you.slip, v.best && !v.newBest ? v.best : null),
    v.best && !v.newBest ? h('div.hint', {}, 'Small numbers compare with your best run in this car.') : null);
  // Solo runs: the verdict and the payout take the second column instead of leaving it empty.
  const second = v.rival
    ? h('div', {},
      h('div.who', {}, v.rival.name, h('span.tag', {}, v.rival.car)),
      v.rival.slip.redLight ? h('div.redlight', {}, 'RED LIGHT') : null,
      slipTable(v.rival.slip),
      h('div.label.mt', {}, 'Their build'),
      h('div.hint', {}, v.rival.build.length ? v.rival.build.join(' · ') : 'Bone stock'),
      h('div.quote.mt', {}, `“${v.rival.quote}”`))
    : h('div.solo', {}, why, payout);
  const el = h('div.slip-wrap', {},
    h('div.slip.carbon', { role: 'dialog', 'aria-label': 'Timeslip' },
      h(`h2${v.won === true ? '.win' : v.won === false ? '.lose' : ''}`, {}, v.title),
      you,
      second,
      v.rival ? why : null,
      h('div.row', {},
        v.rival ? payout : h('div.payout'),
        h('button.btn', { onclick: v.onMenu }, 'Menu'),
        h('button.btn', { onclick: v.onGarage }, h('span', { html: ICON.wrench }), 'Garage'),
        h('button.btn.primary', { onclick: v.onAgain }, v.rival ? 'Rematch' : 'Run again')),
    ),
  );
  countUp(el);
  return el;
}
