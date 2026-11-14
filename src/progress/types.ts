// The persistence contract from the spec ("Progress storage and sync"), extended so that merging
// two copies of a record can never lose anything: every independently editable field carries its
// own change time, and removals are explicit tombstones rather than missing keys.

export interface AnswerRecord {
  /**
   * mcq: option index (number). multi: option indexes (number[]). line: selected lines (number[]).
   * short: the typed text (string).
   */
  value?: unknown;
  /**
   * Whether the answer was right. NEVER stored before reveal (it would leak the answer through
   * localStorage, the export text and the synced store). Set at reveal; for short answers it is set
   * when the learner self-grades. Absent means "no verdict yet".
   */
  correct?: boolean;
  /**
   * Set on every answer that was part of a reveal. A final answer (or one with a verdict) outranks
   * any unlock tombstone and any non-final answer when merging, whatever their times: a reveal and
   * the answers in it are never undone.
   */
  final?: true;
  /** Tombstone: the learner unlocked ("Change answer") this question. Counts as not answered. */
  cleared?: true;
  /** Short answers: indexes of the model answer's key points the learner ticked as covered. */
  points?: number[];
  /** ISO time of this change (lock-in, unlock, grading). Newer wins per question when merging. */
  at: string;
}

/** The learner's verdict before reveal. `skip` = "just show me". Never holds correctness. */
export type CallKind = 'bug' | 'smell' | 'clean' | 'skip';
export type Confidence = 'guess' | 'leaning' | 'sure';
export const CALL_KINDS: CallKind[] = ['bug', 'smell', 'clean', 'skip'];
export const CONFIDENCES: Confidence[] = ['guess', 'leaning', 'sure'];

export interface CallRecord {
  kind: CallKind;
  confidence?: Confidence;
  /** A question had been answered before the call: the call was made with help. */
  helped?: true;
  /** The kind was visible when the call was made (practice mode): not a cold read. */
  primed?: true;
  /** Interview mode: seconds from opening the exercise to the call. */
  seconds?: number;
  /** Part of a reveal: outranks any later change made on a device that had not seen the reveal. */
  final?: true;
  at: string;
}

export type FlagSeverity = 'bug' | 'security' | 'perf' | 'smell' | 'design' | 'nit' | 'question';
export const FLAG_SEVERITIES: FlagSeverity[] = ['bug', 'security', 'perf', 'smell', 'design', 'nit', 'question'];

/** One of the learner's own review comments, written before reveal. */
export interface FlagRecord {
  start: number;
  end: number;
  severity: FlagSeverity;
  text: string;
  /** Order of importance the learner gave (interview mode: "rank your top findings"); lower first. */
  rank?: number;
  final?: true;
  /** Tombstone: the learner deleted this comment. */
  cleared?: true;
  at: string;
}

/** After reveal: did the learner's own review catch this expert comment? */
export type CheckMark = 'caught' | 'partly' | 'missed';
export const CHECK_MARKS: CheckMark[] = ['caught', 'partly', 'missed'];
export interface CheckRecord {
  mark: CheckMark;
  at: string;
}

/** One second pass over a revealed snippet. */
export interface RecallRecord {
  hit: boolean;
  at: string;
  /** How many second passes this record has seen, the latest included (1 or more). */
  n: number;
}

export interface SnippetProgress {
  /** Monotone: once revealed, always revealed. */
  status: 'opened' | 'revealed';
  answers?: Record<string, AnswerRecord>;
  /** `false` is a tombstone (bookmark removed), kept so the removal reaches other devices. */
  bookmarked?: boolean;
  bookmarkedAt?: string;
  /** `''` is a tombstone (note cleared). */
  note?: string;
  noteAt?: string;
  call?: CallRecord;
  /** The learner's own review comments, keyed by a short id. */
  flags?: Record<string, FlagRecord>;
  /** Self-check per expert review comment, keyed by the comment's index in the snippet's review. */
  checks?: Record<string, CheckRecord>;
  /** ISO time of the first reveal. Orders the learner's history (spacing, "last five"). */
  revealedAt?: string;
  /**
   * The latest second pass (`#/again/<id>`): a cold re-read of a revealed snippet. `hit` = the learner
   * found the main finding again (or said "Nothing to flag" on a clean snippet); `n` counts passes.
   * Revealed records only. Merge: higher `n` wins, then the newer `at`.
   */
  recall?: RecallRecord;
  /**
   * Progress resets. A record from a higher epoch replaces one from a lower epoch entirely. `reset`
   * marks a tombstone written by "Reset progress": the snippet counts as never opened.
   */
  epoch?: number;
  reset?: true;
  /** ISO time of the last real change to any field. Opening an existing record does not change it. */
  updatedAt: string;
}

export type ProgressMap = Record<string, SnippetProgress>;

export interface ProgressStore {
  load(): Promise<ProgressMap>;
  save(id: string, p: SnippetProgress): Promise<void>;
  /** Optional batch write: one storage write for many records. */
  saveMany?(records: ProgressMap): Promise<void>;
}

export type SyncStatus = 'local' | 'connecting' | 'synced' | 'unavailable';

/** A null-prototype map, so ids like "constructor" are plain keys. */
export function emptyMap(): ProgressMap {
  return Object.create(null) as ProgressMap;
}

/** A record the UI should treat as absent: never opened, or wiped by a reset. */
export function isFresh(p: SnippetProgress | undefined): boolean {
  return p === undefined || p.reset === true;
}

/** Live (not deleted) flags, in creation order. */
export function liveFlags(p: SnippetProgress | undefined): [string, FlagRecord][] {
  return Object.entries(p?.flags ?? {})
    .filter(([, f]) => f.cleared !== true)
    .sort(([a, x], [b, y]) => (x.rank ?? Infinity) - (y.rank ?? Infinity) || (x.at < y.at ? -1 : x.at > y.at ? 1 : a.localeCompare(b)));
}

/** A live (not unlocked) answer. */
export function isAnswered(a: AnswerRecord | undefined): a is AnswerRecord {
  return a !== undefined && a.cleared !== true;
}
