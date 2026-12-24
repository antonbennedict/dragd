import economyJson from '../../data/economy.json';
import { stockBuild, type CarBuild } from '../sim/build';
import { CAREER, emptyProgress, type CareerProgress } from '../sim/career';
import type { Timeslip } from '../sim/timing';
import type { KeyValueStore } from '../platform/types';
import { defaultLivery, type Livery } from '../render/livery';
import type { PaintSpec } from '../render/materials';

export type ShiftMode = 'auto' | 'manual';
export type Quality = 'low' | 'medium' | 'high';

/** Everything the player has done to one car. */
export interface CarSave {
  build: CarBuild;
  /** Category id → levels bought (level 0 is always owned). Swapping between owned levels is free. */
  owned: Record<string, number[]>;
  /** Highest easy ECU stage bought. */
  ecuStage: number;
  /** Pro-mode ECU unlocked. */
  pro: boolean;
  livery: Livery;
}

export type EngineSound = 'stock' | 'drag' | 'recording';

export interface SaveData {
  version: 3;
  settings: { shiftMode: ShiftMode; quality: Quality; devOverlay: boolean; carId: string; webgpu: boolean; freeParts: boolean; tutorialDone: boolean; /** The player chose the graphics level themselves; until then every launch starts on High. */ qualityPicked: boolean; /** Player car's engine voice: stock, or the loud drag-turbo profile (big whistle, air rush, open pipe). */ engineSound: EngineSound };
  best: Record<string, Timeslip>;
  runs: number;
  lastExportAt: number;
  cash: number;
  cars: Record<string, CarSave>;
  /** Cars the player owns (bought or the starter). */
  owned: string[];
  career: CareerProgress;
  /** Daily challenge paid out on this date (YYYY-MM-DD). */
  dailyDone: string | null;
}

const KEY = 'save';

export function defaultSave(): SaveData {
  return {
    version: 3,
    settings: { shiftMode: 'manual', quality: 'high', devOverlay: false, carId: CAREER.starterCar, webgpu: false, freeParts: false, tutorialDone: false, qualityPicked: false, engineSound: 'drag' },
    best: {},
    runs: 0,
    lastExportAt: Date.now(),
    cash: economyJson.startCash,
    cars: {},
    owned: [CAREER.starterCar],
    career: emptyProgress(),
    dailyDone: null,
  };
}

/** Older saves keep their settings, best times and builds; v1 had no cash, v2 no career. */
function migrate(d: Record<string, unknown>): SaveData | null {
  const base = defaultSave();
  if (d.version === 1 || d.version === 2 || d.version === 3) {
    const s = d as unknown as Partial<SaveData>;
    const settings = { ...base.settings, ...(s.settings ?? {}) };
    // Graphics start on High unless the player picked a level by hand (older saves stored automatic drops).
    if (!settings.qualityPicked) settings.quality = 'high';
    // Before the career, every car was free to drive: keep the one in use and any already built.
    const owned = s.owned ?? [...new Set([CAREER.starterCar, settings.carId, ...Object.keys(s.cars ?? {})])];
    return {
      ...base,
      ...s,
      version: 3,
      settings,
      cash: typeof s.cash === 'number' ? s.cash : base.cash,
      cars: s.cars ?? {},
      owned,
      career: { ...emptyProgress(), ...(s.career ?? {}) },
      dailyDone: s.dailyDone ?? null,
    };
  }
  return null;
}

export class SaveManager {
  data: SaveData = defaultSave();
  constructor(private readonly store: KeyValueStore) {}

  async load() {
    const d = await this.store.get<Record<string, unknown>>(KEY).catch(() => undefined);
    const m = d ? migrate(d) : null;
    if (m) this.data = m;
    return this.data;
  }

  async save() {
    await this.store.set(KEY, this.data).catch(() => undefined);
  }

  /** This car's build and looks, created stock on first use. */
  car(carId: string, paint: PaintSpec): CarSave {
    let c = this.data.cars[carId];
    if (!c) {
      c = { build: stockBuild(), owned: {}, ecuStage: 0, pro: false, livery: defaultLivery(paint) };
      this.data.cars[carId] = c;
    }
    // Fill fields added after the car was first saved.
    const d = defaultLivery(paint);
    c.livery = { ...d, ...c.livery, paint: { ...d.paint, ...c.livery?.paint } };
    c.build.health ??= {};
    return c;
  }

  /** Spend cash. Returns false (and spends nothing) if there is not enough. Free-parts mode never charges. */
  spend(amount: number): boolean {
    if (this.data.settings.freeParts || amount <= 0) return true;
    if (this.data.cash < amount) return false;
    this.data.cash -= amount;
    return true;
  }

  earn(amount: number) {
    this.data.cash += Math.max(0, Math.round(amount));
  }

  /** Record a run; returns true if it is a new personal best for that car. */
  recordRun(carId: string, slip: Timeslip): boolean {
    this.data.runs++;
    if (slip.redLight || slip.quarterS === null) return false;
    const best = this.data.best[carId];
    if (!best || best.quarterS === null || slip.quarterS < best.quarterS) {
      this.data.best[carId] = slip;
      return true;
    }
    return false;
  }

  exportJson(): string {
    return JSON.stringify({ app: 'drag-diesel', exportedAt: new Date().toISOString(), save: this.data }, null, 2);
  }

  importJson(text: string) {
    const parsed = JSON.parse(text) as { app?: string; save?: Record<string, unknown> };
    const m = parsed.app === 'drag-diesel' && parsed.save ? migrate(parsed.save) : null;
    if (!m) throw new Error('Not a Drag Diesel save file');
    this.data = m;
  }

  /** Remind about exporting every 7 days. */
  get exportDue(): boolean {
    return Date.now() - this.data.lastExportAt > 7 * 24 * 3600 * 1000;
  }
}
