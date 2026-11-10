import type { AnswerRecord, SnippetProgress } from '../progress/types';
import type { Question } from '../types';

export interface ShortValue {
  text: string;
  graded: boolean;
}

export function isShortValue(v: unknown): v is ShortValue {
  return typeof v === 'object' && v !== null && typeof (v as ShortValue).text === 'string' && typeof (v as ShortValue).graded === 'boolean';
}

const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : []);

/** True when a draft is complete enough to lock in. */
export function hasValue(q: Question, value: unknown): boolean {
  switch (q.type) {
    case 'mcq':
      return typeof value === 'number';
    case 'multi':
    case 'line':
      return numbers(value).length > 0;
    case 'short':
      return typeof value === 'string' && value.trim().length > 0;
  }
}

/**
 * Local check, run when the learner locks an answer in. The result is stored, not shown, until reveal.
 * - mcq: exact match. multi: exact set match. line: any selected line inside the accepted range.
 * - short: always false here; the learner self-grades after reveal.
 */
export function checkAnswer(q: Question, value: unknown): boolean {
  switch (q.type) {
    case 'mcq':
      return typeof value === 'number' && q.correct.length === 1 && q.correct[0] === value;
    case 'multi': {
      const picked = new Set(numbers(value));
      return picked.size === q.correct.length && q.correct.every((c) => picked.has(c));
    }
    case 'line': {
      const [lo, hi] = q.accept;
      return numbers(value).some((n) => n >= lo && n <= hi);
    }
    case 'short':
      return false;
  }
}

/** Builds the record stored in progress for a locked-in draft. */
export function toAnswerRecord(q: Question, draft: unknown): AnswerRecord {
  if (q.type === 'short') return { correct: false, value: { text: String(draft ?? '').trim(), graded: false } satisfies ShortValue };
  if (q.type === 'multi' || q.type === 'line') {
    const value = [...new Set(numbers(draft))].sort((a, b) => a - b);
    return { correct: checkAnswer(q, value), value };
  }
  return { correct: checkAnswer(q, draft), value: draft };
}

/** Turns a stored record back into an editable draft. */
export function toDraft(q: Question, record: AnswerRecord | undefined): unknown {
  if (!record) return undefined;
  if (q.type === 'short') return isShortValue(record.value) ? record.value.text : '';
  return record.value;
}

/** An answer counts toward scores once it has a verdict: everything except an ungraded short answer. */
export function isGraded(a: AnswerRecord): boolean {
  return !(isShortValue(a.value) && !a.value.graded);
}

export function hasMissedQuestion(p: SnippetProgress | undefined): boolean {
  if (!p || p.status !== 'revealed' || !p.answers) return false;
  return Object.values(p.answers).some((a) => isGraded(a) && !a.correct);
}

export function score(p: SnippetProgress | undefined): { correct: number; graded: number } {
  const answers = Object.values(p?.answers ?? {}).filter(isGraded);
  return { correct: answers.filter((a) => a.correct).length, graded: answers.length };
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
