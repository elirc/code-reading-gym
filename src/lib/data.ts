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

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Minimum shape the screens rely on. A file that fails this is treated like a failed request, so
 * the learner gets the retry card instead of a crash.
 */
export function isUsableSnippet(v: unknown, id: string): v is Snippet {
  if (!isRecord(v) || v.id !== id || typeof v.title !== 'string') return false;
  const code = v.code;
  if (!isRecord(code) || typeof code.source !== 'string' || !isStringArray(code.html) || code.html.length === 0) return false;
  if (!Array.isArray(v.questions) || !v.questions.every((q) => isRecord(q) && typeof q.id === 'string' && typeof q.prompt === 'string')) return false;
  if (!Array.isArray(v.review) || !v.review.every((c) => isRecord(c) && typeof c.start === 'number' && typeof c.end === 'number' && typeof c.html === 'string')) return false;
  if (!Array.isArray(v.writeup) || !v.writeup.every((w) => isRecord(w) && typeof w.section === 'string' && typeof w.html === 'string')) return false;
  if (v.improved !== undefined && !(isRecord(v.improved) && isStringArray(v.improved.html))) return false;
  if (v.diff !== undefined && !Array.isArray(v.diff)) return false;
  return isStringArray(v.tags) && isStringArray(v.smells ?? []) && isStringArray(v.refactorings ?? []);
}

export function loadSnippet(id: string): Promise<Snippet> {
  if (!isValidId(id)) return Promise.reject(new Error('Invalid snippet id'));
  let p = snippetPromises.get(id);
  if (!p) {
    p = getJson<unknown>(`${DATA_BASE}/s/${id}.json`).then((data) => {
      if (!isUsableSnippet(data, id)) throw new Error(`s/${id}.json has an unexpected shape`);
      return { ...data, smells: data.smells ?? [], refactorings: data.refactorings ?? [], bugClass: data.bugClass ?? null };
    });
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
