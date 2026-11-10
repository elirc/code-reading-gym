import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSafeStorage, type KeyValue } from '../lib/storage';
import { composeStores, createProgressStore, LocalStore, mergeProgress } from './index';
import { LOCAL_PROGRESS_KEY } from './LocalStore';
import { getProgress, importProgress, initProgress, updateProgress } from './state';
import type { ProgressMap, ProgressStore, SnippetProgress } from './types';
import { parseProgressImport, serializeProgress } from './validate';

const at = (iso: string, extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'opened', updatedAt: iso, ...extra });
const T1 = '2026-11-01T10:00:00.000Z';
const T2 = '2026-11-02T10:00:00.000Z';
const T3 = '2026-11-03T10:00:00.000Z';

afterEach(() => vi.restoreAllMocks());

describe('mergeProgress', () => {
  it('keeps records that exist on one side only', () => {
    expect(mergeProgress({ a: at(T1) }, { b: at(T2) })).toEqual({ a: at(T1), b: at(T2) });
  });

  it('takes the newer record per snippet, whole', () => {
    const a: ProgressMap = { x: at(T1, { note: 'old', bookmarked: true }), y: at(T3, { status: 'revealed' }) };
    const b: ProgressMap = { x: at(T2, { note: 'new' }), y: at(T2) };
    const merged = mergeProgress(a, b);
    expect(merged.x).toEqual(at(T2, { note: 'new' })); // no field-level merge: the bookmark from the older record is gone
    expect(merged.y).toEqual(at(T3, { status: 'revealed' }));
  });

  it('is symmetric when timestamps differ', () => {
    const a: ProgressMap = { x: at(T1), y: at(T3) };
    const b: ProgressMap = { x: at(T2), z: at(T1) };
    expect(mergeProgress(a, b)).toEqual(mergeProgress(b, a));
  });

  it('never un-reveals on an exact tie', () => {
    expect(mergeProgress({ x: at(T1) }, { x: at(T1, { status: 'revealed' }) }).x?.status).toBe('revealed');
    expect(mergeProgress({ x: at(T1, { status: 'revealed' }) }, { x: at(T1) }).x?.status).toBe('revealed');
  });

  it('does not mutate its inputs', () => {
    const a: ProgressMap = { x: at(T1) };
    const b: ProgressMap = { x: at(T2) };
    const copyA = structuredClone(a);
    const copyB = structuredClone(b);
    mergeProgress(a, b);
    expect(a).toEqual(copyA);
    expect(b).toEqual(copyB);
  });

  it('treats an unparseable timestamp as oldest', () => {
    expect(mergeProgress({ x: at('garbage', { note: 'bad' }) }, { x: at(T1) }).x).toEqual(at(T1));
  });
});

describe('LocalStore', () => {
  it('round-trips through localStorage', async () => {
    const store = new LocalStore();
    await store.save('py-mid-017', at(T1, { status: 'revealed', answers: { q1: { correct: true, value: 1 } } }));
    expect(JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}')).toHaveProperty('py-mid-017');
    const fresh = await new LocalStore().load();
    expect(fresh['py-mid-017']?.status).toBe('revealed');
    expect(fresh['py-mid-017']?.answers?.q1).toEqual({ correct: true, value: 1 });
  });

  it('ignores corrupt stored data instead of throwing', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, '{not json');
    await expect(new LocalStore().load()).resolves.toEqual({});
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ ok: at(T1), bad: { status: 'nope' }, 'BAD ID': at(T1) }));
    await expect(new LocalStore().load()).resolves.toEqual({ ok: at(T1) });
  });

  it('works in memory when every localStorage call throws', async () => {
    const boom = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    const storage = createSafeStorage();
    expect(storage.persistent).toBe(false);
    const store = new LocalStore(storage);
    await expect(store.load()).resolves.toEqual({});
    await expect(store.save('a', at(T1))).resolves.toBeUndefined();
    await expect(store.load()).resolves.toEqual({ a: at(T1) });
  });

  it('works when reading window.localStorage itself throws (sandboxed iframe)', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    });
    const store = createProgressStore();
    await store.save('a', at(T1));
    await expect(store.load()).resolves.toEqual({ a: at(T1) });
  });

  it('survives a storage that fails part-way through the session', async () => {
    const storage = createSafeStorage();
    const store = new LocalStore(storage);
    await store.save('a', at(T1));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    await expect(store.save('b', at(T2))).resolves.toBeUndefined();
    await expect(store.load()).resolves.toEqual({ a: at(T1), b: at(T2) });
  });
});

describe('composeStores (the sync seam)', () => {
  const memoryStore = (initial: ProgressMap): ProgressStore & { data: ProgressMap } => {
    const data = { ...initial };
    return {
      data,
      load: async () => ({ ...data }),
      save: async (id, p) => {
        data[id] = p;
      },
    };
  };

  it('merges on load and writes each side what it was missing', async () => {
    const local = memoryStore({ a: at(T1), b: at(T3, { status: 'revealed' }) });
    const remote = memoryStore({ a: at(T2, { status: 'revealed' }), c: at(T1) });
    const merged = await composeStores(local, remote).load();
    expect(Object.keys(merged).sort()).toEqual(['a', 'b', 'c']);
    expect(merged.a?.status).toBe('revealed');
    await Promise.resolve();
    expect(local.data).toEqual(merged);
    expect(remote.data).toEqual(merged);
  });

  it('falls back to local progress when the remote fails, and never rejects on save', async () => {
    const local = memoryStore({ a: at(T1) });
    const remote: ProgressStore = { load: () => Promise.reject(new Error('offline')), save: () => Promise.reject(new Error('offline')) };
    const store = composeStores(local, remote);
    await expect(store.load()).resolves.toEqual({ a: at(T1) });
    await expect(store.save('b', at(T2))).resolves.toBeUndefined();
    expect(local.data.b).toEqual(at(T2));
  });

  it('falls back to local progress when the remote hangs', async () => {
    const local = memoryStore({ a: at(T1) });
    const remote: ProgressStore = { load: () => new Promise(() => undefined), save: async () => undefined };
    await expect(composeStores(local, remote, 10).load()).resolves.toEqual({ a: at(T1) });
  });
});

describe('progress state', () => {
  it('creates an opened record, stamps updatedAt and persists through the store', async () => {
    await initProgress(new LocalStore());
    updateProgress('ts-junior-003', {});
    const p = getProgress()['ts-junior-003'];
    expect(p?.status).toBe('opened');
    expect(Number.isNaN(Date.parse(p?.updatedAt ?? ''))).toBe(false);
    expect((await new LocalStore().load())['ts-junior-003']?.status).toBe('opened');
  });

  it('never moves a revealed snippet back to opened', async () => {
    await initProgress(new LocalStore());
    updateProgress('x', { status: 'revealed' });
    updateProgress('x', { status: 'opened', bookmarked: true });
    expect(getProgress().x).toMatchObject({ status: 'revealed', bookmarked: true });
  });

  it('imports with last-write-wins and reports how many records changed', async () => {
    await initProgress(new LocalStore());
    updateProgress('x', { note: 'mine' }); // stamped "now"
    const changed = importProgress({ x: at(T1, { note: 'older' }), y: at(T2, { status: 'revealed' }) });
    expect(changed).toBe(1);
    expect(getProgress().x?.note).toBe('mine');
    expect(getProgress().y?.status).toBe('revealed');
    expect((await new LocalStore().load()).y?.status).toBe('revealed');
  });
});

describe('copy / paste progress', () => {
  const sample: ProgressMap = {
    'py-mid-017': at(T2, { status: 'revealed', bookmarked: true, note: 'flags', answers: { q1: { correct: true, value: 1 }, q3: { correct: false, value: { text: 'table', graded: false } } } }),
    'ts-junior-003': at(T1),
  };

  it('round-trips an export', () => {
    const result = parseProgressImport(serializeProgress(sample));
    expect(result).toEqual({ ok: true, progress: sample, count: 2, skipped: 0 });
  });

  it('accepts a bare id-to-record map', () => {
    const result = parseProgressImport(JSON.stringify(sample));
    expect(result.ok && result.count).toBe(2);
  });

  it.each([
    ['', /Nothing to import/],
    ['   ', /Nothing to import/],
    ['{oops', /not valid JSON/],
    ['[1,2,3]', /not an object/],
    ['"text"', /not an object/],
    [JSON.stringify({ app: 'something-else', version: 1, progress: {} }), /different app/],
    [JSON.stringify({ app: 'code-reading-gym', version: 99, progress: {} }), /newer version/],
    [JSON.stringify({ app: 'code-reading-gym', version: 1, progress: [] }), /no progress records/],
    [JSON.stringify({ a: { status: 'done', updatedAt: T1 } }), /None of the records/],
  ])('rejects %j with a readable message', (text, message) => {
    const result = parseProgressImport(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });

  it('keeps valid records, drops invalid ones and strips unknown fields', () => {
    const result = parseProgressImport(
      JSON.stringify({
        good: { status: 'revealed', updatedAt: T1, extra: '<script>', bookmarked: 'yes', note: 42, answers: { q1: { correct: 'true', value: 1 }, q2: { correct: false, value: [2, 3] } } },
        'bad-date': { status: 'opened', updatedAt: 'yesterday' },
        'bad-status': { status: 'finished', updatedAt: T1 },
        'not an id!': { status: 'opened', updatedAt: T1 },
        __proto__: { status: 'opened', updatedAt: T1 },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.count).toBe(1);
    expect(result.skipped).toBeGreaterThanOrEqual(3);
    expect(result.progress.good).toEqual({ status: 'revealed', updatedAt: T1, answers: { q2: { correct: false, value: [2, 3] } } });
    expect(Object.getPrototypeOf(result.progress)).toBe(Object.prototype);
  });
});

describe('storage wrapper', () => {
  it('reports persistence and stores values', () => {
    const s: KeyValue = createSafeStorage();
    expect(s.persistent).toBe(true);
    s.set('k', 'v');
    expect(s.get('k')).toBe('v');
    s.remove('k');
    expect(s.get('k')).toBeNull();
  });
});
