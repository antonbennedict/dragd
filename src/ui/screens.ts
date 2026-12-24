import { CAREER } from '../sim/career';
import type { CarSpec } from '../sim/types';
import type { Timeslip } from '../sim/timing';
import type { EngineSound, Quality, SaveData, ShiftMode } from '../game/save';
import { fmt, h, ICON, ledCash, ledDash } from './dom';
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
  /** The player picked their own engine recording (kept on this device only). */
  onRecording(file: File): void;
}

export interface MenuInfo {
  car: CarSpec;
  real: boolean;
  whp: number;
  et: number | null;
  sixty: number | null;
  trap: number | null;
  daily: { text: string; reward: number; done: boolean };
  recording: { name: string | null; error: string | null };
  /** The next career race, or null when the career is complete. */
  next: { racerId: string; name: string; crew: string; car: string; quote: string; their: number | null; prize: number; boss: boolean } | null;
}

/**
 * Home: the shop, your car side-on on the turntable, and the menu as big type down the left.
 * Top bar: settings, career progress, cash. Bottom right: your car's numbers on a backlit dash.
 */
export function menuScreen(save: SaveData, info: MenuInfo, handlers: MenuHandlers): HTMLElement {
  const s = save.settings;
  const best = save.best[info.car.id];
  const n = info.next;
  let idx = 0;
  const item = (label: string, sub: string | null, onclick: () => void, cls = '', disabled = false) => {
    idx++;
    return h(`button.mitem${cls}`, { onclick, disabled },
      h('span.mnum', { 'aria-hidden': 'true' }, String(idx).padStart(2, '0')),
      h('span.mtext', {}, h('span.mlabel', {}, label), sub ? h('span.msub', {}, sub) : null));
  };
  // Career progress for the top bar: the first crew whose boss is still standing.
  const p = save.career;
  const crew = CAREER.crews.find((c) => !p.bosses.includes(c.id)) ?? null;
  const beaten = crew ? [...crew.racers, crew.boss].filter((r) => (p.wins[r.id] ?? 0) > 0).length : 5;
  const top = h('header.hbar.homebar', {},
    h('button.icon-btn', { 'aria-label': 'Settings', html: ICON.gear, onclick: () => openSettings(save, handlers, info) }),
    h('div.wordmark', {}, h('div.wm1', { html: 'DRAG <span>DIESEL</span>' }), h('div.wm2', {}, 'Night strip drag racing')),
    h('div.hspacer'),
    h('button.navpill', { onclick: () => handlers.onCareer(), 'aria-label': crew ? `Career: ${crew.name} crew, ${beaten} of 5 beaten` : 'Career complete' },
      h('span.npi', { html: ICON.trophy }),
      h('span.npt', {}, h('b', {}, crew ? crew.name : 'Champion'), h('span.npbar', {}, h('i', { style: `width:${(beaten / 5) * 100}%` }))),
      h('span.npn.num', {}, crew ? `${beaten}/5` : 'ALL')),
    h('button.navpill', { onclick: () => handlers.onDaily(), disabled: info.daily.done, 'aria-label': `Daily challenge: ${info.daily.text}` },
      h('span.npi', { html: info.daily.done ? ICON.check : ICON.calendar }),
      h('span.npt', {}, h('b', {}, 'Daily'), h('small', {}, info.daily.done ? 'Done today' : money(info.daily.reward)))),
    ledCash(s.freeParts ? 'FREE' : money(save.cash).replace('₱', '')));
  const menu = h('nav.mainmenu', { 'aria-label': 'Main menu' },
    n ? item('Race', `${n.boss ? 'Boss · ' : ''}${n.name} · ${money(n.prize)}`, () => handlers.onRaceNext(n.racerId), '.hero') : item('Race', 'Career complete: any rival', () => handlers.onQuick(), '.hero'),
    item('Career', n ? `${n.crew} crew` : 'All crews beaten', () => handlers.onCareer()),
    item('Quick race', 'Any rival, no prize', () => handlers.onQuick()),
    item('Test and tune', 'Solo timeslips', () => handlers.onTest()),
    h('div.msep'),
    item('My garage', 'Parts · ECU · dyno · looks', () => handlers.onGarage()),
    item('Showroom', 'Buy and switch cars', () => handlers.onCars()));
  const fmt2 = (v: number | null, d: number) => (v === null ? '-' : v.toFixed(d));
  const car = h('div.carplate', {},
    h('div.cpname', {}, h('span', {}, info.car.name), h(`span.tag${info.real ? '.real' : ''}`, {}, info.real ? 'MODEL' : 'PLACEHOLDER')),
    ledDash([
      { v: info.whp.toFixed(0), unit: 'hp', label: 'Wheel' },
      { v: fmt2(info.sixty, 2), unit: 's', label: '60 ft' },
      { v: fmt2(info.et, 2), unit: 's', label: '1/4 est.' },
      { v: best?.quarterS ? best.quarterS.toFixed(2) : '-', unit: 's', label: 'Best' },
    ]));
  return h('div.studio.home2', {}, top, menu, h('div.stage'), car);
}

/** 3D model credits (required by their licences): title, author, source, licence, and that we changed it. */
function credits(): HTMLElement {
  const cars = Object.values((modelsJson as { cars: Record<string, { credit?: string; creditUrl?: string; license?: string; licenseUrl?: string }> }).cars)
    .filter((c) => c.credit);
  const link = (href: string | undefined, text: string) => href ? h('a.credit-link', { href, target: '_blank', rel: 'noopener' }, text) : h('span', {}, text);
  return h('div.credits', {},
    h('div.label', {}, 'Credits'),
    ...cars.map((c) => h('div.hint', {}, link(c.creditUrl, c.credit!), c.license ? ' Â· ' : '', c.license ? link(c.licenseUrl, c.license) : null,
      '. Reduced and re-materialed for this game.')),
    h('div.hint', {}, 'Drag Diesel is a fan project. Car makes are trademarks of their owners; every person, crew, shop and sponsor in the game is fictional.'));
}

/** Settings sheet: a modal over the menu (Escape or the close button dismiss it). */
function openSettings(save: SaveData, handlers: MenuHandlers, info: MenuInfo) {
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
  const recInput = h('input', { type: 'file', accept: 'audio/*,video/*,.mp4,.m4a,.mp3,.wav,.mov', style: 'display:none' }) as HTMLInputElement;
  recInput.addEventListener('change', () => { if (recInput.files?.[0]) { close(); handlers.onRecording(recInput.files[0]); } });
  fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) { close(); handlers.onImport(fileInput.files[0]); } });
  const row = (label: string, hint: string, control: HTMLElement) => h('div.srow2', {}, h('div', {}, h('div.slabel', {}, label), h('div.hint', {}, hint)), control);
  const closeBtn = h('button.icon-btn', { 'aria-label': 'Close settings', html: ICON.close, onclick: () => close() });
  const sheet = h('div.sheet.carbon', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' },
    h('div.sheethead', {}, h('h2', {}, 'Settings'), closeBtn),
    row('Engine sound', 'Drag turbo: loud rising turbo whistle, boost rush, open pipe. Stock: factory voice. Your recording: a clip of a real car you load from this phone, played in races pitched to your revs.',
      seg(['drag', 'stock', 'recording'], s.engineSound, (v) => {
        if (v === 'recording' && !info.recording.name) recInput.click();
        else handlers.onSettings({ engineSound: v as EngineSound });
      }, ['Drag turbo', 'Stock', 'Recording'])),
    row('Your recording', info.recording.error ?? (info.recording.name
      ? `Loaded: ${info.recording.name}. It stays on this phone only and is never uploaded.`
      : 'A video or audio file of a car revving and launching (staging, boost build, launch). It stays on this phone only.'),
      h('button.btn', { onclick: () => recInput.click() }, info.recording.name ? 'Replace file' : 'Load file')),
    recInput,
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
