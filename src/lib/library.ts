// Pure list logic: filters, search, next-exercise pick, progress stats.
// SPOILER RULE: `kind`, `topic`, `tags` and `headline` are only consulted here when the snippet has been
// revealed, or (for kind/topic filters) when the learner has switched practice mode on.
import type { ProgressMap, SnippetProgress } from '../progress/types';
import { LANGS, LEVELS, TOPICS, type Lang, type Level, type SnippetMeta, type Topic } from '../types';
import type { Filters, StatusFilter } from './prefs';
import { conceptsOf, history, outcome, retestQueue, type ConceptState } from './learning';
import { hasMissedQuestion, isGraded } from './questions';

export type Status = 'new' | 'read' | 'revealed';

export function statusOf(p: SnippetProgress | undefined): Status {
  if (!p) return 'new';
  return p.status === 'revealed' ? 'revealed' : 'read';
}

/**
 * "Missed": on a revealed snippet, a wrong call, a missed main finding or a missed question.
 * Never true before reveal: a call alone must not say anything about the snippet's kind.
 */
export function isMissed(m: SnippetMeta, p: SnippetProgress | undefined): boolean {
  if (!p || p.status !== 'revealed' || p.reset) return false;
  return hasMissedQuestion(p) || outcome(m, p) === 'miss';
}

function matchesStatus(m: SnippetMeta, p: SnippetProgress | undefined, wanted: StatusFilter[]): boolean {
  if (wanted.length === 0) return true;
  return wanted.some((s) => {
    if (s === 'bookmarked') return p?.bookmarked === true;
    if (s === 'missed') return isMissed(m, p);
    return statusOf(p) === s;
  });
}

const any = <T,>(list: T[], value: T) => list.length === 0 || list.includes(value);

/** Language, track, length and (practice mode only) topic and kind. Status is handled separately. */
export function matchesBaseFilters(m: SnippetMeta, f: Filters, practiceMode: boolean): boolean {
  if (!any(f.langs, m.lang) || !any(f.levels, m.level) || !any(f.lengths, m.lengthBucket)) return false;
  if (practiceMode && (!any(f.topics, m.topic) || !any(f.kinds, m.kind))) return false;
  if (practiceMode && f.paths.length > 0 && !(f.paths as string[]).includes(m.path ?? '')) return false;
  return true;
}

/** Title and the learner's own note always; headline and tags only once the snippet has been revealed. */
export function matchesSearch(m: SnippetMeta, p: SnippetProgress | undefined, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  let haystack = m.title.toLowerCase();
  if (p?.note) haystack += `\n${p.note.toLowerCase()}`;
  if (p?.status === 'revealed') haystack += `\n${m.headline.toLowerCase()}\n${m.tags.join(' ').toLowerCase()}`;
  return terms.every((t) => haystack.includes(t));
}

export function filterSnippets(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, query = ''): SnippetMeta[] {
  return all.filter((m) => matchesBaseFilters(m, f, practiceMode) && matchesStatus(m, progress[m.id], f.statuses) && matchesSearch(m, progress[m.id], query));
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
 * The next snippet to work on: one the learner has not revealed, matching the current filters.
 * Snippets never opened come first; once those run out, snippets that were opened (or only paged
 * past) and left unrevealed come back, so looking at an exercise never uses it up. Within each group
 * the order is a per-device seeded shuffle: stable between visits, but not simply the first row.
 */
export function pickNext(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, seed: string, excludeId?: string, opts: PickOptions = {}): SnippetMeta | null {
  return pickNextWithReason(all, progress, f, practiceMode, seed, excludeId, opts).pick;
}

export interface PickOptions {
  /** "More like this": prefer snippets carrying this concept. */
  focus?: string | null;
}

export type PickReason = 'retest' | 'focus' | 'clean-spacing' | 'new' | 'started';

/**
 * Next exercise, in order of preference, always among unrevealed snippets matching the filters:
 * 1. a re-test that is due: a fresh snippet carrying a concept the learner missed, preferring a
 *    deliberate sibling (variant_of) and a different language from where it was missed;
 * 2. the "more like this" focus, when one is set;
 * 3. a clean snippet when none of the last four reveals was clean, so "it must be wrong" never pays;
 * 4. any new snippet, then any started one.
 * Nothing here is shown before reveal: the learner sees only "Next exercise".
 */
export function pickNextWithReason(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, seed: string, excludeId?: string, opts: PickOptions = {}): { pick: SnippetMeta | null; reason: PickReason | null; concept?: string } {
  const open = all.filter((m) => m.id !== excludeId && progress[m.id]?.status !== 'revealed' && matchesBaseFilters(m, f, practiceMode));
  const fresh = open.filter((m) => !progress[m.id]);
  const order = (list: SnippetMeta[]) => seededOrder(list, seed);

  const due = retestQueue(all, progress).filter((c) => c.due);
  for (const c of due) {
    const pick = rankRetest(fresh, c, seed);
    if (pick) return { pick, reason: 'retest', concept: c.concept };
  }
  if (opts.focus) {
    const focus = opts.focus.toLowerCase();
    const carries = (m: SnippetMeta) => conceptsOf(m).includes(focus) || m.tags.includes(focus);
    const hit = order(fresh.filter(carries))[0] ?? order(open.filter(carries))[0];
    if (hit) return { pick: hit, reason: 'focus', concept: focus };
  }
  const recent = history(all, progress).slice(-4);
  if (recent.length === 4 && recent.every((m) => m.kind !== 'clean')) {
    const clean = order(fresh.filter((m) => m.kind === 'clean'))[0];
    if (clean) return { pick: clean, reason: 'clean-spacing' };
  }
  if (fresh.length > 0) return { pick: order(fresh)[0]!, reason: 'new' };
  const started = order(open)[0];
  return started ? { pick: started, reason: 'started' } : { pick: null, reason: null };
}

/** The best fresh snippet to re-test one missed concept, or null when no fresh snippet carries it. */
function rankRetest(fresh: SnippetMeta[], c: ConceptState, seed: string): SnippetMeta | null {
  const candidates = fresh.filter((m) => conceptsOf(m).includes(c.concept));
  if (candidates.length === 0) return null;
  return seededOrder(candidates, seed).sort((a, b) => score(b, c.missedOn) - score(a, c.missedOn))[0]!;
}

/**
 * The sibling exercise that would re-test `concept` (same rules as Next exercise), or null when the
 * library has no unrevealed snippet carrying it within the filters. SPOILER: the caller must never
 * name the concept next to a link to the result.
 */
export function retestPick(all: SnippetMeta[], progress: ProgressMap, f: Filters, practiceMode: boolean, seed: string, concept: string): SnippetMeta | null {
  const c = retestQueue(all, progress).find((x) => x.concept === concept);
  if (!c) return null;
  const fresh = all.filter((m) => !progress[m.id] && matchesBaseFilters(m, f, practiceMode));
  return rankRetest(fresh, c, seed);
}

/** Re-test preference: a deliberate sibling first, then another language, then another domain. */
function score(m: SnippetMeta, missedOn: SnippetMeta): number {
  return (m.variantOf === missedOn.id ? 4 : 0) + (m.lang !== missedOn.lang ? 2 : 0) + (m.domain !== missedOn.domain ? 1 : 0);
}

/** Unrevealed snippets that carry a concept, for "More like this" counts. */
export function countCarrying(all: SnippetMeta[], progress: ProgressMap, concept: string): number {
  const c = concept.toLowerCase();
  return all.filter((m) => progress[m.id]?.status !== 'revealed' && (conceptsOf(m).includes(c) || m.tags.includes(c))).length;
}

/** Snippets opened but not revealed, most recently visited first (at most `limit`). */
export function pickContinueList(all: SnippetMeta[], progress: ProgressMap, limit = 3, excludeId?: string): SnippetMeta[] {
  return all
    .filter((m) => m.id !== excludeId && progress[m.id]?.status === 'opened')
    .sort((a, b) => (progress[b.id]!.updatedAt > progress[a.id]!.updatedAt ? 1 : progress[b.id]!.updatedAt < progress[a.id]!.updatedAt ? -1 : a.id.localeCompare(b.id)))
    .slice(0, limit);
}

/** The most recently visited snippet that was opened but not revealed. */
export function pickContinue(all: SnippetMeta[], progress: ProgressMap): SnippetMeta | null {
  return pickContinueList(all, progress, 1)[0] ?? null;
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
