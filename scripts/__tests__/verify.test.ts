// The verify runner: pure classifiers first, then real pytest / vitest / tsc runs against fixture
// harnesses in a temp root. The key property: a bug snippet only counts as reproduced when a test
// FAILS; a harness that errors at import or collection is a harness failure.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { run } from '../lib/proc.ts';
import {
  type HarnessResult, type JunitSummary, type VitestFile, classifyPytest, classifyVitest, harnessHash, parseJunit, parseTscOutput, verifyAll,
} from '../verify.ts';
import { addMini, installShared, makeRoot, removeRoot, write } from './helpers.ts';

const roots: string[] = [];
afterAll(() => roots.forEach(removeRoot));

const junit = (o: Partial<JunitSummary>): JunitSummary => ({ tests: 0, failures: 0, errors: 0, skipped: 0, failed: [], errored: [], ...o });

describe('parseJunit', () => {
  test('reads counts, failures and errors', () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest" errors="1" failures="1" skipped="0" tests="3" time="0.1">',
      '<testcase classname="test_snippet" name="test_ok" time="0.001" />',
      '<testcase classname="test_snippet" name="test_total[US-&quot;x&quot;]" time="0.001"><failure message="assert 1 == 2&#10; +  where 1 = f()">tb</failure></testcase>',
      '<testcase classname="test_snippet" name="test_fx" time="0.001"><error message="failed on setup with &quot;fixture &apos;db&apos; not found&quot;">tb</error></testcase>',
      '</testsuite></testsuites>',
    ].join('\n');
    expect(parseJunit(xml)).toEqual({
      tests: 3, failures: 1, errors: 1, skipped: 0,
      failed: [{ name: 'test_total[US-"x"]', message: 'assert 1 == 2\n +  where 1 = f()' }],
      errored: [{ name: 'test_fx', message: 'failed on setup with "fixture \'db\' not found"' }],
    });
    expect(parseJunit('not xml')).toBeNull();
  });
});

describe('classifyPytest', () => {
  const base = { timedOut: false, output: '' };

  test('bug on original: an assertion failure reproduces the bug', () => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: junit({ tests: 3, failures: 1, failed: [{ name: 't', message: 'assert 4 == 5' }] }) });
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/bug reproduced: 1 failed \(1 by assertion\), 2 passed/);
  });

  test('bug on original: all tests passing means the bug is not reproduced', () => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 0, junit: junit({ tests: 3 }) });
    expect(r).toMatchObject({ ok: false });
    expect(r.detail).toMatch(/bug not reproduced/);
  });

  test.each([2, 3, 4, 5])('bug on original: pytest exit code %i is a harness failure, not a reproduced bug', (exitCode) => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode, junit: junit({ tests: 1, errors: 1 }), output: 'ImportError while importing test module' });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/harness error/);
  });

  test('bug on original: a test that dies of ImportError/NameError is a harness failure', () => {
    for (const message of ["ModuleNotFoundError: No module named 'app'", "NameError: name 'mod' is not defined", 'ImportError: cannot import name x']) {
      const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: junit({ tests: 1, failures: 1, failed: [{ name: 't', message }] }) });
      expect(r.ok, message).toBe(false);
      expect(r.detail).toMatch(/not by assertion/);
    }
  });

  test('bug on original: fixture/setup errors are a harness failure even with exit code 1', () => {
    const r = classifyPytest({
      ...base, kind: 'bug', target: 'original', exitCode: 1,
      junit: junit({ tests: 2, failures: 1, errors: 1, failed: [{ name: 'a', message: 'assert 1 == 2' }], errored: [{ name: 'b', message: "fixture 'db' not found" }] }),
    });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/errored outside the test body/);
  });

  test('bug on original: a runtime exception from the snippet counts, and is labelled', () => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: junit({ tests: 2, failures: 1, failed: [{ name: 't', message: 'IndexError: list index out of range' }] }) });
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/1 by exception: IndexError/);
  });

  test('exit code 1 with no junit report is not trusted', () => {
    expect(classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: null }).ok).toBe(false);
  });

  test('bug on improved, smell and clean must pass', () => {
    expect(classifyPytest({ ...base, kind: 'bug', target: 'improved', exitCode: 0, junit: junit({ tests: 3 }) })).toEqual({ ok: true, detail: '3 passed' });
    expect(classifyPytest({ ...base, kind: 'smell', target: 'original', exitCode: 0, junit: junit({ tests: 2 }) }).ok).toBe(true);
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: 0, junit: junit({ tests: 2 }) }).ok).toBe(true);
    for (const kind of ['bug', 'smell'] as const) {
      const r = classifyPytest({ ...base, kind, target: 'improved', exitCode: 1, junit: junit({ tests: 3, failures: 1, failed: [{ name: 't', message: 'assert 1 == 2' }] }) });
      expect(r.ok).toBe(false);
      expect(r.detail).toMatch(/1 test\(s\) failed on improved/);
    }
    expect(classifyPytest({ ...base, kind: 'smell', target: 'original', exitCode: 1, junit: junit({ tests: 1, failures: 1 }) }).ok).toBe(false);
  });

  test('no tests, all skipped, timeout and spawn failure all fail', () => {
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: 5, junit: null }).detail).toMatch(/collected no tests/);
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: 0, junit: junit({ tests: 2, skipped: 2 }) }).ok).toBe(false);
    expect(classifyPytest({ kind: 'clean', target: 'original', exitCode: null, timedOut: true, junit: null, output: '' }).detail).toMatch(/timed out/);
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: null, junit: null, output: 'spawn ENOENT' }).ok).toBe(false);
  });
});

describe('classifyVitest', () => {
  const file = (o: Partial<VitestFile>): VitestFile => ({ name: 'x/snippet.test.ts', status: 'passed', message: '', assertionResults: [], ...o });
  const pass = { status: 'passed', fullName: 'ok' };
  const fail = (msg: string) => ({ status: 'failed', fullName: 'case', failureMessages: [msg] });

  test('bug on original: a failed assertion reproduces the bug', () => {
    const r = classifyVitest({ kind: 'bug', target: 'original', files: [file({ status: 'failed', assertionResults: [pass, fail('AssertionError: expected 2 to be 3')] })] });
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/bug reproduced: 1 failed \(1 by assertion\), 1 passed/);
  });

  test('bug on original: a suite that fails to load is a harness failure', () => {
    const r = classifyVitest({ kind: 'bug', target: 'original', files: [file({ status: 'failed', message: "Cannot find module './missing'", assertionResults: [] })] });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/suite-level error/);
  });

  test('bug on original: failed tests plus a suite error elsewhere still fail', () => {
    const r = classifyVitest({
      kind: 'bug', target: 'original', files: [
        file({ status: 'failed', assertionResults: [fail('AssertionError: expected 2 to be 3')] }),
        file({ name: 'x/other.test.ts', status: 'failed', message: 'SyntaxError: bad', assertionResults: [] }),
      ],
    });
    expect(r.ok).toBe(false);
  });

  test('bug on original: ReferenceError in the test is a harness failure; all passing is "not reproduced"', () => {
    expect(classifyVitest({ kind: 'bug', target: 'original', files: [file({ status: 'failed', assertionResults: [fail('ReferenceError: mod is not defined')] })] }).detail).toMatch(/not by assertion/);
    expect(classifyVitest({ kind: 'bug', target: 'original', files: [file({ assertionResults: [pass, pass] })] }).detail).toMatch(/bug not reproduced: all 2 tests pass/);
  });

  test('smell, clean and improved must pass with at least one test', () => {
    expect(classifyVitest({ kind: 'smell', target: 'improved', files: [file({ assertionResults: [pass, pass] })] })).toEqual({ ok: true, detail: '2 passed' });
    expect(classifyVitest({ kind: 'smell', target: 'original', files: [file({ status: 'failed', assertionResults: [pass, fail('AssertionError: nope')] })] }).ok).toBe(false);
    expect(classifyVitest({ kind: 'clean', target: 'original', files: [] }).detail).toMatch(/no test file ran/);
    expect(classifyVitest({ kind: 'clean', target: 'original', files: [file({ assertionResults: [{ status: 'skipped' }] })] }).ok).toBe(false);
  });
});

describe('parseTscOutput', () => {
  test('reads file, line, code and message', () => {
    const out = "verify/typescript/ts-mid-001/improved.ts(3,10): error TS2322: Type 'number' is not assignable to type 'string'.\r\nsome noise\nverify/react/react-mid-002/snippet.test.tsx(12,1): error TS1005: ',' expected.\n";
    expect(parseTscOutput(out)).toEqual([
      { file: 'verify/typescript/ts-mid-001/improved.ts', line: 3, code: 'TS2322', message: "Type 'number' is not assignable to type 'string'." },
      { file: 'verify/react/react-mid-002/snippet.test.tsx', line: 12, code: 'TS1005', message: "',' expected." },
    ]);
  });
});

describe('process runner', () => {
  test('kills the process tree on timeout and reports it', async () => {
    const started = Date.now();
    const script = "require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); setInterval(() => {}, 1000);";
    const r = await run(process.execPath, ['-e', script], { cwd: process.cwd(), timeoutMs: 1500 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(30_000);
  });

  test('passes arguments with spaces untouched and returns the exit code', async () => {
    const r = await run(process.execPath, ['-e', 'process.stdout.write(process.argv[1]); process.exit(3)', 'a b "c" & d'], { cwd: process.cwd(), timeoutMs: 30_000 });
    expect(r.code).toBe(3);
    expect(r.stdout).toBe('a b "c" & d');
  });
});

// ---- integration: real tools against fixture harnesses -------------------------------------------

const checkOf = (results: HarnessResult[], id: string, name: string) => {
  const c = results.find((r) => r.id === id)?.checks.find((x) => x.name === name);
  if (!c) throw new Error(`no check ${name} for ${id}: ${JSON.stringify(results.find((r) => r.id === id))}`);
  return c;
};

/** `name ok`, or `name FAIL: detail` so a failing expectation shows why. */
const outcome = (c: { name: string; ok: boolean; detail: string }) => (c.ok ? `${c.name} ok` : `${c.name} FAIL: ${c.detail}`);

const PY_ORIGINAL = 'def page_count(total: int, size: int) -> int:\n    return total // size\n';
const PY_FIXED = 'def page_count(total: int, size: int) -> int:\n    return -(-total // size)\n';
const PY_TEST = [
  'from crg import load_target',
  '',
  'mod = load_target()',
  '',
  '',
  'def test_partial_page_counts():',
  '    assert mod.page_count(11, 5) == 3',
  '',
  '',
  'def test_exact_pages():',
  '    assert mod.page_count(10, 5) == 2',
  '',
].join('\n');

describe('verify: python harnesses (pytest, ruff, mypy)', () => {
  test('bug must fail by assertion; import errors are harness failures', async () => {
    const root = makeRoot('verify-py');
    roots.push(root);
    installShared(root);
    // 1. a real bug with a good harness
    addMini(root, { id: 'py-junior-901', lang: 'python', kind: 'bug', fence: 'python', code: PY_ORIGINAL, improved: PY_FIXED }, { 'test_snippet.py': PY_TEST });
    // 2. same bug, but the test file errors at import: must NOT count as "bug reproduced"
    addMini(root, { id: 'py-junior-902', lang: 'python', kind: 'bug', fence: 'python', code: PY_ORIGINAL, improved: PY_FIXED },
      { 'test_snippet.py': PY_TEST.replace('from crg import load_target', 'from crg import load_target\nfrom app.missing import nothing  # noqa: F401') });
    // 3. a "bug" whose test passes on the original
    addMini(root, { id: 'py-junior-903', lang: 'python', kind: 'bug', fence: 'python', code: PY_FIXED, improved: `${PY_FIXED}\n\nEXTRA = 1\n` }, { 'test_snippet.py': PY_TEST });
    // 4. a smell whose improved version changes behaviour, has a lint error and a type error
    addMini(root, { id: 'py-junior-904', lang: 'python', kind: 'smell', fence: 'python', code: PY_FIXED, improved: 'import os\n\n\ndef page_count(total: int, size: int) -> int:\n    return "many"\n' },
      { 'test_snippet.py': PY_TEST });
    // 5. a clean, untyped snippet that uses a local stub package
    addMini(root, { id: 'py-junior-905', lang: 'python', kind: 'clean', fence: 'python', code: 'from app.rates import RATE\n\n\ndef price(weight):\n    return weight * RATE\n' }, {
      'test_snippet.py': 'from crg import TARGET, load_target\n\nmod = load_target()\n\n\ndef test_price():\n    assert TARGET == "original"\n    assert mod.price(2) == 3.0\n',
      'app/__init__.py': '',
      'app/rates.py': 'RATE = 1.5\n',
    });

    const report = await verifyAll({ root, concurrency: 3, timeoutMs: 120_000 });
    const r = report.results;

    expect(checkOf(r, 'py-junior-901', 'pytest:original')).toMatchObject({ ok: true });
    expect(checkOf(r, 'py-junior-901', 'pytest:original').detail).toMatch(/bug reproduced: 1 failed \(1 by assertion\), 1 passed/);
    expect(checkOf(r, 'py-junior-901', 'pytest:improved')).toMatchObject({ ok: true, detail: '2 passed' });
    expect(checkOf(r, 'py-junior-901', 'ruff')).toMatchObject({ ok: true });
    expect(checkOf(r, 'py-junior-901', 'mypy')).toMatchObject({ ok: true, detail: 'clean' });
    expect(r.find((x) => x.id === 'py-junior-901')!.ok).toBe(true);

    const importError = checkOf(r, 'py-junior-902', 'pytest:original');
    expect(importError.ok).toBe(false);
    expect(importError.detail).toMatch(/harness error: pytest exit code 2/);
    expect(checkOf(r, 'py-junior-902', 'pytest:improved').ok).toBe(false);
    expect(r.find((x) => x.id === 'py-junior-902')!.ok).toBe(false);

    expect(checkOf(r, 'py-junior-903', 'pytest:original')).toMatchObject({ ok: false });
    expect(checkOf(r, 'py-junior-903', 'pytest:original').detail).toMatch(/bug not reproduced/);

    expect(checkOf(r, 'py-junior-904', 'pytest:original').ok).toBe(true);
    expect(checkOf(r, 'py-junior-904', 'pytest:improved').ok).toBe(false);
    expect(checkOf(r, 'py-junior-904', 'ruff').ok).toBe(false);
    expect(checkOf(r, 'py-junior-904', 'ruff').detail).toMatch(/F401/);
    expect(checkOf(r, 'py-junior-904', 'mypy').ok).toBe(false);
    expect(checkOf(r, 'py-junior-904', 'mypy').detail).toMatch(/improved\.py/);

    const clean = r.find((x) => x.id === 'py-junior-905')!;
    expect(clean.ok).toBe(true);
    expect(clean.checks.map((c) => c.name)).toEqual(['pytest:original', 'ruff', 'mypy']);
    expect(checkOf(r, 'py-junior-905', 'mypy')).toMatchObject({ ok: true, skipped: true });

    expect(report.ok).toBe(false);
    expect(report.failed).toBe(3);
    // extracted files and the machine-readable report
    expect(readFileSync(join(root, 'verify/python/py-junior-901/original.py'), 'utf8')).toBe(PY_ORIGINAL);
    expect(readFileSync(join(root, 'verify/python/py-junior-901/improved.py'), 'utf8')).toBe(PY_FIXED);
    expect(existsSync(join(root, 'verify/python/py-junior-905/improved.py'))).toBe(false);
    const saved = JSON.parse(readFileSync(join(root, '.cache/verify-report.json'), 'utf8')) as typeof report;
    expect(saved.results.map((x) => ({ id: x.id, kind: x.kind, ok: x.ok }))).toEqual([
      { id: 'py-junior-901', kind: 'bug', ok: true }, { id: 'py-junior-902', kind: 'bug', ok: false }, { id: 'py-junior-903', kind: 'bug', ok: false },
      { id: 'py-junior-904', kind: 'smell', ok: false }, { id: 'py-junior-905', kind: 'clean', ok: true },
    ]);
    expect(saved.results[0]!.checks[0]).toEqual(expect.objectContaining({ name: 'pytest:original', ok: true, detail: expect.any(String) }));

    // --only narrows the run
    const only = await verifyAll({ root, only: 'py-junior-905', timeoutMs: 120_000 });
    expect(only.results.map((x) => x.id)).toEqual(['py-junior-905']);
    expect(only.ok).toBe(true);

    // content-hash cache: passing harnesses are remembered, failing ones are not
    const cacheFile = JSON.parse(readFileSync(join(root, '.cache/verify-cache.json'), 'utf8')) as { entries: Record<string, { hash: string }> };
    expect(Object.keys(cacheFile.entries).sort()).toEqual(['py-junior-901', 'py-junior-905']);
    expect(only.results[0]).toMatchObject({ cached: true, ok: true });
    expect(only.cached).toBe(1);
    expect(only.results[0]!.checks.map((c) => c.name)).toEqual(['pytest:original', 'ruff', 'mypy']);
    // --no-cache runs it again
    const fresh = await verifyAll({ root, only: 'py-junior-905', timeoutMs: 120_000, cache: false });
    expect(fresh.results[0]!.cached).toBeUndefined();
    expect(fresh.cached).toBe(0);
    // a change to a stub in the harness directory invalidates the entry (and the new result is used)
    write(root, 'verify/python/py-junior-905/app/rates.py', 'RATE = 2.0\n');
    const changed = await verifyAll({ root, only: 'py-junior-905', timeoutMs: 120_000 });
    expect(changed.results[0]!.cached).toBeUndefined();
    expect(changed.ok).toBe(false);
    // ... and a failing harness is never served from the cache
    const again = await verifyAll({ root, only: 'py-junior-905', timeoutMs: 120_000 });
    expect(again.results[0]!.cached).toBeUndefined();
    // a change to the snippet .md invalidates too
    const h1 = harnessHash(root, 'python', join(root, 'content/python/junior/py-junior-901.md'), join(root, 'verify/python/py-junior-901'));
    write(root, 'content/python/junior/py-junior-901.md', `${readFileSync(join(root, 'content/python/junior/py-junior-901.md'), 'utf8')}\nMore.\n`);
    const h2 = harnessHash(root, 'python', join(root, 'content/python/junior/py-junior-901.md'), join(root, 'verify/python/py-junior-901'));
    expect(h2).not.toBe(h1);
    expect(h1).toBe(cacheFile.entries['py-junior-901']!.hash);
  }, 900_000);

  test('harness.json can switch mypy off with a note; a missing harness directory is a failure', async () => {
    const root = makeRoot('verify-py2');
    roots.push(root);
    installShared(root);
    addMini(root, { id: 'py-junior-906', lang: 'python', kind: 'clean', fence: 'python', code: 'def label(n: int) -> str:\n    return n\n' }, {
      'test_snippet.py': 'from crg import load_target\n\n\ndef test_label():\n    assert load_target().label(3) == 3\n',
      'harness.json': '{"mypy": false, "note": "fixture"}',
    });
    write(root, 'content/python/junior/py-junior-907.md', readFileSync(join(root, 'content/python/junior/py-junior-906.md'), 'utf8').replace('py-junior-906', 'py-junior-907'));
    const report = await verifyAll({ root, timeoutMs: 120_000 });
    expect(checkOf(report.results, 'py-junior-906', 'mypy')).toMatchObject({ ok: true, skipped: true });
    expect(report.results.find((x) => x.id === 'py-junior-906')!.ok).toBe(true);
    expect(checkOf(report.results, 'py-junior-907', 'extract')).toMatchObject({ ok: false });
    expect(report.ok).toBe(false);
  }, 600_000);
});

const tsTest = (body: string) => [
  "import { expect, test } from 'vitest';",
  "import { loadTarget, TARGET } from '../../_lib/target';",
  '',
  "const mod = await loadTarget<typeof import('./original')>(import.meta.url);",
  '',
  body,
  '',
].join('\n');
const page = (fn: string, ret = 'number') => `export function lastPage(total: number, size: number): ${ret} {\n  return Math.${fn}(total / size);\n}\n`;
const PAGE_TESTS = [
  "test('partial page', () => {",
  '  expect(mod.lastPage(11, 5)).toBe(3);',
  '});',
  '',
  "test('exact pages', () => {",
  '  expect(mod.lastPage(10, 5)).toBe(2);',
  "  expect(['original', 'improved']).toContain(TARGET);",
  '});',
].join('\n');
const counter = (extra = '') => [
  "import { useState } from 'react';",
  '',
  'export function Counter({ step = 1 }: { step?: number }) {',
  '  const [count, setCount] = useState(0);',
  '  return (',
  '    <button type="button" onClick={() => setCount((c) => c + step)}>',
  '      Count: {count}',
  '    </button>',
  '  );',
  '}',
  extra,
].join('\n');
const REACT_TEST = [
  "import { expect, test } from 'vitest';",
  "import { render, screen } from '@testing-library/react';",
  "import userEvent from '@testing-library/user-event';",
  "import { loadTarget } from '../../_lib/target';",
  '',
  "const { Counter } = await loadTarget<typeof import('./original')>(import.meta.url);",
  '',
  "test('increments by the step', async () => {",
  '  render(<Counter step={2} />);',
  "  await userEvent.click(screen.getByRole('button'));",
  "  expect(screen.getByRole('button')).toHaveTextContent('Count: 2');",
  '});',
  '',
  "test('each test starts with a clean DOM', () => {",
  '  render(<Counter />);',
  "  expect(screen.getAllByRole('button')).toHaveLength(1);",
  "  expect(screen.getByRole('button')).toBeInTheDocument();",
  '});',
  '',
].join('\n');

describe('verify: TypeScript, Node and React harnesses (vitest, tsc)', () => {
  test('bug must fail by assertion; suite errors are harness failures; tsc errors map to their snippet', async () => {
    const root = makeRoot('verify-ts');
    roots.push(root);
    installShared(root);
    // 1. a real bug with a good harness
    addMini(root, { id: 'ts-junior-901', lang: 'typescript', kind: 'bug', fence: 'typescript', code: page('floor'), improved: page('ceil') }, { 'snippet.test.ts': tsTest(PAGE_TESTS) });
    // 2. same bug, but the test file fails to load: must NOT count as "bug reproduced"
    addMini(root, { id: 'ts-junior-902', lang: 'typescript', kind: 'bug', fence: 'typescript', code: page('floor'), improved: page('ceil') },
      { 'snippet.test.ts': "import { expect, test } from 'vitest';\nimport { nope } from './missing';\n\ntest('x', () => {\n  expect(nope).toBe(1);\n});\n" });
    // 3. a smell whose improved version has a type error (behaviour is unchanged at runtime)
    addMini(root, { id: 'ts-junior-903', lang: 'typescript', kind: 'smell', fence: 'typescript', code: page('ceil'), improved: page('ceil', 'string') }, { 'snippet.test.ts': tsTest(PAGE_TESTS) });
    // 4. a "bug" whose test passes on the original
    addMini(root, { id: 'ts-junior-904', lang: 'typescript', kind: 'bug', fence: 'typescript', code: page('ceil'), improved: `${page('ceil')}export const FIXED = true;\n` }, { 'snippet.test.ts': tsTest(PAGE_TESTS) });
    // 5. a React smell tested in jsdom with Testing Library + jest-dom matchers
    addMini(root, { id: 'react-junior-901', lang: 'react', kind: 'smell', fence: 'tsx', code: counter(), improved: counter('\nexport const STEP_DEFAULT = 1;\n') }, { 'snippet.test.tsx': REACT_TEST });
    // 6. a clean Node ESM (.mjs) snippet
    addMini(root, { id: 'node-junior-901', lang: 'node', kind: 'clean', fence: 'javascript', code: "import { createHash } from 'node:crypto';\n\nexport function etag(body) {\n  return createHash('sha1').update(body).digest('hex').slice(0, 8);\n}\n" }, {
      'snippet.test.ts': "import { expect, test } from 'vitest';\nimport { loadTarget } from '../../_lib/target';\n\nconst mod = await loadTarget<{ etag(body: string): string }>(import.meta.url);\n\ntest('etag is stable', () => {\n  expect(mod.etag('a')).toBe(mod.etag('a'));\n  expect(mod.etag('a')).toHaveLength(8);\n});\n",
    });
    // 7. a testless React snippet: tsc only
    addMini(root, { id: 'react-junior-902', lang: 'react', kind: 'clean', fence: 'tsx', code: counter() }, { 'harness.json': '{"testless": true, "note": "layout effect not observable in jsdom"}' });

    const report = await verifyAll({ root, concurrency: 3, timeoutMs: 180_000 });
    const r = report.results;
    expect(report.globalErrors).toEqual([]);

    expect(checkOf(r, 'ts-junior-901', 'vitest:original').detail).toMatch(/bug reproduced: 1 failed \(1 by assertion\), 1 passed/);
    expect(checkOf(r, 'ts-junior-901', 'vitest:improved')).toMatchObject({ ok: true, detail: '2 passed' });
    expect(checkOf(r, 'ts-junior-901', 'tsc')).toMatchObject({ ok: true });
    expect(r.find((x) => x.id === 'ts-junior-901')!.ok).toBe(true);

    const suiteError = checkOf(r, 'ts-junior-902', 'vitest:original');
    expect(suiteError.ok).toBe(false);
    expect(suiteError.detail).toMatch(/harness error: suite-level error/);
    expect(checkOf(r, 'ts-junior-902', 'tsc').ok).toBe(false);
    expect(checkOf(r, 'ts-junior-902', 'tsc').detail).toMatch(/TS2307/);

    expect(checkOf(r, 'ts-junior-903', 'vitest:original').ok).toBe(true);
    expect(checkOf(r, 'ts-junior-903', 'vitest:improved').ok).toBe(true);
    expect(checkOf(r, 'ts-junior-903', 'tsc').ok).toBe(false);
    expect(checkOf(r, 'ts-junior-903', 'tsc').detail).toMatch(/verify\/typescript\/ts-junior-903\/improved\.ts\(2\): TS2322/);

    expect(checkOf(r, 'ts-junior-904', 'vitest:original').detail).toMatch(/bug not reproduced: all 2 tests pass/);
    expect(checkOf(r, 'ts-junior-904', 'vitest:improved').ok).toBe(true);

    const react = r.find((x) => x.id === 'react-junior-901')!;
    expect(react.checks.map(outcome)).toEqual(['vitest:original ok', 'vitest:improved ok', 'tsc ok']);

    const node = r.find((x) => x.id === 'node-junior-901')!;
    expect(node.checks.map(outcome)).toEqual(['vitest:original ok', 'tsc ok']);
    expect(existsSync(join(root, 'verify/node/node-junior-901/original.mjs'))).toBe(true);

    const testless = r.find((x) => x.id === 'react-junior-902')!;
    expect(testless.ok).toBe(true);
    expect(testless.checks.find((c) => c.name === 'vitest:original')).toMatchObject({ ok: true, skipped: true });
    expect(testless.checks.find((c) => c.name === 'tsc')).toMatchObject({ ok: true });

    expect(report.failed).toBe(3);
    expect(report.ok).toBe(false);
  }, 1_800_000);
});
