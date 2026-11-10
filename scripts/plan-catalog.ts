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
  'short-circuit-mistake': { topics: ['logic'] },
  'async-ordering': { topics: ['logic'] },
  'missing-await': { topics: ['logic'] },
  'race-condition': { topics: ['logic'] },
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
    'sort-comparator', 'short-circuit-mistake', 'async-ordering', 'missing-await', 'race-condition',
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
];

/**
 * General smells exempt from "primary at least once per language". Empty: every general smell
 * is planned in every language (Refused Bequest in React lives in a legacy class exercise).
 */
export const SMELL_EXEMPT: Record<Lang, string[]> = { python: [], typescript: [], react: [], node: [] };

export const PYTHON_TYPED_RANGE: [number, number] = [17, 18];
export const NODE_FLAVOR_MIX = { ts: 15, js: 10 };
export const OPEN_ENDED_RANGE: [number, number] = [2, 4];
export const QUESTIONS_PER_CELL = 15;
export const MIN_TRAPS_PER_CELL = 2;
/** Smell-kind share above which the checker warns (the hard minimum is SCALED_MIN_SMELL_SNIPPETS). */
export const SMELL_SHARE_WARN = 0.375;
/** Two briefs in one language sharing more than this share of content words are flagged. */
export const BRIEF_OVERLAP_MAX = 0.6;
export const BRIEF_WORDS: [number, number] = [8, 30];

export const GOLD_SLOT = {
  id: 'py-mid-017',
  lang: 'python',
  level: 'mid',
  topic: 'refactoring',
  kind: 'smell',
  primary: ['Flag Argument', 'Repeated Switches'],
  refactorings: ['Remove Flag Argument', 'Replace Conditional with Lookup Table'],
  domain: 'shipping',
  length: 'short',
  questions: true,
  typed: false,
  brief: 'Pricing function with express and member flags and per-zone branches',
} as const;

// ---- shorthand used only by plan/src/*.txt (expanded by scripts/plan-build.ts) -------------------

export const TOPIC_CODES: Record<string, Topic> = {
  ref: 'refactoring', log: 'logic', err: 'errors', api: 'api-naming', sec: 'security',
  perf: 'performance', test: 'testing', fund: 'fundamentals',
};
export const KIND_CODES: Record<string, Kind> = { s: 'smell', b: 'bug', c: 'clean' };
export const LENGTH_CODES: Record<string, 'short' | 'medium' | 'long'> = { S: 'short', M: 'medium', L: 'long' };
export const DOMAIN_CODES: Record<string, (typeof PLAN_DOMAINS)[number]> = {
  bill: 'billing-invoices', ship: 'shipping', auth: 'auth-sessions', notif: 'notifications', search: 'search',
  inv: 'inventory', sched: 'scheduling-calendars', file: 'file-import-export', flags: 'feature-flags',
  rate: 'rate-limiting', analytics: 'analytics-events', settings: 'user-settings', chat: 'chat',
  pay: 'payments-webhooks', cache: 'caching', jobs: 'job-queues', report: 'reporting', cms: 'cms-content',
  geo: 'geolocation', iot: 'iot-telemetry',
};
export const REFACTORING_CODES: Record<string, string> = {
  EF: 'Extract Function', IF: 'Inline Function', EV: 'Extract Variable', RN: 'Rename',
  IPO: 'Introduce Parameter Object', RPO: 'Replace Primitive with Object',
  RCP: 'Replace Conditional with Polymorphism', RCL: 'Replace Conditional with Lookup Table',
  DC: 'Decompose Conditional', GC: 'Replace Nested Conditional with Guard Clauses',
  RFA: 'Remove Flag Argument', SP: 'Split Phase', MF: 'Move Function', CFC: 'Combine Functions into Class',
  ENV: 'Encapsulate Variable', RLP: 'Replace Loop with Pipeline', SQM: 'Separate Query from Modifier',
  RML: 'Replace Magic Literal', IDU: 'Introduce Discriminated Union', LSU: 'Lift State Up',
  ECH: 'Extract Custom Hook', DIS: 'Derive Instead of Sync',
};

export const LEVEL_LIST: Level[] = ['junior', 'mid', 'senior'];
