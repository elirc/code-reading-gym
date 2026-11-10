import { createSafeStorage, type KeyValue } from '../lib/storage';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';
import { sanitizeMap } from './validate';

export const LOCAL_PROGRESS_KEY = 'crg.progress.v1';

/**
 * Default store: one JSON document in localStorage.
 * Every storage call is guarded, so when storage is missing or throws (sandboxed iframe,
 * private mode, quota) the app keeps working from memory for the session.
 */
export class LocalStore implements ProgressStore {
  private cache: ProgressMap | null = null;

  constructor(private readonly storage: KeyValue = createSafeStorage(), private readonly key: string = LOCAL_PROGRESS_KEY) {}

  async load(): Promise<ProgressMap> {
    return { ...this.read() };
  }

  async save(id: string, p: SnippetProgress): Promise<void> {
    const map = this.read();
    map[id] = p;
    this.storage.set(this.key, JSON.stringify(map));
  }

  private read(): ProgressMap {
    if (this.cache) return this.cache;
    let parsed: unknown = null;
    try {
      const text = this.storage.get(this.key);
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    this.cache = sanitizeMap(parsed).progress;
    return this.cache;
  }
}
