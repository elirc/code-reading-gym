// Enforces WCAG AA on the design tokens: 4.5:1 for text, 3:1 for large text and UI marks.
// The tokens are parsed straight out of tokens.css, so the stylesheet is the single source of truth.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import codeTheme from '../code-theme.json';

type Theme = 'light' | 'dark';
const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const at = css.indexOf(selector);
  if (at === -1) throw new Error(`tokens.css has no block for ${selector}`);
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

const tokens: Record<Theme, Record<string, string>> = {
  light: { ...block("[data-theme='light']"), '--code-bg': codeTheme.light.bg, '--code-tint': codeTheme.light.bgTint, '--code-fg': codeTheme.light.fg },
  dark: { ...block("[data-theme='dark']"), '--code-bg': codeTheme.dark.bg, '--code-tint': codeTheme.dark.bgTint, '--code-fg': codeTheme.dark.fg },
};

function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TONES = ['red', 'orange', 'amber', 'blue', 'grey', 'green'];

// [foreground, background] pairs that carry text: 4.5:1.
const TEXT_PAIRS: [string, string][] = [
  ...['--bg', '--surface', '--surface-2'].flatMap((bg) => ['--text', '--text-2', '--text-3'].map((fg): [string, string] => [fg, bg])),
  ['--accent-text', '--surface'],
  ['--accent-text', '--bg'],
  ['--accent-text', '--accent-soft'],
  ['--accent-text', '--surface-2'],
  ['--accent-text', '--code-tint'],
  ['--on-accent', '--accent'],
  ['--on-accent', '--accent-hover'],
  ['--ok-text', '--surface'],
  ['--err-text', '--surface'],
  ['--code-fg', '--code-bg'],
  ['--code-fg', '--code-tint'],
  ['--code-ln', '--code-bg'],
  ['--code-ln', '--code-tint'],
  ['--diff-add', '--code-tint'],
  ['--diff-del', '--code-tint'],
  ...TONES.map((t): [string, string] => [`--pill-${t}-fg`, `--pill-${t}-bg`]),
];

// Non-text UI: control borders, focus ring, selected-state bars, gutter markers: 3:1.
const UI_PAIRS: [string, string][] = [
  ['--border-strong', '--surface'],
  ['--border-strong', '--bg'],
  ['--accent', '--surface'],
  ['--accent', '--bg'],
  ['--accent', '--accent-soft'],
  ['--focus', '--surface'],
  ['--focus', '--bg'],
  ['--focus', '--code-bg'],
  ...TONES.flatMap((t): [string, string][] => [
    [`--mark-${t}`, '--code-bg'],
    [`--mark-${t}`, '--code-tint'],
    [`--mark-${t}`, '--surface'],
  ]),
];

describe.each(['light', 'dark'] as const)('%s theme contrast', (theme) => {
  const t = tokens[theme];
  const value = (name: string) => {
    const v = t[name];
    if (!v) throw new Error(`missing token ${name} in ${theme}`);
    return v;
  };

  it('defines the same tokens as the other theme', () => {
    expect(Object.keys(tokens.light).sort()).toEqual(Object.keys(tokens.dark).sort());
  });

  it.each(TEXT_PAIRS)('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(value(fg), value(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)('UI %s on %s is at least 3:1', (fg, bg) => {
    expect(contrast(value(fg), value(bg))).toBeGreaterThanOrEqual(3);
  });

  it('uses the highlighter surface colors unchanged', () => {
    expect(t['--code-bg']).toBe(codeTheme[theme].bg);
    expect(t['--code-tint']).toBe(codeTheme[theme].bgTint);
  });
});

describe('contrast helper', () => {
  it('matches known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
});
