import { createSafeStorage, type KeyValue } from '../lib/storage';
import { mergeProgress, mergeRecord } from './merge';
import { emptyMap, type ProgressMap, type ProgressStore, type SnippetProgress } from './types';
import { sanitizeMap, stripUnrevealedCorrectness } from './validate';

export const LOCAL_PROGRESS_KEY = 'crg.progress.v1';

/**
 * Default store: one JSON document in localStorage.
 *
 * - Every write first re-reads storage and merges, so a second tab (whose in-memory copy is stale)
 *   can never overwrite what the first tab saved.
 * - `subscribe` relays the browser's `storage` event, so open tabs converge without a reload.
 * - `saveMany` writes any number of records with one serialisation.
 * - Every storage call is guarded. When storage is missing, blocked or full the app keeps working
 *   from memory and `persistent` turns false so the UI can say so.
 */
export class LocalStore implements ProgressStore {
  private cache: ProgressMap = emptyMap();

  constructor(private readonly storage: KeyValue = createSafeStorage(), private readonly key: string = LOCAL_PROGRESS_KEY) {}

  get persistent(): boolean {
    return this.storage.persistent;
  }

  async load(): Promise<ProgressMap> {
    this.cache = mergeProgress(this.cache, this.readStorage());
    return mergeProgress(this.cache, emptyMap());
  }

  async save(id: string, p: SnippetProgress): Promise<void> {
    const one = emptyMap();
    one[id] = p;
    this.write(one);
  }

  async saveMany(records: ProgressMap): Promise<void> {
    if (Object.keys(records).length > 0) this.write(records);
  }

  /** Calls back with the merged map whenever another tab writes progress. Returns an unsubscribe. */
  subscribe(listener: (map: ProgressMap) => void): () => void {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== this.key) return;
      listener(this.readStorage());
    };
    try {
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    } catch {
      return () => undefined;
    }
  }

  private write(records: ProgressMap): void {
    // Re-read first: another tab may have written since this one last looked.
    let next = mergeProgress(this.cache, this.readStorage());
    for (const id of Object.keys(records)) {
      const incoming = records[id];
      if (!incoming) continue;
      const clean = stripUnrevealedCorrectness(incoming);
      const prev = next[id];
      next[id] = prev ? mergeRecord(prev, clean) : clean;
    }
    next = mergeProgress(next, emptyMap());
    this.cache = next;
    this.storage.set(this.key, JSON.stringify(next));
  }

  private readStorage(): ProgressMap {
    let parsed: unknown = null;
    try {
      const text = this.storage.get(this.key);
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return sanitizeMap(parsed).progress;
  }
}
