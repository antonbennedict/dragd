import { toView } from '../platform/web/view';
import { bossOpen, CAREER, carUnlocked, crewOpen, type CareerProgress, type CrewDef, type RacerDef } from '../sim/career';
import type { CarSpec } from '../sim/types';
import { h, ICON, ledCash, ledDash, plate } from './dom';

export interface CareerView {
  progress: CareerProgress;
  /** Quick race: any racer from crews you have reached, no prize money. */
  quick: boolean;
  cars: CarSpec[];
  money(n: number): string;
  /** First-win and rematch prize for a racer (career only). */
  prize(crew: CrewDef, racer: RacerDef, boss: boolean): number;
  /** Rival's estimated clean run, and yours, in seconds. */
  dialIn(r: RacerDef): number | null;
  yourEt: number | null;
  onRace(racerId: string): void;
  onBack(): void;
}

/** Career ladder (or Quick Race picker): crews on the left, racers and the selected matchup on the right. */
export function careerScreen(v: CareerView): HTMLElement {
  const p = v.progress;
  let crewIdx = Math.max(0, CAREER.crews.findIndex((_, i) => crewOpen(p, i) && !p.bosses.includes(CAREER.crews[i]!.id)));
  if (crewIdx < 0) crewIdx = CAREER.crews.length - 1;
  let pick: string | null = null;
  // Same frame as the garage: top bar, the car, one panel. Crews are chips; racers and the matchup scroll.
  const top = h('header.topbar', {},
    h('button.icon-btn', { 'aria-label': 'Back to menu', html: ICON.back, onclick: v.onBack }),
    h('div.ttl', {}, h('div.tname', {}, v.quick ? 'Quick race' : 'Career'), h('div.tsub', {}, v.quick ? 'No prize money · parts still wear' : 'Beat four racers, then the boss')));
  const panel = h('section.panel.carbon', { 'aria-label': v.quick ? 'Quick race' : 'Career' });
  const el = h('div.screen.career', {}, top, h('div.stage'), panel);
  const carName = (id: string) => v.cars.find((c) => c.id === id)?.name ?? id;

  const render = () => {
    const crew = CAREER.crews[crewIdx]!;
    const list = [...crew.racers.map((r) => ({ r, boss: false })), { r: crew.boss, boss: true }];
    const firstOpen = list.find(({ r, boss }) => (boss ? bossOpen(p, crew) : true) && !(p.wins[r.id] ?? 0));
    pick ??= (firstOpen ?? list[0]!).r.id;
    const chips = h('div.chips', { role: 'tablist', 'aria-label': 'Crews' }, ...CAREER.crews.map((c, i) => {
      const open = crewOpen(p, i);
      const beaten = [...c.racers, c.boss].filter((r) => (p.wins[r.id] ?? 0) > 0).length;
      return h('button', {
        role: 'tab', 'aria-selected': String(i === crewIdx), 'aria-pressed': String(i === crewIdx), disabled: !open,
        'aria-label': open ? `${c.name}, ${beaten} of 5 beaten` : `${c.name}, locked`,
        onclick: () => { crewIdx = i; pick = null; render(); },
      }, open ? h('span', { html: p.bosses.includes(c.id) ? ICON.check : '' }) : h('span', { html: ICON.lock }), c.name, h('span.cnt', {}, open ? `${beaten}/5` : ''));
    }));
    const sel = list.find((x) => x.r.id === pick) ?? list[0]!;
    const selOpen = sel.boss ? bossOpen(p, crew) || v.quick && p.bosses.includes(crew.id) : true;
    const wins = p.wins[sel.r.id] ?? 0;
    const dial = v.dialIn(sel.r);
    const body = h('div.pbody', {},
      h('div.hint', {}, crew.blurb),
      h('div.list', {}, ...list.map(({ r, boss }) => {
        const open = boss ? bossOpen(p, crew) || (v.quick && p.bosses.includes(crew.id)) : true;
        const w = p.wins[r.id] ?? 0;
        return h('button.card.racer', {
          'aria-pressed': String(r.id === sel.r.id), disabled: !open,
          onclick: () => { pick = r.id; render(); },
        },
        h('span.t', {}, r.name, boss ? h('span.tag.hot', {}, 'BOSS') : null),
        h('span.s', {}, !open ? 'Beat all four first' : w ? `Beaten ${w > 1 ? `×${w}` : ''}` : carName(r.car)));
      })),
      h('div.matchup', {},
        h('div.quote', {}, `“${sel.r.lines.before}”`),
        h('dl.spec', {},
          h('dt', {}, 'Their car'), h('dd', {}, carName(sel.r.car)),
          h('dt', {}, 'Runs about'), h('dd', {}, dial !== null ? `${dial.toFixed(2)} s` : '-'),
          h('dt', {}, 'Your car runs about'), h('dd', { class: v.yourEt !== null && dial !== null ? (v.yourEt < dial ? 'better' : 'worse') : '' }, v.yourEt !== null ? `${v.yourEt.toFixed(2)} s` : '-'),
          !v.quick ? h('dt', {}, wins ? 'Rematch prize' : 'Prize') : null,
          !v.quick ? h('dd', {}, v.money(v.prize(crew, sel.r, sel.boss))) : null),
        sel.boss && sel.r.unlockText && !p.bosses.includes(crew.id) ? h('div.hint', {}, `Win to unlock: ${sel.r.unlockText}`) : null,
        h('div.hint', {}, 'Their time is a clean run; how they drive on the night is up to them. Your reaction counts too.')),
      h('div.actions.sticky', {}, h('button.btn.primary', { disabled: !selOpen, onclick: () => v.onRace(sel.r.id) }, selOpen ? `Race ${sel.r.name.split(' ')[0]}` : 'Locked')),
    );
    const keep = panel.querySelector('.pbody')?.scrollTop ?? 0;
    panel.replaceChildren(chips, body);
    body.scrollTop = keep;
  };
  render();
  return el;
}

export interface CarsView {
  cars: CarSpec[];
  owned: string[];
  progress: CareerProgress;
  current: string;
  realModels: Set<string>;
  cash: number;
  free: boolean;
  money(n: number): string;
  onPreview(id: string): void;
  onBuy(id: string): string | null;
  onDrive(id: string): void;
  onBack(): void;
}

/**
 * Showroom: one car at a time, side-on on the turntable. Arrows step through the list; tabs filter it.
 * The backlit dash shows the stock numbers; Car data opens the full sheet; the main plate buys or drives.
 */
export function carsScreen(v: CarsView): HTMLElement {
  type Filter = 'all' | 'owned' | 'sale' | 'locked';
  const state = (id: string) => (v.owned.includes(id) ? 'owned' : carUnlocked(v.progress, id) ? 'sale' : 'locked');
  let filter: Filter = 'all';
  let pick = v.current;
  let msg = '';
  const crewName = (id: string | null) => CAREER.crews.find((c) => c.id === id)?.name ?? '';
  const el = h('div.studio.showroom');
  const listNow = () => v.cars.filter((c) => filter === 'all' || state(c.id) === filter);
  const go = (id: string) => { pick = id; msg = ''; v.onPreview(id); render(); };
  const step = (d: number) => {
    const list = listNow();
    if (!list.length) return;
    const i = Math.max(0, list.findIndex((c) => c.id === pick));
    go(list[(i + d + list.length) % list.length]!.id);
  };
  // Swipe on the car to step too.
  let sx: number | null = null;

  const render = () => {
    const list = listNow();
    if (!list.some((c) => c.id === pick) && list[0]) { pick = list[0].id; v.onPreview(pick); }
    const c = v.cars.find((x) => x.id === pick)!;
    const st = state(c.id);
    const def = CAREER.cars[c.id];
    const price = def?.price ?? 0;
    const idx = list.findIndex((x) => x.id === c.id);
    const count = (f: Filter) => v.cars.filter((x) => f === 'all' || state(x.id) === f).length;
    const tabs = h('nav.ftabs.tabsrow', { role: 'tablist', 'aria-label': 'Filter cars' }, ...(['all', 'owned', 'sale', 'locked'] as Filter[]).map((f) =>
      h('button', { role: 'tab', 'aria-selected': String(f === filter), onclick: () => { filter = f; render(); } },
        ({ all: 'All', owned: 'Owned', sale: 'For sale', locked: 'Locked' })[f], h('span.cnt', {}, String(count(f))))));
    const top = h('header.hbar', {},
      plate(h('span', { html: ICON.back + 'Home' }), v.onBack, '.back'),
      h('div.hspacer'),
      ledCash(v.free ? 'FREE' : v.money(v.cash).replace('₱', '')));
    const stage = h('div.stage.swipe', {},
      h('button.arrow.left', { 'aria-label': 'Previous car', onclick: () => step(-1), html: ICON.back }),
      h('button.arrow.right', { 'aria-label': 'Next car', onclick: () => step(1), html: ICON.back }));
    stage.addEventListener('pointerdown', (e) => { sx = toView(e.clientX, e.clientY).x; });
    stage.addEventListener('pointerup', (e) => { const x = toView(e.clientX, e.clientY).x; if (sx !== null && Math.abs(x - sx) > 50) step(x < sx ? 1 : -1); sx = null; });
    const title = h('div.srtitle', {},
      h('div.label', {}, `${c.role} · ${idx + 1} of ${list.length}`),
      h('div.srname', {}, c.name),
      !v.realModels.has(c.id) ? h('div.hint', {}, 'No 3D model yet: shown as a gray placeholder. The physics are real.') : null);
    const dash = ledDash([
      { v: String(Math.round(c.engine.powerKw * 1.341)), unit: 'hp', label: 'Power' },
      { v: String(c.engine.torqueNm), unit: 'Nm', label: 'Torque' },
      { v: String(c.massKg), unit: 'kg', label: 'Weight' },
      { v: c.drivetrain.replace('_', ' ').toUpperCase(), label: 'Drive' },
    ], '.big');
    const short = st === 'sale' && !v.free && v.cash < price ? price - v.cash : 0;
    const main = c.id === v.current ? plate('Driving', () => undefined, '.ghost', { disabled: true })
      : st === 'owned' ? plate('Drive this car', () => v.onDrive(c.id), '.primary')
        : st === 'sale' ? plate(`Buy ${v.money(price)}`, () => { const err = v.onBuy(c.id); msg = err ?? ''; render(); }, '.primary', { disabled: short > 0 })
          : plate(`Beat the ${crewName(def?.unlockedBy ?? null)} boss`, () => undefined, '.ghost', { disabled: true });
    const foot = h('div.srfoot', {},
      plate('Car data', () => openCarData(c, v), ''),
      dash,
      h('div.srbuy', {}, short > 0 ? h('div.short', {}, `${v.money(short)} short`) : msg ? h('div.short', {}, msg) : null, main));
    el.replaceChildren(top, tabs, stage, title, foot);
  };
  render();
  return el;
}

/** The full spec sheet, as a modal over the showroom. */
function openCarData(c: CarSpec, v: CarsView) {
  const close = () => scrim.remove();
  const sheet = h('div.sheet.carbon', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${c.name} data` },
    h('div.sheethead', {}, h('h2', {}, c.name), h('button.icon-btn', { 'aria-label': 'Close', html: ICON.close, onclick: close })),
    h('dl.spec', {},
      h('dt', {}, 'Engine'), h('dd', {}, `${c.engine.code}, ${(c.engine.displacementCc / 1000).toFixed(1)} L ${c.engine.layout}`),
      h('dt', {}, 'Stock'), h('dd', {}, `${Math.round(c.engine.powerKw * 1.341)} hp · ${c.engine.torqueNm} Nm`),
      h('dt', {}, 'Gearbox'), h('dd', {}, `${c.gearbox.ratios.length}-speed ${c.gearbox.type}`),
      h('dt', {}, 'Drive'), h('dd', {}, c.drivetrain.replace('_', ' ')),
      h('dt', {}, 'Weight'), h('dd', {}, `${c.massKg} kg`)),
    h('div.hint', {}, c.notes),
    v.realModels.has(c.id) ? null : h('div.warnlist', {}, 'No 3D model yet: this car races as a gray placeholder box.'));
  const scrim = h('div.scrim', { onclick: (e: Event) => { if (e.target === scrim) close(); } }, sheet);
  document.getElementById('ui')!.append(scrim);
}
