// In-memory view of progress for the UI, backed by whatever ProgressStore createProgressStore() returns.
import { useSyncExternalStore } from 'react';
import { createProgressStore } from './index';
import { changedIds, mergeProgress } from './merge';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';

let store: ProgressStore | null = null;
let map: ProgressMap = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function initProgress(s: ProgressStore = createProgressStore()): Promise<void> {
  store = s;
  let fromStore: ProgressMap = {};
  try {
    fromStore = await s.load();
  } catch {
    fromStore = {};
  }
  if (store !== s) return; // superseded by a later init (tests)
  // Anything recorded while the store was loading is kept (last write wins).
  map = mergeProgress(map, fromStore);
  loaded = true;
  emit();
}

function persist(id: string, p: SnippetProgress): void {
  void store?.save(id, p).catch(() => undefined);
}

export type ProgressPatch = Partial<Omit<SnippetProgress, 'updatedAt'>>;

/** Creates or updates one snippet's record. A revealed snippet never goes back to opened. */
export function updateProgress(id: string, patch: ProgressPatch | ((prev: SnippetProgress | undefined) => ProgressPatch)): void {
  const prev = map[id];
  const resolved = typeof patch === 'function' ? patch(prev) : patch;
  const next: SnippetProgress = { status: 'opened', ...prev, ...resolved, updatedAt: new Date().toISOString() };
  if (prev?.status === 'revealed') next.status = 'revealed';
  if (!next.bookmarked) delete next.bookmarked;
  if (!next.note) delete next.note;
  map = { ...map, [id]: next };
  emit();
  persist(id, next);
}

/** Merges imported records into current progress. Returns how many records changed. */
export function importProgress(incoming: ProgressMap): number {
  const merged = mergeProgress(map, incoming);
  const changed = changedIds(map, merged);
  map = merged;
  emit();
  for (const id of changed) {
    const p = merged[id];
    if (p) persist(id, p);
  }
  return changed.length;
}

export function getProgress(): ProgressMap {
  return map;
}
export function isProgressLoaded(): boolean {
  return loaded;
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useProgress(): ProgressMap {
  return useSyncExternalStore(subscribe, getProgress, getProgress);
}
export function useProgressLoaded(): boolean {
  return useSyncExternalStore(subscribe, isProgressLoaded, isProgressLoaded);
}

export function resetProgressForTest(): void {
  store = null;
  map = {};
  loaded = false;
  emit();
}
