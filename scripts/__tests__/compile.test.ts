import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bundledThemes } from 'shiki';
import type { IndexFile, Snippet } from '../../src/types.ts';
import { compileAll } from '../compile.ts';
import { firstListItem } from '../validate.ts';
import { AA, assertContrast, contrast, nudge, passes } from '../lib/contrast.ts';
import { type CodeHighlighter, SHIKI_THEMES, createCodeHighlighter, loadCodeTheme } from '../lib/highlight.ts';
import { IMPROVED_MARKER, renderBlock, renderInline } from '../lib/markdown.ts';
import { addMini, goldRoot, removeRoot, sub, write } from './helpers.ts';

const theme = loadCodeTheme();
let hl: CodeHighlighter;
const roots: string[] = [];
beforeAll(async () => { hl = await createCodeHighlighter(theme); });
afterAll(() => roots.forEach(removeRoot));

/** Every --sl / --sd colour that appears in a piece of emitted HTML. */
function emittedColors(html: string): { light: string[]; dark: string[] } {
  return {
    light: [...html.matchAll(/--sl:(#[0-9a-f]{6})/g)].map((m) => m[1]!),
    dark: [...html.matchAll(/--sd:(#[0-9a-f]{6})/g)].map((m) => m[1]!),
  };
}

describe('code-theme.json', () => {
  test('keeps the agreed backgrounds and has AA foregrounds', () => {
    expect(theme.light.bg).toBe('#fafbfc');
    expect(theme.light.bgTint).toBe('#eef2f7');
    expect(theme.dark.bg).toBe('#12161c');
    expect(theme.dark.bgTint).toBe('#1b222c');
    expect(passes(theme.light.fg, theme.light)).toBe(true);
    expect(passes(theme.dark.fg, theme.dark)).toBe(true);
  });
});

describe('contrast nudger', () => {
  test('WCAG contrast maths', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrast('#fff', '#ffffff')).toBe(1);
  });

  test('a passing colour is returned unchanged', () => {
    expect(nudge('#24292E', theme.light, 'light')).toBe('#24292e');
    expect(nudge('#e1e4e8', theme.dark, 'dark')).toBe('#e1e4e8');
  });

  test('a failing colour is darkened in light mode and lightened in dark mode', () => {
    const comment = '#6a737d'; // GitHub comment grey: under 4.5 on the tinted light background and on dark
    expect(passes(comment, theme.light)).toBe(false);
    expect(passes(comment, theme.dark)).toBe(false);
    const light = nudge(comment, theme.light, 'light');
    const dark = nudge(comment, theme.dark, 'dark');
    expect(passes(light, theme.light)).toBe(true);
    expect(passes(dark, theme.dark)).toBe(true);
    expect(contrast(light, '#ffffff')).toBeGreaterThan(contrast(comment, '#ffffff')); // darker
    expect(contrast(dark, '#000000')).toBeGreaterThan(contrast(comment, '#000000')); // lighter
  });

  test('is deterministic and idempotent', () => {
    expect(nudge('#6a737d', theme.dark, 'dark')).toBe(nudge('#6a737d', theme.dark, 'dark'));
    expect(nudge(nudge('#6a737d', theme.dark, 'dark'), theme.dark, 'dark')).toBe(nudge('#6a737d', theme.dark, 'dark'));
  });

  test('colours with alpha are flattened onto the background first', () => {
    const out = nudge('#24292e80', theme.light, 'light');
    expect(out).toMatch(/^#[0-9a-f]{6}$/);
    expect(passes(out, theme.light)).toBe(true);
  });

  test('every colour of both Shiki themes passes after the nudge', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const t = (await bundledThemes[SHIKI_THEMES[mode]]()).default;
      const colors = new Set<string>();
      for (const rule of t.tokenColors ?? []) {
        const fg = rule.settings?.foreground;
        if (typeof fg === 'string' && fg.startsWith('#')) colors.add(fg);
      }
      expect(colors.size).toBeGreaterThan(5);
      for (const c of colors) {
        const out = nudge(c, theme[mode], mode);
        expect(contrast(out, theme[mode].bg), `${mode} ${c} -> ${out} on bg`).toBeGreaterThanOrEqual(AA);
        expect(contrast(out, theme[mode].bgTint), `${mode} ${c} -> ${out} on bgTint`).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  test('a sweep of the RGB cube always lands on a passing colour', () => {
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    for (let r = 0; r <= 255; r += 51) for (let g = 0; g <= 255; g += 51) for (let b = 0; b <= 255; b += 51) {
      const c = `#${hex(r)}${hex(g)}${hex(b)}`;
      expect(passes(nudge(c, theme.light, 'light'), theme.light), `light ${c}`).toBe(true);
      expect(passes(nudge(c, theme.dark, 'dark'), theme.dark), `dark ${c}`).toBe(true);
    }
  });

  test('the build assertion throws on a failing colour', () => {
    expect(() => assertContrast(['#6a737d'], theme.dark, 'dark')).toThrow(/Contrast assertion failed/);
    expect(() => assertContrast(['#e1e4e8'], theme.dark, 'dark')).not.toThrow();
  });
});

describe('highlighter', () => {
  const SAMPLES: [string, string][] = [
    ['python', 'import os\n\n# comment\n@dataclass(frozen=True)\nclass A:\n    x: int = 0\n\n    def f(self, y: str = "a") -> bool:\n        """doc"""\n        return self.x > 1 and not y  # trailing\n'],
    ['typescript', "// c\nexport type A<T> = { readonly [K in keyof T]?: T[K] };\nexport async function f(x: number): Promise<string> {\n  /* block */ return `n=${x}` + 'a' + /re+/g.source;\n}\n"],
    ['tsx', "import { useState } from 'react';\nexport function C({ a }: { a: string }) {\n  const [n, setN] = useState(0);\n  return <button className=\"x\" onClick={() => setN(n + 1)}>{a} &amp; {n}</button>; // c\n}\n"],
    ['javascript', "import fs from 'node:fs';\nconst x = { a: 1, 'b': null, c: undefined };\nexport default class Q extends Base { #p = 1; static s() { return new.target; } }\n"],
    ['json', '{"a": [1, true, null, "s"]}'],
    ['bash', 'npm run content -- --only python # c'],
    ['sql', "SELECT id FROM users WHERE name = 'x' -- c"],
  ];

  test('no emitted colour fails AA on bg or bgTint, in any language', () => {
    for (const [lang, code] of SAMPLES) {
      const html = hl.lines(code, lang).join('\n');
      const { light, dark } = emittedColors(html);
      expect(light.length, lang).toBeGreaterThan(0);
      for (const c of light) expect(passes(c, theme.light), `${lang} light ${c}`).toBe(true);
      for (const c of dark) expect(passes(c, theme.dark), `${lang} dark ${c}`).toBe(true);
    }
    expect(() => hl.assertContrast()).not.toThrow();
    for (const c of hl.used.light) expect(passes(c, theme.light)).toBe(true);
    for (const c of hl.used.dark) expect(passes(c, theme.dark)).toBe(true);
  });

  test('one string per line, empty lines are empty strings', () => {
    const out = hl.lines('a = 1\n\nb = 2', 'python');
    expect(out).toHaveLength(3);
    expect(out[1]).toBe('');
    expect(out[0]).toMatch(/^<span style="--sl:#[0-9a-f]{6};--sd:#[0-9a-f]{6}">/);
  });

  test('escapes HTML and preserves tabs', () => {
    const [line] = hl.lines('\tif a < b and c > "x&y":', 'python');
    expect(line).toContain('\t');
    expect(line).toContain('&lt;');
    expect(line).toContain('&gt;');
    expect(line).toContain('&quot;x&amp;y&quot;');
    expect(line!.replace(/<\/?span[^>]*>/g, '')).not.toMatch(/[<>]/);
    const text = line!.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    expect(text).toBe('\tif a < b and c > "x&y":');
  });

  test('unknown languages fall back to plain text', () => {
    const out = hl.lines('<b>hi</b>', 'klingon');
    expect(out[0]).toContain('&lt;b&gt;hi&lt;/b&gt;');
  });
});

describe('markdown rendering', () => {
  test('raw HTML in prose is escaped, never rendered', () => {
    const html = renderBlock('Wrap it in a <div class="x"> and never use <script>alert(1)</script>.\n\n<iframe src="https://example.com"></iframe>\n\n<img src=x onerror=alert(1)>', hl);
    expect(html).not.toMatch(/<(div|script|iframe|img)\b/i);
    expect(html).toContain('&#x3C;div class="x">');
    expect(html).toContain('&#x3C;script>alert(1)&#x3C;/script>');
    expect(html).toContain('&#x3C;iframe');
  });

  test('remark-rehype without allowDangerousHtml would drop raw HTML; we keep it as visible text', () => {
    const html = renderInline('Use `<div>` or <span>plain</span> text', hl);
    expect(html).toBe('Use <code>&#x3C;div></code> or &#x3C;span>plain&#x3C;/span> text');
  });

  test('unsafe links lose their href, safe links get rel', () => {
    const html = renderBlock('[bad](javascript:alert(1)) [data](data:text/html,x) [rel](/etc/passwd) [ok](https://react.dev/learn) ![alt text](https://example.com/x.png)', hl);
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text');
    expect(html).not.toContain('<img');
    expect(html).toContain('alt text');
    expect(html).toContain('<a href="https://react.dev/learn" rel="noopener noreferrer">ok</a>');
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  test('GFM works: tables, strikethrough, lists', () => {
    const html = renderBlock('| a | b |\n| - | -: |\n| 1 | 2 |\n\n~~old~~ **new**\n\n- one\n- two', hl);
    expect(html).toContain('<table>');
    expect(html).toContain('<td align="right">2</td>');
    expect(html).toContain('<del>old</del>');
    expect(html).toContain('<li>one</li>');
  });

  test('code fences go through Shiki in block form', () => {
    const html = renderBlock('Before.\n\n```python\nx = 1\n\nprint("<b>")\n```\n\nAfter.', hl);
    expect(html).toContain('<pre class="crg-code" data-lang="python"><code><span class="line"><span style="--sl:');
    expect(html.match(/<span class="line">/g)).toHaveLength(3);
    expect(html).toContain('<span class="line"></span>');
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
    for (const c of emittedColors(html).light) expect(passes(c, theme.light)).toBe(true);
  });

  test('the improved marker replaces only the first fence', () => {
    const md = 'Intro.\n\n```python\nx = 1\n```\n\nThen:\n\n```python\ny = 2\n```';
    const html = renderBlock(md, hl, { improvedMarker: true });
    expect(html).toContain(IMPROVED_MARKER);
    expect(html.match(/<pre /g)).toHaveLength(1);
    expect(html).not.toContain('x</span>');
    expect(renderBlock(md, hl).match(/<pre /g)).toHaveLength(2);
    expect(renderBlock('<div data-crg-improved></div>', hl)).not.toContain('<div');
  });

  test('inline rendering unwraps paragraphs', () => {
    expect(renderInline('Line 28 repeats the `US` test.', hl)).toBe('Line 28 repeats the <code>US</code> test.');
    expect(renderInline('One.\n\nTwo.', hl)).toBe('One.<br>Two.');
    expect(renderInline('$5.00 flat', hl)).toBe('$5.00 flat');
  });
});

describe('compileAll on the gold snippet', () => {
  let root: string;
  let snippet: Snippet;
  let index: IndexFile;
  beforeAll(async () => {
    root = goldRoot();
    roots.push(root);
    write(root, 'public/data/s/py-mid-999.json', '{"stale":true}\n');
    const result = await compileAll({ root, hl, gate: false });
    expect(result.errors).toEqual([]);
    expect(result.removed).toEqual(['py-mid-999.json']);
    snippet = JSON.parse(readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8')) as Snippet;
    index = JSON.parse(readFileSync(join(root, 'public/data/index.json'), 'utf8')) as IndexFile;
  });

  test('index.json holds metadata only', () => {
    expect(index.version).toBe(1);
    expect(new Date(index.builtAt).toISOString()).toBe(index.builtAt);
    expect(index.snippets).toEqual([{
      id: 'py-mid-017', title: 'Shipping cost calculator', lang: 'python', level: 'mid', lines: 31, lengthBucket: 'short',
      estMinutes: 6, hasQuestions: true, domain: 'shipping', kind: 'smell', topic: 'refactoring',
      tags: ['flag-argument', 'repeated-switches', 'magic-literals', 'primitive-obsession'],
      headline: 'Two flag arguments hide six pricing rules',
      smells: ['Flag Argument', 'Repeated Switches', 'Magic Literals'],
      findings: 6, primary: 0,
      keyIdea: 'Boolean parameters are a smell at the call site first: if the call reads <code>f(x, True, False)</code>, reach for an enum or keyword-only arguments.',
    }]);
  });

  test('keyIdea: the first Takeaways bullet as inline HTML, on the snippet and its index entry', () => {
    expect(snippet.keyIdea).toBe('Boolean parameters are a smell at the call site first: if the call reads <code>f(x, True, False)</code>, reach for an enum or keyword-only arguments.');
    expect(index.snippets[0]!.keyIdea).toBe(snippet.keyIdea);
  });

  test('stale snippet files are removed', () => {
    expect(readdirSync(join(root, 'public/data/s'))).toEqual(['py-mid-017.json']);
  });

  test('code: one highlighted string per line', () => {
    expect(snippet.code.language).toBe('python');
    expect(snippet.code.html).toHaveLength(31);
    expect(snippet.code.source.split('\n')).toHaveLength(31);
    expect(snippet.code.html[4]).toBe('');
    expect(snippet.code.html[0]).toContain('calculate_shipping');
    expect(snippet.context).toBe('Pricing helper in a Django storefront, called from checkout and the cart preview.');
  });

  test('questions', () => {
    expect(snippet.questions.map((q) => [q.id, q.type])).toEqual([['q1', 'mcq'], ['q2', 'line'], ['q3', 'short']]);
    const [q1, q2, q3] = snippet.questions;
    expect(q1).toMatchObject({ correct: [1], options: ['The standard US rate minus 10%', 'Nothing', 'The full standard US rate', '$5.00 flat'] });
    expect(q2).toMatchObject({ accept: [28, 28] });
    expect(q3!.explanation).toContain('<code>if express</code>');
    expect(q3!.explanation).not.toContain('<p>');
    expect((q3 as { modelAnswer: string }).modelAnswer).toMatch(/^Move the rates/);
  });

  test('review is sorted by end, then start', () => {
    expect(snippet.review.map((r) => [r.start, r.end])).toEqual([[1, 1], [2, 4], [6, 20], [23, 23], [22, 29], [1, 31], [31, 31]]);
    expect(snippet.review[0]!.html).toMatch(/^<p>Two booleans in the signature\./);
    expect(snippet.review[0]!.html).toContain('<code>calculate_shipping(order, True, False)</code>');
  });

  test('write-up: fixed sections, improved code replaced by the marker', () => {
    expect(snippet.writeup.map((w) => w.section)).toEqual(['What to notice', 'Why it matters', 'Improved version', 'Takeaways', 'Go deeper']);
    expect(snippet.writeup[2]!.html).toContain(IMPROVED_MARKER);
    expect(snippet.writeup[2]!.html).not.toContain('<pre');
    expect(snippet.writeup[3]!.html).toMatch(/^<ul>/);
    expect(snippet.writeup[4]!.html).toContain('<em>Refactoring</em>');
  });

  test('improved + diff', () => {
    expect(snippet.improved!.html).toHaveLength(64);
    expect(snippet.improved!.source.split('\n')).toHaveLength(64);
    const diff = snippet.diff!;
    const original = diff.filter((d) => d.t !== '+').map((d) => d.html);
    const improved = diff.filter((d) => d.t !== '-').map((d) => d.html);
    expect(original).toEqual(snippet.code.html);
    expect(improved).toEqual(snippet.improved!.html);
    expect(diff.some((d) => d.t === '+')).toBe(true);
    expect(diff.some((d) => d.t === '-')).toBe(true);
  });

  test('smells, refactorings, bugClass', () => {
    expect(snippet.smells).toEqual(['Flag Argument', 'Repeated Switches', 'Magic Literals']);
    expect(snippet.refactorings).toEqual(['Remove Flag Argument', 'Replace Conditional with Lookup Table', 'Split Phase']);
    expect(snippet.bugClass).toBeNull();
  });

  test('every colour in the emitted JSON passes AA', () => {
    const { light, dark } = emittedColors(JSON.stringify(snippet));
    expect(light.length).toBeGreaterThan(100);
    for (const c of new Set(light)) expect(passes(c, theme.light), `light ${c}`).toBe(true);
    for (const c of new Set(dark)) expect(passes(c, theme.dark), `dark ${c}`).toBe(true);
  });

  test('rebuilding is byte-identical, builtAt included when nothing changed', async () => {
    const before = { i: readFileSync(join(root, 'public/data/index.json'), 'utf8'), s: readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8') };
    const again = await compileAll({ root, hl, gate: false });
    expect(again.written).toBe(0);
    expect(readFileSync(join(root, 'public/data/index.json'), 'utf8')).toBe(before.i);
    expect(readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8')).toBe(before.s);
  });
});

describe('compileAll on a mixed library', () => {
  test('index order is python, typescript, react, node; then level; then id. Clean snippets have no improved/diff', async () => {
    const root = goldRoot();
    roots.push(root);
    const code = Array.from({ length: 10 }, (_, i) => `export const v${i} = ${i};`).join('\n');
    for (const [id, lang, level, fence] of [
      ['node-junior-002', 'node', 'junior', 'javascript'], ['react-senior-001', 'react', 'senior', 'tsx'], ['ts-mid-003', 'typescript', 'mid', 'typescript'],
      ['ts-junior-010', 'typescript', 'junior', 'typescript'], ['ts-junior-002', 'typescript', 'junior', 'typescript'], ['react-junior-005', 'react', 'junior', 'tsx'],
    ] as const) {
      addMini(root, { id, lang, level, kind: id === 'ts-mid-003' ? 'bug' : 'clean', fence, code, improved: id === 'ts-mid-003' ? `${code}\nexport const fixed = true;` : undefined }, {});
    }
    const result = await compileAll({ root, hl, gate: false });
    expect(result.errors).toEqual([]);
    expect(result.index.snippets.map((s) => s.id)).toEqual(['py-mid-017', 'ts-junior-002', 'ts-junior-010', 'ts-mid-003', 'react-junior-005', 'react-senior-001', 'node-junior-002']);
    const clean = result.snippets.find((s) => s.id === 'ts-junior-002')!;
    expect(clean.improved).toBeUndefined();
    expect(clean.diff).toBeUndefined();
    expect(clean.hasQuestions).toBe(false);
    expect(clean.questions).toEqual([]);
    const bug = result.snippets.find((s) => s.id === 'ts-mid-003')!;
    expect(bug.bugClass).toBe('off-by-one');
    expect(bug.diff!.filter((d) => d.t === '+')).toHaveLength(1);
    expect(bug.writeup[2]).toMatchObject({ section: 'Fixed version' });
    expect(bug.writeup[2]!.html).toContain(IMPROVED_MARKER);
  });

  test('a snippet that cannot be compiled fails the build and nothing is written', async () => {
    const root = goldRoot((md) => sub(md, '## Review\n', '## Reviews\n'));
    roots.push(root);
    const result = await compileAll({ root, hl, gate: false });
    expect(result.errors).toHaveLength(1);
    expect(existsSync(join(root, 'public/data/index.json'))).toBe(false);
  });
});

describe('keyIdea (A11)', () => {
  test('firstListItem takes the first bullet of the first list, continuation lines included', () => {
    expect(firstListItem('- One idea.\n- Two.\n')).toBe('One idea.');
    expect(firstListItem('1. First, *really*.\n2. Second.\n')).toBe('First, *really*.');
    expect(firstListItem('- A sentence that\n  wraps onto a second line.\n- Next.\n')).toBe('A sentence that\nwraps onto a second line.');
    expect(firstListItem('Just prose, no list.\n')).toBeNull();
    expect(firstListItem('')).toBeNull();
  });

  test('the key idea is sanitized: raw HTML stays literal text, inline code renders', async () => {
    const root = goldRoot((md) => sub(md, /^- Boolean parameters .*$/m, '- Read `flag` at the <script>alert(1)</script> call site.'));
    roots.push(root);
    const result = await compileAll({ root, hl, gate: false, write: false });
    expect(result.errors).toEqual([]);
    const s = result.snippets[0]!;
    expect(s.keyIdea).toBe('Read <code>flag</code> at the &#x3C;script>alert(1)&#x3C;/script> call site.');
    expect(result.index.snippets[0]!.keyIdea).toBe(s.keyIdea);
  });

  test('no Takeaways list means no keyIdea field', async () => {
    const root = goldRoot((md) => sub(md, /### Takeaways\n(?:- .*\n)+/, '### Takeaways\nPlain prose instead of bullets.\n'));
    roots.push(root);
    const result = await compileAll({ root, hl, gate: false, write: false });
    expect(result.errors).toEqual([]);
    expect(result.snippets[0]!.keyIdea).toBeUndefined();
    expect('keyIdea' in result.index.snippets[0]!).toBe(false);
  });
});

describe('red-team regressions: compile', () => {
  test('finding 5: a very long line is tokenised completely (no 500 ms cut-off)', () => {
    const source = `const xs = [${Array.from({ length: 3000 }, (_, i) => `'v${i}'`).join(', ')}];`;
    const [html] = hl.lines(source, 'typescript');
    // Every string literal keeps its string colour; a timed-out line would end in one plain run.
    expect(html!.match(/<span /g)!.length).toBeGreaterThan(3000);
    expect(html).toContain('v2999');
  });

  test('contextHtml is sanitized inline HTML rendered from context', async () => {
    const root = goldRoot((md) => sub(md, /^context: .*$/m, 'context: Pricing helper called from `checkout` and <b>the cart</b> preview.'));
    roots.push(root);
    const result = await compileAll({ root, hl, gate: false });
    const s = result.snippets[0]!;
    expect(s.context).toBe('Pricing helper called from `checkout` and <b>the cart</b> preview.');
    expect(s.contextHtml).toBe('Pricing helper called from <code>checkout</code> and &#x3C;b>the cart&#x3C;/b> preview.');
  });

  test('finding 20: only #/s/<id> hash links survive', () => {
    const html = renderBlock('[a](#verdict) [b](#/s/py-mid-017) [c](#user-content-fn-1) [d](#/browse)', hl);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('<a href="#/s/py-mid-017">b</a>');
  });

  test('finding 23: unchanged snippets come from the incremental cache and produce identical output', async () => {
    const root = goldRoot();
    roots.push(root);
    const first = await compileAll({ root, hl, gate: false });
    expect(first.reused).toBe(0);
    const json = readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8');
    const second = await compileAll({ root, hl, gate: false });
    expect(second.reused).toBe(1);
    expect(second.written).toBe(0);
    expect(readFileSync(join(root, 'public/data/s/py-mid-017.json'), 'utf8')).toBe(json);
    // an edit to the .md recompiles it
    write(root, 'content/python/mid/py-mid-017.md', sub(readFileSync(join(root, 'content/python/mid/py-mid-017.md'), 'utf8'), 'est_minutes: 6', 'est_minutes: 7'));
    const third = await compileAll({ root, hl, gate: false });
    expect(third.reused).toBe(0);
    expect(third.snippets[0]!.estMinutes).toBe(7);
    // --no-cache recompiles and still agrees
    const fourth = await compileAll({ root, hl, gate: false, cache: false });
    expect(fourth.reused).toBe(0);
    expect(fourth.written).toBe(0);
  });

  test('finding 22: two fresh builds of the same content differ only in builtAt', async () => {
    const a = goldRoot();
    const b = goldRoot();
    roots.push(a, b);
    await compileAll({ root: a, hl, gate: false });
    await compileAll({ root: b, hl, gate: false });
    expect(readFileSync(join(a, 'public/data/s/py-mid-017.json'), 'utf8')).toBe(readFileSync(join(b, 'public/data/s/py-mid-017.json'), 'utf8'));
    const strip = (root: string) => ({ ...(JSON.parse(readFileSync(join(root, 'public/data/index.json'), 'utf8')) as IndexFile), builtAt: '' });
    expect(strip(a)).toEqual(strip(b));
  });

  test('blocker 4: the gate refuses an unverified or invalid library and writes nothing', async () => {
    const root = goldRoot();
    roots.push(root);
    const refused = await compileAll({ root, hl });
    expect(refused.errors.map((e) => e.file)).toEqual(['gate']);
    expect(refused.errors[0]!.message).toMatch(/no passing verify result/);
    expect(existsSync(join(root, 'public/data'))).toBe(false);
  });
});
