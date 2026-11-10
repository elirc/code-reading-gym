// The persistence contract from the spec ("Progress storage and sync").
// The UI talks to this interface only, so the backend can change without touching screens.

export interface AnswerRecord {
  /** Checked locally when the answer is locked in. Never shown before reveal. */
  correct: boolean;
  /**
   * mcq: option index (number). multi: option indexes (number[]). line: selected lines (number[]).
   * short: { text: string; graded: boolean } — `correct` is meaningful only once graded.
   */
  value: unknown;
}

export interface SnippetProgress {
  status: 'opened' | 'revealed';
  answers?: Record<string, AnswerRecord>;
  bookmarked?: boolean;
  note?: string;
  /** ISO timestamp of the last change or visit. Drives last-write-wins merging. */
  updatedAt: string;
}

export type ProgressMap = Record<string, SnippetProgress>;

export interface ProgressStore {
  load(): Promise<ProgressMap>;
  save(id: string, p: SnippetProgress): Promise<void>;
}
