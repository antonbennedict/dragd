// Small interfaces so storage, audio session and lifecycle can be swapped for Capacitor later.

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  keys(): Promise<string[]>;
  /** Ask the browser not to evict our data. Returns whether it was granted. */
  persist(): Promise<boolean>;
}

export interface AudioSessionControl {
  /** Play even when the silent switch is on (iOS 17+ Safari). No-op where unsupported. */
  setPlayback(): void;
}

export interface Lifecycle {
  onHidden(cb: () => void): void;
  onVisible(cb: () => void): void;
}

export interface Haptics {
  /** Best effort; iOS Safari has no vibration API, so this usually does nothing. */
  pulse(ms: number): void;
}
