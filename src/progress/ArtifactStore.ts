// Cross-device progress through the claude.ai artifact `db` capability.
//
// One small document per snippet in the viewer's private subtree:
//   data/users/<viewer id>/<snippet id>
// The store is only available when the app runs as a published claude.ai artifact that declares
// `capabilities: { db: {}, user: {} }`. Everywhere else `createArtifactStore()` returns null and the
// app keeps using the LocalStore alone.
//
// Guarantees:
// - one write at a time per document; a burst of saves for a snippet collapses to the latest value;
// - a write happens only when the record really differs from what the store last saw;
// - a transient failure re-queues the value and retries once after a short backoff; a later save for
//   the same snippet tries again;
// - a `set` that never settles is abandoned after a timeout instead of blocking the document forever;
// - the store never goes quiet silently: `status` is 'unavailable' whenever the last attempt failed
//   or the capability is gone, and Settings shows it.
import { sameRecord } from './merge';
import { emptyMap, type ProgressMap, type ProgressStore, type SnippetProgress } from './types';
import { sanitizeEntry, stripUnrevealedCorrectness } from './validate';

interface DocSnap {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}
interface DocRef {
  set(data: Record<string, unknown>): Promise<void>;
}
interface CollectionRef {
  doc(id: string): DocRef;
  limit(n: number): { get(): Promise<{ docs: DocSnap[] }> };
}
interface DbNamespace {
  collection(path: string): CollectionRef;
}
interface UserNamespace {
  id(): Promise<string | null>;
}
export interface ClaudeRuntime {
  use(name: 'db'): Promise<DbNamespace | null>;
  use(name: 'user'): Promise<UserNamespace | null>;
}

export type RemoteStatus = 'connecting' | 'synced' | 'unavailable';

export interface ArtifactStoreOptions {
  /** A `set` that has not settled after this long counts as a transient failure. */
  writeTimeoutMs?: number;
  /** Wait before the single automatic retry of a failed write or load. */
  backoffMs?: number;
}

const SEGMENT_OK = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
/** Codes after which writing can never succeed for this page load. */
const TERMINAL = new Set(['invalid_argument', 'not_granted', 'revoked', 'capability_disabled', 'capability_removed', 'quota_exceeded']);

function runtime(): ClaudeRuntime | null {
  try {
    const c = (globalThis as { claude?: unknown }).claude as ClaudeRuntime | undefined;
    return c && typeof c.use === 'function' ? c : null;
  } catch {
    return null;
  }
}

async function openCollection(rt: ClaudeRuntime): Promise<CollectionRef | null> {
  const [db, user] = await Promise.all([rt.use('db'), rt.use('user')]);
  if (!db || !user) return null;
  const uid = await user.id();
  if (!uid || !SEGMENT_OK.test(uid)) return null;
  return db.collection(`data/users/${uid}`);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('artifact db write timed out'), { code: 'timeout' })), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e as Error);
      },
    );
  });
}

export class ArtifactStore implements ProgressStore {
  private readonly ready: Promise<CollectionRef | null>;
  /** Latest value waiting to be written, per snippet. A burst of saves collapses to one write. */
  private readonly pending = new Map<string, SnippetProgress>();
  /** Snippets with a write loop running: the db allows one write at a time per document. */
  private readonly writing = new Set<string>();
  /** What the store is known to hold per snippet (from load or a successful write). */
  private readonly known = new Map<string, SnippetProgress>();
  /** Snippets whose last write attempt failed. */
  private readonly failed = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly writeTimeoutMs: number;
  private readonly backoffMs: number;
  private disabled = false;
  private loaded = false;
  private state: RemoteStatus = 'connecting';

  constructor(rt: ClaudeRuntime, opts: ArtifactStoreOptions = {}) {
    this.writeTimeoutMs = opts.writeTimeoutMs ?? 10_000;
    this.backoffMs = opts.backoffMs ?? 1_500;
    this.ready = openCollection(rt).catch(() => null);
  }

  get status(): RemoteStatus {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(next: RemoteStatus): void {
    if (this.state === next) return;
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  private refreshStatus(): void {
    if (this.disabled) this.setStatus('unavailable');
    else if (!this.loaded) this.setStatus(this.failed.size > 0 ? 'unavailable' : 'connecting');
    else this.setStatus(this.failed.size > 0 ? 'unavailable' : 'synced');
  }

  /** Reads every document. Retries once after a backoff; rejects (status 'unavailable') if both fail. */
  async load(): Promise<ProgressMap> {
    const col = await this.ready;
    if (!col) {
      this.disabled = true;
      this.refreshStatus();
      throw new Error('artifact db unavailable');
    }
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await wait(this.backoffMs);
      try {
        const snap = await col.limit(1000).get();
        const out = emptyMap();
        for (const d of snap.docs) {
          if (!d.exists || !SEGMENT_OK.test(d.id)) continue;
          const entry = sanitizeEntry(d.data());
          if (entry) {
            out[d.id] = entry;
            this.known.set(d.id, entry);
          }
        }
        this.loaded = true;
        this.refreshStatus();
        return out;
      } catch (e) {
        lastError = e;
        const code = (e as { code?: string } | null)?.code;
        if (code && TERMINAL.has(code)) {
          this.disabled = true;
          break;
        }
      }
    }
    this.setStatus('unavailable');
    throw lastError instanceof Error ? lastError : new Error('artifact db load failed');
  }

  async save(id: string, p: SnippetProgress): Promise<void> {
    if (this.disabled || !SEGMENT_OK.test(id)) return;
    const clean = stripUnrevealedCorrectness(p);
    // Writes only on real change.
    if (!this.pending.has(id) && !this.failed.has(id) && sameRecord(this.known.get(id), clean)) return;
    this.pending.set(id, clean);
    if (this.writing.has(id)) return;
    this.writing.add(id);
    try {
      const col = await this.ready;
      if (!col) {
        this.disabled = true;
        return;
      }
      let retried = false;
      for (let next = this.pending.get(id); next && !this.disabled; next = this.pending.get(id)) {
        this.pending.delete(id);
        try {
          await withTimeout(col.doc(id).set(JSON.parse(JSON.stringify(next)) as Record<string, unknown>), this.writeTimeoutMs);
          this.known.set(id, next);
          this.failed.delete(id);
          retried = false;
          this.refreshStatus();
          // The store is reachable again: give snippets whose earlier write failed another go.
          for (const other of [...this.failed]) {
            const queued = this.pending.get(other);
            if (other !== id && queued && !this.writing.has(other)) void this.save(other, queued);
          }
        } catch (e) {
          const code = (e as { code?: string } | null)?.code;
          // A view-only viewer, a revoked grant or a full store cannot be fixed by retrying.
          if (code && TERMINAL.has(code)) {
            this.disabled = true;
            break;
          }
          // Transient: put the value back unless a newer one arrived meanwhile, then retry once.
          if (!this.pending.has(id)) this.pending.set(id, next);
          this.failed.add(id);
          this.refreshStatus();
          if (retried) break; // still queued: the next save() for this snippet, or the next load, picks it up
          retried = true;
          await wait(this.backoffMs);
        }
      }
    } finally {
      this.writing.delete(id);
      if (this.disabled) {
        this.pending.clear();
        this.refreshStatus();
      }
    }
  }
}

/** Returns the synced store when the page runs inside the claude.ai artifact runtime, else null. */
export function createArtifactStore(): ArtifactStore | null {
  const rt = runtime();
  return rt ? new ArtifactStore(rt) : null;
}
