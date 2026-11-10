// Hybrid logical clock for every change time in a progress record.
//
// A stamp is max(wall clock, highest stamp this device has ever issued or seen in any local or
// remote record + 1 ms). So a change made *after seeing* another change always carries a later
// stamp, whatever the two devices' wall clocks say: a device whose clock is an hour slow can still
// delete a bookmark that a correct device set, and its later edit of a note still wins.
//
// The highest stamp is persisted, so the guarantee survives a reload even if the records that
// carried it are no longer in this browser.
//
// Bound: a timestamp more than MAX_FUTURE_MS ahead of this device's wall clock is treated as
// damaged (validate.ts clamps it to now) and is never adopted by the clock. Anything inside the
// bound is kept as written and adopted. The practical meaning: clocks up to 24 hours apart sync
// correctly; a record stamped further in the future than that loses its lead.
import { createSafeStorage, type KeyValue } from '../lib/storage';

export const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;
const CLOCK_KEY = 'crg.clock.v1';

export interface Clock {
  /** A new, strictly increasing change time (ISO string). Call commit() when the change is kept. */
  stamp(): string;
  /** Tell the clock about a time found in a record from anywhere. Call commit() after a batch. */
  observe(iso: string | undefined): void;
  /** Persist the highest time seen so far. */
  commit(): void;
}

export function createClock(storage: KeyValue = createSafeStorage(), key: string = CLOCK_KEY): Clock {
  let last = 0;
  try {
    const saved = Number(storage.get(key));
    if (Number.isFinite(saved) && saved > 0 && saved <= Date.now() + MAX_FUTURE_MS) last = saved;
  } catch {
    last = 0;
  }
  let persisted = last;
  const persist = () => {
    if (last === persisted) return;
    persisted = last;
    storage.set(key, String(last));
  };
  return {
    stamp() {
      // Not persisted here: the caller commits once the change is real (a no-op costs no write).
      last = Math.max(Date.now(), last + 1);
      return new Date(last).toISOString();
    },
    observe(iso) {
      if (!iso) return;
      const t = Date.parse(iso);
      if (Number.isNaN(t) || t > Date.now() + MAX_FUTURE_MS || t <= last) return;
      last = t;
    },
    commit: persist,
  };
}

/** Feeds every change time in a record to the clock. */
export function observeRecord(clock: Clock, p: { updatedAt: string; bookmarkedAt?: string; noteAt?: string; answers?: Record<string, { at: string }> }): void {
  clock.observe(p.updatedAt);
  clock.observe(p.bookmarkedAt);
  clock.observe(p.noteAt);
  for (const a of Object.values(p.answers ?? {})) clock.observe(a.at);
}
