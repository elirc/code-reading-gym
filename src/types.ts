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
}

export interface IndexFile {
  version: number;        // schema version, currently 1
  builtAt: string;        // ISO timestamp
  snippets: SnippetMeta[]; // sorted by lang, level, id
}

export type Question =
  | { id: string; type: 'mcq' | 'multi'; prompt: string; options: string[]; correct: number[]; explanation: string }
  | { id: string; type: 'line'; prompt: string; accept: [number, number]; explanation: string }
  | { id: string; type: 'short'; prompt: string; modelAnswer: string; explanation: string };
// prompt, options[], explanation and modelAnswer are sanitized inline HTML (rendered from Markdown at build).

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
}
