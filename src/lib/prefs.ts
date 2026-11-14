// Device-level preferences. These never sync: they describe this screen, not the learner.
import { useSyncExternalStore } from 'react';
import { KINDS, LANGS, LEVELS, TOPICS, type Kind, type Lang, type LengthBucket, type Level, type Topic } from '../types';
import { createSafeStorage, type KeyValue } from './storage';

export type ThemePref = 'system' | 'light' | 'dark';
export type WrapPref = 'auto' | 'on' | 'off';
export type StatusFilter = 'new' | 'read' | 'revealed' | 'bookmarked' | 'missed';

/** "Reading checks before each exercise": auto opens them for the first few exercises at a level. */
export type ChecksPref = 'auto' | 'always' | 'never';
/** Skill paths (the plan's overlay). Same list as scripts/validate.ts PATHS. */
export type SkillPath = 'async' | 'security-reviewer' | 'data-correctness' | 'types-that-lie' | 'api-compatibility' | 'react-ui' | 'operations' | 'ai-generated-code';

export const LENGTHS: LengthBucket[] = ['short', 'medium', 'long'];
export const STATUS_FILTERS: StatusFilter[] = ['new', 'read', 'revealed', 'bookmarked', 'missed'];
export const PATHS: SkillPath[] = ['async', 'security-reviewer', 'data-correctness', 'types-that-lie', 'api-compatibility', 'react-ui', 'operations', 'ai-generated-code'];

export interface Filters {
  langs: Lang[];
  levels: Level[];
  lengths: LengthBucket[];
  statuses: StatusFilter[];
  /** Only applied while practice mode is on. */
  topics: Topic[];
  /** Only applied while practice mode is on. */
  kinds: Kind[];
  /** Only applied while practice mode is on: a path name hints at the topic. */
  paths: SkillPath[];
}

export interface Prefs {
  theme: ThemePref;
  /** Code font size in px, 12 to 18. */
  fontSize: number;
  /** auto = on for phone widths, off for desktop. */
  wrap: WrapPref;
  /** Width of the reveal pane on desktop, as a percentage of the split (30 to 70). */
  paneWidth: number;
  /** Adds topic and kind filters (and kind pills) in Browse. Replaces the old "show kind before reading". */
  practiceMode: boolean;
  filters: Filters;
  /** Per-device seed for the "next exercise" shuffle. */
  seed: string;
  /** The first-run placement card has been answered or dismissed. */
  onboarded: boolean;
  /** A workout in progress: N exercises in a row, then a summary. */
  workout: Workout | null;
  /** "More like this": Next exercise prefers snippets that carry this concept. Opt-in, so it may give the topic away. */
  focus: string | null;
  /** Interview mode: a visible timer while reading, and the time is kept with the call. */
  interview: boolean;
  /** Reading checks panel before each exercise. */
  checks: ChecksPref;
}

export interface Workout {
  target: number;
  /** Triage: short snippets only, for a quick call on each. */
  triage?: boolean;
  /** Snippets revealed as part of this workout, in order. */
  done: string[];
  startedAt: string;
  /** Set when the target is reached; the summary stays available until the next workout starts. */
  finishedAt?: string;
}
export const WORKOUT_SIZES = [3, 5, 10] as const;

export const FONT_MIN = 12;
export const FONT_MAX = 18;
export const PANE_MIN = 30;
export const PANE_MAX = 70;
const KEY = 'crg.prefs.v1';

export const EMPTY_FILTERS: Filters = { langs: [], levels: [], lengths: [], statuses: [], topics: [], kinds: [], paths: [] };

function newSeed(): string {
  return Math.random().toString(36).slice(2, 10) || 'seed';
}

/** 13 px on a phone (more characters per line), 14 px elsewhere. Only the starting point. */
function defaultFontSize(): number {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches ? 13 : 14;
  } catch {
    return 14;
  }
}

function defaults(): Prefs {
  return {
    theme: 'system',
    fontSize: defaultFontSize(),
    wrap: 'auto',
    paneWidth: 50,
    practiceMode: false,
    filters: { ...EMPTY_FILTERS },
    seed: newSeed(),
    onboarded: false,
    workout: null,
    focus: null,
    interview: false,
    checks: 'auto',
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function subset<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  return allowed.filter((a) => value.includes(a));
}

/** Accepts anything (old versions, hand-edited JSON) and returns valid prefs. */
export function sanitizePrefs(raw: unknown): Prefs {
  const d = defaults();
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Record<string, unknown>;
  const f = (typeof r.filters === 'object' && r.filters !== null ? r.filters : {}) as Record<string, unknown>;
  return {
    theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
    fontSize: typeof r.fontSize === 'number' && Number.isFinite(r.fontSize) ? clamp(Math.round(r.fontSize), FONT_MIN, FONT_MAX) : d.fontSize,
    wrap: r.wrap === 'on' || r.wrap === 'off' ? r.wrap : 'auto',
    paneWidth: typeof r.paneWidth === 'number' && Number.isFinite(r.paneWidth) ? clamp(r.paneWidth, PANE_MIN, PANE_MAX) : d.paneWidth,
    // The old "show kind before reading" switch folds into practice mode.
    practiceMode: r.practiceMode === true || r.showKind === true,
    filters: {
      langs: subset(f.langs, LANGS),
      levels: subset(f.levels, LEVELS),
      lengths: subset(f.lengths, LENGTHS),
      statuses: subset(f.statuses, STATUS_FILTERS),
      topics: subset(f.topics, TOPICS),
      kinds: subset(f.kinds, KINDS),
      paths: subset(f.paths, PATHS),
    },
    seed: typeof r.seed === 'string' && r.seed.length > 0 && r.seed.length <= 32 ? r.seed : d.seed,
    // Anyone who already has filters or a seed from an earlier version has been using the app.
    onboarded: r.onboarded === true || (r.onboarded === undefined && typeof r.seed === 'string'),
    workout: sanitizeWorkout(r.workout),
    focus: typeof r.focus === 'string' && r.focus.length > 0 && r.focus.length <= 80 ? r.focus : null,
    interview: r.interview === true,
    // Older prefs have no `checks`: auto.
    checks: r.checks === 'always' || r.checks === 'never' ? r.checks : 'auto',
  };
}

function sanitizeWorkout(raw: unknown): Workout | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const w = raw as Record<string, unknown>;
  const target = WORKOUT_SIZES.find((n) => n === w.target);
  if (!target || typeof w.startedAt !== 'string') return null;
  const done = Array.isArray(w.done) ? [...new Set(w.done.filter((x): x is string => typeof x === 'string' && x.length <= 64))].slice(0, target) : [];
  return { target, done, startedAt: w.startedAt, ...(w.triage === true ? { triage: true } : {}), ...(typeof w.finishedAt === 'string' ? { finishedAt: w.finishedAt } : {}) };
}

export function startWorkout(target: number, triage = false): void {
  const t = WORKOUT_SIZES.find((n) => n === target) ?? 5;
  setPrefs({ workout: { target: t, done: [], startedAt: new Date().toISOString(), ...(triage ? { triage: true } : {}) } });
}

/** The filters Next exercise uses: a triage workout narrows them to short snippets. */
export function effectiveFilters(p: Prefs): Filters {
  return isTriage(p) ? { ...p.filters, lengths: ['short'] } : p.filters;
}

/** A triage workout is running (not finished). */
export function isTriage(p: Prefs): boolean {
  return p.workout?.triage === true && !p.workout.finishedAt;
}

/**
 * How much of the review to show at reveal. During a Triage workout the reveal is short (verdict, key
 * idea, main finding, then "Full review" as a link); otherwise it is the full review. The exercise
 * screen (workstream A) adopts this.
 */
export function effectiveReveal(p: Prefs): 'short' | 'full' {
  return isTriage(p) ? 'short' : 'full';
}

/** Called at every reveal: counts the snippet toward a running workout. Returns true when this reveal finished it. */
export function countWorkoutReveal(id: string): boolean {
  const w = current.workout;
  if (!w || w.finishedAt || w.done.includes(id)) return false;
  const done = [...w.done, id];
  const finished = done.length >= w.target;
  setPrefs({ workout: { ...w, done, ...(finished ? { finishedAt: new Date().toISOString() } : {}) } });
  return finished;
}

export function endWorkout(): void {
  setPrefs({ workout: null });
}

let storage: KeyValue = createSafeStorage();
let current: Prefs = read();
const listeners = new Set<() => void>();

function read(): Prefs {
  let parsed: unknown = null;
  try {
    const text = storage.get(KEY);
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  const prefs = sanitizePrefs(parsed);
  // Persist straight away so the seed is stable from the first visit.
  storage.set(KEY, JSON.stringify(prefs));
  return prefs;
}

export function getPrefs(): Prefs {
  return current;
}

export function setPrefs(patch: Partial<Prefs>): void {
  current = sanitizePrefs({ ...current, ...patch });
  storage.set(KEY, JSON.stringify(current));
  listeners.forEach((l) => l());
}

export function setFilters(patch: Partial<Filters>): void {
  setPrefs({ filters: { ...current.filters, ...patch } });
}

export function subscribePrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribePrefs, getPrefs, getPrefs);
}

/** Test hook: forget everything and re-read from (possibly cleared) storage. */
export function resetPrefsForTest(): void {
  storage = createSafeStorage();
  current = read();
  listeners.forEach((l) => l());
}
