import { toView } from '../platform/web/view';
import looksJson from '../../data/looks.json';
import { DYNO_PULL_S, type BuildStats, type GarageController } from '../game/garage';
import type { ExhaustExit, LightColor, Livery, WrapStyle } from '../render/livery';
import type { PaintSpec } from '../render/materials';
import type { GarageFocus } from '../render/scene';
import { missingRequirements, PARTS, type ProKey } from '../sim/build';
import type { DynoResult } from '../sim/dyno';
import { kwToHp } from '../sim/dyno';
import type { ComponentId, StressItem } from '../sim/stress';
import { PHYSICS } from '../sim/data';
import { drawDyno } from './dyno-chart';
import { h, ICON, ledCash, ledDash, plate } from './dom';

type Tab = 'parts' | 'ecu' | 'dyno' | 'look' | 'service';
/** Which model capability (data/models.json 'supports') shows each visual part. */
const VISUAL_SUPPORT: Record<string, string> = { lower30: 'ride', coilovers: 'ride', n2oTwin: 'n2o', tip3: 'tips', tip4: 'tips', stripSteps: 'strip', stripFull: 'strip' };
const TABS: { id: Tab; name: string }[] = [
  { id: 'parts', name: 'Parts' },
  { id: 'ecu', name: 'ECU' },
  { id: 'dyno', name: 'Dyno' },
  { id: 'look', name: 'Look' },
  { id: 'service', name: 'Repair' },
];

type LookSection = 'paint' | 'twoTone' | 'wrap' | 'decals' | 'wheels' | 'stance' | 'glass' | 'exhaust';
const LOOK_SECTIONS: { id: LookSection; name: string; focus: GarageFocus; needs: string[] }[] = [
  { id: 'paint', name: 'Paint', focus: 'overview', needs: ['paint'] },
  { id: 'twoTone', name: 'Two-tone', focus: 'side', needs: ['twoTone'] },
  { id: 'wrap', name: 'Wrap', focus: 'top', needs: ['wrap'] },
  { id: 'decals', name: 'Decals and number', focus: 'side', needs: ['sponsors', 'number'] },
  { id: 'wheels', name: 'Wheels', focus: 'wheel', needs: ['rimColor'] },
  { id: 'stance', name: 'Ride height and camber', focus: 'side', needs: ['ride', 'camber'] },
  { id: 'glass', name: 'Tint and lights', focus: 'front', needs: ['tint', 'lightColor'] },
  { id: 'exhaust', name: 'Exhaust exit', focus: 'side', needs: ['exhaustSide', 'exhaustStack'] },
];

const COMPONENTS: ComponentId[] = ['turbo', 'injectors', 'headGasket', 'engine', 'driveline', 'transmission'];
const LEVEL_TEXT = { ok: 'OK', warn: 'Close', danger: 'Over' } as const;

const sign = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`;

/** The garage: parts, ECU, dyno, looks and service around the car. The car stays the hero in the middle. */
export function garageScreen(g: GarageController, onBack: () => void, onTest: () => void): { el: HTMLElement; update(dt: number): void; dispose(): void } {
  let tab: Tab = 'parts';
  let group = PARTS.groups[0]!.id;
  let cat = g.categories().find((c) => c.group === group)!.id;
  let pickLevel = g.level(cat);
  let mapIdx = g.cs.build.activeMap;
  let lookSec: LookSection = 'paint';
  let draft: Livery = structuredClone(g.cs.livery);
  let comp: ComponentId = 'turbo';
  let toast = '';
  let toastTimer = 0;
  let dynoNitrous = false;
  let pullT = -1;
  let after: DynoResult | null = null;
  let before: DynoResult | null = g.lastPull;
  let proTimer = 0;
  const supports = g.visual.supports;

  // One panel (bottom in portrait, right in landscape) so the car keeps most of the screen.
  // Each tab opens on its list; tapping an item drills into its detail, with a back row to return.
  let view: 'list' | 'detail' = 'list';
  // Sideways: list on the left, the car in the middle, the detail drawer on the right when something is picked.
  // Upright: the car on top and one bottom panel showing the list or the detail.
  const listPane = h('aside.glist.carbon', { 'aria-label': 'List' });
  const detailPane = h('aside.gdetail.carbon', { 'aria-label': 'Detail' });
  const statbar = h('div.gstats', { 'aria-label': 'Current build' });
  const rev = h('button.plate.rev', { 'aria-label': 'Hold to rev the engine' }, h('span.pl', {}, 'Hold to rev'));
  {
    const press = (on: boolean) => (e: Event) => { e.preventDefault(); g.rev(on); rev.classList.toggle('held', on); };
    rev.addEventListener('pointerdown', press(true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) rev.addEventListener(ev, press(false));
  }
  const orbit = h('div.stage.orbit', { 'aria-label': 'Drag to turn the car, pinch to zoom' }, h('span.orbithint', {}, 'Drag to turn · pinch to zoom'));
  const toastEl = h('div.toast', { role: 'status', 'aria-live': 'polite' });
  const top = h('header.hbar');
  const tabsRow = h('nav.ftabs.tabsrow', { role: 'tablist', 'aria-label': 'Garage sections' });
  const foot = h('footer.gfoot', {}, rev, statbar, plate(h('span', {}, 'Test run', h('span', { html: ICON.play })), () => { g.previewLivery(g.cs.livery); onTest(); }, '.primary.testrun'));
  const el = h('div.studio.garage2', {}, top, tabsRow, listPane, orbit, detailPane, foot, toastEl);

  // ---------- orbit / pinch ----------
  const pts = new Map<number, { x: number; y: number }>();
  let pinch0 = 0;
  orbit.addEventListener('pointerdown', (e) => {
    orbit.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, toView(e.clientX, e.clientY));
    if (pts.size === 2) pinch0 = spread();
  });
  orbit.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const v = toView(e.clientX, e.clientY);
    if (pts.size === 1) g.orbit(v.x - p.x, v.y - p.y);
    p.x = v.x;
    p.y = v.y;
    if (pts.size === 2) {
      const s = spread();
      if (pinch0 > 0) g.zoom(s / pinch0);
      pinch0 = s;
    }
  });
  const up = (e: PointerEvent) => { pts.delete(e.pointerId); pinch0 = 0; };
  orbit.addEventListener('pointerup', up);
  orbit.addEventListener('pointercancel', up);
  orbit.addEventListener('wheel', (e) => g.zoom(e.deltaY < 0 ? 1.08 : 1 / 1.08), { passive: true });
  function spread() {
    const [a, b] = [...pts.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  const say = (msg: string | null) => {
    if (!msg) return;
    toast = msg;
    toastTimer = 3.2;
    toastEl.textContent = toast;
    toastEl.classList.add('show');
  };

  // ---------- shared bits ----------
  const header = () => [
    plate(h('span', { html: ICON.back + 'Home' }), () => { g.previewLivery(g.cs.livery); onBack(); }, '.back', { 'aria-label': 'Back to menu' }),
    h('div.hspacer'),
    ledCash(g.free ? 'FREE' : g.money(g.cash).replace('₱', '')),
  ];


  function stressList(items: StressItem[], compact = false) {
    return h('div.stress', {}, ...items.map((s) => h(`div.srow.${s.level}`, {},
      h('span.sname', {}, PARTS.damage.components[s.id].name),
      h('span.sbar', {}, h('i', { style: `width:${Math.min(100, s.ratio * 100).toFixed(0)}%` })),
      h('span.slevel', {}, `${LEVEL_TEXT[s.level]} ${Math.round(s.ratio * 100)}%`),
      !compact && s.level !== 'ok' ? h('div.sreason', {}, s.reason) : null)));
  }

  function compare(a: BuildStats, b: BuildStats) {
    const row = (label: string, va: number | null, vb: number | null, unit: string, digits: number, lowerBetter = false) => {
      const d = va !== null && vb !== null ? vb - va : null;
      const cls = d === null || Math.abs(d) < Math.pow(10, -digits) / 2 ? '' : (d < 0) === lowerBetter ? 'better' : 'worse';
      return h('tr', {}, h('td', {}, label), h('td.num', {}, va === null ? '-' : va.toFixed(digits)), h('td.arrow', {}, '→'),
        h('td.num', {}, vb === null ? '-' : `${vb.toFixed(digits)}${unit}`), h(`td.num.${cls || 'same'}`, {}, d === null || !cls ? '' : sign(d, digits)));
    };
    const worse = b.stress.filter((s) => s.level !== 'ok' && s.ratio > (a.stress.find((x) => x.id === s.id)?.ratio ?? 0) + 0.005);
    return h('div.compare', {},
      h('table', {},
        row('Power', a.whp, b.whp, ' whp', 0),
        b.n2oWhp !== null || a.n2oWhp !== null ? row('With nitrous', a.n2oWhp, b.n2oWhp, ' whp', 0) : null,
        row('Torque', a.wNm, b.wNm, ' Nm', 0),
        row('Weight', a.kg, b.kg, ' kg', 0, true),
        row('Est. 1/4 mile', a.et, b.et, ' s', 2, true)),
      worse.length ? h('div.warnlist', {}, ...worse.map((s) => h('div', {}, `${PARTS.damage.components[s.id].name}: ${LEVEL_TEXT[s.level].toLowerCase()} to its limit (${Math.round(s.ratio * 100)}%).`))) : null,
      b.compiled.notes.length ? h('div.hint', {}, b.compiled.notes.join(' ')) : null);
  }

  // ---------- PARTS ----------
  function partsLeft() {
    const cats = g.categories();
    const groups = PARTS.groups.filter((gr) => cats.some((c) => c.group === gr.id));
    return [
      h('div.chips', {}, ...groups.map((gr) => h('button', {
        'aria-pressed': String(gr.id === group),
        onclick: () => { group = gr.id; cat = cats.find((c) => c.group === group)!.id; pickLevel = g.level(cat); focusCat(); render(); },
      }, gr.name))),
      h('div.list', {}, ...cats.filter((c) => c.group === group).map((c) => {
        const lvl = g.level(c.id);
        return h('button.card', {
          'aria-pressed': String(c.id === cat),
          onclick: () => { cat = c.id; pickLevel = g.level(cat); focusCat(); render(); },
        },
        h('span.t', {}, c.name),
        h('span.s', {}, c.levels[lvl]!.name),
        h('span.pips', { 'aria-label': `Level ${lvl} of ${c.levels.length - 1}` }, ...c.levels.slice(1).map((_, i) => h(`i${i < lvl ? '.on' : ''}`))));
      })),
    ];
  }

  function focusCat() {
    const c = PARTS.categories.find((x) => x.id === cat);
    if (c) g.focus(c.focus === 'side' ? 'side' : c.focus);
  }

  function partsRight() {
    const c = PARTS.categories.find((x) => x.id === cat)!;
    const fitted = g.level(cat);
    const L = c.levels[pickLevel]!;
    const now = g.stats();
    const next = pickLevel === fitted ? now : g.stats(g.withPart(cat, pickLevel));
    const owned = g.owns(cat, pickLevel);
    const miss = g.missing(cat, pickLevel);
    const locked = !owned && g.locked(pickLevel);
    const action = pickLevel === fitted ? null
      : locked ? h('button.btn', { disabled: true }, 'Not on sale yet')
      : miss.length ? h('button.btn', { disabled: true }, 'Needs other parts')
        : h('button.btn.primary', { onclick: () => { say(g.fitPart(cat, pickLevel)); render(); } },
          owned ? (pickLevel === 0 ? 'Refit stock' : 'Fit') : `Buy ${g.money(L.price)} and fit`);
    return [
      h('div.label', {}, c.name),
      h('div.list', {}, ...c.levels.map((lv, i) => h('button.card.level', {
        'aria-pressed': String(i === pickLevel), onclick: () => { pickLevel = i; render(); },
      },
      h('span.t', {}, lv.name, lv.visual && supports.has(VISUAL_SUPPORT[lv.visual] ?? lv.visual) ? h('span.tag', { title: 'You can see this part on the car' }, 'VISIBLE') : null),
      h('span.s', {}, i === fitted ? h('span.tag.real', {}, 'FITTED') : i === 0 ? 'Stock' : g.owns(cat, i) ? 'Owned' : g.locked(i) ? 'Locked' : g.money(lv.price))))),
      L.desc ? h('div.hint', {}, L.desc) : null,
      miss.length ? h('div.warnlist', {}, `Needs ${miss.join(', ')}.`) : null,
      locked ? h('div.warnlist', {}, `Not on sale yet. ${g.lockText}`) : null,
      pickLevel !== fitted ? compare(now, next) : h('div.hint', {}, 'Pick another level to see what it changes before you buy.'),
      action ? h('div.actions.sticky', {}, action) : null,
    ];
  }

  // ---------- ECU ----------
  function ecuLeft() {
    const maps = g.cs.build.maps;
    return [
      h('div.label', {}, 'Maps (3 saved per car)'),
      h('div.list', {}, ...maps.map((m, i) => h('button.card', {
        'aria-pressed': String(i === mapIdx), onclick: () => { mapIdx = i; render(); },
      },
      h('span.t', {}, m.name, i === g.cs.build.activeMap ? h('span.tag.real', {}, 'IN USE') : null),
      h('span.s', {}, m.mode === 'pro' ? 'Pro map' : PARTS.ecu.stages[m.stage]!.name)))),
      mapIdx !== g.cs.build.activeMap ? h('button.btn', { onclick: () => { g.setActiveMap(mapIdx); render(); } }, 'Use this map') : null,
      h('div.label', {}, 'Mode'),
      h('div.seg.two', {},
        h('button', { 'aria-pressed': String(g.map(mapIdx).mode === 'easy'), onclick: () => { g.toEasy(mapIdx); render(); } }, 'Easy'),
        h('button', { 'aria-pressed': String(g.map(mapIdx).mode === 'pro'), onclick: () => { say(g.toPro(mapIdx)); render(); } }, g.cs.pro ? 'Pro' : `Pro ${g.money(PARTS.ecu.proPrice)}`)),
      h('div.hint', {}, 'Easy maps stay inside what your parts can take. Pro lets you set everything, including past the limits.'),
    ];
  }

  function ecuRight() {
    const m = g.map(mapIdx);
    const st = g.mapStats(mapIdx);
    const body: (HTMLElement | null)[] = [];
    if (m.mode === 'easy') {
      body.push(h('div.label', {}, 'Remap'));
      body.push(h('div.list', {}, ...PARTS.ecu.stages.map((s, i) => {
        const miss = missingRequirements(g.cs.build, s.requires);
        const owned = i <= g.cs.ecuStage;
        return h('button.card', {
          'aria-pressed': String(i === m.stage),
          onclick: () => { say(g.setStage(mapIdx, i)); render(); },
        },
        h('span.t', {}, s.name, i === m.stage ? h('span.tag.real', {}, 'ON MAP') : null),
        h('span.s', {}, `${owned ? (i === 0 ? 'Factory' : 'Owned') : g.stageLocked(i) ? 'Locked' : g.money(s.price)} · ${g.stageLocked(i) ? g.lockText : miss.length ? `Needs ${miss.join(', ')}` : s.desc}`));
      })));
    } else {
      body.push(h('div.label', {}, 'Pro map'));
      for (const sl of PARTS.ecu.pro) {
        const v = m.pro[sl.key] ?? st.compiled.tune[sl.key];
        const out = h('span.num', {}, `${v.toFixed(sl.digits)} ${sl.unit}`);
        const input = h('input', { type: 'range', min: sl.min, max: sl.max, step: sl.step, value: v, 'aria-label': sl.name }) as HTMLInputElement;
        input.addEventListener('input', () => {
          const nv = Number(input.value);
          g.setPro(mapIdx, sl.key as ProKey, nv);
          out.textContent = `${nv.toFixed(sl.digits)} ${sl.unit}`;
          // Recompute the numbers a moment after the slider stops.
          proTimer = 0.3;
        });
        body.push(h('label.slider', {}, h('span.sl', {}, sl.name, out), input));
      }
    }
    body.push(h('div.label', {}, 'This map'));
    body.push(h('div.mstats', {},
      h('div', {}, h('b.num', {}, st.whp.toFixed(0)), h('span', {}, 'whp')),
      h('div', {}, h('b.num', {}, st.wNm.toFixed(0)), h('span', {}, 'Nm')),
      h('div', {}, h('b.num', {}, st.et?.toFixed(2) ?? '-'), h('span', {}, 'est. 1/4'))));
    body.push(stressList(st.stress));
    if (st.compiled.notes.length) body.push(h('div.hint', {}, st.compiled.notes.join(' ')));
    return body;
  }

  // ---------- DYNO ----------
  const canvas = h('canvas.dyno', { 'aria-label': 'Dyno chart: power and torque against rpm, with boost, EGT and AFR' }) as HTMLCanvasElement;
  function dynoLeft() {
    const t = g.mapStats(mapIdx).compiled.tune;
    const r = after;
    return [
      h('div.label', {}, 'Map to pull'),
      h('div.seg', {}, ...g.cs.build.maps.map((m, i) => h('button', { 'aria-pressed': String(i === mapIdx), onclick: () => { mapIdx = i; render(); } }, m.name))),
      t.nitrousKw > 0 ? h('div.seg.two', {},
        h('button', { 'aria-pressed': String(!dynoNitrous), onclick: () => { dynoNitrous = false; render(); } }, 'No nitrous'),
        h('button', { 'aria-pressed': String(dynoNitrous), onclick: () => { dynoNitrous = true; render(); } }, 'Nitrous on')) : null,
      h('button.btn.primary', { onclick: () => startPull() }, pullT >= 0 && pullT < DYNO_PULL_S ? 'Pulling…' : 'Run pull'),
      r ? h('dl.spec', {},
        h('dt', {}, 'Peak power'), h('dd', {}, `${kwToHp(r.peakWheelKw).toFixed(0)} whp @ ${r.peakKwRpm}`),
        h('dt', {}, 'Peak torque'), h('dd', {}, `${r.peakWheelNm.toFixed(0)} Nm @ ${r.peakNmRpm}`),
        h('dt', {}, 'Peak boost'), h('dd', {}, `${r.peakBoostBar.toFixed(2)} bar`),
        h('dt', {}, 'Peak EGT'), h('dd', { class: r.peakEgtC > PHYSICS.egt.warnC ? 'worse' : '' }, `${Math.round(r.peakEgtC)} °C`),
        h('dt', {}, 'Richest AFR'), h('dd', { class: r.minAfr < 17 ? 'worse' : '' }, r.minAfr.toFixed(1))) : h('div.hint', {}, 'Run a pull to see power, torque, boost, EGT and air-fuel ratio across the rev range.'),
      h('div.legend', {}, h('span.before', {}, before === g.lastPull && before ? 'Gray: last pull' : 'Gray: stock car'), h('span.after', {}, 'Amber: this pull (solid power, dashed torque)')),
    ];
  }
  function startPull() {
    if (!before) before = g.stockPull();
    else if (after) before = after;
    after = g.pull(mapIdx, dynoNitrous);
    pullT = 0;
    g.focus('side');
    render();
  }

  // ---------- LOOK ----------
  const lookSections = () => LOOK_SECTIONS.filter((s) => s.needs.some((n) => supports.has(n)));
  function lookLeft() {
    return [
      h('div.list', {}, ...lookSections().map((s) => h('button.card', {
        'aria-pressed': String(s.id === lookSec), onclick: () => { lookSec = s.id; g.focus(s.id === 'exhaust' && draft.exhaustExit === 'stack' ? 'top' : s.focus); render(); },
      }, h('span.t', {}, s.name)))),
      h('div.hint', {}, looksJson.notSupported),
    ];
  }
  const swatches = (list: { name: string; hex: string }[], cur: string | null, pick: (hex: string) => void) =>
    h('div.swatches', {}, ...list.map((c) => h('button.sw', {
      'aria-label': c.name, 'aria-pressed': String(c.hex === cur), style: `background:${c.hex}`, onclick: () => pick(c.hex),
    })));
  const seg = <T extends string | number>(vals: T[], cur: T, pick: (v: T) => void, labels?: string[]) =>
    h(`div.seg${vals.length === 2 ? '.two' : vals.length === 4 ? '.four' : ''}`, {}, ...vals.map((v, i) => h('button', { 'aria-pressed': String(v === cur), onclick: () => pick(v) }, labels?.[i] ?? String(v))));
  const change = (fn: (l: Livery) => void) => { fn(draft); g.previewLivery(draft); render(); };

  function lookRight() {
    const P = looksJson.palette;
    const out: (HTMLElement | null)[] = [];
    const visuals = g.stats().compiled.visuals;
    switch (lookSec) {
      case 'paint':
        out.push(h('div.label', {}, 'Colour'), swatches(P, draft.paint.color, (hex) => change((l) => { l.paint.color = hex; })));
        out.push(h('div.label', {}, 'Finish'), seg<PaintSpec['finish']>(['gloss', 'metallic', 'pearl', 'matte'], draft.paint.finish, (v) => change((l) => { l.paint.finish = v; })));
        break;
      case 'twoTone':
        out.push(seg(['off', 'on'], draft.twoTone ? 'on' : 'off', (v) => change((l) => { l.twoTone = v === 'on' ? (l.twoTone ?? '#121316') : null; })));
        if (draft.twoTone) out.push(h('div.label', {}, 'Lower colour'), swatches(P, draft.twoTone, (hex) => change((l) => { l.twoTone = hex; })));
        break;
      case 'wrap':
        out.push(seg<WrapStyle>(['none', 'stripes', 'side', 'fade'], draft.wrap, (v) => change((l) => { l.wrap = v; })));
        if (draft.wrap !== 'none') out.push(h('div.label', {}, 'Wrap colour'), swatches(P, draft.wrapColor, (hex) => change((l) => { l.wrapColor = hex; })));
        break;
      case 'decals':
        if (supports.has('sponsors')) out.push(h('div.label', {}, 'Sponsor stickers'), seg(['off', 'on'], draft.sponsors ? 'on' : 'off', (v) => change((l) => { l.sponsors = v === 'on'; })));
        if (supports.has('number')) {
          out.push(h('div.label', {}, 'Race number'));
          out.push(h('div.stepper', {},
            h('button.btn', { 'aria-label': 'Lower number', onclick: () => change((l) => { l.number = Math.max(0, (l.number ?? 1) - 1); }) }, '−'),
            h('span.num', {}, draft.number === null ? 'None' : String(draft.number)),
            h('button.btn', { 'aria-label': 'Higher number', onclick: () => change((l) => { l.number = Math.min(999, (l.number ?? 0) + 1); }) }, '+'),
            h('button.btn', { onclick: () => change((l) => { l.number = l.number === null ? 7 : null; }) }, draft.number === null ? 'Add' : 'Remove')));
          out.push(h('div.label', {}, 'Decal colour'), swatches([P[2]!, P[1]!, P[6]!, P[5]!], draft.numberColor, (hex) => change((l) => { l.numberColor = hex; })));
        }
        break;
      case 'wheels':
        out.push(h('div.label', {}, 'Rim colour'), swatches(looksJson.rims, draft.rimColor, (hex) => change((l) => { l.rimColor = hex; })));
        out.push(h('div.hint', {}, 'Wheel size and tyre width need separate wheel models; this car keeps its own wheels.'));
        break;
      case 'stance': {
        if (supports.has('ride')) {
          if (visuals.has('coilovers')) {
            out.push(sliderRow('Ride height', draft.rideMm, -60, 0, 5, (v) => `${30 - v} mm lower`, (v) => change((l) => { l.rideMm = v; })));
          } else {
            out.push(h('div.hint', {}, visuals.has('lower30') ? 'Lowering springs: 30 mm lower. Fit drag coilovers (Parts, Chassis) to adjust the height.' : 'Fit lowering springs or coilovers (Parts, Chassis) to lower the car.'));
          }
        }
        if (supports.has('camber')) out.push(sliderRow('Camber', draft.camberDeg, -5, 0, 0.5, (v) => `${v.toFixed(1)}°`, (v) => change((l) => { l.camberDeg = v; })));
        break;
      }
      case 'glass':
        if (supports.has('tint')) out.push(h('div.label', {}, 'Window tint'), seg([0, 1, 2, 3], draft.tint, (v) => change((l) => { l.tint = v; }), ['Clear', 'Light', 'Dark', 'Limo']));
        if (supports.has('lightColor')) out.push(h('div.label', {}, 'Headlights'), seg<LightColor>(['halogen', 'white', 'yellow'], draft.lightColor, (v) => change((l) => { l.lightColor = v; }), ['Halogen', 'Cool white', 'Yellow']));
        break;
      case 'exhaust': {
        const exits: ExhaustExit[] = ['rear', ...(supports.has('exhaustSide') ? ['side' as const] : []), ...(supports.has('exhaustStack') ? ['stack' as const] : [])];
        out.push(seg<ExhaustExit>(exits, draft.exhaustExit, (v) => { change((l) => { l.exhaustExit = v; }); g.focus(v === 'stack' ? 'top' : v === 'side' ? 'side' : 'rear'); }, exits.map((e) => ({ rear: 'Rear', side: 'Side exit', stack: 'Hood stack' })[e])));
        out.push(h('div.hint', {}, 'The smoke comes out of the exit you pick.'));
        break;
      }
    }
    const price = g.liveryPrice(draft);
    const dirty = JSON.stringify(draft) !== JSON.stringify(g.cs.livery);
    if (dirty) out.push(h('div.actions.sticky', {},
      dirty ? h('button.btn.primary', { onclick: () => { const err = g.buyLivery(draft); say(err); if (!err) draft = structuredClone(g.cs.livery); render(); } }, price > 0 && !g.free ? `Apply ${g.money(price)}` : 'Apply') : null,
      dirty ? h('button.btn', { onclick: () => { draft = structuredClone(g.cs.livery); g.previewLivery(draft); render(); } }, 'Revert') : null));
    return out;
  }

  function sliderRow(label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, onSet: (v: number) => void) {
    const out = h('span.num', {}, fmt(value));
    const input = h('input', { type: 'range', min, max, step, value, 'aria-label': label }) as HTMLInputElement;
    input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); });
    input.addEventListener('change', () => onSet(Number(input.value)));
    return h('label.slider', {}, h('span.sl', {}, label, out), input);
  }

  // ---------- SERVICE ----------
  function serviceLeft() {
    const st = g.stats();
    return [
      h('div.label', {}, 'Health'),
      h('div.list', {}, ...COMPONENTS.map((id) => {
        const hp = g.health(id);
        const s = st.stress.find((x) => x.id === id)!;
        return h('button.card', { 'aria-pressed': String(id === comp), onclick: () => { comp = id; render(); } },
          h('span.t', {}, PARTS.damage.components[id].name, hp <= 0 ? h('span.tag.bad', {}, 'BROKEN') : s.level === 'danger' ? h('span.tag.bad', {}, 'OVER') : s.level === 'warn' ? h('span.tag.hot', {}, 'CLOSE') : null),
          h('span.hbar', {}, h('i', { style: `width:${(hp * 100).toFixed(0)}%` })),
          h('span.s', {}, `${Math.round(hp * 100)}% health`));
      })),
    ];
  }
  function serviceRight() {
    const st = g.stats();
    const s = st.stress.find((x) => x.id === comp)!;
    const hp = g.health(comp);
    const c = PARTS.damage.components[comp];
    return [
      h('div.label', {}, c.name),
      stressList([s]),
      h('div.hint', {}, s.level === 'ok' ? 'Inside its limits with the map in use. It does not wear.' : s.level === 'warn' ? 'Close to its limit. Still safe, but one more step and it starts to wear.' : 'Past its limit: it loses health every run until it breaks.'),
      hp <= 0 ? h('div.warnlist', {}, c.brokenText) : null,
      hp < 1 ? h('div.actions', {}, h('button.btn.primary', { onclick: () => { say(g.repair(comp)); render(); } }, `Repair ${g.money(g.repairPrice(comp))}`)) : h('div.hint', {}, 'As new.'),
    ];
  }

  // ---------- frame ----------
  function setTab(t: Tab) {
    if (tab === 'look' && t !== 'look') {
      draft = structuredClone(g.cs.livery);
      g.previewLivery(draft);
    }
    tab = t;
    view = 'list';
    if (t === 'parts') focusCat();
    else if (t === 'look') g.focus(LOOK_SECTIONS.find((s) => s.id === lookSec)!.focus);
    else if (t === 'ecu' || t === 'service') g.focus('front');
    else g.focus('overview');
    render();
  }

  function renderStatbar() {
    const st = g.stats();
    statbar.replaceChildren(ledDash([
      { v: st.whp.toFixed(0), unit: 'hp', label: 'Wheel' },
      { v: st.wNm.toFixed(0), unit: 'Nm', label: 'Torque' },
      { v: st.kg.toFixed(0), unit: 'kg', label: 'Weight' },
      { v: st.et?.toFixed(2) ?? '-', unit: 's', label: '1/4 est.' },
    ]));
  }

  const TAB_TITLE: Record<Tab, string> = { parts: 'Parts', ecu: 'Maps', dyno: 'Dyno', look: 'Look', service: 'Health' };
  function render() {
    const L = (tab === 'parts' ? partsLeft() : tab === 'ecu' ? ecuLeft() : tab === 'dyno' ? dynoLeft() : tab === 'look' ? lookLeft() : serviceLeft())
      .filter((x): x is HTMLElement => !!x);
    const R = (tab === 'parts' ? partsRight() : tab === 'ecu' ? ecuRight() : tab === 'dyno' ? [h('div.dynowrap', {}, canvas)] : tab === 'look' ? lookRight() : serviceRight())
      .filter((x): x is HTMLElement => !!x);
    const keepL = listPane.querySelector('.pbody')?.getAttribute('data-k') === tab ? listPane.querySelector('.pbody')!.scrollTop : 0;
    const keepR = detailPane.querySelector('.pbody')?.getAttribute('data-k') === tab ? detailPane.querySelector('.pbody')!.scrollTop : 0;
    const pinned = L[0]?.classList.contains('chips') ? [L.shift()!] : [];
    const lbody = h('div.pbody', { 'data-k': tab }, ...L);
    const rbody = h('div.pbody', { 'data-k': tab }, ...R);
    // Tapping an item card in the list opens the detail. Capture runs before the card's own handler renders.
    lbody.addEventListener('click', (e) => {
      const card = (e.target as Element).closest('.card');
      if (card && lbody.contains(card) && !(card as HTMLButtonElement).disabled) view = 'detail';
    }, true);
    const shut = h('button.pnav', { onclick: () => { view = 'list'; render(); }, 'aria-label': `Close, back to ${TAB_TITLE[tab]}` }, h('span', { html: ICON.back }), TAB_TITLE[tab]);
    top.replaceChildren(...header());
    tabsRow.replaceChildren(...TABS.map((t) => h('button', { role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => setTab(t.id) }, t.name)));
    listPane.replaceChildren(...pinned, lbody);
    detailPane.replaceChildren(...(tab === 'dyno' ? [] : [shut]), rbody);
    // The dyno chart is always open; elsewhere the drawer opens once something is picked.
    el.dataset.view = tab === 'dyno' ? 'both' : view;
    el.dataset.tab = tab;
    lbody.scrollTop = keepL;
    rbody.scrollTop = keepR;
    renderStatbar();
    if (tab === 'dyno') requestAnimationFrame(() => drawDyno(canvas, before, after, pullT < 0 ? 1 : Math.min(1, pullT / DYNO_PULL_S), PHYSICS.egt.warnC));
  }

  g.onChange = () => renderStatbar();
  render();
  focusCat();

  return {
    el,
    update(dt) {
      g.update(dt);
      if (toastTimer > 0 && (toastTimer -= dt) <= 0) toastEl.classList.remove('show');
      if (proTimer > 0 && (proTimer -= dt) <= 0 && tab === 'ecu') render();
      if (pullT >= 0 && after) {
        pullT += dt;
        drawDyno(canvas, before, after, Math.min(1, pullT / DYNO_PULL_S), PHYSICS.egt.warnC);
        if (pullT >= DYNO_PULL_S) {
          pullT = -1;
          g.finishPull(after);
          render();
        }
      }
    },
    dispose() {
      g.rev(false);
      g.onChange = null;
    },
  };
}
