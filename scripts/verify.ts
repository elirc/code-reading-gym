// npm run verify [-- --only <id|lang|lang/level>] [--changed] [--jobs 6] [--timeout 180]
//                   [--batch 8] [--no-cache] [--quiet]
// Extracts original/improved into every harness directory and runs the harness contract from
// docs/authoring.md. Writes .cache/verify-report.json (filtered runs: verify-report.<filter>.json),
// keeps the output of every attempt under .cache/verify/logs/, and exits non-zero on any failure.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { Kind, Lang } from '../src/types.ts';
import { type Extracted, extractSnippet } from './extract.ts';
import {
  type CachedResult, type HarnessConfig, activeOverrides, countAssertionSites, harnessHash, isJsTest, isPyTest, lintHarness,
  listFiles, loadHarnessConfig, loadOverrideAllowlist, readVerifyCache, sharedFile, verifyCacheFile,
} from './lib/harness.ts';
import { type Loaded, frontEnums, isMain, loadAll, looksTyped, matchesOnly, parseArgs } from './lib/load.ts';
import { REPO_ROOT, cacheDir, posix, pythonExe, rel, resolveRoot } from './lib/paths.ts';
import { type RunResult, pool, run, tail } from './lib/proc.ts';
import { tokenize } from './lib/tokenize.ts';

export type Target = 'original' | 'improved';

export interface Attempt {
  exitCode: number | null;
  timedOut: boolean;
  ms: number;
  /** Full stdout + stderr of this attempt, relative to the content root. */
  log: string;
  /** True when this attempt repeats an earlier one that timed out or hit an infrastructure failure. */
  retry?: boolean;
  /** True when the attempt died of an infrastructure problem (worker never started), not of the harness. */
  infra?: boolean;
}
export interface Check {
  /** harness, pytest:original, pytest:improved, vitest:original, vitest:improved, sabotage, strength, ruff, mypy, tsc, node-check, extract */
  name: string;
  ok: boolean;
  detail: string;
  /** True when the check did not apply (still ok). */
  skipped?: boolean;
  ms?: number;
  /** Every process run behind this check; more than one means it was retried. */
  attempts?: Attempt[];
  /** Passed, but only on a retry. */
  flaky?: boolean;
}
export interface HarnessResult {
  id: string;
  kind: Kind | null;
  lang: Lang | null;
  checks: Check[];
  ok: boolean;
  /** True when the result was reused from .cache/verify-cache.json (inputs unchanged since a passing run). */
  cached?: boolean;
  /** harness.json overrides in force (each one is granted in plan/harness-overrides.yaml). */
  overrides?: string[];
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
  /** Every harness that ran with a harness.json override. */
  overrides: { id: string; overrides: string[] }[];
  /** Harnesses where a check needed more than one attempt. */
  flaky: string[];
  timings: Record<string, { runs: number; avgMs: number; maxMs: number }>;
  results: HarnessResult[];
}

// =================================================================================================
// Pure classifiers (unit-tested in scripts/__tests__/verify.test.ts)
// =================================================================================================

const firstLine = (s: string) => s.replace(/\r/g, '').split('\n').find((l) => l.trim() !== '')?.trim() ?? '';
const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
const xmlUnescape = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');
const norm = (p: string) => posix(p).replace(/^file:\/\/\//, '').toLowerCase();

export interface JunitSummary {
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
  /** Test-body failures (`<failure>`): message attribute and traceback body. */
  failed: { name: string; message: string; body?: string }[];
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
    const fail = /<failure\b([^>]*)>([\s\S]*?)<\/failure>/.exec(seg) ?? /<failure\b([^>]*)\/>/.exec(seg);
    const error = /<error\b([^>]*)>/.exec(seg);
    const msg = (attrs: string) => xmlUnescape(/\bmessage="([^"]*)"/.exec(attrs)?.[1] ?? '');
    if (fail) summary.failed.push({ name, message: msg(fail[1] ?? ''), body: xmlUnescape(fail[2] ?? '') });
    if (error) summary.errored.push({ name, message: msg(error[1] ?? '') });
  }
  return summary;
}

/** How one failed test relates to the snippet. */
export type FailureKind = 'assertion' | 'snippet-exception' | 'harness-exception';

/**
 * A failed test reproduces a bug when it failed by assertion, or by an exception whose innermost
 * frame inside the harness directory is original.<ext> (the snippet raised it). An exception raised
 * from the test file or a stub is the harness's own mistake.
 */
export function classifyFailure(message: string, frames: string[], harnessDir: string): { kind: FailureKind; where: string } {
  const head = message.trim();
  if (/^(assert\b|AssertionError|Failed:|\w*AssertionError)/.test(head)) return { kind: 'assertion', where: '' };
  // Matchers added through expect.extend (jest-dom's toBeInTheDocument, toHaveTextContent, ...)
  // fail with a plain Error whose message starts with the matcher hint `expect(x).[not.]toY(`.
  // Only that exact shape counts: any other plain Error is still classified by its frames.
  if (/^(?:(?:Error|JestExtendError):\s*)?expect\(\w*\)(?:\.(?:not|resolves|rejects))*\.to[A-Z]\w*\(/.test(head)) return { kind: 'assertion', where: '' };
  const dir = `${norm(harnessDir)}/`;
  const inHarness = frames.map(norm).filter((f) => f.startsWith(dir));
  const innermost = inHarness[0];
  if (innermost && /^original\.(py|ts|tsx|mjs)$/.test(innermost.slice(dir.length))) return { kind: 'snippet-exception', where: innermost.slice(dir.length) };
  return { kind: 'harness-exception', where: innermost ? innermost.slice(dir.length) : 'outside the harness' };
}

/** Frames of a Python traceback (--tb=native), innermost first. */
export function pythonFrames(body: string): string[] {
  const last = body.lastIndexOf('Traceback (most recent call last)');
  const text = last === -1 ? body : body.slice(last);
  return [...text.matchAll(/^\s*File "([^"]+)", line \d+/gm)].map((m) => m[1]!).reverse();
}
/** Frames of a JS stack, innermost first. */
export function jsFrames(stack: string): string[] {
  const out: string[] = [];
  for (const line of stack.split('\n')) {
    const m = /^\s*at .*?\(?((?:file:\/\/\/)?(?:[A-Za-z]:)?[^():]+):\d+:\d+\)?\s*$/.exec(line);
    if (m) out.push(m[1]!);
  }
  return out;
}

export interface RunStats { tests: number; passed: number; failed: number }

function reproduction(failures: { name: string; kind: FailureKind; where: string; message: string }[], passed: number): { ok: boolean; detail: string } {
  const broken = failures.filter((f) => f.kind === 'harness-exception');
  if (broken.length) {
    const b = broken[0]!;
    return { ok: false, detail: `harness error: ${broken.length} test(s) failed by an exception raised in ${b.where}, not by assertion and not inside the snippet (${b.name}: ${clip(firstLine(b.message))}). A bug is reproduced by a failing assertion, or by an exception the original itself raises.` };
  }
  const total = failures.length + passed;
  if (total < 2) return { ok: false, detail: 'harness too weak: a bug harness needs at least 2 tests' };
  if (passed < 1) return { ok: false, detail: 'harness too weak: no test passes on the original; add a test that pins behavior the bug does not touch' };
  const byAssert = failures.filter((f) => f.kind === 'assertion').length;
  const exc = failures.find((f) => f.kind === 'snippet-exception');
  return {
    ok: true,
    detail: `failed as required: ${failures.length} failed (${byAssert} by assertion${exc ? `, ${failures.length - byAssert} by exception raised in ${exc.where}: ${clip(firstLine(exc.message), 80)}` : ''}), ${passed} passed`,
  };
}

export function classifyPytest(input: {
  kind: Kind;
  target: Target;
  exitCode: number | null;
  timedOut: boolean;
  junit: JunitSummary | null;
  output: string;
  /** Needed to tell snippet frames from test frames; defaults to "no frame is inside the harness". */
  harnessDir?: string;
}): { ok: boolean; detail: string; stats?: RunStats } {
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
  if (junit && junit.skipped > 0) {
    return { ok: false, detail: `harness error: ${junit.skipped} test(s) skipped or xfailed; skipped, todo and expected-failure tests count as failures` };
  }
  const passed = junit ? junit.tests - junit.failures - junit.errors - junit.skipped : 0;
  const stats = junit ? { tests: junit.tests, passed, failed: junit.failures } : undefined;

  if (!expectFail) {
    if (exitCode === 0) {
      if (junit && passed < 1) return { ok: false, detail: 'harness error: no test passed' };
      return { ok: true, detail: junit ? `${passed} passed` : 'passed', stats };
    }
    const f = junit?.failed[0];
    return {
      ok: false, stats,
      detail: `${junit?.failures ?? '?'} test(s) failed on ${target}${f ? `; first: ${f.name}: ${clip(firstLine(f.message))}` : ''}\n${tail(output, 15)}`,
    };
  }

  // bug on original: must fail by a real test failure.
  if (exitCode === 0) return { ok: false, stats, detail: `bug not reproduced: all ${junit?.tests ?? ''} tests pass on the original`.replace('  ', ' ') };
  if (!junit) return { ok: false, detail: 'harness error: pytest failed but wrote no junit report' };
  if (junit.failures < 1) return { ok: false, detail: 'harness error: pytest exit code 1 without a failed test' };
  const failures = junit.failed.map((f) => ({ name: f.name, message: f.message, ...classifyFailure(f.message, pythonFrames(f.body ?? ''), input.harnessDir ?? '\0') }));
  return { ...reproduction(failures, passed), stats };
}

export interface VitestFile {
  name: string;
  status: string;
  message?: string;
  assertionResults: { status: string; fullName?: string; title?: string; failureMessages?: string[] }[];
}

export function classifyVitest(input: { kind: Kind; target: Target; files: VitestFile[]; harnessDir?: string }): { ok: boolean; detail: string; stats?: RunStats } {
  const { kind, target, files } = input;
  const expectFail = kind === 'bug' && target === 'original';
  if (files.length === 0) return { ok: false, detail: 'harness error: no test file ran' };
  const tests = files.flatMap((f) => f.assertionResults);
  const failed = tests.filter((t) => t.status === 'failed');
  const passed = tests.filter((t) => t.status === 'passed');
  const other = tests.filter((t) => t.status !== 'failed' && t.status !== 'passed');
  const stats = { tests: tests.length, passed: passed.length, failed: failed.length };
  const suiteErrors = files.filter((f) => (f.message ?? '').trim() !== '' || (f.status === 'failed' && !f.assertionResults.some((t) => t.status === 'failed')));
  if (suiteErrors.length) {
    const msg = firstLine(suiteErrors[0]!.message ?? '') || 'file failed without a failed test';
    return { ok: false, detail: `harness error: suite-level error (import or setup failed, not an assertion): ${clip(msg)}` };
  }
  if (other.length) {
    return { ok: false, stats, detail: `harness error: ${other.length} test(s) ${[...new Set(other.map((t) => t.status))].join('/')}; skipped, todo and only tests count as failures (${other[0]!.fullName ?? other[0]!.title ?? '?'})` };
  }
  const msgOf = (t: VitestFile['assertionResults'][number]) => t.failureMessages?.[0] ?? '';
  const nameOf = (t: VitestFile['assertionResults'][number]) => t.fullName ?? t.title ?? '?';
  if (!expectFail) {
    if (failed.length) return { ok: false, stats, detail: `${failed.length} test(s) failed on ${target}; first: ${nameOf(failed[0]!)}: ${clip(firstLine(msgOf(failed[0]!)))}` };
    if (passed.length < 1) return { ok: false, stats, detail: 'harness error: no test passed' };
    return { ok: true, stats, detail: `${passed.length} passed` };
  }
  if (failed.length === 0) return { ok: false, stats, detail: `bug not reproduced: all ${passed.length} tests pass on the original` };
  const failures = failed.map((t) => ({ name: nameOf(t), message: msgOf(t), ...classifyFailure(msgOf(t), jsFrames(msgOf(t)), input.harnessDir ?? '\0') }));
  return { ...reproduction(failures, passed.length), stats };
}

/** A sabotage run is healthy when the harness FAILS without the snippet. */
export function classifySabotage(outcome: { failedTests: number; passedTests: number; suiteErrors: number; timedOut: boolean; ran: boolean }): { ok: boolean; detail: string } {
  if (outcome.timedOut) return { ok: false, detail: 'sabotage run timed out (process tree killed)' };
  if (!outcome.ran) return { ok: false, detail: 'harness error: the sabotage run produced no result' };
  if (outcome.failedTests > 0 || outcome.suiteErrors > 0) return { ok: true, detail: `fails without the snippet (${outcome.failedTests} failed${outcome.suiteErrors ? `, ${outcome.suiteErrors} suite error(s)` : ''})` };
  return { ok: false, detail: `harness error: tests pass without the snippet (${outcome.passedTests} passed with the loader sabotaged). The tests must exercise the extracted file through load_target / loadTarget and assert on its results.` };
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

/** vitest could not start its worker in time: the machine was starved, the harness is not to blame. */
export const isInfraFailure = (output: string) => /Failed to start (forks|threads|vmForks|vmThreads) worker|Timeout waiting for worker|\[vitest-pool/.test(output);

/** bug/smell originals may contain the very defects ruff flags; only syntax errors and undefined names stop them. */
export const RUFF_MINIMAL = 'E9,F63,F7,F82';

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
  /** Test files mention TARGET: a smell harness that adapts to two APIs gets a sabotage run per target. */
  branchesOnTarget: boolean;
  original?: RunStats;
  filesBefore: string[];
}

export interface VerifyOptions {
  root?: string;
  only?: string;
  changed?: boolean;
  /** Parallel jobs (default 6). */
  concurrency?: number;
  /** Per-process timeout in ms (default 180 000). A timed-out process is retried once with twice the budget. */
  timeoutMs?: number;
  /** Harnesses per vitest process (default 8; 1 = one process per harness and target). */
  batch?: number;
  quiet?: boolean;
  /** false = ignore .cache/verify-cache.json and run everything (the cache is still refreshed). */
  cache?: boolean;
}

async function changedIds(root: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const status = await run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, timeoutMs: 30_000 });
  for (const line of status.stdout.split('\n')) {
    const p = line.replace(/^.. /, '').replace(/^"|"$/g, '').trim();
    const c = /(?:^|\/)content\/[^/]+\/[^/]+\/([^/]+)\.md$/.exec(p);
    const v = /(?:^|\/)verify\/(?:python|typescript|react|node)\/([^/]+)\//.exec(p);
    if (c) ids.add(c[1]!);
    if (v) ids.add(v[1]!);
  }
  return ids;
}

export async function verifyAll(opts: VerifyOptions = {}): Promise<VerifyReport> {
  const started = Date.now();
  const root = resolveRoot(opts.root);
  const concurrency = Math.max(1, opts.concurrency ?? 6);
  const timeoutMs = opts.timeoutMs ?? 180_000;
  const batchSize = Math.max(1, opts.batch ?? 8);
  const cache = join(cacheDir(root), 'verify');
  const logDir = join(cache, 'logs');
  const tag = `${process.pid}`;
  mkdirSync(join(cache, 'junit'), { recursive: true });
  mkdirSync(join(cache, 'vitest'), { recursive: true });
  mkdirSync(logDir, { recursive: true });
  const scratchCwd = join(cache, `cwd-${tag}`);
  mkdirSync(scratchCwd, { recursive: true });
  const py = pythonExe();
  const globalErrors: string[] = [];
  const timings = new Map<string, number[]>();
  const time = (key: string, ms: number) => { (timings.get(key) ?? timings.set(key, []).get(key)!).push(ms); };

  /** Run a process, keep its full output on disk, and retry once (2x budget) when it times out. */
  const attempt = async (label: string, cmd: string, args: string[], o: { cwd: string; env?: Record<string, string | undefined>; timeoutMs: number; retry?: boolean }, attempts: Attempt[], retryOnTimeout = true): Promise<RunResult> => {
    let r: RunResult;
    for (let n = 1; ; n++) {
      r = await run(cmd, args, { ...o, timeoutMs: o.timeoutMs * (n > 1 ? 2 : 1) });
      const log = join(logDir, `${label}-${attempts.length + 1}.log`);
      writeFileSync(log, `$ ${basename(cmd)} ${args.join(' ')}\n# cwd ${o.cwd}\n# exit ${r.code}${r.timedOut ? ' (timed out, tree killed)' : ''} after ${r.ms} ms\n\n--- stdout ---\n${r.stdout}\n--- stderr ---\n${r.stderr}\n${r.spawnError ? `--- spawn error ---\n${r.spawnError}\n` : ''}`);
      attempts.push({ exitCode: r.code, timedOut: r.timedOut, ms: r.ms, log: rel(root, log), ...(n > 1 || o.retry ? { retry: true } : {}), ...(isInfraFailure(`${r.stdout}\n${r.stderr}`) ? { infra: true } : {}) });
      if (!r.timedOut || !retryOnTimeout || n >= 2) break;
    }
    return r;
  };
  const withAttempts = (check: Check, attempts: Attempt[]): Check => {
    const out: Check = { ...check, attempts: [...attempts], ms: attempts.reduce((a, b) => a + b.ms, 0) };
    if (check.ok && attempts.some((a) => a.retry)) out.flaky = true;
    if (!check.ok && attempts.length) out.detail = `${check.detail}\nlog: ${attempts[attempts.length - 1]!.log}`;
    return out;
  };

  // ---- select, extract, static lint, cache ----
  let loaded = loadAll(root).filter((l) => matchesOnly(opts.only, { id: l.id, lang: l.snippet.front.lang, level: l.snippet.front.level }));
  if (opts.changed) {
    const ids = await changedIds(root);
    loaded = loaded.filter((l) => ids.has(l.id));
  }
  const results: HarnessResult[] = [];
  const items: Item[] = [];
  const known = readVerifyCache(root);
  const allow = loadOverrideAllowlist(root);
  const hashes = new Map<string, string>();
  const digestMemo = new Map<string, string>();
  for (const l of loaded) {
    const { lang, kind } = frontEnums(l.snippet);
    const checks: Check[] = [];
    const ex = extractSnippet(root, l);
    if (typeof ex === 'string' || !lang || !kind) {
      results.push({ id: l.id, kind, lang, ok: false, checks: [{ name: 'extract', ok: false, detail: typeof ex === 'string' ? ex : 'front matter invalid' }] });
      continue;
    }
    const hash = harnessHash(root, lang, l.file, ex.dir, digestMemo);
    hashes.set(l.id, hash);
    const hit = known.entries[l.id];
    if (opts.cache !== false && hit && hit.hash === hash && hit.result.ok) {
      results.push({ ...(hit.result as unknown as HarnessResult), id: l.id, kind, lang, cached: true });
      continue;
    }
    const { config } = loadHarnessConfig(root, lang, l.id);
    const overrides = activeOverrides(config);
    const result: HarnessResult = { id: l.id, kind, lang, checks, ok: false };
    results.push(result);
    const lint = lintHarness({ root, lang, kind, id: l.id, allow: allow.get(l.id) });
    if (lint.length) {
      checks.push({ name: 'harness', ok: false, detail: `${lint.length} problem(s) in the harness files; nothing was run\n${lint.map((i) => `[${i.rule}] ${i.message}`).join('\n')}` });
      continue;
    }
    if (overrides.length) result.overrides = overrides; // in force: each one is granted by the allowlist
    checks.push({ name: 'harness', ok: true, detail: overrides.length ? `static checks clean; overrides: ${overrides.join(', ')}` : 'static checks clean' });
    const testFiles = listFiles(ex.dir).filter((f) => (lang === 'python' ? isPyTest(f) : isJsTest(f)));
    const branchesOnTarget = testFiles.some((f) => tokenize(readFileSync(join(ex.dir, f), 'utf8'), lang === 'python' ? 'python' : 'js').some((t) => t.type === 'ident' && (t.text === 'TARGET' || t.text === 'CRG_TARGET')));
    items.push({ l, id: l.id, lang, kind, ex, config, checks, branchesOnTarget, filesBefore: listFiles(ex.dir, false) });
  }

  const targetsOf = (it: Item): Target[] => (it.kind === 'clean' ? ['original'] : ['original', 'improved']);
  const sabotageTargets = (it: Item): Target[] => (it.kind === 'smell' && it.branchesOnTarget ? ['original', 'improved'] : ['original']);

  // ---- python: one job per harness; its runs are sequential ----
  const pyEnv = { PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
  const pytest = async (it: Item, target: Target, sabotage: boolean, attempts: Attempt[]) => {
    const xml = join(cache, 'junit', `${it.id}-${target}${sabotage ? '-sabotage' : ''}-${tag}.xml`);
    rmSync(xml, { force: true });
    const r = await attempt(`${it.id}-pytest-${target}${sabotage ? '-sabotage' : ''}`, py, ['-m', 'pytest', '-q', '--tb=native', '--junitxml', xml, '-o', 'junit_family=xunit2', ...(sabotage ? ['-x'] : [])], {
      cwd: it.ex.dir, env: { ...pyEnv, CRG_TARGET: target, CRG_SABOTAGE: sabotage ? '1' : undefined }, timeoutMs,
    }, attempts);
    time(sabotage ? 'pytest (sabotage)' : 'pytest', r.ms);
    const junit = existsSync(xml) ? parseJunit(readFileSync(xml, 'utf8')) : null;
    rmSync(xml, { force: true });
    return { r, junit, output: r.spawnError ? r.spawnError : `${r.stdout}\n${r.stderr}` };
  };
  const pythonJob = async (it: Item) => {
    for (const target of targetsOf(it)) {
      const attempts: Attempt[] = [];
      const { r, junit, output } = await pytest(it, target, false, attempts);
      const c = classifyPytest({ kind: it.kind, target, exitCode: r.code, timedOut: r.timedOut, junit, output, harnessDir: it.ex.dir });
      if (target === 'original') it.original = c.stats;
      it.checks.push(withAttempts({ name: `pytest:${target}`, ok: c.ok, detail: c.detail }, attempts));
    }
    const attempts: Attempt[] = [];
    const parts: { ok: boolean; detail: string }[] = [];
    for (const target of sabotageTargets(it)) {
      const { r, junit } = await pytest(it, target, true, attempts);
      // Exit code 2 (the test module itself blew up on the blackhole) also proves the dependency.
      parts.push(classifySabotage({
        timedOut: r.timedOut, ran: r.code !== null && r.code !== 5 && r.code < 3,
        failedTests: junit?.failures ?? 0, suiteErrors: (junit?.errors ?? 0) + (r.code === 2 ? 1 : 0),
        passedTests: junit ? junit.tests - junit.failures - junit.errors - junit.skipped : 0,
      }));
    }
    const bad = parts.find((p) => !p.ok);
    it.checks.push(withAttempts({ name: 'sabotage', ok: !bad, detail: bad ? bad.detail : parts[0]!.detail }, attempts));
  };

  // ---- ruff: two invocations for the whole run (full rule set / syntax-and-names only) ----
  const ruffJob = async (pyItems: Item[]) => {
    const base = join(root, 'verify', 'python');
    const groups: { select: string | null; files: { it: Item; file: string }[] }[] = [{ select: null, files: [] }, { select: RUFF_MINIMAL, files: [] }];
    for (const it of pyItems) {
      (it.kind === 'clean' ? groups[0]! : groups[1]!).files.push({ it, file: `${it.id}/original.py` });
      if (it.ex.improved) groups[0]!.files.push({ it, file: `${it.id}/improved.py` });
    }
    const found = new Map<Item, string[]>();
    let failed: string | null = null;
    for (const g of groups) {
      for (let i = 0; i < g.files.length; i += 150) {
        const chunk = g.files.slice(i, i + 150);
        const attempts: Attempt[] = [];
        const r = await attempt(`ruff-${g.select ? 'minimal' : 'full'}-${tag}-${i}`, py, [
          '-m', 'ruff', 'check', '--config', sharedFile(root, 'verify/python/ruff.toml'), '--no-cache', '--output-format', 'json',
          ...(g.select ? ['--select', g.select] : []), ...chunk.map((c) => c.file),
        ], { cwd: base, env: pyEnv, timeoutMs }, attempts);
        time('ruff (one invocation per rule set)', r.ms);
        let diags: { filename: string; code: string | null; message: string; location?: { row: number } }[];
        try {
          diags = JSON.parse(r.stdout || '[]') as typeof diags;
        } catch {
          failed = `ruff produced no readable report (exit code ${r.code}${r.timedOut ? ', timed out' : ''}); log: ${attempts[attempts.length - 1]!.log}`;
          continue;
        }
        if (r.code !== 0 && r.code !== 1) failed = `ruff failed (exit code ${r.code}); log: ${attempts[attempts.length - 1]!.log}`;
        for (const d of diags) {
          const file = norm(d.filename);
          const owner = chunk.find((c) => file.endsWith(`/${c.file.toLowerCase()}`));
          const text = `${owner ? basename(owner.file) : d.filename}:${d.location?.row ?? '?'}: ${d.code ?? 'syntax'} ${d.message}`;
          if (owner) (found.get(owner.it) ?? found.set(owner.it, []).get(owner.it)!).push(text);
          else failed = `ruff reported ${text}, which belongs to no selected harness`;
        }
      }
    }
    if (failed) globalErrors.push(failed);
    for (const it of pyItems) {
      const mine = found.get(it) ?? [];
      const scope = it.kind === 'clean' ? 'full rule set' : `original: ${RUFF_MINIMAL} only; improved: full rule set`;
      it.checks.push(failed
        ? { name: 'ruff', ok: false, detail: failed }
        : { name: 'ruff', ok: mine.length === 0, detail: mine.length === 0 ? `clean (${scope})` : `${mine.length} finding(s) (${scope})\n${mine.slice(0, 10).join('\n')}` });
    }
  };

  // ---- mypy: decided per file, one Python process per chunk of harnesses ----
  const mypyJob = async (chunk: { it: Item; files: string[] }[], slot: number) => {
    const jobs = join(cache, `mypy-jobs-${tag}-${slot}-${chunk[0]!.it.id}.json`);
    writeFileSync(jobs, JSON.stringify(chunk.map((c) => ({ id: c.it.id, cwd: c.it.ex.dir, files: c.files }))));
    const attempts: Attempt[] = [];
    const r = await attempt(`mypy-${tag}-${chunk[0]!.it.id}`, py, [
      join(REPO_ROOT, 'scripts', 'py', 'mypy_batch.py'), jobs, sharedFile(root, 'verify/python/mypy.ini'), join(cacheDir(root), 'mypy', `w${slot}`),
    ], { cwd: root, env: pyEnv, timeoutMs: timeoutMs + chunk.length * 30_000 }, attempts);
    time('mypy (one process per chunk)', r.ms);
    rmSync(jobs, { force: true });
    const byId = new Map<string, { code: number; out: string }>();
    for (const line of r.stdout.split('\n')) {
      try {
        const o = JSON.parse(line) as { id: string; code: number; out: string };
        if (o && typeof o.id === 'string') byId.set(o.id, o);
      } catch { /* not a result line */ }
    }
    for (const c of chunk) {
      const res = byId.get(c.it.id);
      const scope = c.files.join(' + ');
      if (!res) c.it.checks.push({ name: 'mypy', ok: false, detail: `mypy produced no result (exit code ${r.code}${r.timedOut ? ', timed out' : ''})\nlog: ${attempts[attempts.length - 1]!.log}`, attempts });
      else c.it.checks.push({ name: 'mypy', ok: res.code === 0, detail: res.code === 0 ? `clean (${scope})` : `${scope}:\n${tail(res.out, 15)}` });
    }
  };

  // ---- vitest: a batch runs its phases one after the other, so a harness never runs twice at once ----
  interface Phase { target: Target; sabotage: boolean; expect: 'pass' | 'fail'; items: Item[] }
  const deferred: { env: 'node' | 'jsdom'; phase: Phase; attempts: Attempt[] }[] = [];
  let seq = 0;
  const applyVitest = (it: Item, phase: Phase, files: VitestFile[], attempts: Attempt[], sabotageParts: Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>) => {
    const prefix = `${norm(it.ex.dir)}/`;
    const mine = files.filter((f) => norm(f.name).startsWith(prefix));
    if (phase.sabotage) {
      const tests = mine.flatMap((f) => f.assertionResults);
      const suiteErrors = mine.filter((f) => (f.message ?? '').trim() !== '' || (f.status === 'failed' && !f.assertionResults.some((t) => t.status === 'failed'))).length;
      const c = classifySabotage({ timedOut: false, ran: mine.length > 0, failedTests: tests.filter((t) => t.status === 'failed').length, passedTests: tests.filter((t) => t.status === 'passed').length, suiteErrors });
      (sabotageParts.get(it) ?? sabotageParts.set(it, []).get(it)!).push({ ...c, attempts });
      return;
    }
    const c = classifyVitest({ kind: it.kind, target: phase.target, files: mine, harnessDir: it.ex.dir });
    if (phase.target === 'original') it.original = c.stats;
    it.checks.push(withAttempts({ name: `vitest:${phase.target}`, ok: c.ok, detail: c.detail }, attempts));
  };
  const failVitest = (it: Item, phase: Phase, detail: string, attempts: Attempt[], sabotageParts: Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>) => {
    if (phase.sabotage) (sabotageParts.get(it) ?? sabotageParts.set(it, []).get(it)!).push({ ok: false, detail, attempts });
    else it.checks.push(withAttempts({ name: `vitest:${phase.target}`, ok: false, detail }, attempts));
  };
  const runPhase = async (env: 'node' | 'jsdom', phase: Phase, sabotageParts: Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>, prior: Attempt[] = [], alone = false): Promise<void> => {
    if (phase.items.length === 0) return;
    const json = join(cache, 'vitest', `run-${tag}-${seq++}.json`);
    const attempts: Attempt[] = [...prior];
    const label = `${phase.items.length === 1 ? phase.items[0]!.id : `batch-${phase.items[0]!.id}+${phase.items.length - 1}`}-vitest-${phase.target}${phase.sabotage ? '-sabotage' : ''}`;
    const budget = timeoutMs + (phase.items.length - 1) * 45_000;
    const r = await attempt(label, process.execPath, [
      join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run',
      '--config', join(REPO_ROOT, 'scripts', 'vitest.verify.config.ts'),
      '--root', root, '--environment', env, '--reporter', 'default', '--reporter', 'json', '--outputFile', json,
      '--maxWorkers', '1', ...phase.items.map((it) => `${rel(root, it.ex.dir)}/`),
    ], { cwd: scratchCwd, env: { CRG_TARGET: phase.target, CRG_SABOTAGE: phase.sabotage ? '1' : undefined, CI: '1', NO_COLOR: '1' }, timeoutMs: alone ? budget * 2 : budget, retry: alone }, attempts, false);
    time(phase.items.length === 1 ? 'vitest (single harness)' : `vitest (batch of up to ${batchSize})`, r.ms);

    let files: VitestFile[] | null = null;
    if (!r.timedOut && existsSync(json)) {
      try { files = (JSON.parse(readFileSync(json, 'utf8')) as { testResults?: VitestFile[] }).testResults ?? []; } catch { files = null; }
    }
    const output = `${r.stdout}\n${r.stderr}`;
    const infra = isInfraFailure(output);
    const anyFailedFile = files?.some((f) => f.status === 'failed') ?? false;
    // A run that cannot be trusted as a whole: timed out, no report, infrastructure trouble, or a
    // non-zero exit that no file explains (an unhandled error).
    // An error that escaped the tests (vitest prints it; no file owns it). In a batch another file's
    // failure would otherwise explain the exit code and hide it.
    const escaped = !phase.sabotage && /Unhandled (Errors?|Rejection)|caught \d+ unhandled error/i.test(output);
    const untrusted = r.timedOut || files === null || infra || escaped || (r.code !== 0 && !anyFailedFile);
    if (!untrusted) {
      rmSync(json, { force: true });
      for (const it of phase.items) applyVitest(it, phase, files!, attempts, sabotageParts);
      return;
    }
    if (phase.items.length > 1) {
      // Find the culprit: each harness alone, still inside this job.
      for (const it of phase.items) await runPhase(env, { ...phase, items: [it] }, sabotageParts);
      return;
    }
    if ((infra || r.timedOut) && !alone) {
      // Starved machine: try again later, alone, once the pool has drained.
      deferred.push({ env, phase, attempts });
      return;
    }
    const log = attempts[attempts.length - 1]!.log;
    const why = infra ? `infrastructure failure, not a harness error: vitest could not start its worker (machine overloaded?) in ${attempts.length} attempt(s)\n${tail(output, 12)}`
      : r.timedOut ? 'timed out (process tree killed)'
      : r.spawnError ? `vitest did not start: ${r.spawnError}`
      : files === null ? `harness error: vitest wrote no report (exit code ${r.code})\n${tail(output, 40)}`
      : `harness error: vitest exit code ${r.code} with no failed test: an unhandled error or rejection escaped a test (see captureUnhandled in docs/authoring.md)\n${tail(output, 40)}`;
    const extra = [existsSync(json) ? `json: ${rel(root, json)}` : '', phase.sabotage ? `log: ${log}` : ''].filter(Boolean);
    failVitest(phase.items[0]!, phase, [why, ...extra].join('\n'), attempts, sabotageParts);
  };
  const finishSabotage = (it: Item, parts: { ok: boolean; detail: string; attempts: Attempt[] }[] | undefined) => {
    if (!parts || parts.length === 0) return;
    const bad = parts.find((p) => !p.ok);
    it.checks.push(withAttempts({ name: 'sabotage', ok: !bad, detail: bad ? bad.detail : parts[0]!.detail }, [...new Set(parts.flatMap((p) => p.attempts))]));
  };
  const vitestJob = async (env: 'node' | 'jsdom', batch: Item[]) => {
    const sabotageParts = new Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>();
    const phases: Phase[] = [
      { target: 'original', sabotage: false, expect: 'pass', items: batch.filter((it) => it.kind !== 'bug') },
      { target: 'original', sabotage: false, expect: 'fail', items: batch.filter((it) => it.kind === 'bug') },
      { target: 'improved', sabotage: false, expect: 'pass', items: batch.filter((it) => it.kind !== 'clean') },
      { target: 'original', sabotage: true, expect: 'fail', items: batch },
      { target: 'improved', sabotage: true, expect: 'fail', items: batch.filter((it) => sabotageTargets(it).includes('improved')) },
    ];
    for (const phase of phases) await runPhase(env, phase, sabotageParts);
    for (const it of batch) {
      if (!deferred.some((d) => d.phase.items[0] === it && d.phase.sabotage)) finishSabotage(it, sabotageParts.get(it));
      else pendingSabotage.set(it, sabotageParts.get(it) ?? []);
    }
  };
  const pendingSabotage = new Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>();

  // ---- node --check for JavaScript snippets (tsc never sees .mjs) ----
  const nodeCheckJob = async (it: Item) => {
    const files = [it.ex.original, ...(it.ex.improved ? [it.ex.improved] : [])];
    const errors: string[] = [];
    const attempts: Attempt[] = [];
    for (const f of files) {
      const r = await attempt(`${it.id}-node-check-${basename(f)}`, process.execPath, ['--check', f], { cwd: it.ex.dir, timeoutMs }, attempts);
      time('node --check', r.ms);
      if (r.code !== 0) errors.push(`${basename(f)}: ${clip(tail(r.stderr || r.stdout, 6), 600)}`);
    }
    it.checks.push(withAttempts({ name: 'node-check', ok: errors.length === 0, detail: errors.length ? `does not parse\n${errors.join('\n')}` : `parses (${files.map((f) => basename(f)).join(', ')})` }, attempts));
  };

  // ---- tsc: one project run over every selected TS / Node / React harness ----
  const tscJob = async (tsItems: Item[]) => {
    const checked: Item[] = [];
    for (const it of tsItems) {
      if (it.config.tsc === false) it.checks.push({ name: 'tsc', ok: true, skipped: true, detail: `skipped: override tsc=false (${it.config.note ?? 'no note'})` });
      else if (!listFiles(it.ex.dir, false).some((f) => /\.tsx?$/.test(f))) it.checks.push({ name: 'tsc', ok: true, skipped: true, detail: 'skipped: the harness has no TypeScript file' });
      else checked.push(it);
    }
    const describe = (it: Item) => (it.ex.ext === 'mjs' ? 'clean (test and stub files only; the .mjs snippet is covered by node-check, not by tsc)' : 'clean');
    // tsc reports semantic errors only when the whole project parses. So: run, hand syntax errors to
    // their harnesses, and run again without those harnesses until a pass gets to type-check.
    let remaining = checked;
    for (let pass = 1; remaining.length > 0; pass++) {
      const libDir = join(root, 'verify', '_lib');
      const include = listFiles(libDir, false).filter((f) => /\.tsx?$/.test(f)).map((f) => `${posix(libDir)}/${f}`);
      for (const it of remaining) {
        for (const f of listFiles(it.ex.dir, false)) if (/\.tsx?$/.test(f)) include.push(`${posix(it.ex.dir)}/${f}`);
      }
      const hash = createHash('sha1').update(include.join('\n')).digest('hex').slice(0, 12);
      const project = join(cache, `tsconfig.${hash}.${tag}.json`);
      writeFileSync(project, JSON.stringify({
        extends: posix(sharedFile(root, 'verify/tsconfig.json')),
        compilerOptions: { noEmit: true, incremental: true, tsBuildInfoFile: posix(join(cache, `tsc.${hash}.tsbuildinfo`)) },
        include: [],
        files: include,
      }, null, 2));
      const attempts: Attempt[] = [];
      const r = await attempt(`tsc-${tag}-pass${pass}`, process.execPath, [join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', project, '--pretty', 'false'], {
        cwd: root, timeoutMs: Math.max(900_000, timeoutMs),
      }, attempts, false);
      rmSync(project, { force: true });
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
        const abs = norm(file);
        const owner = remaining.find((it) => abs.startsWith(`${norm(it.ex.dir)}/`));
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
        it.checks.push({ name: 'tsc', ok: mine.length === 0, detail: mine.length === 0 ? describe(it) : `${mine.length} type error(s)\n${mine.slice(0, 8).join('\n')}` });
      };
      if (syntaxOwners.size > 0 && !unownedSyntax && pass < 4) {
        for (const it of syntaxOwners) report(it);
        remaining = remaining.filter((it) => !syntaxOwners.has(it));
        continue;
      }
      if (syntaxOwners.size > 0 || unownedSyntax) {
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
  const pyItems = items.filter((it) => it.lang === 'python');
  if (tsItems.length) jobs.push(() => tscJob(tsItems));
  if (pyItems.length) jobs.push(() => ruffJob(pyItems));

  const mypyWork: { it: Item; files: string[] }[] = [];
  for (const it of pyItems) {
    if (it.config.mypy === false) {
      it.checks.push({ name: 'mypy', ok: true, skipped: true, detail: `skipped: override mypy=false (${it.config.note ?? 'no note'})` });
      continue;
    }
    const files: string[] = [];
    if (it.config.mypy === true || looksTyped(readFileSync(it.ex.original, 'utf8'))) files.push('original.py');
    if (it.ex.improved && (it.config.mypy === true || looksTyped(readFileSync(it.ex.improved, 'utf8')))) files.push('improved.py');
    if (files.length === 0) it.checks.push({ name: 'mypy', ok: true, skipped: true, detail: 'skipped: neither file has a `->` return annotation' });
    else mypyWork.push({ it, files });
  }
  const mypyChunk = Math.max(1, Math.ceil(mypyWork.length / Math.max(1, Math.min(concurrency, Math.ceil(mypyWork.length / 20)))));
  for (let i = 0; i < mypyWork.length; i += mypyChunk) {
    const chunk = mypyWork.slice(i, i + mypyChunk);
    jobs.push((slot) => mypyJob(chunk, slot));
  }
  for (const it of pyItems) jobs.push(() => pythonJob(it));

  for (const env of ['node', 'jsdom'] as const) {
    const group: Item[] = [];
    for (const it of tsItems) {
      if ((it.lang === 'react' ? 'jsdom' : 'node') !== env) continue;
      if (it.config.testless === true && it.lang === 'react') {
        for (const t of targetsOf(it)) it.checks.push({ name: `vitest:${t}`, ok: true, skipped: true, detail: `skipped: override testless (${it.config.note ?? 'no note'})` });
        it.checks.push({ name: 'sabotage', ok: true, skipped: true, detail: 'skipped: override testless' });
        continue;
      }
      group.push(it);
    }
    for (let i = 0; i < group.length; i += batchSize) {
      const batch = group.slice(i, i + batchSize);
      jobs.push(() => vitestJob(env, batch));
    }
  }
  for (const it of tsItems) if (it.ex.ext === 'mjs') jobs.push(() => nodeCheckJob(it));

  await pool(jobs, concurrency, (job, slot) => job(slot));

  // Runs that died of infrastructure trouble or a timeout: once more, one at a time, pool drained.
  for (const d of deferred.splice(0)) {
    const parts = new Map<Item, { ok: boolean; detail: string; attempts: Attempt[] }[]>();
    await new Promise((r) => setTimeout(r, 2000));
    await runPhase(d.env, d.phase, parts, d.attempts, true);
    const it = d.phase.items[0]!;
    if (d.phase.sabotage) pendingSabotage.set(it, [...(pendingSabotage.get(it) ?? []), ...(parts.get(it) ?? [])]);
  }
  for (const [it, parts] of pendingSabotage) finishSabotage(it, parts);
  rmSync(scratchCwd, { recursive: true, force: true });

  // ---- per-harness wrap-up: strength, leftovers ----
  for (const it of items) {
    if (it.config.testless === true && it.lang === 'react') {
      it.checks.push({ name: 'strength', ok: true, skipped: true, detail: 'skipped: override testless' });
    } else if (it.kind === 'bug') {
      // "at least 2 tests, at least one passing on the original" is enforced inside the original run.
      it.checks.push({ name: 'strength', ok: true, skipped: true, detail: 'checked by the original run (2+ tests, 1+ passing on the original)' });
    } else {
      const sites = countAssertionSites(it.ex.dir, it.lang);
      const executed = it.original?.passed ?? 0;
      const n = Math.max(sites, executed);
      it.checks.push({ name: 'strength', ok: n >= 3, detail: n >= 3 ? `${sites} assertion site(s), ${executed} test case(s) passed` : `harness too weak: ${sites} assertion site(s) and ${executed} passing test case(s); a ${it.kind} harness needs at least 3 assertions` });
    }
    const left = listFiles(it.ex.dir, false).filter((f) => !it.filesBefore.includes(f));
    if (left.length) {
      it.checks.push({ name: 'leftovers', ok: false, detail: `the tests left files behind in the harness directory: ${left.slice(0, 5).join(', ')}. Write to a temp directory and clean up.` });
    }
  }

  // ---- report ----
  const order = ['extract', 'harness', 'pytest:original', 'pytest:improved', 'vitest:original', 'vitest:improved', 'sabotage', 'strength', 'leftovers', 'ruff', 'mypy', 'tsc', 'node-check'];
  for (const r of results) {
    if (r.cached) continue;
    r.checks.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    // A harness passes when every check passes AND at least one check actually ran something.
    const executed = r.checks.filter((c) => c.ok && !c.skipped && c.name !== 'harness' && c.name !== 'strength');
    r.ok = r.checks.every((c) => c.ok) && executed.length > 0;
    if (r.checks.every((c) => c.ok) && executed.length === 0) {
      r.checks.push({ name: 'nothing-ran', ok: false, detail: 'no check was executed for this harness (everything skipped or overridden); a harness with zero executed checks fails' });
    }
  }
  results.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // Refresh the cache: passing harnesses are remembered, failing ones forgotten. Re-read first so a
  // concurrent run's entries survive; write through a temp file so readers never see half a file.
  if (globalErrors.length === 0) {
    const latest = readVerifyCache(root);
    for (const r of results) {
      if (r.cached) continue;
      const hash = hashes.get(r.id);
      if (r.ok && hash) latest.entries[r.id] = { hash, result: { id: r.id, kind: r.kind, lang: r.lang, checks: r.checks, ok: true, ...(r.overrides ? { overrides: r.overrides } : {}) } as CachedResult };
      else delete latest.entries[r.id];
    }
    mkdirSync(cacheDir(root), { recursive: true });
    const file = verifyCacheFile(root);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(latest));
    try { renameSync(tmp, file); } catch { rmSync(tmp, { force: true }); }
  }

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
    overrides: results.filter((r) => r.overrides?.length).map((r) => ({ id: r.id, overrides: r.overrides! })),
    flaky: results.filter((r) => r.checks.some((c) => c.flaky)).map((r) => r.id),
    timings: Object.fromEntries([...timings].map(([k, v]) => [k, { runs: v.length, avgMs: Math.round(v.reduce((a, b) => a + b, 0) / v.length), maxMs: Math.max(...v) }])),
    results,
  };
  // Only an unfiltered run owns verify-report.json; a writer's --only run gets its own file.
  const filter = opts.changed ? 'changed' : opts.only;
  const name = filter ? `verify-report.${filter.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 80)}.json` : 'verify-report.json';
  writeFileSync(join(cacheDir(root), name), JSON.stringify(report, null, 2) + '\n');
  return report;
}

export function formatReport(report: VerifyReport, quiet = false): string {
  const out: string[] = [];
  // On a bug's original run, "ok" means the tests failed as the contract requires.
  const mark = (r: HarnessResult, c: Check) => {
    const state = c.skipped ? 'skip' : !c.ok ? 'FAIL' : c.flaky ? 'ok (flaky: passed on a retry)' : r.kind === 'bug' && /:original$/.test(c.name) ? 'ok (failed as required)' : 'ok';
    return `${c.name} ${state}`;
  };
  const width = Math.max(10, ...report.results.map((r) => r.id.length));
  for (const r of report.results) {
    if (quiet && r.ok && !r.checks.some((c) => c.flaky)) continue;
    out.push(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.id.padEnd(width)}  ${(r.kind ?? '?').padEnd(5)}  ${r.cached ? '(cached) ' : ''}${r.checks.map((c) => mark(r, c)).join(' | ')}`);
  }
  const failures = report.results.filter((r) => !r.ok);
  if (failures.length) {
    out.push('', 'Failures:');
    for (const r of failures) {
      for (const c of r.checks.filter((x) => !x.ok)) {
        out.push(`  ${r.id}  ${c.name}${c.attempts?.some((a) => a.retry) ? `  (${c.attempts.length} attempts)` : ''}`);
        for (const line of c.detail.split('\n')) out.push(`      ${line}`);
      }
      if (r.checks.length === 0) out.push(`  ${r.id}  no checks ran`);
    }
  }
  if (report.globalErrors.length) {
    out.push('', 'Global errors:');
    for (const e of report.globalErrors) out.push(`  ${e.split('\n').join('\n  ')}`);
  }
  if (report.flaky.length) out.push('', `flaky (passed only on a retry; logs under .cache/verify/logs/): ${report.flaky.join(', ')}`);
  if (report.overrides.length) out.push('', `${report.overrides.length} harness(es) run with overrides: ${report.overrides.map((o) => `${o.id} (${o.overrides.join(', ')})`).join(', ')}`);
  const t = Object.entries(report.timings).map(([k, v]) => `${k}: avg ${(v.avgMs / 1000).toFixed(1)}s, max ${(v.maxMs / 1000).toFixed(1)}s, ${v.runs} run${v.runs === 1 ? '' : 's'}`);
  if (t.length) out.push('', `timings  ${t.join('  |  ')}`);
  out.push(`verify: ${report.passed}/${report.selected} harnesses passed, ${report.failed} failed${report.cached ? ` (${report.cached} unchanged, FROM CACHE: use --no-cache at checkpoints)` : ''}${report.globalErrors.length ? `, ${report.globalErrors.length} global error(s)` : ''} in ${(report.durationMs / 1000).toFixed(1)}s`);
  if (report.selected === 0) out.push('verify: no snippets matched');
  return out.join('\n');
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root', 'concurrency', 'jobs', 'timeout', 'batch']);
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
    concurrency: num('jobs') ?? num('concurrency'),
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
