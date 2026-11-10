// Build-time syntax highlighting. One HTML string per source line; each token is
// <span style="--sl:#hex;--sd:#hex">…</span> (light / dark colours as CSS variables).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHighlighter } from 'shiki';
import { type CodeTheme, assertContrast, normalizeHex, nudge } from './contrast.ts';
import { REPO_ROOT } from './paths.ts';

export const SHIKI_THEMES = { light: 'github-light', dark: 'github-dark' } as const;

/** Fence info string -> Shiki grammar. Anything else renders as plain text. */
const LANG_ALIASES: Record<string, string> = {
  python: 'python', py: 'python',
  typescript: 'typescript', ts: 'typescript',
  tsx: 'tsx',
  javascript: 'javascript', js: 'javascript', mjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  bash: 'bash', sh: 'bash', shell: 'bash', console: 'bash',
  sql: 'sql',
  yaml: 'yaml', yml: 'yaml',
  html: 'html',
  css: 'css',
  diff: 'diff',
  toml: 'toml',
  ini: 'ini',
};

export function loadCodeTheme(): CodeTheme {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'src', 'code-theme.json'), 'utf8')) as CodeTheme;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export interface CodeHighlighter {
  /** Highlighted HTML, one string per line of `source` (split on \n). Empty lines are ''. */
  lines(source: string, lang: string): string[];
  /** `<pre class="crg-code" data-lang="…"><code>` block with one `<span class="line">` per line. */
  block(source: string, lang: string): string;
  /** Every colour emitted so far, per theme. */
  used: { light: Set<string>; dark: Set<string> };
  /** Throws when any emitted colour fails AA against bg or bgTint of its theme. */
  assertContrast(): void;
  theme: CodeTheme;
}

export async function createCodeHighlighter(theme: CodeTheme = loadCodeTheme()): Promise<CodeHighlighter> {
  const shiki = await createHighlighter({
    themes: [SHIKI_THEMES.light, SHIKI_THEMES.dark],
    langs: [...new Set(Object.values(LANG_ALIASES))],
  });
  const used = { light: new Set<string>(), dark: new Set<string>() };
  const cache = { light: new Map<string, string>(), dark: new Map<string, string>() };

  const color = (raw: string | undefined, mode: 'light' | 'dark'): string => {
    const key = raw ?? '';
    let out = cache[mode].get(key);
    if (out === undefined) {
      const surface = theme[mode];
      let base: string;
      try {
        base = raw ? normalizeHex(raw, surface.bg) : surface.fg;
      } catch {
        base = surface.fg; // non-hex theme colour (should not happen with the bundled themes)
      }
      out = nudge(base, surface, mode);
      cache[mode].set(key, out);
    }
    used[mode].add(out);
    return out;
  };

  const lines = (source: string, lang: string): string[] => {
    const grammar = LANG_ALIASES[lang.toLowerCase()] ?? 'text';
    const src = source.replace(/\r\n?/g, '\n');
    // tokenizeTimeLimit 0: Shiki's default gives up on a line after 500 ms and emits the rest as plain
    // text, which made output depend on machine load. No limit = the same HTML every time.
    const tokenLines = shiki.codeToTokensWithThemes(src, { lang: grammar as never, themes: SHIKI_THEMES, tokenizeTimeLimit: 0 });
    const out = tokenLines.map((tokens) => {
      // Merge runs with identical colours; whitespace-only tokens join the run before them.
      const runs: { sl: string; sd: string; text: string }[] = [];
      let lead = '';
      for (const t of tokens) {
        if (t.content === '') continue;
        if (/^\s+$/.test(t.content)) {
          if (runs.length) runs[runs.length - 1]!.text += t.content;
          else lead += t.content;
          continue;
        }
        const sl = color(t.variants.light?.color, 'light');
        const sd = color(t.variants.dark?.color, 'dark');
        const last = runs[runs.length - 1];
        if (last && last.sl === sl && last.sd === sd) last.text += t.content;
        else {
          runs.push({ sl, sd, text: lead + t.content });
        }
        lead = '';
      }
      if (runs.length === 0) return escapeHtml(lead); // empty line -> '', whitespace-only line -> its whitespace
      return runs.map((r) => `<span style="--sl:${r.sl};--sd:${r.sd}">${escapeHtml(r.text)}</span>`).join('');
    });
    const expected = src.split('\n').length;
    if (out.length !== expected) throw new Error(`Highlighter returned ${out.length} lines for ${expected} source lines`);
    return out;
  };

  const block = (source: string, lang: string): string => {
    const html = lines(source, lang).map((l) => `<span class="line">${l}</span>`).join('\n');
    return `<pre class="crg-code" data-lang="${escapeHtml(lang || 'text')}"><code>${html}</code></pre>`;
  };

  return {
    lines,
    block,
    used,
    theme,
    assertContrast() {
      assertContrast(used.light, theme.light, 'light');
      assertContrast(used.dark, theme.dark, 'dark');
    },
  };
}
