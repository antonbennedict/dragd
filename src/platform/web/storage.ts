import type { KeyValueStore } from '../types';

const DB = 'drag-diesel';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** IndexedDB key-value store. Falls back to memory if IndexedDB is unavailable (private mode quirks). */
export class IdbStore implements KeyValueStore {
  private db: Promise<IDBDatabase | null>;
  private mem = new Map<string, unknown>();

  constructor() {
    this.db = open().catch(() => null);
  }

  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
    const db = await this.db;
    if (!db) return undefined;
    return new Promise((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (!(await this.db)) return this.mem.get(key) as T | undefined;
    return (await this.tx<T>('readonly', (s) => s.get(key) as IDBRequest<T>)) ?? undefined;
  }

  async set<T>(key: string, value: T): Promise<void> {
    if (!(await this.db)) { this.mem.set(key, value); return; }
    await this.tx('readwrite', (s) => s.put(value, key));
  }

  async keys(): Promise<string[]> {
    if (!(await this.db)) return [...this.mem.keys()];
    return ((await this.tx('readonly', (s) => s.getAllKeys())) ?? []).map(String);
  }

  async persist(): Promise<boolean> {
    try {
      if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
      return (await navigator.storage?.persist?.()) ?? false;
    } catch {
      return false;
    }
  }
}
