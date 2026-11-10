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

/**
 * Reading and writing are probed separately. A storage that is full (or read-only) still holds
 * everything saved earlier: a failed probe *write* must not stop the app from reading it.
 */
function nativeStorage(): { storage: Storage | null; writable: boolean } {
  let storage: Storage;
  try {
    storage = window.localStorage;
    storage.getItem('__crg_probe__');
  } catch {
    return { storage: null, writable: false };
  }
  try {
    const probe = '__crg_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return { storage, writable: true };
  } catch {
    return { storage, writable: false };
  }
}

export function createSafeStorage(): KeyValue {
  const memory = new Map<string, string>();
  const probed = nativeStorage();
  let native = probed.storage;
  let lastWriteFailed = !probed.writable;
  return {
    get persistent() {
      return native !== null && !lastWriteFailed;
    },
    get(key) {
      // After a failed write the in-memory copy (if there is one) is newer than what storage holds.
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
        // Tried every time, even after a failure: space may have been freed since.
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
