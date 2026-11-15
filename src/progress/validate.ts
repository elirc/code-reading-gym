// Validation for progress that arrives from outside the running app: pasted JSON, localStorage, the
// synced store. Everything is normalised to the shape in types.ts (per-field change times, ISO
// timestamps, no timestamp in the future, no correctness on unrevealed records).
import { MAX_FUTURE_MS } from './clock';
import { CALL_KINDS, CHECK_MARKS, CONFIDENCES, emptyMap, FLAG_SEVERITIES, type AnswerRecord, type CallRecord, type CheckRecord, type FlagRecord, type ProgressMap, type RecallRecord, type SnippetProgress } from './types';

export const EXPORT_APP = 'code-reading-gym';
export const EXPORT_VERSION = 2;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Longest note kept. The note field enforces the same limit while typing. */
export const MAX_NOTE = 10_000;
/** Longest short answer kept. The answer field enforces the same limit while typing. */
export const MAX_SHORT_ANSWER = 5_000;
/** Longest own review comment kept, and the most comments kept per snippet. */
export const MAX_FLAG_TEXT = 1_000;
export const MAX_FLAGS = 12;
const KEY_RE = /^[a-z0-9]{1,16}$/i;
const posInt = (v: unknown, max = 100_000): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
const MAX_ENTRIES = 5_000;
/** Stands in for "no time recorded" where a time is required: older than any real change. */
export const EPOCH = '1970-01-01T00:00:00.000Z';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Parses a timestamp. One rule everywhere (stored, synced, pasted): a time up to MAX_FUTURE_MS
 * (24 h) ahead of this device's clock is kept as written, because another device's clock may simply
 * run ahead and the hybrid clock (clock.ts) orders changes correctly within that bound. A time
 * further ahead than that is damaged or hostile and is clamped to now, so it cannot win every
 * merge forever.
 */
function time(raw: unknown, now: number): string | null {
  if (typeof raw !== 'string') return null;
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return null;
  return new Date(t > now + MAX_FUTURE_MS ? now : t).toISOString();
}

const maxTime = (...times: (string | undefined)[]): string | undefined => times.reduce<string | undefined>((m, t) => (t !== undefined && (m === undefined || t > m) ? t : m), undefined);

function sanitizeAnswer(raw: unknown, fallbackAt: string, revealed: boolean, now: number): AnswerRecord | null {
  if (!isObject(raw)) return null;
  const at = time(raw.at, now) ?? fallbackAt;
  if (raw.cleared === true) return { cleared: true, at };
  let value: unknown = raw.value;
  // Never dropped for being long: a string is cut to the limit the input field enforces.
  if (typeof value === 'string' && value.length > MAX_SHORT_ANSWER) value = value.slice(0, MAX_SHORT_ANSWER);
  let correct = typeof raw.correct === 'boolean' ? raw.correct : undefined;
  // Version 1 stored short answers as { text, graded } with `correct` meaningful only once graded.
  if (isObject(value) && typeof value.text === 'string' && typeof value.graded === 'boolean') {
    if (!value.graded) correct = undefined;
    value = value.text;
  }
  // Round-trip through JSON to drop anything exotic and cap the size of one answer.
  const text = JSON.stringify(value ?? null);
  if (text === undefined || text.length > 20_000) return null;
  const out: AnswerRecord = { value: JSON.parse(text) as unknown, at };
  // Correctness and finality are only ever kept on revealed records.
  if (revealed && correct !== undefined) out.correct = correct;
  if (revealed && raw.final === true) out.final = true;
  if (revealed && Array.isArray(raw.points)) {
    const points = [...new Set(raw.points.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 20))].sort((x, y) => x - y);
    out.points = points;
  }
  return out;
}

function sanitizeCall(raw: unknown, revealed: boolean, now: number): CallRecord | null {
  if (!isObject(raw) || !CALL_KINDS.includes(raw.kind as never)) return null;
  const out: CallRecord = { kind: raw.kind as CallRecord['kind'], at: time(raw.at, now) ?? EPOCH };
  if (CONFIDENCES.includes(raw.confidence as never)) out.confidence = raw.confidence as CallRecord['confidence'];
  if (raw.helped === true) out.helped = true;
  if (raw.primed === true) out.primed = true;
  if (typeof raw.seconds === 'number' && Number.isInteger(raw.seconds) && raw.seconds >= 0 && raw.seconds < 86_400) out.seconds = raw.seconds;
  if (revealed && raw.final === true) out.final = true;
  return out;
}

function sanitizeFlag(raw: unknown, revealed: boolean, now: number): FlagRecord | null {
  if (!isObject(raw)) return null;
  const at = time(raw.at, now) ?? EPOCH;
  if (raw.cleared === true) return { start: 1, end: 1, severity: 'nit', text: '', cleared: true, at };
  if (!posInt(raw.start) || !posInt(raw.end) || raw.end < raw.start || !FLAG_SEVERITIES.includes(raw.severity as never) || typeof raw.text !== 'string') return null;
  const out: FlagRecord = { start: raw.start, end: raw.end, severity: raw.severity as FlagRecord['severity'], text: raw.text.slice(0, MAX_FLAG_TEXT), at };
  if (typeof raw.rank === 'number' && Number.isInteger(raw.rank) && raw.rank >= 0 && raw.rank < 100) out.rank = raw.rank;
  if (revealed && raw.final === true) out.final = true;
  return out;
}

function sanitizeCheck(raw: unknown, now: number): CheckRecord | null {
  if (!isObject(raw) || !CHECK_MARKS.includes(raw.mark as never)) return null;
  return { mark: raw.mark as CheckRecord['mark'], at: time(raw.at, now) ?? EPOCH };
}

function sanitizeRecall(raw: unknown, now: number): RecallRecord | null {
  if (!isObject(raw) || typeof raw.hit !== 'boolean' || !posInt(raw.n, 1_000_000)) return null;
  return { hit: raw.hit, n: raw.n, at: time(raw.at, now) ?? EPOCH };
}

/** Returns a clean record, or null when the input is not a usable SnippetProgress. */
export function sanitizeEntry(raw: unknown, now: number = Date.now()): SnippetProgress | null {
  if (!isObject(raw)) return null;
  if (raw.status !== 'opened' && raw.status !== 'revealed') return null;
  const revealed = raw.status === 'revealed';
  const out: SnippetProgress = { status: raw.status, updatedAt: EPOCH };
  // A field without its own change time (version 1 data) gets none, or the epoch where one is
  // required. It is then older than every timed change, so old data can never bring back a note,
  // a bookmark or an answer that was cleared since.
  if (isObject(raw.answers)) {
    const answers = Object.create(null) as Record<string, AnswerRecord>;
    for (const [qid, a] of Object.entries(raw.answers)) {
      if (qid.length === 0 || qid.length > 32) continue;
      const clean = sanitizeAnswer(a, EPOCH, revealed, now);
      if (clean) answers[qid] = clean;
    }
    if (Object.keys(answers).length > 0) out.answers = answers;
  }
  if (typeof raw.bookmarked === 'boolean') {
    out.bookmarked = raw.bookmarked;
    const at = time(raw.bookmarkedAt, now);
    if (at) out.bookmarkedAt = at;
  }
  if (typeof raw.note === 'string') {
    out.note = raw.note.slice(0, MAX_NOTE);
    const at = time(raw.noteAt, now);
    if (at) out.noteAt = at;
  }
  const call = sanitizeCall(raw.call, revealed, now);
  if (call) out.call = call;
  if (isObject(raw.flags)) {
    const flags = Object.create(null) as Record<string, FlagRecord>;
    for (const [k, f] of Object.entries(raw.flags).slice(0, MAX_FLAGS * 2)) {
      const clean = KEY_RE.test(k) ? sanitizeFlag(f, revealed, now) : null;
      if (clean) flags[k] = clean;
    }
    if (Object.keys(flags).length > 0) out.flags = flags;
  }
  // Self-checks only make sense on a revealed snippet.
  if (revealed && isObject(raw.checks)) {
    const checks = Object.create(null) as Record<string, CheckRecord>;
    for (const [k, c] of Object.entries(raw.checks)) {
      const clean = /^\d{1,3}$/.test(k) ? sanitizeCheck(c, now) : null;
      if (clean) checks[k] = clean;
    }
    if (Object.keys(checks).length > 0) out.checks = checks;
  }
  if (revealed) {
    const at = time(raw.revealedAt, now);
    if (at) out.revealedAt = at;
    // A second pass only exists on a revealed snippet.
    const recall = sanitizeRecall(raw.recall, now);
    if (recall) out.recall = recall;
  }
  if (posInt(raw.epoch, 1_000_000)) out.epoch = raw.epoch;
  if (raw.reset === true) out.reset = true;
  // A record whose own time is missing or unreadable is repaired, not thrown away: it takes the
  // newest time found inside it, or the epoch.
  const inner = maxTime(out.bookmarkedAt, out.noteAt, out.call?.at, ...Object.values(out.answers ?? {}).map((a) => a.at), ...Object.values(out.flags ?? {}).map((f) => f.at), ...Object.values(out.checks ?? {}).map((c) => c.at), out.recall?.at);
  out.updatedAt = maxTime(time(raw.updatedAt, now) ?? undefined, inner) ?? EPOCH;
  return out;
}

export interface SanitizeOptions {
  /** When given, records for ids outside this set are dropped (ids not in the loaded library). */
  knownIds?: ReadonlySet<string>;
  now?: number;
}

export function sanitizeMap(raw: unknown, opts: SanitizeOptions = {}): { progress: ProgressMap; skipped: number } {
  const progress = emptyMap();
  let skipped = 0;
  if (!isObject(raw)) return { progress, skipped };
  const now = opts.now ?? Date.now();
  for (const [id, value] of Object.entries(raw).slice(0, MAX_ENTRIES)) {
    const known = ID_RE.test(id) && (!opts.knownIds || opts.knownIds.has(id));
    const entry = known ? sanitizeEntry(value, now) : null;
    if (entry) progress[id] = entry;
    else skipped += 1;
  }
  return { progress, skipped };
}

/** Defence in depth: whatever is in memory, an unrevealed record never leaves with correctness on it. */
export function stripUnrevealedCorrectness(p: SnippetProgress): SnippetProgress {
  if (p.status === 'revealed') return p;
  const { checks: _noChecks, revealedAt: _noTime, recall: _noRecall, ...out } = p;
  if (p.answers) {
    const answers = Object.create(null) as Record<string, AnswerRecord>;
    for (const [qid, a] of Object.entries(p.answers)) {
      const { correct: _dropped, final: _alsoDropped, points: _points, ...rest } = a;
      answers[qid] = rest;
    }
    out.answers = answers;
  }
  return out;
}

export function serializeProgress(progress: ProgressMap, now: Date = new Date()): string {
  const safe: Record<string, SnippetProgress> = {};
  for (const id of Object.keys(progress).sort()) {
    const p = progress[id];
    if (p) safe[id] = stripUnrevealedCorrectness(p);
  }
  return JSON.stringify({ app: EXPORT_APP, version: EXPORT_VERSION, exportedAt: now.toISOString(), progress: safe }, null, 2);
}

export type ImportResult =
  | { ok: true; progress: ProgressMap; count: number; skipped: number }
  | { ok: false; error: string };

/** Parses text produced by "Copy progress" (or a bare id → record map). Never throws. */
export function parseProgressImport(text: string, opts: SanitizeOptions = {}): ImportResult {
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
  const { progress, skipped } = sanitizeMap(body, opts);
  const count = Object.keys(progress).length;
  if (count === 0 && skipped > 0) return { ok: false, error: 'None of the records in this text are valid progress entries for this library.' };
  return { ok: true, progress, count, skipped };
}
