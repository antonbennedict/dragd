import looksJson from '../../data/looks.json';
import type { GameAudio } from '../audio/audio';
import type { CarVisual } from '../render/car-rig';
import type { Livery } from '../render/livery';
import type { GarageCamera, GarageFocus } from '../render/scene';
import {
  categoriesFor, compileBuild, missingRequirements, PARTS, proDefaults, repairPrice, type CarBuild, type CompiledBuild, type EcuMap, type ProKey,
} from '../sim/build';
import { kwToHp, runDyno, type DynoResult } from '../sim/dyno';
import { runPass } from '../sim/runner';
import { evaluateStress, type ComponentId, type StressItem } from '../sim/stress';
import type { CarSpec } from '../sim/types';
import type { TierDef } from '../sim/career';
import type { CarSave, SaveManager } from './save';

export interface BuildStats {
  whp: number;
  wNm: number;
  /** Peak with the nitrous on, when a kit is fitted. */
  n2oWhp: number | null;
  kg: number;
  et: number | null;
  stress: StressItem[];
  compiled: CompiledBuild;
}

type LookKey = keyof typeof looksJson.prices;

/** Garage logic: buying and fitting parts, ECU maps, dyno, repairs and looks. The UI calls this; it owns the save. */
export class GarageController {
  private cache = new Map<string, BuildStats>();
  private revHeld = false;
  private revRpm: number;
  private dynoSweep: { t: number; result: DynoResult } | null = null;
  /** Last dyno pull, drawn as "before" under the next one. */
  lastPull: DynoResult | null = null;
  onChange: (() => void) | null = null;

  constructor(
    readonly car: CarSpec,
    private readonly save: SaveManager,
    readonly visual: CarVisual,
    private readonly cam: GarageCamera,
    private readonly audio: GameAudio,
    private readonly saved: () => void,
    /** Career tier: highest part level and ECU stage on sale, and whether pro maps are. */
    readonly tier: TierDef = { maxPartLevel: 99, maxStage: 99, pro: true },
    /** What unlocks the next tier, shown on locked items. */
    readonly lockText = '',
  ) {
    this.revRpm = car.engine.idleRpm;
    this.audio.setEngines([car.engine.cylinders], false);
    this.refreshVisual();
  }

  get cs(): CarSave {
    return this.save.data.cars[this.car.id]!;
  }
  get cash(): number { return this.save.data.cash; }
  get free(): boolean { return this.save.data.settings.freeParts; }
  get currency(): string { return PARTS.currency; }
  money(n: number): string { return `${PARTS.currency}${Math.round(n).toLocaleString('en-US')}`; }

  focus(f: GarageFocus) {
    this.cam.focus(f);
  }

  orbit(dx: number, dy: number) { this.cam.orbit(dx, dy); }
  zoom(s: number) { this.cam.zoom(s); }

  // ---------- stats ----------

  stats(build: CarBuild = this.cs.build): BuildStats {
    const key = JSON.stringify([build.parts, build.maps[build.activeMap], build.health]);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const compiled = compileBuild(this.car, build);
    const t = compiled.tune;
    const d0 = runDyno(this.car, t, false);
    const dn = t.nitrousKw > 0 ? runDyno(this.car, t, true) : null;
    const pass = runPass(this.car, t, { warmTires: true, brakeBoostS: 1.5, nitrous: t.nitrousKw > 0 });
    const s: BuildStats = {
      whp: kwToHp(d0.peakWheelKw),
      wNm: d0.peakWheelNm,
      n2oWhp: dn ? kwToHp(dn.peakWheelKw) : null,
      kg: this.car.massKg + t.massDeltaKg,
      et: pass.slip.quarterS,
      stress: evaluateStress(this.car, t, compiled.ratings, dn ?? d0),
      compiled,
    };
    if (this.cache.size > 200) this.cache.clear();
    this.cache.set(key, s);
    return s;
  }

  clone(): CarBuild {
    return structuredClone(this.cs.build);
  }

  // ---------- parts ----------

  categories() {
    return categoriesFor(this.car);
  }

  level(cat: string): number {
    return this.cs.build.parts[cat] ?? 0;
  }

  owns(cat: string, level: number): boolean {
    return level === 0 || (this.cs.owned[cat] ?? []).includes(level);
  }

  /** Part levels above the career tier are not on sale yet (ones already owned stay usable). */
  locked(level: number): boolean {
    return level > this.tier.maxPartLevel;
  }

  stageLocked(stage: number): boolean {
    return stage > this.tier.maxStage && stage > this.cs.ecuStage;
  }

  withPart(cat: string, level: number): CarBuild {
    const b = this.clone();
    b.parts[cat] = level;
    return b;
  }

  missing(cat: string, level: number): string[] {
    const c = PARTS.categories.find((x) => x.id === cat)!;
    return missingRequirements(this.cs.build, c.levels[level]?.requires);
  }

  /** Buy (if needed) and fit a part level. Returns an error to show, or null. */
  fitPart(cat: string, level: number): string | null {
    const c = PARTS.categories.find((x) => x.id === cat);
    const L = c?.levels[level];
    if (!c || !L) return 'Unknown part';
    const miss = this.missing(cat, level);
    if (miss.length) return `Needs ${miss.join(', ')} first.`;
    if (!this.owns(cat, level) && this.locked(level)) return `Not on sale yet. ${this.lockText}`;
    if (!this.owns(cat, level)) {
      if (!this.save.spend(L.price)) return `Not enough cash: ${this.money(L.price)} needed.`;
      (this.cs.owned[cat] ??= []).push(level);
    }
    this.cs.build.parts[cat] = level;
    this.commit();
    return null;
  }

  // ---------- ECU ----------

  map(i = this.cs.build.activeMap): EcuMap {
    return this.cs.build.maps[i]!;
  }

  setActiveMap(i: number) {
    this.cs.build.activeMap = i;
    this.commit();
  }

  buyStage(stage: number): string | null {
    const st = PARTS.ecu.stages[stage];
    if (!st) return 'Unknown stage';
    const miss = missingRequirements(this.cs.build, st.requires);
    if (miss.length) return `Needs ${miss.join(', ')} first.`;
    if (this.stageLocked(stage)) return `Not on sale yet. ${this.lockText}`;
    if (stage > this.cs.ecuStage) {
      // Buying a stage includes the ones below it.
      const cost = PARTS.ecu.stages.slice(this.cs.ecuStage + 1, stage + 1).reduce((a, s) => a + s.price, 0);
      if (!this.save.spend(cost)) return `Not enough cash: ${this.money(cost)} needed.`;
      this.cs.ecuStage = stage;
    }
    return null;
  }

  setStage(mapIndex: number, stage: number): string | null {
    const err = this.buyStage(stage);
    if (err) return err;
    const m = this.cs.build.maps[mapIndex]!;
    m.mode = 'easy';
    m.stage = stage;
    this.commit();
    return null;
  }

  unlockPro(): string | null {
    if (this.cs.pro) return null;
    if (!this.tier.pro) return `Pro maps are not on sale yet. ${this.lockText}`;
    if (!this.save.spend(PARTS.ecu.proPrice)) return `Not enough cash: ${this.money(PARTS.ecu.proPrice)} needed.`;
    this.cs.pro = true;
    this.commit();
    return null;
  }

  /** Switch a map to pro mode, starting from what that map currently does. */
  toPro(mapIndex: number): string | null {
    const err = this.unlockPro();
    if (err) return err;
    const m = this.cs.build.maps[mapIndex]!;
    if (m.mode === 'pro') return null;
    const b = this.clone();
    b.activeMap = mapIndex;
    m.pro = proDefaults(compileBuild(this.car, b).tune);
    m.mode = 'pro';
    this.commit();
    return null;
  }

  toEasy(mapIndex: number) {
    const m = this.cs.build.maps[mapIndex]!;
    if (m.mode === 'easy') return;
    m.mode = 'easy';
    this.commit();
  }

  /** Slider moves: store only. The screen recomputes the numbers once the slider settles. */
  setPro(mapIndex: number, key: ProKey, value: number) {
    this.cs.build.maps[mapIndex]!.pro[key] = value;
    this.saved();
  }

  /** Stats for a map as if it were the active one. */
  mapStats(mapIndex: number): BuildStats {
    const b = this.clone();
    b.activeMap = mapIndex;
    return this.stats(b);
  }

  // ---------- dyno ----------

  pull(mapIndex: number, nitrous: boolean): DynoResult {
    const b = this.clone();
    b.activeMap = mapIndex;
    const t = compileBuild(this.car, b).tune;
    const r = runDyno(this.car, t, nitrous && t.nitrousKw > 0);
    this.dynoSweep = { t: 0, result: r };
    return r;
  }

  finishPull(r: DynoResult) {
    this.lastPull = r;
  }

  /** Before any pull, "before" is the car as it left the factory. */
  stockPull(): DynoResult {
    const b = this.clone();
    b.parts = {};
    b.maps = [{ name: 'Stock', mode: 'easy', stage: 0, pro: {} }];
    b.activeMap = 0;
    b.health = {};
    return runDyno(this.car, compileBuild(this.car, b).tune, false);
  }

  // ---------- service ----------

  health(id: ComponentId): number {
    return this.cs.build.health[id] ?? 1;
  }

  repair(id: ComponentId): string | null {
    const h = this.health(id);
    if (h >= 1) return null;
    const price = repairPrice(id, h);
    if (!this.save.spend(price)) return `Not enough cash: ${this.money(price)} needed.`;
    this.cs.build.health[id] = 1;
    this.commit();
    return null;
  }

  repairPrice(id: ComponentId): number {
    return repairPrice(id, this.health(id));
  }

  // ---------- looks ----------

  /** Show a livery on the car without buying it. */
  previewLivery(l: Livery) {
    this.visual.applyLivery(l, this.stats().compiled.visuals);
  }

  /** What changing the saved livery to `l` costs. */
  liveryPrice(l: Livery): number {
    const cur = this.cs.livery;
    const p = looksJson.prices;
    let sum = 0;
    const add = (k: LookKey, changed: boolean) => { if (changed) sum += p[k]; };
    add('paint', l.paint.color !== cur.paint.color);
    add('finish', l.paint.finish !== cur.paint.finish);
    add('twoTone', l.twoTone !== cur.twoTone);
    add('wrap', l.wrap !== cur.wrap || (l.wrap !== 'none' && l.wrapColor !== cur.wrapColor));
    add('sponsors', l.sponsors !== cur.sponsors);
    add('number', l.number !== cur.number || l.numberColor !== cur.numberColor);
    add('rimColor', l.rimColor !== cur.rimColor);
    add('tint', l.tint !== cur.tint);
    add('lightColor', l.lightColor !== cur.lightColor);
    add('rideMm', l.rideMm !== cur.rideMm);
    add('camberDeg', l.camberDeg !== cur.camberDeg);
    add('exhaustExit', l.exhaustExit !== cur.exhaustExit);
    return sum;
  }

  buyLivery(l: Livery): string | null {
    const price = this.liveryPrice(l);
    if (!this.save.spend(price)) return `Not enough cash: ${this.money(price)} needed.`;
    this.cs.livery = structuredClone(l);
    this.commit();
    return null;
  }

  refreshVisual() {
    this.visual.applyLivery(this.cs.livery, this.stats().compiled.visuals);
  }

  // ---------- free rev ----------

  rev(on: boolean) {
    this.revHeld = on;
  }

  /** Per frame: free-rev or dyno sweep sound. */
  update(dt: number) {
    const e = this.car.engine;
    const t = this.stats().compiled.tune;
    let rpm = this.revRpm;
    let load = 0;
    let turbo = 0;
    if (this.dynoSweep) {
      const sw = this.dynoSweep;
      sw.t += dt;
      const pts = sw.result.points;
      const i = Math.min(pts.length - 1, Math.floor((sw.t / DYNO_PULL_S) * pts.length));
      const p = pts[i]!;
      rpm = p.rpm;
      load = 1;
      turbo = p.boostBar / Math.max(0.1, t.turbo.maxBoostBar);
      if (sw.t > DYNO_PULL_S + 0.4) this.dynoSweep = null;
    } else {
      // Free rev with no load on it: climbs fast, bounces off the limiter, falls back to idle.
      const target = this.revHeld ? t.revLimitRpm + 80 : e.idleRpm;
      const rate = this.revHeld ? 3200 : 2200;
      rpm += Math.sign(target - rpm) * Math.min(Math.abs(target - rpm), rate * dt);
      load = this.revHeld ? 0.45 : 0;
      turbo = this.revHeld ? Math.min(0.35, (rpm - e.idleRpm) / 8000) : 0;
    }
    this.revRpm = rpm;
    this.audio.update([{
      rpm, load, turbo, limiter: rpm >= t.revLimitRpm, pan: 0, volume: 0.6, sound: this.stats().compiled.sound,
      drag: this.save.data.settings.engineSound === 'drag',
    }]);
    return rpm;
  }

  get revving(): number { return this.revRpm; }

  private commit(clearCache = false) {
    if (clearCache) this.cache.clear();
    this.refreshVisual();
    this.saved();
    this.onChange?.();
  }
}

export const DYNO_PULL_S = 3.6;
