// Loads the hand-built fixture library (e2e/fixtures/data) for unit tests and stubs fetch with it.
// Round 2: the JSON predates `keyIdea`, so it is added here the way the compiler derives it (the first
// bullet of the Takeaways section), on both the index entries and the snippet files.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import type { IndexFile, Snippet, SnippetMeta } from '../types';

const dir = resolve(process.cwd(), 'e2e/fixtures/data');
const readJson = <T,>(file: string): T => JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as T;

/** The compiler's keyIdea: the inner HTML of the first list item of the Takeaways write-up section. */
export function keyIdeaOf(s: Pick<Snippet, 'writeup'>): string | undefined {
  const html = s.writeup?.find((w) => w.section === 'Takeaways')?.html ?? '';
  const m = /<li>([\s\S]*?)<\/li>/.exec(html);
  return m?.[1]?.trim() || undefined;
}

function withKeyIdea(s: Snippet): Snippet {
  if (s.keyIdea) return s;
  const keyIdea = keyIdeaOf(s);
  return keyIdea ? { ...s, keyIdea } : s;
}

const rawIndex = readJson<IndexFile>('index.json');
const snippetCache = new Map<string, Snippet>();
export const snippet = (id: string): Snippet => {
  let s = snippetCache.get(id);
  if (!s) {
    s = withKeyIdea(readJson<Snippet>(`s/${id}.json`));
    snippetCache.set(id, s);
  }
  // A fresh copy per call: tests may mutate what they get.
  return JSON.parse(JSON.stringify(s)) as Snippet;
};

function metaWithKeyIdea(m: SnippetMeta): SnippetMeta {
  if (m.keyIdea) return m;
  try {
    const keyIdea = snippet(m.id).keyIdea;
    return keyIdea ? { ...m, keyIdea } : m;
  } catch {
    return m;
  }
}

export const indexFile: IndexFile = { ...rawIndex, snippets: rawIndex.snippets.map(metaWithKeyIdea) };
export const metas = indexFile.snippets;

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
      const m = /data\/(index\.json|s\/([a-z0-9-]+)\.json)$/.exec(url);
      try {
        if (!m?.[1]) throw new Error('unknown url');
        const body = m[2] ? JSON.stringify(snippet(m[2])) : JSON.stringify(indexFile);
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
