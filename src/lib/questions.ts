import { isAnswered, type AnswerRecord, type SnippetProgress } from '../progress/types';
import type { Question } from '../types';

/** The most lines a learner can pick for one line question. */
export const MAX_LINE_PICKS = 5;

const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : []);

/** True when a draft is complete enough to lock in. */
export function hasValue(q: Question, value: unknown): boolean {
  switch (q.type) {
    case 'mcq':
      return typeof value === 'number';
    case 'multi':
      return numbers(value).length > 0;
    case 'line': {
      const n = numbers(value).length;
      return n > 0 && n <= MAX_LINE_PICKS;
    }
    case 'short':
      return typeof value === 'string' && value.trim().length > 0;
  }
}

/**
 * Checks an answer. Called at reveal (and for answers that arrive from another device without a
 * verdict), never at lock-in: before reveal, correctness must not exist anywhere outside this function.
 * - mcq: exact match. multi: exact set match.
 * - line: every selected line inside an accepted range (at least one, at most MAX_LINE_PICKS), and
 *   every range found. A pick outside the ranges makes the answer wrong, so tapping several likely
 *   lines cannot score by luck.
 * - short: no automatic verdict (undefined); the learner self-grades after reveal.
 */
export function checkAnswer(q: Question, value: unknown): boolean | undefined {
  switch (q.type) {
    case 'mcq':
      return typeof value === 'number' && q.correct.length === 1 && q.correct[0] === value;
    case 'multi': {
      const picked = new Set(numbers(value));
      return picked.size === q.correct.length && q.correct.every((c) => picked.has(c));
    }
    case 'line': {
      const ranges = lineRanges(q);
      const picked = [...new Set(numbers(value))];
      const inside = (n: number) => ranges.some(([lo, hi]) => n >= lo && n <= hi);
      // Every pick inside an accepted range, and every range found.
      return picked.length > 0 && picked.length <= MAX_LINE_PICKS && picked.every(inside) && ranges.every(([lo, hi]) => picked.some((n) => n >= lo && n <= hi));
    }
    case 'short':
      return undefined;
  }
}

/** The accepted ranges of a line question. */
export function lineRanges(q: Extract<Question, { type: 'line' }>): [number, number][] {
  return q.ranges && q.ranges.length > 0 ? q.ranges : [q.accept];
}

/** Normalises a draft into the value that gets stored at lock-in. No correctness here. */
export function toStoredValue(q: Question, draft: unknown): unknown {
  if (q.type === 'short') return String(draft ?? '').trim();
  if (q.type === 'multi' || q.type === 'line') return [...new Set(numbers(draft))].sort((a, b) => a - b);
  return draft;
}

/** Turns a stored record back into an editable draft. */
export function toDraft(q: Question, record: AnswerRecord | undefined): unknown {
  if (!isAnswered(record)) return undefined;
  if (q.type === 'short') return typeof record.value === 'string' ? record.value : '';
  return record.value;
}

/** An answer counts toward scores once it has a verdict. */
export function isGraded(a: AnswerRecord): boolean {
  return isAnswered(a) && typeof a.correct === 'boolean';
}

export function hasMissedQuestion(p: SnippetProgress | undefined): boolean {
  if (!p || p.status !== 'revealed' || !p.answers) return false;
  return Object.values(p.answers).some((a) => isGraded(a) && a.correct === false);
}

export function score(p: SnippetProgress | undefined): { correct: number; graded: number; answered: number } {
  const all = p?.status === 'revealed' ? Object.values(p.answers ?? {}).filter(isAnswered) : [];
  const graded = all.filter(isGraded);
  return { correct: graded.filter((a) => a.correct).length, graded: graded.length, answered: all.length };
}

export function formatLines(lines: number[]): string {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]!;
    let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i]!;
    parts.push(start === end ? `${start}` : `${start}–${end}`);
  }
  return parts.join(', ');
}
