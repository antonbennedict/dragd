import partsJson from '../../data/parts.json';
import { PHYSICS } from './data';
import { runDyno } from './dyno';
import { nitrousTorqueNm } from './engine';
import { evaluateStress, type ComponentId, type Ratings } from './stress';
import { stockTune } from './tune';
import type { CarSpec, Tune } from './types';

// ---------- catalogue types (data/parts.json) ----------

type Ops = {
  set?: Record<string, unknown>;
  add?: Record<string, number>;
  mul?: Record<string, number>;
  cap?: Record<string, number>;
};

export interface PartLevel extends Ops {
  name: string;
  price: number;
  massKg?: number;
  desc?: string;
  ratings?: Partial<Ratings>;
  requires?: Record<string, number>;
  /** Visual part this level shows on the car (e.g. 'fmic', 'cage', 'lower30'). */
  visual?: string;
  sound?: Partial<SoundProfile>;
  gearMul?: number[];
}

export interface PartCategory {
  id: string;
  group: string;
  name: string;
  /** Where the garage camera goes when this part is selected. */
  focus: 'front' | 'rear' | 'side' | 'wheel';
  appliesTo?: { gearbox?: 'auto' | 'manual'; dpf?: boolean };
  levels: PartLevel[];
}

export interface ProSlider {
  key: ProKey;
  name: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  digits: number;
}

export interface EcuStage {
  name: string;
  price: number;
  desc: string;
  requires?: Record<string, number>;
  map?: Partial<Record<ProKey, number>>;
  fit?: boolean;
}

export interface DamageComponent extends Ops {
  name: string;
  repairPrice: number;
  broken: Ops & { limp?: boolean };
  brokenText: string;
}

export interface PartsCatalog {
  currency: string;
  groups: { id: string; name: string }[];
  stockRatings: Ratings;
  categories: PartCategory[];
  ecu: { stages: EcuStage[]; proPrice: number; safetyMargin: number; pro: ProSlider[] };
  damage: {
    warnAt: number;
    wearPerRunAtLimit: number;
    wearPerRunPerExcess: number;
    components: Record<ComponentId, DamageComponent>;
  };
}

export const PARTS = partsJson as unknown as PartsCatalog;

// ---------- build types (what a save stores per car) ----------

export type ProKey = 'boostTargetBar' | 'fuelScale' | 'railPressureScale' | 'timingDeg' | 'torqueLimiterNm'
  | 'smokeLimiterAfr' | 'revLimitRpm' | 'launchRpm' | 'autoShiftRpm';
export const PRO_KEYS: ProKey[] = ['boostTargetBar', 'fuelScale', 'railPressureScale', 'timingDeg', 'torqueLimiterNm',
  'smokeLimiterAfr', 'revLimitRpm', 'launchRpm', 'autoShiftRpm'];

export interface EcuMap {
  name: string;
  mode: 'easy' | 'pro';
  stage: number;
  pro: Partial<Record<ProKey, number>>;
}

export interface CarBuild {
  /** Category id → installed level (missing = 0, stock). */
  parts: Record<string, number>;
  maps: EcuMap[];
  activeMap: number;
  /** Component id → 0..1 (missing = 1, new). 0 = broken. */
  health: Partial<Record<ComponentId, number>>;
}

export interface SoundProfile {
  /** 0..1 straight-pipe character for the engine synth. */
  pipe: number;
  /** Induction roar under load. */
  intake: number;
  /** Turbo whistle pitch multiplier (bigger turbo = lower). */
  turboPitch: number;
  turboVol: number;
}

export interface CompiledBuild {
  tune: Tune;
  ratings: Ratings;
  sound: SoundProfile;
  /** Visual parts fitted ('fmic', 'cage', ...). */
  visuals: Set<string>;
  /** Plain-language notes: what limits this build (caps), what is broken. */
  notes: string[];
  broken: ComponentId[];
}

export function stockBuild(): CarBuild {
  return {
    parts: {},
    maps: [0, 1, 2].map((i) => ({ name: `Map ${i + 1}`, mode: 'easy' as const, stage: 0, pro: {} })),
    activeMap: 0,
    health: {},
  };
}

/** Parts that exist for this car (auto vs manual, DPF or not). */
export function categoriesFor(car: CarSpec): PartCategory[] {
  return PARTS.categories.filter((c) => {
    const a = c.appliesTo;
    if (!a) return true;
    if (a.gearbox && a.gearbox !== car.gearbox.type) return false;
    if (a.dpf !== undefined && a.dpf !== !!car.hasDpf) return false;
    return true;
  });
}

export function missingRequirements(build: CarBuild, requires: Record<string, number> | undefined): string[] {
  if (!requires) return [];
  const out: string[] = [];
  for (const [id, lvl] of Object.entries(requires)) {
    if ((build.parts[id] ?? 0) < lvl) {
      const cat = PARTS.categories.find((c) => c.id === id);
      out.push(cat ? `${cat.levels[lvl]?.name ?? cat.name} or better` : id);
    }
  }
  return out;
}

// ---------- tune paths ----------

type Obj = Record<string, unknown>;
function getPath(o: Obj, path: string): unknown {
  return path.split('.').reduce<unknown>((a, k) => (a as Obj)?.[k], o);
}
function setPath(o: Obj, path: string, v: unknown) {
  const keys = path.split('.');
  let cur = o;
  for (const k of keys.slice(0, -1)) cur = cur[k] as Obj;
  cur[keys[keys.length - 1]!] = v;
}

function applyOps(t: Tune, ops: Ops, caps: Map<string, number>) {
  const o = t as unknown as Obj;
  for (const [k, v] of Object.entries(ops.set ?? {})) setPath(o, k, typeof v === 'object' && v ? { ...(getPath(o, k) as Obj), ...(v as Obj) } : v);
  for (const [k, v] of Object.entries(ops.add ?? {})) setPath(o, k, (getPath(o, k) as number) + v);
  for (const [k, v] of Object.entries(ops.mul ?? {})) setPath(o, k, (getPath(o, k) as number) * v);
  for (const [k, v] of Object.entries(ops.cap ?? {})) caps.set(k, Math.min(caps.get(k) ?? Infinity, v));
}

const CAP_NOTES: Record<string, (v: number) => string> = {
  boostTargetBar: (v) => `Charge pipes hold ${v.toFixed(1)} bar at most.`,
  pumpScale: () => 'The lift pump cannot feed a bigger high-pressure pump.',
};

/** Stock fuel delivery limits in "fuelScale" units (see Engine). */
export function fuelCap(t: Tune): number {
  const e = PHYSICS.engine;
  return Math.min(e.stockInjectorHeadroom * t.injectorScale * Math.sqrt(t.railPressureScale), e.stockPumpHeadroom * t.pumpScale);
}

/**
 * Parts + ECU map + damage → the Tune the simulation runs. Pure and deterministic.
 * Easy-mode maps are trimmed until no component is past the warning line.
 */
export function compileBuild(car: CarSpec, build: CarBuild): CompiledBuild {
  const t = stockTune(car);
  const ratings: Ratings = { ...PARTS.stockRatings };
  const caps = new Map<string, number>();
  const sound: SoundProfile = { pipe: 0, intake: 0, turboPitch: 1, turboVol: 1 };
  const visuals = new Set<string>();
  const notes: string[] = [];
  for (const cat of categoriesFor(car)) {
    const lvl = Math.min(build.parts[cat.id] ?? 0, cat.levels.length - 1);
    const L = cat.levels[lvl]!;
    applyOps(t, L, caps);
    t.massDeltaKg += L.massKg ?? 0;
    for (const [k, v] of Object.entries(L.ratings ?? {})) (ratings as unknown as Record<string, number>)[k] = v as number;
    if (L.gearMul) t.gearRatios = t.gearRatios.map((r, i) => r * (L.gearMul![i] ?? 1));
    if (L.visual) visuals.add(L.visual);
    if (L.sound) {
      sound.pipe += L.sound.pipe ?? 0;
      sound.intake = Math.max(sound.intake, L.sound.intake ?? 0);
      if (L.sound.turboPitch) sound.turboPitch = L.sound.turboPitch;
      if (L.sound.turboVol) sound.turboVol = L.sound.turboVol;
    }
  }
  sound.pipe = Math.min(1, sound.pipe);

  const map = build.maps[build.activeMap] ?? build.maps[0] ?? stockBuild().maps[0]!;
  const hardware = structuredClone(t);
  applyMap(car, t, map, ratings, caps);

  // Caps last: hardware that physically limits whatever the map asks for.
  for (const [k, v] of caps) {
    const cur = getPath(t as unknown as Obj, k) as number;
    if (cur > v) {
      setPath(t as unknown as Obj, k, v);
      const n = CAP_NOTES[k]?.(v);
      if (n) notes.push(n);
    }
  }

  const broken: ComponentId[] = [];
  for (const [id, comp] of Object.entries(PARTS.damage.components) as [ComponentId, DamageComponent][]) {
    if ((build.health[id] ?? 1) > 0) continue;
    broken.push(id);
    notes.push(comp.brokenText);
    const capsB = new Map<string, number>();
    applyOps(t, comp.broken, capsB);
    for (const [k, v] of capsB) setPath(t as unknown as Obj, k, Math.min(getPath(t as unknown as Obj, k) as number, v));
    if (comp.broken.limp) t.gearRatios = [hardware.gearRatios[Math.min(2, hardware.gearRatios.length - 1)]!];
  }
  t.autoShiftRpm = Math.min(t.autoShiftRpm, t.revLimitRpm - 50);
  return { tune: t, ratings, sound, visuals, notes, broken };
}

function applyMap(car: CarSpec, t: Tune, map: EcuMap, ratings: Ratings, caps: Map<string, number>) {
  const e = car.engine;
  if (map.mode === 'pro') {
    for (const k of PRO_KEYS) {
      const v = map.pro[k];
      if (v !== undefined && Number.isFinite(v)) t[k] = v;
    }
    return;
  }
  const stage = PARTS.ecu.stages[Math.max(0, Math.min(map.stage, PARTS.ecu.stages.length - 1))]!;
  if (map.stage === 0) return;
  const safety = PARTS.ecu.safetyMargin;
  if (stage.fit) {
    const boostCap = Math.min(caps.get('boostTargetBar') ?? Infinity, t.turbo.maxBoostBar * 1.12 * safety);
    t.boostTargetBar = Math.min(boostCap, t.turbo.maxBoostBar);
    t.railPressureScale = Math.min(1.35, ratings.injectorRail * safety);
    t.fuelScale = fuelCap(t) * 0.97;
    t.smokeLimiterAfr = 16;
    t.timingDeg = 3;
    t.revLimitRpm = e.redlineRpm + Math.min(300, ratings.revMarginRpm * 0.8);
    t.autoShiftRpm = t.revLimitRpm - 200;
  } else {
    Object.assign(t, stage.map);
  }
  // Easy maps protect the hardware: torque limiter under the weakest torque rating...
  const weakest = Math.min(ratings.pistonX, ratings.rodsX, ratings.transX,
    car.gearbox.type === 'auto' ? ratings.converterX : PHYSICS.drivetrain.clutch.capacityFactor * t.clutchCapacityScale);
  // Nitrous torque comes on top of the limiter, so leave room for it.
  t.torqueLimiterNm = Math.max(e.torqueNm, weakest * e.torqueNm * safety - nitrousTorqueNm(e, t));
  // ...then trim boost and fuel until every component sits under the warning line.
  for (let i = 0; i < 14; i++) {
    const stress = evaluateStress(car, t, ratings, runDyno(car, t, t.nitrousKw > 0));
    const worst = stress.filter((s) => s.ratio > PARTS.damage.warnAt - 0.005);
    if (!worst.length) break;
    for (const s of worst) {
      if (s.cause === 'boost') t.boostTargetBar *= 0.95;
      else if (s.cause === 'heat') t.fuelScale *= 0.95;
      else if (s.cause === 'rail') t.railPressureScale = Math.max(0.9, t.railPressureScale * 0.95);
      else if (s.cause === 'torque') t.torqueLimiterNm *= 0.95;
      else if (s.cause === 'revs') t.revLimitRpm -= 100;
    }
  }
}

/** Pro-mode starting values: the current compiled map, so switching to pro changes nothing until a slider moves. */
export function proDefaults(tune: Tune): Record<ProKey, number> {
  const out = {} as Record<ProKey, number>;
  for (const k of PRO_KEYS) out[k] = tune[k];
  return out;
}

/** Wear from one run: components past their rating lose health; returns what changed. */
export function applyWear(build: CarBuild, stress: ReturnType<typeof evaluateStress>): { id: ComponentId; before: number; after: number }[] {
  const d = PARTS.damage;
  const out: { id: ComponentId; before: number; after: number }[] = [];
  for (const s of stress) {
    if (s.ratio <= 1) continue;
    const before = build.health[s.id] ?? 1;
    if (before <= 0) continue;
    const after = Math.max(0, before - (d.wearPerRunAtLimit + d.wearPerRunPerExcess * (s.ratio - 1)));
    build.health[s.id] = Math.round(after * 100) / 100;
    out.push({ id: s.id, before, after: build.health[s.id]! });
  }
  return out;
}

export function repairPrice(id: ComponentId, health: number): number {
  const p = PARTS.damage.components[id].repairPrice;
  return health <= 0 ? p : Math.round((p * 0.6 * (1 - health)) / 500) * 500;
}
