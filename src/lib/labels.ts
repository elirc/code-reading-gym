import type { Kind, Lang, LengthBucket, Level, Severity, Topic } from '../types';
import type { StatusFilter } from './prefs';

export const LANG_LABEL: Record<Lang, string> = { python: 'Python', typescript: 'TypeScript', react: 'React', node: 'Node' };
export const LEVEL_LABEL: Record<Level, string> = { junior: 'Junior', mid: 'Mid', senior: 'Senior' };
export const LENGTH_LABEL: Record<LengthBucket, string> = { short: 'Short', medium: 'Medium', long: 'Long' };
export const STATUS_LABEL: Record<StatusFilter, string> = {
  new: 'New',
  read: 'Read',
  revealed: 'Revealed',
  bookmarked: 'Bookmarked',
  missed: 'Missed a question',
};
export const KIND_LABEL: Record<Kind, string> = { bug: 'Bug', smell: 'Smell', clean: 'Clean' };
export const TOPIC_LABEL: Record<Topic, string> = {
  refactoring: 'Refactoring smells',
  logic: 'Logic bugs',
  errors: 'Error handling',
  'api-naming': 'API and naming',
  security: 'Security basics',
  performance: 'Performance',
  testing: 'Testing',
  fundamentals: 'Fundamentals',
};
export const SEVERITY_LABEL: Record<Severity, string> = {
  bug: 'Bug',
  security: 'Security',
  perf: 'Performance',
  smell: 'Smell',
  design: 'Design',
  nit: 'Nit',
  question: 'Question',
  praise: 'Praise',
};

/** Semantic tones. Each maps to a --pill-<tone>-bg / --pill-<tone>-fg token pair. */
export type Tone = 'red' | 'orange' | 'amber' | 'blue' | 'grey' | 'green';
export const SEVERITY_TONE: Record<Severity, Tone> = {
  bug: 'red',
  security: 'red',
  perf: 'orange',
  smell: 'amber',
  design: 'blue',
  nit: 'grey',
  question: 'grey',
  praise: 'green',
};
export const KIND_TONE: Record<Kind, Tone> = { bug: 'red', smell: 'amber', clean: 'green' };

export const TAB_SIZE: Record<Lang, number> = { python: 4, typescript: 2, react: 2, node: 2 };

export function lineRange(start: number, end: number): string {
  return start === end ? `Line ${start}` : `Lines ${start}–${end}`;
}
