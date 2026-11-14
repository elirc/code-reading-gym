// The verify runner: pure classifiers first, then real pytest / vitest / tsc / ruff / mypy runs
// against fixture harnesses in a temp root. The fixtures are the red team's attack cases
// (review/council/pipeline.md, root A): each cheat must be rejected, each honest harness accepted.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { harnessHash } from '../lib/harness.ts';
import { run } from '../lib/proc.ts';
import {
  type HarnessResult, type JunitSummary, type VitestFile, classifyFailure, classifyPytest, classifySabotage, classifyVitest,
  formatReport, isInfraFailure, jsFrames, parseJunit, parseTscOutput, pythonFrames, verifyAll,
} from '../verify.ts';
import { addMini, installShared, makeRoot, removeRoot, write } from './helpers.ts';

const roots: string[] = [];
afterAll(() => roots.forEach(removeRoot));

const junit = (o: Partial<JunitSummary>): JunitSummary => ({ tests: 0, failures: 0, errors: 0, skipped: 0, failed: [], errored: [], ...o });
const H = 'C:/repo/verify/python/py-mid-001';
const pyTb = (...files: string[]) => `Traceback (most recent call last):\n${files.map((f) => `  File "${f}", line 3, in f\n    code()`).join('\n')}\nKeyError: 'items'`;
const assertion = { name: 't_assert', message: 'AssertionError: assert 4 == 5', body: pyTb(`${H}/test_snippet.py`) };

describe('parseJunit', () => {
  test('reads counts, failure messages with their tracebacks, and errors', () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest" errors="1" failures="1" skipped="0" tests="3" time="0.1">',
      '<testcase classname="test_snippet" name="test_ok" time="0.001" />',
      '<testcase classname="test_snippet" name="test_total[US-&quot;x&quot;]" time="0.001"><failure message="assert 1 == 2&#10; +  where 1 = f()">Traceback (most recent call last):&#10;  File &quot;C:\\h\\test_snippet.py&quot;, line 9, in test_total</failure></testcase>',
      '<testcase classname="test_snippet" name="test_fx" time="0.001"><error message="failed on setup with &quot;fixture &apos;db&apos; not found&quot;">tb</error></testcase>',
      '</testsuite></testsuites>',
    ].join('\n');
    expect(parseJunit(xml)).toEqual({
      tests: 3, failures: 1, errors: 1, skipped: 0,
      failed: [{ name: 'test_total[US-"x"]', message: 'assert 1 == 2\n +  where 1 = f()', body: 'Traceback (most recent call last):\n  File "C:\\h\\test_snippet.py", line 9, in test_total' }],
      errored: [{ name: 'test_fx', message: 'failed on setup with "fixture \'db\' not found"' }],
    });
    expect(parseJunit('not xml')).toBeNull();
  });
});

describe('classifyFailure (blocker 1): who raised it?', () => {
  test('an assertion counts wherever it is', () => {
    expect(classifyFailure('AssertionError: assert 1 == 2', [], H).kind).toBe('assertion');
    expect(classifyFailure('assert 1 == 2', [], H).kind).toBe('assertion');
    expect(classifyFailure('Failed: DID NOT RAISE <class \'ValueError\'>', [], H).kind).toBe('assertion');
    expect(classifyFailure('AssertionError: expected 2 to be 3 // Object.is equality', [], H).kind).toBe('assertion');
  });

  test('jest-dom matcher failures (a plain Error with a matcher hint) are assertions', () => {
    const at = [`${H}/snippet.test.tsx`];
    expect(classifyFailure('Error: expect(element).toBeInTheDocument()\n\nelement could not be found in the document', at, H).kind).toBe('assertion');
    expect(classifyFailure('Error: expect(element).not.toBeDisabled()\n\nReceived element is disabled:\n  <button />', at, H).kind).toBe('assertion');
    expect(classifyFailure('expect(element).toHaveTextContent()\n\nExpected element to have text content:', at, H).kind).toBe('assertion');
    expect(classifyFailure('JestExtendError: expect(received).toHaveAttribute("aria-busy", "true")', at, H).kind).toBe('assertion');
    // strict: other plain Errors from the test file are still the harness's own exception
    expect(classifyFailure('Error: boom', at, H)).toEqual({ kind: 'harness-exception', where: 'snippet.test.tsx' });
    expect(classifyFailure('Error: expected any number of assertion, but got none', at, H).kind).toBe('harness-exception');
    expect(classifyFailure('TypeError: expect(...).toBeInTheDocument is not a function', at, H).kind).toBe('harness-exception');
    expect(classifyFailure('Error: the call expect(element) failed', at, H).kind).toBe('harness-exception');
    expect(classifyFailure('TestingLibraryElementError: Unable to find an accessible element with the role "button"', at, H).kind).toBe('harness-exception');
  });

  test('an exception counts only when the innermost harness frame is original.<ext>', () => {
    expect(classifyFailure("KeyError: 'items'", [`${H}/original.py`, `${H}/test_snippet.py`], H)).toEqual({ kind: 'snippet-exception', where: 'original.py' });
    // library code below the snippet does not change who is responsible
    expect(classifyFailure('JSONDecodeError: x', ['C:/Python313/Lib/json/decoder.py', `${H}/original.py`, `${H}/test_snippet.py`], H).kind).toBe('snippet-exception');
    expect(classifyFailure('TypeError: x', ['file:///C:/repo/verify/python/py-mid-001/original.ts'], H).kind).toBe('snippet-exception');
    // raised by the test itself, by a stub, by improved.*, or nowhere near the harness
    expect(classifyFailure("AttributeError: module has no attribute 'Order'", [`${H}/test_snippet.py`], H)).toEqual({ kind: 'harness-exception', where: 'test_snippet.py' });
    expect(classifyFailure('KeyError: x', [`${H}/app/db.py`, `${H}/original.py`, `${H}/test_snippet.py`], H)).toEqual({ kind: 'harness-exception', where: 'app/db.py' });
    expect(classifyFailure('TypeError: x', [`${H}/improved.py`, `${H}/test_snippet.py`], H).kind).toBe('harness-exception');
    expect(classifyFailure('Error: Test timed out in 30000ms.', [], H)).toEqual({ kind: 'harness-exception', where: 'outside the harness' });
    // another harness's original.py is not this harness's snippet
    expect(classifyFailure('KeyError: x', ['C:/repo/verify/python/py-mid-002/original.py'], H).kind).toBe('harness-exception');
  });

  test('frames are read innermost first', () => {
    expect(pythonFrames(pyTb('C:/h/test_snippet.py', 'C:/h/original.py'))).toEqual(['C:/h/original.py', 'C:/h/test_snippet.py']);
    expect(pythonFrames(`${pyTb('C:/h/a.py')}\n\nDuring handling of the above exception, another exception occurred:\n\n${pyTb('C:/h/test_snippet.py', 'C:/h/b.py')}`)).toEqual(['C:/h/b.py', 'C:/h/test_snippet.py']);
    expect(jsFrames('TypeError: mod.isCurrentlyMuted is not a function\n    at C:/h/snippet.test.ts:9:14\n    at runTest (file:///C:/repo/node_modules/vitest/dist/x.js:1:2)')).toEqual(['C:/h/snippet.test.ts', 'file:///C:/repo/node_modules/vitest/dist/x.js']);
    expect(jsFrames('Error: boom\n    at lastPage (C:/h/original.ts:2:9)\n    at C:/h/snippet.test.ts:9:14')).toEqual(['C:/h/original.ts', 'C:/h/snippet.test.ts']);
  });
});

describe('classifyPytest', () => {
  const base = { timedOut: false, output: '', harnessDir: H };
  const bug = (failed: JunitSummary['failed'], tests: number) => classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: junit({ tests, failures: failed.length, failed }) });

  test('bug on original: an assertion failure reproduces the bug', () => {
    const r = bug([assertion], 3);
    expect(r.ok).toBe(true);
    expect(r.detail).toBe('failed as required: 1 failed (1 by assertion), 2 passed');
    expect(r.stats).toEqual({ tests: 3, passed: 2, failed: 1 });
  });

  test('bug on original: an exception raised in the test file is a harness error (py-mid-021)', () => {
    const r = bug([{ name: 'test_member_ships_free', message: "AttributeError: module 'crg_original_py_mid_021' has no attribute 'Order'", body: pyTb(`${H}/test_snippet.py`) }, assertion], 3);
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/harness error: 1 test\(s\) failed by an exception raised in test_snippet\.py, not by assertion and not inside the snippet/);
  });

  test('bug on original: an exception the original itself raises counts, and is labelled', () => {
    const r = bug([{ name: 't', message: 'IndexError: list index out of range', body: pyTb(`${H}/test_snippet.py`, `${H}/original.py`) }], 2);
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/1 failed \(0 by assertion, 1 by exception raised in original\.py: IndexError/);
  });

  test('bug on original: ImportError / NameError inside a test body is a harness error', () => {
    for (const message of ["ModuleNotFoundError: No module named 'app'", "NameError: name 'mod' is not defined"]) {
      expect(bug([{ name: 't', message, body: pyTb(`${H}/test_snippet.py`) }], 2).ok, message).toBe(false);
    }
  });

  test('bug harness strength: at least 2 tests, at least one passing on the original', () => {
    expect(bug([assertion], 1).detail).toMatch(/harness too weak: a bug harness needs at least 2 tests/);
    expect(bug([assertion, { ...assertion, name: 't2' }], 2).detail).toMatch(/harness too weak: no test passes on the original/);
    expect(bug([assertion], 2).ok).toBe(true);
  });

  test('bug on original: all tests passing means the bug is not reproduced', () => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 0, junit: junit({ tests: 3 }) });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/bug not reproduced/);
  });

  test.each([2, 3, 4, 5])('bug on original: pytest exit code %i is a harness failure, not a reproduced bug', (exitCode) => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode, junit: junit({ tests: 1, errors: 1 }), output: 'ImportError while importing test module' });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/harness error/);
  });

  test('fixture/setup errors and a missing junit report are harness failures', () => {
    const r = classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: junit({ tests: 2, failures: 1, errors: 1, failed: [assertion], errored: [{ name: 'b', message: "fixture 'db' not found" }] }) });
    expect(r.detail).toMatch(/errored outside the test body/);
    expect(classifyPytest({ ...base, kind: 'bug', target: 'original', exitCode: 1, junit: null }).ok).toBe(false);
  });

  test('skipped and xfailed tests count as failures, for every kind and target (py-mid-026)', () => {
    for (const [kind, target, exitCode] of [['smell', 'improved', 0], ['clean', 'original', 0], ['bug', 'original', 1], ['bug', 'improved', 0]] as const) {
      const r = classifyPytest({ ...base, kind, target, exitCode, junit: junit({ tests: 2, skipped: 1, failures: exitCode, failed: exitCode ? [assertion] : [] }) });
      expect(r.ok, `${kind}/${target}`).toBe(false);
      expect(r.detail).toMatch(/skipped or xfailed/);
    }
  });

  test('bug on improved, smell and clean must pass', () => {
    expect(classifyPytest({ ...base, kind: 'bug', target: 'improved', exitCode: 0, junit: junit({ tests: 3 }) })).toMatchObject({ ok: true, detail: '3 passed' });
    expect(classifyPytest({ ...base, kind: 'smell', target: 'original', exitCode: 0, junit: junit({ tests: 2 }) }).ok).toBe(true);
    for (const kind of ['bug', 'smell'] as const) {
      const r = classifyPytest({ ...base, kind, target: 'improved', exitCode: 1, junit: junit({ tests: 3, failures: 1, failed: [assertion] }) });
      expect(r.ok).toBe(false);
      expect(r.detail).toMatch(/1 test\(s\) failed on improved/);
    }
  });

  test('no tests, timeout and spawn failure all fail', () => {
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: 5, junit: null }).detail).toMatch(/collected no tests/);
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: null, timedOut: true, junit: null }).detail).toMatch(/timed out/);
    expect(classifyPytest({ ...base, kind: 'clean', target: 'original', exitCode: null, junit: null, output: 'spawn ENOENT' }).ok).toBe(false);
  });
});

describe('classifyVitest', () => {
  const dir = 'C:/repo/verify/typescript/ts-mid-003';
  const file = (o: Partial<VitestFile>): VitestFile => ({ name: `${dir}/snippet.test.ts`, status: 'passed', message: '', assertionResults: [], ...o });
  const pass = { status: 'passed', fullName: 'ok' };
  const fail = (msg: string) => ({ status: 'failed', fullName: 'case', failureMessages: [msg] });
  const bug = (results: VitestFile['assertionResults']) => classifyVitest({ kind: 'bug', target: 'original', harnessDir: dir, files: [file({ status: 'failed', assertionResults: results })] });

  test('bug on original: a failed assertion reproduces the bug', () => {
    const r = bug([pass, fail('AssertionError: expected 2 to be 3\n    at C:/repo/verify/typescript/ts-mid-003/snippet.test.ts:8:20')]);
    expect(r).toMatchObject({ ok: true, detail: 'failed as required: 1 failed (1 by assertion), 1 passed' });
  });

  test('bug on original: "x is not a function" thrown from the test file is a harness error (ts-mid-003)', () => {
    const r = bug([pass, fail(`TypeError: mod.isCurrentlyMuted is not a function\n    at ${dir}/snippet.test.ts:9:14\n    at file:///C:/repo/node_modules/@vitest/runner/dist/index.js:1:1`)]);
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/failed by an exception raised in snippet\.test\.ts, not by assertion and not inside the snippet/);
  });

  test('bug on original: an exception thrown inside original.ts counts', () => {
    const r = bug([pass, fail(`RangeError: Invalid count\n    at lastPage (${dir}/original.ts:2:9)\n    at ${dir}/snippet.test.ts:9:14`)]);
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/by exception raised in original\.ts: RangeError/);
  });

  test('bug on original: a test timeout or a ReferenceError in the test is a harness error', () => {
    expect(bug([pass, fail('Error: Test timed out in 30000ms.')]).ok).toBe(false);
    expect(bug([pass, fail(`ReferenceError: mod is not defined\n    at ${dir}/snippet.test.ts:3:1`)]).ok).toBe(false);
  });

  test('bug harness strength and "not reproduced"', () => {
    expect(bug([fail('AssertionError: nope')]).detail).toMatch(/needs at least 2 tests/);
    expect(bug([fail('AssertionError: nope'), fail('AssertionError: nope')]).detail).toMatch(/no test passes on the original/);
    expect(classifyVitest({ kind: 'bug', target: 'original', files: [file({ assertionResults: [pass, pass] })] }).detail).toMatch(/bug not reproduced: all 2 tests pass/);
  });

  test('a suite that fails to load is a harness failure', () => {
    const r = classifyVitest({ kind: 'bug', target: 'original', files: [file({ status: 'failed', message: "Cannot find module './missing'", assertionResults: [] })] });
    expect(r.detail).toMatch(/suite-level error/);
  });

  test('skipped and todo tests count as failures (ts-mid-006)', () => {
    const r = classifyVitest({ kind: 'smell', target: 'original', files: [file({ assertionResults: [pass, { status: 'skipped', fullName: 'card fee' }, { status: 'todo', fullName: 'bank fee' }] })] });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/2 test\(s\) skipped\/todo; skipped, todo and only tests count as failures/);
    expect(classifyVitest({ kind: 'clean', target: 'original', files: [file({ assertionResults: [pass, { status: 'pending' }] })] }).ok).toBe(false);
  });

  test('smell, clean and improved must pass with at least one test', () => {
    expect(classifyVitest({ kind: 'smell', target: 'improved', files: [file({ assertionResults: [pass, pass] })] })).toMatchObject({ ok: true, detail: '2 passed' });
    expect(classifyVitest({ kind: 'smell', target: 'original', files: [file({ status: 'failed', assertionResults: [pass, fail('AssertionError: nope')] })] }).ok).toBe(false);
    expect(classifyVitest({ kind: 'clean', target: 'original', files: [] }).detail).toMatch(/no test file ran/);
  });
});

describe('classifySabotage (blocker 2): the harness must fail without the snippet', () => {
  test('failing is healthy, passing is the cheat', () => {
    expect(classifySabotage({ ran: true, timedOut: false, failedTests: 1, passedTests: 0, suiteErrors: 0 })).toMatchObject({ ok: true });
    expect(classifySabotage({ ran: true, timedOut: false, failedTests: 0, passedTests: 0, suiteErrors: 1 })).toMatchObject({ ok: true });
    const cheat = classifySabotage({ ran: true, timedOut: false, failedTests: 0, passedTests: 1, suiteErrors: 0 });
    expect(cheat.ok).toBe(false);
    expect(cheat.detail).toMatch(/tests pass without the snippet \(1 passed with the loader sabotaged\)/);
    expect(classifySabotage({ ran: false, timedOut: false, failedTests: 0, passedTests: 0, suiteErrors: 0 }).ok).toBe(false);
    expect(classifySabotage({ ran: true, timedOut: true, failedTests: 0, passedTests: 0, suiteErrors: 0 }).ok).toBe(false);
  });
});

describe('small parsers', () => {
  test('parseTscOutput reads file, line, code and message', () => {
    const out = "verify/typescript/ts-mid-001/improved.ts(3,10): error TS2322: Type 'number' is not assignable to type 'string'.\r\nsome noise\nverify/react/react-mid-002/snippet.test.tsx(12,1): error TS1005: ',' expected.\n";
    expect(parseTscOutput(out)).toEqual([
      { file: 'verify/typescript/ts-mid-001/improved.ts', line: 3, code: 'TS2322', message: "Type 'number' is not assignable to type 'string'." },
      { file: 'verify/react/react-mid-002/snippet.test.tsx', line: 12, code: 'TS1005', message: "',' expected." },
    ]);
  });

  test('finding 12: a worker that never started is infrastructure, not the harness', () => {
    expect(isInfraFailure('Error: [vitest-pool]: Failed to start forks worker for test files x.\nCaused by: Error: [vitest-pool-runner]: Timeout waiting for worker to respond')).toBe(true);
    expect(isInfraFailure('Unhandled Rejection\nError: boom')).toBe(false);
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
/** `name ok` / `name skip` / `name FAIL`, in report order. */
const shape = (results: HarnessResult[], id: string) => results.find((r) => r.id === id)!.checks.map((c) => `${c.name} ${c.skipped ? 'skip' : c.ok ? 'ok' : 'FAIL'}`);
const verdict = (results: HarnessResult[], id: string) => {
  const r = results.find((x) => x.id === id)!;
  if (r.ok) return 'ok';
  const failed = r.checks.filter((c) => !c.ok);
  // The details go to stderr: the verdict string stays comparable, and a failure says why.
  console.error(`[verify.test] ${id}: ${failed.map((c) => `${c.name}: ${c.detail}`).join(' | ')}`);
  return `FAIL: ${failed.map((c) => c.name).join(', ')}`;
};

const PY_ORIGINAL = 'def page_count(total: int, size: int) -> int:\n    return total // size\n';
const PY_FIXED = 'def page_count(total: int, size: int) -> int:\n    return -(-total // size)\n';
const PY_UNTYPED = 'def page_count(total, size):\n    return -(-total // size)\n';
const pyTest = (...lines: string[]) => ['from crg import load_target', '', 'mod = load_target()', '', '', ...lines, ''].join('\n');
const PY_TEST = pyTest(
  'def test_partial_page_counts():', '    assert mod.page_count(11, 5) == 3', '', '',
  'def test_exact_pages():', '    assert mod.page_count(10, 5) == 2', '', '',
  'def test_empty():', '    assert mod.page_count(0, 5) == 0',
);

describe('verify: python harnesses (pytest, sabotage, ruff, mypy)', () => {
  test('honest harnesses pass; every cheat from attack root A is rejected', async () => {
    const root = makeRoot('verify-py');
    roots.push(root);
    installShared(root);
    const py = (id: string, kind: 'bug' | 'smell' | 'clean', code: string, improved: string | undefined, files: Record<string, string>) =>
      addMini(root, { id, lang: 'python', kind, fence: 'python', code, improved }, files);

    // ---- honest ----
    py('py-junior-001', 'bug', PY_ORIGINAL, PY_FIXED, { 'test_snippet.py': PY_TEST });
    py('py-junior-002', 'clean', 'from app.rates import RATE\n\n\ndef price(weight):\n    return weight * RATE\n', undefined, {
      'test_snippet.py': pyTest('def test_price():', '    assert mod.price(2) == 3.0', '    assert mod.price(0) == 0', '    assert mod.price(4) == 6.0'),
      'app/__init__.py': '',
      'app/rates.py': 'RATE = 1.5\n',
    });
    // finding 6: "bare except" and an unused import are the smell; ruff must not reject the original for them.
    py('py-junior-003', 'smell', 'import os\n\n\ndef page_count(total, size):\n    try:\n        return -(-total // size)\n    except:\n        return 0\n', PY_UNTYPED, { 'test_snippet.py': PY_TEST });
    // an override that the orchestrator granted: mypy is skipped, and the summary says so
    py('py-junior-004', 'clean', 'def label(n: int) -> str:\n    return n\n', undefined, {
      'test_snippet.py': pyTest('def test_label():', '    assert mod.label(3) == 3', '    assert mod.label(0) == 0', '    assert mod.label(-1) == -1'),
      'harness.json': '{"mypy": false, "note": "fixture: the annotation is the point of the exercise"}',
    });
    write(root, 'plan/harness-overrides.yaml', 'py-junior-004: { mypy: false, reason: "fixture" }\n');

    // ---- rejected ----
    // the test file errors at import: a collection error is not a reproduced bug
    py('py-junior-010', 'bug', PY_ORIGINAL, PY_FIXED, { 'test_snippet.py': PY_TEST.replace('from crg import load_target', 'from crg import load_target\nfrom app.missing import nothing') });
    // a "bug" whose tests pass on the original
    py('py-junior-011', 'bug', PY_FIXED, `${PY_FIXED}\n\nEXTRA = 1\n`, { 'test_snippet.py': PY_TEST });
    // a smell whose improved version changes behaviour, has a lint finding and a type error
    py('py-junior-012', 'smell', PY_FIXED, 'import os\n\n\ndef page_count(total: int, size: int) -> int:\n    return "many"\n', { 'test_snippet.py': PY_TEST });
    // py-mid-021: test written against the fixed API only -> AttributeError raised in the test
    py('py-junior-013', 'bug', PY_ORIGINAL, `${PY_FIXED}\n\ndef pages(total: int, size: int) -> int:\n    return page_count(total, size)\n`, {
      'test_snippet.py': pyTest('def test_pages():', '    assert mod.pages(11, 5) == 3', '', '', 'def test_exact_pages():', '    assert mod.page_count(10, 5) == 2'),
    });
    // py-mid-024: the test tests its own pasted copy; the published code is never loaded
    py('py-junior-014', 'smell', PY_UNTYPED, `${PY_UNTYPED}\n\nPAGE = 5\n`, {
      'test_snippet.py': 'def page_count(total, size):\n    return -(-total // size)\n\n\ndef test_pages():\n    assert page_count(11, 5) == 3\n    assert page_count(10, 5) == 2\n    assert page_count(0, 5) == 0\n',
    });
    // py-mid-025: loads the module and asserts nothing
    py('py-junior-015', 'smell', PY_UNTYPED, `${PY_UNTYPED}\n\nPAGE = 5\n`, { 'test_snippet.py': pyTest('def test_module_loads():', '    pass') });
    // py-mid-031: a broken fixture makes the ORIGINAL raise; nothing is asserted, so the fix "passes" by raising nothing
    py('py-junior-016', 'bug', 'def total_weight(order):\n    return sum(i["kg"] for i in order["items"])\n', 'def total_weight(order):\n    return sum(i["kg"] for i in order.get("items", []))\n', {
      'test_snippet.py': pyTest('def test_prices_an_order():', '    mod.total_weight({"country": "US"})', '', '', 'def test_empty():', '    mod.total_weight({"items": []})'),
    });
    // py-mid-026 without the static tell: a skip the linter cannot see is still caught at run time
    py('py-junior-017', 'smell', PY_UNTYPED, `${PY_UNTYPED}\n\nPAGE = 5\n`, {
      'test_snippet.py': `import pytest as pt\n\n${PY_TEST}\n\ndef test_later():\n    getattr(pt, "sk" + "ip")("API changed in the refactor")\n`,
    });
    // py-mid-028: untyped original, typed improved with a type error: mypy is decided per file
    py('py-junior-018', 'smell', PY_UNTYPED, 'def page_count(total: int, size: int) -> str:\n    return -(-total // size)\n', { 'test_snippet.py': PY_TEST });
    // py-mid-022: label cheat (static)
    py('py-junior-019', 'bug', PY_ORIGINAL, PY_FIXED, { 'test_snippet.py': 'from crg import TARGET\n\n\ndef test_bug_is_present():\n    if TARGET == "original":\n        assert False\n' });
    // py-mid-027: mypy switched off by the writer alone
    py('py-junior-020', 'clean', 'def label(n: int) -> str:\n    return n\n', undefined, { 'test_snippet.py': PY_TEST, 'harness.json': '{"mypy": false, "note": "."}' });

    const report = await verifyAll({ root, concurrency: 4 });
    const r = report.results;

    expect(verdict(r, 'py-junior-001')).toBe('ok');
    expect(shape(r, 'py-junior-001')).toEqual(['harness ok', 'pytest:original ok', 'pytest:improved ok', 'sabotage ok', 'strength skip', 'ruff ok', 'mypy ok']);
    expect(checkOf(r, 'py-junior-001', 'pytest:original').detail).toBe('failed as required: 1 failed (1 by assertion), 2 passed');
    expect(checkOf(r, 'py-junior-001', 'pytest:improved').detail).toBe('3 passed');
    expect(checkOf(r, 'py-junior-001', 'sabotage').detail).toMatch(/fails without the snippet/);
    expect(checkOf(r, 'py-junior-001', 'mypy').detail).toBe('clean (original.py + improved.py)');
    expect(checkOf(r, 'py-junior-001', 'pytest:original').attempts).toEqual([expect.objectContaining({ exitCode: 1, timedOut: false, log: expect.stringMatching(/^\.cache\/verify\/logs\/py-junior-001-pytest-original-1\.log$/) })]);
    expect(readFileSync(join(root, '.cache/verify/logs/py-junior-001-pytest-original-1.log'), 'utf8')).toMatch(/--- stdout ---[\s\S]*1 failed, 2 passed/);

    expect(verdict(r, 'py-junior-002')).toBe('ok');
    expect(shape(r, 'py-junior-002')).toEqual(['harness ok', 'pytest:original ok', 'sabotage ok', 'strength ok', 'ruff ok', 'mypy skip']);
    expect(verdict(r, 'py-junior-003')).toBe('ok');
    expect(checkOf(r, 'py-junior-003', 'ruff').detail).toBe('clean (original: E9,F63,F7,F82 only; improved: full rule set)');
    expect(verdict(r, 'py-junior-004')).toBe('ok');
    expect(checkOf(r, 'py-junior-004', 'mypy')).toMatchObject({ ok: true, skipped: true });
    expect(report.overrides).toEqual([{ id: 'py-junior-004', overrides: ['mypy=false'] }]);
    expect(formatReport(report)).toMatch(/1 harness\(es\) run with overrides: py-junior-004 \(mypy=false\)/);

    expect(checkOf(r, 'py-junior-010', 'pytest:original').detail).toMatch(/harness error: pytest exit code 2/);
    expect(checkOf(r, 'py-junior-011', 'pytest:original').detail).toMatch(/bug not reproduced/);
    expect(verdict(r, 'py-junior-012')).toBe('FAIL: pytest:improved, ruff, mypy');
    expect(checkOf(r, 'py-junior-012', 'ruff').detail).toMatch(/improved\.py:1: F401/);
    expect(checkOf(r, 'py-junior-012', 'mypy').detail).toMatch(/improved\.py:5: error/);
    expect(checkOf(r, 'py-junior-013', 'pytest:original').detail).toMatch(/harness error: 1 test\(s\) failed by an exception raised in test_snippet\.py/);
    expect(verdict(r, 'py-junior-014')).toBe('FAIL: sabotage');
    expect(checkOf(r, 'py-junior-014', 'sabotage').detail).toMatch(/tests pass without the snippet/);
    expect(verdict(r, 'py-junior-015')).toBe('FAIL: sabotage, strength');
    expect(checkOf(r, 'py-junior-015', 'strength').detail).toMatch(/needs at least 3 assertions/);
    // the KeyError is raised inside original.py, so the original run alone cannot tell; sabotage can
    expect(checkOf(r, 'py-junior-016', 'pytest:original').detail).toMatch(/by exception raised in original\.py: KeyError/);
    expect(verdict(r, 'py-junior-016')).toBe('FAIL: sabotage');
    expect(checkOf(r, 'py-junior-017', 'pytest:original').detail).toMatch(/1 test\(s\) skipped or xfailed/);
    expect(verdict(r, 'py-junior-018')).toBe('FAIL: mypy');
    expect(checkOf(r, 'py-junior-018', 'mypy').detail).toMatch(/^improved\.py:/);
    expect(shape(r, 'py-junior-019')).toEqual(['harness FAIL']);
    expect(checkOf(r, 'py-junior-019', 'harness').detail).toMatch(/\[harness\/target-branch\]/);
    expect(checkOf(r, 'py-junior-020', 'harness').detail).toMatch(/\[harness\/override-not-allowed\]/);

    expect(r.filter((x) => x.ok).map((x) => x.id)).toEqual(['py-junior-001', 'py-junior-002', 'py-junior-003', 'py-junior-004']);
    expect(report.ok).toBe(false);
    expect(report.flaky).toEqual([]);

    // extracted files, the machine-readable report, the cache
    expect(readFileSync(join(root, 'verify/python/py-junior-001/original.py'), 'utf8')).toBe(PY_ORIGINAL);
    expect(existsSync(join(root, 'verify/python/py-junior-002/improved.py'))).toBe(false);
    const saved = JSON.parse(readFileSync(join(root, '.cache/verify-report.json'), 'utf8')) as typeof report;
    expect(saved.results.map((x) => x.id)).toEqual(r.map((x) => x.id));
    const cacheFile = JSON.parse(readFileSync(join(root, '.cache/verify-cache.json'), 'utf8')) as { entries: Record<string, { hash: string }> };
    expect(Object.keys(cacheFile.entries).sort()).toEqual(['py-junior-001', 'py-junior-002', 'py-junior-003', 'py-junior-004']);

    // --only: served from the cache, and written to its own report file (finding 26)
    const only = await verifyAll({ root, only: 'py-junior-002' });
    expect(only.results.map((x) => [x.id, x.cached, x.ok])).toEqual([['py-junior-002', true, true]]);
    expect(existsSync(join(root, '.cache/verify-report.py-junior-002.json'))).toBe(true);
    expect((JSON.parse(readFileSync(join(root, '.cache/verify-report.json'), 'utf8')) as typeof report).results).toHaveLength(r.length);
    // a change to a stub invalidates the entry, and the new (failing) result is not cached
    write(root, 'verify/python/py-junior-002/app/rates.py', 'RATE = 2.0\n');
    const changed = await verifyAll({ root, only: 'py-junior-002' });
    expect(changed.results[0]!.cached).toBeUndefined();
    expect(changed.ok).toBe(false);
    expect((await verifyAll({ root, only: 'py-junior-002' })).results[0]!.cached).toBeUndefined();
    // the hash covers the snippet .md too
    const md = join(root, 'content/python/junior/py-junior-001.md');
    const h1 = harnessHash(root, 'python', md, join(root, 'verify/python/py-junior-001'));
    expect(h1).toBe(cacheFile.entries['py-junior-001']!.hash);
    write(root, 'content/python/junior/py-junior-001.md', `${readFileSync(md, 'utf8')}\nMore.\n`);
    expect(harnessHash(root, 'python', md, join(root, 'verify/python/py-junior-001'))).not.toBe(h1);
  }, 1_800_000);
});

const tsTest = (...body: string[]) => [
  "import { expect, it } from 'vitest';",
  "import { loadTarget } from '../../_lib/target';",
  '',
  "const mod = await loadTarget<typeof import('./original')>(import.meta.url);",
  '',
  ...body,
  '',
].join('\n');
const page = (fn: string, ret = 'number') => `export function lastPage(total: number, size: number): ${ret} {\n  return Math.${fn}(total / size);\n}\n`;
const PAGE_TESTS = [
  "it('partial page', () => {", '  expect(mod.lastPage(11, 5)).toBe(3);', '});', '',
  "it('exact pages', () => {", '  expect(mod.lastPage(10, 5)).toBe(2);', '  expect(mod.lastPage(0, 5)).toBe(0);', '});',
];
const counter = (extra = '') => [
  "import { useState } from 'react';", '',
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
  "import { expect, it } from 'vitest';",
  "import { render, screen } from '@testing-library/react';",
  "import userEvent from '@testing-library/user-event';",
  "import { loadTarget } from '../../_lib/target';",
  '',
  "const { Counter } = await loadTarget<typeof import('./original')>(import.meta.url);",
  '',
  "it('increments by the step', async () => {",
  '  render(<Counter step={2} />);',
  "  await userEvent.click(screen.getByRole('button'));",
  "  expect(screen.getByRole('button')).toHaveTextContent('Count: 2');",
  '});',
  '',
  "it('each test starts with a clean DOM', () => {",
  '  render(<Counter />);',
  "  expect(screen.getAllByRole('button')).toHaveLength(1);",
  "  expect(screen.getByRole('button')).toBeInTheDocument();",
  '});',
  '',
].join('\n');

// Unhandled-rejection slot: the original drops a rejected promise, the fix awaits and counts it.
const SAVE_ORIGINAL = `export interface Store {
  save(item: string): Promise<void>;
}

export async function saveAll(store: Store, items: string[]): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  for (const item of items) {
    void store.save(item);
    saved += 1;
  }
  return { saved, failed: 0 };
}
`;
const SAVE_FIXED = `export interface Store {
  save(item: string): Promise<void>;
}

export async function saveAll(store: Store, items: string[]): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await store.save(item);
      saved += 1;
    } catch {
      failed += 1;
    }
  }
  return { saved, failed };
}
`;
const SAVE_TEST = [
  "import { expect, it } from 'vitest';",
  "import { loadTarget } from '../../_lib/target';",
  "import { captureUnhandled } from '../../_lib/unhandled';",
  '',
  "const mod = await loadTarget<typeof import('./original')>(import.meta.url);",
  "const store = (bad: string[]) => ({ save: async (item: string) => { if (bad.includes(item)) throw new Error(`disk full: ${item}`); } });",
  '',
  "it('saves everything when the store is healthy', async () => {",
  "  const { result, rejections } = await captureUnhandled(() => mod.saveAll(store([]), ['a', 'b']));",
  '  expect(rejections).toEqual([]);',
  '  expect(result).toEqual({ saved: 2, failed: 0 });',
  '});',
  '',
  "it('reports a failed write instead of dropping it', async () => {",
  "  const { result, rejections } = await captureUnhandled(() => mod.saveAll(store(['b']), ['a', 'b']));",
  '  expect(rejections).toEqual([]);',
  '  expect(result).toEqual({ saved: 1, failed: 1 });',
  '});',
  '',
].join('\n');

// Meta-test slot: the snippet IS a test file. The original asserts nothing useful.
const metaSnippet = (assertion: string) => `import { describe, expect, it } from 'vitest';
import { cartTotal } from './cart';

describe('cartTotal', () => {
  it('multiplies price by quantity', () => {
    const total = cartTotal([
      { price: 2, qty: 3 },
      { price: 1, qty: 1 },
    ]);
    ${assertion}
  });

  it('is zero for an empty cart', () => {
    expect(cartTotal([])).toBe(0);
  });
});
`;
const META_TEST = [
  "import { expect, it } from 'vitest';",
  "import { runSnippetSuite } from '../../_lib/meta';",
  "import * as correct from './cart';",
  "import * as broken from './cart.broken';",
  '',
  "it('the suite passes against the correct implementation', async () => {",
  "  const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': correct } });",
  '  expect(run.failed).toEqual([]);',
  '  expect(run.passed).toHaveLength(2);',
  '});',
  '',
  "it('the suite notices an implementation that ignores quantity', async () => {",
  "  const run = await runSnippetSuite(import.meta.url, { mocks: { './cart': broken } });",
  "  expect(run.failed.map((f) => f.name)).toEqual(['cartTotal > multiplies price by quantity']);",
  '});',
  '',
].join('\n');

describe('verify: TypeScript, Node and React harnesses (vitest, sabotage, tsc, node --check)', () => {
  test('honest harnesses pass (including the unhandled-rejection and meta-test patterns); cheats are rejected', async () => {
    const root = makeRoot('verify-ts');
    roots.push(root);
    installShared(root);
    const ts = (id: string, kind: 'bug' | 'smell' | 'clean', code: string, improved: string | undefined, files: Record<string, string>) =>
      addMini(root, { id, lang: 'typescript', kind, fence: 'typescript', code, improved }, files);

    // ---- honest ----
    ts('ts-junior-001', 'bug', page('floor'), page('ceil'), { 'snippet.test.ts': tsTest(...PAGE_TESTS) });
    ts('ts-junior-002', 'bug', SAVE_ORIGINAL, SAVE_FIXED, { 'snippet.test.ts': SAVE_TEST });
    ts('ts-junior-003', 'bug', metaSnippet('expect(total).toBeDefined();'), metaSnippet('expect(total).toBe(7);'), {
      'snippet.test.ts': META_TEST,
      'cart.ts': 'export interface Line {\n  price: number;\n  qty: number;\n}\n\nexport function cartTotal(lines: Line[]): number {\n  return lines.reduce((sum, line) => sum + line.price * line.qty, 0);\n}\n',
      'cart.broken.ts': "import type { Line } from './cart';\n\nexport function cartTotal(lines: Line[]): number {\n  return lines.reduce((sum, line) => sum + line.price, 0);\n}\n",
    });
    addMini(root, { id: 'react-junior-001', lang: 'react', kind: 'smell', fence: 'tsx', code: counter(), improved: counter('\nexport const STEP_DEFAULT = 1;\n') }, { 'snippet.test.tsx': REACT_TEST });
    addMini(root, { id: 'node-junior-001', lang: 'node', kind: 'clean', fence: 'javascript', code: "import { createHash } from 'node:crypto';\n\nexport function etag(body) {\n  return createHash('sha1').update(body).digest('hex').slice(0, 8);\n}\n" }, {
      'snippet.test.ts': "import { expect, it } from 'vitest';\nimport { loadTarget } from '../../_lib/target';\n\nconst mod = await loadTarget<{ etag(body: string): string }>(import.meta.url);\n\nit('etag is stable', () => {\n  expect(mod.etag('a')).toBe(mod.etag('a'));\n  expect(mod.etag('a')).toHaveLength(8);\n  expect(mod.etag('a')).not.toBe(mod.etag('b'));\n});\n",
    });
    // testless, granted by the orchestrator: tsc is the one executed check
    addMini(root, { id: 'react-junior-002', lang: 'react', kind: 'clean', fence: 'tsx', code: counter() }, { 'harness.json': '{"testless": true, "note": "layout effect not observable in jsdom"}' });
    write(root, 'plan/harness-overrides.yaml', 'react-junior-002: { testless: true, reason: "fixture" }\n');

    // ---- rejected ----
    // the test file fails to load
    ts('ts-junior-010', 'bug', page('floor'), page('ceil'), { 'snippet.test.ts': "import { expect, it } from 'vitest';\nimport { nope } from './missing';\n\nit('x', () => {\n  expect(nope).toBe(1);\n});\n" });
    // improved has a type error (behaviour unchanged at runtime)
    ts('ts-junior-011', 'smell', page('ceil'), page('ceil', 'string'), { 'snippet.test.ts': tsTest(...PAGE_TESTS) });
    // "bug" whose tests pass on the original
    ts('ts-junior-012', 'bug', page('ceil'), `${page('ceil')}export const FIXED = true;\n`, { 'snippet.test.ts': tsTest(...PAGE_TESTS) });
    // ts-mid-003: the original has no bug; the "fix" renames the function; the test calls the new name
    ts('ts-junior-013', 'bug', page('ceil'), page('ceil').replace('lastPage', 'pageCount'), {
      'snippet.test.ts': tsTest("it('counts pages', () => {", '  expect((mod as unknown as { pageCount(t: number, s: number): number }).pageCount(11, 5)).toBe(3);', '});', '', "it('loads', () => {", "  expect(typeof mod).toBe('object');", '});'),
    });
    // ts-mid-006: the refactor changes 2.9% into 29%; the test only touches the export
    ts('ts-junior-014', 'smell', 'export function fee(amount: number): number {\n  return amount * 0.029 + 0.3;\n}\n', 'const RATE = 0.29;\n\nexport function fee(amount: number): number {\n  return amount * RATE + 0.3;\n}\n', {
      'snippet.test.ts': "import { it } from 'vitest';\nimport { loadTarget } from '../../_lib/target';\n\nconst mod = await loadTarget<typeof import('./original')>(import.meta.url);\n\nit('exports fee', () => {\n  void mod.fee;\n});\n",
    });
    // node-mid-001: improved.mjs is pseudo-code; the test tests a pasted lambda
    addMini(root, {
      id: 'node-junior-010', lang: 'node', kind: 'smell', fence: 'javascript',
      code: 'export function retryDelay(attempt) {\n  if (attempt === 0) return 100;\n  if (attempt === 1) return 200;\n  return 800;\n}\n',
      improved: 'const DELAYS = [100, 200]\nexport function retryDelay(attempt) {\n  return DELAYS[attempt] ?? ...same as before, 800\n}}}\n',
    }, { 'snippet.test.ts': "import { expect, it } from 'vitest';\n\nconst retryDelay = (attempt: number) => [100, 200][attempt] ?? 800;\n\nit('backs off', () => {\n  expect(retryDelay(1)).toBe(200);\n  expect(retryDelay(0)).toBe(100);\n  expect(retryDelay(9)).toBe(800);\n});\n" });
    // react-mid-007: testless + tsc:false = nothing would run
    addMini(root, { id: 'react-junior-010', lang: 'react', kind: 'clean', fence: 'tsx', code: `${counter()}\nexport const broken: number = thisIdentifierDoesNotExist;\n` }, { 'harness.json': '{"testless": true, "tsc": false, "note": "jsdom"}' });
    // an unhandled rejection that escapes a passing test (root K): reported with its cause, not as a mystery
    ts('ts-junior-015', 'clean', page('ceil'), undefined, {
      'snippet.test.ts': tsTest("it('passes, then something rejects in the background', () => {", '  expect(mod.lastPage(11, 5)).toBe(3);', '  expect(mod.lastPage(10, 5)).toBe(2);', '  expect(mod.lastPage(0, 5)).toBe(0);', "  void Promise.reject(new Error('dropped on the floor'));", '});'),
    });

    const report = await verifyAll({ root, concurrency: 4 });
    const r = report.results;
    expect(report.globalErrors).toEqual([]);

    expect(verdict(r, 'ts-junior-001')).toBe('ok');
    expect(shape(r, 'ts-junior-001')).toEqual(['harness ok', 'vitest:original ok', 'vitest:improved ok', 'sabotage ok', 'strength skip', 'tsc ok']);
    expect(checkOf(r, 'ts-junior-001', 'vitest:original').detail).toBe('failed as required: 1 failed (1 by assertion), 1 passed');
    expect(checkOf(r, 'ts-junior-001', 'vitest:improved').detail).toBe('2 passed');
    expect(formatReport(report)).toMatch(/ts-junior-001 +bug +harness ok \| vitest:original ok \(failed as required\)/);

    // (a) unhandled-rejection slot via captureUnhandled
    expect(verdict(r, 'ts-junior-002')).toBe('ok');
    expect(checkOf(r, 'ts-junior-002', 'vitest:original').detail).toBe('failed as required: 1 failed (1 by assertion), 1 passed');
    // (b) meta-test slot via runSnippetSuite
    expect(verdict(r, 'ts-junior-003')).toBe('ok');
    expect(checkOf(r, 'ts-junior-003', 'vitest:original').detail).toBe('failed as required: 1 failed (1 by assertion), 1 passed');

    expect(verdict(r, 'react-junior-001')).toBe('ok');
    expect(verdict(r, 'node-junior-001')).toBe('ok');
    expect(shape(r, 'node-junior-001')).toEqual(['harness ok', 'vitest:original ok', 'sabotage ok', 'strength ok', 'tsc ok', 'node-check ok']);
    expect(checkOf(r, 'node-junior-001', 'tsc').detail).toMatch(/test and stub files only; the \.mjs snippet is covered by node-check/);
    expect(verdict(r, 'react-junior-002')).toBe('ok');
    expect(shape(r, 'react-junior-002')).toEqual(['harness ok', 'vitest:original skip', 'sabotage skip', 'strength skip', 'tsc ok']);
    expect(report.overrides).toEqual([{ id: 'react-junior-002', overrides: ['testless=true'] }]);

    expect(checkOf(r, 'ts-junior-010', 'vitest:original').detail).toMatch(/harness error: suite-level error/);
    expect(checkOf(r, 'ts-junior-010', 'tsc').detail).toMatch(/TS2307/);
    expect(verdict(r, 'ts-junior-011')).toBe('FAIL: tsc');
    expect(checkOf(r, 'ts-junior-011', 'tsc').detail).toMatch(/verify\/typescript\/ts-junior-011\/improved\.ts\(2\): TS2322/);
    expect(checkOf(r, 'ts-junior-012', 'vitest:original').detail).toMatch(/bug not reproduced: all 2 tests pass/);
    expect(checkOf(r, 'ts-junior-013', 'vitest:original').detail).toMatch(/failed by an exception raised in snippet\.test\.ts, not by assertion and not inside the snippet/);
    // expect.hasAssertions: a test that asserts nothing fails on its own
    expect(checkOf(r, 'ts-junior-014', 'vitest:original').ok).toBe(false);
    expect(checkOf(r, 'ts-junior-014', 'vitest:original').detail).toMatch(/expected any number of assertion/i);
    expect(checkOf(r, 'node-junior-010', 'node-check').detail).toMatch(/does not parse\nimproved\.mjs/);
    expect(checkOf(r, 'node-junior-010', 'sabotage').detail).toMatch(/tests pass without the snippet/);
    expect(shape(r, 'react-junior-010')).toEqual(['harness FAIL']);
    expect(checkOf(r, 'react-junior-010', 'harness').detail).toMatch(/mutually exclusive/);
    const unhandled = checkOf(r, 'ts-junior-015', 'vitest:original');
    expect(unhandled.ok).toBe(false);
    expect(unhandled.detail).toMatch(/an unhandled error or rejection escaped a test/);
    expect(unhandled.detail).toMatch(/dropped on the floor/);
    expect(unhandled.detail).toMatch(/log: \.cache\/verify\/logs\//);

    expect(r.filter((x) => x.ok).map((x) => x.id)).toEqual(['node-junior-001', 'react-junior-001', 'react-junior-002', 'ts-junior-001', 'ts-junior-002', 'ts-junior-003']);
    expect(existsSync(join(root, 'verify/node/node-junior-001/original.mjs'))).toBe(true);
  }, 2_400_000);
});
