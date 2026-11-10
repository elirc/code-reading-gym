// Device-level preferences. These never sync: they describe this screen, not the learner.
import { useSyncExternalStore } from 'react';
import { KINDS, LANGS, LEVELS, TOPICS, type Kind, type Lang, type LengthBucket, type Level, type Topic } from '../types';
import { createSafeStorage, type KeyValue } from './storage';

export type ThemePref = 'system' | 'light' | 'dark';
export type WrapPref = 'auto' | 'on' | 'off';
export type StatusFilter = 'new' | 'read' | 'revealed' | 'bookmarked' | 'missed';

export const LENGTHS: LengthBucket[] = ['short', 'medium', 'long'];
export const STATUS_FILTERS: StatusFilter[] = ['new', 'read', 'revealed', 'bookmarked', 'missed'];

export interface Filters {
  langs: Lang[];
  levels: Level[];
  lengths: LengthBucket[];
  statuses: StatusFilter[];
  /** Only applied while practice mode is on. */
  topics: Topic[];
  /** Only applied while practice mode is on. */
  kinds: Kind[];
}

export interface Prefs {
  theme: ThemePref;
  /** Code font size in px, 12 to 18. */
  fontSize: number;
  /** auto = on for phone widths, off for desktop. */
  wrap: WrapPref;
  /** Width of the reveal pane on desktop, as a percentage of the split (30 to 70). */
  paneWidth: number;
  showKind: boolean;
  practiceMode: boolean;
  filters: Filters;
  /** Per-device seed for the "next exercise" shuffle. */
  seed: string;
}

export const FONT_MIN = 12;
export const FONT_MAX = 18;
export const PANE_MIN = 30;
export const PANE_MAX = 70;
const KEY = 'crg.prefs.v1';

export const EMPTY_FILTERS: Filters = { langs: [], levels: [], lengths: [], statuses: [], topics: [], kinds: [] };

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
    showKind: false,
    practiceMode: false,
    filters: { ...EMPTY_FILTERS },
    seed: newSeed(),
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
    showKind: r.showKind === true,
    practiceMode: r.practiceMode === true,
    filters: {
      langs: subset(f.langs, LANGS),
      levels: subset(f.levels, LEVELS),
      lengths: subset(f.lengths, LENGTHS),
      statuses: subset(f.statuses, STATUS_FILTERS),
      topics: subset(f.topics, TOPICS),
      kinds: subset(f.kinds, KINDS),
    },
    seed: typeof r.seed === 'string' && r.seed.length > 0 && r.seed.length <= 32 ? r.seed : d.seed,
  };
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
