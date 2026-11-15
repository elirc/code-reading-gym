// Reading checks: a fixed catalog of ten reading moves (round 2, plan section 2.1 b).
// Each glossary smell or bug class names the one check that finds it (GlossaryEntry.check).
// Level checklists are generic per level, never per snippet, so they are no spoiler.
import type { Level } from '../types';
import { findEntry } from './glossaryIndex';

export type CheckId =
  | 'edges' | 'trace' | 'contract' | 'failure' | 'order'
  | 'trust' | 'state' | 'names' | 'change' | 'approve';

export interface Check {
  id: CheckId;
  /** One to three words. */
  title: string;
  /** The check as the learner sees it: one sentence. */
  text: string;
}

export const CHECKS: Record<CheckId, Check> = {
  edges: { id: 'edges', title: 'Edges', text: 'Walk the first, the last and the empty case through every loop, slice and index.' },
  trace: { id: 'trace', title: 'Trace one input', text: 'Pick one concrete input and follow it to the return value.' },
  contract: { id: 'contract', title: 'Library contracts', text: 'For each library call, ask what it really takes and returns.' },
  failure: { id: 'failure', title: 'Failure paths', text: 'For each call that can fail, find where the failure goes.' },
  order: { id: 'order', title: 'Order', text: 'Where two things are in flight, ask what happens if they finish the other way round.' },
  trust: { id: 'trust', title: 'Outside input', text: 'For each value from outside, find where it is checked before it is used.' },
  state: { id: 'state', title: 'State owners', text: 'For each piece of state, find its one owner and every writer.' },
  names: { id: 'names', title: 'Names', text: 'Compare what each name promises with what the code does.' },
  change: { id: 'change', title: 'Next change', text: 'Imagine the next likely change and count the places it touches.' },
  approve: { id: 'approve', title: 'Before objecting', text: 'Before objecting, find the line that already handles your worry.' },
};

const LEVEL_CHECKS: Record<Level, CheckId[]> = {
  junior: ['trace', 'edges', 'names', 'approve'],
  mid: ['trace', 'edges', 'names', 'approve', 'contract', 'failure', 'order'],
  senior: ['trace', 'edges', 'names', 'approve', 'contract', 'failure', 'order', 'trust', 'state', 'change'],
};

/** The level's checklist: 4 checks for junior, 7 for mid, 10 for senior. */
export function checksForLevel(level: Level): Check[] {
  return (LEVEL_CHECKS[level] ?? LEVEL_CHECKS.junior).map((id) => CHECKS[id]);
}

/** The check that finds a concept (a smell name, bug class or `resembles` key, any casing). undefined when unmapped. */
export function checkFor(concept: string): Check | undefined {
  const id = findEntry(concept)?.check;
  return id ? CHECKS[id] : undefined;
}
