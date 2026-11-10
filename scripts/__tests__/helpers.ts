// Test fixtures: temp content roots built from the gold snippet (never inside content/).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CACHE_VERSION, harnessHash, verifyCacheFile } from '../lib/harness.ts';
import { frontEnums, loadAll } from '../lib/load.ts';
import { REPO_ROOT, harnessDir } from '../lib/paths.ts';

export const GOLD_ID = 'py-mid-017';
// A frozen copy of the first Python gold: tests mutate it, so it must not move when content/ does.
export const GOLD_MD = readFileSync(join(REPO_ROOT, 'scripts', '__tests__', 'fixtures', `${GOLD_ID}.md`), 'utf8').replace(/\r\n/g, '\n');

// Temp roots live under .cache/ (git-ignored) so harness test files can still resolve node_modules.
const TMP_BASE = join(REPO_ROOT, '.cache', 'tmp-tests');
let seq = 0;

export function makeRoot(label = 'root'): string {
  const dir = join(TMP_BASE, `${label}-${process.pid}-${Date.now().toString(36)}-${seq++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}
export function removeRoot(root: string): void {
  if (root.startsWith(TMP_BASE)) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

export function write(root: string, relPath: string, content: string): string {
  const file = join(root, relPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** Copy the shared harness loaders/configs so harnesses in a temp root run exactly like real ones. */
export function installShared(root: string): void {
  for (const f of ['verify/python/crg.py', 'verify/python/conftest.py', 'verify/python/pytest.ini', 'verify/python/ruff.toml', 'verify/python/mypy.ini', 'verify/tsconfig.json']) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    cpSync(join(REPO_ROOT, f), join(root, f));
  }
  cpSync(join(REPO_ROOT, 'verify', '_lib'), join(root, 'verify', '_lib'), { recursive: true });
}

/** A temp root holding the gold snippet (optionally mutated) and an empty harness directory for it. */
export function goldRoot(mutate: (md: string) => string = (md) => md, opts: { plan?: string; path?: string; harness?: boolean } = {}): string {
  const root = makeRoot('gold');
  const md = mutate(GOLD_MD);
  write(root, opts.path ?? `content/python/mid/${GOLD_ID}.md`, md);
  if (opts.harness !== false) write(root, `verify/python/${GOLD_ID}/test_snippet.py`, 'def test_placeholder():\n    assert True\n');
  if (opts.plan !== undefined) write(root, 'plan/slots.yaml', opts.plan);
  return root;
}

/** Replace exactly one occurrence; throws when the needle is missing so fixtures cannot silently rot. */
export function sub(md: string, needle: string | RegExp, replacement: string): string {
  const found = typeof needle === 'string' ? md.includes(needle) : needle.test(md);
  if (!found) throw new Error(`fixture needle not found: ${String(needle)}`);
  return md.replace(needle, replacement);
}

export const GOLD_SLOT = `- id: py-mid-017
  lang: python
  level: mid
  topic: refactoring
  kind: smell
  primary: [Flag Argument, Repeated Switches]
  domain: shipping
  length: short
  questions: true
  brief: Pricing function with express and member flags and per-zone branches
  writer: w3
`;

export interface MiniSnippet {
  id: string;
  lang: 'python' | 'typescript' | 'react' | 'node';
  level?: 'junior' | 'mid' | 'senior';
  kind: 'bug' | 'smell' | 'clean';
  fence: string;
  code: string;
  improved?: string;
}

/** A structurally complete (if terse) snippet file for runner tests. Not meant to pass the validator. */
export function miniSnippet(s: MiniSnippet): string {
  const fourth = s.kind === 'bug' ? 'Fixed version' : s.kind === 'smell' ? 'Improved version' : 'What makes this good';
  const fenced = (code: string) => `\`\`\`${s.fence}\n${code.replace(/\n$/, '')}\n\`\`\``;
  return `---
id: ${s.id}
title: Fixture
headline: Fixture headline
lang: ${s.lang}
level: ${s.level ?? 'junior'}
kind: ${s.kind}
topic: logic
tags: [fixture]
smells: ${s.kind === 'smell' ? '[Magic Literals]' : '[]'}
refactorings: ${s.kind === 'smell' ? '[Replace Magic Literal]' : '[]'}
bug_class: ${s.kind === 'bug' ? 'off-by-one' : 'null'}
domain: shipping
context: Fixture context.
est_minutes: 3
---

## Code

${fenced(s.code)}

## Review

- L1 | ${s.kind === 'clean' ? 'praise' : 'nit'} | One.
- L1 | nit | Two.
- L1 | nit | Three.

## Write-up

### Verdict
Text.

### What to notice
Text.

### Why it matters
Text.

### ${fourth}
Text.
${s.improved !== undefined ? `\n${fenced(s.improved)}\n` : ''}
### Takeaways
- One.

### Go deeper
- One.
`;
}

export function addMini(root: string, s: MiniSnippet, harness: Record<string, string>): void {
  write(root, `content/${s.lang}/${s.level ?? 'junior'}/${s.id}.md`, miniSnippet(s));
  const dir = `verify/${s.lang}/${s.id}`;
  mkdirSync(join(root, dir), { recursive: true });
  for (const [name, content] of Object.entries(harness)) write(root, `${dir}/${name}`, content);
}

/**
 * Writes the .cache/verify-cache.json a passing `npm run verify` would leave: every snippet (or the
 * given ids) holds a passing result for its current content hash.
 */
export function markVerified(root: string, ids?: string[]): void {
  const entries: Record<string, unknown> = {};
  for (const l of loadAll(root)) {
    const { lang, kind } = frontEnums(l.snippet);
    if (!lang || (ids && !ids.includes(l.id))) continue;
    mkdirSync(harnessDir(root, lang, l.id), { recursive: true });
    entries[l.id] = { hash: harnessHash(root, lang, l.file, harnessDir(root, lang, l.id)), result: { id: l.id, kind, lang, ok: true, checks: [] } };
  }
  mkdirSync(join(root, '.cache'), { recursive: true });
  writeFileSync(verifyCacheFile(root), JSON.stringify({ version: CACHE_VERSION, entries }));
}

export { existsSync };
