// Every validator rule has at least one fixture that makes it fire. Fixtures are mutated copies of
// the gold snippet written to temp roots under .cache/tmp-tests (never into content/).
import { afterAll, describe, expect, test } from 'vitest';
import type { Issue } from '../lib/parse.ts';
import { main, validateAll } from '../validate.ts';
import { GOLD_MD, GOLD_SLOT, goldRoot, removeRoot, sub, write } from './helpers.ts';

const roots: string[] = [];
afterAll(() => roots.forEach(removeRoot));

type Mutate = (md: string) => string;
function run(mutate: Mutate = (md) => md, opts: Parameters<typeof goldRoot>[1] = {}): Issue[] {
  const root = goldRoot(mutate, opts);
  roots.push(root);
  return validateAll({ root }).issues;
}
const errorsOf = (issues: Issue[]) => issues.filter((i) => i.level === 'error').map((i) => i.rule);
const warnsOf = (issues: Issue[]) => issues.filter((i) => i.level === 'warn').map((i) => i.rule);

const CODE_START = GOLD_MD.indexOf('```python\n') + '```python\n'.length;
const CODE_END = GOLD_MD.indexOf('\n```\n\n## Questions');
/** Apply a change to the `## Code` block only. */
const inCode = (fn: (code: string) => string): Mutate => (md) => md.slice(0, CODE_START) + fn(md.slice(CODE_START, CODE_END)) + md.slice(CODE_END);

const toBug: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: bug');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  md = sub(md, 'bug_class: null', 'bug_class: off-by-one');
  md = sub(md, '- L6-20 | smell |', '- L6-20 | bug |'); // a bug snippet needs a bug-severity comment
  return sub(md, '### Improved version', '### Fixed version');
};
const toClean: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: clean');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  return sub(md, '### Improved version', '### What makes this good');
};
const then = (...fns: Mutate[]): Mutate => (md) => fns.reduce((acc, fn) => fn(acc), md);

describe('baselines', () => {
  test('the gold snippet is valid (no plan: one warning)', () => {
    const issues = run();
    expect(errorsOf(issues)).toEqual([]);
    expect(warnsOf(issues)).toEqual(['plan/missing']);
  });

  test('the gold snippet matches its slot, extra slot fields are tolerated', () => {
    const issues = run(undefined, { plan: GOLD_SLOT });
    expect(issues).toEqual([]);
  });

  test('a `slots:` wrapper is accepted too', () => {
    expect(run(undefined, { plan: `slots:\n${GOLD_SLOT.replace(/^/gm, '  ')}` })).toEqual([]);
  });

  test('bug and clean variants of the gold snippet are valid', () => {
    expect(errorsOf(run(toBug))).toEqual([]);
    expect(errorsOf(run(toClean))).toEqual([]);
  });

  test('all errors are reported, not just the first', () => {
    const issues = run(then(
      (md) => sub(md, 'level: mid', 'level: expert'),
      (md) => sub(md, '- L31 | question', '- L99 | question'),
      (md) => sub(md, 'answer: 28', 'answer: 99'),
      (md) => sub(md, '### Takeaways', '### Lessons'),
    ));
    expect(errorsOf(issues)).toEqual(expect.arrayContaining(['front/enum', 'review/range', 'line/range', 'writeup/sections']));
  });

  test('main() exits non-zero on errors and zero on a valid library', async () => {
    const bad = goldRoot((md) => sub(md, 'answer: 28', 'answer: 99'));
    const good = goldRoot();
    roots.push(bad, good);
    const log = console.log;
    console.log = () => {};
    try {
      expect(await main(['--root', bad])).toBe(1);
      expect(await main(['--root', good])).toBe(0);
    } finally {
      console.log = log;
    }
  });
});

describe('each rule fires', () => {
  const cases: [rule: string, name: string, mutate: Mutate, opts?: Parameters<typeof goldRoot>[1]][] = [
    // ---- front matter ----
    ['front/required', 'missing field', (md) => sub(md, 'domain: shipping\n', '')],
    ['front/required', 'missing headline', (md) => sub(md, /headline: .*\n/, '')],
    ['front/enum', 'bad level', (md) => sub(md, 'level: mid', 'level: expert')],
    ['front/enum', 'bad lang', (md) => sub(md, 'lang: python', 'lang: ruby')],
    ['front/enum', 'bad kind', (md) => sub(md, 'kind: smell', 'kind: refactor')],
    ['front/enum', 'bad topic', (md) => sub(md, 'topic: refactoring', 'topic: style')],
    ['front/type', 'est_minutes not a number', (md) => sub(md, 'est_minutes: 6', 'est_minutes: six')],
    ['front/type', 'empty title', (md) => sub(md, 'title: Shipping cost calculator', 'title: ""')],
    ['front/type', 'tags not a list', (md) => sub(md, /tags: \[.*\]/, 'tags: flag-argument')],
    ['front/type', 'bug_class not kebab', then(toBug, (md) => sub(md, 'bug_class: off-by-one', 'bug_class: Off By One'))],
    ['front/tags', 'tag not kebab-case', (md) => sub(md, /tags: \[.*\]/, 'tags: [Flag_Argument]')],
    ['front/tags', 'too many tags', (md) => sub(md, /tags: \[.*\]/, 'tags: [a, b, c, d, e, f, g]')],
    ['front/domain', 'domain not kebab-case', (md) => sub(md, 'domain: shipping', 'domain: Shipping And Returns')],
    // ---- id ----
    ['id/format', 'id shape', (md) => sub(md, 'id: py-mid-017', 'id: py-mid-17')],
    ['id/path', 'id differs from file name', (md) => sub(md, 'id: py-mid-017', 'id: py-mid-018')],
    ['id/path', 'file under the wrong level directory', (md) => md, { path: 'content/python/senior/py-mid-017.md' }],
    ['id/path', 'file under the wrong lang directory', (md) => md, { path: 'content/node/mid/py-mid-017.md' }],
    ['id/path', 'file not nested lang/level', (md) => md, { path: 'content/py-mid-017.md' }],
    ['id/range', 'senior ids stop at 050', (md) => sub(sub(md, 'level: mid', 'level: senior'), 'id: py-mid-017', 'id: py-senior-051'), { path: 'content/python/senior/py-senior-051.md' }],
    ['id/range', 'mid ids stop at 075', (md) => sub(md, 'id: py-mid-017', 'id: py-mid-076'), { path: 'content/python/mid/py-mid-076.md' }],
    ['id/range', 'ids start at 001', (md) => sub(md, 'id: py-mid-017', 'id: py-mid-000'), { path: 'content/python/mid/py-mid-000.md' }],
    ['id/lang-level', 'id prefix vs lang', (md) => sub(md, 'lang: python', 'lang: typescript')],
    ['id/lang-level', 'id track vs level', (md) => sub(md, 'level: mid', 'level: senior')],
    // ---- slot plan ----
    ['plan/unknown-id', 'id not in the plan', (md) => md, { plan: GOLD_SLOT.replace('py-mid-017', 'py-mid-018') }],
    ['plan/mismatch', 'kind', (md) => md, { plan: GOLD_SLOT.replace('kind: smell', 'kind: bug') }],
    ['plan/mismatch', 'topic', (md) => md, { plan: GOLD_SLOT.replace('topic: refactoring', 'topic: logic') }],
    ['plan/mismatch', 'lang', (md) => md, { plan: GOLD_SLOT.replace('lang: python', 'lang: node') }],
    ['plan/mismatch', 'level', (md) => md, { plan: GOLD_SLOT.replace('level: mid', 'level: junior') }],
    ['plan/mismatch', 'domain', (md) => md, { plan: GOLD_SLOT.replace('domain: shipping', 'domain: inventory') }],
    ['plan/mismatch', 'length bucket', (md) => md, { plan: GOLD_SLOT.replace('length: short', 'length: medium') }],
    ['plan/mismatch', 'questions required but absent', (md) => md.slice(0, md.indexOf('## Questions')) + md.slice(md.indexOf('## Review')), { plan: GOLD_SLOT }],
    ['plan/mismatch', 'questions present but slot says none', (md) => md, { plan: GOLD_SLOT.replace('questions: true', 'questions: false') }],
    ['plan/primary', 'slot primary smell is not the first smell', (md) => md, { plan: GOLD_SLOT.replace('[Flag Argument, Repeated Switches]', '[Repeated Switches, Flag Argument]') }],
    ['plan/primary', 'slot primary smell not listed', (md) => md, { plan: GOLD_SLOT.replace('[Flag Argument, Repeated Switches]', '[Flag Argument, Deep Nesting]') }],
    ['plan/typed', 'slot says typed, code is not', (md) => md, { plan: `${GOLD_SLOT}  typed: true\n` }],
    ['plan/unreadable', 'plan is not a slot list', (md) => md, { plan: 'title: not a plan\n' }],
    // ---- code ----
    ['code/fence-lang', 'fence language not allowed for the lang', (md) => sub(md, '## Code\n\n```python', '## Code\n\n```py')],
    ['code/line-count', 'too short', inCode((code) => code.split('\n').slice(0, 5).join('\n'))],
    ['code/line-count', 'too long', inCode((code) => `${code}\n${Array.from({ length: 280 }, (_, i) => `x${i} = ${i}`).join('\n')}`)],
    ['code/blank-edge', 'leading blank line', inCode((code) => `\n${code}`)],
    // ---- questions ----
    ['questions/numbering', 'not numbered from 1 in order', (md) => sub(md, '### Q2 line', '### Q4 line')],
    ['questions/type', 'unknown type', (md) => sub(md, '### Q2 line', '### Q2 essay')],
    ['questions/prompt', 'no prompt', (md) => sub(md, 'Which line restates a business rule that already appears elsewhere in the function?\n', '')],
    ['questions/explanation', 'no explanation', (md) => sub(md, /> Line 28 repeats.*\n/, '')],
    ['questions/answer', 'short without answer', (md) => sub(md, /answer: Move the rates.*\n/, '')],
    ['questions/answer', 'mcq with answer line', (md) => sub(md, '- [ ] $5.00 flat\n', '- [ ] $5.00 flat\nanswer: 2\n')],
    ['questions/options', 'line question with options', (md) => sub(md, 'answer: 28\n', '- [x] 28\nanswer: 28\n')],
    ['questions/count', 'empty Questions section', (md) => md.slice(0, md.indexOf('### Q1 mcq')) + md.slice(md.indexOf('## Review'))],
    ['mcq/options-count', 'two options', (md) => sub(sub(md, '- [ ] The full standard US rate\n', ''), '- [ ] $5.00 flat\n', '')],
    ['mcq/options-count', 'six options', (md) => sub(md, '- [ ] $5.00 flat\n', '- [ ] $5.00 flat\n- [ ] $6.00 flat\n- [ ] $7.00 flat\n')],
    ['mcq/one-correct', 'two correct', (md) => sub(md, '- [ ] The full standard US rate', '- [x] The full standard US rate')],
    ['mcq/one-correct', 'none correct', (md) => sub(md, '- [x] Nothing', '- [ ] Nothing')],
    ['multi/correct', 'multi with no correct option', (md) => sub(sub(md, '### Q1 mcq', '### Q1 multi'), '- [x] Nothing', '- [ ] Nothing')],
    ['line/range', 'line answer past the end', (md) => sub(md, 'answer: 28', 'answer: 32')],
    ['line/range', 'line answer 0', (md) => sub(md, 'answer: 28', 'answer: 0')],
    ['line/start-end', 'line answer reversed', (md) => sub(md, 'answer: 28', 'answer: 28-20')],
    ['line/answer-format', 'line answer not a number', (md) => sub(md, 'answer: 28', 'answer: the second free-shipping check')],
    ['bug/line-question', 'bug with questions but no line question', then(toBug, (md) => sub(sub(md, '### Q2 line', '### Q2 short'), 'answer: 28', 'answer: Line 28'))],
    // ---- review ----
    ['review/count', 'two comments', (md) => md.slice(0, md.indexOf('- L6-20 | smell')) + md.slice(md.indexOf('## Write-up'))],
    ['review/count', 'nine comments', (md) => sub(md, '- L23 | smell |', '- L5 | nit | One.\n- L5 | nit | Two.\n- L23 | smell |')],
    ['review/severity', 'unknown severity', (md) => sub(md, '- L2-4 | design |', '- L2-4 | major |')],
    ['review/range', 'range past the end', (md) => sub(md, '- L31 | question', '- L32 | question')],
    ['review/range', 'range starts at 0', (md) => sub(md, '- L1 | smell', '- L0 | smell')],
    ['review/start-end', 'start after end', (md) => sub(md, '- L2-4 | design', '- L4-2 | design')],
    // ---- write-up ----
    ['writeup/sections', 'renamed subsection', (md) => sub(md, '### Takeaways', '### Lessons')],
    ['writeup/sections', 'missing subsection', (md) => md.slice(0, md.indexOf('### Go deeper'))],
    ['writeup/sections', 'out of order', (md) => sub(sub(md, '### What to notice', '### TMP'), '### Why it matters', '### What to notice').replace('### TMP', '### Why it matters')],
    ['writeup/sections', 'wrong fourth name for the kind', (md) => sub(md, '### Improved version', '### Fixed version')],
    ['writeup/empty', 'empty subsection', (md) => md.slice(0, md.indexOf('- Martin Fowler'))],
    ['writeup/words', 'too many words for mid', (md) => sub(md, '### Why it matters\n', `### Why it matters\n${Array.from({ length: 60 }, (_, i) => `Filler sentence number ${i} has seven words.`).join(' ')}\n\n`)],
    ['writeup/words', 'the ceiling follows the track (a mid-sized write-up in a junior slot)', (md) => sub(md, '### Why it matters\n', `### Why it matters\n${Array.from({ length: 12 }, (_, i) => `Extra sentence number ${i} has seven words.`).join(' ')}\n\n`).replace('level: mid', 'level: junior').replace('id: py-mid-017', 'id: py-junior-017'), { path: 'content/python/junior/py-junior-017.md' }],
    // ---- kind rules ----
    ['kind/smell-fields', 'smell without smells', (md) => sub(md, /smells: \[.*\]/, 'smells: []')],
    ['kind/smell-fields', 'smell without refactorings', (md) => sub(md, /refactorings: \[.*\]/, 'refactorings: []')],
    ['kind/smell-catalog', 'smell not in the catalog', (md) => sub(md, /smells: \[.*\]/, 'smells: [Flag Argument, Spaghetti Code]')],
    ['kind/smell-catalog', "another language's smell", (md) => sub(md, /smells: \[.*\]/, 'smells: [prop drilling]')],
    ['kind/refactoring-catalog', 'refactoring not in the catalog', (md) => sub(md, /refactorings: \[.*\]/, 'refactorings: [Tidy Up]')],
    ['kind/non-smell-smells', 'clean snippet naming smells', then(toClean, (md) => sub(md, 'smells: []', 'smells: [Flag Argument]'))],
    ['kind/bug-class', 'bug without bug_class', then(toBug, (md) => sub(md, 'bug_class: off-by-one', 'bug_class: null'))],
    ['kind/bug-class', 'smell with bug_class', (md) => sub(md, 'bug_class: null', 'bug_class: off-by-one')],
    ['kind/improved-code', 'bug without a fixed code block', then(toBug, (md) => md.slice(0, md.indexOf('```python\nfrom dataclasses')) + md.slice(md.indexOf('### Takeaways')))],
    ['kind/improved-code', 'smell without an improved code block', (md) => md.slice(0, md.indexOf('```python\nfrom dataclasses')) + md.slice(md.indexOf('### Takeaways'))],
    ['kind/improved-lang', 'improved block in another fence language', (md) => sub(md, '```python\nfrom dataclasses', '```py\nfrom dataclasses')],
    ['kind/improved-identical', 'improved equals original', (md) => md.slice(0, md.indexOf('```python\nfrom dataclasses')) + '```python\n' + md.slice(CODE_START, CODE_END) + '\n```\n\n' + md.slice(md.indexOf('### Takeaways'))],
    ['kind/clean-praise', 'clean without praise', then(toClean, (md) => sub(md, '- L1-31 | praise |', '- L1-31 | nit |'))],
    // ---- harness ----
    ['harness/dir', 'no harness directory', (md) => md, { harness: false }],
    // ---- tells ----
    ['tell/comment', 'TODO comment', inCode((code) => sub(code, '    total_weight = 0\n', '    total_weight = 0  # TODO fix\n'))],
    ['tell/comment', '"careful" comment', inCode((code) => sub(code, '    if is_member:\n', '    if is_member:  # careful here\n'))],
    ['tell/comment', '"bug" in a docstring', inCode((code) => sub(code, '    total_weight = 0\n', '    """Known bug: members."""\n'))],
    ['tell/identifier', 'buggy_total', inCode((code) => code.replaceAll('total_weight', 'buggy_total'))],
    ['tell/identifier', 'camelCase buggyTotal', inCode((code) => code.replaceAll('total_weight', 'buggyTotal'))],
    ['tell/identifier', 'hack in a name', inCode((code) => code.replaceAll('is_member', 'member_hack'))],
    ['tell/title', 'smell name in the title', (md) => sub(md, 'title: Shipping cost calculator', 'title: Flag arguments in shipping')],
    ['tell/title', 'tag in the title', (md) => sub(md, 'title: Shipping cost calculator', 'title: Shipping calculator with magic literals')],
    ['tell/title', 'bug_class in the title', then(toBug, (md) => sub(md, 'title: Shipping cost calculator', 'title: Off-by-one in shipping weights'))],
    ['tell/title', 'two bug_class words in the title', then(toBug, (md) => sub(sub(md, 'bug_class: off-by-one', 'bug_class: stale-closure'), 'title: Shipping cost calculator', 'title: Closure over a stale rate table'))],
    ['tell/title', 'generic tell word', (md) => sub(md, 'title: Shipping cost calculator', 'title: Broken shipping calculator')],
  ];

  test.each(cases)('%s: %s', (rule, _name, mutate, opts) => {
    expect(errorsOf(run(mutate, opts))).toContain(rule);
  });

  test('parse errors fail validation too', () => {
    expect(errorsOf(run((md) => sub(md, '- L23 | smell |', '- Line 23: smell:')))).toContain('parse/review-line');
    expect(errorsOf(run((md) => sub(md, '## Review\n', '## Reviews\n')))).toContain('parse/section-missing');
  });

  test('harness/test-file: harness directory without a test', () => {
    const root = goldRoot(undefined, { harness: false });
    roots.push(root);
    write(root, 'verify/python/py-mid-017/NOTES.md', 'no test yet\n');
    expect(errorsOf(validateAll({ root }).issues)).toContain('harness/test-file');
  });

  test('harness/json: override without a note, bad JSON, wrong language', () => {
    for (const json of ['{"mypy": false}', '{"mypy": false, "note": ""}', '{"mypy": false, "note": "n/a"}', '{not json', '{"testless": true, "note": "x"}', '{"tsc": false, "note": "x"}', '{"mypy": "no", "note": "x"}']) {
      const root = goldRoot();
      roots.push(root);
      write(root, 'verify/python/py-mid-017/harness.json', json);
      expect(errorsOf(validateAll({ root }).issues), json).toContain('harness/json');
    }
    const ok = goldRoot();
    roots.push(ok);
    // A well-formed override still fails until the orchestrator grants it in plan/harness-overrides.yaml ...
    write(ok, 'verify/python/py-mid-017/harness.json', '\uFEFF{"mypy": false, "note": "Django stubs are not installed"}');
    expect(errorsOf(validateAll({ root: ok }).issues)).toEqual(['harness/override-not-allowed']);
    // ... and passes once it is granted (a UTF-8 BOM in harness.json is fine).
    write(ok, 'plan/harness-overrides.yaml', 'py-mid-017: { mypy: false, reason: "no Django stubs" }\n');
    expect(errorsOf(validateAll({ root: ok }).issues)).toEqual([]);
    // testless and tsc:false together would leave nothing checked.
    write(ok, 'verify/python/py-mid-017/harness.json', '{"testless": true, "tsc": false, "note": "nothing can be observed here"}');
    expect(errorsOf(validateAll({ root: ok }).issues)).toContain('harness/json');
  });

  test('id/duplicate: two files with the same id', () => {
    const root = goldRoot();
    roots.push(root);
    write(root, 'content/python/mid/py-mid-018.md', GOLD_MD);
    expect(errorsOf(validateAll({ root }).issues)).toContain('id/duplicate');
  });
});

describe('writeup/key-idea (A11)', () => {
  const LONG = '- ' + Array.from({ length: 31 }, (_, i) => `word${i}`).join(' ') + '.';
  test('a first takeaway over 30 words warns, never errors', () => {
    const issues = run((md) => sub(md, /^- Boolean parameters .*$/m, LONG));
    expect(errorsOf(issues)).toEqual([]);
    expect(warnsOf(issues)).toContain('writeup/key-idea');
    expect(issues.find((i) => i.rule === 'writeup/key-idea')!.message).toMatch(/found 31/);
  });

  test('exactly 30 words is fine, and only the first bullet counts', () => {
    const thirty = '- ' + Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ') + '.';
    expect(warnsOf(run((md) => sub(md, /^- Boolean parameters .*$/m, thirty)))).not.toContain('writeup/key-idea');
    expect(warnsOf(run((md) => sub(md, /^- When branches differ .*$/m, LONG)))).not.toContain('writeup/key-idea');
  });
});

describe('warn-level findings do not fail the build', () => {
  const warnCases: [rule: string, name: string, mutate: Mutate, opts?: Parameters<typeof goldRoot>[1]][] = [
    ['tell/comment', '"wrong" in a comment', inCode((code) => sub(code, '    if is_member:\n', '    if is_member:  # reject when the tier is wrong\n'))],
    ['tell/identifier', 'broken_links identifier', inCode((code) => code.replaceAll('total_weight', 'broken_links'))],
    ['tell/title', 'one bug_class word in the title', then(toBug, (md) => sub(sub(md, 'bug_class: off-by-one', 'bug_class: cache-invalidation'), 'title: Shipping cost calculator', 'title: Shipping rate cache'))],
    ['front/unknown-field', 'extra front matter field', (md) => sub(md, 'est_minutes: 6', 'est_minutes: 6\nauthor: me')],
    ['front/domain', 'domain outside the pool (no plan)', (md) => sub(md, 'domain: shipping', 'domain: gardening')],
  ];
  test.each(warnCases)('%s: %s', (rule, _name, mutate, opts) => {
    const issues = run(mutate, opts);
    expect(warnsOf(issues)).toContain(rule);
    expect(errorsOf(issues)).toEqual([]);
  });

  test('ordinary identifiers and strings are not tells', () => {
    const issues = run(inCode((code) => code.replaceAll('total_weight', 'debug_weight')));
    expect(issues.filter((i) => i.rule.startsWith('tell/'))).toEqual([]);
    const strings = run(inCode((code) => sub(code, 'order["country"] == "US":', 'order["country"] == "TODO: wrong bug":')));
    expect(strings.filter((i) => i.rule.startsWith('tell/'))).toEqual([]);
  });

  test('a tag that only repeats the domain is not a title tell', () => {
    const issues = run((md) => sub(md, /tags: \[.*\]/, 'tags: [shipping, flag-argument]'));
    expect(issues.filter((i) => i.rule === 'tell/title')).toEqual([]);
  });
});

describe('scaled id range (docs/amendments.md A1)', () => {
  test('py-mid-075 is a valid id', () => {
    const issues = run((md) => sub(md, 'id: py-mid-017', 'id: py-mid-075'), { path: 'content/python/mid/py-mid-075.md', harness: false });
    expect(errorsOf(issues)).toEqual(['harness/dir']);
  });
});

describe('--only', () => {
  test('narrows to an id, a lang or lang/level', () => {
    const root = goldRoot();
    roots.push(root);
    expect(validateAll({ root, only: 'py-mid-017' }).checked).toBe(1);
    expect(validateAll({ root, only: 'python' }).checked).toBe(1);
    expect(validateAll({ root, only: 'python/mid' }).checked).toBe(1);
    expect(validateAll({ root, only: 'python/senior' }).checked).toBe(0);
    expect(validateAll({ root, only: 'react' }).checked).toBe(0);
  });
});
