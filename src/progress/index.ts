import { createArtifactStore } from './ArtifactStore';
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
 * LocalStore always; composed with the claude.ai artifact db store (ArtifactStore.ts) when the
 * page runs inside that runtime. Screens only ever see the ProgressStore interface through
 * src/progress/state.ts.
 * =======================================================================
 */
export function createProgressStore(): ProgressStore {
  const local = new LocalStore();
  // Inside a published claude.ai artifact this is the db-backed store; anywhere else it is null.
  // The runtime can take several seconds to answer, so the remote load gets a longer timeout.
  const remote = createArtifactStore();
  return remote ? composeStores(local, remote, 8000) : local;
}
