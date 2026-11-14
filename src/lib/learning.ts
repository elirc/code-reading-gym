// What the learner's record says about their reviewing, and what to practise next.
// Pure functions over the index and progress. SPOILER RULE: anything returned here that names a
// concept or a kind is derived from revealed snippets only; the scheduler may *use* an unrevealed
// snippet's concepts to pick it, but never says why it was picked until after the reveal.
import type { Confidence, ProgressMap, SnippetProgress } from '../progress/types';
import type { Kind, SnippetMeta } from '../types';
import { findEntry } from './glossaryIndex';
import { hasMissedQuestion, isGraded } from './questions';

/** Concept keys a snippet carries: its smells, its bug class, and what a clean snippet resembles. */
export function conceptsOf(m: SnippetMeta): string[] {
  const out = new Set<string>();
  for (const s of m.smells ?? []) out.add(s.toLowerCase());
  if (m.bugClass) out.add(m.bugClass.toLowerCase());
  for (const r of m.resembles ?? []) out.add(r.toLowerCase());
  return [...out];
}

/**
 * The one concept a snippet is mainly about: its bug class, else its first smell, else (clean
 * snippets) the first thing it resembles. Lower-cased, like every key from conceptsOf.
 * SPOILER: read only after reveal.
 */
export function primaryConcept(m: SnippetMeta): string | undefined {
  const c = m.bugClass || m.smells?.[0] || m.resembles?.[0];
  return c ? c.toLowerCase() : undefined;
}

/**
 * "Your note from last time": the learner's note on the most recently revealed *other* snippet that
 * shares a concept with this one (its primary concept first). Only revealed snippets count, and the
 * caller shows it only after this snippet's own reveal, so it never hints at the answer.
 */
export function pastNoteFor(meta: SnippetMeta, index: SnippetMeta[], progress: ProgressMap): { meta: SnippetMeta; note: string; concept: string } | null {
  const mine = conceptsOf(meta);
  if (mine.length === 0) return null;
  const primary = primaryConcept(meta);
  let best: { meta: SnippetMeta; note: string; concept: string; rank: number; at: string } | null = null;
  for (const m of index) {
    if (m.id === meta.id) continue;
    const p = progress[m.id];
    const note = p?.note?.trim();
    if (p?.status !== 'revealed' || !note) continue;
    const theirs = new Set(conceptsOf(m));
    const shared = primary && theirs.has(primary) ? primary : mine.find((c) => theirs.has(c));
    if (!shared) continue;
    const rank = shared === primary ? 0 : 1;
    const at = p.revealedAt ?? p.updatedAt;
    if (!best || rank < best.rank || (rank === best.rank && at > best.at)) best = { meta: m, note, concept: shared, rank, at };
  }
  return best ? { meta: best.meta, note: best.note, concept: best.concept } : null;
}

/** The display name of a concept key: the glossary's spelling when there is an entry. */
export function conceptName(concept: string): string {
  return findEntry(concept)?.name ?? concept;
}

/**
 * The snippet's key idea (inline HTML), when the build has one. SPOILER: read only after reveal.
 * Older data has none; an empty string counts as none.
 */
export function keyIdeaOf(m: SnippetMeta): string | undefined {
  const k = m.keyIdea;
  return typeof k === 'string' && k.trim() !== '' ? k : undefined;
}

const revealedOf = (p: SnippetProgress | undefined): p is SnippetProgress => p?.status === 'revealed' && !p.reset;
const revealTime = (p: SnippetProgress) => p.revealedAt ?? p.updatedAt;

/** Revealed snippets in the order they were revealed (oldest first). */
export function history(index: SnippetMeta[], progress: ProgressMap): SnippetMeta[] {
  return index.filter((m) => revealedOf(progress[m.id])).sort((a, b) => {
    const ta = revealTime(progress[a.id]!);
    const tb = revealTime(progress[b.id]!);
    return ta < tb ? -1 : ta > tb ? 1 : a.id.localeCompare(b.id);
  });
}

/** A call that counts for detection stats: made, not skipped, and made on a cold read. */
export function countedCall(p: SnippetProgress | undefined): { kind: Kind; confidence?: Confidence; helped: boolean } | null {
  const c = p?.call;
  if (!c || c.kind === 'skip' || c.primed) return null;
  return { kind: c.kind, confidence: c.confidence, helped: c.helped === true };
}

/** Outcome of one revealed exercise: did the learner get its main point? null = no signal recorded. */
export function outcome(m: SnippetMeta, p: SnippetProgress): 'hit' | 'miss' | null {
  const call = countedCall(p);
  const missedMain = m.primary !== undefined && m.primary !== null && p.checks?.[String(m.primary)]?.mark === 'missed';
  const missedQ = hasMissedQuestion(p);
  if (call && call.kind !== m.kind) return 'miss';
  if (missedMain || missedQ) return 'miss';
  if (call) return 'hit';
  return null;
}

export interface Rate {
  hits: number;
  total: number;
}
const rate = (): Rate => ({ hits: 0, total: 0 });

export interface Skills {
  /** Per actual kind: calls that named it correctly. For clean snippets, "hits" are correct "looks fine" calls. */
  byKind: Record<Kind, Rate>;
  /** Clean snippets called bug or smell. */
  falseAlarms: Rate;
  /** Accuracy of the call at each confidence level. */
  calibration: Record<Confidence, Rate>;
  /** Correct calls made before answering any question. */
  unaided: Rate;
  /**
   * The main finding of each snippet, where the learner marked it (partly counts half). Only the
   * main finding counts: nits and questions would dilute the rate.
   */
  findings: { caught: number; partly: number; total: number };
  /** Revealed snippets where the learner was sure and wrong: the best re-reads. */
  sureAndWrong: SnippetMeta[];
  /** Calls left out of the stats (skipped, or made in practice mode). */
  uncounted: number;
}

export function computeSkills(index: SnippetMeta[], progress: ProgressMap): Skills {
  const s: Skills = {
    byKind: { bug: rate(), smell: rate(), clean: rate() },
    falseAlarms: rate(),
    calibration: { guess: rate(), leaning: rate(), sure: rate() },
    unaided: rate(),
    findings: { caught: 0, partly: 0, total: 0 },
    sureAndWrong: [],
    uncounted: 0,
  };
  for (const m of history(index, progress)) {
    const p = progress[m.id]!;
    const call = countedCall(p);
    if (!call) s.uncounted += 1;
    else {
      const right = call.kind === m.kind;
      s.byKind[m.kind].total += 1;
      if (right) s.byKind[m.kind].hits += 1;
      if (m.kind === 'clean') {
        s.falseAlarms.total += 1;
        if (!right) s.falseAlarms.hits += 1;
      }
      if (call.confidence) {
        s.calibration[call.confidence].total += 1;
        if (right) s.calibration[call.confidence].hits += 1;
        if (!right && call.confidence === 'sure') s.sureAndWrong.push(m);
      }
      s.unaided.total += 1;
      if (right && !call.helped) s.unaided.hits += 1;
    }
    const main = typeof m.primary === 'number' ? p.checks?.[String(m.primary)] : undefined;
    if (main) {
      s.findings.total += 1;
      if (main.mark === 'caught') s.findings.caught += 1;
      if (main.mark === 'partly') s.findings.partly += 1;
    }
  }
  s.sureAndWrong.reverse(); // most recent first
  return s;
}

// ---- spaced re-tests ----

/** Exercises to wait before a missed concept comes back, by box (0 = just missed). */
export const RETEST_INTERVALS = [2, 5, 12] as const;

export interface ConceptState {
  concept: string;
  /** Leitner box: 0 after a miss, +1 per later hit. A concept leaves the queue after RETEST_INTERVALS.length hits in a row. */
  box: number;
  /** Position in the history (0-based) of the last exercise (or second pass) that carried it. */
  lastAt: number;
  /** The exercise where it was last missed. */
  missedOn: SnippetMeta;
  due: boolean;
}

/** One signal about a snippet's concepts: its reveal, or its latest second pass. */
interface LearningEvent {
  m: SnippetMeta;
  hit: boolean;
  /** Reveals so far minus one: where the event sits in the history. */
  pos: number;
  /** 0 for a reveal, 1 for a second pass (after the reveal at the same position). */
  order: number;
  time: string;
}

/** Reveals and second passes in order. A second pass counts as one more event for that snippet's concepts. */
function events(hist: SnippetMeta[], progress: ProgressMap): LearningEvent[] {
  const times = hist.map((m) => revealTime(progress[m.id]!));
  const out: LearningEvent[] = [];
  hist.forEach((m, i) => {
    const p = progress[m.id]!;
    const o = outcome(m, p);
    if (o !== null) out.push({ m, hit: o === 'hit', pos: i, order: 0, time: times[i]! });
    if (p.recall) {
      const at = p.recall.at;
      const before = times.filter((t) => t <= at).length - 1;
      out.push({ m, hit: p.recall.hit, pos: Math.max(i, before), order: 1, time: at });
    }
  });
  return out.sort((a, b) => a.pos - b.pos || a.order - b.order || (a.time < b.time ? -1 : a.time > b.time ? 1 : a.m.id.localeCompare(b.m.id)));
}

interface Track {
  box: number;
  lastAt: number;
  missedOn?: SnippetMeta;
  /** Snippets on which the concept was caught (a reveal or a second pass). */
  caughtOn: Set<string>;
}

function track(index: SnippetMeta[], progress: ProgressMap): { hist: SnippetMeta[]; tracks: Map<string, Track> } {
  const hist = history(index, progress);
  const tracks = new Map<string, Track>();
  for (const e of events(hist, progress)) {
    for (const c of conceptsOf(e.m)) {
      const t = tracks.get(c) ?? { box: 0, lastAt: e.pos, caughtOn: new Set<string>() };
      if (!e.hit) {
        t.box = 0;
        t.missedOn = e.m;
      } else {
        t.caughtOn.add(e.m.id);
        if (t.missedOn) t.box += 1;
      }
      t.lastAt = e.pos;
      tracks.set(c, t);
    }
  }
  return { hist, tracks };
}

const inQueue = (t: Track): t is Track & { missedOn: SnippetMeta } => t.missedOn !== undefined && t.box < RETEST_INTERVALS.length;
const dueOf = (t: Track, now: number) => now - 1 - t.lastAt >= RETEST_INTERVALS[t.box]!;

/** Concepts the learner has missed, with where each stands in the re-test schedule. */
export function retestQueue(index: SnippetMeta[], progress: ProgressMap): ConceptState[] {
  const { hist, tracks } = track(index, progress);
  const now = hist.length;
  const out: ConceptState[] = [];
  for (const [concept, t] of tracks) {
    if (inQueue(t)) out.push({ concept, box: t.box, lastAt: t.lastAt, missedOn: t.missedOn, due: dueOf(t, now) });
  }
  return out.sort((a, b) => Number(b.due) - Number(a.due) || a.lastAt - b.lastAt || a.concept.localeCompare(b.concept));
}

// ---- concept states ----

/** `met`: seen; `review`: missed and in the re-test schedule; `solid`: caught on two snippets with no later miss, or cleared the schedule. */
export type ConceptLevel = 'met' | 'review' | 'solid';

export interface ConceptStatus {
  concept: string;
  level: ConceptLevel;
  /** In review and due now. */
  due: boolean;
  /** In review: exercises to go before it is due (0 when due). 0 for `met` and `solid`, which have no schedule. */
  exercisesUntilDue: number;
  /** Revealed snippets that carry it, oldest first. */
  seenOn: SnippetMeta[];
  /** The last snippet where it was missed, if it ever was. */
  missedOn?: SnippetMeta;
}

const LEVEL_ORDER: Record<ConceptLevel, number> = { review: 0, met: 1, solid: 2 };

/** A state for every concept carried by a revealed snippet. Nothing new is stored: all of it is derived. */
export function conceptStates(index: SnippetMeta[], progress: ProgressMap): ConceptStatus[] {
  const { hist, tracks } = track(index, progress);
  const now = hist.length;
  const seen = new Map<string, SnippetMeta[]>();
  for (const m of hist) for (const c of conceptsOf(m)) seen.set(c, [...(seen.get(c) ?? []), m]);
  const out: ConceptStatus[] = [];
  for (const [concept, seenOn] of seen) {
    const t = tracks.get(concept);
    let level: ConceptLevel = 'met';
    let due = false;
    let exercisesUntilDue = 0;
    if (t && inQueue(t)) {
      level = 'review';
      due = dueOf(t, now);
      exercisesUntilDue = due ? 0 : RETEST_INTERVALS[t.box]! - (now - 1 - t.lastAt);
    } else if (t && (t.missedOn !== undefined || t.caughtOn.size >= 2)) {
      level = 'solid';
    }
    out.push({ concept, level, due, exercisesUntilDue, seenOn, ...(t?.missedOn ? { missedOn: t.missedOn } : {}) });
  }
  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || Number(b.due) - Number(a.due) || a.exercisesUntilDue - b.exercisesUntilDue || a.concept.localeCompare(b.concept));
}

// ---- second passes and paths ----

/** Revealed exercises to wait before a "sure and wrong" snippet is offered as a second pass. */
export const SECOND_PASS_AFTER = 5;

/**
 * "Sure and wrong" snippets ready for a second pass: at least SECOND_PASS_AFTER exercises revealed
 * since the reveal (or since a second pass that missed). A second pass that found it again retires it.
 * Most recent first.
 */
export function secondPassOffers(index: SnippetMeta[], progress: ProgressMap): SnippetMeta[] {
  const hist = history(index, progress);
  const times = hist.map((m) => revealTime(progress[m.id]!));
  const out: SnippetMeta[] = [];
  hist.forEach((m, i) => {
    const p = progress[m.id]!;
    const call = countedCall(p);
    if (!call || call.confidence !== 'sure' || call.kind === m.kind) return;
    if (p.recall?.hit) return;
    const from = p.recall ? Math.max(i, times.filter((t) => t <= p.recall!.at).length - 1) : i;
    if (hist.length - 1 - from >= SECOND_PASS_AFTER) out.push(m);
  });
  return out.reverse();
}

export interface PathProgress {
  path: string;
  /** Revealed snippets on this path. */
  met: number;
  /** Of those, the ones where the learner got the main point. */
  caught: number;
}

/** Per skill path, over revealed snippets only (a path name hints at the topic). */
export function pathProgress(index: SnippetMeta[], progress: ProgressMap): PathProgress[] {
  const rows = new Map<string, PathProgress>();
  for (const m of index) {
    const p = progress[m.id];
    if (!m.path || !revealedOf(p)) continue;
    const row = rows.get(m.path) ?? { path: m.path, met: 0, caught: 0 };
    row.met += 1;
    if (outcome(m, p) === 'hit') row.caught += 1;
    rows.set(m.path, row);
  }
  return [...rows.values()].sort((a, b) => b.met - a.met || a.path.localeCompare(b.path));
}

/**
 * A warm-up line for the start of a workout: a concept in review and its "look for" cue, but only
 * when the next exercise does not carry it (otherwise the line would give that exercise away).
 */
export function workoutWarmup(index: SnippetMeta[], progress: ProgressMap, nextId: string | null | undefined): { concept: string; lookFor: string } | null {
  const next = nextId ? index.find((m) => m.id === nextId) : undefined;
  const carried = new Set(next ? conceptsOf(next) : []);
  for (const st of conceptStates(index, progress)) {
    if (st.level !== 'review' || carried.has(st.concept)) continue;
    const lookFor = findEntry(st.concept)?.lookFor;
    if (lookFor) return { concept: st.concept, lookFor };
  }
  return null;
}

/** A workout's time on task: the gaps between consecutive reveals (from the start), each capped, in minutes. */
export const WORKOUT_GAP_CAP_MS = 15 * 60_000;
export function workoutMinutes(startedAt: string, revealTimes: string[]): number {
  const start = Date.parse(startedAt);
  const times = revealTimes.map((t) => Date.parse(t)).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  if (times.length === 0) return 0;
  let prev = Number.isFinite(start) ? Math.min(start, times[0]!) : times[0]!;
  let total = 0;
  for (const t of times) {
    total += Math.min(WORKOUT_GAP_CAP_MS, Math.max(0, t - prev));
    prev = t;
  }
  return Math.max(1, Math.round(total / 60_000));
}

/** Graded question accuracy is kept for the record, outside the detection stats. */
export function questionAccuracy(progress: ProgressMap): Rate {
  const r = rate();
  for (const p of Object.values(progress)) {
    if (!revealedOf(p)) continue;
    for (const a of Object.values(p.answers ?? {})) {
      if (!isGraded(a) || a.points !== undefined) continue; // self-graded answers stay out
      r.total += 1;
      if (a.correct) r.hits += 1;
    }
  }
  return r;
}
