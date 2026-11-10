import { LocalStore } from './LocalStore';
import { changedIds, mergeProgress } from './merge';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';

export type { AnswerRecord, ProgressMap, ProgressStore, SnippetProgress } from './types';
export { LocalStore } from './LocalStore';
export { mergeProgress } from './merge';

/**
 * Composes the always-available local store with a remote (synced) store.
 *
 * - load(): reads both, merges last-write-wins per snippet, and writes each side the records it
 *   was missing. If the remote fails or takes longer than `timeoutMs`, local progress is returned.
 * - save(): writes local first (awaited), then remote best-effort. A remote failure never rejects.
 */
export function composeStores(local: ProgressStore, remote: ProgressStore, timeoutMs = 4000): ProgressStore {
  return {
    async load(): Promise<ProgressMap> {
      const localMap = await local.load();
      let remoteMap: ProgressMap;
      try {
        remoteMap = await Promise.race([
          remote.load(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('remote progress store timed out')), timeoutMs)),
        ]);
      } catch {
        return localMap;
      }
      const merged = mergeProgress(localMap, remoteMap);
      for (const id of changedIds(localMap, merged)) {
        const p = merged[id];
        if (p) await local.save(id, p);
      }
      for (const id of changedIds(remoteMap, merged)) {
        const p = merged[id];
        if (p) void remote.save(id, p).catch(() => undefined);
      }
      return merged;
    },
    async save(id: string, p: SnippetProgress): Promise<void> {
      await local.save(id, p);
      void remote.save(id, p).catch(() => undefined);
    },
  };
}

/**
 * ============================== SYNC SEAM ==============================
 * The single place the app obtains its ProgressStore.
 *
 * Today this returns the LocalStore on its own. To add cross-device sync (for example the
 * claude.ai artifact db store with documents under data/users/<id>/progress), build a
 * ProgressStore for it and return `composeStores(local, remote)` instead:
 *
 *   const remote = createArtifactStore();          // implements ProgressStore
 *   return remote ? composeStores(local, remote) : local;
 *
 * Nothing else in the app needs to change: screens only ever see the ProgressStore interface
 * through src/progress/state.ts.
 * =======================================================================
 */
export function createProgressStore(): ProgressStore {
  const local = new LocalStore();
  const remote: ProgressStore | null = null; // <-- plug the synced store in here
  return remote ? composeStores(local, remote) : local;
}
