// Council recheck (review/council/app-recheck.md): synced store, clock skew, and data-repair cases.
// Each test names its finding. These were run against the code from before the fixes and failed there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSafeStorage } from '../lib/storage';
import { ArtifactStore, type ClaudeRuntime } from './ArtifactStore';
import { LocalStore, LOCAL_PROGRESS_KEY } from './LocalStore';
import { mergeRecord } from './merge';
import { ensureOpened, getProgress, getStorageInfo, initProgress, lockAnswer, resetProgressForTest, revealSnippet, setBookmark, setNote, unlockAnswer } from './state';
import { emptyMap, isAnswered, type ProgressMap, type ProgressStore, type SnippetProgress } from './types';
import { parseProgressImport, sanitizeEntry } from './validate';

const T = (minute: number, ms = 0) => new Date(Date.UTC(2026, 10, 1, 10, minute, 0, ms)).toISOString();
const opened = (at: string, extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'opened', updatedAt: at, ...extra });
const revealed = (at: string, extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'revealed', updatedAt: at, ...extra });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const stored = () => JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}') as Record<string, SnippetProgress>;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ------------------------------------------------------------------ fake artifact db

type Behaviour = 'ok' | 'transient' | 'exhausted' | 'terminal' | 'hang';

function fakeDb(docs: Record<string, Record<string, unknown>> = {}) {
  const sets: string[] = [];
  const gets: string[] = [];
  const setPlan: Behaviour[] = [];
  let setDefault: Behaviour = 'ok';
  let loadBehaviour: 'ok' | 'hang' = 'ok';
  let inFlight = 0;
  let maxInFlight = 0;
  let loads = 0;
  const op = async <R,>(body: () => Promise<R>): Promise<R> => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      return await body();
    } finally {
      inFlight -= 1;
    }
  };
  const col = {
    doc: (id: string) => ({
      get: () =>
        op(async () => {
          gets.push(id);
          await tick(1);
          const data = docs[id];
          return { id, exists: data !== undefined, data: () => (data === undefined ? undefined : (JSON.parse(JSON.stringify(data)) as Record<string, unknown>)) };
        }),
      set: (data: Record<string, unknown>) =>
        op(async () => {
          const how = setPlan.shift() ?? setDefault;
          sets.push(id);
          await tick(1);
          if (how === 'hang') await new Promise(() => undefined);
          if (how === 'transient') throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
          if (how === 'exhausted') throw Object.assign(new Error('too many writes'), { code: 'resource_exhausted' });
          if (how === 'terminal') throw Object.assign(new Error('revoked'), { code: 'revoked' });
          docs[id] = data;
        }),
    }),
    limit: () => ({
      get: async () => {
        loads += 1;
        if (loadBehaviour === 'hang') await new Promise(() => undefined);
        return { docs: Object.entries(docs).map(([id, data]) => ({ id, exists: true, data: () => JSON.parse(JSON.stringify(data)) as Record<string, unknown> })) };
      },
    }),
  };
  const rt = { use: async (name: 'db' | 'user') => (name === 'db' ? { collection: () => col } : { id: async () => 'user_1' }) } as unknown as ClaudeRuntime;
  return {
    rt,
    docs,
    sets,
    gets,
    setPlan,
    setDefaultBehaviour: (b: Behaviour) => (setDefault = b),
    setLoadBehaviour: (b: 'ok' | 'hang') => (loadBehaviour = b),
    stats: () => ({ maxInFlight, loads }),
    resetMax: () => (maxInFlight = 0),
  };
}

const FAST = { backoffMs: 2, maxBackoffMs: 8, timeoutMs: 40, writeTimeoutMs: 40, maxAttempts: 3 };
const FULL = { status: 'revealed', updatedAt: T(3), note: 'from the phone', noteAt: T(3), bookmarked: true, bookmarkedAt: T(3), answers: { q1: { value: 1, correct: true, final: true, at: T(3) } } };

// ------------------------------------------------------------------ M3

describe('M3: a stale tab never downgrades a remote document (read before write)', () => {
  it('a save from a tab that has not seen the other device merges into the document instead of replacing it', async () => {
    const db = fakeDb();
    const store = new ArtifactStore(db.rt, FAST);
    await store.load(); // the store is empty when this tab loads
    db.docs['py-mid-017'] = { ...FULL }; // the other device writes
    const handedBack: SnippetProgress[] = [];
    (store as unknown as { onRecord?: (l: (id: string, p: SnippetProgress) => void) => void }).onRecord?.((_id, p) => handedBack.push(p));

    await store.save('py-mid-017', opened(T(5))); // a mere visit in the stale tab
    expect(db.docs['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true, answers: { q1: { value: 1, correct: true } } });
    // What the read found is handed back to the app.
    expect(handedBack.at(-1)).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true });

    // A real edit in the stale tab is merged, not swapped in.
    db.docs['ts-junior-003'] = { status: 'revealed', updatedAt: T(3), note: 'theirs', noteAt: T(3) };
    await store.save('ts-junior-003', opened(T(6), { bookmarked: true, bookmarkedAt: T(6) }));
    expect(db.docs['ts-junior-003']).toMatchObject({ status: 'revealed', note: 'theirs', bookmarked: true });
  });

  it('end to end with the app state: opening a snippet in a long-lived tab does not clobber the other device (m12)', async () => {
    const db = fakeDb(); // remote empty when this tab loads
    const store = new ArtifactStore(db.rt, FAST);
    await initProgress({ local: new LocalStore(), remote: store });
    await tick(20);
    expect(getStorageInfo().sync).toBe('synced');
    db.docs['py-mid-017'] = { ...FULL }; // meanwhile, the other device

    ensureOpened('py-mid-017'); // this tab has never seen that record
    await tick(40);
    // The remote document is intact...
    expect(db.docs['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true, answers: { q1: { value: 1, correct: true } } });
    // ...and this tab has caught up, in memory and in localStorage, without a reload.
    expect(getProgress()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true });
    expect(stored()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone' });
  });

  it('still writes only on real change, and one document at a time', async () => {
    const db = fakeDb({ a: { status: 'revealed', updatedAt: T(1) } });
    const store = new ArtifactStore(db.rt, FAST);
    await store.load();
    await store.save('a', revealed(T(1))); // identical to what the store holds: no read, no write
    expect(db.gets).toEqual([]);
    expect(db.sets).toEqual([]);
    db.docs.b = { status: 'revealed', updatedAt: T(2) };
    await store.save('b', opened(T(1))); // the document already covers this: read, no write
    expect(db.sets).toEqual([]);
    await Promise.all([store.save('c', opened(T(1))), store.save('c', opened(T(2))), store.save('c', revealed(T(3)))]);
    expect(db.sets.filter((id) => id === 'c').length).toBeLessThanOrEqual(2);
    expect(db.docs.c).toMatchObject({ status: 'revealed', updatedAt: T(3) });
  });

  it('never sends correctness for an unrevealed record', async () => {
    const db = fakeDb();
    const store = new ArtifactStore(db.rt, FAST);
    await store.load();
    await store.save('node-senior-012', opened(T(1), { answers: { q1: { value: 2, correct: true, at: T(1) } } }));
    expect(JSON.stringify(db.docs)).not.toContain('correct');
  });
});

// ------------------------------------------------------------------ M4

describe('M4: one global write queue', () => {
  it('800 saves never have more than 3 operations in flight, and all arrive', async () => {
    const db = fakeDb();
    const store = new ArtifactStore(db.rt, FAST);
    await store.load();
    const all = Array.from({ length: 800 }, (_, i) => store.save(`py-mid-${i}`, revealed(T(i % 50))));
    await tick(5);
    expect(db.stats().maxInFlight).toBeLessThanOrEqual(3);
    await Promise.all(all);
    expect(db.stats().maxInFlight).toBeLessThanOrEqual(3);
    expect(Object.keys(db.docs)).toHaveLength(800);
    expect(store.status).toBe('synced');
  }, 60_000);

  it('resource_exhausted: backs off, parks after a few attempts, and one later success drains the rest through the same queue', async () => {
    const db = fakeDb();
    const store = new ArtifactStore(db.rt, FAST);
    await store.load();
    db.setDefaultBehaviour('exhausted');
    const all = Array.from({ length: 60 }, (_, i) => store.save(`py-mid-${i}`, revealed(T(1))));
    await Promise.all(all);
    // Each document was tried a bounded number of times, never as a herd, and then left queued.
    expect(db.sets.length).toBe(60 * FAST.maxAttempts);
    expect(db.stats().maxInFlight).toBeLessThanOrEqual(3);
    expect(Object.keys(db.docs)).toHaveLength(0);
    expect(store.status).toBe('unavailable');

    // The store recovers. One success must not re-fire every parked document at once.
    db.setDefaultBehaviour('ok');
    db.resetMax();
    await store.save('py-mid-0', revealed(T(2)));
    await vi.waitFor(() => expect(Object.keys(db.docs)).toHaveLength(60), { timeout: 15_000, interval: 20 });
    expect(db.stats().maxInFlight).toBeLessThanOrEqual(3);
    expect(store.status).toBe('synced');
  }, 60_000);

  it('backoff grows exponentially with jitter and is capped', async () => {
    const delays: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (typeof ms === 'number' && ms >= 100) {
        delays.push(ms);
        return realSetTimeout(fn, 0);
      }
      return realSetTimeout(fn, ms);
    }) as typeof setTimeout);
    const db = fakeDb();
    const randoms = [0, 0.5, 0.999, 0.25, 0.75, 0.1];
    const store = new ArtifactStore(db.rt, { backoffMs: 1000, maxBackoffMs: 30_000, maxAttempts: 7, timeoutMs: 90, random: () => randoms.shift() ?? 0.5 } as never);
    await store.load();
    db.setDefaultBehaviour('transient');
    await store.save('a', revealed(T(1)));
    // attempts 1..6 wait within [ceiling/2, ceiling) for ceilings 1 s, 2 s, 4 s, 8 s, 16 s, 30 s (cap).
    const ceilings = [1000, 2000, 4000, 8000, 16_000, 30_000];
    expect(delays).toHaveLength(6);
    delays.forEach((d, i) => {
      expect(d).toBeGreaterThanOrEqual(ceilings[i]! / 2);
      expect(d).toBeLessThan(ceilings[i]!);
    });
    expect(delays[0]).toBe(500); // random 0 → lower edge
    expect(Math.max(...delays)).toBeLessThan(30_000);
    expect(new Set(delays.map((d, i) => d / ceilings[i]!)).size).toBeGreaterThan(1); // jittered, not a fixed fraction
  });

  it('a transient failure is retried and the newest value wins; a terminal error turns sync off visibly', async () => {
    const db = fakeDb();
    const store = new ArtifactStore(db.rt, FAST);
    await store.load();
    db.setPlan.push('transient');
    await Promise.all([store.save('a', opened(T(1))), store.save('a', revealed(T(2)))]);
    expect(db.docs.a).toMatchObject({ status: 'revealed', updatedAt: T(2) });
    expect(store.status).toBe('synced');
    db.setPlan.push('hang'); // a set() that never settles is abandoned after the time limit and retried
    await store.save('b', opened(T(1)));
    expect(db.docs.b).toMatchObject({ status: 'opened' });
    db.setPlan.push('terminal');
    await store.save('c', opened(T(1)));
    expect(store.status).toBe('unavailable');
    const before = db.sets.length;
    await store.save('d', opened(T(1)));
    expect(db.sets.length).toBe(before);
  });
});

// ------------------------------------------------------------------ M5

describe('M5: loading the synced store is time-limited', () => {
  it('a load whose get() never settles rejects after the limit with status "unavailable"', async () => {
    const db = fakeDb();
    db.setLoadBehaviour('hang');
    const store = new ArtifactStore(db.rt, { ...FAST, timeoutMs: 30 } as never);
    const outcome = await Promise.race([store.load().then(() => 'resolved', () => 'rejected'), tick(1500).then(() => 'still pending')]);
    expect(outcome).toBe('rejected');
    expect(store.status).toBe('unavailable');
  });

  it('the app says "unavailable", writes nothing meanwhile, and the next focus retries and syncs', async () => {
    const db = fakeDb({ 'py-mid-017': { ...FULL } });
    db.setLoadBehaviour('hang');
    const store = new ArtifactStore(db.rt, { ...FAST, timeoutMs: 30 } as never);
    await initProgress({ local: new LocalStore(), remote: store });
    setBookmark('ts-junior-003', true);
    await tick(400);
    expect(getStorageInfo().sync).toBe('unavailable');
    expect(db.sets).toEqual([]);

    db.setLoadBehaviour('ok');
    window.dispatchEvent(new Event('focus')); // no minute-long wait after a failure
    await tick(200);
    expect(getStorageInfo().sync).toBe('synced');
    expect(getProgress()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone' });
    expect(db.docs['ts-junior-003']).toMatchObject({ bookmarked: true });
    // Repeated focus events while a read is in flight do not stack reads.
    const loadsBefore = db.stats().loads;
    db.setLoadBehaviour('hang');
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60_000);
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('focus'));
    await tick(5);
    expect(db.stats().loads - loadsBefore).toBeLessThanOrEqual(1);
  });
});

// ------------------------------------------------------------------ M6

describe('M6: hybrid logical clock (one device 60 minutes slow)', () => {
  /** A device with a correct clock, modelled as a plain record that syncs through the shared remote. */
  function sharedRemote(initial: Record<string, SnippetProgress>) {
    const data: Record<string, SnippetProgress> = { ...initial };
    const remote: ProgressStore & { data: typeof data } = {
      data,
      load: async () => Object.assign(emptyMap(), JSON.parse(JSON.stringify(data)) as ProgressMap),
      save: async (id, p) => {
        data[id] = JSON.parse(JSON.stringify(p)) as SnippetProgress;
      },
    };
    return remote;
  }
  // "Noon" is placed a few hours after the real present, so it is later than any stamp an earlier
  // test in this file may have left in a module-level clock (which would make these pass by accident).
  const REAL_NOON = Math.floor(Date.now() / 1000) * 1000 + 3 * 60 * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const SLOW = 60 * 60_000;

  it('a deletion made after seeing the value stays deleted on every device', async () => {
    // Device A (correct clock) bookmarks at 12:00.
    const a0: SnippetProgress = { status: 'opened', updatedAt: iso(REAL_NOON), bookmarked: true, bookmarkedAt: iso(REAL_NOON) };
    let deviceA = a0;
    const remote = sharedRemote({ 'py-mid-017': a0 });

    // Device B is 60 minutes slow. Ten real minutes later (its clock says 11:10) it syncs, sees the
    // bookmark and removes it.
    vi.spyOn(Date, 'now').mockReturnValue(REAL_NOON + 10 * 60_000 - SLOW);
    await initProgress({ local: new LocalStore(), remote });
    await tick(5);
    expect(getProgress()['py-mid-017']?.bookmarked).toBe(true);
    setBookmark('py-mid-017', false);
    await tick(5);
    expect(getProgress()['py-mid-017']?.bookmarked).toBe(false);
    // The removal is stamped after the bookmark it replaces, although B's clock says 11:10.
    expect(getProgress()['py-mid-017']!.bookmarkedAt! > iso(REAL_NOON)).toBe(true);

    // A syncs (12:20 on its correct clock): the removal wins there too.
    const seenByA = sanitizeEntry(remote.data['py-mid-017'], REAL_NOON + 20 * 60_000)!;
    deviceA = mergeRecord(deviceA, seenByA);
    expect(deviceA.bookmarked).toBe(false);
    remote.data['py-mid-017'] = deviceA;

    // B syncs again: still removed.
    resetProgressForTest();
    vi.spyOn(Date, 'now').mockReturnValue(REAL_NOON + 30 * 60_000 - SLOW);
    await initProgress({ local: new LocalStore(), remote });
    await tick(5);
    expect(getProgress()['py-mid-017']?.bookmarked).toBe(false);
  });

  it('the later edit of a note wins, whichever clock made it', async () => {
    const a0: SnippetProgress = { status: 'revealed', updatedAt: iso(REAL_NOON), note: 'draft', noteAt: iso(REAL_NOON) };
    let deviceA = a0;
    const remote = sharedRemote({ 'py-mid-017': a0 });
    vi.spyOn(Date, 'now').mockReturnValue(REAL_NOON + 10 * 60_000 - SLOW);
    await initProgress({ local: new LocalStore(), remote });
    await tick(5);
    setNote('py-mid-017', 'draft plus ten minutes of careful writing');
    await tick(5);
    deviceA = mergeRecord(deviceA, sanitizeEntry(remote.data['py-mid-017'], REAL_NOON + 20 * 60_000)!);
    expect(deviceA.note).toBe('draft plus ten minutes of careful writing');
  });

  it('the clock survives a reload: stamps keep increasing past the highest time ever seen', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(REAL_NOON - SLOW);
    const remote = sharedRemote({ x: { status: 'opened', updatedAt: iso(REAL_NOON), note: 'theirs', noteAt: iso(REAL_NOON) } });
    await initProgress({ local: new LocalStore(), remote });
    await tick(5);
    // "Reload" with the record gone from this browser (the artifact frame can lose localStorage rows),
    // but the persisted clock still there.
    window.localStorage.removeItem(LOCAL_PROGRESS_KEY);
    resetProgressForTest();
    await initProgress({ local: new LocalStore(), remote: null });
    setNote('x', 'mine, written after seeing theirs');
    expect(getProgress().x!.noteAt! > iso(REAL_NOON)).toBe(true);
  });

  it('times within 24 hours ahead are kept as written; absurd futures are clamped, everywhere alike', () => {
    const now = REAL_NOON;
    const ahead = iso(now + 2 * 60 * 60_000);
    const absurd = '9999-01-01T00:00:00.000Z';
    const entry = sanitizeEntry({ status: 'opened', updatedAt: ahead, note: 'n', noteAt: ahead, bookmarked: true, bookmarkedAt: absurd, answers: { q1: { value: 1, at: absurd } } }, now)!;
    expect(entry.noteAt).toBe(ahead);
    expect(entry.bookmarkedAt).toBe(iso(now));
    expect(entry.answers?.q1?.at).toBe(iso(now));
    const pasted = parseProgressImport(JSON.stringify({ x: { status: 'opened', updatedAt: ahead }, y: { status: 'opened', updatedAt: absurd } }), { now });
    expect(pasted.ok && pasted.progress.x?.updatedAt).toBe(ahead);
    expect(pasted.ok && pasted.progress.y?.updatedAt).toBe(iso(now));
  });
});

// ------------------------------------------------------------------ m7 .. m10

describe('m7: a reveal and its answers are never undone by an unlock', () => {
  it('an unlock older than the reveal does not strip the graded answer', () => {
    const desktop = revealed(T(4), { answers: { q1: { value: 1, correct: true, at: T(1) } } });
    const phone = opened(T(3), { answers: { q1: { cleared: true, at: T(3) } } });
    for (const m of [mergeRecord(desktop, phone), mergeRecord(phone, desktop)]) {
      expect(m.status).toBe('revealed');
      expect(isAnswered(m.answers?.q1)).toBe(true);
      expect(m.answers?.q1).toMatchObject({ value: 1, correct: true });
    }
  });

  it('nor does an unlock made later on a device that had not seen the reveal, graded or not', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    lockAnswer('x', 'q1', 1);
    lockAnswer('x', 'q3', 'a table');
    revealSnippet('x', { q1: { value: 1, correct: true }, q3: { value: 'a table' } }); // q3 is a short answer: no verdict yet
    const here = getProgress().x!;
    const later = new Date(Date.now() + 60_000).toISOString();
    const stalePhone = opened(later, { answers: { q1: { cleared: true, at: later }, q3: { cleared: true, at: later } } });
    const merged = mergeRecord(here, stalePhone);
    expect(merged.answers?.q1).toMatchObject({ value: 1, correct: true });
    expect(merged.answers?.q3).toMatchObject({ value: 'a table' });
    expect(isAnswered(merged.answers?.q3)).toBe(true);
    // Before reveal an unlock still works as an unlock.
    lockAnswer('y', 'q1', 0);
    unlockAnswer('y', 'q1');
    expect(isAnswered(getProgress().y?.answers?.q1)).toBe(false);
  });
});

describe('m8: version 1 data does not resurrect what was cleared since', () => {
  it('a v1 export with a newer updatedAt cannot bring back a cleared note, a removed bookmark or an unlocked answer', () => {
    const local = opened(T(5), { note: '', noteAt: T(5), bookmarked: false, bookmarkedAt: T(5), answers: { q1: { cleared: true, at: T(5) } } });
    const v1 = JSON.stringify({ app: 'code-reading-gym', version: 1, progress: { 'py-mid-017': { status: 'opened', updatedAt: T(9), note: 'old note', bookmarked: true, answers: { q1: { value: 1, correct: true } } } } });
    const r = parseProgressImport(v1, { now: Date.parse(T(30)) });
    if (!r.ok) throw new Error(r.error);
    for (const m of [mergeRecord(local, r.progress['py-mid-017']!), mergeRecord(r.progress['py-mid-017']!, local)]) {
      expect(m.note).toBe('');
      expect(m.bookmarked).toBe(false);
      expect(isAnswered(m.answers?.q1)).toBe(false);
    }
    // On a device with nothing newer, the v1 values are of course kept.
    const fresh = mergeRecord(opened(T(1)), r.progress['py-mid-017']!);
    expect(fresh).toMatchObject({ note: 'old note', bookmarked: true, answers: { q1: { value: 1 } } });
  });
});

describe('m9: a full storage at startup is still read', () => {
  it('existing progress is loaded when the probe write fails', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ 'py-mid-017': revealed(T(0), { note: 'still here', noteAt: T(0) }) }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const store = new LocalStore(createSafeStorage());
    const map = await store.load();
    expect(map['py-mid-017']).toMatchObject({ status: 'revealed', note: 'still here' });
    expect(store.persistent).toBe(false); // honest: nothing new can be saved
    await store.save('ts-junior-003', opened(T(1)));
    expect(Object.keys(await store.load()).sort()).toEqual(['py-mid-017', 'ts-junior-003']); // session copy
  });
});

describe('m10: a damaged record is repaired, not dropped', () => {
  it('a record with an unreadable updatedAt keeps its note and answer and survives the next write', async () => {
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({ a1: { status: 'revealed', updatedAt: 'garbage', note: 'precious', answers: { q1: { value: 1, correct: true, at: T(0) } } }, b1: { status: 'opened' }, c1: opened(T(0)) }),
    );
    const store = new LocalStore(createSafeStorage());
    const map = await store.load();
    expect(map.a1).toMatchObject({ status: 'revealed', note: 'precious', updatedAt: T(0), answers: { q1: { value: 1, correct: true } } });
    expect(map.b1).toMatchObject({ status: 'opened', updatedAt: '1970-01-01T00:00:00.000Z' });
    await store.save('d1', opened(T(1)));
    expect(window.localStorage.getItem(LOCAL_PROGRESS_KEY)).toContain('precious');
    expect(Object.keys(stored()).sort()).toEqual(['a1', 'b1', 'c1', 'd1']);
  });
});

describe('m11: long text is cut to the field limit, never dropped', () => {
  it('an over-long short answer is kept (truncated), as is an over-long note', () => {
    const entry = sanitizeEntry({ status: 'opened', updatedAt: T(1), note: 'n'.repeat(12_000), noteAt: T(1), answers: { q3: { value: 'a'.repeat(30_000), at: T(1) } } })!;
    expect(entry.note).toHaveLength(10_000);
    expect(typeof entry.answers?.q3?.value).toBe('string');
    expect(entry.answers?.q3?.value as string).toHaveLength(5_000);
  });
});
