// Validation for progress that arrives from outside the app: pasted JSON, localStorage, a remote store.
import type { AnswerRecord, ProgressMap, SnippetProgress } from './types';

export const EXPORT_APP = 'code-reading-gym';
export const EXPORT_VERSION = 1;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_NOTE = 10_000;
const MAX_ENTRIES = 5_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Returns a clean record, or null when the input is not a usable SnippetProgress. */
export function sanitizeEntry(raw: unknown): SnippetProgress | null {
  if (!isObject(raw)) return null;
  if (raw.status !== 'opened' && raw.status !== 'revealed') return null;
  if (typeof raw.updatedAt !== 'string' || Number.isNaN(Date.parse(raw.updatedAt))) return null;
  const out: SnippetProgress = { status: raw.status, updatedAt: new Date(raw.updatedAt).toISOString() };
  if (isObject(raw.answers)) {
    const answers: Record<string, AnswerRecord> = {};
    for (const [qid, a] of Object.entries(raw.answers)) {
      if (qid.length > 32 || !isObject(a) || typeof a.correct !== 'boolean') continue;
      // Round-trip through JSON to drop anything exotic and cap the size of a single answer.
      const text = JSON.stringify(a.value ?? null);
      if (text.length > 20_000) continue;
      answers[qid] = { correct: a.correct, value: JSON.parse(text) as unknown };
    }
    if (Object.keys(answers).length > 0) out.answers = answers;
  }
  if (raw.bookmarked === true) out.bookmarked = true;
  if (typeof raw.note === 'string' && raw.note.length > 0) out.note = raw.note.slice(0, MAX_NOTE);
  return out;
}

export function sanitizeMap(raw: unknown): { progress: ProgressMap; skipped: number } {
  const progress: ProgressMap = {};
  let skipped = 0;
  if (!isObject(raw)) return { progress, skipped };
  for (const [id, value] of Object.entries(raw).slice(0, MAX_ENTRIES)) {
    const entry = ID_RE.test(id) ? sanitizeEntry(value) : null;
    if (entry) progress[id] = entry;
    else skipped += 1;
  }
  return { progress, skipped };
}

export function serializeProgress(progress: ProgressMap, now: Date = new Date()): string {
  return JSON.stringify({ app: EXPORT_APP, version: EXPORT_VERSION, exportedAt: now.toISOString(), progress }, null, 2);
}

export type ImportResult =
  | { ok: true; progress: ProgressMap; count: number; skipped: number }
  | { ok: false; error: string };

/** Parses text produced by "Copy progress" (or a bare id → record map). Never throws. */
export function parseProgressImport(text: string): ImportResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Nothing to import. Paste the text from "Copy progress" first.' };
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'That is not valid JSON. Copy the whole text from the other device and try again.' };
  }
  if (!isObject(data)) return { ok: false, error: 'Expected a progress export, but this JSON is not an object.' };
  let body: unknown = data;
  if ('progress' in data) {
    if (data.app !== undefined && data.app !== EXPORT_APP) return { ok: false, error: 'This export comes from a different app.' };
    if (typeof data.version === 'number' && data.version > EXPORT_VERSION) {
      return { ok: false, error: 'This export was made by a newer version of the app.' };
    }
    body = data.progress;
  }
  if (!isObject(body)) return { ok: false, error: 'The export has no progress records.' };
  const { progress, skipped } = sanitizeMap(body);
  const count = Object.keys(progress).length;
  if (count === 0 && skipped > 0) return { ok: false, error: 'None of the records in this text are valid progress entries.' };
  return { ok: true, progress, count, skipped };
}
