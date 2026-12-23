import { bossOpen, CAREER, carUnlocked, crewOpen, type CareerProgress, type CrewDef, type RacerDef } from '../sim/career';
import type { CarSpec } from '../sim/types';
import { h, ICON } from './dom';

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

/** Car lot: owned cars to drive, unlocked cars to buy, locked cars and which boss opens them. */
export function carsScreen(v: CarsView): HTMLElement {
  let pick = v.current;
  const top = h('header.topbar');
  const panel = h('section.panel.carbon', { 'aria-label': 'Cars' });
  const el = h('div.screen.cars', {}, top, h('div.stage'), panel);
  const crewName = (id: string | null) => CAREER.crews.find((c) => c.id === id)?.name ?? '';
  const render = (msg = '') => {
    top.replaceChildren(
      h('button.icon-btn', { 'aria-label': 'Back to menu', html: ICON.back, onclick: v.onBack }),
      h('div.ttl', {}, h('div.tname', {}, 'Cars'), h('div.tsub', {}, 'Tap a car to look at it')),
      h('div.chip.cash.num', { 'aria-label': 'Cash' }, v.free ? 'FREE' : v.money(v.cash)));
    // Cars as a sideways strip of chips; the picked car's sheet scrolls below.
    const strip = h('div.chips.carchips', { role: 'tablist', 'aria-label': 'Cars' }, ...v.cars.map((c) => {
      const owned = v.owned.includes(c.id);
      const unlocked = carUnlocked(v.progress, c.id);
      return h('button', {
        role: 'tab', 'aria-selected': String(c.id === pick), 'aria-pressed': String(c.id === pick),
        onclick: () => { pick = c.id; v.onPreview(c.id); render(); },
      }, !owned && !unlocked ? h('span', { html: ICON.lock }) : null, c.name.replace(/\s*\(.*\)$/, ''), h('span.cnt', {}, (c.name.match(/\((.*)\)/)?.[1] ?? '')));
    }));
    const c = v.cars.find((x) => x.id === pick)!;
    const owned = v.owned.includes(c.id);
    const def = CAREER.cars[c.id];
    const unlocked = carUnlocked(v.progress, c.id);
    const body = h('div.pbody', {}, ...[
      h('div.label', {}, c.role),
      h('div.rname', {}, c.name, h(`span.tag${v.realModels.has(c.id) ? '.real' : ''}`, {}, v.realModels.has(c.id) ? 'MODEL' : 'PLACEHOLDER')),
      h('div.hint', {}, c.id === v.current ? 'You are driving this car.' : owned ? 'In your garage.' : unlocked ? `For sale: ${v.money(def?.price ?? 0)}` : `Beat the ${crewName(def?.unlockedBy ?? null)} boss to unlock it.`),
      h('dl.spec', {},
        h('dt', {}, 'Engine'), h('dd', {}, `${c.engine.code}, ${(c.engine.displacementCc / 1000).toFixed(1)} L ${c.engine.layout}`),
        h('dt', {}, 'Stock'), h('dd', {}, `${Math.round(c.engine.powerKw * 1.341)} hp · ${c.engine.torqueNm} Nm`),
        h('dt', {}, 'Gearbox'), h('dd', {}, `${c.gearbox.ratios.length}-speed ${c.gearbox.type}`),
        h('dt', {}, 'Drive'), h('dd', {}, c.drivetrain.replace('_', ' ')),
        h('dt', {}, 'Weight'), h('dd', {}, `${c.massKg} kg`)),
      h('div.hint', {}, c.notes),
      !v.realModels.has(c.id) ? h('div.warnlist', {}, 'No 3D model yet: this car races as a gray PLACEHOLDER box. The physics are real.') : null,
      msg ? h('div.warnlist', {}, msg) : null,
      h('div.actions.sticky', {},
        c.id === v.current ? h('button.btn', { disabled: true }, 'Driving')
          : owned ? h('button.btn.primary', { onclick: () => v.onDrive(c.id) }, 'Drive this car')
            : unlocked ? h('button.btn.primary', { onclick: () => { const err = v.onBuy(c.id); if (err) render(err); else render(); } }, `Buy ${v.money(def?.price ?? 0)}`)
              : h('button.btn', { disabled: true }, `Locked: beat the ${crewName(def?.unlockedBy ?? null)} boss`)),
    ].filter((x): x is HTMLElement => !!x));
    panel.replaceChildren(strip, body);
    (strip.querySelector('[aria-selected="true"]') as HTMLElement | null)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  render();
  return el;
}
