import { describe, expect, test } from 'vitest';
import { countWords, parseLineAnswer, parseSnippet } from '../lib/parse.ts';
import { identParts, tokenize } from '../lib/tokenize.ts';
import { GOLD_MD, sub } from './helpers.ts';

const parse = (md: string) => parseSnippet(md, 'content/python/mid/py-mid-017.md');
const rulesOf = (md: string) => parse(md).issues.map((i) => i.rule);

describe('parseSnippet on the gold snippet', () => {
  const { snippet, issues } = parse(GOLD_MD);

  test('has no issues', () => {
    expect(issues).toEqual([]);
  });

  test('front matter with line numbers', () => {
    expect(snippet.front.id).toBe('py-mid-017');
    expect(snippet.front.bug_class).toBeNull();
    expect(snippet.front.tags).toEqual(['flag-argument', 'repeated-switches', 'magic-literals', 'primitive-obsession']);
    expect(snippet.frontLines.id).toBe(2);
    expect(snippet.frontLines.est_minutes).toBe(15);
  });

  test('code block', () => {
    expect(snippet.code?.lang).toBe('python');
    expect(snippet.codeLines).toHaveLength(31);
    expect(snippet.codeLines[0]).toBe('def calculate_shipping(order, express=False, is_member=False):');
    expect(snippet.codeLines[30]).toBe('    return round(cost, 2)');
    expect(snippet.code?.line).toBe(20); // the opening fence
  });

  test('questions', () => {
    expect(snippet.hasQuestionsSection).toBe(true);
    expect(snippet.questions.map((q) => [q.n, q.type])).toEqual([[1, 'mcq'], [2, 'line'], [3, 'short']]);
    const [q1, q2, q3] = snippet.questions;
    expect(q1!.options.map((o) => o.correct)).toEqual([false, true, false, false]);
    expect(q1!.options[3]!.text).toBe('$5.00 flat');
    expect(q1!.explanation).toMatch(/^Line 23 zeroes/);
    expect(q2!.answer).toBe('28');
    expect(q3!.answer).toMatch(/^Move the rates into a lookup table/);
    expect(q3!.explanation).toMatch(/nested `if express`/);
  });

  test('review comments', () => {
    expect(snippet.review).toHaveLength(7);
    expect(snippet.review[1]).toMatchObject({ start: 2, end: 4, severity: 'design' });
    expect(snippet.review[0]).toMatchObject({ start: 1, end: 1, severity: 'smell' });
    expect(snippet.review[0]!.comment).toMatch(/^Two booleans in the signature/);
  });

  test('write-up subsections, fences and word counts', () => {
    expect(snippet.writeup.map((w) => w.name)).toEqual(['Verdict', 'What to notice', 'Why it matters', 'Improved version', 'Takeaways', 'Go deeper']);
    const improved = snippet.writeup[3]!;
    expect(improved.fences).toHaveLength(1);
    expect(improved.fences[0]!.lang).toBe('python');
    expect(improved.fences[0]!.source.split('\n')).toHaveLength(64);
    expect(improved.words).toBe(17); // the one sentence above the code; the 64 code lines do not count
    const total = snippet.writeup.reduce((n, w) => n + w.words, 0);
    expect(total).toBeGreaterThanOrEqual(400);
    expect(total).toBeLessThanOrEqual(700);
  });
});

describe('parser errors carry file and line', () => {
  test('missing front matter', () => {
    const { issues } = parse(GOLD_MD.replace(/^---\n/, ''));
    expect(issues[0]).toMatchObject({ rule: 'parse/front-matter', line: 1, file: 'content/python/mid/py-mid-017.md', level: 'error' });
  });

  test('unclosed front matter', () => {
    expect(rulesOf(sub(GOLD_MD, 'est_minutes: 6\n---', 'est_minutes: 6\n'))).toContain('parse/front-matter');
  });

  test('invalid YAML reports the YAML line', () => {
    const { issues } = parse(sub(GOLD_MD, 'title: Shipping cost calculator', 'title: "Shipping cost calculator'));
    const yaml = issues.find((i) => i.rule === 'parse/yaml');
    expect(yaml).toBeDefined();
    expect(yaml!.line).toBeGreaterThanOrEqual(3);
    expect(yaml!.line).toBeLessThanOrEqual(16);
  });

  test('duplicate front matter key', () => {
    expect(rulesOf(sub(GOLD_MD, 'level: mid\n', 'level: mid\nlevel: senior\n'))).toContain('parse/yaml');
  });

  test('missing required section', () => {
    const { issues } = parse(sub(GOLD_MD, '## Review\n', '## Reviews\n'));
    expect(issues.map((i) => i.rule)).toEqual(expect.arrayContaining(['parse/section', 'parse/section-missing']));
    expect(issues.find((i) => i.rule === 'parse/section')!.line).toBe(74);
  });

  test('sections out of order', () => {
    const start = GOLD_MD.indexOf('## Questions');
    const end = GOLD_MD.indexOf('## Review');
    const moved = GOLD_MD.slice(0, start) + GOLD_MD.slice(end) + '\n' + GOLD_MD.slice(start, end);
    expect(rulesOf(moved)).toContain('parse/section-order');
  });

  test('two code blocks in ## Code', () => {
    expect(rulesOf(sub(GOLD_MD, '\n## Questions', '\n```python\nx = 1\n```\n\n## Questions'))).toContain('parse/code-block');
  });

  test('prose in ## Code', () => {
    const { issues } = parse(sub(GOLD_MD, '## Code\n', '## Code\nRead this carefully.\n'));
    expect(issues).toContainEqual(expect.objectContaining({ rule: 'parse/code-block', line: 19 }));
  });

  test('unclosed fence', () => {
    const md = GOLD_MD.slice(0, GOLD_MD.lastIndexOf('```\n\n### Takeaways')) + '\n### Takeaways\n- x\n';
    expect(rulesOf(md)).toContain('parse/fence');
  });

  test('malformed question header', () => {
    const { issues } = parse(sub(GOLD_MD, '### Q2 line', '### Question 2 (line)'));
    expect(issues).toContainEqual(expect.objectContaining({ rule: 'parse/question-header', line: 64 }));
  });

  test('text after the explanation', () => {
    expect(rulesOf(sub(GOLD_MD, 'answer: 28\n> Line 28 repeats', '> Line 28 repeats the test.\nanswer: 28\n> Line 28 repeats'))).toContain('parse/question-body');
  });

  test('malformed review line', () => {
    const { issues } = parse(sub(GOLD_MD, '- L23 | smell |', '- Line 23: smell:'));
    expect(issues).toContainEqual(expect.objectContaining({ rule: 'parse/review-line', line: 79 }));
  });

  test('text before the first write-up subsection', () => {
    expect(rulesOf(sub(GOLD_MD, '## Write-up\n', '## Write-up\nIntro paragraph.\n'))).toContain('parse/stray-text');
  });

  test('CRLF files parse the same', () => {
    const { snippet, issues } = parse(GOLD_MD.replace(/\n/g, '\r\n'));
    expect(issues).toEqual([]);
    expect(snippet.codeLines).toHaveLength(31);
    expect(snippet.codeLines.every((l) => !l.includes('\r'))).toBe(true);
  });

  test('headings inside a code fence are code, not sections', () => {
    const md = sub(GOLD_MD, 'def calculate_shipping(order, express=False, is_member=False):', '## Review\ndef calculate_shipping(order, express=False, is_member=False):');
    const { snippet, issues } = parse(md);
    expect(issues).toEqual([]);
    expect(snippet.codeLines[0]).toBe('## Review');
    expect(snippet.codeLines).toHaveLength(32);
  });
});

describe('helpers', () => {
  test('countWords skips fenced code', () => {
    expect(countWords('One two three.\n\n```python\nx = 1  # four five\n```\n\n- six `seven` -- 8')).toBe(6);
  });

  test('parseLineAnswer', () => {
    expect(parseLineAnswer('28')).toEqual([28, 28]);
    expect(parseLineAnswer('28-31')).toEqual([28, 31]);
    expect(parseLineAnswer('L28 - L31')).toEqual([28, 31]);
    expect(parseLineAnswer('about 28')).toBeNull();
  });

  test('tokenize separates comments, strings and identifiers (python)', () => {
    const toks = tokenize('def f(x):\n    """Doc with bug."""\n    y = "# not a comment"  # real comment\n    return y', 'python');
    expect(toks.filter((t) => t.type === 'comment').map((t) => t.text)).toEqual(['"""Doc with bug."""', '# real comment']);
    expect(toks.filter((t) => t.type === 'string').map((t) => t.text)).toEqual(['"# not a comment"']);
    expect(toks.find((t) => t.text === 'return')!.line).toBe(4);
  });

  test('tokenize separates comments, strings and identifiers (js)', () => {
    const toks = tokenize('const a = `x ${b + "//s"} y`; // c1\n/* c2\n */ const re = /\\/\\/[a-z]/g; const u = "http://x";', 'js');
    expect(toks.filter((t) => t.type === 'comment').map((t) => t.text)).toEqual(['// c1', '/* c2\n */']);
    expect(toks.filter((t) => t.type === 'string')).toHaveLength(3);
    expect(toks.find((t) => t.text === 're')!.line).toBe(3);
  });

  test('identParts', () => {
    expect(identParts('buggyTotal')).toEqual(['buggy', 'total']);
    expect(identParts('MAX_RETRY_count2')).toEqual(['max', 'retry', 'count', '2']);
    expect(identParts('parseHTTPResponse')).toEqual(['parse', 'http', 'response']);
    expect(identParts('debugLog')).toEqual(['debug', 'log']);
  });
});
