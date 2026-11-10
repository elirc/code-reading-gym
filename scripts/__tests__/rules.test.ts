// Regression tests for the red-team review (review/council/pipeline.md): validator holes, tell
// lints in every language, harness static rules, formatter stability. One fixture per attack case.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { checkFormat } from '../lib/format.ts';
import { lintHarness } from '../lib/harness.ts';
import { type Issue, parseSnippet } from '../lib/parse.ts';
import { mdFacts, plainKey } from '../lib/prose.ts';
import { tokenize } from '../lib/tokenize.ts';
import { numbered } from '../lines.ts';
import { tellLints, validateAll } from '../validate.ts';
import { GOLD_MD, GOLD_SLOT, addMini, goldRoot, makeRoot, miniSnippet, removeRoot, sub, write } from './helpers.ts';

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
const then = (...fns: Mutate[]): Mutate => (md) => fns.reduce((acc, fn) => fn(acc), md);

const CODE_START = GOLD_MD.indexOf('```python\n') + '```python\n'.length;
const CODE_END = GOLD_MD.indexOf('\n```\n\n## Questions');
const ORIGINAL = GOLD_MD.slice(CODE_START, CODE_END);
const inCode = (fn: (code: string) => string): Mutate => (md) => md.slice(0, CODE_START) + fn(md.slice(CODE_START, CODE_END)) + md.slice(CODE_END);
const IMPROVED_AT = '```python\nfrom dataclasses';
const replaceImproved = (code: string): Mutate => (md) => `${md.slice(0, md.indexOf(IMPROVED_AT))}\`\`\`python\n${code}\n\`\`\`\n\n${md.slice(md.indexOf('### Takeaways'))}`;
const toBugNoSeverity: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: bug');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  md = sub(md, 'bug_class: null', 'bug_class: off-by-one');
  return sub(md, '### Improved version', '### Fixed version');
};
const toBug: Mutate = then(toBugNoSeverity, (md) => sub(md, '- L6-20 | smell |', '- L6-20 | bug |'));
const toClean: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: clean');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  return sub(md, '### Improved version', '### What makes this good');
};
const line = (md: string, startsWith: string, replacement: string) => sub(md, new RegExp(`^${startsWith.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'm'), replacement);
const dropNotice: Mutate = (md) => md.slice(0, md.indexOf('Notice also what you did not')) + md.slice(md.indexOf('### Why it matters'));

describe('finding 15: validator holes', () => {
  const cases: [rule: string, name: string, mutate: Mutate, opts?: Parameters<typeof goldRoot>[1]][] = [
    ['multi/all-correct', 'multi with every option correct', (md) => sub(md, '### Q1 mcq', '### Q1 multi').replace(/- \[ \] /g, '- [x] ')],
    ['questions/options', 'options that differ only in Markdown and punctuation', (md) => sub(md, '- [ ] $5.00 flat', '- [ ] **Nothing**.')],
    ['line/span', 'line answer covering more than 5 lines', (md) => sub(md, 'answer: 28', 'answer: 22-29')],
    ['line/span', 'line answer covering the whole file', (md) => sub(md, 'answer: 28', 'answer: 1-31')],
    ['line/blank', 'line answer on a blank line', (md) => sub(md, 'answer: 28', 'answer: 5')],
    ['review/blank', 'review range ending on a blank line', (md) => sub(md, '- L2-4 | design', '- L2-5 | design')],
    ['review/blank', 'review comment on a blank line', (md) => sub(md, '- L23 | smell', '- L21 | smell')],
    ['questions/explanation-short', 'one-word explanation', (md) => line(md, '> Line 28 repeats', '> Duplicate.')],
    ['questions/answer-short', 'one-word model answer', (md) => line(md, 'answer: Move the rates', 'answer: Table.')],
    ['review/short', 'three-word review comment', (md) => line(md, '- L23 | smell |', '- L23 | smell | Duplicated rule here.')],
    ['kind/clean-severity', 'clean snippet with a bug-severity comment', then(toClean, (md) => sub(md, '- L6-20 | smell |', '- L6-20 | bug |'))],
    ['kind/clean-severity', 'clean snippet with a security-severity comment', then(toClean, (md) => sub(md, '- L6-20 | smell |', '- L6-20 | security |'))],
    ['kind/bug-severity', 'bug snippet with no bug/security/perf comment', toBugNoSeverity],
    ['writeup/words', 'word count padded with a repeated sentence', then(dropNotice, (md) => sub(md, '### Why it matters\n', `### Why it matters\n${'This sentence is here only to add words. '.repeat(40)}\n\n`))],
    ['writeup/words', 'word count padded with an HTML comment', then(dropNotice, (md) => sub(md, '### Why it matters\n', `### Why it matters\n<!-- ${'padding words that nobody should ever read '.repeat(30)} -->\n\n`))],
    ['writeup/words', 'word count padded with a table', then(dropNotice, (md) => sub(md, '### Why it matters\n', `### Why it matters\n| a | b |\n| - | - |\n${'| filler words in a table cell | more filler words in a cell |\n'.repeat(20)}\n`))],
    ['writeup/words', 'word count padded with an indented code block', then(dropNotice, (md) => sub(md, '### Why it matters\n', `### Why it matters\n\n${'    filler words inside an indented code block are code\n'.repeat(25)}\n`))],
    ['writeup/words', 'word count padded with inline code', then(dropNotice, (md) => sub(md, '### Why it matters\n', `### Why it matters\nSee \`${'filler '.repeat(120)}\`.\n\n`))],
    ['md/raw-html', 'HTML comment in the write-up', (md) => sub(md, '### Why it matters\n', '### Why it matters\n<!-- note to self: tighten this -->\n\n')],
    ['md/raw-html', 'explanation that is an HTML comment', (md) => line(md, '> Line 28 repeats', '> <!-- tbd --> Line 28 repeats the same test that line 23 already makes.')],
    ['md/raw-html', '<details> around write-up text', (md) => sub(md, '### Why it matters\n', '### Why it matters\n<details>\n\n')],
    ['md/footnote', 'footnote in the write-up', (md) => sub(md, '### Why it matters\n', '### Why it matters\nPricing changes often.[^1]\n\n[^1]: A footnote.\n\n')],
    ['md/hash-link', 'in-page anchor link', (md) => sub(md, '### Why it matters\n', '### Why it matters\nSee [the verdict](#verdict) first.\n\n')],
    ['md/hash-link', 'link to a snippet that does not exist', (md) => sub(md, '### Why it matters\n', '### Why it matters\nCompare with [this one](#/s/py-mid-099).\n\n')],
    ['writeup/takeaways', 'one bullet', (md) => md.slice(0, md.indexOf('- When branches differ only')) + md.slice(md.indexOf('### Go deeper'))],
    ['writeup/takeaways', 'prose instead of bullets', (md) => `${md.slice(0, md.indexOf('- Boolean parameters are a smell'))}Boolean parameters are a smell at the call site first. Numbers want to be a table.\n\n${md.slice(md.indexOf('### Go deeper'))}`],
    ['writeup/takeaways', 'six bullets', (md) => sub(md, '- Boolean parameters are a smell', '- One extra.\n- Two extra.\n- Boolean parameters are a smell')],
    ['code/invisible-char', 'non-breaking space in code', inCode((code) => sub(code, 'total_weight = 0', 'total_weight\u00a0= 0'))],
    ['code/invisible-char', 'zero-width space in code', inCode((code) => sub(code, 'total_weight = 0', 'total_weight\u200b = 0'))],
    ['code/invisible-char', 'U+2028 in the improved code', (md) => sub(md, 'NEIGHBORS = {"CA", "MX"}', 'NEIGHBORS = {"CA",\u2028 "MX"}')],
    ['code/line-length', 'a code line over 100 characters', inCode((code) => sub(code, '    total_weight = 0\n', `    total_weight = 0\n    label = "${'x'.repeat(110)}"\n`))],
    ['code/line-length', 'an improved-code line over 100 characters', (md) => sub(md, 'NEIGHBORS = {"CA", "MX"}', `NEIGHBORS = {"CA", "MX"}\nLABEL = "${'x'.repeat(110)}"`)],
    ['code/trailing-space', 'whitespace-only line in code', inCode((code) => sub(code, '\n\n    if order["country"] == "US":', '\n    \n    if order["country"] == "US":'))],
    ['code/fence-indent', 'indented ## Code fence', (md) => sub(md, '## Code\n\n```python', '## Code\n\n  ```python')],
    ['front/yaml-comment', 'headline truncated at " #"', (md) => line(md, 'headline:', 'headline: Two flag arguments #1 smell in the pricing code')],
    ['front/headline', 'headline equals the title', (md) => line(md, 'headline:', 'headline: Shipping cost calculator.')],
    ['front/context', 'ten-sentence context', (md) => line(md, 'context:', `context: ${'Pricing helper in a Django storefront, called from checkout. '.repeat(8)}`)],
    ['questions/count', 'four questions', (md) => sub(md, '\n## Review', '### Q4 short\nWhat else would you change in this function before the next pricing rule lands?\nanswer: Use Decimal for money values.\n> Floats cannot represent most cents exactly, so totals drift by a cent in half-cent cases.\n\n## Review')],
    ['kind/improved-identical', 'improved = original plus a comment', replaceImproved(`${ORIGINAL}\n# pricing tidied`)],
    ['kind/improved-identical', 'improved = original with different spacing only', replaceImproved(ORIGINAL.replace('cost = cost * 0.9', 'cost = cost  *  0.9').replace('\n\n    if is_member', '\n\n\n    if is_member'))],
    ['kind/improved-first-block', 'indented code before the improved fence', (md) => sub(md, '### Improved version\n', '### Improved version\n\n    rates = TABLE\n\n')],
    ['tell/suppression', '# noqa in code', inCode((code) => sub(code, '    total_weight = 0\n', '    total_weight = 0  # noqa: E501\n'))],
    ['tell/suppression', '# type: ignore in code', inCode((code) => sub(code, '    total_weight = 0\n', '    total_weight = 0  # type: ignore\n'))],
    ['tell/suppression', '# pylint: disable in the improved code', (md) => sub(md, 'NEIGHBORS = {"CA", "MX"}', 'NEIGHBORS = {"CA", "MX"}  # pylint: disable=invalid-name')],
    ['tell/comment', '"# the defect is below" style: bug word', inCode((code) => sub(code, '    if is_member:\n', '    if is_member:  # the bug is below\n'))],
    ['tell/identifier', 'knownBug-style name: bug as the last word', inCode((code) => code.replaceAll('total_weight', 'known_bug'))],
    ['tell/context', 'context says there is a bug', (md) => line(md, 'context:', 'context: Pricing helper in a Django storefront. There is a bug in the member discount.')],
    ['tell/context', 'context names the smell', (md) => line(md, 'context:', 'context: Pricing helper with two flag arguments, called from checkout and the cart preview.')],
    ['tell/context', 'context names a tag', (md) => line(md, 'context:', 'context: Pricing helper full of magic literals, called from checkout and the cart preview.')],
    ['tell/context', 'context says it needs refactoring', (md) => line(md, 'context:', 'context: Pricing helper in a Django storefront that needs refactoring; it smells.')],
    ['tell/title', 'Messy ...', (md) => line(md, 'title:', 'title: Messy shipping calculator')],
    ['tell/title', 'Tangled ...', (md) => line(md, 'title:', 'title: Tangled shipping rules')],
    ['tell/title', '... with magic numbers', (md) => line(md, 'title:', 'title: Shipping calculator with magic numbers')],
    ['tell/title', 'Refactoring target', (md) => line(md, 'title:', 'title: Refactoring target for shipping')],
    ['tell/title', '... needing cleanup', (md) => line(md, 'title:', 'title: Shipping calculator needing cleanup')],
    ['tell/title', 'Clean ... on a clean snippet', then(toClean, (md) => line(md, 'title:', 'title: Clean shipping calculator'))],
    ['tell/title', '... that works', then(toClean, (md) => line(md, 'title:', 'title: Shipping calculator that works'))],
    ['format/ruff', 'code not stable under ruff format', inCode((code) => sub(code, '    total_weight = 0\n', '    total_weight=0\n'))],
    ['format/ruff', 'improved code not stable under ruff format', (md) => sub(md, 'NEIGHBORS = {"CA", "MX"}', "NEIGHBORS = {'CA', 'MX'}")],
  ];
  test.each(cases)('%s: %s', (rule, _name, mutate, opts) => {
    expect(errorsOf(run(mutate, opts))).toContain(rule);
  });

  test('baseline: the fixture, and its bug and clean variants, pass all of these rules', () => {
    expect(errorsOf(run())).toEqual([]);
    expect(errorsOf(run(toBug))).toEqual([]);
    expect(errorsOf(run(toClean))).toEqual([]);
  });

  test('legitimate content is not caught: distinct URL options, a short range, a link to a real snippet', () => {
    const issues = run(then(
      (md) => sub(md, '- [ ] $5.00 flat', '- [ ] `https://a.example@b.example`\n- [ ] `https://a.example.b.example`'),
      (md) => sub(md, 'answer: 28', 'answer: 22-26'),
      (md) => sub(md, '### Why it matters\n', '### Why it matters\nCompare with [the same snippet](#/s/py-mid-017).\n\n'),
    ));
    expect(errorsOf(issues)).toEqual([]);
  });

  test('`## Review ##` (closing hashes) is the Review section', () => {
    expect(errorsOf(run((md) => sub(md, '## Review\n', '## Review ##\n')))).toEqual([]);
  });

  test('an unterminated fence reports the fence, not a cascade of tells', () => {
    const issues = run((md) => `${md.slice(0, md.indexOf('\n```\n\n## Questions'))}\n\n## Questions\n\nThis prose mentions a bug and a TODO.\n`);
    expect(errorsOf(issues)).toContain('parse/fence');
    expect(errorsOf(issues).every((r) => r.startsWith('parse/'))).toBe(true);
  });
});

describe('finding 8: warn-level tells are reported (and shown), domain words are not errors', () => {
  const warnCases: [name: string, comment: string][] = [
    ['NOTE: this looks off', '# NOTE: this looks off'],
    ['intentionally left as is', '# intentionally left as is'],
    ['off by one?', '# off by one?'],
    ['should be <= here', '# should be <= here'],
    ['not thread safe', '# not thread safe'],
    ['race condition', '# race condition'],
    ['vulnerable to injection', '# vulnerable to injection'],
    ['oops', '# oops'],
    ['???', '# ???'],
    ['temporary workaround', '# temporary workaround'],
    ['FIX: rounding', '# FIX: rounding'],
    ['the defect is below', '# the defect is below'],
    ['smell: flag argument', '# smell: flag argument'],
    ['refactor me', '# refactor me'],
    ['todo: tidy', '# todo: tidy'],
    ['this is wrong', '# this is wrong'],
  ];
  test.each(warnCases)('comment "%s" is flagged', (_name, comment) => {
    const issues = run(inCode((code) => sub(code, '    if is_member:\n', `    if is_member:  ${comment}\n`)));
    expect(issues.filter((i) => i.rule === 'tell/comment')).toHaveLength(1);
  });

  test.each(['bad_cost', 'unsafe_cost', 'leaky_cost', 'vulnerable_cost', 'naive_cost', 'broken_total', 'wrong_cost'])('identifier %s warns', (name) => {
    const issues = run(inCode((code) => code.replaceAll('total_weight', name)));
    expect(warnsOf(issues)).toContain('tell/identifier');
    expect(errorsOf(issues)).toEqual([]);
  });

  test.each([
    ['bug_report_id', 'identifier'],
    ['careful_mode', 'identifier'],
    ['xxx_rating', 'identifier'],
  ])('domain identifier %s is not an error', (name) => {
    expect(errorsOf(run(inCode((code) => code.replaceAll('total_weight', name))))).toEqual([]);
  });

  test.each([
    '"""Create a bug report for the order."""',
    '# BUG-1234 fixed the rounding',
    '# see the bug tracker export',
    '# format is XXX-XXXX',
  ])('domain comment %s is not an error', (comment) => {
    const issues = run(inCode((code) => sub(code, '    total_weight = 0\n', `    ${comment}\n    total_weight = 0\n`).split('\n').slice(0, 32).join('\n')));
    expect(errorsOf(issues).filter((r) => r.startsWith('tell/'))).toEqual([]);
  });

  test('a waiver in plan/lint-waivers.yaml turns a tell error into a visible warning', () => {
    const mutate = inCode((code) => code.replaceAll('total_weight', 'buggy_total'));
    expect(errorsOf(run(mutate))).toContain('tell/identifier');
    const root = goldRoot(mutate);
    roots.push(root);
    write(root, 'plan/lint-waivers.yaml', 'py-mid-017: ["tell/identifier:buggy_total"]\n');
    const issues = validateAll({ root }).issues;
    expect(errorsOf(issues)).toEqual([]);
    expect(issues.filter((i) => i.rule === 'tell/identifier' && i.level === 'warn' && /waived/.test(i.message)).length).toBeGreaterThan(0);
    // a waiver for another rule or another word does not apply
    write(root, 'plan/lint-waivers.yaml', 'py-mid-017: ["tell/comment", "tell/identifier:other_name"]\n');
    expect(errorsOf(validateAll({ root }).issues)).toContain('tell/identifier');
  });
});

describe('finding 8: TypeScript and TSX tells', () => {
  const tells = (fence: 'typescript' | 'tsx' | 'javascript', code: string) => {
    const { snippet } = parseSnippet(miniSnippet({ id: 'ts-junior-001', lang: fence === 'tsx' ? 'react' : 'typescript', kind: 'clean', fence, code }), 'x.md');
    const out: { rule: string; level: string; message: string }[] = [];
    tellLints(snippet, (_line, rule, message, level = 'error') => out.push({ rule, level, message }));
    return out.filter((i) => i.rule !== 'tell/title' && i.rule !== 'tell/context');
  };
  const component = (body: string, after = '') => `export function Panel({ n }: { n: number }) {\n  return (\n    <div>\n${body}\n    </div>\n  );\n}\n${after}`;

  test('JSX text is prose for the user, not identifiers or comments', () => {
    expect(tells('tsx', component('      <button>Report a bug</button>'))).toEqual([]);
    expect(tells('tsx', component('      <p>Be careful: this cannot be undone</p>'))).toEqual([]);
    expect(tells('tsx', component('      <a href="https://x.example">see http://bugs.example/hack</a>'))).toEqual([]);
    expect(tells('tsx', component("      <p>Don't worry, {n} items are safe</p>"))).toEqual([]);
  });

  test('a real comment after JSX with an apostrophe is still seen', () => {
    const found = tells('tsx', component("      <p>Don't</p>", 'export const LIMIT = 3; // TODO fix the stale closure\n'));
    expect(found).toEqual([expect.objectContaining({ rule: 'tell/comment', level: 'error' })]);
  });

  test('comparisons and generics are not mistaken for JSX', () => {
    const src = 'export function pick<T extends object>(items: Map<string, T>, n: number): T | undefined {\n  const small = n < 3 && items.size > 2; // TODO tighten\n  return small ? undefined : [...items.values()][0];\n}\n';
    expect(tells('tsx', src)).toEqual([expect.objectContaining({ rule: 'tell/comment', level: 'error' })]);
    const toks = tokenize(src, 'jsx');
    expect(toks.filter((t) => t.type === 'string')).toEqual([]);
    expect(toks.filter((t) => t.type === 'comment').map((t) => t.text)).toEqual(['// TODO tighten']);
  });

  test('suppression comments are errors', () => {
    for (const c of ['// @ts-ignore', '// @ts-expect-error', '// eslint-disable-next-line no-mixed-operators', '/* istanbul ignore next */', '// prettier-ignore', '// @ts-nocheck']) {
      expect(tells('typescript', `${c}\nexport const limit: number = 3;\n`), c).toEqual([expect.objectContaining({ rule: 'tell/suppression', level: 'error' })]);
    }
  });

  test('identifiers: buggyTotal and knownBug fail; bugReportId and BugTracker only warn; debug is fine', () => {
    expect(tells('typescript', 'export const buggyTotal = 1;\n')).toEqual([expect.objectContaining({ rule: 'tell/identifier', level: 'error' })]);
    expect(tells('typescript', 'export const knownBug = 1;\n')).toEqual([expect.objectContaining({ rule: 'tell/identifier', level: 'error' })]);
    expect(tells('typescript', 'export const totalHack = 1;\n')).toEqual([expect.objectContaining({ rule: 'tell/identifier', level: 'error' })]);
    expect(tells('typescript', 'export const bugReportId = 1;\nexport class BugTracker {}\n').map((t) => t.level)).toEqual(['warn', 'warn']);
    expect(tells('typescript', "export const debugLog = 'TODO: wrong bug';\nexport const bugsnag = 1;\nexport const hackathon = 2;\n")).toEqual([]);
  });
});

describe('formatter stability (prettier / ruff format)', () => {
  test('reports what the formatter would change, and accepts formatted code', () => {
    const out = checkFormat([
      { key: 'ts-ok', fenceLang: 'typescript', source: "export function add(a: number, b: number): number {\n  return a + b;\n}" },
      { key: 'ts-quotes', fenceLang: 'typescript', source: 'export const name = "double quotes";' },
      { key: 'ts-wide', fenceLang: 'typescript', source: `export const total = [${Array.from({ length: 30 }, (_, i) => `value${i}`).join(', ')}].length;` },
      { key: 'tsx-ok', fenceLang: 'tsx', source: 'export function Badge({ label }: { label: string }) {\n  return <span>{label}</span>;\n}' },
      { key: 'tsx-bad', fenceLang: 'tsx', source: 'export function Badge({label}: {label: string}) {\n  return <span>{label}</span>\n}' },
      { key: 'js-ok', fenceLang: 'javascript', source: "import { readFile } from 'node:fs/promises';\n\nexport async function size(path) {\n  return (await readFile(path)).length;\n}" },
      { key: 'ts-broken', fenceLang: 'typescript', source: 'export const = ;' },
      { key: 'py-ok', fenceLang: 'python', source: 'def add(a, b):\n    return a + b' },
      { key: 'py-bad', fenceLang: 'python', source: "def add(a,b):\n    return a+b" },
      { key: 'py-broken', fenceLang: 'python', source: 'def add(a, b:\n    return' },
    ]);
    expect(out.get('ts-ok')).toBeNull();
    expect(out.get('tsx-ok')).toBeNull();
    expect(out.get('js-ok')).toBeNull();
    expect(out.get('py-ok')).toBeNull();
    expect(out.get('ts-quotes')).toMatch(/not stable under `npx prettier --single-quote --print-width 100`; first difference at code line 1/);
    expect(out.get('ts-wide')).toMatch(/not stable/);
    expect(out.get('tsx-bad')).toMatch(/not stable/);
    expect(out.get('ts-broken')).toMatch(/cannot parse/);
    expect(out.get('py-bad')).toMatch(/not stable under `ruff format --line-length 100`/);
    expect(out.get('py-broken')).toMatch(/cannot parse|not stable/);
  });
});

describe('prose facts', () => {
  test('counts prose only, once per repeated sentence', () => {
    expect(mdFacts('One two three.\n\n```python\nx = 1  # four five\n```\n\n    indented = code\n\n- six `seven` eight').words).toBe(6);
    expect(mdFacts('<!-- hidden words here -->\n\nVisible words here.').words).toBe(3);
    expect(mdFacts('This sentence pads the count out. '.repeat(10)).words).toBe(6);
    expect(mdFacts('| a | b |\n| - | - |\n| many words here | and here |').words).toBe(0);
  });

  test('plainKey compares options as the learner reads them', () => {
    expect(plainKey('**Nothing**.')).toBe(plainKey('Nothing'));
    expect(plainKey('`Nothing`')).toBe(plainKey(' nothing '));
    expect(plainKey('`https://a.example@b.example`')).not.toBe(plainKey('`https://a.example.b.example`'));
    expect(plainKey('$5.00 flat')).not.toBe(plainKey('$500 flat'));
  });
});

describe('finding 17: files the walkers would silently ignore', () => {
  test('wrong extension, backup files and harnesses without a snippet are errors', () => {
    const root = goldRoot();
    roots.push(root);
    write(root, 'content/python/mid/py-mid-018.MD', GOLD_MD);
    write(root, 'content/python/mid/py-mid-019.md.bak', GOLD_MD);
    write(root, 'content/python/mid/py-mid-020.markdown', GOLD_MD);
    write(root, 'verify/python/py-mid-055/test_snippet.py', 'def test_x():\n    assert False\n');
    mkdirSync(join(root, 'verify/typescript/ts-mid-066'), { recursive: true });
    const stray = validateAll({ root }).issues.filter((i) => i.rule === 'library/stray');
    expect(stray.map((i) => i.file).sort()).toEqual([
      'content/python/mid/py-mid-018.MD', 'content/python/mid/py-mid-019.md.bak', 'content/python/mid/py-mid-020.markdown',
      'verify/python/py-mid-055', 'verify/typescript/ts-mid-066',
    ]);
    expect(stray.every((i) => i.level === 'error')).toBe(true);
    // library-level: reported even when --only narrows the run to another snippet
    expect(validateAll({ root, only: 'py-mid-017' }).issues.filter((i) => i.rule === 'library/stray')).toHaveLength(5);
  });
});

describe('harness static rules (blockers 1-3, findings 11, 13, 14)', () => {
  const PY_CODE = 'def page_count(total, size):\n    return total // size\n';
  const PY_FIX = 'def page_count(total, size):\n    return -(-total // size)\n';
  const rulesFor = (kind: 'bug' | 'smell' | 'clean', lang: 'python' | 'typescript' | 'react' | 'node', files: Record<string, string>, allow?: Record<string, unknown>) => {
    const root = makeRoot('lint');
    roots.push(root);
    const id = `${lang === 'python' ? 'py' : lang === 'typescript' ? 'ts' : lang}-junior-001`;
    const fence = lang === 'python' ? 'python' : lang === 'react' ? 'tsx' : 'typescript';
    addMini(root, { id, lang, kind, fence, code: PY_CODE, improved: kind === 'clean' ? undefined : PY_FIX }, files);
    return lintHarness({ root, lang, kind, id, allow }).map((i) => i.rule);
  };
  const TS_OK = "import { expect, it } from 'vitest';\nimport { loadTarget } from '../../_lib/target';\nconst mod = await loadTarget<{ f(): number }>(import.meta.url);\nit('works', () => { expect(mod.f()).toBe(1); });\n";

  test('a well-formed harness has no findings', () => {
    expect(rulesFor('bug', 'python', { 'test_snippet.py': 'from crg import load_target\n\nmod = load_target()\n\n\ndef test_pages():\n    assert mod.page_count(11, 5) == 3\n' })).toEqual([]);
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': TS_OK })).toEqual([]);
    // smell harnesses may adapt to two APIs
    expect(rulesFor('smell', 'python', { 'test_snippet.py': 'from crg import TARGET, load_target\n\nmod = load_target()\n\n\ndef test_pages():\n    assert (mod.page_count(11, 5) if TARGET == "original" else mod.pages(11, 5)) == 3\n' })).toEqual([]);
    // a comment that mentions TARGET is not a use of it
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': `// runs once per CRG_TARGET\n${TS_OK}` })).toEqual([]);
  });

  test('bug harnesses may not branch on TARGET / CRG_TARGET (py-mid-022, ts-mid-002, ts-mid-007)', () => {
    expect(rulesFor('bug', 'python', { 'test_snippet.py': 'from crg import TARGET\n\n\ndef test_bug_is_present():\n    if TARGET == "original":\n        assert False\n' })).toEqual(['harness/target-branch']);
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': "import { expect, it } from 'vitest';\nit('reproduces the bug', () => {\n  if (process.env.CRG_TARGET === 'original') expect(true).toBe(false);\n});\n" })).toEqual(['harness/target-branch']);
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': TS_OK.replace("{ loadTarget }", "{ TARGET, loadTarget }").replace('toBe(1)', "toBe(TARGET === 'original' ? 2 : 1)") })).toEqual(['harness/target-branch']);
    expect(rulesFor('bug', 'python', { 'test_snippet.py': 'import os\n\n\ndef test_x():\n    assert os.environ["CRG_TARGET"] != "original"\n' })).toEqual(['harness/target-branch']);
  });

  test('skip, todo, only and xfail are rejected (py-mid-026, ts-mid-006)', () => {
    expect(rulesFor('smell', 'python', { 'test_snippet.py': 'import pytest\nfrom crg import TARGET\n\npytestmark = pytest.mark.skipif(TARGET == "improved", reason="API changed")\n\n\ndef test_x():\n    assert True\n' })).toEqual(['harness/skip']);
    expect(rulesFor('smell', 'python', { 'test_snippet.py': 'import pytest\n\n\n@pytest.mark.xfail\ndef test_x():\n    assert False\n' })).toEqual(['harness/skip']);
    expect(rulesFor('smell', 'typescript', { 'snippet.test.ts': `${TS_OK}it.skip('card fee', () => {});\nit.todo('bank fee');\n` })).toEqual(['harness/skip']);
    expect(rulesFor('smell', 'typescript', { 'snippet.test.ts': TS_OK.replace("it('works'", "it.only('works'") })).toEqual(['harness/skip']);
  });

  test('nothing may be imported from outside the harness directory except ../../_lib (finding 13)', () => {
    expect(rulesFor('clean', 'typescript', { 'snippet.test.ts': `import { rows } from '../ts-shared/fixtures';\n${TS_OK}` })).toEqual(['harness/outside-import']);
    expect(rulesFor('clean', 'typescript', { 'snippet.test.ts': `${TS_OK}const x = await import('../../../src/types');\nvoid x;\n` })).toEqual(['harness/outside-import']);
    expect(rulesFor('clean', 'python', { 'test_snippet.py': 'import sys\n\nsys.path.insert(0, "..")\n\n\ndef test_x():\n    assert True\n' })).toEqual(['harness/outside-import']);
    expect(rulesFor('clean', 'python', { 'test_snippet.py': 'from pathlib import Path\n\nSHARED = Path(__file__).parent.parent / "shared"\n\n\ndef test_x():\n    assert SHARED\n' })).toEqual(['harness/outside-import']);
    // a stub in a subdirectory may import a sibling stub, and '../' as test DATA is not an import
    expect(rulesFor('clean', 'typescript', {
      'snippet.test.ts': `${TS_OK}it('rejects traversal', () => { expect('../../etc/passwd'.includes('..')).toBe(true); });\n`,
      'app/db.ts': "import { config } from '../config';\nexport const db = { url: config.url };\n",
      'config.ts': "export const config = { url: 'memory' };\n",
    })).toEqual([]);
  });

  test('global declarations are rejected (finding 14)', () => {
    expect(rulesFor('clean', 'node', { 'snippet.test.ts': TS_OK, 'env.d.ts': 'declare global {\n  namespace NodeJS {\n    interface ProcessEnv { PORT: string }\n  }\n}\nexport {};\n' })).toEqual(['harness/ambient']);
    expect(rulesFor('clean', 'node', { 'snippet.test.ts': TS_OK, 'shim.d.ts': "declare module 'left-pad';\n" })).toEqual(['harness/ambient']);
    expect(rulesFor('clean', 'node', { 'snippet.test.ts': `/// <reference path="../x.d.ts" />\n${TS_OK}` })).toEqual(['harness/ambient']);
  });

  test('fixed ports are rejected (finding 11)', () => {
    expect(rulesFor('smell', 'node', { 'snippet.test.ts': `${TS_OK}import { createServer } from 'node:http';\nconst server = createServer().listen(3000);\nvoid server;\n` })).toEqual(['harness/fixed-port']);
    expect(rulesFor('smell', 'node', { 'snippet.test.ts': `${TS_OK}const res = await fetch('http://127.0.0.1:39217/');\nvoid res;\n` })).toEqual(['harness/fixed-port']);
    expect(rulesFor('smell', 'node', { 'snippet.test.ts': `${TS_OK}import { createServer } from 'node:http';\nconst server = createServer().listen(0);\nvoid server;\n` })).toEqual([]);
  });

  test('harness.json: overrides need an allowlist entry; testless + tsc:false is refused (blocker 3)', () => {
    const note = '"note": "the layout effect cannot be observed in jsdom"';
    expect(rulesFor('clean', 'react', { 'harness.json': `{ "testless": true, "tsc": false, "note": "jsdom" }` })).toEqual(['harness/json', 'harness/json', 'harness/override-not-allowed', 'harness/override-not-allowed']);
    expect(rulesFor('clean', 'react', { 'harness.json': `{ "testless": true, ${note} }` })).toEqual(['harness/override-not-allowed']);
    expect(rulesFor('clean', 'react', { 'harness.json': `{ "testless": true, ${note} }` }, { testless: true, reason: 'ok' })).toEqual([]);
    expect(rulesFor('clean', 'react', { 'harness.json': `{ "testless": true, "tsc": false, ${note} }` }, { testless: true, tsc: false })).toEqual(['harness/json']);
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': TS_OK, 'harness.json': `{ "tsc": false, "note": "n/a" }` })).toEqual(['harness/json', 'harness/override-not-allowed']);
    // the allowlist grants a specific key and value, nothing more
    expect(rulesFor('bug', 'typescript', { 'snippet.test.ts': TS_OK, 'harness.json': `{ "tsc": false, ${note} }` }, { testless: true })).toEqual(['harness/override-not-allowed']);
    expect(rulesFor('clean', 'python', { 'test_snippet.py': 'def test_x():\n    assert True\n', 'harness.json': '{ "mypy": false, "note": "." }' })).toEqual(['harness/json', 'harness/override-not-allowed']);
  });

  test('harness files must not look at CRG_SABOTAGE', () => {
    expect(rulesFor('clean', 'python', { 'test_snippet.py': 'import os\n\n\ndef test_x():\n    assert os.environ.get("CRG_SABOTAGE") or True\n' })).toEqual(['harness/sabotage-aware']);
  });

  test('validate reports the same findings as errors', () => {
    const root = goldRoot(undefined, { plan: GOLD_SLOT });
    roots.push(root);
    write(root, 'verify/python/py-mid-017/test_snippet.py', 'import pytest\nimport sys\n\nsys.path.insert(0, "../shared")\n\n\n@pytest.mark.skip\ndef test_x():\n    assert True\n');
    expect(errorsOf(validateAll({ root }).issues).sort()).toEqual(['harness/outside-import', 'harness/skip']);
  });
});

describe('npm run lines', () => {
  test('numbers the code and marks blank lines', () => {
    expect(numbered('a = 1\n\nb = 2')).toBe('1 | a = 1\n2 ·\n3 | b = 2');
    expect(numbered(Array.from({ length: 10 }, (_, i) => `x${i}`).join('\n')).split('\n')[0]).toBe(' 1 | x0');
  });
});
