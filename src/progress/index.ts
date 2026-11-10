import { createArtifactStore, type RemoteStatus } from './ArtifactStore';
import { LocalStore } from './LocalStore';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';

export type { AnswerRecord, ProgressMap, ProgressStore, SnippetProgress, SyncStatus } from './types';
export { LocalStore } from './LocalStore';
export { mergeProgress } from './merge';

/** The always-available store. The optional members let the UI stay honest and tabs converge. */
export interface LocalProgressStore extends ProgressStore {
  readonly persistent?: boolean;
  subscribe?(listener: (map: ProgressMap) => void): () => void;
}

/** A synced store. `status` and `subscribe` feed the sync line in Settings. */
export interface RemoteProgressStore extends ProgressStore {
  readonly status?: RemoteStatus;
  subscribe?(listener: () => void): () => void;
  /** Called with the merged record when a read-before-write found newer data in the store. */
  onRecord?(listener: (id: string, record: SnippetProgress) => void): () => void;
}

export interface ProgressStores {
  local: LocalProgressStore;
  remote: RemoteProgressStore | null;
}

/**
 * ============================== SYNC SEAM ==============================
 * The single place the app obtains its stores.
 *
 * `local` is always the LocalStore: the app renders from it immediately. `remote` is the claude.ai
 * artifact db store (ArtifactStore.ts) when the page runs inside that runtime, else null. The two
 * are combined in src/progress/state.ts: local first, then the remote map is merged in whenever it
 * arrives (no timeout, nothing discarded), and every change is written to both.
 * To sync through something else, return any ProgressStore as `remote` here.
 * =======================================================================
 */
export function createProgressStores(): ProgressStores {
  return { local: new LocalStore(), remote: createArtifactStore() };
}
