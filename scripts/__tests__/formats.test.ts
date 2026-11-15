// Amendment A10: the teaching aids (`why:`, `point:`, multi-range line answers, notice_first,
// false_alarm, ...) and the two new exercise formats (`format: multi-file`, `format: diff`), through
// every stage of the pipeline: parse, validate, compile and extract.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { compileAll } from '../compile.ts';
import { extractSnippet } from '../extract.ts';
import { CACHE_VERSION, verifyCacheFile } from '../lib/harness.ts';
import { type CodeHighlighter, createCodeHighlighter, loadCodeTheme } from '../lib/highlight.ts';
import { improvedFiles, improvedSource, loadAll } from '../lib/load.ts';
import { IMPROVED_MARKER } from '../lib/markdown.ts';
import { type Issue, parseLineRanges, parseSnippet } from '../lib/parse.ts';
import { pythonExe } from '../lib/paths.ts';
import { mentionedLines, validateAll } from '../validate.ts';
import { GOLD_MD, GOLD_SLOT, goldRoot, makeRoot, removeRoot, sub, write } from './helpers.ts';

const roots: string[] = [];
afterAll(() => roots.forEach(removeRoot));
const track = (root: string) => { roots.push(root); return root; };

type Mutate = (md: string) => string;
const then = (...fns: Mutate[]): Mutate => (md) => fns.reduce((acc, fn) => fn(acc), md);
const errorsOf = (issues: Issue[]) => issues.filter((i) => i.level === 'error').map((i) => i.rule);
const warnsOf = (issues: Issue[]) => issues.filter((i) => i.level === 'warn').map((i) => i.rule);
function run(mutate: Mutate = (md) => md, opts: Parameters<typeof goldRoot>[1] = {}): Issue[] {
  return validateAll({ root: track(goldRoot(mutate, opts)) }).issues;
}

const toClean: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: clean');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  return sub(md, '### Improved version', '### What makes this good');
};
const toBug: Mutate = (md) => {
  md = sub(md, 'kind: smell', 'kind: bug');
  md = sub(md, /smells: \[.*\]/, 'smells: []');
  md = sub(md, /refactorings: \[.*\]/, 'refactorings: []');
  md = sub(md, 'bug_class: null', 'bug_class: off-by-one');
  md = sub(md, '- L6-20 | smell |', '- L6-20 | bug |');
  return sub(md, '### Improved version', '### Fixed version');
};
const front = (extra: string): Mutate => (md) => sub(md, 'est_minutes: 6\n', `est_minutes: 6\n${extra}\n`);
const Q1_OPTIONS = '- [ ] The standard US rate minus 10%\n- [x] Nothing\n- [ ] The full standard US rate\n- [ ] $5.00 flat\n';
const withWhy: Mutate = (md) => sub(md, Q1_OPTIONS, [
  '- [ ] The standard US rate minus 10%', '  why: Applies the member discount on line 26 first.',
  '- [x] Nothing', '  why: Line 23 catches US standard for members.',
  '- [ ] The full standard US rate', '  why: Misses the member branch altogether.',
  '- [ ] $5.00 flat', '  why: Reads the base rate and', '  stops there.', '',
].join('\n'));
const Q3_POINTS = 'point: The rates move into a table keyed by zone and speed.\npoint: Countries map to zones in one place, so a new zone is new data.\n';
const points = (...p: string[]): Mutate => (md) => sub(md, Q3_POINTS, p.map((x) => `point: ${x}\n`).join(''));
const lineAnswer = (answer: string): Mutate => (md) => sub(md, 'answer: 28\n', `answer: ${answer}\n`);
const q1Prompt = (prompt: string): Mutate => (md) => sub(md, 'A member in the US picks standard shipping on a $40 order. What do they pay?', prompt);

// ---- format fixtures ------------------------------------------------------------------------

const MF_ORDERS = "import { rate } from './pricing';\n\nexport function total(n: number): number {\n  return n * rate();\n}";
const MF_PRICING = 'export function rate(): number {\n  return 3;\n}';
const MF_ORDERS_IMPROVED = "import { rate } from './pricing';\n\nexport function total(count: number): number {\n  return count * rate();\n}";

interface FormatOpts {
  id?: string;
  lang?: 'typescript' | 'python' | 'react';
  kind?: 'smell' | 'bug' | 'clean';
  extraFront?: string;
  code: string;
  improved?: string;
  review?: string;
}
/** A complete snippet file around a `## Code` section given verbatim. */
function formatSnippet(o: FormatOpts): string {
  const kind = o.kind ?? 'smell';
  const fourth = kind === 'bug' ? 'Fixed version' : kind === 'smell' ? 'Improved version' : 'What makes this good';
  return `---
id: ${o.id ?? 'ts-mid-050'}
title: Order totals
headline: Fixture headline that differs from the title
lang: ${o.lang ?? 'typescript'}
level: mid
kind: ${kind}
topic: refactoring
tags: [fixture]
smells: ${kind === 'smell' ? '[Magic Literals]' : '[]'}
refactorings: ${kind === 'smell' ? '[Replace Magic Literal]' : '[]'}
bug_class: ${kind === 'bug' ? 'off-by-one' : 'null'}
domain: shipping
context: Order totals for the checkout page.
est_minutes: 3
${o.extraFront ?? ''}
---

## Code

${o.code}

## Review

${o.review ?? `- L4 | ${kind === 'clean' ? 'praise' : 'smell'} | One review comment that is long enough to say what, why and what instead here.
- L6-8 | nit | Another review comment that is long enough to say what, why and what instead here.
- L1 | nit | A third review comment that is long enough to say what, why and what instead here.`}

## Write-up

### What to notice
Text.

### Why it matters
Text.

### ${fourth}
Text.

${o.improved ?? ''}

### Takeaways
- One.
- Two.

### Go deeper
- One.
`;
}

const multiCode = (orders = MF_ORDERS, pricing = MF_PRICING, fence2 = 'typescript file=src/pricing.ts') =>
  `\`\`\`typescript file=src/orders.ts\n${orders}\n\`\`\`\n\n\`\`\`${fence2}\n${pricing}\n\`\`\``;
const MULTI_IMPROVED = `\`\`\`typescript file=src/orders.ts\n${MF_ORDERS_IMPROVED}\n\`\`\`\n\nA usage example stays in the prose:\n\n\`\`\`typescript\ntotal(2);\n\`\`\``;
const multiSnippet = (o: Partial<FormatOpts> = {}) => formatSnippet({ extraFront: 'format: multi-file', code: multiCode(), improved: MULTI_IMPROVED, ...o });

const DIFF_BASE = 'export function parse(cells: string[]): number[] {\n  return cells.map((c) => parseInt(c, 10));\n}';
const DIFF_NEW = 'export function parse(cells: string[]): number[] {\n  return cells.map(parseInt);\n}';
const diffCode = (base = DIFF_BASE, after = DIFF_NEW) => `\`\`\`typescript base\n${base}\n\`\`\`\n\n\`\`\`typescript\n${after}\n\`\`\``;
const DIFF_FRONT = 'format: diff\npr_description: Replace the arrow with parseInt passed directly to map so the importer reads cleaner.';
const diffSnippet = (o: Partial<FormatOpts> = {}) => formatSnippet({
  id: 'ts-mid-051', kind: 'bug', extraFront: DIFF_FRONT, code: diffCode(), improved: `\`\`\`typescript\n${DIFF_BASE}\n\`\`\``,
  review: '- L2 | bug | `map` passes the index as the radix, so every cell after the first parses in the wrong base.\n- L1 | nit | A second review comment that is long enough to count as a real review comment.\n- L3 | nit | A third review comment that is long enough to count as a real review comment too.',
  ...o,
});

/** A temp root with one snippet file and an empty harness directory for it. */
function formatRoot(md: string, opts: { lang?: string; level?: string; id?: string } = {}): string {
  const root = track(makeRoot('fmt'));
  const id = opts.id ?? /^id: (\S+)$/m.exec(md)![1]!;
  const lang = opts.lang ?? /^lang: (\S+)$/m.exec(md)![1]!;
  write(root, `content/${lang}/${opts.level ?? 'mid'}/${id}.md`, md);
  mkdirSync(join(root, 'verify', lang, id), { recursive: true });
  write(root, `verify/${lang}/${id}/${lang === 'python' ? 'test_snippet.py' : 'snippet.test.ts'}`, lang === 'python' ? 'def test_x():\n    assert True\n' : "import { expect, it } from 'vitest';\nit('x', () => { expect(1).toBe(1); });\n");
  return root;
}
const parseMd = (md: string) => parseSnippet(md, 'content/typescript/mid/ts-mid-050.md');

// =============================================================================================

describe('parse: why and point lines', () => {
  test('an indented `why:` belongs to the option above it; a continuation line extends it', () => {
    const { snippet, issues } = parseSnippet(withWhy(GOLD_MD), 'x.md');
    expect(issues).toEqual([]);
    const q1 = snippet.questions[0]!;
    expect(q1.options.map((o) => o.why)).toEqual([
      'Applies the member discount on line 26 first.', 'Line 23 catches US standard for members.',
      'Misses the member branch altogether.', 'Reads the base rate and stops there.',
    ]);
    // An indented line after `why:` continues the rationale; it must not leak into the option text.
    expect(q1.options[3]!.text).toBe('$5.00 flat');
  });

  test('two `why:` lines under one option are a parse error', () => {
    const md = sub(GOLD_MD, '- [x] Nothing\n', '- [x] Nothing\n  why: One.\n  why: Two.\n');
    expect(parseSnippet(md, 'x.md').issues.map((i) => i.rule)).toContain('parse/question-body');
  });

  test('`point:` lines after `answer:` are key points; an indented line continues the last one', () => {
    const md = sub(GOLD_MD, Q3_POINTS, 'point: First point here.\npoint: Second point\n  continues here.\n');
    const { snippet, issues } = parseSnippet(md, 'x.md');
    expect(issues).toEqual([]);
    const q3 = snippet.questions[2]!;
    expect(q3.points).toEqual(['First point here.', 'Second point continues here.']);
    expect(q3.answer).toMatch(/^Move the rates.*one place\.$/);
  });

  test('a short answer without points still parses (points: [])', () => {
    const { snippet } = parseSnippet(sub(GOLD_MD, Q3_POINTS, ''), 'x.md');
    expect(snippet.questions[2]!.points).toEqual([]);
    expect(snippet.questions[0]!.points).toEqual([]);
  });
});

describe('parse: parseLineRanges', () => {
  test.each([
    ['28', [[28, 28]]],
    ['28-31', [[28, 31]]],
    ['23, 28', [[23, 23], [28, 28]]],
    ['L23-25; 28', [[23, 25], [28, 28]]],
    ['23 and 28-29', [[23, 23], [28, 29]]],
    ['1,2,3,4', [[1, 1], [2, 2], [3, 3], [4, 4]]],
  ] as const)('%s', (answer, want) => {
    expect(parseLineRanges(answer)).toEqual(want);
  });
  test.each(['', 'line 28', '23, x', '23 28', '23,,'.replace(',,', ', -')])('%j is malformed', (answer) => {
    expect(parseLineRanges(answer)).toBeNull();
  });
});

describe('parse: format multi-file', () => {
  test('one fence per file; line numbers run on across files', () => {
    const { snippet, issues } = parseMd(multiSnippet());
    expect(issues).toEqual([]);
    expect(snippet.files.map(({ name, start, end }) => ({ name, start, end }))).toEqual([
      { name: 'src/orders.ts', start: 1, end: 5 },
      { name: 'src/pricing.ts', start: 6, end: 8 },
    ]);
    expect(snippet.codeLines).toHaveLength(8);
    expect(snippet.codeLines[5]).toBe('export function rate(): number {');
    expect(snippet.code!.source).toBe(`${MF_ORDERS}\n${MF_PRICING}`);
    expect(snippet.code!.lang).toBe('typescript');
    expect(snippet.code!.line).toBe(snippet.files[0]!.line);
    expect(snippet.codeFences.map((f) => f.info)).toEqual(['file=src/orders.ts', 'file=src/pricing.ts']);
    expect(snippet.base).toBeNull();
  });

  test('a fence without file=, or the same file twice, is a parse error', () => {
    const missing = parseMd(multiSnippet({ code: multiCode(MF_ORDERS, MF_PRICING, 'typescript') }));
    expect(missing.issues.map((i) => i.rule)).toContain('parse/code-block');
    const twice = parseMd(multiSnippet({ code: multiCode(MF_ORDERS, MF_PRICING, 'typescript file=src/orders.ts') }));
    expect(twice.issues.find((i) => /appears twice/.test(i.message))).toBeDefined();
  });

  test('without `format: multi-file`, two fences are still an error', () => {
    const md = formatSnippet({ code: multiCode() });
    expect(parseMd(md).issues.map((i) => i.rule)).toContain('parse/code-block');
  });

  test('improvedFiles: changed files from the write-up, unchanged ones from ## Code, in ## Code order', () => {
    const { snippet } = parseMd(multiSnippet());
    const files = improvedFiles(snippet);
    expect(files.map((f) => [f.name, f.fence !== null])).toEqual([['src/orders.ts', true], ['src/pricing.ts', false]]);
    expect(files[1]!.source).toBe(MF_PRICING);
    expect(improvedSource(snippet)).toBe(`${MF_ORDERS_IMPROVED}\n${MF_PRICING}`);
    // a single-file snippet's improved source is its one fence
    const gold = parseSnippet(GOLD_MD, 'x.md').snippet;
    expect(improvedFiles(gold)).toEqual([]);
    expect(improvedSource(gold)).toMatch(/^from dataclasses/);
  });
});

describe('parse: format diff', () => {
  test('the `base` fence is the old version; `code` is the new one', () => {
    const { snippet, issues } = parseMd(diffSnippet());
    expect(issues).toEqual([]);
    expect(snippet.base!.source).toBe(DIFF_BASE);
    expect(snippet.base!.info).toBe('base');
    expect(snippet.code!.source).toBe(DIFF_NEW);
    expect(snippet.codeLines).toHaveLength(3);
    expect(snippet.files).toEqual([]);
  });

  test('a missing base, or a third fence, is a parse error', () => {
    const noBase = parseMd(diffSnippet({ code: diffCode().replace('typescript base', 'typescript') }));
    expect(noBase.issues.find((i) => /marked `base`/.test(i.message))).toBeDefined();
    const three = parseMd(diffSnippet({ code: `${diffCode()}\n\n\`\`\`typescript\nexport const x = 1;\n\`\`\`` }));
    expect(three.issues.find((i) => /exactly two fenced blocks/.test(i.message))).toBeDefined();
  });
});

// =============================================================================================

describe('validate: questions (A10)', () => {
  test('the fixture with why lines on every option is valid', () => {
    const issues = run(withWhy);
    expect(errorsOf(issues)).toEqual([]);
    expect(warnsOf(issues)).toEqual(['plan/missing']);
  });

  test('why on some options only warns', () => {
    const issues = run((md) => sub(md, '- [x] Nothing\n', '- [x] Nothing\n  why: Line 23 catches it.\n'));
    expect(warnsOf(issues)).toContain('questions/why');
    expect(errorsOf(issues)).toEqual([]);
  });

  test('option shape: a key much longer (or shorter) than every distractor warns', () => {
    const long = run((md) => sub(md, '- [x] Nothing\n', '- [x] Nothing at all, because members get free standard shipping to every address in the US\n'));
    expect(warnsOf(long)).toContain('questions/option-shape');
    expect(errorsOf(long)).toEqual([]);
    const short = run(then(
      (md) => sub(md, '- [ ] $5.00 flat\n', '- [ ] A flat five dollars per order\n'),
      (md) => sub(md, '- [x] Nothing\n', '- [x] $0\n'),
    ));
    expect(warnsOf(short)).toContain('questions/option-shape');
    // short values are one shape already: the fixture's options do not warn
    expect(warnsOf(run())).not.toContain('questions/option-shape');
  });

  test('a prompt or option that names another question\'s answer line is an error', () => {
    for (const prompt of ['Line 28 decides free shipping. A member picks standard shipping in the US; what do they pay?',
      'Lines 27 to 29 hold one rule. A member picks standard US shipping; what do they pay?',
      'Compare lines 23 and 28. A member picks standard US shipping; what do they pay?',
      'Read L27-29. A member picks standard US shipping; what do they pay?']) {
      const issues = run(q1Prompt(prompt));
      expect(errorsOf(issues), prompt).toEqual(['questions/leak']);
      expect(issues.filter((i) => i.rule === 'questions/leak')).toHaveLength(1); // one report per line
    }
    expect(errorsOf(run((md) => sub(md, '- [ ] $5.00 flat\n', '- [ ] Whatever line 28 charges\n')))).toContain('questions/leak');
    // another line, or the line question naming its own answer, is fine
    expect(errorsOf(run(q1Prompt('Line 23 decides it. A member picks standard US shipping; what do they pay?')))).toEqual([]);
    expect(errorsOf(run((md) => sub(md, 'Which line restates a business rule', 'Line 28 or another: which line restates a business rule')))).toEqual([]);
    // every place of a multi-range answer counts
    expect(errorsOf(run(then(lineAnswer('23, 28'), q1Prompt('Start at line 23. A member picks standard US shipping; what do they pay?'))))).toEqual(['questions/leak']);
  });

  test('mentionedLines reads every way prose points at a line', () => {
    expect(mentionedLines('line 4, then lines 7-8 and L10, L12-13, lines 20 to 21, lines 30, 31 and 33')).toEqual([4, 7, 8, 10, 12, 13, 20, 21, 30, 31, 33]);
    expect(mentionedLines('The headline names 28 items; Line items are listed.')).toEqual([]);
  });

  test('key points: 2 to 4 on short questions; none warns; only short questions take them', () => {
    expect(errorsOf(run(points('Only one.')))).toEqual(['short/points']);
    expect(errorsOf(run(points('One.', 'Two.', 'Three.', 'Four.', 'Five.')))).toEqual(['short/points']);
    expect(errorsOf(run(points('One point.', 'Two points.', 'Three points.', 'Four points.')))).toEqual([]);
    const none = run(points());
    expect(errorsOf(none)).toEqual([]);
    expect(warnsOf(none)).toContain('short/points');
    expect(errorsOf(run((md) => sub(md, 'answer: 28\n', 'answer: 28\npoint: Line 28 repeats line 23.\n')))).toContain('questions/points');
  });

  test('line answers: up to 3 places, together at most 5 lines, none on a blank edge', () => {
    expect(errorsOf(run(lineAnswer('23, 28')))).toEqual([]);
    expect(errorsOf(run(lineAnswer('L23 and L28')))).toEqual([]);
    expect(errorsOf(run(lineAnswer('22-23, 28-29')))).toEqual([]);
    expect(errorsOf(run(lineAnswer('2, 23, 28, 31')))).toEqual(['line/answer-format']);
    expect(errorsOf(run(lineAnswer('22-25, 28-29')))).toEqual(['line/span']);
    expect(errorsOf(run(lineAnswer('23, 26-27')))).toEqual(['line/blank']); // code line 27 is blank
    expect(errorsOf(run(lineAnswer('5, 28')))).toEqual(['line/blank']); // code line 5 is blank
    expect(errorsOf(run(lineAnswer('23, 40')))).toEqual(['line/range']);
    expect(errorsOf(run(lineAnswer('23, 28-26')))).toContain('line/start-end');
  });
});

describe('validate: front matter (A10)', () => {
  test('notice_first: a line or range inside the code, at most 8 lines', () => {
    expect(errorsOf(run(front('notice_first: L22-29')))).toEqual([]);
    expect(errorsOf(run(front('notice_first: 23')))).toEqual([]);
    for (const bad of ['L22-30', 'L40', 'L0', 'L9-3', 'the pricing block']) {
      expect(errorsOf(run(front(`notice_first: ${bad}`))), bad).toEqual(['front/notice-first']);
    }
  });

  test('false_alarm: clean snippets only, at least 12 words; a trap without one warns', () => {
    const alarm = 'false_alarm: "A reviewer asks for an enum here, but the two flags are private and every caller passes keywords."';
    expect(errorsOf(run(then(toClean, front(alarm))))).toEqual([]);
    expect(errorsOf(run(front(alarm)))).toEqual(['front/false-alarm']); // smell
    expect(errorsOf(run(then(toBug, front(alarm))))).toEqual(['front/false-alarm']);
    expect(errorsOf(run(then(toClean, front('false_alarm: Too short to explain anything.'))))).toEqual(['front/false-alarm']);
    expect(errorsOf(run(then(toClean, front('false_alarm: "A reviewer asks for an enum <b>here</b>, but the flags are private and callers pass keywords."'))))).toEqual(['md/raw-html']);
    const trap = run(then(toClean, front('clean_style: trap')));
    expect(errorsOf(trap)).toEqual([]);
    expect(warnsOf(trap)).toContain('front/false-alarm');
  });

  test('clean_style: trap | showcase | nits, on clean snippets only', () => {
    expect(errorsOf(run(then(toClean, front('clean_style: nits'))))).toEqual([]);
    expect(errorsOf(run(then(toClean, front('clean_style: perfect'))))).toEqual(['front/enum']);
    expect(errorsOf(run(front('clean_style: showcase')))).toEqual(['front/clean-style']);
  });

  test('the other optional fields are type-checked', () => {
    expect(errorsOf(run(front('path: async\nvariant_of: py-mid-001\nresembles: [flag-argument]\nquestions_in_order: true')))).toEqual([]);
    expect(errorsOf(run(front('path: frontend')))).toEqual(['front/enum']);
    expect(errorsOf(run(front('variant_of: the shipping one')))).toEqual(['front/type']);
    expect(errorsOf(run(front('format: zip')))).toEqual(['front/enum']);
    expect(errorsOf(run(front('questions_in_order: yes please')))).toEqual(['front/type']);
    expect(errorsOf(run(front('pr_description: Adds a lookup table for the rates and removes the branches.')))).toEqual(['format/pr']);
  });

  test('word ceilings only: a short write-up is fine, a long one still fails', () => {
    const terse = (md: string) => {
      const a = md.indexOf('### What to notice\n') + '### What to notice\n'.length;
      const b = md.indexOf('### Improved version');
      return `${md.slice(0, a)}Two flags.\n\n### Why it matters\nCallers guess.\n\n${md.slice(b)}`;
    };
    const issues = run(terse);
    expect(errorsOf(issues)).toEqual([]);
    expect(issues.map((i) => i.rule)).not.toContain('writeup/words');
  });
});

describe('validate: slot fields (A9) must match the plan', () => {
  const slot = (extra: string) => ({ plan: `${GOLD_SLOT}${extra}` });
  test.each([
    ['format', '  format: diff\n', (md: string) => md],
    ['path', '  path: async\n', (md: string) => md],
    ['variant_of', '  variant_of: py-mid-001\n', (md: string) => md],
    ['path (snippet only)', '', front('path: async')],
    ['variant_of (snippet only)', '', front('variant_of: py-mid-001')],
    ['format (snippet only)', '', front('format: multi-file')],
  ])('%s', (_name, extra, mutate) => {
    expect(errorsOf(run(mutate, slot(extra)))).toContain('plan/mismatch');
  });

  test('matching fields pass; `format: file` equals no format', () => {
    expect(run(front('path: async\nvariant_of: py-mid-001'), slot('  path: async\n  variant_of: py-mid-001\n'))).toEqual([]);
    expect(run(front('format: file'), slot(''))).toEqual([]);
    expect(run((md) => md, slot('  format: file\n'))).toEqual([]);
  });

  test('clean_style follows the slot, and a pre-A9 `trap: true` slot means trap', () => {
    const cleanSlot = (extra: string) => ({ plan: GOLD_SLOT.replace('kind: smell', 'kind: clean').replace('  primary: [Flag Argument, Repeated Switches]\n', '') + extra });
    const alarm = 'false_alarm: "A reviewer asks for an enum here, but the two flags are private and every caller passes keywords."';
    expect(errorsOf(run(then(toClean, front(`clean_style: trap\n${alarm}`)), cleanSlot('  clean_style: trap\n')))).toEqual([]);
    expect(errorsOf(run(then(toClean, front('clean_style: showcase')), cleanSlot('  clean_style: trap\n')))).toEqual(['plan/mismatch']);
    expect(errorsOf(run(toClean, cleanSlot('  clean_style: nits\n')))).toEqual(['plan/mismatch']);
    expect(errorsOf(run(toClean, cleanSlot('  trap: true\n')))).toEqual(['plan/mismatch']);
    expect(errorsOf(run(then(toClean, front(`clean_style: trap\n${alarm}`)), cleanSlot('  trap: true\n')))).toEqual([]);
  });
});

describe('validate: multi-file and diff snippets', () => {
  const FORMAT_RULES = /^(parse\/|code\/|format\/|tell\/|kind\/improved|front\/(enum|type))/;
  // The fixtures are shorter than a real snippet: code/line-count is not what these tests are about.
  const formatErrors = (root: string) => errorsOf(validateAll({ root }).issues).filter((r) => FORMAT_RULES.test(r) && r !== 'code/line-count');

  test('a well-formed multi-file snippet has no format errors (each file is checked by the formatter on its own)', () => {
    expect(formatErrors(formatRoot(multiSnippet()))).toEqual([]);
  });

  test('a multi-file snippet needs 2 files, and `file=` on the improved fences', () => {
    const one = formatSnippet({ extraFront: 'format: multi-file', code: `\`\`\`typescript file=src/orders.ts\n${MF_ORDERS}\n\`\`\``, improved: MULTI_IMPROVED, review: '- L4 | smell | One review comment that is long enough to say what, why and what instead here.\n- L1 | nit | Another review comment that is long enough to say what, why and what instead.\n- L5 | nit | A third review comment that is long enough to say what, why and what instead.' });
    expect(formatErrors(formatRoot(one))).toContain('format/files');
    const unnamed = multiSnippet({ improved: `\`\`\`typescript\n${MF_ORDERS_IMPROVED}\n\`\`\`` });
    expect(formatErrors(formatRoot(unnamed))).toEqual(['format/files']);
  });

  test('a tell in the second file is reported at its own line, numbered as the listing', () => {
    const root = formatRoot(multiSnippet({ code: multiCode(MF_ORDERS, 'export function rate(): number {\n  return 3; // TODO real rates\n}') }));
    const tell = validateAll({ root }).issues.find((i) => i.rule === 'tell/comment')!;
    expect(tell.level).toBe('error');
    expect(tell.message).toMatch(/^code \(src\/pricing\.ts\) line 7:/);
    const md = readFileSync(join(root, 'content/typescript/mid/ts-mid-050.md'), 'utf8').split('\n');
    expect(md[tell.line - 1]).toContain('TODO real rates');
  });

  test('each file is formatter-checked and length-checked on its own', () => {
    const root = formatRoot(multiSnippet({ code: multiCode(MF_ORDERS, 'export function rate(): number { return 3 }') }));
    const issue = validateAll({ root }).issues.find((i) => i.rule === 'format/prettier')!;
    expect(issue.message).toMatch(/src\/pricing\.ts/);
  });

  test('a React listing may hold `.ts` modules, but the fence must match the extension', () => {
    const tsx = 'export function Total({ n }: { n: number }) {\n  return <p>{n}</p>;\n}';
    const code = (fence: string) => `\`\`\`tsx file=Total.tsx\n${tsx}\n\`\`\`\n\n\`\`\`${fence}\n${MF_PRICING}\n\`\`\``;
    const md = (fence: string) => formatSnippet({ id: 'react-mid-050', lang: 'react', extraFront: 'format: multi-file', code: code(fence), improved: `\`\`\`tsx file=Total.tsx\n${tsx.replace('{n}', '{n} items')}\n\`\`\``, review: '- L2 | smell | One review comment that is long enough to say what, why and what instead here.\n- L4 | nit | Another review comment that is long enough to say what, why and what instead.\n- L1 | nit | A third review comment that is long enough to say what, why and what instead.' });
    expect(formatErrors(formatRoot(md('typescript file=pricing.ts')))).toEqual([]);
    expect(formatErrors(formatRoot(md('typescript file=pricing.tsx')))).toEqual(['code/fence-lang']);
    expect(formatErrors(formatRoot(md('python file=pricing.py')))).toContain('code/fence-lang');
  });

  test('a well-formed diff snippet has no format errors', () => {
    expect(formatErrors(formatRoot(diffSnippet()))).toEqual([]);
  });

  test('diff: the base is shown before reveal, so it is linted; it must differ; pr_description is required', () => {
    const tell = formatErrors(formatRoot(diffSnippet({ code: diffCode(DIFF_BASE.replace('number[] {', 'number[] {\n  // TODO radix'), DIFF_NEW) })));
    expect(tell).toEqual(['tell/comment']);
    expect(formatErrors(formatRoot(diffSnippet({ code: diffCode(DIFF_NEW, DIFF_NEW) })))).toEqual(['format/diff']);
    expect(formatErrors(formatRoot(diffSnippet({ code: diffCode(DIFF_BASE.replace('return', 'return  '), DIFF_NEW) })))).toEqual(['format/prettier']);
    expect(formatErrors(formatRoot(diffSnippet({ extraFront: 'format: diff' })))).toEqual(['format/pr']);
    expect(formatErrors(formatRoot(diffSnippet({ code: diffCode().replace('typescript base', 'tsx base') })))).toContain('code/fence-lang');
  });
});

// =============================================================================================

describe('compile: teaching aids and meta fields', () => {
  let hl: CodeHighlighter;
  beforeAll(async () => { hl = await createCodeHighlighter(loadCodeTheme()); });
  const compileGold = async (mutate: Mutate) => {
    const root = track(goldRoot(mutate));
    const r = await compileAll({ root, hl, gate: false, write: false });
    expect(r.errors).toEqual([]);
    return r;
  };

  test('why, points, ranges, noticeFirst, questionsInOrder, path, variantOf', async () => {
    const r = await compileGold(then(withWhy, lineAnswer('23, 28'), front('notice_first: L22-29\nquestions_in_order: true\npath: async\nvariant_of: py-mid-001')));
    const s = r.snippets[0]!;
    const [q1, q2, q3] = s.questions as [Extract<typeof s.questions[number], { type: 'mcq' | 'multi' }>, Extract<typeof s.questions[number], { type: 'line' }>, Extract<typeof s.questions[number], { type: 'short' }>];
    expect(q1.why).toHaveLength(4);
    expect(q1.why![1]).toBe('Line 23 catches US standard for members.');
    expect(q2.accept).toEqual([23, 23]);
    expect(q2.ranges).toEqual([[23, 23], [28, 28]]);
    expect(q3.points).toEqual(['The rates move into a table keyed by zone and speed.', 'Countries map to zones in one place, so a new zone is new data.']);
    expect(s.noticeFirst).toEqual([22, 29]);
    expect(s.questionsInOrder).toBe(true);
    expect(r.index.snippets[0]).toMatchObject({ path: 'async', variantOf: 'py-mid-001', findings: 6, primary: 0, smells: ['Flag Argument', 'Repeated Switches', 'Magic Literals'] });
    expect(r.index.snippets[0]).not.toHaveProperty('format');
    expect(s.review[s.primary!]).toMatchObject({ start: 1, end: 1, severity: 'smell' });
  });

  test('defaults: no why, a single-range answer, no notice_first', async () => {
    const s = (await compileGold((md) => md)).snippets[0]!;
    expect(s.questions[0]).not.toHaveProperty('why');
    expect(s.questions[1]).not.toHaveProperty('ranges');
    expect(s).not.toHaveProperty('noticeFirst');
    expect(s).not.toHaveProperty('falseAlarm');
    expect(s).not.toHaveProperty('questionsInOrder');
    expect(s).not.toHaveProperty('pr');
    expect(s).not.toHaveProperty('files');
    expect(s).not.toHaveProperty('proof');
  });

  test('why on some options only: the others are empty strings', async () => {
    const s = (await compileGold((md) => sub(md, '- [x] Nothing\n', '- [x] Nothing\n  why: Line 23 catches it.\n'))).snippets[0]!;
    expect((s.questions[0] as { why?: string[] }).why).toEqual(['', 'Line 23 catches it.', '', '']);
  });

  test('clean: falseAlarm (inline HTML), resembles, no improved; findings exclude praise', async () => {
    const r = await compileGold(then(toClean, front('clean_style: trap\nfalse_alarm: "A reviewer asks for an `Enum` here, but the two flags are private and every caller passes keywords."\nresembles: [flag-argument]')));
    const s = r.snippets[0]!;
    expect(s.falseAlarm).toBe('A reviewer asks for an <code>Enum</code> here, but the two flags are private and every caller passes keywords.');
    expect(s.improved).toBeUndefined();
    expect(r.index.snippets[0]).toMatchObject({ kind: 'clean', resembles: ['flag-argument'], findings: 6, primary: 0 });
    expect(r.index.snippets[0]).not.toHaveProperty('smells');
  });

  test('bug: bugClass in the meta; the primary is the heaviest, then the narrowest finding', async () => {
    const r = await compileGold(toBug);
    expect(r.index.snippets[0]).toMatchObject({ bugClass: 'off-by-one', primary: 2 });
    expect(r.snippets[0]!.review[2]).toMatchObject({ start: 6, end: 20, severity: 'bug' });
    expect(r.index.snippets[0]).not.toHaveProperty('smells');
  });

  test('proof: the harness test and the checks verify recorded as passing', async () => {
    const root = track(goldRoot());
    write(root, 'verify/python/py-mid-017/conftest.py', '# not the test\n');
    const result = (ok: boolean) => ({
      id: 'py-mid-017', kind: 'smell', lang: 'python', ok, checks: [
        { name: 'pytest:original', ok: true, detail: '3 passed' },
        { name: 'harness', ok: true, detail: 'static rules' },
        { name: 'mypy', ok: false, detail: 'not run' },
        { name: 'sabotage', ok: true, detail: 'failed as required: 3 failed' },
      ],
    });
    const cache = (ok: boolean) => writeFileSync(verifyCacheFile(root), JSON.stringify({ version: CACHE_VERSION, entries: { 'py-mid-017': { hash: 'x', result: result(ok) } } }));
    mkdirSync(join(root, '.cache'), { recursive: true });
    cache(true);
    const s = (await compileAll({ root, hl, gate: false })).snippets[0]!;
    expect(s.proof).toMatchObject({ file: 'test_snippet.py', language: 'python', test: 'def test_placeholder():\n    assert True' });
    expect(s.proof!.testHtml).toHaveLength(2);
    expect(s.proof!.checks).toEqual([{ name: 'pytest:original', detail: '3 passed' }, { name: 'sabotage', detail: 'failed as required: 3 failed' }]);
    const json = JSON.parse(readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8')) as typeof s;
    expect(json.proof!.checks).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(root, 'public/data/index.json'), 'utf8')).snippets[0]).not.toHaveProperty('proof');
    // a failing record proves nothing, and the cached compile drops the stale proof
    cache(false);
    const again = (await compileAll({ root, hl, gate: false })).snippets[0]!;
    expect(again).not.toHaveProperty('proof');
  });
});

describe('compile: formats', () => {
  let hl: CodeHighlighter;
  beforeAll(async () => { hl = await createCodeHighlighter(loadCodeTheme()); });

  test('multi-file: files[], the joined code, and an improved version that covers every file', async () => {
    const r = await compileAll({ root: formatRoot(multiSnippet()), hl, gate: false, write: false });
    expect(r.errors).toEqual([]);
    const s = r.snippets[0]!;
    expect(s.format).toBe('multi-file');
    expect(r.index.snippets[0]!.format).toBe('multi-file');
    expect(s.files).toEqual([{ name: 'src/orders.ts', start: 1, end: 5 }, { name: 'src/pricing.ts', start: 6, end: 8 }]);
    expect(s.code.html).toHaveLength(8);
    expect(s.lines).toBe(8);
    expect(s.improved!.source).toBe(`${MF_ORDERS_IMPROVED}\n${MF_PRICING}`);
    expect(s.improved!.html).toHaveLength(8);
    // the diff only touches what changed: the unchanged second file is context, not a deletion
    expect(s.diff!.filter((d) => d.t !== ' ')).toHaveLength(4);
    expect(s.diff!.filter((d) => d.t !== '+').map((d) => d.html)).toEqual(s.code.html);
    expect(s.diff!.filter((d) => d.t !== '-').map((d) => d.html)).toEqual(s.improved!.html);
    // the file fences are in the toggle; a plain example fence stays in the prose
    const fourth = s.writeup[2]!.html;
    expect(fourth).toContain(IMPROVED_MARKER);
    expect(fourth.match(/<pre /g)).toHaveLength(1);
    expect(fourth).toContain('total');
  });

  test('multi-file: every changed file is joined, and unchanged ones are filled in', async () => {
    const improved = `${MULTI_IMPROVED}\n\n\`\`\`typescript file=src/pricing.ts\nexport function rate(): number {\n  return 4;\n}\n\`\`\``;
    const s = (await compileAll({ root: formatRoot(multiSnippet({ improved })), hl, gate: false, write: false })).snippets[0]!;
    expect(s.improved!.source).toBe(`${MF_ORDERS_IMPROVED}\n${MF_PRICING.replace('3', '4')}`);
    expect(s.writeup[2]!.html.match(/<pre /g)).toHaveLength(1);
  });

  test('diff: pr carries the description, the base and the base-to-new diff; code is the new version', async () => {
    const r = await compileAll({ root: formatRoot(diffSnippet()), hl, gate: false, write: false });
    expect(r.errors).toEqual([]);
    const s = r.snippets[0]!;
    expect(s.format).toBe('diff');
    expect(s.code.source).toBe(DIFF_NEW);
    expect(s.pr!.description).toMatch(/^Replace the arrow/);
    expect(s.pr!.descriptionHtml).toMatch(/^<p>Replace the arrow/);
    expect(s.pr!.base.source).toBe(DIFF_BASE);
    expect(s.pr!.base.html).toHaveLength(3);
    expect(s.pr!.diff.map((d) => d.t)).toEqual([' ', '-', '+', ' ']);
    // the fix is diffed against the code under review, not against the base
    expect(s.improved!.source).toBe(DIFF_BASE);
    expect(s.diff!.map((d) => d.t)).toEqual([' ', '-', '+', ' ']);
    expect(r.index.snippets[0]).toMatchObject({ format: 'diff', bugClass: 'off-by-one', findings: 3, primary: 1 });
  });
});

// =============================================================================================

describe('extract: formats', () => {
  const extract = (root: string) => {
    const [l] = loadAll(root);
    const r = extractSnippet(root, l!);
    if (typeof r === 'string') throw new Error(r);
    return r;
  };

  test('multi-file: original/<path> and improved/<path> per file, plus re-export stubs', () => {
    const root = formatRoot(multiSnippet());
    const r = extract(root);
    const dir = join(root, 'verify/typescript/ts-mid-050');
    expect(r.original).toBe(join(dir, 'original.ts'));
    expect(readFileSync(join(dir, 'original.ts'), 'utf8')).toBe("export * from './original/src/orders';\n");
    expect(readFileSync(join(dir, 'original/src/orders.ts'), 'utf8')).toBe(`${MF_ORDERS}\n`);
    expect(readFileSync(join(dir, 'original/src/pricing.ts'), 'utf8')).toBe(`${MF_PRICING}\n`);
    expect(readFileSync(join(dir, 'improved.ts'), 'utf8')).toBe("export * from './improved/src/orders';\n");
    expect(readFileSync(join(dir, 'improved/src/orders.ts'), 'utf8')).toBe(`${MF_ORDERS_IMPROVED}\n`);
    // the improved version restates only what changed; the unchanged file is copied so imports resolve
    expect(readFileSync(join(dir, 'improved/src/pricing.ts'), 'utf8')).toBe(`${MF_PRICING}\n`);
  });

  test('multi-file: re-extracting removes files that left the snippet, and a format change removes the folders', () => {
    const root = formatRoot(multiSnippet());
    const dir = join(root, 'verify/typescript/ts-mid-050');
    extract(root);
    write(root, 'verify/typescript/ts-mid-050/original/src/old.ts', 'export {};\n');
    extract(root);
    expect(existsSync(join(dir, 'original/src/old.ts'))).toBe(false);
    const single = formatSnippet({ code: `\`\`\`typescript\n${MF_ORDERS.replace("import { rate } from './pricing';\n\n", 'const rate = () => 3;\n\n')}\n\`\`\``, improved: `\`\`\`typescript\n${MF_PRICING}\n\`\`\`` });
    write(root, 'content/typescript/mid/ts-mid-050.md', single);
    extract(root);
    expect(existsSync(join(dir, 'original'))).toBe(false);
    expect(existsSync(join(dir, 'improved'))).toBe(false);
    expect(readFileSync(join(dir, 'original.ts'), 'utf8')).toMatch(/^const rate/);
  });

  test('multi-file: a path that leaves the folder is refused', () => {
    const root = formatRoot(multiSnippet({ code: multiCode(MF_ORDERS, MF_PRICING, 'typescript file=../escape.ts') }));
    const [l] = loadAll(root);
    expect(extractSnippet(root, l!)).toMatch(/relative path inside the snippet/);
  });

  test('multi-file Python: the folders are packages, so the stub and relative imports work as crg loads them', () => {
    const orders = 'from .pricing import rate\n\n\ndef total(n):\n    return n * rate()';
    const pricing = 'def rate():\n    return 3';
    const code = `\`\`\`python file=shop/orders.py\n${orders}\n\`\`\`\n\n\`\`\`python file=shop/pricing.py\n${pricing}\n\`\`\``;
    const improved = `\`\`\`python file=shop/orders.py\n${orders.replace('n * rate()', 'rate() * n')}\n\`\`\``;
    const root = formatRoot(formatSnippet({ id: 'py-mid-050', lang: 'python', extraFront: 'format: multi-file', code, improved }), { lang: 'python' });
    extract(root);
    const dir = join(root, 'verify/python/py-mid-050');
    expect(readFileSync(join(dir, 'original.py'), 'utf8')).toBe('from original.shop.orders import *  # noqa: F401,F403\n');
    expect(existsSync(join(dir, 'original/__init__.py'))).toBe(true);
    expect(existsSync(join(dir, 'improved/__init__.py'))).toBe(true);
    // Load both files the way verify/python/crg.py does: by path, with the harness dir on sys.path.
    const py = [
      'import importlib.util, sys',
      "sys.path.insert(0, '.')",
      'out = []',
      "for target in ('original', 'improved'):",
      "    spec = importlib.util.spec_from_file_location(f'crg_{target}_x', f'{target}.py')",
      '    mod = importlib.util.module_from_spec(spec)',
      '    spec.loader.exec_module(mod)',
      '    out.append(mod.total(2))',
      'print(out)',
    ].join('\n');
    const r = spawnSync(pythonExe(), ['-I', '-c', py], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    expect(r.stderr).toBe('');
    expect(r.stdout.trim()).toBe('[6, 6]');
  });

  test('diff: base.<ext> holds the old version, original.<ext> the version under review', () => {
    const root = formatRoot(diffSnippet());
    extract(root);
    const dir = join(root, 'verify/typescript/ts-mid-051');
    expect(readFileSync(join(dir, 'base.ts'), 'utf8')).toBe(`${DIFF_BASE}\n`);
    expect(readFileSync(join(dir, 'original.ts'), 'utf8')).toBe(`${DIFF_NEW}\n`);
    expect(readFileSync(join(dir, 'improved.ts'), 'utf8')).toBe(`${DIFF_BASE}\n`);
    // no longer a diff: base.ts goes
    write(root, 'content/typescript/mid/ts-mid-051.md', diffSnippet({ extraFront: '', code: `\`\`\`typescript\n${DIFF_NEW}\n\`\`\`` }));
    extract(root);
    expect(existsSync(join(dir, 'base.ts'))).toBe(false);
  });
});
