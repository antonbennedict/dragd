import type { Timeslip } from '../sim/timing';
import type { KeyValueStore } from '../platform/types';

export type ShiftMode = 'auto' | 'manual';
export type Quality = 'low' | 'medium' | 'high';

export interface SaveData {
  version: 1;
  settings: { shiftMode: ShiftMode; quality: Quality; devOverlay: boolean; carId: string; webgpu: boolean };
  best: Record<string, Timeslip>;
  runs: number;
  lastExportAt: number;
}

const KEY = 'save';

export function defaultSave(): SaveData {
  return {
    version: 1,
    settings: { shiftMode: 'manual', quality: 'medium', devOverlay: false, carId: 'fortuner_1kd', webgpu: false },
    best: {},
    runs: 0,
    lastExportAt: Date.now(),
  };
}

export class SaveManager {
  data: SaveData = defaultSave();
  constructor(private readonly store: KeyValueStore) {}

  async load() {
    const d = await this.store.get<SaveData>(KEY).catch(() => undefined);
    if (d && d.version === 1) this.data = { ...defaultSave(), ...d, settings: { ...defaultSave().settings, ...d.settings } };
    return this.data;
  }

  async save() {
    await this.store.set(KEY, this.data).catch(() => undefined);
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
    const parsed = JSON.parse(text) as { app?: string; save?: SaveData };
    if (parsed.app !== 'drag-diesel' || !parsed.save || parsed.save.version !== 1) throw new Error('Not a Drag Diesel save file');
    this.data = { ...defaultSave(), ...parsed.save };
  }

  /** Remind about exporting every 7 days. */
  get exportDue(): boolean {
    return Date.now() - this.data.lastExportAt > 7 * 24 * 3600 * 1000;
  }
}
