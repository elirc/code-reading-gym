// Plan-level vocabularies that scripts/lib/catalog.ts does not carry: the plan's domain slugs,
// the bug-class catalog, and the allowed topic x kind table. Smell and refactoring names, the
// topic matrix and the per-cell mixes are imported from scripts/lib/catalog.ts (single source).
import type { Kind, Lang, Level, Topic } from '../src/types.ts';

// Track scale factors (docs/amendments.md A1) come from the pipeline catalog; re-exported for the plan scripts.
export { LEVEL_SCALE } from './lib/catalog.ts';

/** The spec's domain pool, one kebab-case slug each. plan/slots.yaml uses exactly these. */
export const PLAN_DOMAINS = [
  'billing-invoices', 'shipping', 'auth-sessions', 'notifications', 'search', 'inventory',
  'scheduling-calendars', 'file-import-export', 'feature-flags', 'rate-limiting', 'analytics-events',
  'user-settings', 'chat', 'payments-webhooks', 'caching', 'job-queues', 'reporting', 'cms-content',
  'geolocation', 'iot-telemetry',
] as const;
export const MIN_DOMAIN_USES_OVERALL = 8;

/**
 * Which kinds a topic may carry.
 * - refactoring: a smell, or the clean after-state done well.
 * - logic / security / fundamentals: the defect is the bug; otherwise a clean example or trap.
 * - errors / performance / testing: a demonstrable defect (bug), a design-level problem in code
 *   that works (smell, named with a canonical smell), or a clean example.
 * - api-naming: design problems in working code (smell) or a clean example.
 */
export const TOPIC_KINDS: Record<Topic, Kind[]> = {
  refactoring: ['smell', 'clean'],
  logic: ['bug', 'clean'],
  errors: ['bug', 'smell', 'clean'],
  'api-naming': ['smell', 'clean'],
  security: ['bug', 'clean'],
  performance: ['bug', 'smell', 'clean'],
  testing: ['bug', 'smell', 'clean'],
  fundamentals: ['bug', 'clean'],
};

export interface BugClass {
  topics: Topic[];
  /** false = the spec's catalog item; true = added by the planner. */
  added?: boolean;
}

/** Bug classes, kebab-case, with the topics they may appear under. */
export const BUG_CLASSES: Record<string, BugClass> = {
  // Logic bugs
  'off-by-one': { topics: ['logic'] },
  'wrong-boundary': { topics: ['logic'] },
  'inverted-condition': { topics: ['logic'] },
  'falsy-zero': { topics: ['logic'] },
  'mutable-default-argument': { topics: ['logic'] },
  'aliasing-shared-mutation': { topics: ['logic'] },
  'stale-closure': { topics: ['logic'] },
  'timezone-date-math': { topics: ['logic'] },
  'float-money': { topics: ['logic'] },
  'integer-division': { topics: ['logic'] },
  'sort-comparator': { topics: ['logic'] },
  'boolean-operator-mistake': { topics: ['logic'] },
  'async-ordering': { topics: ['logic'] },
  'missing-await': { topics: ['logic'] },
  'race-condition': { topics: ['logic'] },
  'missing-return-after-response': { topics: ['logic', 'errors'], added: true },
  'cache-invalidation': { topics: ['logic', 'performance'], added: true },
  // Error handling
  'swallowed-exception': { topics: ['errors'] },
  'catching-too-broadly': { topics: ['errors'] },
  'lost-stack-trace': { topics: ['errors'] },
  'errors-as-null': { topics: ['errors'] },
  'partial-write-no-rollback': { topics: ['errors'] },
  'retry-without-backoff': { topics: ['errors'] },
  'retry-without-idempotency': { topics: ['errors'] },
  'unhandled-promise-rejection': { topics: ['errors'] },
  'missing-error-boundary': { topics: ['errors'] },
  'resource-leak': { topics: ['errors', 'performance'], added: true },
  // Security basics
  'sql-injection': { topics: ['security'] },
  'path-traversal': { topics: ['security'] },
  'xss-dangerously-set-inner-html': { topics: ['security'] },
  'secrets-in-code-or-logs': { topics: ['security'] },
  'missing-authorization-idor': { topics: ['security'] },
  'unsafe-deserialization': { topics: ['security'] },
  'weak-token-comparison': { topics: ['security'] },
  'open-redirect': { topics: ['security'] },
  'prototype-pollution': { topics: ['security'] },
  'missing-output-escaping': { topics: ['security'], added: true },
  // Performance
  'n-plus-one-query': { topics: ['performance'] },
  'quadratic-loop': { topics: ['performance'] },
  'unnecessary-re-render': { topics: ['performance'] },
  'missing-memoization': { topics: ['performance'] },
  'premature-memoization': { topics: ['performance'] },
  'blocking-event-loop': { topics: ['performance'] },
  'unbounded-cache': { topics: ['performance'] },
  'whole-file-in-memory': { topics: ['performance'] },
  // Testing
  'asserts-nothing': { topics: ['testing'] },
  'over-mocking': { topics: ['testing'] },
  'testing-implementation-details': { topics: ['testing'] },
  'flaky-time-dependent-test': { topics: ['testing'] },
  'missing-edge-case': { topics: ['testing'] },
  'untestable-design': { topics: ['testing'] },
  // Fundamentals (the spec lists subjects, not defects; these are the defect forms)
  'variable-scope': { topics: ['fundamentals'] },
  'reference-vs-value': { topics: ['fundamentals'] },
  truthiness: { topics: ['fundamentals'] },
  'iteration-protocol': { topics: ['fundamentals'] },
  'equality-semantics': { topics: ['fundamentals'] },
  'immutability-violation': { topics: ['fundamentals'] },
  'accidental-complexity': { topics: ['fundamentals'] },
  // ---- Added by the improvement council (docs/amendments.md A9) ----
  // "Plausible but wrong" family: code that reads as idiomatic and is still wrong.
  'library-contract-misuse': { topics: ['logic', 'errors', 'performance', 'fundamentals', 'security'], added: true },
  'comment-contradicts-code': { topics: ['logic', 'errors', 'fundamentals'], added: true },
  'over-defensive-fallback': { topics: ['errors', 'logic'], added: true },
  // React accessibility (Testing Library role and name queries fail deterministically)
  'missing-accessible-name': { topics: ['fundamentals', 'logic'], added: true },
  'keyboard-inaccessible': { topics: ['fundamentals', 'logic'], added: true },
  'focus-not-managed': { topics: ['fundamentals', 'logic'], added: true },
  'unannounced-status-change': { topics: ['fundamentals', 'logic'], added: true },
  // React 19: server components, actions, use(), Suspense
  'hydration-mismatch': { topics: ['logic'], added: true },
  'uncached-promise-in-render': { topics: ['performance', 'logic'], added: true },
  'request-waterfall': { topics: ['performance'], added: true },
  'optimistic-update-without-rollback': { topics: ['errors'], added: true },
  'server-only-data-exposed': { topics: ['security'], added: true },
  // Security gaps
  ssrf: { topics: ['security'], added: true },
  'command-injection': { topics: ['security'], added: true },
  'jwt-verification-gap': { topics: ['security'], added: true },
  'mass-assignment': { topics: ['security'], added: true },
  // Data correctness: SQL semantics, text, calendars, coercion, types
  'sql-null-semantics': { topics: ['logic'], added: true },
  'sql-join-semantics': { topics: ['logic'], added: true },
  'unicode-text-handling': { topics: ['logic', 'fundamentals'], added: true },
  'calendar-arithmetic': { topics: ['logic'], added: true },
  'implicit-type-coercion': { topics: ['fundamentals', 'logic'], added: true },
  'type-unsoundness': { topics: ['fundamentals', 'logic', 'errors'], added: true },
  // Python asyncio
  'fire-and-forget-task': { topics: ['errors', 'logic'], added: true },
  'uncancelled-sibling-tasks': { topics: ['errors'], added: true },
  'timeout-wrong-scope': { topics: ['errors', 'logic'], added: true },
  'async-deadlock': { topics: ['logic'], added: true },
  // Node operations
  'unclean-shutdown': { topics: ['errors', 'logic'], added: true },
  'lost-async-context': { topics: ['logic', 'errors'], added: true },
  'unhandled-error-event': { topics: ['errors'], added: true },
  'unbounded-concurrency': { topics: ['performance'], added: true },
  'misleveled-logging': { topics: ['errors'], added: true },
  // Test review
  'tautological-test': { topics: ['testing'], added: true },
};

/**
 * Coverage: every item of the spec's Logic, Error handling, Security, Performance and Testing
 * catalogs must be planned at least once. An item is covered by a bug slot whose class is in
 * `classes`, or (where given) by a smell slot of `smellTopic`.
 */
export const CATALOG_COVERAGE: { item: string; classes: string[]; smellTopic?: Topic }[] = [
  ...[
    'off-by-one', 'wrong-boundary', 'inverted-condition', 'falsy-zero', 'mutable-default-argument',
    'aliasing-shared-mutation', 'stale-closure', 'timezone-date-math', 'float-money', 'integer-division',
    'sort-comparator', 'boolean-operator-mistake', 'async-ordering', 'missing-await', 'race-condition',
    'swallowed-exception', 'catching-too-broadly', 'lost-stack-trace', 'errors-as-null',
    'partial-write-no-rollback', 'unhandled-promise-rejection', 'missing-error-boundary',
    'sql-injection', 'path-traversal', 'xss-dangerously-set-inner-html', 'secrets-in-code-or-logs',
    'missing-authorization-idor', 'unsafe-deserialization', 'weak-token-comparison', 'open-redirect',
    'prototype-pollution',
    'n-plus-one-query', 'quadratic-loop', 'unnecessary-re-render', 'missing-memoization',
    'premature-memoization', 'blocking-event-loop', 'unbounded-cache', 'whole-file-in-memory',
    'asserts-nothing', 'over-mocking', 'testing-implementation-details', 'flaky-time-dependent-test',
    'missing-edge-case',
  ].map((c) => ({ item: c, classes: [c] })),
  // "retries without backoff or idempotency" is one catalog item with two defect forms; both must appear.
  { item: 'retry-without-backoff', classes: ['retry-without-backoff'] },
  { item: 'retry-without-idempotency', classes: ['retry-without-idempotency'] },
  // "untestable design (hidden dependencies) and the refactor that makes it testable" works
  // correctly, so it is planned as a testing-topic smell rather than a bug.
  { item: 'untestable-design', classes: ['untestable-design'], smellTopic: 'testing' },
  // A9: the "plausible but wrong" classes must each be planned.
  ...['library-contract-misuse', 'comment-contradicts-code', 'over-defensive-fallback'].map((c) => ({ item: c, classes: [c] })),
];

/**
 * General smells exempt from "primary at least once per language" (Refused Bequest in React lives in a
 * legacy class exercise). A9 cut the low-yield textbook smells to 2-5 across the library, so a few no
 * longer appear in every language: Middle Man stays in TypeScript and React, Lazy Element in Python,
 * TypeScript and React, Refused Bequest in Python, React and Node.
 */
export const SMELL_EXEMPT: Record<Lang, string[]> = {
  python: ['Middle Man'], typescript: ['Refused Bequest'], react: [], node: ['Middle Man', 'Lazy Element'],
};

export const PYTHON_TYPED_RANGE: [number, number] = [17, 18];
export const NODE_FLAVOR_MIX = { ts: 15, js: 10 };
export const OPEN_ENDED_RANGE: [number, number] = [2, 4];
export const QUESTIONS_PER_CELL = 15;
/** Clean traps per 25-id window (A9 raised it from the spec's 2). The scaled cell minimum is 9 / 9 / 6. */
export const MIN_TRAPS_PER_CELL = 3;
/** Smell-kind share of the library (A9 replaces A1's floor of 35%). Outside HARD fails; outside TARGET warns. */
export const SMELL_SHARE_HARD: [number, number] = [0.26, 0.32];
export const SMELL_SHARE_TARGET: [number, number] = [0.28, 0.3];
/** Two briefs in one language sharing more than this share of content words are flagged. */
export const BRIEF_OVERLAP_MAX = 0.6;
/** Upper bound raised from 30 after council review 1: perf, race and async briefs must name their test observable. */
export const BRIEF_WORDS: [number, number] = [8, 40];
/** Across languages: same domain and same primary with more than this share of content words is a duplicate. */
export const CROSS_LANG_OVERLAP_MAX = 0.5;
/** Length must not predict kind: per-cell minimums. */
export const MIN_LONG_BUGS: Record<Level, number> = { junior: 4, mid: 4, senior: 3 };
export const MIN_ROOMY_TRAPS = 1; // traps that are medium or long
export const MIN_SHORT_PLAIN_CLEANS = 2; // short clean slots that are not traps

/** Frozen gold slots live in plan/gold.yaml (their snippets are written). */
export const GOLD_FILE = 'plan/gold.yaml';

export const LEVEL_LIST: Level[] = ['junior', 'mid', 'senior'];

// ---------------------------------------------------------------------------------------------
// Plan recipe after the curriculum restructure (docs/amendments.md A9). The spec's matrix in
// scripts/lib/catalog.ts stays as received; the plan is checked against the values below.
// ---------------------------------------------------------------------------------------------

/** Kind per 25-id window, inclusive. Cell ranges are these times the level scale (junior smell 18-24). */
export const PLAN_KIND_RANGE: Record<Kind, [number, number]> = { smell: [6, 8], bug: [10, 12], clean: [6, 8] };
/** A window may differ from its cell's average (cell count / scale) by at most this many slots of a kind or topic. */
export const WINDOW_TOLERANCE = 2;

/**
 * Topic totals per level across the four languages (300 / 300 / 200). These are exact; each cell must be
 * within CELL_TOPIC_TOLERANCE of a quarter of the total, so language families (React accessibility,
 * Node operations, Python asyncio) have room without breaking the library-wide balance.
 */
export const PLAN_TOPIC_TOTALS: Record<Level, Record<Topic, number>> = {
  junior: { refactoring: 73, logic: 87, errors: 41, 'api-naming': 23, security: 12, performance: 5, testing: 13, fundamentals: 46 },
  mid: { refactoring: 83, logic: 59, errors: 45, 'api-naming': 19, security: 27, performance: 26, testing: 24, fundamentals: 17 },
  senior: { refactoring: 57, logic: 34, errors: 19, 'api-naming': 20, security: 25, performance: 27, testing: 15, fundamentals: 3 },
};
export const CELL_TOPIC_TOLERANCE: Record<Level, number> = { junior: 3, mid: 3, senior: 2 };

export const CLEAN_STYLES = ['trap', 'showcase', 'nits'] as const;
export type CleanStyle = (typeof CLEAN_STYLES)[number];
/** "Approve with nits" clean slots in the library, and at least one per cell. */
export const NITS_RANGE: [number, number] = [20, 30];
export const MIN_NITS_PER_CELL = 1;

export const FORMATS = ['file', 'diff', 'multi-file'] as const;
export type Format = (typeof FORMATS)[number];
/** PR-diff pilot: exactly this many diff slots per lang x level cell (synthesis ruling: pilot before 48). */
export const DIFF_PER_CELL = 1;
/** A diff slot's brief states the PR's intent, so it must name the PR. */
export const DIFF_BRIEF = /\bPR\b/;
/** Smells that live across modules: such smell slots are multi-file (legacy class exercises excepted). */
export const MULTI_FILE_SMELLS = ['Shotgun Surgery', 'Divergent Change', 'Insider Trading'];
/** Format must not predict kind: each language has at least this many multi-file bug or clean slots. */
export const MIN_NON_SMELL_MULTI_FILE_PER_LANG = 2;

export const PATHS = [
  'async', 'security-reviewer', 'data-correctness', 'types-that-lie', 'api-compatibility', 'react-ui',
  'operations', 'ai-generated-code',
] as const;
export type SkillPath = (typeof PATHS)[number];
export const MIN_PATH_SLOTS = 40;

export const WAVES = ['core', 'later'] as const;
/** Core slots per cell (gold counts as core), within CORE_TOLERANCE. 4 x (27 + 27 + 26) = 320. */
export const CORE_PER_CELL: Record<Level, number> = { junior: 27, mid: 27, senior: 26 };
export const CORE_TOLERANCE = 1;
/** In a cell's core, each kind is within this many slots of its proportional share. */
export const CORE_KIND_TOLERANCE = 2;
/** Core must cover every path: at least this many core slots per path, and one at every level the path has. */
export const MIN_CORE_PER_PATH = 12;
/** Clean traps in each cell's core. */
export const MIN_CORE_TRAPS_PER_CELL = 3;

export const MIN_VARIANT_PAIRS = 80;
export const MAX_VARIANTS_PER_CORE = 3;

/** One brief mechanism (a shared template) may appear at most this often per language. */
export const MAX_MECHANISM_PER_LANG = 2;
/**
 * Known templates from the curriculum review. A slot without an explicit `mechanism` whose brief matches
 * one of these counts toward that mechanism, so a re-skinned template is caught even when nobody tags it.
 */
export const MECHANISM_PATTERNS: { mechanism: string; pattern: RegExp; kinds?: Kind[] }[] = [
  { mechanism: 'cryptic-identifiers', pattern: /\b(tmp\d|fn\d|data\d|get\d|process\d|conv\d|query\d|handleClick\d)\b|abbreviates every name/i },
  { mechanism: 'positional-boolean-flags', pattern: /\b(true|false), (true|false)\b|positional booleans|unlabeled booleans|trailing boolean/i },
  { mechanism: 'long-positional-parameter-list', pattern: /\b(seven|eight|nine|ten|eleven|twelve) positional|\b(seven|eight|nine|ten|eleven|twelve) (positional )?(arguments|parameters)\b|\btwelfth positional/i },
  { mechanism: 'deep-nesting-pyramid', pattern: /\bnest\w*\b[^.;]*\b(four|five|six) (levels|deep)\b|\b(five|six) levels (deep|in)\b/i },
  { mechanism: 'one-huge-function', pattern: /\b(1[2-9]\d|2\d\d)-line (function|main|component)\b|\bone (1[2-9]\d|2\d\d)-line\b|\b(1[2-9]\d|2\d\d) lines of JSX\b/i },
  { mechanism: 'page-arithmetic', pattern: /\b(last page|page count|one-based|page \* limit|hasMore|offset =)/i },
  { mechanism: 'loose-coordinates', pattern: /\blat(itude)?\b[^.;]*\b(lng|longitude)\b/i, kinds: ['smell'] },
  { mechanism: 'logs-sensitive-payload', pattern: /\b(log|logs|logged|console\.log|prints?)\b[^.;]*\b(password|secret|api key|token)s?\b/i, kinds: ['bug'] },
];
