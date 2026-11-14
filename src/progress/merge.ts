// Merging two copies of progress. The merge is a join on a semilattice: field by field it takes the
// maximum under a total order, so it is commutative, associative and idempotent, and it can never
// un-reveal a snippet or drop an answer, a note or a bookmark. A plain visit carries no information
// that can override anything.
import { emptyMap, type AnswerRecord, type CallRecord, type CheckRecord, type FlagRecord, type ProgressMap, type RecallRecord, type SnippetProgress } from './types';

const maxStr = (a: string | undefined, b: string | undefined): string | undefined => (a === undefined ? b : b === undefined ? a : a >= b ? a : b);

/** Canonical JSON with sorted keys: a stable tiebreak when two changes carry the same timestamp. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/**
 * An answer that belongs to a reveal (final, or carrying a verdict) beats everything that does not,
 * whatever the times: an unlock made on a device that had not seen the reveal cannot strip it.
 * Within the same class the newer change wins. Equal times: a verdict beats none, a live answer
 * beats a tombstone, then canonical JSON.
 */
function answerRank(a: AnswerRecord): [number, string, number, number, string] {
  const verdict = typeof a.correct === 'boolean' ? 1 : 0;
  const revealed = !a.cleared && (a.final === true || verdict === 1) ? 1 : 0;
  return [revealed, a.at, verdict, a.cleared ? 0 : 1, canon(a)];
}
function maxAnswer(a: AnswerRecord, b: AnswerRecord): AnswerRecord {
  const ra = answerRank(a);
  const rb = answerRank(b);
  for (let i = 0; i < ra.length; i++) {
    if (ra[i]! > rb[i]!) return a;
    if (ra[i]! < rb[i]!) return b;
  }
  return a;
}

function mergeAnswers(a: SnippetProgress['answers'], b: SnippetProgress['answers']): SnippetProgress['answers'] {
  if (!a && !b) return undefined;
  const out = Object.create(null) as Record<string, AnswerRecord>;
  for (const q of [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort()) {
    const x = a?.[q];
    const y = b?.[q];
    const pick = x && y ? maxAnswer(x, y) : (x ?? y);
    if (pick) out[q] = pick;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Final (part of a reveal) first, then newer, then canonical JSON. Same idea as answers. */
function maxFinalTimed<T extends { at: string; final?: true; cleared?: true }>(a: T, b: T): T {
  const ra: [number, string, number, string] = [a.final && !a.cleared ? 1 : 0, a.at, a.cleared ? 0 : 1, canon(a)];
  const rb: [number, string, number, string] = [b.final && !b.cleared ? 1 : 0, b.at, b.cleared ? 0 : 1, canon(b)];
  for (let i = 0; i < ra.length; i++) {
    if (ra[i]! > rb[i]!) return a;
    if (ra[i]! < rb[i]!) return b;
  }
  return a;
}

function mergeKeyed<T extends { at: string }>(a: Record<string, T> | undefined, b: Record<string, T> | undefined, pick: (x: T, y: T) => T): Record<string, T> | undefined {
  if (!a && !b) return undefined;
  const out = Object.create(null) as Record<string, T>;
  for (const k of [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort()) {
    const x = a?.[k];
    const y = b?.[k];
    const v = x && y ? pick(x, y) : (x ?? y);
    if (v) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const newer = <T extends { at: string }>(x: T, y: T): T => (x.at !== y.at ? (x.at > y.at ? x : y) : canon(x) >= canon(y) ? x : y);
const minStr = (a: string | undefined, b: string | undefined): string | undefined => (a === undefined ? b : b === undefined ? a : a <= b ? a : b);

/** Second passes: the copy that has seen more passes wins, then the newer pass, then canonical JSON. */
function maxRecall(a: RecallRecord, b: RecallRecord): RecallRecord {
  if (a.n !== b.n) return a.n > b.n ? a : b;
  if (a.at !== b.at) return a.at > b.at ? a : b;
  return canon(a) >= canon(b) ? a : b;
}

/** Picks the side whose (time, value) is greater; a field without a time counts as oldest. */
function pickField<T>(av: T | undefined, at: string | undefined, bv: T | undefined, bt: string | undefined, valueRank: (v: T) => string | number): [T | undefined, string | undefined] {
  if (av === undefined) return [bv, bv === undefined ? undefined : bt];
  if (bv === undefined) return [av, at];
  const ta = at ?? '';
  const tb = bt ?? '';
  if (ta !== tb) return ta > tb ? [av, at] : [bv, bt];
  return valueRank(av) >= valueRank(bv) ? [av, at] : [bv, bt];
}

export function mergeRecord(a: SnippetProgress, b: SnippetProgress): SnippetProgress {
  // A reset replaces everything from before it: the higher epoch wins the whole record.
  const ea = a.epoch ?? 0;
  const eb = b.epoch ?? 0;
  if (ea !== eb) return ea > eb ? a : b;
  const out: SnippetProgress = {
    status: a.status === 'revealed' || b.status === 'revealed' ? 'revealed' : 'opened',
    updatedAt: maxStr(a.updatedAt, b.updatedAt) ?? '',
  };
  const answers = mergeAnswers(a.answers, b.answers);
  if (answers) out.answers = answers;
  const [bookmarked, bookmarkedAt] = pickField(a.bookmarked, a.bookmarkedAt, b.bookmarked, b.bookmarkedAt, (v) => (v ? 1 : 0));
  if (bookmarked !== undefined) {
    out.bookmarked = bookmarked;
    if (bookmarkedAt !== undefined) out.bookmarkedAt = bookmarkedAt;
  }
  const [note, noteAt] = pickField(a.note, a.noteAt, b.note, b.noteAt, (v) => v);
  if (note !== undefined) {
    out.note = note;
    if (noteAt !== undefined) out.noteAt = noteAt;
  }
  const call: CallRecord | undefined = a.call && b.call ? maxFinalTimed(a.call, b.call) : (a.call ?? b.call);
  if (call) out.call = call;
  const flags = mergeKeyed<FlagRecord>(a.flags, b.flags, maxFinalTimed);
  if (flags) out.flags = flags;
  const checks = mergeKeyed<CheckRecord>(a.checks, b.checks, newer);
  if (checks) out.checks = checks;
  const revealedAt = minStr(a.revealedAt, b.revealedAt);
  if (revealedAt) out.revealedAt = revealedAt;
  const recall = a.recall && b.recall ? maxRecall(a.recall, b.recall) : (a.recall ?? b.recall);
  if (recall) out.recall = recall;
  if (ea > 0) out.epoch = ea;
  // Still a bare reset tombstone only if neither side has anything newer in this epoch.
  if (a.reset && b.reset) out.reset = true;
  else if ((a.reset || b.reset) && out.status === 'opened' && !out.answers && out.bookmarked === undefined && out.note === undefined && !out.call && !out.flags) {
    const real = a.reset ? b : a;
    if (real.updatedAt <= (a.reset ? a : b).updatedAt) out.reset = true;
  }
  return out;
}

/** Field-wise, monotone merge of two progress maps. Pure; returns a new null-prototype map. */
export function mergeProgress(a: ProgressMap, b: ProgressMap): ProgressMap {
  const out = emptyMap();
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const pa = a[id];
    const pb = b[id];
    const merged = pa && pb ? mergeRecord(pa, pb) : (pa ?? pb);
    if (merged) out[id] = merged;
  }
  return out;
}

export function sameRecord(a: SnippetProgress | undefined, b: SnippetProgress | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && canon(a) === canon(b));
}

/** Ids whose record in `next` differs from `prev` (what has to be written back after a merge). */
export function changedIds(prev: ProgressMap, next: ProgressMap): string[] {
  return Object.keys(next).filter((id) => !sameRecord(prev[id], next[id]));
}
