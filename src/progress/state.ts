// In-memory view of progress for the UI.
//
// Startup: the LocalStore is read first and the app renders from it straight away. If a synced store
// exists its map is merged in whenever it arrives, however late, and each side is then written the
// records it was missing. Because the merge is monotone, a late or stale copy can never destroy
// anything.
import { useSyncExternalStore } from 'react';
import { createClock, observeRecord, type Clock } from './clock';
import { createProgressStores, type ProgressStores } from './index';
import { changedIds, mergeProgress, mergeRecord, sameRecord } from './merge';
import { emptyMap, isAnswered, type AnswerRecord, type ProgressMap, type SnippetProgress, type SyncStatus } from './types';

let stores: ProgressStores | null = null;
let map: ProgressMap = emptyMap();
let loaded = false;
let persistent = true;
let sync: SyncStatus = 'local';
let unsubscribers: (() => void)[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
/** Hybrid logical clock: every change time comes from here, and it sees every record that arrives. */
let clock: Clock = createClock();

function observeMap(incoming: ProgressMap): void {
  for (const id of Object.keys(incoming)) {
    const p = incoming[id];
    if (p) observeRecord(clock, p);
  }
  clock.commit();
}

function setInfo(next: { persistent?: boolean; sync?: SyncStatus }): void {
  const p = next.persistent ?? persistent;
  const s = next.sync ?? sync;
  if (p === persistent && s === sync) return;
  persistent = p;
  sync = s;
  info = { persistent, sync };
  emit();
}

function withRecord(base: ProgressMap, id: string, p: SnippetProgress): ProgressMap {
  const next = emptyMap();
  Object.assign(next, base);
  next[id] = p;
  return next;
}

/** Folds a map that arrived from elsewhere (another tab, the synced store, an import) into memory. */
function absorb(incoming: ProgressMap): string[] {
  observeMap(incoming);
  const merged = mergeProgress(map, incoming);
  const changed = changedIds(map, merged);
  if (changed.length > 0) {
    map = merged;
    emit();
  }
  return changed;
}

const REMOTE_REFRESH_MS = 60_000;
let lastRemoteSync = 0;
/**
 * Nothing is written to the synced store until it has been read once. A write before that would
 * replace a document this tab has not seen yet (one document per snippet, last write wins on the
 * server), which is exactly how another device's reveal could be lost. After the first merge the
 * write-back below sends everything the store is missing, including changes made while it loaded.
 */
let remoteRead = false;

/** True while a read of the synced store is in flight: a second one is never stacked on top. */
let remoteSyncing = false;

async function syncRemote(s: ProgressStores): Promise<void> {
  const remote = s.remote;
  if (!remote || remoteSyncing) return;
  remoteSyncing = true;
  lastRemoteSync = Date.now();
  let remoteMap: ProgressMap;
  try {
    remoteMap = await remote.load();
  } catch {
    if (stores === s) {
      setInfo({ sync: 'unavailable' });
      lastRemoteSync = 0; // a failed or timed-out read is retried on the next focus / visible, not a minute later
    }
    return;
  } finally {
    remoteSyncing = false;
  }
  if (stores !== s) return;
  remoteRead = true;
  // Merge against what is in memory *now*: anything done while the remote was loading is kept.
  const changedLocally = absorb(remoteMap);
  if (changedLocally.length > 0) {
    const toLocal = emptyMap();
    for (const id of changedLocally) {
      const p = map[id];
      if (p) toLocal[id] = p;
    }
    await saveLocalMany(s, toLocal);
  }
  for (const id of changedIds(remoteMap, map)) {
    const p = map[id];
    if (p) void remote.save(id, p).catch(() => undefined);
  }
  setInfo({ sync: remote.status ?? 'synced' });
}

async function saveLocalMany(s: ProgressStores, records: ProgressMap): Promise<void> {
  try {
    if (s.local.saveMany) await s.local.saveMany(records);
    else for (const id of Object.keys(records)) await s.local.save(id, records[id]!);
  } catch {
    // The local store never rejects by design; a custom one might.
  }
  if (stores === s) setInfo({ persistent: s.local.persistent ?? true });
}

export async function initProgress(s: ProgressStores = createProgressStores()): Promise<void> {
  unsubscribers.forEach((u) => u());
  unsubscribers = [];
  stores = s;
  remoteRead = false;
  setInfo({ sync: s.remote ? 'connecting' : 'local', persistent: s.local.persistent ?? true });
  let fromLocal: ProgressMap = emptyMap();
  try {
    fromLocal = await s.local.load();
  } catch {
    fromLocal = emptyMap();
  }
  if (stores !== s) return; // superseded by a later init (tests)
  observeMap(fromLocal);
  map = mergeProgress(map, fromLocal);
  loaded = true;
  emit();
  // Other tabs: fold their writes in as they happen.
  if (s.local.subscribe) unsubscribers.push(s.local.subscribe((incoming) => stores === s && absorb(incoming)));
  if (s.remote?.subscribe) {
    const remote = s.remote;
    unsubscribers.push(remote.subscribe!(() => stores === s && remote.status && setInfo({ sync: remote.status })));
  }
  // The synced store reads each document before it writes it. When that read finds something this
  // tab had not seen (another device's reveal, note, ...), the merged record comes back here.
  if (s.remote?.onRecord) {
    unsubscribers.push(
      s.remote.onRecord((id, record) => {
        if (stores !== s) return;
        const incoming = emptyMap();
        incoming[id] = record;
        if (absorb(incoming).length > 0) {
          const merged = emptyMap();
          merged[id] = map[id]!;
          void saveLocalMany(s, merged);
        }
      }),
    );
  }
  // The synced store is never waited for: it is merged in when (and if) it answers.
  void syncRemote(s);
  // A tab that stays open for hours would otherwise never see what other devices wrote. Coming back
  // to the tab re-reads the synced store (at most once a minute) and merges it.
  if (s.remote) {
    const onVisible = () => {
      if (stores !== s || document.visibilityState !== 'visible' || Date.now() - lastRemoteSync < REMOTE_REFRESH_MS) return;
      void syncRemote(s);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    unsubscribers.push(() => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    });
  }
}

function persist(id: string, p: SnippetProgress): void {
  const s = stores;
  if (!s) return;
  void s.local
    .save(id, p)
    .catch(() => undefined)
    .then(() => stores === s && setInfo({ persistent: s.local.persistent ?? true }));
  if (remoteRead) void s.remote?.save(id, p).catch(() => undefined);
}


/** Applies a change to one record. `change` receives the previous record and the current time. */
function mutate(id: string, change: (prev: SnippetProgress | undefined, now: string) => SnippetProgress | null): void {
  const prev = map[id];
  // Later than the wall clock AND later than every change this device has seen (clock.ts), so a
  // change made after seeing another one always wins over it, even with a slow clock.
  const now = clock.stamp();
  const proposed = change(prev, now);
  if (!proposed) return;
  // Going through the merge keeps every mutation monotone, whatever the caller built.
  const next = prev ? mergeRecord(prev, proposed) : proposed;
  if (sameRecord(prev, next)) return;
  clock.commit();
  map = withRecord(map, id, next);
  emit();
  persist(id, next);
}

const base = (prev: SnippetProgress | undefined, now: string): SnippetProgress => ({ ...(prev ?? { status: 'opened' as const }), updatedAt: now });

/** Creates the "opened" record on a first visit. Opening an existing record writes nothing. */
export function ensureOpened(id: string): void {
  mutate(id, (prev, now) => (prev ? null : { status: 'opened', updatedAt: now }));
}

export function setBookmark(id: string, bookmarked: boolean): void {
  mutate(id, (prev, now) => ({ ...base(prev, now), bookmarked, bookmarkedAt: now }));
}

export function setNote(id: string, note: string): void {
  mutate(id, (prev, now) => ((prev?.note ?? '') === note ? null : { ...base(prev, now), note, noteAt: now }));
}

/** Locks an answer in before reveal. Only the value is stored: correctness is not known to storage yet. */
export function lockAnswer(id: string, qid: string, value: unknown): void {
  mutate(id, (prev, now) => ({ ...base(prev, now), answers: { ...prev?.answers, [qid]: { value, at: now } } }));
}

/** "Change answer": leaves a tombstone so the unlock also reaches other tabs and devices. */
export function unlockAnswer(id: string, qid: string): void {
  mutate(id, (prev, now) => (isAnswered(prev?.answers?.[qid]) ? { ...base(prev, now), answers: { ...prev?.answers, [qid]: { cleared: true, at: now } } } : null));
}

/**
 * Reveals a snippet. `answers` holds the final value (and, where it can be checked, the verdict) for
 * each answered question; this is the first moment correctness is written anywhere.
 */
export function revealSnippet(id: string, answers: Record<string, { value: unknown; correct?: boolean }>): void {
  mutate(id, (prev, now) => {
    const merged: Record<string, AnswerRecord> = { ...prev?.answers };
    // Every answered question is finalised at the reveal: stamped with the reveal time and marked
    // final, so an unlock made elsewhere (before or after, on a device that had not seen the reveal)
    // can never strip it.
    for (const [qid, a] of Object.entries(answers)) {
      merged[qid] = a.correct === undefined ? { value: a.value, final: true, at: now } : { value: a.value, correct: a.correct, final: true, at: now };
    }
    return { ...base(prev, now), status: 'revealed', ...(Object.keys(merged).length > 0 ? { answers: merged } : {}) };
  });
}

/**
 * Records verdicts on a revealed snippet: the learner's self-grade of a short answer (`stamp` true,
 * a new change) or verdicts recomputed for answers that arrived from another device without one
 * (`stamp` false: same change time, so every device converges on the same record).
 */
export function gradeAnswers(id: string, grades: Record<string, boolean>, stamp: boolean): void {
  mutate(id, (prev, now) => {
    if (!prev || prev.status !== 'revealed' || !prev.answers) return null;
    const answers: Record<string, AnswerRecord> = { ...prev.answers };
    let touched = false;
    for (const [qid, correct] of Object.entries(grades)) {
      const a = answers[qid];
      if (!isAnswered(a) || (a.correct === correct && !stamp)) continue;
      answers[qid] = { value: a.value, correct, final: true, at: stamp ? now : a.at };
      touched = true;
    }
    if (!touched) return null;
    return { ...prev, answers, updatedAt: stamp ? now : prev.updatedAt };
  });
}

/** Merges imported records into current progress with one storage write. Returns how many records changed. */
export function importProgress(incoming: ProgressMap): number {
  const changed = absorb(incoming);
  const s = stores;
  if (s && changed.length > 0) {
    const records = emptyMap();
    for (const id of changed) {
      const p = map[id];
      if (p) records[id] = p;
    }
    void saveLocalMany(s, records);
    for (const id of changed) {
      const p = map[id];
      if (p && remoteRead) void s.remote?.save(id, p).catch(() => undefined);
    }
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

export interface StorageInfo {
  /** False when progress only lives in memory (storage blocked, missing or full). */
  persistent: boolean;
  sync: SyncStatus;
}
let info: StorageInfo = { persistent, sync };
const getInfo = () => info;
export function useStorageInfo(): StorageInfo {
  return useSyncExternalStore(subscribe, getInfo, getInfo);
}
export function getStorageInfo(): StorageInfo {
  return info;
}

export function resetProgressForTest(): void {
  unsubscribers.forEach((u) => u());
  unsubscribers = [];
  stores = null;
  remoteRead = false;
  remoteSyncing = false;
  lastRemoteSync = 0;
  clock = createClock();
  map = emptyMap();
  loaded = false;
  persistent = true;
  sync = 'local';
  info = { persistent, sync };
  emit();
}
