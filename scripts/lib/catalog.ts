// Canonical vocabularies from docs/spec.md and docs/authoring.md.
// Everything the validator treats as an enum lives here.
import type { Kind, Lang, LengthBucket, Level, Severity, Topic } from '../../src/types.ts';

export const LANGS: Lang[] = ['python', 'typescript', 'react', 'node'];
export const LEVELS: Level[] = ['junior', 'mid', 'senior'];
export const KINDS: Kind[] = ['bug', 'smell', 'clean'];
export const TOPICS: Topic[] = [
  'refactoring', 'logic', 'errors', 'api-naming', 'security', 'performance', 'testing', 'fundamentals',
];
export const SEVERITIES: Severity[] = ['bug', 'security', 'perf', 'smell', 'design', 'nit', 'question', 'praise'];
export const QUESTION_TYPES = ['mcq', 'multi', 'line', 'short'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const LENGTHS: LengthBucket[] = ['short', 'medium', 'long'];

export const ID_PREFIX: Record<Lang, string> = { python: 'py', typescript: 'ts', react: 'react', node: 'node' };

/** Fence languages allowed in `## Code` per snippet language. */
export const FENCE_LANGS: Record<Lang, string[]> = {
  python: ['python'],
  typescript: ['typescript'],
  react: ['tsx'],
  node: ['typescript', 'javascript'],
};

/** Fence language -> extension of the extracted harness file. */
export const FENCE_EXT: Record<string, string> = { python: 'py', typescript: 'ts', tsx: 'tsx', javascript: 'mjs' };
export const ALL_EXTS = ['py', 'ts', 'tsx', 'mjs'];

export const MIN_LINES = 10;
export const MAX_LINES = 300;

export function lengthBucket(lines: number): LengthBucket {
  if (lines <= 40) return 'short';
  if (lines <= 120) return 'medium';
  return 'long';
}

/** Write-up word counts per track, excluding fenced code. Inclusive. */
export const WORD_RANGE: Record<Level, [number, number]> = {
  junior: [250, 450],
  mid: [400, 700],
  senior: [600, 1000],
};

export const WRITEUP_FOURTH: Record<Kind, string> = {
  smell: 'Improved version',
  bug: 'Fixed version',
  clean: 'What makes this good',
};
/** A10: no `Verdict` subsection; the headline and verdict card already say it. */
export function writeupSections(kind: Kind): string[] {
  return ['What to notice', 'Why it matters', WRITEUP_FOURTH[kind], 'Takeaways', 'Go deeper'];
}

// ---------------------------------------------------------------------------------------------
// Smell catalog (spec, "Smell catalog (the core)"). Names are matched case-insensitively with
// whitespace collapsed; the compiled JSON always carries the spelling below.
// ---------------------------------------------------------------------------------------------

export const GENERAL_SMELLS = [
  'Mysterious Name', 'Long Function', 'Long Parameter List', 'Duplicated Code', 'Feature Envy', 'Data Clumps',
  'Primitive Obsession', 'Repeated Switches', 'Flag Argument', 'Deep Nesting', 'Magic Literals',
  'Global or Mutable Shared Data', 'Shotgun Surgery', 'Divergent Change', 'Message Chains', 'Middle Man',
  'Speculative Generality', 'Temporary Field', 'Large Class or God Module', 'Refused Bequest',
  'Comments as Deodorant', 'Dead Code', 'Loops That Should Be Pipelines', 'Insider Trading', 'Lazy Element',
  'Mixed Levels of Abstraction', 'Query and Modifier Combined',
];

export const PYTHON_SMELLS = [
  'dicts used as objects', 'isinstance ladders', 'kitchen-sink utils.py', 'bare except',
  'getters and setters ported from Java', 'mutable class attributes',
];
export const TYPESCRIPT_SMELLS = [
  'any leaking across boundaries', 'optional-everything types', 'stringly-typed state', 'unsafe as assertions',
  'enum vs union misuse', 'boolean soup instead of discriminated unions',
];
export const REACT_SMELLS = [
  'derived state in useEffect', 'effect chains', 'prop drilling', 'god components', 'boolean prop explosion',
  'duplicated server state', 'unstable inline deps', 'useState used for refs', 'list keys from index',
];
export const NODE_SMELLS = [
  'fat route handlers', 'callback and promise mixing', 'config read everywhere', 'swallowed errors in streams',
  'process.env scattered through the code', 'sync fs calls in request paths',
];

/**
 * Smells a snippet of each language may name. React and Node snippets are (mostly) TypeScript,
 * so they may also use the TypeScript-specific smells.
 */
export const SMELLS_BY_LANG: Record<Lang, string[]> = {
  python: [...GENERAL_SMELLS, ...PYTHON_SMELLS],
  typescript: [...GENERAL_SMELLS, ...TYPESCRIPT_SMELLS],
  react: [...GENERAL_SMELLS, ...REACT_SMELLS, ...TYPESCRIPT_SMELLS],
  node: [...GENERAL_SMELLS, ...NODE_SMELLS, ...TYPESCRIPT_SMELLS],
};
export const ALL_SMELLS = [
  ...GENERAL_SMELLS, ...PYTHON_SMELLS, ...TYPESCRIPT_SMELLS, ...REACT_SMELLS, ...NODE_SMELLS,
];

export const REFACTORINGS = [
  'Extract Function', 'Inline Function', 'Extract Variable', 'Rename', 'Introduce Parameter Object',
  'Replace Primitive with Object', 'Replace Conditional with Polymorphism', 'Replace Conditional with Lookup Table',
  'Decompose Conditional', 'Replace Nested Conditional with Guard Clauses', 'Remove Flag Argument', 'Split Phase',
  'Move Function', 'Combine Functions into Class', 'Encapsulate Variable', 'Replace Loop with Pipeline',
  'Separate Query from Modifier', 'Replace Magic Literal', 'Introduce Discriminated Union', 'Lift State Up',
  'Extract Custom Hook', 'Derive Instead of Sync',
  // Added after council review 1: cures the original list had no honest name for.
  'Remove Dead Code', 'Replace Callback with Promise', 'Replace Pipe with Pipeline',
  'Replace Index Key with Stable Key', 'Narrow Exception', 'Parse at Boundary', 'Inject Dependency',
];

export function normName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

function lookup(list: string[]): Map<string, string> {
  return new Map(list.map((n) => [normName(n), n]));
}
const SMELL_LOOKUP: Record<Lang, Map<string, string>> = {
  python: lookup(SMELLS_BY_LANG.python),
  typescript: lookup(SMELLS_BY_LANG.typescript),
  react: lookup(SMELLS_BY_LANG.react),
  node: lookup(SMELLS_BY_LANG.node),
};
const ALL_SMELL_LOOKUP = lookup(ALL_SMELLS);
const REFACTORING_LOOKUP = lookup(REFACTORINGS);

/** Canonical spelling of a smell for a language, or null when it is not in that language's catalog. */
export function canonicalSmell(name: string, lang: Lang): string | null {
  return SMELL_LOOKUP[lang]?.get(normName(name)) ?? null;
}
/** Canonical spelling of a smell in any language's catalog. */
export function canonicalSmellAnyLang(name: string): string | null {
  return ALL_SMELL_LOOKUP.get(normName(name)) ?? null;
}
export function canonicalRefactoring(name: string): string | null {
  return REFACTORING_LOOKUP.get(normName(name)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Domain pool: exactly the 20 slugs plan/slots.yaml uses (docs/amendments.md A1).
// ---------------------------------------------------------------------------------------------
export const DOMAIN_POOL = [
  'billing-invoices', 'shipping', 'auth-sessions', 'notifications', 'search', 'inventory', 'scheduling-calendars',
  'file-import-export', 'feature-flags', 'rate-limiting', 'analytics-events', 'user-settings', 'chat',
  'payments-webhooks', 'caching', 'job-queues', 'reporting', 'cms-content', 'geolocation', 'iot-telemetry',
];

// ---------------------------------------------------------------------------------------------
// Curriculum matrix.
// The constants below are the spec's BASE recipe for one cell of 25 (one language x one track).
// docs/amendments.md A1 scales every cell by its track's factor (LEVEL_SCALE): the library is
// 800 snippets, 75 / 75 / 50 per language. Use the `scaled*` / `cellSize` helpers for real checks.
// ---------------------------------------------------------------------------------------------
export const TOPIC_MATRIX: Record<Topic, Record<Level, number>> = {
  refactoring: { junior: 8, mid: 9, senior: 9 },
  logic: { junior: 6, mid: 4, senior: 3 },
  errors: { junior: 3, mid: 3, senior: 2 },
  'api-naming': { junior: 3, mid: 2, senior: 3 },
  security: { junior: 1, mid: 2, senior: 3 },
  performance: { junior: 0, mid: 2, senior: 3 },
  testing: { junior: 1, mid: 2, senior: 2 },
  fundamentals: { junior: 3, mid: 1, senior: 0 },
};
/** Base cell size (spec). Scaled size: cellSize(level). */
export const CELL_SIZE = 25;
/** Base library size (spec). Scaled size: SCALED_TOTAL_SNIPPETS. */
export const TOTAL_SNIPPETS = 300;
/** Base inclusive [min, max] per cell of 25. */
export const KIND_RANGE: Record<Kind, [number, number]> = { smell: [9, 10], bug: [8, 9], clean: [6, 7] };
export const LENGTH_MIX: Record<LengthBucket, number> = { short: 8, medium: 11, long: 6 };
export const QUESTIONS_PER_BASE_CELL = 15;
export const MIN_TRAPS_PER_BASE_CELL = 2;
export const MAX_DOMAIN_PER_CELL = 3;
export const MAX_PRIMARY_SMELL_PER_LANG = 4;
export const MIN_SMELL_SNIPPETS = 100;

// ---- scaled (docs/amendments.md A1) -------------------------------------------------------------
export const LEVEL_SCALE = { junior: 3, mid: 3, senior: 2 } as const;

/** Snippets in one language x track cell: 75 / 75 / 50. */
export function cellSize(level: Level): number {
  return CELL_SIZE * LEVEL_SCALE[level];
}
/** Highest NNN in an id for a track: 075 / 075 / 050. */
export const maxIdNumber = cellSize;
/** Snippets per language: 200. */
export const SNIPPETS_PER_LANG = LEVELS.reduce((n, lv) => n + cellSize(lv), 0);
/** Whole library: 800. */
export const SCALED_TOTAL_SNIPPETS = SNIPPETS_PER_LANG * LANGS.length;

export function scaledTopicCount(topic: Topic, level: Level): number {
  return TOPIC_MATRIX[topic][level] * LEVEL_SCALE[level];
}
export function scaledTopicMatrix(): Record<Topic, Record<Level, number>> {
  const out = {} as Record<Topic, Record<Level, number>>;
  for (const topic of TOPICS) {
    out[topic] = { junior: scaledTopicCount(topic, 'junior'), mid: scaledTopicCount(topic, 'mid'), senior: scaledTopicCount(topic, 'senior') };
  }
  return out;
}
/** Inclusive [min, max] of a kind in a cell: e.g. smell junior [27, 30]. */
export function scaledKindRange(kind: Kind, level: Level): [number, number] {
  const k = LEVEL_SCALE[level];
  return [KIND_RANGE[kind][0] * k, KIND_RANGE[kind][1] * k];
}
/** Snippets of a length bucket in a cell: e.g. junior 24 / 33 / 18. */
export function scaledLengthCount(bucket: LengthBucket, level: Level): number {
  return LENGTH_MIX[bucket] * LEVEL_SCALE[level];
}
/** Snippets with a `## Questions` section in a cell: 45 / 45 / 30. */
export function scaledQuestionsCount(level: Level): number {
  return QUESTIONS_PER_BASE_CELL * LEVEL_SCALE[level];
}
/** Minimum "looks wrong but is correct" clean traps in a cell: 6 / 6 / 4. */
export function scaledMinTraps(level: Level): number {
  return MIN_TRAPS_PER_BASE_CELL * LEVEL_SCALE[level];
}
/** Most uses of one domain in a cell: 9 / 9 / 6. */
export function scaledMaxDomainPerCell(level: Level): number {
  return MAX_DOMAIN_PER_CELL * LEVEL_SCALE[level];
}
/** No smell is primary more than this many times per language (A1). */
export const SCALED_MAX_PRIMARY_SMELL_PER_LANG = 11;
/** No bug class more than this many times per language (A1). */
export const SCALED_MAX_BUG_CLASS_PER_LANG = 8;
/** Smell-kind snippets in the whole library: at least 35% of 800 (A1). */
export const SCALED_MIN_SMELL_SNIPPETS = 280;
