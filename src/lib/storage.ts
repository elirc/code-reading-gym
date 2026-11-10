// A tiny key-value wrapper over localStorage that never throws.
// Inside a sandboxed iframe even *reading* `window.localStorage` can throw a SecurityError,
// so every access is guarded and falls back to an in-memory map for the session.

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** False when values only live in memory for this page load. */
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
  return {
    get persistent() {
      return native !== null;
    },
    get(key) {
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
      if (native) {
        try {
          native.setItem(key, value);
        } catch {
          // Quota or access errors: keep working from memory.
        }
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
