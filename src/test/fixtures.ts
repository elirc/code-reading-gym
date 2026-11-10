// Loads the hand-built fixture library (e2e/fixtures/data) for unit tests and stubs fetch with it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import type { IndexFile, Snippet } from '../types';

const dir = resolve(process.cwd(), 'e2e/fixtures/data');
const readJson = <T,>(file: string): T => JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as T;

export const indexFile = readJson<IndexFile>('index.json');
export const metas = indexFile.snippets;
export const snippet = (id: string): Snippet => readJson<Snippet>(`s/${id}.json`);

export interface FetchStub {
  calls: string[];
  /** Make the next n requests fail with a network error. */
  failNext(n: number): void;
}

export function stubFetch(): FetchStub {
  const calls: string[] = [];
  let failures = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (failures > 0) {
        failures -= 1;
        throw new TypeError('network down');
      }
      const m = /data\/(index\.json|s\/[a-z0-9-]+\.json)$/.exec(url);
      try {
        if (!m?.[1]) throw new Error('unknown url');
        const body = readFileSync(resolve(dir, m[1]), 'utf8');
        return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response('not found', { status: 404 });
      }
    }),
  );
  return {
    calls,
    failNext(n) {
      failures = n;
    },
  };
}
