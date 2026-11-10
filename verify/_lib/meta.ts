// Supported pattern for testing-topic slots where the snippet IS a test file (docs/authoring.md,
// "Meta-test pattern"). The harness runs the snippet's own tests twice: against a correct
// implementation of the module under test and against a deliberately broken one.
//
//   import { runSnippetSuite } from '../../_lib/meta';
//   import * as correct from './cart';          // stub the snippet imports as './cart'
//   import * as broken from './cart.broken';    // same API, one seeded defect
//
//   it('passes against the correct implementation', async () => {
//     const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': correct } });
//     expect(run.failed).toEqual([]);
//     expect(run.passed.length).toBeGreaterThan(0);
//   });
//   it('notices the seeded defect', async () => {
//     const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': broken } });
//     expect(run.failed.length).toBeGreaterThan(0);   // fails on a suite that asserts nothing
//   });
//
// The snippet keeps importing `describe / it / test / expect / vi` from 'vitest' like any real test
// file. While it is loaded here, the registration functions are swapped for collectors; `expect` and
// `vi` stay real. Hooks (beforeEach / afterEach / beforeAll / afterAll) run in registration order.
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { vi } from 'vitest';
import { SABOTAGE, TARGET, type Target, blackhole } from './target';

type Fn = () => unknown;
export interface SuiteRun {
  /** Full names ("suite > test") of the snippet's tests that passed. */
  passed: string[];
  /** The snippet's tests that threw, with the error message. */
  failed: { name: string; message: string }[];
  /** Tests registered with .skip / .todo: listed, never run. */
  skipped: string[];
}

let generation = 0;

export async function runSnippetSuite(
  testFileUrl: string,
  opts: { mocks?: Record<string, unknown>; name?: Target } = {},
): Promise<SuiteRun> {
  if (SABOTAGE) return blackhole() as SuiteRun;
  const dir = dirname(fileURLToPath(testFileUrl));
  const name = opts.name ?? TARGET;
  const file = ['ts', 'tsx', 'mjs'].map((ext) => join(dir, `${name}.${ext}`)).find((f) => existsSync(f));
  if (!file) throw new Error(`${name}.{ts,tsx,mjs} not found in ${dir}. Run the extract step (npm run verify) first.`);

  interface Scope { name: string; beforeEach: Fn[]; afterEach: Fn[]; beforeAll: Fn[]; afterAll: Fn[] }
  const root: Scope = { name: '', beforeEach: [], afterEach: [], beforeAll: [], afterAll: [] };
  const stack: Scope[] = [root];
  const tests: { name: string; fn: Fn; scopes: Scope[] }[] = [];
  const skipped: string[] = [];
  const fullName = (n: string) => [...stack.slice(1).map((s) => s.name), n].join(' > ');

  const describe = Object.assign((n: string, body: Fn) => {
    stack.push({ name: n, beforeEach: [], afterEach: [], beforeAll: [], afterAll: [] });
    try { body(); } finally { stack.pop(); }
  }, { skip: (n: string) => { skipped.push(fullName(n)); }, todo: (n: string) => { skipped.push(fullName(n)); } });
  const it = Object.assign((n: string, fn: Fn) => { tests.push({ name: fullName(n), fn, scopes: [...stack] }); }, {
    skip: (n: string) => { skipped.push(fullName(n)); },
    todo: (n: string) => { skipped.push(fullName(n)); },
    each: (rows: unknown[]) => (n: string, fn: (...args: unknown[]) => unknown) => {
      rows.forEach((row, i) => tests.push({ name: fullName(`${n} [${i}]`), fn: () => fn(...(Array.isArray(row) ? row : [row])), scopes: [...stack] }));
    },
  });
  const hook = (kind: 'beforeEach' | 'afterEach' | 'beforeAll' | 'afterAll') => (fn: Fn) => { stack[stack.length - 1]![kind].push(fn); };

  vi.resetModules();
  vi.doMock('vitest', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vitest')>()),
    describe, it, test: it, suite: describe,
    beforeEach: hook('beforeEach'), afterEach: hook('afterEach'), beforeAll: hook('beforeAll'), afterAll: hook('afterAll'),
  }));
  const mocked = Object.entries(opts.mocks ?? {}).map(([spec, impl]) => [resolve(dir, spec), impl] as const);
  for (const [path, impl] of mocked) vi.doMock(path, () => impl as Record<string, unknown>);

  const run: SuiteRun = { passed: [], failed: [], skipped };
  try {
    await import(/* @vite-ignore */ `${pathToFileURL(file).href}?crg-meta=${generation++}`);
    const ranAll = new Set<Scope>();
    for (const t of tests) {
      try {
        for (const s of t.scopes) {
          if (!ranAll.has(s)) { ranAll.add(s); for (const h of s.beforeAll) await h(); }
        }
        for (const s of t.scopes) for (const h of s.beforeEach) await h();
        await t.fn();
        run.passed.push(t.name);
      } catch (e) {
        run.failed.push({ name: t.name, message: e instanceof Error ? e.message : String(e) });
      } finally {
        for (const s of [...t.scopes].reverse()) for (const h of s.afterEach) { try { await h(); } catch { /* reported by the test itself */ } }
      }
    }
    for (const s of ranAll) for (const h of s.afterAll) { try { await h(); } catch { /* ignore */ } }
  } finally {
    vi.doUnmock('vitest');
    for (const [path] of mocked) vi.doUnmock(path);
    vi.resetModules();
  }
  return run;
}
