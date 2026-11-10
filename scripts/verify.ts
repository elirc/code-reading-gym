// npm run verify [-- --only <id|lang|lang/level>] [--changed] [--concurrency 6] [--timeout 60]
//                   [--batch 8] [--no-cache] [--quiet]
// Extracts original/improved into every harness directory and runs the harness contract from
// docs/authoring.md. Writes .cache/verify-report.json and exits non-zero on any failure.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import type { Kind, Lang } from '../src/types.ts';
import { type Extracted, extractSnippet } from './extract.ts';
import {
  type HarnessConfig, type Loaded, frontEnums, isMain, loadAll, loadHarnessConfig, looksTyped, matchesOnly, parseArgs,
} from './lib/load.ts';
import { REPO_ROOT, cacheDir, posix, pythonExe, rel, resolveRoot } from './lib/paths.ts';
import { pool, run, tail } from './lib/proc.ts';

export type Target = 'original' | 'improved';

export interface Check {
  /** pytest:original, pytest:improved, ruff, mypy, vitest:original, vitest:improved, tsc, extract, harness */
  name: string;
  ok: boolean;
  detail: string;
  /** True when the check did not apply (still ok). */
  skipped?: boolean;
  ms?: number;
}
export interface HarnessResult {
  id: string;
  kind: Kind | null;
  lang: Lang | null;
  checks: Check[];
  ok: boolean;
  /** True when the result was reused from .cache/verify-cache.json (inputs unchanged since a passing run). */
  cached?: boolean;
}
export interface VerifyReport {
  ok: boolean;
  generatedAt: string;
  durationMs: number;
  selected: number;
  passed: number;
  failed: number;
  /** Harnesses skipped because nothing they depend on changed since they last passed. */
  cached: number;
  /** Failures that belong to no single harness (for example a type error in verify/_lib). */
  globalErrors: string[];
  timings: Record<string, { runs: number; avgMs: number; maxMs: number }>;
  results: HarnessResult[];
}

// =================================================================================================
// Pure classifiers (unit-tested in scripts/__tests__/verify.test.ts)
// =================================================================================================

const firstLine = (s: string) => s.replace(/\r/g, '').split('\n').find((l) => l.trim() !== '')?.trim() ?? '';
const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
const xmlUnescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;/g, '\n').replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');

export interface JunitSummary {
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
  /** Test-body failures (`<failure>`). */
  failed: { name: string; message: string }[];
  /** Setup / collection errors (`<error>`). */
  errored: { name: string; message: string }[];
}

export function parseJunit(xml: string): JunitSummary | null {
  const suite = /<testsuite\b([^>]*)>/.exec(xml);
  if (!suite) return null;
  const attr = (name: string) => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(suite[1]!)?.[1] ?? 0);
  const summary: JunitSummary = { tests: attr('tests'), failures: attr('failures'), errors: attr('errors'), skipped: attr('skipped'), failed: [], errored: [] };
  for (const seg of xml.split(/<testcase\b/).slice(1)) {
    const name = xmlUnescape(/\bname="([^"]*)"/.exec(seg)?.[1] ?? '?');
    const fail = /<failure\b[^>]*?\bmessage="([^"]*)"/.exec(seg) ?? (/<failure\b/.test(seg) ? ['', ''] : null);
    const error = /<error\b[^>]*?\bmessage="([^"]*)"/.exec(seg) ?? (/<error\b/.test(seg) ? ['', ''] : null);
    if (fail) summary.failed.push({ name, message: xmlUnescape(fail[1] ?? '') });
    if (error) summary.errored.push({ name, message: xmlUnescape(error[1] ?? '') });
  }
  return summary;
}

/** Failure messages that mean the harness itself is broken, not that the snippet misbehaves. */
const PY_HARNESS_ERRORS = /^(ImportError|ModuleNotFoundError|NameError|SyntaxError|IndentationError|TabError|fixture '.*' not found)/;
const JS_HARNESS_ERRORS = /^(ReferenceError|SyntaxError|Error: Cannot find module|Error: Failed to (load|resolve)|.*not found in .*Run the extract step)/;

export function classifyPytest(input: {
  kind: Kind;
  target: Target;
  exitCode: number | null;
  timedOut: boolean;
  junit: JunitSummary | null;
  output: string;
}): { ok: boolean; detail: string } {
  const { kind, target, exitCode, timedOut, junit, output } = input;
  const expectFail = kind === 'bug' && target === 'original';
  if (timedOut) return { ok: false, detail: 'timed out (process tree killed)' };
  if (exitCode === null) return { ok: false, detail: `pytest did not run: ${clip(firstLine(output))}` };
  if (exitCode === 5) return { ok: false, detail: 'harness error: pytest collected no tests' };
  if (exitCode >= 2) {
    return { ok: false, detail: `harness error: pytest exit code ${exitCode} (collection, import or usage error, not a test failure)\n${tail(output, 15)}` };
  }
  if (junit && junit.errors > 0) {
    const e = junit.errored[0];
    return { ok: false, detail: `harness error: ${junit.errors} test(s) errored outside the test body${e ? ` (${e.name}: ${clip(firstLine(e.message))})` : ''}` };
  }
  const passed = junit ? junit.tests - junit.failures - junit.errors - junit.skipped : 0;

  if (!expectFail) {
    if (exitCode === 0) {
      if (junit && passed < 1) return { ok: false, detail: 'harness error: no test passed (all skipped?)' };
      return { ok: true, detail: junit ? `${passed} passed${junit.skipped ? `, ${junit.skipped} skipped` : ''}` : 'passed' };
    }
    const f = junit?.failed[0];
    return {
      ok: false,
      detail: `${junit?.failures ?? '?'} test(s) failed on ${target}${f ? `; first: ${f.name}: ${clip(firstLine(f.message))}` : ''}\n${tail(output, 15)}`,
    };
  }

  // bug on original: must fail by a real test failure.
  if (exitCode === 0) return { ok: false, detail: `bug not reproduced: all ${junit?.tests ?? ''} tests pass on the original`.replace('  ', ' ') };
  if (!junit) return { ok: false, detail: 'harness error: pytest failed but wrote no junit report' };
  if (junit.failures < 1) return { ok: false, detail: 'harness error: pytest exit code 1 without a failed test' };
  const broken = junit.failed.filter((f) => PY_HARNESS_ERRORS.test(f.message.trim()));
  if (broken.length) {
    return { ok: false, detail: `harness error: ${broken.length} test(s) failed by ${firstLine(broken[0]!.message).split(':')[0]}, not by assertion (${broken[0]!.name}: ${clip(firstLine(broken[0]!.message))})` };
  }
  const byAssert = junit.failed.filter((f) => /^(assert\b|AssertionError|Failed:)/.test(f.message.trim())).length;
  const byException = junit.failed.length - byAssert;
  const exc = junit.failed.find((f) => !/^(assert\b|AssertionError|Failed:)/.test(f.message.trim()));
  return {
    ok: true,
    detail: `bug reproduced: ${junit.failures} failed (${byAssert} by assertion${byException ? `, ${byException} by exception: ${clip(firstLine(exc!.message), 80)}` : ''}), ${passed} passed`,
  };
}

export interface VitestFile {
  name: string;
  status: string;
  message?: string;
  assertionResults: { status: string; fullName?: string; title?: string; failureMessages?: string[] }[];
}

export function classifyVitest(input: { kind: Kind; target: Target; files: VitestFile[] }): { ok: boolean; detail: string } {
  const { kind, target, files } = input;
  const expectFail = kind === 'bug' && target === 'original';
  if (files.length === 0) return { ok: false, detail: 'harness error: no test file ran' };
  const tests = files.flatMap((f) => f.assertionResults);
  const failed = tests.filter((t) => t.status === 'failed');
  const passed = tests.filter((t) => t.status === 'passed');
  const suiteErrors = files.filter((f) => (f.message ?? '').trim() !== '' || (f.status === 'failed' && !f.assertionResults.some((t) => t.status === 'failed')));
  if (suiteErrors.length) {
    const msg = firstLine(suiteErrors[0]!.message ?? '') || 'file failed without a failed test';
    return { ok: false, detail: `harness error: suite-level error (import or setup failed, not an assertion): ${clip(msg)}` };
  }
  const msgOf = (t: VitestFile['assertionResults'][number]) => firstLine(t.failureMessages?.[0] ?? '');
  if (!expectFail) {
    if (failed.length) return { ok: false, detail: `${failed.length} test(s) failed on ${target}; first: ${failed[0]!.fullName ?? failed[0]!.title ?? '?'}: ${clip(msgOf(failed[0]!))}` };
    if (passed.length < 1) return { ok: false, detail: 'harness error: no test passed (all skipped?)' };
    return { ok: true, detail: `${passed.length} passed` };
  }
  if (failed.length === 0) return { ok: false, detail: `bug not reproduced: all ${passed.length} tests pass on the original` };
  const broken = failed.filter((t) => JS_HARNESS_ERRORS.test(msgOf(t)));
  if (broken.length) return { ok: false, detail: `harness error: ${broken.length} test(s) failed by ${msgOf(broken[0]!).split(':')[0]}, not by assertion: ${clip(msgOf(broken[0]!))}` };
  const byAssert = failed.filter((t) => /^AssertionError/.test(msgOf(t))).length;
  const exc = failed.find((t) => !/^AssertionError/.test(msgOf(t)));
  return {
    ok: true,
    detail: `bug reproduced: ${failed.length} failed (${byAssert} by assertion${exc ? `, ${failed.length - byAssert} by exception: ${clip(msgOf(exc), 80)}` : ''}), ${passed.length} passed`,
  };
}

/** `path(line,col): error TSnnnn: message` lines from `tsc --pretty false`. */
export function parseTscOutput(output: string): { file: string; line: number; code: string; message: string }[] {
  const out: { file: string; line: number; code: string; message: string }[] = [];
  for (const l of output.replace(/\r/g, '').split('\n')) {
    const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(l);
    if (m) out.push({ file: m[1]!, line: Number(m[2]), code: m[3]!, message: m[4]! });
  }
  return out;
}

// =================================================================================================
// Runner
// =================================================================================================

interface Item {
  l: Loaded;
  id: string;
  lang: Lang;
  kind: Kind;
  ex: Extracted;
  config: HarnessConfig;
  checks: Check[];
}

export interface VerifyOptions {
  root?: string;
  only?: string;
  changed?: boolean;
  concurrency?: number;
  /** Per-process timeout in ms (default 60 000). */
  timeoutMs?: number;
  /** Harnesses per vitest process (default 8; 1 = one process per harness and target). */
  batch?: number;
  /** false = ignore .cache/verify-cache.json and run everything (the cache is still refreshed). */
  cache?: boolean;
}

// =================================================================================================
// Content-hash cache: a harness that passed is skipped until one of its inputs changes.
// Inputs: the snippet .md, every file in the harness directory (generated original/improved and
// tool caches excluded), the shared loaders/configs for its language, package-lock.json for
// TS-family harnesses, and CACHE_VERSION (bump it when the runner's rules change).
// =================================================================================================

export const CACHE_VERSION = 1;
const PY_SHARED = ['verify/python/crg.py', 'verify/python/conftest.py', 'verify/python/pytest.ini', 'verify/python/ruff.toml', 'verify/python/mypy.ini'];
const TS_SHARED = ['verify/tsconfig.json', 'scripts/vitest.verify.config.ts', 'package-lock.json'];
const SKIP_DIRS = new Set(['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'node_modules']);

/** Files under `dir`, recursively, as sorted posix paths relative to it. */
export function listFiles(dir: string, skipGenerated = true): string[] {
  const out: string[] = [];
  const walk = (d: string, prefix: string) => {
    for (const name of readdirSync(d).sort()) {
      if (SKIP_DIRS.has(name)) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full, `${prefix}${name}/`);
      else if (!(skipGenerated && prefix === '' && /^(original|improved)\.(py|ts|tsx|mjs)$/.test(name)) && !name.endsWith('.pyc')) out.push(`${prefix}${name}`);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out;
}

function sharedFile(root: string, relPath: string): string {
  const local = join(root, relPath);
  return existsSync(local) ? local : join(REPO_ROOT, relPath);
}

function sharedDigest(root: string, lang: Lang, memo: Map<string, string>): string {
  const key = lang === 'python' ? 'python' : 'ts';
  let digest = memo.get(key);
  if (digest === undefined) {
    const h = createHash('sha256');
    const add = (label: string, file: string) => { h.update(`\0${label}\0`); if (existsSync(file)) h.update(readFileSync(file)); };
    if (key === 'python') {
      for (const f of PY_SHARED) add(f, sharedFile(root, f));
    } else {
      for (const f of TS_SHARED) add(f, sharedFile(root, f));
      const lib = join(root, 'verify', '_lib');
      for (const f of listFiles(lib, false)) add(`verify/_lib/${f}`, join(lib, f));
    }
    digest = h.digest('hex');
    memo.set(key, digest);
  }
  return digest;
}

export function harnessHash(root: string, lang: Lang, mdFile: string, dir: string, memo = new Map<string, string>()): string {
  const h = createHash('sha256');
  h.update(`v${CACHE_VERSION}\0${lang}\0${sharedDigest(root, lang, memo)}\0`);
  h.update(readFileSync(mdFile, 'utf8').replace(/\r\n/g, '\n'));
  for (const f of listFiles(dir)) {
    h.update(`\0${f}\0`);
    h.update(readFileSync(join(dir, f)));
  }
  return h.digest('hex');
}

interface CacheFile { version: number; entries: Record<string, { hash: string; result: HarnessResult }> }

function readCache(file: string): CacheFile {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as CacheFile;
    if (parsed.version === CACHE_VERSION && parsed.entries && typeof parsed.entries === 'object') return parsed;
  } catch { /* missing or unreadable: start empty */ }
  return { version: CACHE_VERSION, entries: {} };
}

async function changedIds(root: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const add = (out: string) => {
    for (const line of out.split('\n')) {
      const p = line.replace(/^.. /, '').replace(/^"|"$/g, '').trim();
      const c = /(?:^|\/)content\/[^/]+\/[^/]+\/([^/]+)\.md$/.exec(p);
      const v = /(?:^|\/)verify\/(?:python|typescript|react|node)\/([^/]+)\//.exec(p);
      if (c) ids.add(c[1]!);
      if (v) ids.add(v[1]!);
    }
  };
  const status = await run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, timeoutMs: 30_000 });
  add(status.stdout);
  return ids;
}

export async function verifyAll(opts: VerifyOptions = {}): Promise<VerifyReport> {
  const started = Date.now();
  const root = resolveRoot(opts.root);
  const concurrency = Math.max(1, opts.concurrency ?? 6);
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const batchSize = Math.max(1, opts.batch ?? 8);
  const cache = join(cacheDir(root), 'verify');
  mkdirSync(join(cache, 'junit'), { recursive: true });
  mkdirSync(join(cache, 'vitest'), { recursive: true });
  const py = pythonExe();
  const globalErrors: string[] = [];
  const timings = new Map<string, number[]>();
  const time = (key: string, ms: number) => { (timings.get(key) ?? timings.set(key, []).get(key)!).push(ms); };

  // A timeout under heavy machine load is usually contention, not a hang: retry once with 3x the
  // budget before calling it. A real hang then costs 4x the timeout and is still reported.
  const runRetry: typeof run = async (cmd, args, o) => {
    const first = await run(cmd, args, o);
    if (!first.timedOut) return first;
    const second = await run(cmd, args, { ...o, timeoutMs: o.timeoutMs * 3 });
    return { ...second, ms: first.ms + second.ms };
  };

  // ---- select + extract ----
  let loaded = loadAll(root).filter((l) => matchesOnly(opts.only, { id: l.id, lang: l.snippet.front.lang, level: l.snippet.front.level }));
  if (opts.changed) {
    const ids = await changedIds(root);
    loaded = loaded.filter((l) => ids.has(l.id));
  }
  const results: HarnessResult[] = [];
  const items: Item[] = [];
  const cacheFile = join(cacheDir(root), 'verify-cache.json');
  const known = readCache(cacheFile);
  const hashes = new Map<string, string>();
  const digestMemo = new Map<string, string>();
  for (const l of loaded) {
    const { lang, kind } = frontEnums(l.snippet);
    const checks: Check[] = [];
    const ex = extractSnippet(root, l);
    if (typeof ex !== 'string' && lang && kind) {
      const hash = harnessHash(root, lang, l.file, ex.dir, digestMemo);
      hashes.set(l.id, hash);
      const hit = known.entries[l.id];
      if (opts.cache !== false && hit && hit.hash === hash && hit.result.ok) {
        results.push({ ...hit.result, id: l.id, kind, lang, cached: true });
        continue;
      }
    }
    results.push({ id: l.id, kind, lang, checks, ok: false });
    if (typeof ex === 'string' || !lang || !kind) {
      checks.push({ name: 'extract', ok: false, detail: typeof ex === 'string' ? ex : 'front matter invalid' });
      continue;
    }
    const hc = loadHarnessConfig(root, lang, l.id);
    if (hc.error) {
      checks.push({ name: 'harness', ok: false, detail: hc.error });
      continue;
    }
    items.push({ l, id: l.id, lang, kind, ex, config: hc.config, checks });
  }

  // ---- python: one job per harness ----
  const pythonJob = async (it: Item, slot: number) => {
    const dir = it.ex.dir;
    const env = { PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
    const hasTest = readdirSync(dir).some((n) => /^test_.*\.py$/.test(n));
    const targets: Target[] = it.kind === 'clean' ? ['original'] : ['original', 'improved'];
    for (const target of targets) {
      const name = `pytest:${target}`;
      if (!hasTest) { it.checks.push({ name, ok: false, detail: 'harness error: no test_snippet.py' }); continue; }
      const xml = join(cache, 'junit', `${it.id}-${target}.xml`);
      rmSync(xml, { force: true });
      const r = await runRetry(py, ['-m', 'pytest', '-q', '--junitxml', xml, '-o', 'junit_family=xunit2'], {
        cwd: dir, env: { ...env, CRG_TARGET: target }, timeoutMs,
      });
      time('pytest', r.ms);
      const junit = existsSync(xml) ? parseJunit(readFileSync(xml, 'utf8')) : null;
      const output = r.spawnError ? r.spawnError : `${r.stdout}\n${r.stderr}`;
      it.checks.push({ name, ...classifyPytest({ kind: it.kind, target, exitCode: r.code, timedOut: r.timedOut, junit, output }), ms: r.ms });
    }

    const files = [`original.py`, ...(it.ex.improved ? ['improved.py'] : [])];
    const ruff = await runRetry(py, ['-m', 'ruff', 'check', '--config', sharedFile(root, 'verify/python/ruff.toml'), '--no-cache', '--output-format', 'concise', ...files], { cwd: dir, env, timeoutMs });
    time('ruff', ruff.ms);
    it.checks.push({
      name: 'ruff',
      ok: ruff.code === 0,
      detail: ruff.code === 0 ? 'clean' : ruff.timedOut ? 'timed out' : tail(`${ruff.stdout}\n${ruff.stderr}`, 15) || `ruff exit code ${ruff.code}`,
      ms: ruff.ms,
    });

    const original = readFileSync(it.ex.original, 'utf8');
    const typed = typeof it.config.mypy === 'boolean' ? it.config.mypy : looksTyped(original);
    if (!typed) {
      it.checks.push({
        name: 'mypy', ok: true, skipped: true,
        detail: it.config.mypy === false ? `skipped: harness.json mypy=false (${it.config.note ?? 'no note'})` : 'skipped: untyped snippet (no `->` return annotation in the original)',
      });
    } else {
      const mypy = await runRetry(py, [
        '-m', 'mypy', '--config-file', sharedFile(root, 'verify/python/mypy.ini'),
        '--cache-dir', join(cacheDir(root), 'mypy', `w${slot}`), '--no-error-summary', ...files,
      ], { cwd: dir, env, timeoutMs: Math.max(timeoutMs, 120_000) });
      time('mypy', mypy.ms);
      it.checks.push({
        name: 'mypy',
        ok: mypy.code === 0,
        detail: mypy.code === 0 ? 'clean' : mypy.timedOut ? 'timed out' : tail(`${mypy.stdout}\n${mypy.stderr}`, 15) || `mypy exit code ${mypy.code}`,
        ms: mypy.ms,
      });
    }
  };

  // ---- vitest: batches of harnesses per (environment, target, expectation) ----
  interface Batch { env: 'node' | 'jsdom'; target: Target; items: Item[] }
  let batchSeq = 0;
  const vitestBatch = async (b: Batch, attempt = 1): Promise<void> => {
    const json = join(cache, 'vitest', `run-${process.pid}-${batchSeq++}.json`);
    rmSync(json, { force: true });
    const filters = b.items.map((it) => `${rel(root, it.ex.dir)}/`);
    const r = await run(process.execPath, [
      join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run',
      '--config', join(REPO_ROOT, 'scripts', 'vitest.verify.config.ts'),
      '--root', root, '--environment', b.env, '--reporter', 'json', '--outputFile', json,
      '--maxWorkers', '1', ...filters,
    ], { cwd: root, env: { CRG_TARGET: b.target, CI: '1', NO_COLOR: '1' }, timeoutMs: (timeoutMs + (b.items.length - 1) * 10_000) * (attempt > 1 ? 3 : 1) });
    time(b.items.length === 1 ? 'vitest (single harness)' : `vitest (batch of up to ${batchSize})`, r.ms);

    let files: VitestFile[] | null = null;
    if (!r.timedOut && existsSync(json)) {
      try {
        files = (JSON.parse(readFileSync(json, 'utf8')) as { testResults?: VitestFile[] }).testResults ?? [];
      } catch { files = null; }
    }
    rmSync(json, { force: true });
    const anyFailedFile = files?.some((f) => f.status === 'failed') ?? false;
    // A run we cannot trust as a whole: timed out, no report, or a non-zero exit that no file explains
    // (an unhandled error). Re-run each harness alone so the failure lands on the right one.
    const untrusted = r.timedOut || files === null || (r.code !== 0 && !anyFailedFile);
    if (untrusted && b.items.length > 1) {
      for (const it of b.items) await vitestBatch({ ...b, items: [it] });
      return;
    }
    if (untrusted && attempt === 1 && !r.spawnError) {
      await vitestBatch(b, 2); // once more, alone, with 3x the budget
      return;
    }
    for (const it of b.items) {
      const name = `vitest:${b.target}`;
      const perItemMs = Math.round(r.ms / b.items.length);
      if (untrusted) {
        const why = r.timedOut ? 'timed out (process tree killed)'
          : r.spawnError ? `vitest did not start: ${r.spawnError}`
          : files === null ? `harness error: vitest wrote no report (exit code ${r.code})\n${tail(`${r.stdout}\n${r.stderr}`, 15)}`
          : `harness error: vitest exit code ${r.code} with no failed test (unhandled error or no test files)\n${tail(`${r.stdout}\n${r.stderr}`, 15)}`;
        it.checks.push({ name, ok: false, detail: why, ms: perItemMs });
        continue;
      }
      const prefix = `${posix(it.ex.dir).toLowerCase()}/`;
      const mine = files!.filter((f) => posix(f.name).toLowerCase().startsWith(prefix));
      it.checks.push({ name, ...classifyVitest({ kind: it.kind, target: b.target, files: mine }), ms: perItemMs });
    }
  };

  // ---- tsc: one project run over every selected TS / Node / React harness ----
  const tscJob = async (tsItems: Item[]) => {
    const checked = tsItems.filter((it) => it.config.tsc !== false);
    for (const it of tsItems) {
      if (it.config.tsc === false) it.checks.push({ name: 'tsc', ok: true, skipped: true, detail: `skipped: harness.json tsc=false (${it.config.note ?? 'no note'})` });
    }
    if (checked.length === 0) return;
    // tsc reports semantic errors only when the whole project parses. So: run, hand syntax errors to
    // their harnesses, and run again without those harnesses until a pass gets to type-check.
    let remaining = checked;
    for (let pass = 1; remaining.length > 0; pass++) {
      // An explicit file list (no globs to expand) keeps project setup flat as the library grows;
      // the incremental build info makes repeat runs over the same selection cheap.
      const libDir = join(root, 'verify', '_lib');
      const include = listFiles(libDir, false).filter((f) => /\.tsx?$/.test(f)).map((f) => `${posix(libDir)}/${f}`);
      for (const it of remaining) {
        for (const f of listFiles(it.ex.dir, false)) if (/\.tsx?$/.test(f)) include.push(`${posix(it.ex.dir)}/${f}`);
      }
      const hash = createHash('sha1').update(include.join('\n')).digest('hex').slice(0, 12);
      const project = join(cache, `tsconfig.${hash}.json`);
      writeFileSync(project, JSON.stringify({
        extends: posix(sharedFile(root, 'verify/tsconfig.json')),
        compilerOptions: { noEmit: true, incremental: true, tsBuildInfoFile: posix(join(cache, `tsc.${hash}.tsbuildinfo`)) },
        include: [],
        files: include,
      }, null, 2));
      const r = await run(process.execPath, [join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', project, '--pretty', 'false'], {
        cwd: root, timeoutMs: Math.max(600_000, timeoutMs),
      });
      time('tsc (one project run)', r.ms);
      const output = `${r.stdout}\n${r.stderr}`;
      const errors = parseTscOutput(output);
      if (r.timedOut || r.code === null || (r.code !== 0 && errors.length === 0)) {
        const why = r.timedOut ? 'tsc timed out' : `tsc failed (exit code ${r.code}): ${tail(output, 10) || r.spawnError || ''}`;
        globalErrors.push(why);
        for (const it of remaining) it.checks.push({ name: 'tsc', ok: false, detail: why, ms: r.ms });
        return;
      }
      const byItem = new Map<Item, string[]>();
      const syntaxOwners = new Set<Item>();
      let unownedSyntax = false;
      for (const e of errors) {
        const file = isAbsolute(e.file) ? e.file : resolve(root, e.file);
        const abs = posix(file).toLowerCase();
        const owner = remaining.find((it) => abs.startsWith(`${posix(it.ex.dir).toLowerCase()}/`));
        const text = `${rel(root, file)}(${e.line}): ${e.code}: ${e.message}`;
        const syntax = /^TS1\d{3}$/.test(e.code);
        if (owner) {
          (byItem.get(owner) ?? byItem.set(owner, []).get(owner)!).push(text);
          if (syntax) syntaxOwners.add(owner);
        } else {
          globalErrors.push(`tsc: ${text}`);
          if (syntax) unownedSyntax = true;
        }
      }
      const report = (it: Item) => {
        const mine = byItem.get(it) ?? [];
        it.checks.push({
          name: 'tsc',
          ok: mine.length === 0,
          detail: mine.length === 0 ? 'clean' : `${mine.length} type error(s)\n${mine.slice(0, 8).join('\n')}`,
        });
      };
      if (syntaxOwners.size > 0 && !unownedSyntax && pass < 4) {
        for (const it of syntaxOwners) report(it);
        remaining = remaining.filter((it) => !syntaxOwners.has(it));
        continue;
      }
      if (syntaxOwners.size > 0 || unownedSyntax) {
        // Could not get a clean parse: the others were never type-checked, so do not call them clean.
        for (const it of remaining) {
          if (byItem.has(it)) report(it);
          else it.checks.push({ name: 'tsc', ok: false, detail: 'not type-checked: tsc stopped at syntax errors elsewhere in the project' });
        }
        return;
      }
      for (const it of remaining) report(it);
      return;
    }
  };

  // ---- schedule ----
  const jobs: ((slot: number) => Promise<void>)[] = [];
  const tsItems = items.filter((it) => it.lang !== 'python');
  if (tsItems.length) jobs.push(() => tscJob(tsItems));
  for (const it of items.filter((x) => x.lang === 'python')) jobs.push((slot) => pythonJob(it, slot));

  const groups = new Map<string, Batch>();
  for (const it of tsItems) {
    const hasTest = readdirSync(it.ex.dir).some((n) => /\.test\.(ts|tsx)$/.test(n));
    const targets: Target[] = it.kind === 'clean' ? ['original'] : ['original', 'improved'];
    if (it.config.testless === true && it.lang === 'react') {
      for (const t of targets) it.checks.push({ name: `vitest:${t}`, ok: true, skipped: true, detail: `skipped: testless (${it.config.note ?? 'no note'})` });
      continue;
    }
    if (!hasTest) {
      for (const t of targets) it.checks.push({ name: `vitest:${t}`, ok: false, detail: 'harness error: no snippet.test.ts(x)' });
      continue;
    }
    for (const target of targets) {
      const env = it.lang === 'react' ? 'jsdom' : 'node';
      // Harnesses expected to fail (bug on original) never share a process with ones expected to pass,
      // so a non-zero exit code of a "must pass" batch always means something.
      const key = `${env}|${target}|${it.kind === 'bug' && target === 'original' ? 'fail' : 'pass'}`;
      (groups.get(key) ?? groups.set(key, { env, target, items: [] }).get(key)!).items.push(it);
    }
  }
  for (const g of groups.values()) {
    for (let i = 0; i < g.items.length; i += batchSize) {
      const b: Batch = { ...g, items: g.items.slice(i, i + batchSize) };
      jobs.push(() => vitestBatch(b));
    }
  }
  await pool(jobs, concurrency, (job, slot) => job(slot));

  // ---- report ----
  const order = ['extract', 'harness', 'pytest:original', 'pytest:improved', 'vitest:original', 'vitest:improved', 'ruff', 'mypy', 'tsc'];
  for (const r of results) {
    if (r.cached) continue;
    r.checks.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    r.ok = r.checks.length > 0 && r.checks.every((c) => c.ok);
  }
  // Refresh the cache: passing harnesses are remembered, failing ones forgotten. Re-read first so a
  // concurrent run's entries survive; write through a temp file so readers never see half a file.
  // A tsc failure that belongs to no harness means "clean" tsc checks cannot be trusted: cache nothing.
  if (globalErrors.length === 0) {
    const latest = readCache(cacheFile);
    for (const r of results) {
      if (r.cached) continue;
      const hash = hashes.get(r.id);
      if (r.ok && hash) latest.entries[r.id] = { hash, result: { id: r.id, kind: r.kind, lang: r.lang, checks: r.checks, ok: true } };
      else delete latest.entries[r.id];
    }
    mkdirSync(cacheDir(root), { recursive: true });
    const tmp = `${cacheFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(latest));
    try { renameSync(tmp, cacheFile); } catch { rmSync(tmp, { force: true }); }
  }
  results.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const failed = results.filter((r) => !r.ok).length;
  const report: VerifyReport = {
    ok: failed === 0 && globalErrors.length === 0,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    selected: results.length,
    passed: results.length - failed,
    failed,
    cached: results.filter((r) => r.cached).length,
    globalErrors,
    timings: Object.fromEntries([...timings].map(([k, v]) => [k, { runs: v.length, avgMs: Math.round(v.reduce((a, b) => a + b, 0) / v.length), maxMs: Math.max(...v) }])),
    results,
  };
  mkdirSync(cacheDir(root), { recursive: true });
  writeFileSync(join(cacheDir(root), 'verify-report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

export function formatReport(report: VerifyReport, quiet = false): string {
  const out: string[] = [];
  const mark = (c: Check) => `${c.name} ${c.skipped ? 'skip' : c.ok ? 'ok' : 'FAIL'}`;
  const width = Math.max(10, ...report.results.map((r) => r.id.length));
  for (const r of report.results) {
    if (quiet && r.ok) continue;
    out.push(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.id.padEnd(width)}  ${(r.kind ?? '?').padEnd(5)}  ${r.cached ? '(cached) ' : ''}${r.checks.map(mark).join(' | ')}`);
  }
  const failures = report.results.filter((r) => !r.ok);
  if (failures.length) {
    out.push('', 'Failures:');
    for (const r of failures) {
      for (const c of r.checks.filter((x) => !x.ok)) {
        out.push(`  ${r.id}  ${c.name}`);
        for (const line of c.detail.split('\n')) out.push(`      ${line}`);
      }
      if (r.checks.length === 0) out.push(`  ${r.id}  no checks ran`);
    }
  }
  if (report.globalErrors.length) {
    out.push('', 'Global errors:');
    for (const e of report.globalErrors) out.push(`  ${e.split('\n').join('\n  ')}`);
  }
  const t = Object.entries(report.timings).map(([k, v]) => `${k}: avg ${(v.avgMs / 1000).toFixed(1)}s, max ${(v.maxMs / 1000).toFixed(1)}s, ${v.runs} run${v.runs === 1 ? '' : 's'}`);
  if (t.length) out.push('', `timings  ${t.join('  |  ')}`);
  out.push(`verify: ${report.passed}/${report.selected} harnesses passed, ${report.failed} failed${report.cached ? ` (${report.cached} unchanged, from cache)` : ''}${report.globalErrors.length ? `, ${report.globalErrors.length} global error(s)` : ''} in ${(report.durationMs / 1000).toFixed(1)}s (report: .cache/verify-report.json)`);
  if (report.selected === 0) out.push('verify: no snippets matched');
  return out.join('\n');
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root', 'concurrency', 'timeout', 'batch']);
  const num = (key: string): number | undefined => {
    const v = args.values.get(key);
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`--${key} must be a positive number`);
    return n;
  };
  const timeout = num('timeout');
  const report = await verifyAll({
    root: args.values.get('root'),
    only: args.values.get('only'),
    changed: args.flags.has('changed'),
    concurrency: num('concurrency'),
    timeoutMs: timeout === undefined ? undefined : timeout * 1000,
    batch: num('batch'),
    cache: !args.flags.has('no-cache'),
  });
  console.log(formatReport(report, args.flags.has('quiet')));
  if (report.selected === 0 && args.values.has('only')) {
    console.log(`verify: nothing matches --only ${args.values.get('only')}`);
    return 1;
  }
  return report.ok ? 0 : 1;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 2; });
}
