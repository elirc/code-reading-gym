// Loading helpers shared by every script: snippets from content/, the slot plan, harness.json, CLI args.
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { Kind, Lang, Level } from '../../src/types.ts';
import { FENCE_EXT, KINDS, LANGS, LEVELS, WRITEUP_FOURTH } from './catalog.ts';
import { type Fence, type Issue, type ParsedSnippet, parseSnippetFile } from './parse.ts';
import { listSnippetFiles, planFile, rel } from './paths.ts';

export interface Loaded {
  /** Absolute path of the .md file. */
  file: string;
  /** Path relative to the content root, posix separators. */
  relFile: string;
  /** Front-matter id when it is a string, else the file's basename. */
  id: string;
  snippet: ParsedSnippet;
  parseIssues: Issue[];
}

export function loadAll(root: string): Loaded[] {
  return listSnippetFiles(root).map((file) => {
    const { snippet, issues } = parseSnippetFile(file);
    const relFile = rel(root, file);
    snippet.file = relFile;
    for (const i of issues) i.file = relFile;
    const id = typeof snippet.front.id === 'string' ? snippet.front.id : basename(file, '.md');
    return { file, relFile, id, snippet, parseIssues: issues };
  });
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error');

/** Lang/level/kind when the front matter holds valid values. */
export function frontEnums(s: ParsedSnippet): { lang: Lang | null; level: Level | null; kind: Kind | null } {
  const f = s.front;
  return {
    lang: LANGS.includes(f.lang as Lang) ? (f.lang as Lang) : null,
    level: LEVELS.includes(f.level as Level) ? (f.level as Level) : null,
    kind: KINDS.includes(f.kind as Kind) ? (f.kind as Kind) : null,
  };
}

/** The improved/fixed file: first fence of the fourth write-up subsection, for smell and bug only. */
export function improvedFence(s: ParsedSnippet): Fence | null {
  const { kind } = frontEnums(s);
  if (kind !== 'smell' && kind !== 'bug') return null;
  const sec = s.writeup.find((w) => w.name === WRITEUP_FOURTH[kind]);
  return sec?.fences[0] ?? null;
}

/** The `file=<path>` of a fence's info string, or null. */
export function fenceFile(fence: Fence): string | null {
  return /(?:^|\s)file=(\S+)/.exec(fence.info ?? '')?.[1] ?? null;
}

export interface ImprovedFile {
  name: string;
  lang: string;
  source: string;
  /** The write-up fence it came from; null when the file is unchanged and taken from `## Code`. */
  fence: Fence | null;
}

/**
 * format: multi-file. The improved / fixed version, file by file: the `file=` fences of the fourth
 * write-up subsection, plus every `## Code` file the write-up leaves out (unchanged). Order follows
 * `## Code`; files only the improved version has come last. Empty for other formats, for clean
 * snippets, or when the improved section has no `file=` fence.
 */
export function improvedFiles(s: ParsedSnippet): ImprovedFile[] {
  const first = improvedFence(s);
  if (s.front.format !== 'multi-file' || !first) return [];
  const sec = s.writeup.find((w) => w.fences.includes(first));
  const given = new Map<string, Fence>();
  for (const fz of sec?.fences ?? []) {
    const name = fenceFile(fz);
    if (name && !given.has(name)) given.set(name, fz);
  }
  if (given.size === 0) return [];
  const out: ImprovedFile[] = [];
  s.files.forEach((f, i) => {
    const fz = given.get(f.name);
    const orig = s.codeFences[i];
    if (fz) out.push({ name: f.name, lang: fz.lang, source: fz.source, fence: fz });
    else out.push({ name: f.name, lang: orig?.lang ?? s.code?.lang ?? '', source: s.codeLines.slice(f.start - 1, f.end).join('\n'), fence: null });
  });
  for (const [name, fz] of given) if (!s.files.some((f) => f.name === name)) out.push({ name, lang: fz.lang, source: fz.source, fence: fz });
  return out;
}

/** The improved / fixed source as one listing: the joined files for multi-file, else the fence. */
export function improvedSource(s: ParsedSnippet): string | null {
  const files = improvedFiles(s);
  if (files.length) return files.map((f) => f.source).join('\n');
  return improvedFence(s)?.source ?? null;
}

export function extOf(s: ParsedSnippet): string | null {
  return s.code ? FENCE_EXT[s.code.lang] ?? null : null;
}

/** `--only` matcher: an id, a lang, or lang/level. Comma-separated values are OR-ed. */
export function matchesOnly(only: string | undefined, s: { id: string; lang: unknown; level: unknown }): boolean {
  if (!only) return true;
  return only.split(',').map((x) => x.trim()).filter(Boolean).some((sel) => {
    if (sel === s.id) return true;
    if (sel === s.lang) return true;
    const [l, lv] = sel.split('/');
    return lv !== undefined && l === s.lang && lv === s.level;
  });
}

// ---- slot plan ----------------------------------------------------------------------------------

export interface Slot {
  id: string;
  lang?: string;
  level?: string;
  topic?: string;
  kind?: string;
  primary?: string[];
  domain?: string;
  length?: string;
  questions?: boolean;
  brief?: string;
  [extra: string]: unknown;
}
export interface Plan {
  file: string;
  slots: Slot[];
  byId: Map<string, Slot>;
}

/** Returns null when plan/slots.yaml does not exist. Throws when it exists but cannot be read as a slot list. */
export function loadPlan(root: string): Plan | null {
  const file = planFile(root);
  if (!existsSync(file)) return null;
  const doc = parseYaml(readFileSync(file, 'utf8')) as unknown;
  const list = Array.isArray(doc) ? doc : (doc as { slots?: unknown } | null)?.slots;
  if (!Array.isArray(list)) throw new Error(`${file}: expected a list of slots (top-level list or a \`slots:\` key)`);
  const slots: Slot[] = [];
  for (const raw of list) {
    if (raw && typeof raw === 'object' && typeof (raw as Slot).id === 'string') {
      const slot = raw as Slot;
      if (typeof slot.primary === 'string') slot.primary = [slot.primary];
      slots.push(slot);
    }
  }
  return { file, slots, byId: new Map(slots.map((s) => [s.id, s])) };
}

export { type HarnessConfig, loadHarnessConfig } from './harness.ts';

/** Typed-Python heuristic from docs/authoring.md, applied per file: it contains a `->` return annotation. */
export function looksTyped(pythonSource: string): boolean {
  return /\)\s*->\s*[^:\n]+:/.test(pythonSource);
}

// ---- CLI args -----------------------------------------------------------------------------------

export interface Args {
  flags: Set<string>;
  values: Map<string, string>;
  rest: string[];
}
/** `--flag`, `--key value`, `--key=value`. Keys listed in `valueKeys` consume the next argument. */
export function parseArgs(argv: string[], valueKeys: string[] = []): Args {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq !== -1) { values.set(a.slice(2, eq), a.slice(eq + 1)); continue; }
    const key = a.slice(2);
    if (valueKeys.includes(key) && i + 1 < argv.length) values.set(key, argv[++i]!);
    else flags.add(key);
  }
  return { flags, values, rest };
}

export function formatIssues(issues: Issue[]): string {
  const sorted = [...issues].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  return sorted
    .map((i) => `${i.level === 'error' ? 'error' : 'warn '}  ${i.file}${i.line ? `:${i.line}` : ''}  [${i.rule}]  ${i.message}`)
    .join('\n');
}

/** True when the module at `metaUrl` is the script node was started with. */
export function isMain(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const norm = (p: string) => resolvePath(p).replace(/\\/g, '/').toLowerCase().replace(/\.(ts|js|mjs)$/, '');
  return norm(fileURLToPath(metaUrl)) === norm(entry);
}
