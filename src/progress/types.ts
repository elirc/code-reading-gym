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
  /** ISO time of this change (lock-in, unlock, grading). Newer wins per question when merging. */
  at: string;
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

/** A live (not unlocked) answer. */
export function isAnswered(a: AnswerRecord | undefined): a is AnswerRecord {
  return a !== undefined && a.cleared !== true;
}
