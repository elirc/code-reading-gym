// Pure list logic: filters, search, next-exercise pick, progress stats.
// SPOILER RULE: `kind`, `topic`, `tags` and `headline` are only consulted here when the snippet has been
// revealed, or (for kind/topic filters) when the learner has switched practice mode on.
import type { ProgressMap, SnippetProgress } from '../progress/types';
import { LANGS, LEVELS, TOPICS, type Lang, type Level, type SnippetMeta, type Topic } from '../types';
import type { Filters, StatusFilter } from './prefs';
import { hasMissedQuestion, isGraded } from './questions';

export type Status = 'new' | 'read' | 'revealed';

export function statusOf(p: SnippetProgress | undefined): Status {
  if (!p) return 'new';
  return p.status === 'revealed' ? 'revealed' : 'read';
}

function matchesStatus(p: SnippetProgress | undefined, wanted: StatusFilter[]): boolean {
  if (wanted.length === 0) return true;
  return wanted.some((s) => {
    if (s === 'bookmarked') return p?.bookmarked === true;
    if (s === 'missed') return hasMissedQuestion(p); // revealed snippets only
    return statusOf(p) === s;
  });
}

const any = <T,>(list: T[], value: T) => list.length === 0 || list.includes(value);

/** Language, track, length and (practice mode only) topic and kind. Status is handled separately. */
export function matchesBaseFilters(m: SnippetMeta, f: Filters, practiceMode: boolean): boolean {
  if (!any(f.langs, m.lang) || !any(f.levels, m.level) || !any(f.lengths, m.lengthBucket)) return false;
  if (practiceMode && (!any(f.topics, m.topic) || !any(f.kinds, m.kind))) return false;
  return true;
}

/** Title always; headline and tags only once the snippet has been revealed. */
export function matchesSearch(m: SnippetMeta, p: SnippetProgress | undefined, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  let haystack = m.title.toLowerCase();
  if (p?.status === 'revealed') haystack += `\n${m.headline.toLowerCase()}\n${m.tags.join(' ').toLowerCase()}`;
  return terms.every((t) => haystack.includes(t));
}

export function filterSnippets(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, query = ''): SnippetMeta[] {
  return all.filter((m) => matchesBaseFilters(m, f, practiceMode) && matchesStatus(progress[m.id], f.statuses) && matchesSearch(m, progress[m.id], query));
}

/** Previous and next relative to `id`, in library order, within `list` (which may no longer contain `id`). */
export function neighbours(all: SnippetMeta[], list: SnippetMeta[], id: string): { prev: SnippetMeta | null; next: SnippetMeta | null } {
  const order = new Map(all.map((m, i) => [m.id, i]));
  const at = order.get(id);
  if (at === undefined) return { prev: null, next: list[0] ?? null };
  let prev: SnippetMeta | null = null;
  let next: SnippetMeta | null = null;
  for (const m of list) {
    const i = order.get(m.id) ?? -1;
    if (i < at) prev = m;
    else if (i > at && !next) next = m;
  }
  return { prev, next };
}

// ---- next exercise ----

/** FNV-1a, enough to give each device its own stable ordering. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function seededOrder<T extends { id: string }>(items: T[], seed: string): T[] {
  return [...items].sort((a, b) => hashString(`${seed}:${a.id}`) - hashString(`${seed}:${b.id}`) || a.id.localeCompare(b.id));
}

/**
 * The next unread snippet matching the current filters. The order is a per-device seeded shuffle:
 * stable between visits, but not simply the first row of the list.
 */
export function pickNext(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, seed: string, excludeId?: string): SnippetMeta | null {
  const unread = all.filter((m) => m.id !== excludeId && !progress[m.id] && matchesBaseFilters(m, f, practiceMode));
  return seededOrder(unread, seed)[0] ?? null;
}

/** The most recently visited snippet that was opened but not revealed. */
export function pickContinue(all: SnippetMeta[], progress: ProgressMap): SnippetMeta | null {
  let best: SnippetMeta | null = null;
  let bestTime = '';
  for (const m of all) {
    const p = progress[m.id];
    if (p?.status === 'opened' && p.updatedAt > bestTime) {
      best = m;
      bestTime = p.updatedAt;
    }
  }
  return best;
}

// ---- stats ----

export interface Tally {
  revealed: number;
  total: number;
}

export function progressByGroup(all: SnippetMeta[], progress: ProgressMap): { levels: Record<Level, Tally>; langs: Record<Lang, Tally> } {
  const zero = (): Tally => ({ revealed: 0, total: 0 });
  const levels = Object.fromEntries(LEVELS.map((l) => [l, zero()])) as Record<Level, Tally>;
  const langs = Object.fromEntries(LANGS.map((l) => [l, zero()])) as Record<Lang, Tally>;
  for (const m of all) {
    const done = progress[m.id]?.status === 'revealed' ? 1 : 0;
    levels[m.level].total += 1;
    levels[m.level].revealed += done;
    langs[m.lang].total += 1;
    langs[m.lang].revealed += done;
  }
  return { levels, langs };
}

export interface TopicAccuracy {
  topic: Topic;
  correct: number;
  graded: number;
}

/** Accuracy per topic over revealed snippets only, so an unrevealed snippet's topic never leaks. */
export function accuracyByTopic(all: SnippetMeta[], progress: ProgressMap): TopicAccuracy[] {
  const rows = new Map<Topic, TopicAccuracy>();
  for (const m of all) {
    const p = progress[m.id];
    if (p?.status !== 'revealed' || !p.answers) continue;
    for (const a of Object.values(p.answers)) {
      if (!isGraded(a)) continue;
      const row = rows.get(m.topic) ?? { topic: m.topic, correct: 0, graded: 0 };
      row.graded += 1;
      if (a.correct) row.correct += 1;
      rows.set(m.topic, row);
    }
  }
  return TOPICS.flatMap((t) => rows.get(t) ?? []);
}
