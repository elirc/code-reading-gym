// Formatter stability: every code block (original and improved) must already be in the shape its
// formatter produces, so formatting noise never becomes a tell and diffs stay minimal.
//   ts / tsx / js : prettier@3 --single-quote --print-width 100
//   python        : ruff format --line-length 100
// Results are memoised by content hash in .cache/format-cache.json (in the repository, whatever
// the content root), so an unchanged block costs nothing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FENCE_EXT } from './catalog.ts';
import { REPO_ROOT, posix, pythonExe } from './paths.ts';

export interface FormatBlock {
  /** Caller's handle for the result. */
  key: string;
  fenceLang: string;
  source: string;
}

export const PRETTIER_COMMAND = 'npx prettier --single-quote --print-width 100';
export const RUFF_FORMAT_COMMAND = 'ruff format --line-length 100';

const CACHE_FILE = join(REPO_ROOT, '.cache', 'format-cache.json');
let memo: Map<string, string | null> | null = null;
let toolKey: string | null = null;

function versions(): string {
  if (toolKey !== null) return toolKey;
  let prettier = '?';
  try { prettier = (JSON.parse(readFileSync(join(REPO_ROOT, 'node_modules', 'prettier', 'package.json'), 'utf8')) as { version: string }).version; } catch { /* reported when it runs */ }
  let ruff = '?';
  const site = join(REPO_ROOT, '.venv', 'Lib', 'site-packages');
  if (existsSync(site)) ruff = readdirSync(site).find((n) => /^ruff-.*\.dist-info$/.test(n)) ?? '?';
  toolKey = `prettier ${prettier} | ${ruff} | v2`;
  return toolKey;
}

function load(): Map<string, string | null> {
  if (memo) return memo;
  memo = new Map();
  try {
    const parsed = JSON.parse(readFileSync(CACHE_FILE, 'utf8')) as { tools: string; entries: Record<string, string | null> };
    if (parsed.tools === versions()) memo = new Map(Object.entries(parsed.entries));
  } catch { /* no cache yet */ }
  return memo;
}

function save(): void {
  if (!memo) return;
  mkdirSync(join(REPO_ROOT, '.cache'), { recursive: true });
  const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ tools: versions(), entries: Object.fromEntries(memo) }));
  try { renameSync(tmp, CACHE_FILE); } catch { rmSync(tmp, { force: true }); }
}

/** First line where two texts differ, as a short human-readable hint. */
function firstDifference(actual: string, expected: string): string {
  const a = actual.split('\n');
  const e = expected.split('\n');
  for (let i = 0; i < Math.max(a.length, e.length); i++) {
    if (a[i] !== e[i]) return `first difference at code line ${i + 1}: have \`${(a[i] ?? '(end of block)').trim().slice(0, 90)}\`, formatter gives \`${(e[i] ?? '(end of block)').trim().slice(0, 90)}\``;
  }
  return 'formatter output differs';
}

function runPrettier(blocks: FormatBlock[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const jobs = blocks.map((b) => ({ key: b.key, source: `${b.source}\n`, filepath: `block.${FENCE_EXT[b.fenceLang] ?? 'ts'}` }));
  const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'lib', 'prettier-worker.mjs')], {
    input: JSON.stringify(jobs), encoding: 'utf8', cwd: REPO_ROOT, windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 600_000,
  });
  let results: { key: string; formatted?: string; error?: string }[] = [];
  try {
    results = JSON.parse(r.stdout) as typeof results;
  } catch {
    throw new Error(`prettier did not run (is prettier@3 installed?): ${(r.stderr || r.error?.message || '').split('\n')[0]}`);
  }
  for (const b of blocks) {
    const res = results.find((x) => x.key === b.key);
    if (!res) out.set(b.key, 'prettier returned no result');
    else if (res.error !== undefined) out.set(b.key, `prettier cannot parse the block: ${res.error}`);
    else if (res.formatted === `${b.source}\n`) out.set(b.key, null);
    else out.set(b.key, `not stable under \`${PRETTIER_COMMAND}\`; ${firstDifference(`${b.source}\n`, res.formatted ?? '')}`);
  }
  return out;
}

function runRuffFormat(blocks: FormatBlock[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const dir = join(REPO_ROOT, '.cache', 'fmt', `${process.pid}-${Date.now().toString(36)}`);
  mkdirSync(dir, { recursive: true });
  try {
    blocks.forEach((b, i) => writeFileSync(join(dir, `b${i}.py`), `${b.source}\n`));
    const r = spawnSync(pythonExe(), ['-m', 'ruff', 'format', '--isolated', '--no-cache', '--line-length', '100', '--target-version', 'py311', '--diff', dir], {
      encoding: 'utf8', cwd: dir, windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 600_000,
    });
    if (r.error || r.status === null || r.status > 2) throw new Error(`ruff format did not run: ${(r.stderr || r.error?.message || '').split('\n')[0]}`);
    const text = `${r.stdout}\n${r.stderr}`.replace(/\r/g, '');
    blocks.forEach((b, i) => {
      const name = `b${i}.py`;
      const failedParse = new RegExp(`Failed to (?:parse|format) [^\\n]*\\b${name}\\b[^\\n]*`).exec(text);
      if (failedParse) { out.set(b.key, `ruff cannot parse the block: ${failedParse[0].replace(posix(dir), '').replace(dir, '').slice(0, 200)}`); return; }
      const at = text.indexOf(`+++ ${name}`) !== -1 ? text.indexOf(`+++ ${name}`) : text.search(new RegExp(`^\\+\\+\\+ .*\\b${name}\\b`, 'm'));
      if (at === -1) { out.set(b.key, null); return; }
      const hunk = text.slice(at).split('\n').slice(1, 14).filter((l) => /^[-+@]/.test(l) && !/^(---|\+\+\+)/.test(l)).slice(0, 8).join(' | ');
      out.set(b.key, `not stable under \`${RUFF_FORMAT_COMMAND}\`; diff: ${hunk.slice(0, 400)}`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

/** null = already formatted; otherwise a message that says what the formatter would change. */
export function checkFormat(blocks: FormatBlock[]): Map<string, string | null> {
  const cache = load();
  const out = new Map<string, string | null>();
  const hashOf = (b: FormatBlock) => createHash('sha1').update(`${b.fenceLang}\0${b.source}`).digest('hex');
  const todo: (FormatBlock & { hash: string })[] = [];
  for (const b of blocks) {
    const hash = hashOf(b);
    if (cache.has(hash)) out.set(b.key, cache.get(hash) ?? null);
    else todo.push({ ...b, hash });
  }
  if (todo.length === 0) return out;
  const py = todo.filter((b) => b.fenceLang === 'python');
  const js = todo.filter((b) => b.fenceLang !== 'python');
  const fresh = new Map<string, string | null>([...(py.length ? runRuffFormat(py) : []), ...(js.length ? runPrettier(js) : [])]);
  for (const b of todo) {
    const verdict = fresh.get(b.key) ?? null;
    cache.set(b.hash, verdict);
    out.set(b.key, verdict);
  }
  save();
  return out;
}
