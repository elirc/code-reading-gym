// Bug harness for the cache snapshot. Each test works in its own temporary directory, removed
// afterwards. The contract is a round trip: what dumpCache saves, warmCache restores into a fresh
// Map. On the original the Map is serialised as `{}`, so the round-trip tests fail. The rest pin what
// the serialisation does not touch: the count dumpCache returns, the atomic rename, expiry filtering
// on both sides, the version check, a missing file, and a corrupt file being reported.
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadTarget } from '../../_lib/target';

interface Entry {
  value: unknown;
  expiresAt: number;
}
type Cache = Map<string, Entry>;
interface Snapshot {
  dumpCache(cache: Cache, path: string, now?: number): Promise<number>;
  warmCache(cache: Cache, path: string, now?: number): Promise<number>;
}

const { dumpCache, warmCache } = await loadTarget<Snapshot>(import.meta.url);

const NOW = 1_800_000_000_000;
let dir = '';
let file = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crg-node-junior-075-'));
  file = join(dir, 'cache.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function sampleCache(): Cache {
  return new Map<string, Entry>([
    ['/v1/products/42', { value: { id: 42, name: 'Kettle' }, expiresAt: NOW + 60_000 }],
    ['/v1/products/43', { value: { id: 43, name: 'Toaster' }, expiresAt: NOW + 5_000 }],
    ['/v1/stock?sku=K-1', { value: [3, 'warehouse-b'], expiresAt: NOW - 1 }],
    ['/v1/rates', { value: null, expiresAt: NOW + 1 }],
  ]);
}

describe('a dumped cache is restored on the next start', () => {
  it('restores every live entry into a fresh cache', async () => {
    await dumpCache(sampleCache(), file, NOW);
    const warmed: Cache = new Map();
    expect(await warmCache(warmed, file, NOW)).toBe(3);
    expect(Object.fromEntries(warmed)).toEqual({
      '/v1/products/42': { value: { id: 42, name: 'Kettle' }, expiresAt: NOW + 60_000 },
      '/v1/products/43': { value: { id: 43, name: 'Toaster' }, expiresAt: NOW + 5_000 },
      '/v1/rates': { value: null, expiresAt: NOW + 1 },
    });
  });

  it('writes the entries into the file', async () => {
    await dumpCache(sampleCache(), file, NOW);
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.version).toBe(1);
    expect(saved.savedAt).toBe(NOW);
    expect(Object.keys(saved.entries).sort()).toEqual([
      '/v1/products/42',
      '/v1/products/43',
      '/v1/rates',
    ]);
  });

  it('drops entries that expired between the dump and the restart', async () => {
    await dumpCache(sampleCache(), file, NOW);
    const warmed: Cache = new Map();
    expect(await warmCache(warmed, file, NOW + 10_000)).toBe(1);
    expect([...warmed.keys()]).toEqual(['/v1/products/42']);
  });
});

describe('behavior the serialisation does not touch', () => {
  it('returns the number of live entries and leaves no temporary file', async () => {
    expect(await dumpCache(sampleCache(), file, NOW)).toBe(3);
    expect(await readdir(dir)).toEqual(['cache.json']);
  });

  it('leaves the cache it dumps unchanged', async () => {
    const cache = sampleCache();
    await dumpCache(cache, file, NOW);
    expect(cache).toEqual(sampleCache());
  });

  it('restores live entries from a snapshot file in the documented format', async () => {
    const entries = {
      '/a': { value: 'fresh', expiresAt: NOW + 1 },
      '/b': { value: 'stale', expiresAt: NOW },
    };
    await writeFile(file, JSON.stringify({ version: 1, savedAt: NOW - 5, entries }));
    const warmed: Cache = new Map([['/c', { value: 'kept', expiresAt: NOW + 9 }]]);
    expect(await warmCache(warmed, file, NOW)).toBe(1);
    expect(Object.fromEntries(warmed)).toEqual({
      '/c': { value: 'kept', expiresAt: NOW + 9 },
      '/a': { value: 'fresh', expiresAt: NOW + 1 },
    });
  });

  it('starts cold when there is no snapshot or it has another version', async () => {
    const warmed: Cache = new Map();
    expect(await warmCache(warmed, join(dir, 'missing.json'), NOW)).toBe(0);
    await writeFile(file, JSON.stringify({ version: 2, entries: { '/a': { value: 1, expiresAt: NOW + 1 } } }));
    expect(await warmCache(warmed, file, NOW)).toBe(0);
    expect(warmed.size).toBe(0);
  });

  it('reports a corrupt snapshot instead of starting cold', async () => {
    await writeFile(file, '{"version":1,"entries":');
    await expect(warmCache(new Map(), file, NOW)).rejects.toThrow(SyntaxError);
  });
});
