// npm run compile
// Emits public/data/index.json (IndexFile) and public/data/s/<id>.json (Snippet) per src/types.ts.
// Always compiles the whole library, and removes s/*.json files whose snippet no longer exists.
//
// Gate: nothing is written unless the WHOLE library validates and every snippet holds a passing
// verify result for its current content hash (.cache/verify-cache.json; a cache hit is fine).
// `npm run build` runs this first, so unvalidated or unverified data cannot ship.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { diffLines } from 'diff';
import type {
  DiffLine, IndexFile, Kind, Lang, Level, Question, ReviewComment, Severity, Snippet, SnippetMeta, Topic,
} from '../src/types.ts';
import {
  LANGS, LEVELS, SEVERITIES, WRITEUP_FOURTH, canonicalRefactoring, canonicalSmellAnyLang, lengthBucket,
} from './lib/catalog.ts';
import { type CodeHighlighter, createCodeHighlighter } from './lib/highlight.ts';
import { harnessHash, isJsTest, isPyTest, listFiles, readVerifyCache, type CachedResult } from './lib/harness.ts';
import { type Loaded, formatIssues, frontEnums, hasErrors, improvedFence, improvedFiles, improvedSource, isMain, loadAll, parseArgs } from './lib/load.ts';
import { renderBlock, renderInline } from './lib/markdown.ts';
import { parseLineAnswer, parseLineRanges } from './lib/parse.ts';
import { REPO_ROOT, cacheDir, dataDir, harnessDir, resolveRoot } from './lib/paths.ts';
import { firstListItem, validateAll } from './validate.ts';

export const SCHEMA_VERSION = 1;

export function buildDiff(code: { source: string; html: string[] }, improved: { source: string; html: string[] }): DiffLine[] {
  const out: DiffLine[] = [];
  let a = 0;
  let b = 0;
  for (const part of diffLines(code.source + '\n', improved.source + '\n')) {
    const count = part.value.replace(/\n$/, '').split('\n').length;
    for (let i = 0; i < count; i++) {
      if (part.added) out.push({ t: '+', html: improved.html[b++] ?? '' });
      else if (part.removed) out.push({ t: '-', html: code.html[a++] ?? '' });
      else { out.push({ t: ' ', html: code.html[a++] ?? '' }); b++; }
    }
  }
  if (a !== code.html.length || b !== improved.html.length) {
    throw new Error(`diff walked ${a}/${code.html.length} original and ${b}/${improved.html.length} improved lines`);
  }
  return out;
}

/** Compile one parsed snippet. Throws with a readable message when the snippet is not compilable. */
export function compileSnippet(l: Loaded, hl: CodeHighlighter): Snippet {
  const s = l.snippet;
  const f = s.front;
  if (hasErrors(l.parseIssues)) throw new Error('has parse errors (run npm run validate)');
  if (!s.code) throw new Error('has no `## Code` block');
  const need = (key: string): string => {
    const v = f[key];
    if (typeof v !== 'string' || !v) throw new Error(`front matter \`${key}\` is missing`);
    return v;
  };
  const kind = need('kind') as Kind;
  const lang = need('lang') as Lang;
  const lines = s.codeLines.length;

  // Multi-file: each file is highlighted in its own fence language (a React listing may hold `.ts`).
  const codeHtml = s.front.format === 'multi-file' && s.files.length && s.files.length === s.codeFences.length
    ? s.codeFences.flatMap((fz) => hl.lines(fz.source, fz.lang))
    : hl.lines(s.code.source, s.code.lang);
  const code = { source: s.code.source, language: s.code.lang, html: codeHtml };

  const questions: Question[] = s.questions.map((q, i) => {
    const base = { id: `q${i + 1}`, prompt: renderInline(q.prompt, hl), explanation: renderInline(q.explanation ?? '', hl) };
    if (q.type === 'mcq' || q.type === 'multi') {
      const hasWhy = q.options.some((o) => o.why);
      return {
        ...base, type: q.type,
        options: q.options.map((o) => renderInline(o.text, hl)),
        correct: q.options.flatMap((o, idx) => (o.correct ? [idx] : [])),
        ...(hasWhy ? { why: q.options.map((o) => (o.why ? renderInline(o.why, hl) : '')) } : {}),
      };
    }
    if (q.type === 'line') {
      const ranges = parseLineRanges(q.answer ?? '');
      if (!ranges) throw new Error(`Q${q.n} has no valid line answer`);
      return { ...base, type: 'line', accept: ranges[0]!, ...(ranges.length > 1 ? { ranges } : {}) };
    }
    if (q.type === 'short') {
      return { ...base, type: 'short', modelAnswer: renderInline(q.answer ?? '', hl), ...(q.points.length ? { points: q.points.map((p) => renderInline(p, hl)) } : {}) };
    }
    throw new Error(`Q${q.n} has unknown type \`${q.type}\``);
  });

  const review: ReviewComment[] = s.review
    .map((r, i) => ({ r, i }))
    .sort((x, y) => x.r.end - y.r.end || x.r.start - y.r.start || x.i - y.i)
    .map(({ r }) => {
      if (!(SEVERITIES as string[]).includes(r.severity)) throw new Error(`review comment has unknown severity \`${r.severity}\``);
      return { start: r.start, end: r.end, severity: r.severity as Severity, html: renderBlock(r.comment, hl) };
    });

  const fence = improvedFence(s);
  // Multi-file: the improved version is every file, joined in `## Code` order (unchanged files
  // included), so the Improved and Diff views line up with the original listing file by file.
  const multiImproved = improvedFiles(s);
  const improvedText = improvedSource(s);
  const improved = fence && improvedText !== null
    ? {
      source: improvedText,
      html: multiImproved.length ? multiImproved.flatMap((x) => hl.lines(x.source, x.lang || s.code!.lang)) : hl.lines(improvedText, fence.lang || s.code.lang),
    }
    : undefined;
  const fourth = WRITEUP_FOURTH[kind];
  const writeup = s.writeup.map((w) => ({
    section: w.name,
    html: renderBlock(w.markdown, hl, { improvedMarker: improved !== undefined && w.name === fourth, dropFileFences: multiImproved.length > 0 }),
  }));

  const strings = (key: string): string[] => (Array.isArray(f[key]) ? (f[key] as unknown[]).filter((x): x is string => typeof x === 'string') : []);

  const snippet: Snippet = {
    id: need('id'),
    title: need('title'),
    lang,
    level: need('level') as Level,
    lines,
    lengthBucket: lengthBucket(lines),
    estMinutes: typeof f.est_minutes === 'number' ? f.est_minutes : 0,
    hasQuestions: questions.length > 0,
    domain: need('domain'),
    kind,
    topic: need('topic') as Topic,
    tags: strings('tags'),
    headline: need('headline'),
    context: need('context'),
    contextHtml: renderInline(need('context'), hl),
    code,
    questions,
    review,
    writeup,
    ...(improved ? { improved, diff: buildDiff(code, improved) } : {}),
    smells: strings('smells').map((n) => canonicalSmellAnyLang(n) ?? n),
    refactorings: strings('refactorings').map((n) => canonicalRefactoring(n) ?? n),
    bugClass: typeof f.bug_class === 'string' ? f.bug_class : null,
  };
  // Teaching aids (A10).
  if (f.notice_first !== undefined) {
    const r = parseLineAnswer(String(f.notice_first));
    if (r) snippet.noticeFirst = r;
  }
  if (typeof f.false_alarm === 'string') snippet.falseAlarm = renderInline(f.false_alarm, hl);
  if (f.questions_in_order === true) snippet.questionsInOrder = true;
  if (strings('resembles').length) snippet.resembles = strings('resembles');
  if (typeof f.variant_of === 'string') snippet.variantOf = f.variant_of;
  if (typeof f.path === 'string') snippet.path = f.path;
  // Formats.
  if (f.format === 'multi-file' || f.format === 'diff') snippet.format = f.format;
  if (f.format === 'multi-file' && s.files.length) snippet.files = s.files.map(({ name, start, end }) => ({ name, start, end }));
  if (f.format === 'diff' && s.base) {
    const base = { source: s.base.source, html: hl.lines(s.base.source, s.base.lang || s.code.lang) };
    const description = typeof f.pr_description === 'string' ? f.pr_description : '';
    snippet.pr = { description, descriptionHtml: renderBlock(description, hl), base, diff: buildDiff(base, code) };
  }
  // Round 2 (A11): the key idea is the first bullet of `### Takeaways`, as sanitized inline HTML.
  const takeaways = s.writeup.find((w) => w.name === 'Takeaways');
  const keyIdea = takeaways ? firstListItem(takeaways.markdown) : null;
  if (keyIdea) snippet.keyIdea = renderInline(keyIdea, hl);
  snippet.findings = review.filter((r) => r.severity !== 'praise').length;
  snippet.primary = primaryIndex(review);
  return snippet;
}

const WEIGHT: Record<Severity, number> = { security: 7, bug: 6, perf: 5, smell: 4, design: 3, question: 2, nit: 1, praise: 0 };
/** The main finding: heaviest severity, then narrowest range. Mirrors src/lib/review.ts. */
export function primaryIndex(review: ReviewComment[]): number | null {
  let best: number | null = null;
  review.forEach((c, i) => {
    if (c.severity === 'praise') return;
    if (best === null) { best = i; return; }
    const b = review[best]!;
    const w = WEIGHT[c.severity] - WEIGHT[b.severity];
    if (w > 0 || (w === 0 && c.end - c.start < b.end - b.start)) best = i;
  });
  return best;
}

/** The harness test and what verify recorded for it: shown after reveal as the proof. */
export function proofFor(root: string, snip: Snippet, result: CachedResult | undefined, hl: CodeHighlighter): Snippet['proof'] {
  const dir = harnessDir(root, snip.lang, snip.id);
  if (!existsSync(dir) || !result?.ok) return undefined;
  const files = listFiles(dir).filter((f) => isPyTest(f) && !f.endsWith('conftest.py') || isJsTest(f));
  const file = files[0];
  if (!file) return undefined;
  const test = readFileSync(join(dir, file), 'utf8').replace(/\s+$/, '');
  const language = file.endsWith('.py') ? 'python' : file.endsWith('.tsx') ? 'tsx' : 'typescript';
  const checks = (result.checks as { name?: unknown; ok?: unknown; detail?: unknown }[])
    .filter((c) => typeof c.name === 'string' && c.ok === true && typeof c.detail === 'string' && c.name !== 'harness')
    .map((c) => ({ name: String(c.name), detail: String(c.detail) }));
  return { file, language, test, testHtml: hl.lines(test, language), checks };
}

export function toMeta(s: Snippet): SnippetMeta {
  return {
    id: s.id, title: s.title, lang: s.lang, level: s.level, lines: s.lines, lengthBucket: s.lengthBucket,
    estMinutes: s.estMinutes, hasQuestions: s.hasQuestions, domain: s.domain,
    kind: s.kind, topic: s.topic, tags: s.tags, headline: s.headline,
    ...(s.smells.length ? { smells: s.smells } : {}),
    ...(s.bugClass ? { bugClass: s.bugClass } : {}),
    ...(s.resembles ? { resembles: s.resembles } : {}),
    ...(s.variantOf ? { variantOf: s.variantOf } : {}),
    ...(s.path ? { path: s.path } : {}),
    ...(s.format ? { format: s.format } : {}),
    findings: s.findings ?? 0,
    primary: s.primary ?? null,
    ...(s.keyIdea ? { keyIdea: s.keyIdea } : {}),
  };
}

export function sortMeta(list: SnippetMeta[]): SnippetMeta[] {
  return [...list].sort((a, b) =>
    LANGS.indexOf(a.lang) - LANGS.indexOf(b.lang) ||
    LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function writeIfChanged(file: string, content: string): boolean {
  if (existsSync(file) && readFileSync(file, 'utf8') === content) return false;
  writeFileSync(file, content);
  return true;
}

export interface CompileResult {
  snippets: Snippet[];
  index: IndexFile;
  errors: { file: string; message: string }[];
  written: number;
  removed: string[];
  /** Snippets taken from the incremental cache (their .md and the compiler are unchanged). */
  reused: number;
}

export interface CompileOptions {
  root?: string;
  write?: boolean;
  hl?: CodeHighlighter;
  /**
   * The publish gate (default on): refuse unless the whole library validates and every snippet has
   * a passing verify result for its current hash. Only tests of the compiler itself switch it off.
   */
  gate?: boolean;
  /** false = recompile everything, ignoring .cache/compile/. */
  cache?: boolean;
}

let compilerDigestMemo: string | null = null;
/** Changes whenever anything that shapes the output changes: compiler sources, theme, Shiki. */
function compilerDigest(): string {
  if (compilerDigestMemo !== null) return compilerDigestMemo;
  const h = createHash('sha256');
  for (const f of [
    'scripts/compile.ts', 'scripts/validate.ts', 'scripts/lib/highlight.ts', 'scripts/lib/markdown.ts', 'scripts/lib/contrast.ts', 'scripts/lib/catalog.ts',
    'scripts/lib/parse.ts', 'scripts/lib/load.ts', 'src/code-theme.json', 'node_modules/shiki/package.json', 'node_modules/diff/package.json',
  ]) {
    const file = join(REPO_ROOT, f);
    h.update(`\0${f}\0`);
    if (existsSync(file)) h.update(readFileSync(file));
  }
  compilerDigestMemo = h.digest('hex');
  return compilerDigestMemo;
}

/** Problems that stop publication: validation errors anywhere, or a snippet without a passing verify result. */
export function gateProblems(root: string, loaded: Loaded[]): string[] {
  const problems: string[] = [];
  const errors = validateAll({ root }).issues.filter((i) => i.level === 'error');
  if (errors.length) {
    problems.push(`the library does not validate (${errors.length} error${errors.length === 1 ? '' : 's'}):\n${formatIssues(errors.slice(0, 30))}${errors.length > 30 ? `\n… and ${errors.length - 30} more (npm run validate)` : ''}`);
  }
  const verified = readVerifyCache(root).entries;
  const memo = new Map<string, string>();
  const unverified: string[] = [];
  for (const l of loaded) {
    const { lang } = frontEnums(l.snippet);
    const dir = lang ? harnessDir(root, lang, l.id) : '';
    const entry = verified[l.id];
    if (!lang || !existsSync(dir) || !entry || !entry.result.ok || entry.hash !== harnessHash(root, lang, l.file, dir, memo)) unverified.push(l.id);
  }
  if (unverified.length) {
    problems.push(`${unverified.length} snippet${unverified.length === 1 ? ' has' : 's have'} no passing verify result for the current content (npm run verify): ${unverified.slice(0, 20).join(', ')}${unverified.length > 20 ? ', …' : ''}`);
  }
  return problems;
}

export async function compileAll(opts: CompileOptions = {}): Promise<CompileResult> {
  const root = resolveRoot(opts.root);
  const loaded = loadAll(root);
  const errors: { file: string; message: string }[] = [];
  if (opts.gate !== false) {
    for (const message of gateProblems(root, loaded)) errors.push({ file: 'gate', message });
    if (errors.length) {
      return { snippets: [], index: { version: SCHEMA_VERSION, builtAt: new Date().toISOString(), snippets: [] }, errors, written: 0, removed: [], reused: 0 };
    }
  }
  const hl = opts.hl ?? (await createCodeHighlighter());
  const snippets: Snippet[] = [];
  const seen = new Set<string>();
  const incDir = join(cacheDir(root), 'compile');
  const digest = compilerDigest();
  let reused = 0;
  interface Entry { key: string; snippet: Snippet; colors: { light: string[]; dark: string[] } }
  const verifyEntries = readVerifyCache(root).entries;
  for (const l of loaded) {
    try {
      const key = createHash('sha256').update(digest).update(readFileSync(l.file)).digest('hex');
      const incFile = join(incDir, `${l.id}.json`);
      let snip: Snippet | null = null;
      if (opts.cache !== false && existsSync(incFile)) {
        try {
          const entry = JSON.parse(readFileSync(incFile, 'utf8')) as Entry;
          if (entry.key === key && entry.snippet.id === l.id) {
            snip = entry.snippet;
            for (const c of entry.colors.light) hl.used.light.add(c);
            for (const c of entry.colors.dark) hl.used.dark.add(c);
            reused++;
          }
        } catch { /* unreadable entry: recompile */ }
      }
      if (!snip) {
        const before = { light: new Set(hl.used.light), dark: new Set(hl.used.dark) };
        hl.used.light.clear();
        hl.used.dark.clear();
        snip = compileSnippet(l, hl);
        const colors = { light: [...hl.used.light], dark: [...hl.used.dark] };
        for (const c of before.light) hl.used.light.add(c);
        for (const c of before.dark) hl.used.dark.add(c);
        if (opts.write !== false) {
          mkdirSync(incDir, { recursive: true });
          writeFileSync(incFile, JSON.stringify({ key, snippet: snip, colors } satisfies Entry));
        }
      }
      // The proof comes from verify's record, not from the .md, so it is attached after the cache.
      const proof = proofFor(root, snip, verifyEntries[snip.id]?.result, hl);
      if (proof) snip = { ...snip, proof };
      else if (snip.proof) {
        const { proof: _stale, ...rest } = snip;
        snip = rest;
      }
      if (seen.has(snip.id)) throw new Error(`duplicate id ${snip.id}`);
      seen.add(snip.id);
      snippets.push(snip);
    } catch (e) {
      errors.push({ file: l.relFile, message: (e as Error).message });
    }
  }
  // Build assertion: no emitted token colour may fail AA on bg or bgTint.
  hl.assertContrast();

  const metas = sortMeta(snippets.map(toMeta));
  const index: IndexFile = { version: SCHEMA_VERSION, builtAt: new Date().toISOString(), snippets: metas };
  let written = 0;
  const removed: string[] = [];

  if (opts.write !== false && errors.length === 0) {
    const out = dataDir(root);
    const sDir = join(out, 's');
    mkdirSync(sDir, { recursive: true });
    for (const snip of snippets) {
      if (writeIfChanged(join(sDir, `${snip.id}.json`), JSON.stringify(snip) + '\n')) written++;
    }
    for (const name of readdirSync(sDir)) {
      if (name.endsWith('.json') && !seen.has(name.slice(0, -'.json'.length))) {
        rmSync(join(sDir, name));
        removed.push(name);
      }
    }
    // builtAt is the one field that is not a function of the content: it is kept when nothing else
    // changed (in-place rebuilds are byte-identical) and is excluded when two builds are compared.
    const indexFile = join(out, 'index.json');
    if (existsSync(indexFile)) {
      try {
        const prev = JSON.parse(readFileSync(indexFile, 'utf8')) as IndexFile;
        if (written === 0 && removed.length === 0 && prev.version === index.version && JSON.stringify(prev.snippets) === JSON.stringify(index.snippets)) {
          index.builtAt = prev.builtAt;
        }
      } catch { /* unreadable index: rewrite it */ }
    }
    writeIfChanged(indexFile, JSON.stringify(index) + '\n');
  }
  return { snippets, index, errors, written, removed, reused };
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['root']);
  const started = Date.now();
  const result = await compileAll({ root: args.values.get('root'), cache: !args.flags.has('no-cache') });
  if (result.errors.length) {
    for (const e of result.errors) console.log(e.file === 'gate' ? `refused: ${e.message}` : `error  ${e.file}  ${e.message}`);
    console.log('compile: nothing written');
    return 1;
  }
  console.log(
    `compile: ${result.snippets.length} snippet${result.snippets.length === 1 ? '' : 's'} -> public/data ` +
    `(${result.written} written, ${result.snippets.length - result.written} unchanged, ${result.removed.length} stale removed; ` +
    `${result.reused} reused from the incremental cache) in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
  return 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
