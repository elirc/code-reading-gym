// Loading of the compiled library. Relative URLs only: the app must run from any static host
// and inside a sandboxed frame.
import type { IndexFile, Snippet } from '../types';

const envBase = (import.meta.env?.VITE_DATA_BASE as string | undefined) ?? '';
const DATA_BASE = (envBase || './data').replace(/\/+$/, '');
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request for ${url} failed with status ${res.status}`);
  return (await res.json()) as T;
}

let indexPromise: Promise<IndexFile> | null = null;
const snippetPromises = new Map<string, Promise<Snippet>>();

export function loadIndex(): Promise<IndexFile> {
  if (!indexPromise) {
    indexPromise = getJson<IndexFile>(`${DATA_BASE}/index.json`).then((data) => {
      if (!data || !Array.isArray(data.snippets)) throw new Error('index.json has an unexpected shape');
      return data;
    });
    // A failed load must be retryable.
    indexPromise.catch(() => {
      indexPromise = null;
    });
  }
  return indexPromise;
}

export function isValidId(id: string): boolean {
  return ID_RE.test(id);
}

export function loadSnippet(id: string): Promise<Snippet> {
  if (!isValidId(id)) return Promise.reject(new Error('Invalid snippet id'));
  let p = snippetPromises.get(id);
  if (!p) {
    p = getJson<Snippet>(`${DATA_BASE}/s/${id}.json`);
    snippetPromises.set(id, p);
    p.catch(() => {
      if (snippetPromises.get(id) === p) snippetPromises.delete(id);
    });
  }
  return p;
}

/** Warm the cache for a snippet the learner is likely to open next. Errors are ignored. */
export function prefetchSnippet(id: string | null | undefined): void {
  if (id && isValidId(id)) void loadSnippet(id).catch(() => undefined);
}

export function clearDataCacheForTest(): void {
  indexPromise = null;
  snippetPromises.clear();
}
