// Shared contract between the content pipeline (scripts/) and the app (src/).
// The pipeline emits public/data/index.json (IndexFile) and public/data/s/<id>.json (Snippet).

export type Lang = 'python' | 'typescript' | 'react' | 'node';
export type Level = 'junior' | 'mid' | 'senior';
export type Kind = 'bug' | 'smell' | 'clean';
export type Severity = 'bug' | 'security' | 'perf' | 'smell' | 'design' | 'nit' | 'question' | 'praise';
export type Topic =
  | 'refactoring' | 'logic' | 'errors' | 'api-naming'
  | 'security' | 'performance' | 'testing' | 'fundamentals';
export type LengthBucket = 'short' | 'medium' | 'long';

export const LANGS: Lang[] = ['python', 'typescript', 'react', 'node'];
export const LEVELS: Level[] = ['junior', 'mid', 'senior'];
export const KINDS: Kind[] = ['bug', 'smell', 'clean'];
export const TOPICS: Topic[] = [
  'refactoring', 'logic', 'errors', 'api-naming', 'security', 'performance', 'testing', 'fundamentals',
];
export const SEVERITIES: Severity[] = ['bug', 'security', 'perf', 'smell', 'design', 'nit', 'question', 'praise'];

export interface SnippetMeta {
  id: string;
  title: string;
  lang: Lang;
  level: Level;
  lines: number;
  lengthBucket: LengthBucket;
  estMinutes: number;
  hasQuestions: boolean;
  domain: string;
  // SPOILERS: the UI reads these only after reveal or in practice mode.
  kind: Kind;
  topic: Topic;
  tags: string[];
  headline: string;
  // SPOILERS as well. Read after reveal, or internally by the re-test scheduler (never shown before reveal).
  smells?: string[];
  bugClass?: string | null;
  /** Concepts this snippet contrasts with or re-tests (clean snippets name the smell or bug they resemble). */
  resembles?: string[];
  /** A deliberate sibling of another snippet, for spaced re-tests. */
  variantOf?: string;
  /** Skill path overlay. */
  path?: string;
  /** Exercise format. Absent means a single file. */
  format?: 'file' | 'diff' | 'multi-file';
  /** Number of expert findings (review comments other than praise), and the index of the main one. */
  findings?: number;
  primary?: number | null;
  /** SPOILER. The one thing to remember: the first takeaway, as sanitized inline HTML. */
  keyIdea?: string;
}

export interface IndexFile {
  version: number;        // schema version, currently 1
  builtAt: string;        // ISO timestamp
  snippets: SnippetMeta[]; // sorted by lang, level, id
}

export type Question =
  | {
      id: string;
      type: 'mcq' | 'multi';
      prompt: string;
      options: string[];
      correct: number[];
      explanation: string;
      /** Per option, why a reader is tempted to pick it ('' when the author gave none). Shown after reveal. */
      why?: string[];
    }
  | {
      id: string;
      type: 'line';
      prompt: string;
      /** The first accepted range. Kept for older data; `ranges` is the full answer when present. */
      accept: [number, number];
      /** Every accepted range. With more than one, a correct answer touches each range and nothing outside them. */
      ranges?: [number, number][];
      explanation: string;
    }
  | {
      id: string;
      type: 'short';
      prompt: string;
      modelAnswer: string;
      explanation: string;
      /** Key points of the model answer. The learner ticks the ones their answer covered. */
      points?: string[];
    };
// prompt, options[], why[], points[], explanation and modelAnswer are sanitized inline HTML (rendered from Markdown at build).

export interface ReviewComment {
  start: number; // 1-based, inclusive
  end: number;   // 1-based, inclusive
  severity: Severity;
  html: string;
}

export interface DiffLine {
  t: ' ' | '+' | '-';
  html: string; // highlighted line
}

export interface Snippet extends SnippetMeta {
  context: string;       // plain text as authored
  contextHtml?: string;  // sanitized inline HTML rendered from `context` (inline code etc.); prefer when present
  // html = one pre-highlighted string per source line. Each is a run of
  // <span style="--sl:#hex;--sd:#hex">…</span> tokens (light/dark colors as CSS variables).
  code: { source: string; language: string; html: string[] };
  questions: Question[];
  review: ReviewComment[];                    // sorted by end, then start
  writeup: { section: string; html: string }[]; // fixed order; code blocks inside are pre-highlighted
  improved?: { source: string; html: string[] }; // bug and smell only; never present on clean snippets
  diff?: DiffLine[];                          // present iff improved is present
  smells: string[];
  refactorings: string[];
  bugClass: string | null;
  /** Lines the expert reads first; marked "Start here" on the annotated copy. */
  noticeFirst?: [number, number];
  /** Clean snippets: the plausible but wrong comment a reviewer leaves here, and why it is wrong (inline HTML). */
  falseAlarm?: string;
  /** Learners must answer questions in order: a later question opens once the one before it is answered. */
  questionsInOrder?: boolean;
  /** Recorded proof from the build: the harness test, and its result on the original and the fix. */
  proof?: Proof;
  /** Pull-request exercises: the change under review. `code` is the new version. */
  pr?: { description: string; descriptionHtml: string; base: { source: string; html: string[] }; diff: DiffLine[] };
  /** Multi-file exercises: where each file starts in `code` (1-based line of its first line). */
  files?: { name: string; start: number; end: number }[];
}

export interface Proof {
  /** The harness test file, shown after reveal so the learner can see how the finding was proven. */
  file: string;
  language: string;
  test: string;
  testHtml: string[];
  /** What the build recorded when it ran the test: e.g. "vitest:original: failed as required: 3 failed". */
  checks: { name: string; detail: string }[];
}
