// A tiny key-value wrapper over localStorage that never throws.
// Inside a sandboxed iframe even *reading* `window.localStorage` can throw a SecurityError,
// so every access is guarded and falls back to an in-memory map for the session.

export interface KeyValue {
  get(key: string): string | null;
  /** Returns false when the value could not be written to real storage (it is still kept in memory). */
  set(key: string, value: string): boolean;
  remove(key: string): void;
  /**
   * False when values only live in memory for this page load: storage is missing or blocked, or the
   * most recent write failed (for example the quota is full).
   */
  readonly persistent: boolean;
}

function nativeStorage(): Storage | null {
  try {
    const s = window.localStorage;
    const probe = '__crg_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

export function createSafeStorage(): KeyValue {
  const memory = new Map<string, string>();
  let native = nativeStorage();
  let lastWriteFailed = false;
  return {
    get persistent() {
      return native !== null && !lastWriteFailed;
    },
    get(key) {
      // After a failed write the in-memory copy is newer than what storage holds.
      if (lastWriteFailed && memory.has(key)) return memory.get(key) ?? null;
      if (native) {
        try {
          return native.getItem(key);
        } catch {
          native = null;
        }
      }
      return memory.get(key) ?? null;
    },
    set(key, value) {
      memory.set(key, value);
      if (!native) return false;
      try {
        native.setItem(key, value);
        lastWriteFailed = false;
        return true;
      } catch {
        // Quota or access errors: keep working from memory, and say so through `persistent`.
        lastWriteFailed = true;
        return false;
      }
    },
    remove(key) {
      memory.delete(key);
      if (native) {
        try {
          native.removeItem(key);
        } catch {
          // ignore
        }
      }
    },
  };
}
