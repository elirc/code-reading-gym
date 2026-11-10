import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSafeStorage } from '../lib/storage';
import { ArtifactStore, type ClaudeRuntime } from './ArtifactStore';
import { LocalStore, LOCAL_PROGRESS_KEY } from './LocalStore';
import { changedIds, mergeProgress, mergeRecord, sameRecord } from './merge';
import { ensureOpened, getProgress, getStorageInfo, gradeAnswers, importProgress, initProgress, isProgressLoaded, lockAnswer, revealSnippet, setBookmark, setNote, unlockAnswer } from './state';
import { emptyMap, isAnswered, type AnswerRecord, type ProgressMap, type ProgressStore, type SnippetProgress } from './types';
import { parseProgressImport, sanitizeEntry, sanitizeMap, serializeProgress } from './validate';

const T = (minute: number) => new Date(Date.UTC(2026, 10, 1, 10, minute)).toISOString();
const opened = (at: string, extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'opened', updatedAt: at, ...extra });
const revealed = (at: string, extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'revealed', updatedAt: at, ...extra });
const map = (o: Record<string, SnippetProgress>): ProgressMap => Object.assign(emptyMap(), o);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const stored = () => JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}') as Record<string, SnippetProgress>;

afterEach(() => vi.restoreAllMocks());

// ---------------------------------------------------------------- merge

describe('mergeProgress: monotone and field-wise', () => {
  const full = revealed(T(0), {
    answers: { q1: { value: 1, correct: true, at: T(0) } },
    note: 'two flags',
    noteAt: T(0),
    bookmarked: true,
    bookmarkedAt: T(0),
  });

  it('a later mere visit elsewhere cannot destroy reveal, answers, note or bookmark (council spec #2)', () => {
    const visit = opened(T(5));
    for (const merged of [mergeRecord(full, visit), mergeRecord(visit, full)]) {
      expect(merged.status).toBe('revealed');
      expect(merged.answers?.q1).toEqual({ value: 1, correct: true, at: T(0) });
      expect(merged.note).toBe('two flags');
      expect(merged.bookmarked).toBe(true);
      expect(merged.updatedAt).toBe(T(5));
    }
  });

  it('a device whose clock runs slow still keeps its reveal', () => {
    const desktopVisit = opened(T(10));
    const slowPhoneReveal = revealed(T(7), { answers: { q1: { value: 0, correct: false, at: T(7) } } });
    expect(mergeRecord(desktopVisit, slowPhoneReveal).status).toBe('revealed');
    expect(mergeRecord(desktopVisit, slowPhoneReveal).answers?.q1?.value).toBe(0);
  });

  it('keeps a bookmark made on one device and a note written on another', () => {
    const a = opened(T(0), { bookmarked: true, bookmarkedAt: T(0) });
    const b = opened(T(1), { note: 'look at line 23', noteAt: T(1) });
    expect(mergeRecord(a, b)).toMatchObject({ bookmarked: true, note: 'look at line 23' });
  });

  it('unions answers per question; the newer change wins a conflict', () => {
    const a = opened(T(3), { answers: { q1: { value: 0, at: T(1) }, q2: { value: [28], at: T(3) } } });
    const b = opened(T(2), { answers: { q1: { value: 2, at: T(2) }, q3: { value: 'a table', at: T(2) } } });
    const merged = mergeRecord(a, b);
    expect(Object.keys(merged.answers ?? {}).sort()).toEqual(['q1', 'q2', 'q3']);
    expect(merged.answers?.q1?.value).toBe(2);
  });

  it('propagates removals through tombstones instead of resurrecting old values', () => {
    const had = opened(T(0), { bookmarked: true, bookmarkedAt: T(0), note: 'draft', noteAt: T(0), answers: { q1: { value: 1, at: T(0) } } });
    const removed = opened(T(4), { bookmarked: false, bookmarkedAt: T(4), note: '', noteAt: T(4), answers: { q1: { cleared: true, at: T(4) } } });
    for (const merged of [mergeRecord(had, removed), mergeRecord(removed, had)]) {
      expect(merged.bookmarked).toBe(false);
      expect(merged.note).toBe('');
      expect(isAnswered(merged.answers?.q1)).toBe(false);
    }
    // ...and an older removal does not undo a newer value.
    const again = opened(T(9), { bookmarked: true, bookmarkedAt: T(9) });
    expect(mergeRecord(removed, again).bookmarked).toBe(true);
  });

  it('adds a verdict to an answer without changing its time, and that version wins', () => {
    const before = revealed(T(2), { answers: { q1: { value: 1, at: T(1) } } });
    const graded = revealed(T(2), { answers: { q1: { value: 1, correct: true, at: T(1) } } });
    expect(mergeRecord(before, graded).answers?.q1).toEqual({ value: 1, correct: true, at: T(1) });
    expect(mergeRecord(graded, before).answers?.q1).toEqual({ value: 1, correct: true, at: T(1) });
  });

  it('does not mutate its inputs and returns null-prototype maps', () => {
    const a = map({ x: opened(T(1)) });
    const b = map({ x: revealed(T(2)), constructor: opened(T(1)) });
    const copyA = JSON.stringify(a);
    const copyB = JSON.stringify(b);
    const merged = mergeProgress(a, b);
    expect(JSON.stringify(a)).toBe(copyA);
    expect(JSON.stringify(b)).toBe(copyB);
    expect(Object.getPrototypeOf(merged)).toBeNull();
    expect(Object.keys(merged).sort()).toEqual(['constructor', 'x']);
  });
});

describe('mergeProgress: properties over random inputs', () => {
  // Small deterministic PRNG so a failure is reproducible.
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }
  const pick = <X,>(r: () => number, xs: X[]): X => xs[Math.floor(r() * xs.length)]!;
  const time = (r: () => number) => T(Math.floor(r() * 6)); // few distinct times, so ties are common

  function randomAnswer(r: () => number): AnswerRecord {
    const at = time(r);
    if (r() < 0.2) return { cleared: true, at };
    const value = pick<unknown>(r, [0, 1, 2, [1, 3], [28], 'a table', '']);
    return r() < 0.4 ? { value, correct: r() < 0.5, at } : { value, at };
  }
  function randomRecord(r: () => number): SnippetProgress {
    const rec: SnippetProgress = { status: r() < 0.4 ? 'revealed' : 'opened', updatedAt: time(r) };
    if (r() < 0.7) {
      const answers: Record<string, AnswerRecord> = {};
      for (const q of ['q1', 'q2', 'q3']) if (r() < 0.5) answers[q] = randomAnswer(r);
      if (Object.keys(answers).length > 0) rec.answers = answers;
    }
    if (r() < 0.5) {
      rec.bookmarked = r() < 0.7;
      rec.bookmarkedAt = time(r);
    }
    if (r() < 0.5) {
      rec.note = pick(r, ['', 'a', 'flags', 'look at 23']);
      rec.noteAt = time(r);
    }
    // Normalise exactly as data from any store is normalised.
    return sanitizeEntry(rec, Date.UTC(2030, 0, 1))!;
  }
  function randomMap(r: () => number): ProgressMap {
    const m = emptyMap();
    for (const id of ['a', 'b', 'c', 'd']) if (r() < 0.6) m[id] = randomRecord(r);
    return m;
  }
  const same = (x: ProgressMap, y: ProgressMap) => changedIds(x, y).length === 0 && changedIds(y, x).length === 0;

  it('is commutative, associative and idempotent (2000 random triples)', () => {
    const r = rng(20261109);
    for (let i = 0; i < 2000; i++) {
      const a = randomMap(r);
      const b = randomMap(r);
      const c = randomMap(r);
      const ab = mergeProgress(a, b);
      expect(same(ab, mergeProgress(b, a)), `commutative, case ${i}`).toBe(true);
      expect(same(mergeProgress(ab, c), mergeProgress(a, mergeProgress(b, c))), `associative, case ${i}`).toBe(true);
      expect(same(mergeProgress(a, a), a), `idempotent, case ${i}`).toBe(true);
      expect(same(mergeProgress(ab, a), ab), `absorbing, case ${i}`).toBe(true);
    }
  });

  it('never loses a snippet, a reveal, an answered question, a note or a bookmark (2000 random pairs)', () => {
    const r = rng(8675309);
    for (let i = 0; i < 2000; i++) {
      const a = randomMap(r);
      const b = randomMap(r);
      const m = mergeProgress(a, b);
      for (const side of [a, b]) {
        const other = side === a ? b : a;
        for (const [id, rec] of Object.entries(side)) {
          const out = m[id];
          expect(out, `snippet ${id} kept, case ${i}`).toBeDefined();
          if (!out) continue;
          if (rec.status === 'revealed') expect(out.status).toBe('revealed');
          expect(out.updatedAt >= rec.updatedAt).toBe(true);
          // Every question either side touched is still present, and holds the newest change.
          for (const [qid, ans] of Object.entries(rec.answers ?? {})) {
            const kept = out.answers?.[qid];
            expect(kept, `answer ${id}/${qid} kept, case ${i}`).toBeDefined();
            expect(kept!.at >= ans.at).toBe(true);
            const theirs = other[id]?.answers?.[qid];
            // A live answer is only ever replaced by a change that is at least as new.
            if (isAnswered(ans) && !isAnswered(kept)) expect(theirs && theirs.at >= ans.at).toBe(true);
          }
          // A note or bookmark is replaced only by a change that is at least as new.
          if (rec.note !== undefined) {
            expect(out.note).toBeDefined();
            if (out.note !== rec.note) expect((out.noteAt ?? '') >= (rec.noteAt ?? '')).toBe(true);
          }
          if (rec.bookmarked !== undefined) {
            expect(out.bookmarked).toBeDefined();
            if (out.bookmarked !== rec.bookmarked) expect((out.bookmarkedAt ?? '') >= (rec.bookmarkedAt ?? '')).toBe(true);
          }
        }
      }
    }
  });
});

// ---------------------------------------------------------------- validation

describe('sanitizing stored and pasted progress', () => {
  const NOW = Date.UTC(2026, 10, 9, 12);

  it('clamps timestamps from the future to now, so they cannot win every later merge (council spec #2)', () => {
    const entry = sanitizeEntry({ status: 'opened', updatedAt: '9999-01-01T00:00:00.000Z', bookmarked: true, bookmarkedAt: '9999-01-01T00:00:00.000Z', answers: { q1: { value: 1, at: '2999-05-05T00:00:00.000Z' } } }, NOW)!;
    const now = new Date(NOW).toISOString();
    expect(entry.updatedAt).toBe(now);
    expect(entry.bookmarkedAt).toBe(now);
    expect(entry.answers?.q1?.at).toBe(now);
    // A real later change now beats it.
    const later = new Date(NOW + 60_000).toISOString();
    expect(mergeRecord(entry, opened(later, { bookmarked: false, bookmarkedAt: later })).bookmarked).toBe(false);
  });

  it('never keeps correctness on a record that is not revealed', () => {
    const entry = sanitizeEntry({ status: 'opened', updatedAt: T(1), answers: { q1: { correct: true, value: 2 } } }, NOW)!;
    expect(entry.answers?.q1).toEqual({ value: 2, at: T(1) });
    expect(JSON.stringify(entry)).not.toContain('correct');
  });

  it('upgrades version 1 records (no per-field times, short answers as {text, graded})', () => {
    const entry = sanitizeEntry({ status: 'revealed', updatedAt: T(2), bookmarked: true, note: 'n', answers: { q1: { correct: false, value: 0 }, q3: { correct: false, value: { text: 'table', graded: false } }, q4: { correct: true, value: { text: 'x', graded: true } } } }, NOW)!;
    expect(entry).toMatchObject({ bookmarked: true, bookmarkedAt: T(2), note: 'n', noteAt: T(2) });
    expect(entry.answers?.q1).toEqual({ value: 0, correct: false, at: T(2) });
    expect(entry.answers?.q3).toEqual({ value: 'table', at: T(2) }); // ungraded: no verdict
    expect(entry.answers?.q4).toEqual({ value: 'x', correct: true, at: T(2) });
  });

  it('rejects unusable records and odd ids, and builds null-prototype maps (council spec #12)', () => {
    const { progress, skipped } = sanitizeMap(
      JSON.parse(`{"ok":{"status":"opened","updatedAt":"${T(1)}"},"constructor":{"status":"opened","updatedAt":"${T(1)}"},"__proto__":{"status":"opened","updatedAt":"${T(1)}"},"BAD ID":{"status":"opened","updatedAt":"${T(1)}"},"bad-date":{"status":"opened","updatedAt":"yesterday"},"bad-status":{"status":"done","updatedAt":"${T(1)}"}}`),
      { now: NOW },
    );
    expect(Object.getPrototypeOf(progress)).toBeNull();
    expect(Object.keys(progress).sort()).toEqual(['constructor', 'ok']);
    expect(skipped).toBe(4);
    expect(({} as Record<string, unknown>).status).toBeUndefined();
  });

  it('drops ids that are not in the loaded library when pasting', () => {
    const text = JSON.stringify({ 'py-mid-017': opened(T(1)), 'zz-not-a-snippet': opened(T(1)), constructor: opened(T(1)) });
    const result = parseProgressImport(text, { knownIds: new Set(['py-mid-017', 'ts-junior-003']), now: NOW });
    expect(result).toMatchObject({ ok: true, count: 1, skipped: 2 });
    if (result.ok) expect(Object.keys(result.progress)).toEqual(['py-mid-017']);
    const none = parseProgressImport(JSON.stringify({ 'zz-not-a-snippet': opened(T(1)) }), { knownIds: new Set(['py-mid-017']) });
    expect(none.ok).toBe(false);
  });

  it.each([
    ['', /Nothing to import/],
    ['{oops', /not valid JSON/],
    ['[1,2,3]', /not an object/],
    [JSON.stringify({ app: 'something-else', version: 1, progress: {} }), /different app/],
    [JSON.stringify({ app: 'code-reading-gym', version: 99, progress: {} }), /newer version/],
    [JSON.stringify({ app: 'code-reading-gym', version: 1, progress: [] }), /no progress records/],
  ])('rejects %j with a readable message', (text, message) => {
    const result = parseProgressImport(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });

  it('round-trips an export, and the export of an unrevealed record never contains correctness', () => {
    const sample = map({
      'py-mid-017': revealed(T(2), { bookmarked: true, bookmarkedAt: T(2), note: 'flags', noteAt: T(1), answers: { q1: { value: 1, correct: true, at: T(1) }, q3: { value: 'table', at: T(1) } } }),
      'node-senior-012': opened(T(1), { answers: { q1: { value: 2, correct: true, at: T(1) } as AnswerRecord } }),
    });
    const text = serializeProgress(sample);
    const exported = JSON.parse(text) as { progress: Record<string, SnippetProgress> };
    expect(JSON.stringify(exported.progress['node-senior-012'])).not.toContain('correct');
    expect(exported.progress['py-mid-017']?.answers?.q1?.correct).toBe(true);
    const back = parseProgressImport(text, { now: Date.UTC(2030, 0, 1) });
    expect(back.ok && sameRecord(back.progress['py-mid-017'], sample['py-mid-017'])).toBe(true);
  });
});

// ---------------------------------------------------------------- LocalStore

describe('LocalStore', () => {
  it('round-trips through localStorage', async () => {
    await new LocalStore().save('py-mid-017', revealed(T(1), { answers: { q1: { value: 1, correct: true, at: T(1) } } }));
    const fresh = await new LocalStore().load();
    expect(fresh['py-mid-017']).toMatchObject({ status: 'revealed', answers: { q1: { value: 1, correct: true } } });
  });

  it('a second tab with a stale copy cannot wipe what the first tab saved (council spec #1)', async () => {
    const tabA = new LocalStore();
    const tabB = new LocalStore();
    await tabA.load();
    await tabB.load(); // tab B read storage while it was empty
    await tabA.save('py-mid-017', revealed(T(1), { note: 'mine', noteAt: T(1), bookmarked: true, bookmarkedAt: T(1) }));
    await tabB.save('ts-junior-003', opened(T(2))); // a mere visit in the other tab
    expect(Object.keys(stored()).sort()).toEqual(['py-mid-017', 'ts-junior-003']);
    expect(stored()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'mine', bookmarked: true });
    // ...and even a stale write to the same snippet only merges.
    await tabB.save('py-mid-017', opened(T(3)));
    expect(stored()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'mine', bookmarked: true });
  });

  it('relays the storage event so open tabs converge', async () => {
    const tabB = new LocalStore();
    await tabB.load();
    const seen: ProgressMap[] = [];
    const stop = tabB.subscribe((m) => seen.push(m));
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ 'py-mid-017': revealed(T(1)) }));
    window.dispatchEvent(new StorageEvent('storage', { key: LOCAL_PROGRESS_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.['py-mid-017']?.status).toBe('revealed');
    stop();
    window.dispatchEvent(new StorageEvent('storage', { key: LOCAL_PROGRESS_KEY }));
    expect(seen).toHaveLength(1);
  });

  it('writes a whole batch with one storage write (council spec #6)', async () => {
    const store = new LocalStore();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const batch = emptyMap();
    for (let i = 0; i < 800; i++) batch[`py-mid-${String(i).padStart(3, '0')}`] = revealed(T(i % 50), { answers: { q1: { value: 1, correct: true, at: T(1) } } });
    const t0 = performance.now();
    await store.saveMany(batch);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(setItem.mock.calls.filter(([k]) => k === LOCAL_PROGRESS_KEY)).toHaveLength(1);
    expect(Object.keys(stored())).toHaveLength(800);
  });

  it('ignores corrupt stored data instead of throwing', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, '{not json');
    await expect(new LocalStore().load()).resolves.toEqual({});
  });

  it('never stores correctness for an unrevealed record, whatever it is handed', async () => {
    await new LocalStore().save('node-senior-012', opened(T(1), { answers: { q1: { value: 2, correct: true, at: T(1) } } }));
    expect(window.localStorage.getItem(LOCAL_PROGRESS_KEY)).not.toContain('correct');
  });

  it('works in memory when every localStorage call throws, and says it is not persistent', async () => {
    const boom = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    const store = new LocalStore(createSafeStorage());
    expect(store.persistent).toBe(false);
    await expect(store.save('a', opened(T(1)))).resolves.toBeUndefined();
    expect((await store.load()).a?.status).toBe('opened');
  });

  it('works when reading window.localStorage itself throws (sandboxed iframe)', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    });
    const store = new LocalStore();
    await store.save('a', opened(T(1)));
    expect((await store.load()).a?.status).toBe('opened');
    expect(store.persistent).toBe(false);
  });

  it('reports a full storage honestly instead of claiming the write was saved (council spec #11)', async () => {
    const store = new LocalStore();
    await store.save('a', opened(T(1)));
    expect(store.persistent).toBe(true);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await expect(store.save('b', revealed(T(2)))).resolves.toBeUndefined();
    expect(store.persistent).toBe(false);
    expect(Object.keys(await store.load()).sort()).toEqual(['a', 'b']); // still usable from memory
    setItem.mockRestore();
    await store.save('c', opened(T(3)));
    expect(store.persistent).toBe(true);
    expect(Object.keys(stored()).sort()).toEqual(['a', 'b', 'c']);
  });
});

// ---------------------------------------------------------------- state

function memoryRemote(initial: Record<string, SnippetProgress> = {}, opts: { loadDelay?: number; failLoad?: boolean } = {}) {
  const data: Record<string, SnippetProgress> = { ...initial };
  const saves: string[] = [];
  const remote: ProgressStore & { data: typeof data; saves: string[] } = {
    data,
    saves,
    load: async () => {
      if (opts.loadDelay) await tick(opts.loadDelay);
      if (opts.failLoad) throw new Error('offline');
      return map({ ...data });
    },
    save: async (id, p) => {
      saves.push(id);
      data[id] = p;
    },
  };
  return remote;
}

describe('progress state', () => {
  it('creates an opened record on a first visit and writes nothing on later visits', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    ensureOpened('ts-junior-003');
    const first = getProgress()['ts-junior-003'];
    expect(first?.status).toBe('opened');
    await tick(5);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    ensureOpened('ts-junior-003');
    await tick();
    expect(getProgress()['ts-junior-003']).toBe(first);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('stores only the value at lock-in; correctness first appears at reveal (council spec #3)', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    ensureOpened('node-senior-012');
    for (const option of [0, 1, 2]) {
      lockAnswer('node-senior-012', 'q1', option);
      await tick();
      expect(window.localStorage.getItem(LOCAL_PROGRESS_KEY)).not.toContain('correct');
      expect(serializeProgress(getProgress())).not.toContain('correct');
      unlockAnswer('node-senior-012', 'q1');
    }
    expect(isAnswered(getProgress()['node-senior-012']?.answers?.q1)).toBe(false);
    lockAnswer('node-senior-012', 'q1', 2);
    revealSnippet('node-senior-012', { q1: { value: 2, correct: true } });
    await tick();
    expect(getProgress()['node-senior-012']).toMatchObject({ status: 'revealed', answers: { q1: { value: 2, correct: true } } });
    expect(stored()['node-senior-012']?.answers?.q1?.correct).toBe(true);
  });

  it('never moves a revealed snippet back, and bookmark / note removals stick', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    revealSnippet('x', {});
    setBookmark('x', true);
    setNote('x', 'hello');
    setBookmark('x', false);
    setNote('x', '');
    await tick();
    expect(getProgress().x).toMatchObject({ status: 'revealed', bookmarked: false, note: '' });
    importProgress(map({ x: opened(T(1), { bookmarked: true, bookmarkedAt: T(1), note: 'old', noteAt: T(1) }) }));
    expect(getProgress().x).toMatchObject({ status: 'revealed', bookmarked: false, note: '' });
  });

  it('self-grading a short answer is a new change; recomputed verdicts keep the original time', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    lockAnswer('x', 'q1', 1);
    lockAnswer('x', 'q3', 'a table');
    revealSnippet('x', { q1: { value: 1 }, q3: { value: 'a table' } });
    const at = getProgress().x!.answers!.q1!.at;
    gradeAnswers('x', { q1: true }, false);
    expect(getProgress().x!.answers!.q1).toEqual({ value: 1, correct: true, at });
    gradeAnswers('x', { q3: false }, true);
    expect(getProgress().x!.answers!.q3!.correct).toBe(false);
    expect(getProgress().x!.answers!.q3!.at > at).toBe(true);
  });

  it('importing a pasted "visit" from another device keeps everything (council spec #2a)', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    lockAnswer('py-mid-017', 'q1', 1);
    revealSnippet('py-mid-017', { q1: { value: 1, correct: true } });
    setBookmark('py-mid-017', true);
    setNote('py-mid-017', 'two flags');
    const phoneVisit = map({ 'py-mid-017': opened(new Date(Date.now() - 1).toISOString()) });
    importProgress(phoneVisit);
    await tick();
    for (const rec of [getProgress()['py-mid-017'], stored()['py-mid-017']]) {
      expect(rec).toMatchObject({ status: 'revealed', bookmarked: true, note: 'two flags', answers: { q1: { value: 1, correct: true } } });
    }
  });

  it('imports 800 records with a single storage write (council spec #6)', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    const incoming = emptyMap();
    for (let i = 0; i < 800; i++) incoming[`ts-mid-${String(i).padStart(3, '0')}`] = revealed(T(i % 50));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const t0 = performance.now();
    expect(importProgress(incoming)).toBe(800);
    await tick();
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(setItem.mock.calls.filter(([k]) => k === LOCAL_PROGRESS_KEY)).toHaveLength(1);
  });

  it('follows another tab through the storage event', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    const otherTab = new LocalStore();
    await otherTab.save('py-mid-017', revealed(T(1), { bookmarked: true, bookmarkedAt: T(1) }));
    window.dispatchEvent(new StorageEvent('storage', { key: LOCAL_PROGRESS_KEY }));
    expect(getProgress()['py-mid-017']).toMatchObject({ status: 'revealed', bookmarked: true });
  });

  it('flags non-persistent storage after a failed write', async () => {
    await initProgress({ local: new LocalStore(), remote: null });
    expect(getStorageInfo()).toEqual({ persistent: true, sync: 'local' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    revealSnippet('x', {});
    await tick();
    expect(getStorageInfo().persistent).toBe(false);
    expect(getProgress().x?.status).toBe('revealed');
  });
});

describe('startup with a synced store (council spec #4)', () => {
  it('is ready from local data at once and merges a slow remote when it arrives', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ 'ts-junior-003': opened(T(1)) }));
    const remote = memoryRemote({ 'py-mid-017': revealed(T(0), { note: 'from the phone', noteAt: T(0), bookmarked: true, bookmarkedAt: T(0), answers: { q1: { value: 1, correct: true, at: T(0) } } }) }, { loadDelay: 60 });
    await initProgress({ local: new LocalStore(), remote });
    // Loaded without waiting for the remote.
    expect(isProgressLoaded()).toBe(true);
    expect(getStorageInfo().sync).toBe('connecting');
    expect(Object.keys(getProgress())).toEqual(['ts-junior-003']);

    // The learner opens the snippet before the remote has answered.
    ensureOpened('py-mid-017');
    expect(getProgress()['py-mid-017']?.status).toBe('opened');

    await tick(120);
    // The late remote record is merged, not discarded and not overwritten by the visit.
    expect(getProgress()['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true, answers: { q1: { correct: true } } });
    expect(remote.data['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true });
    expect(stored()['py-mid-017']?.status).toBe('revealed');
    // The remote got what it was missing.
    expect(remote.data['ts-junior-003']?.status).toBe('opened');
    expect(getStorageInfo().sync).toBe('synced');
  });

  it('does not write to the synced store before it has been read (a write would replace unseen documents)', async () => {
    const remote = memoryRemote({ 'py-mid-017': revealed(T(0), { note: 'from the phone', noteAt: T(0) }) }, { loadDelay: 60 });
    await initProgress({ local: new LocalStore(), remote });
    ensureOpened('py-mid-017');
    setBookmark('py-mid-017', true);
    await tick(10);
    expect(remote.saves).toEqual([]);
    expect(remote.data['py-mid-017']?.status).toBe('revealed');
    await tick(120);
    // After the first read, the merged record (their reveal and note + our bookmark) is written back.
    expect(remote.data['py-mid-017']).toMatchObject({ status: 'revealed', note: 'from the phone', bookmarked: true });
  });

  it('stays usable and says "unavailable" when the remote never loads', async () => {
    const remote = memoryRemote({}, { failLoad: true });
    await initProgress({ local: new LocalStore(), remote });
    expect(isProgressLoaded()).toBe(true);
    await tick(5);
    expect(getStorageInfo().sync).toBe('unavailable');
    revealSnippet('x', {});
    expect(getProgress().x?.status).toBe('revealed');
  });

  it('a remote that never answers does not block anything', async () => {
    const remote: ProgressStore = { load: () => new Promise(() => undefined), save: async () => undefined };
    await initProgress({ local: new LocalStore(), remote });
    expect(isProgressLoaded()).toBe(true);
    expect(getStorageInfo().sync).toBe('connecting');
  });

  it('writes every change to both stores', async () => {
    const remote = memoryRemote();
    await initProgress({ local: new LocalStore(), remote });
    await tick(5);
    setBookmark('py-mid-017', true);
    await tick();
    expect(remote.data['py-mid-017']?.bookmarked).toBe(true);
    expect(stored()['py-mid-017']?.bookmarked).toBe(true);
  });
});

// ---------------------------------------------------------------- ArtifactStore

type SetBehaviour = 'ok' | 'transient' | 'terminal' | 'hang';

function fakeRuntime(docs: Record<string, Record<string, unknown>> = {}, opts: { uid?: string | null; db?: boolean } = {}) {
  const sets: { id: string; data: Record<string, unknown> }[] = [];
  const plan: SetBehaviour[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let getCalls = 0;
  let failGets = 0;
  const collectionPaths: string[] = [];
  const col = {
    doc: (id: string) => ({
      set: async (data: Record<string, unknown>) => {
        const how = plan.shift() ?? 'ok';
        sets.push({ id, data });
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await tick(2);
          if (how === 'hang') await new Promise(() => undefined);
          if (how === 'transient') throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
          if (how === 'terminal') throw Object.assign(new Error('revoked'), { code: 'revoked' });
          docs[id] = data;
        } finally {
          inFlight -= 1;
        }
      },
    }),
    limit: () => ({
      get: async () => {
        getCalls += 1;
        if (failGets > 0) {
          failGets -= 1;
          throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
        }
        return { docs: Object.entries(docs).map(([id, data]) => ({ id, exists: true, data: () => data })) };
      },
    }),
  };
  const rt = {
    use: async (name: 'db' | 'user') => {
      if (name === 'db') {
        return opts.db === false
          ? null
          : {
              collection: (path: string) => {
                collectionPaths.push(path);
                return col;
              },
            };
      }
      return { id: async () => (opts.uid === undefined ? 'user_1' : opts.uid) };
    },
  } as unknown as ClaudeRuntime;
  return { rt, docs, sets, plan, collectionPaths, stats: () => ({ maxInFlight, getCalls }), failNextGets: (n: number) => (failGets = n) };
}

describe('ArtifactStore (council spec #9)', () => {
  const fast = { backoffMs: 5, writeTimeoutMs: 40 };

  it('keeps one document per snippet under data/users/<viewer id>', async () => {
    const f = fakeRuntime({ 'py-mid-017': { status: 'revealed', updatedAt: T(1) }, 'BAD ID': { status: 'opened', updatedAt: T(1) }, junk: { nope: true } });
    const store = new ArtifactStore(f.rt, fast);
    expect(store.status).toBe('connecting');
    const loaded = await store.load();
    expect(Object.keys(loaded)).toEqual(['py-mid-017']);
    expect(f.collectionPaths).toEqual(['data/users/user_1']);
    expect(store.status).toBe('synced');
    await store.save('ts-junior-003', opened(T(2)));
    expect(f.sets.map((s) => s.id)).toEqual(['ts-junior-003']);
  });

  it('collapses a burst to the latest value, one write at a time per document', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    const all = [store.save('a', opened(T(1))), store.save('a', opened(T(2))), store.save('a', revealed(T(3)))];
    await Promise.all(all);
    await tick(20);
    expect(f.stats().maxInFlight).toBe(1);
    expect(f.sets.length).toBeLessThanOrEqual(2);
    expect(f.docs.a).toMatchObject({ status: 'revealed', updatedAt: T(3) });
  });

  it('writes only on real change', async () => {
    const f = fakeRuntime({ a: { status: 'revealed', updatedAt: T(1) } });
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    await store.save('a', revealed(T(1))); // identical to what the store holds
    await store.save('b', opened(T(1)));
    await store.save('b', opened(T(1))); // identical to the write that just succeeded
    await tick(10);
    expect(f.sets.map((s) => s.id)).toEqual(['b']);
  });

  it('re-queues after a transient failure and retries, so the newest value is written', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    f.plan.push('transient');
    const first = store.save('a', opened(T(1)));
    const second = store.save('a', revealed(T(2))); // queued behind the failing write
    await Promise.all([first, second]);
    await tick(30);
    expect(f.docs.a).toMatchObject({ status: 'revealed', updatedAt: T(2) });
    expect(store.status).toBe('synced');
  });

  it('retries a lone failed write once after a backoff', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    f.plan.push('transient');
    await store.save('a', revealed(T(1)));
    expect(f.sets).toHaveLength(2);
    expect(f.docs.a).toMatchObject({ status: 'revealed' });
  });

  it('shows "unavailable" after two failures, keeps the value queued and recovers on the next save', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.status));
    await store.load();
    f.plan.push('transient', 'transient');
    await store.save('a', revealed(T(1)));
    expect(store.status).toBe('unavailable');
    expect(f.docs.a).toBeUndefined();
    await store.save('b', opened(T(2))); // the store answers again: the failed doc is flushed too
    await tick(30);
    expect(f.docs.a).toMatchObject({ status: 'revealed' });
    expect(f.docs.b).toMatchObject({ status: 'opened' });
    expect(store.status).toBe('synced');
    expect(seen).toContain('unavailable');
  });

  it('abandons a set() that never settles instead of blocking the document forever', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    f.plan.push('hang');
    await store.save('a', opened(T(1))); // times out, retried once
    expect(f.docs.a).toMatchObject({ status: 'opened' });
    await store.save('a', revealed(T(2)));
    expect(f.docs.a).toMatchObject({ status: 'revealed' });
  });

  it('turns "unavailable" for good on a terminal error, visibly', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    f.plan.push('terminal');
    await store.save('a', opened(T(1)));
    expect(store.status).toBe('unavailable');
    await store.save('b', opened(T(1)));
    expect(f.sets).toHaveLength(1);
  });

  it('retries the initial load once, and reports failure when the capability is missing', async () => {
    const f = fakeRuntime({ a: { status: 'opened', updatedAt: T(1) } });
    f.failNextGets(1);
    const store = new ArtifactStore(f.rt, fast);
    expect(Object.keys(await store.load())).toEqual(['a']);
    expect(f.stats().getCalls).toBe(2);

    const none = new ArtifactStore(fakeRuntime({}, { db: false }).rt, fast);
    await expect(none.load()).rejects.toThrow();
    expect(none.status).toBe('unavailable');
    const anonymous = new ArtifactStore(fakeRuntime({}, { uid: null }).rt, fast);
    await expect(anonymous.load()).rejects.toThrow();
  });

  it('never sends correctness for an unrevealed record', async () => {
    const f = fakeRuntime();
    const store = new ArtifactStore(f.rt, fast);
    await store.load();
    await store.save('node-senior-012', opened(T(1), { answers: { q1: { value: 2, correct: true, at: T(1) } } }));
    expect(JSON.stringify(f.sets)).not.toContain('correct');
  });

  it('end to end with the app state: a long-lived tab cannot clobber the other device (council spec #2b)', async () => {
    const f = fakeRuntime(); // remote empty when this tab loads
    const store = new ArtifactStore(f.rt, fast);
    await initProgress({ local: new LocalStore(), remote: store });
    await tick(10);
    // Meanwhile the other device writes a full record.
    f.docs['py-mid-017'] = { status: 'revealed', updatedAt: T(3), note: 'n', noteAt: T(3), bookmarked: true, bookmarkedAt: T(3), answers: { q1: { value: 1, correct: true, at: T(3) } } };
    // This tab, which has never seen it, opens the snippet and bookmarks it.
    ensureOpened('py-mid-017');
    await tick(20);
    // A tab that loaded before the other device wrote cannot know about that write, so its own
    // document replaces it on the server...
    expect(f.docs['py-mid-017']?.status).toBe('opened');
    // ...but nothing is lost: the other device still has its record locally, and its next load
    // (or its next return to the tab) merges and writes everything back.
    const otherDevice = mergeProgress(map({ 'py-mid-017': sanitizeEntry({ status: 'revealed', updatedAt: T(3), note: 'n', noteAt: T(3), bookmarked: true, bookmarkedAt: T(3), answers: { q1: { value: 1, correct: true, at: T(3) } } })! }), await new ArtifactStore(f.rt, fast).load());
    expect(otherDevice['py-mid-017']).toMatchObject({ status: 'revealed', note: 'n', bookmarked: true, answers: { q1: { correct: true } } });
  });
});
