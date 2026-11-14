// Everything about a harness directory that validate and verify share: harness.json and the
// orchestrator-owned allowlists, static lints of harness files, and the content hash behind the
// verify cache.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { Kind, Lang } from '../../src/types.ts';
import { REPO_ROOT, cacheDir, harnessDir, posix } from './paths.ts';
import { type Tok, tokenize } from './tokenize.ts';

// ---- harness.json + plan/harness-overrides.yaml ---------------------------------------------------

export interface HarnessConfig {
  mypy?: boolean;
  tsc?: boolean;
  testless?: boolean;
  note?: string;
}
export const OVERRIDE_KEYS = ['mypy', 'tsc', 'testless'] as const;

export function loadHarnessConfig(root: string, lang: string, id: string): { config: HarnessConfig; error: string | null; exists: boolean } {
  const file = join(harnessDir(root, lang, id), 'harness.json');
  if (!existsSync(file)) return { config: {}, error: null, exists: false };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { config: {}, error: 'harness.json must be a JSON object', exists: true };
    return { config: parsed as HarnessConfig, error: null, exists: true };
  } catch (e) {
    return { config: {}, error: `harness.json is not valid JSON: ${(e as Error).message}`, exists: true };
  }
}

function loadIdMap(file: string): Map<string, unknown> {
  if (!existsSync(file)) return new Map();
  const doc = parseYaml(readFileSync(file, 'utf8').replace(/^﻿/, '')) as unknown;
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return new Map();
  const body = (doc as Record<string, unknown>).overrides ?? (doc as Record<string, unknown>).waivers ?? doc;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return new Map();
  return new Map(Object.entries(body as Record<string, unknown>));
}

/**
 * plan/harness-overrides.yaml (orchestrator-owned): `<id>: { tsc: false, reason: "..." }`.
 * A harness.json override is honoured only when this file grants the same key and value.
 */
export function loadOverrideAllowlist(root: string): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const [id, v] of loadIdMap(join(root, 'plan', 'harness-overrides.yaml'))) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out.set(id, v as Record<string, unknown>);
  }
  return out;
}

/**
 * plan/lint-waivers.yaml (orchestrator-owned): `<id>: ["tell/identifier:bug", "tell/comment"]`.
 * An entry is a rule id, optionally followed by `:` and a substring of the message.
 */
export function loadLintWaivers(root: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [id, v] of loadIdMap(join(root, 'plan', 'lint-waivers.yaml'))) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
    out.set(id, list.filter((x): x is string => typeof x === 'string'));
  }
  return out;
}

export function isWaived(waivers: string[] | undefined, rule: string, message: string): boolean {
  if (!waivers) return false;
  return waivers.some((w) => {
    const i = w.indexOf(':');
    const wRule = i === -1 ? w : w.slice(0, i);
    const needle = i === -1 ? '' : w.slice(i + 1);
    return wRule === rule && (needle === '' || message.toLowerCase().includes(needle.toLowerCase()));
  });
}

/** Overrides active for a harness, e.g. ["tsc=false"]. */
export function activeOverrides(config: HarnessConfig): string[] {
  return OVERRIDE_KEYS.filter((k) => typeof config[k] === 'boolean').map((k) => `${k}=${String(config[k])}`);
}

// ---- files ----------------------------------------------------------------------------------------

// `original/` and `improved/` hold the generated per-file copies of multi-file snippets.
const SKIP_DIRS = new Set(['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'node_modules', 'original', 'improved']);
export const GENERATED_RE = /^(original|improved|base)\.(py|ts|tsx|mjs)$/;

/** Files under `dir`, recursively, as sorted posix paths relative to it. */
export function listFiles(dir: string, skipGenerated = true): string[] {
  const out: string[] = [];
  const walk = (d: string, prefix: string) => {
    for (const name of readdirSync(d).sort()) {
      if (SKIP_DIRS.has(name)) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full, `${prefix}${name}/`);
      else if (!(skipGenerated && prefix === '' && GENERATED_RE.test(name)) && !name.endsWith('.pyc')) out.push(`${prefix}${name}`);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out;
}

export const isPyTest = (f: string) => /(^|\/)test_[^/]*\.py$/.test(f) || /(^|\/)conftest\.py$/.test(f);
export const isJsTest = (f: string) => /\.test\.(ts|tsx)$/.test(f);

// ---- static lints -----------------------------------------------------------------------------------

export interface HarnessIssue {
  rule: string;
  message: string;
}

const codeText = (toks: Tok[]) => toks.filter((t) => t.type !== 'comment').map((t) => t.text).join(' ');

/** Lints that apply to any source text that ends up in a harness (harness files and snippet code). */
export function lintSource(label: string, text: string, family: 'python' | 'js'): HarnessIssue[] {
  const out: HarnessIssue[] = [];
  const toks = tokenize(text, family);
  const code = codeText(toks);
  if (family === 'js') {
    if (/\bdeclare\s+(global|module|namespace)\b/.test(code) || /^\s*\/\/\/\s*<reference/m.test(text)) {
      out.push({ rule: 'harness/ambient', message: `${label}: global declarations (\`declare global\`, \`declare module\`, \`declare namespace\`, \`/// <reference\`) are not allowed; they leak into every other harness in the tsc project` });
    }
    const port = /\.\s*listen\s*\(\s*([1-9]\d*)\s*[,)]/.exec(code);
    if (port) out.push({ rule: 'harness/fixed-port', message: `${label}: listens on fixed port ${port[1]}; listen on port 0 (or use inject()) so parallel harnesses cannot collide` });
    const url = toks.find((t) => t.type === 'string' && /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):[1-9]\d{1,4}\b/.test(t.text));
    if (url && !port) out.push({ rule: 'harness/fixed-port', message: `${label}: uses a fixed port (${/:([1-9]\d{1,4})\b/.exec(url.text)?.[1]}); listen on port 0 and read the port back from server.address()` });
  } else {
    const url = toks.find((t) => t.type === 'string' && /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):[1-9]\d{1,4}\b/.test(t.text));
    if (url) out.push({ rule: 'harness/fixed-port', message: `${label}: uses a fixed port (${/:([1-9]\d{1,4})\b/.exec(url.text)?.[1]}); bind port 0 and read the port back` });
    const port = /\b(?:bind|listen|serve|run|HTTPServer|TCPServer|create_server|start_server)\b[^\n]*?[,=(]\s*([1-9]\d{3,4})\s*\)/.exec(code);
    if (port) out.push({ rule: 'harness/fixed-port', message: `${label}: binds fixed port ${port[1]}; bind port 0 so parallel harnesses cannot collide` });
  }
  return out;
}

/** Number of assertion sites in the harness's test files (assert / pytest.raises / expect(...)). */
export function countAssertionSites(dir: string, lang: Lang): number {
  let n = 0;
  for (const f of listFiles(dir)) {
    if (lang === 'python' ? !isPyTest(f) : !isJsTest(f)) continue;
    const toks = tokenize(readFileSync(join(dir, f), 'utf8'), lang === 'python' ? 'python' : 'js');
    toks.forEach((t, i) => {
      if (t.type !== 'ident') return;
      if (lang === 'python') {
        if (t.text === 'assert' || (t.text === 'raises' && toks[i + 1]?.text === '(') || /^assert[A-Z_]/.test(t.text)) n++;
      } else if (t.text === 'expect' && toks[i + 1]?.text === '(') n++;
    });
  }
  return n;
}

/**
 * Static rules for a harness directory. `allow` is the orchestrator's allowlist entry for this id.
 * Used by validate (as errors) and by verify (as the failing `harness` check).
 */
export function lintHarness(opts: {
  root: string; lang: Lang; kind: Kind | null; id: string; allow: Record<string, unknown> | undefined;
}): HarnessIssue[] {
  const { root, lang, kind, id, allow } = opts;
  const out: HarnessIssue[] = [];
  const dir = harnessDir(root, lang, id);
  const where = `verify/${lang}/${id}`;
  if (!existsSync(dir)) return [{ rule: 'harness/dir', message: `Harness directory ${where}/ does not exist` }];

  // harness.json
  const { config, error, exists } = loadHarnessConfig(root, lang, id);
  if (error) out.push({ rule: 'harness/json', message: `${where}/harness.json: ${error}` });
  if (exists && !error) {
    for (const key of Object.keys(config)) {
      if (!['mypy', 'tsc', 'testless', 'note'].includes(key)) out.push({ rule: 'harness/json', message: `${where}/harness.json: unknown key \`${key}\`` });
    }
    for (const key of OVERRIDE_KEYS) {
      if (key in config && typeof config[key] !== 'boolean') out.push({ rule: 'harness/json', message: `${where}/harness.json: \`${key}\` must be true or false` });
    }
    const overrides = OVERRIDE_KEYS.filter((k) => k in config);
    if (overrides.length && (typeof config.note !== 'string' || config.note.trim().split(/\s+/).length < 4)) {
      out.push({ rule: 'harness/json', message: `${where}/harness.json: overriding ${overrides.join(', ')} needs a \`note\` that explains why (a sentence, not a word)` });
    }
    if (config.testless === true && lang !== 'react') out.push({ rule: 'harness/json', message: `${where}/harness.json: \`testless\` is only allowed for react snippets` });
    if ('mypy' in config && lang !== 'python') out.push({ rule: 'harness/json', message: `${where}/harness.json: \`mypy\` only applies to python snippets` });
    if ('tsc' in config && lang === 'python') out.push({ rule: 'harness/json', message: `${where}/harness.json: \`tsc\` does not apply to python snippets` });
    if (config.testless === true && config.tsc === false) {
      out.push({ rule: 'harness/json', message: `${where}/harness.json: \`testless: true\` and \`tsc: false\` together would leave nothing checked; they are mutually exclusive` });
    }
    for (const key of overrides) {
      if (typeof config[key] !== 'boolean') continue;
      if (!allow || allow[key] !== config[key]) {
        out.push({ rule: 'harness/override-not-allowed', message: `${where}/harness.json: override \`${key}: ${String(config[key])}\` is not granted in plan/harness-overrides.yaml (ask the orchestrator; writers cannot switch checks off themselves)` });
      }
    }
  }

  // files
  const files = listFiles(dir);
  const testless = config.testless === true && lang === 'react';
  const hasTest = files.some((f) => (lang === 'python' ? /^test_[^/]*\.py$/.test(f) : /^[^/]*\.test\.(ts|tsx)$/.test(f)));
  if (!hasTest && !testless) {
    out.push({ rule: 'harness/test-file', message: lang === 'python'
      ? `${where}/ has no test_snippet.py`
      : `${where}/ has no snippet.test.ts(x)${lang === 'react' ? ' (testless needs an entry in plan/harness-overrides.yaml)' : ''}` });
  }
  if (hasTest && testless) out.push({ rule: 'harness/json', message: `${where}/harness.json: \`testless\` is true but a test file exists` });

  const libDir = posix(resolve(root, 'verify', '_lib')).toLowerCase();
  const dirPosix = posix(resolve(dir)).toLowerCase();
  for (const f of files) {
    const isPy = f.endsWith('.py');
    const isJs = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/.test(f);
    if (!isPy && !isJs) continue;
    const label = `${where}/${f}`;
    const text = readFileSync(join(dir, f), 'utf8');
    const toks = tokenize(text, isPy ? 'python' : 'js');
    const code = codeText(toks);
    out.push(...lintSource(label, text, isPy ? 'python' : 'js'));

    if (kind === 'bug' && toks.some((t) => (t.type === 'ident' && (t.text === 'TARGET' || t.text === 'CRG_TARGET')) || (t.type === 'string' && t.text.includes('CRG_TARGET')))) {
      out.push({ rule: 'harness/target-branch', message: `${label}: a bug harness must not read TARGET / CRG_TARGET; the same assertions must fail on the original and pass on the fix` });
    }
    if (toks.some((t) => t.type !== 'comment' && /SABOTAGE/.test(t.text))) {
      out.push({ rule: 'harness/sabotage-aware', message: `${label}: harness files must not read CRG_SABOTAGE` });
    }
    const skip = isPy
      ? /\bpytest\s*\.\s*(?:mark\s*\.\s*)?(skip|skipif|xfail)\b|\bpytest\s*\.\s*importorskip\b|\bunittest\s*\.\s*(skip\w*|expectedFailure)\b/.exec(code)
      : /\b(?:it|test|describe|suite)\s*\.\s*(skip|todo|only|skipIf|runIf|fails)\b|\b(xit|xtest|xdescribe)\s*\(/.exec(code);
    if (skip) out.push({ rule: 'harness/skip', message: `${label}: \`${skip[0].replace(/\s+/g, '')}\` is not allowed; skipped, todo, only and expected-failure tests count as failures` });

    // Nothing may be pulled in from outside the harness directory except the shared ../../_lib.
    const fileDir = dirname(join(dir, f));
    for (let i = 0; !isPy && i < toks.length; i++) {
      const t = toks[i]!;
      if (t.type !== 'string') continue;
      // Only module specifiers: `from '..'`, `import('..')`, `require('..')`, `vi.mock('..')`.
      const prev = toks[i - 1]?.text;
      const callee = toks[i - 2]?.text ?? '';
      const isSpecifier = prev === 'from' || prev === 'import'
        || (prev === '(' && /^(import|require|mock|doMock|unmock|doUnmock|importActual|importMock)$/.test(callee));
      if (!isSpecifier) continue;
      const m = /^["'`](\.\.[\\/][^"'`]*)/.exec(t.text);
      if (!m) continue;
      const target = posix(resolve(fileDir, m[1]!)).toLowerCase();
      const inside = target === dirPosix || target.startsWith(`${dirPosix}/`);
      const inLib = (target === libDir || target.startsWith(`${libDir}/`));
      if (!inside && !inLib) {
        out.push({ rule: 'harness/outside-import', message: `${label}: \`${m[1]}\` points outside the harness directory; only ../../_lib may be imported from outside (copy shared fixtures into the harness)` });
      }
    }
    if (isPy && /\bsys\s*\.\s*path\b|\.\s*parent\s*\.\s*parent\b|\bos\s*\.\s*pardir\b|\bparents\s*\[/.test(code)) {
      out.push({ rule: 'harness/outside-import', message: `${label}: do not reach outside the harness directory (sys.path / parent.parent); stubs live inside the harness` });
    }
  }
  return out;
}

// ---- content hash + verify cache -------------------------------------------------------------------

const PY_SHARED = ['verify/python/crg.py', 'verify/python/conftest.py', 'verify/python/pytest.ini', 'verify/python/ruff.toml', 'verify/python/mypy.ini'];
const TS_SHARED = ['verify/tsconfig.json', 'package-lock.json'];
/** Runner sources: a change to any of them invalidates every cached result. */
const RUNNER_SOURCES = [
  'scripts/verify.ts', 'scripts/extract.ts', 'scripts/vitest.verify.config.ts', 'scripts/py/mypy_batch.py',
  'scripts/lib/harness.ts', 'scripts/lib/load.ts', 'scripts/lib/parse.ts', 'scripts/lib/proc.ts', 'scripts/lib/tokenize.ts',
  'scripts/lib/catalog.ts', 'scripts/lib/paths.ts',
];

export function sharedFile(root: string, relPath: string): string {
  const local = join(root, relPath);
  return existsSync(local) ? local : join(REPO_ROOT, relPath);
}

let toolDigestMemo: string | null = null;
/** Node version, the runner's own sources, and the installed Python tool versions (dist-info names). */
export function toolDigest(): string {
  if (toolDigestMemo !== null) return toolDigestMemo;
  const h = createHash('sha256');
  h.update(process.version);
  for (const f of RUNNER_SOURCES) {
    const file = join(REPO_ROOT, f);
    h.update(`\0${f}\0`);
    if (existsSync(file)) h.update(readFileSync(file));
  }
  for (const cfg of ['.venv/pyvenv.cfg']) {
    const file = join(REPO_ROOT, cfg);
    if (existsSync(file)) h.update(readFileSync(file));
  }
  for (const site of ['.venv/Lib/site-packages', '.venv/lib']) {
    const dir = join(REPO_ROOT, site);
    if (!existsSync(dir)) continue;
    h.update(readdirSync(dir).filter((n) => n.endsWith('.dist-info') || /^python\d/.test(n)).sort().join('\n'));
  }
  toolDigestMemo = h.digest('hex');
  return toolDigestMemo;
}

function sharedDigest(root: string, lang: Lang, memo: Map<string, string>): string {
  const key = lang === 'python' ? 'python' : 'ts';
  let digest = memo.get(key);
  if (digest === undefined) {
    const h = createHash('sha256');
    h.update(toolDigest());
    const add = (label: string, file: string) => { h.update(`\0${label}\0`); if (existsSync(file)) h.update(readFileSync(file)); };
    for (const f of ['plan/harness-overrides.yaml']) add(f, join(root, f));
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

/**
 * Hash of everything a harness result depends on: the snippet .md, every file in the harness
 * directory (generated files and tool caches excluded), the shared loaders/configs, the runner's
 * own sources and the tool versions. Harness files may not import from anywhere else (lintHarness).
 */
export function harnessHash(root: string, lang: Lang, mdFile: string, dir: string, memo = new Map<string, string>()): string {
  const h = createHash('sha256');
  h.update(`${lang}\0${sharedDigest(root, lang, memo)}\0`);
  h.update(readFileSync(mdFile, 'utf8').replace(/\r\n/g, '\n'));
  for (const f of listFiles(dir)) {
    h.update(`\0${f}\0`);
    h.update(readFileSync(join(dir, f)));
  }
  return h.digest('hex');
}

export interface CachedResult { id: string; kind: Kind | null; lang: Lang | null; ok: boolean; checks: unknown[]; overrides?: string[] }
export interface CacheFile { version: number; entries: Record<string, { hash: string; result: CachedResult }> }
export const CACHE_VERSION = 2;
export const verifyCacheFile = (root: string) => join(cacheDir(root), 'verify-cache.json');

export function readVerifyCache(root: string): CacheFile {
  try {
    const parsed = JSON.parse(readFileSync(verifyCacheFile(root), 'utf8')) as CacheFile;
    if (parsed.version === CACHE_VERSION && parsed.entries && typeof parsed.entries === 'object') return parsed;
  } catch { /* missing or unreadable: start empty */ }
  return { version: CACHE_VERSION, entries: {} };
}
