// Cross-device progress through the claude.ai artifact `db` capability.
//
// One small document per snippet in the viewer's private subtree:
//   data/users/<viewer id>/<snippet id>
// The store is only available when the app runs as a published claude.ai artifact that declares
// `capabilities: { db: {}, user: {} }`. Everywhere else `createArtifactStore()` returns null and the
// app keeps using the LocalStore alone.
//
// Guarantees:
// - READ BEFORE WRITE. Every write to a document first reads it, merges what it finds with the value
//   to be written (the same monotone merge as everywhere else) and writes the merge. A tab that has
//   been open since before another device wrote can therefore never replace that device's record,
//   least of all with the bare "opened" record of a mere visit. If the read found something new,
//   the merged record is handed back through onRecord() so the app shows and keeps it.
// - ONE GLOBAL QUEUE. All documents share one queue with at most `concurrency` (3) operations in
//   flight. One write at a time per document; a burst of saves for a snippet collapses to the
//   latest value; a write happens only when the document would really change.
// - BACKOFF. A transient failure (including `resource_exhausted`) retries that document after an
//   exponential backoff with jitter, capped at 30 s, while holding its queue slot, so a struggling
//   store sees fewer requests, not a synchronized herd. After `maxAttempts` the document is parked:
//   still queued in memory, status 'unavailable'. Parked documents re-enter the same queue (three at
//   a time, never all at once) when any write or load next succeeds, or when they are saved again.
// - TIME LIMITS. A `get` or `set` that has not settled after `timeoutMs` (10 s) counts as a
//   transient failure, and so does the initial load of the collection.
// - NEVER SILENT. `status` is 'unavailable' whenever the last attempt failed or the capability is
//   gone, and Settings shows it.
import { mergeRecord, sameRecord } from './merge';
import { emptyMap, type ProgressMap, type ProgressStore, type SnippetProgress } from './types';
import { sanitizeEntry, stripUnrevealedCorrectness } from './validate';

interface DocSnap {
  id?: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}
interface DocRef {
  get?(): Promise<DocSnap>;
  set(data: Record<string, unknown>): Promise<void>;
}
interface CollectionRef {
  doc(id: string): DocRef;
  limit(n: number): { get(): Promise<{ docs: (DocSnap & { id: string })[] }> };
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
  /** Time limit for one get, one set and the collection load. */
  timeoutMs?: number;
  /** @deprecated use timeoutMs */
  writeTimeoutMs?: number;
  /** Base of the exponential backoff. */
  backoffMs?: number;
  /** Ceiling of the backoff. */
  maxBackoffMs?: number;
  /** Tries per document before it is parked. */
  maxAttempts?: number;
  /** Operations in flight across all documents. */
  concurrency?: number;
  /** Injectable for tests; must return [0, 1). */
  random?: () => number;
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

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`artifact db ${what} timed out`), { code: 'timeout' })), ms);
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

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

export class ArtifactStore implements ProgressStore {
  private readonly ready: Promise<CollectionRef | null>;
  /** Latest value waiting to be written, per snippet. A burst of saves collapses to one write. */
  private readonly pending = new Map<string, SnippetProgress>();
  /** Snippets waiting for a queue slot, in order. */
  private readonly queue: string[] = [];
  private readonly queued = new Set<string>();
  /** Snippets with an operation in flight (at most `concurrency`, and one per document). */
  private readonly active = new Set<string>();
  /** Snippets that used up their attempts; their value stays in `pending`. */
  private readonly parked = new Set<string>();
  /** What the store is known to hold per snippet (from load, a read-before-write or a write). */
  private readonly known = new Map<string, SnippetProgress>();
  private readonly waiters = new Map<string, (() => void)[]>();
  private readonly listeners = new Set<() => void>();
  private readonly recordListeners = new Set<(id: string, record: SnippetProgress) => void>();
  private readonly timeoutMs: number;
  private readonly backoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxAttempts: number;
  private readonly concurrency: number;
  private readonly random: () => number;
  private disabled = false;
  private loaded = false;
  private loadFailed = false;
  private state: RemoteStatus = 'connecting';

  constructor(rt: ClaudeRuntime, opts: ArtifactStoreOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? opts.writeTimeoutMs ?? 10_000;
    this.backoffMs = opts.backoffMs ?? 1_000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
    this.maxAttempts = opts.maxAttempts ?? 4;
    this.concurrency = opts.concurrency ?? 3;
    this.random = opts.random ?? Math.random;
    this.ready = openCollection(rt).catch(() => null);
  }

  get status(): RemoteStatus {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called with the merged record whenever a read-before-write finds data this tab had not seen. */
  onRecord(listener: (id: string, record: SnippetProgress) => void): () => void {
    this.recordListeners.add(listener);
    return () => this.recordListeners.delete(listener);
  }

  private setStatus(next: RemoteStatus): void {
    if (this.state === next) return;
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  private refreshStatus(): void {
    if (this.disabled || this.loadFailed || this.parked.size > 0) this.setStatus('unavailable');
    else this.setStatus(this.loaded ? 'synced' : 'connecting');
  }

  /** Exponential backoff with jitter: between half of and the whole of min(cap, base * 2^(n-1)). */
  private backoff(attempt: number): number {
    const ceiling = Math.min(this.maxBackoffMs, this.backoffMs * 2 ** (attempt - 1));
    return ceiling / 2 + this.random() * (ceiling / 2);
  }

  /**
   * Reads every document, with a time limit. One retry after a backoff; rejects (status
   * 'unavailable') if both fail. The app calls it again when the tab is next focused or shown.
   */
  async load(): Promise<ProgressMap> {
    let col: CollectionRef | null;
    try {
      col = await withTimeout(this.ready, this.timeoutMs, 'connection');
    } catch (e) {
      this.loadFailed = true;
      this.refreshStatus();
      throw e;
    }
    if (!col) {
      this.disabled = true;
      this.refreshStatus();
      throw new Error('artifact db unavailable');
    }
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) await wait(this.backoff(1));
      try {
        const snap = await withTimeout(col.limit(1000).get(), this.timeoutMs, 'load');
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
        this.loadFailed = false;
        this.refreshStatus();
        this.unpark();
        return out;
      } catch (e) {
        lastError = e;
        const code = codeOf(e);
        if (code && TERMINAL.has(code)) {
          this.disabled = true;
          break;
        }
      }
    }
    this.loadFailed = true;
    this.refreshStatus();
    throw lastError instanceof Error ? lastError : new Error('artifact db load failed');
  }

  /** Resolves when this snippet has been written, parked after repeated failures, or sync is off. */
  save(id: string, p: SnippetProgress): Promise<void> {
    if (this.disabled || !SEGMENT_OK.test(id)) return Promise.resolve();
    const clean = stripUnrevealedCorrectness(p);
    // Nothing to do when the store already holds exactly this and nothing is in the works.
    if (!this.pending.has(id) && !this.active.has(id) && sameRecord(this.known.get(id), clean)) return Promise.resolve();
    this.pending.set(id, clean);
    this.parked.delete(id); // a new save gives a parked document a fresh set of attempts
    const done = new Promise<void>((resolve) => {
      const list = this.waiters.get(id) ?? [];
      list.push(resolve);
      this.waiters.set(id, list);
    });
    this.enqueue(id);
    return done;
  }

  private enqueue(id: string): void {
    if (this.active.has(id) || this.queued.has(id)) return; // the running loop will pick the new value up
    this.queued.add(id);
    this.queue.push(id);
    this.pump();
  }

  private pump(): void {
    while (this.active.size < this.concurrency && this.queue.length > 0) {
      const id = this.queue.shift()!;
      this.queued.delete(id);
      this.active.add(id);
      void this.run(id);
    }
  }

  /** Parked documents go back through the queue (never all at once) once the store answers again. */
  private unpark(): void {
    if (this.parked.size === 0 || this.disabled) return;
    const ids = [...this.parked];
    this.parked.clear();
    for (const id of ids) if (this.pending.has(id)) this.enqueue(id);
    this.refreshStatus();
  }

  private settle(id: string): void {
    const list = this.waiters.get(id);
    this.waiters.delete(id);
    list?.forEach((resolve) => resolve());
  }

  /** The write loop for one document. Holds one queue slot from start to finish, backoff included. */
  private async run(id: string): Promise<void> {
    let attempts = 0;
    let wrote = false;
    try {
      const col = await this.ready;
      if (!col) {
        this.disabled = true;
        return;
      }
      for (let next = this.pending.get(id); next && !this.disabled; next = this.pending.get(id)) {
        this.pending.delete(id);
        try {
          await this.writeMerged(col.doc(id), id, next);
          attempts = 0;
          wrote = true;
        } catch (e) {
          const code = codeOf(e);
          // A view-only viewer, a revoked grant or a full store cannot be fixed by retrying.
          if (code && TERMINAL.has(code)) {
            this.disabled = true;
            break;
          }
          // Transient: keep the value (unless a newer one arrived meanwhile) and try again later.
          if (!this.pending.has(id)) this.pending.set(id, next);
          attempts += 1;
          if (attempts >= this.maxAttempts) {
            this.parked.add(id);
            this.refreshStatus();
            break;
          }
          await wait(this.backoff(attempts));
        }
      }
    } finally {
      this.active.delete(id);
      if (this.disabled) {
        this.pending.clear();
        this.queue.length = 0;
        this.queued.clear();
        this.parked.clear();
        this.refreshStatus();
        for (const waiting of [...this.waiters.keys()]) this.settle(waiting);
      } else {
        this.settle(id);
        if (wrote) {
          this.refreshStatus();
          this.unpark(); // the store answers: parked documents drain through the same queue
        }
        this.pump();
      }
    }
  }

  /** get → merge → set. Writes only if the document would change; reports back what the read added. */
  private async writeMerged(ref: DocRef, id: string, next: SnippetProgress): Promise<void> {
    let remote: SnippetProgress | undefined = this.known.get(id);
    if (typeof ref.get === 'function') {
      const snap = await withTimeout(ref.get(), this.timeoutMs, 'read');
      remote = (snap.exists ? sanitizeEntry(snap.data()) : null) ?? undefined;
      if (remote) this.known.set(id, remote);
      else this.known.delete(id);
    }
    const merged = stripUnrevealedCorrectness(remote ? mergeRecord(remote, next) : next);
    if (!sameRecord(merged, next)) this.recordListeners.forEach((l) => l(id, merged));
    if (sameRecord(remote, merged)) return;
    await withTimeout(ref.set(JSON.parse(JSON.stringify(merged)) as Record<string, unknown>), this.timeoutMs, 'write');
    this.known.set(id, merged);
  }
}

/** Returns the synced store when the page runs inside the claude.ai artifact runtime, else null. */
export function createArtifactStore(): ArtifactStore | null {
  const rt = runtime();
  return rt ? new ArtifactStore(rt) : null;
}
