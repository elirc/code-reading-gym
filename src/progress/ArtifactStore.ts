// Cross-device progress through the claude.ai artifact `db` capability.
//
// One small document per snippet in the viewer's private subtree:
//   data/users/<viewer id>/<snippet id>
// The store is only available when the app runs as a published claude.ai artifact that declares
// `capabilities: { db: {}, user: {} }`. Everywhere else `createArtifactStore()` returns null and the
// app keeps using the LocalStore alone.
import { sanitizeEntry } from './validate';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';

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
interface ClaudeRuntime {
  use(name: 'db'): Promise<DbNamespace | null>;
  use(name: 'user'): Promise<UserNamespace | null>;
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

export class ArtifactStore implements ProgressStore {
  private readonly ready: Promise<CollectionRef | null>;
  /** Latest value waiting to be written, per snippet. A burst of saves collapses to one write. */
  private readonly pending = new Map<string, SnippetProgress>();
  /** Snippets with a write in flight: the db allows one write at a time per document. */
  private readonly writing = new Set<string>();
  private disabled = false;

  constructor(rt: ClaudeRuntime) {
    this.ready = openCollection(rt).catch(() => null);
  }

  async load(): Promise<ProgressMap> {
    const col = await this.ready;
    if (!col) throw new Error('artifact db unavailable');
    const snap = await col.limit(1000).get();
    const out: ProgressMap = {};
    for (const d of snap.docs) {
      if (!d.exists) continue;
      const entry = sanitizeEntry(d.data());
      if (entry) out[d.id] = entry;
    }
    return out;
  }

  async save(id: string, p: SnippetProgress): Promise<void> {
    if (this.disabled || !SEGMENT_OK.test(id)) return;
    this.pending.set(id, p);
    if (this.writing.has(id)) return;
    this.writing.add(id);
    try {
      const col = await this.ready;
      if (!col) {
        this.disabled = true;
        return;
      }
      for (let next = this.pending.get(id); next && !this.disabled; next = this.pending.get(id)) {
        this.pending.delete(id);
        try {
          await col.doc(id).set(JSON.parse(JSON.stringify(next)) as Record<string, unknown>);
        } catch (e) {
          const code = (e as { code?: string } | null)?.code;
          // A view-only viewer, a revoked grant or a full store cannot be fixed by retrying.
          if (code && TERMINAL.has(code)) this.disabled = true;
          // Anything else is transient: local progress is intact and the next load() re-syncs it.
          break;
        }
      }
    } finally {
      this.writing.delete(id);
      if (this.disabled) this.pending.clear();
    }
  }
}

/** Returns the synced store when the page runs inside the claude.ai artifact runtime, else null. */
export function createArtifactStore(): ProgressStore | null {
  const rt = runtime();
  return rt ? new ArtifactStore(rt) : null;
}
