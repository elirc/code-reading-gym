// Facts about a piece of authored Markdown, taken from the same parser the compiler uses
// (remark + GFM): how much real prose it holds, and which constructs the build does not support.
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

interface Node { type: string; value?: string; url?: string; lang?: string | null; children?: Node[] }

export interface MdFacts {
  /**
   * Prose words: text in paragraphs, headings and list items. Fenced and indented code, raw HTML
   * (including HTML comments) and tables do not count; an inline code span counts for at most 3
   * words; a sentence repeated verbatim counts once.
   */
  words: number;
  /** Raw HTML fragments (rendered to the learner as literal text, so they are rejected). */
  html: string[];
  footnotes: number;
  /** Link targets, as written. */
  links: string[];
  /** Items of top-level lists. */
  listItems: number;
  /** Top-level blocks that are not lists (ignoring code). */
  nonListBlocks: number;
  /** Code blocks in document order, as remark sees them (the compiler replaces the first one). */
  code: { lang: string; value: string }[];
}

const parser = unified().use(remarkParse).use(remarkGfm);
const wordCount = (s: string) => s.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;

export function mdFacts(markdown: string): MdFacts {
  const tree = parser.parse(markdown) as unknown as Node;
  const facts: MdFacts = { words: 0, html: [], footnotes: 0, links: [], listItems: 0, nonListBlocks: 0, code: [] };
  const blocks: string[] = [];

  const inline = (n: Node): string => {
    if (n.type === 'text') return n.value ?? '';
    if (n.type === 'inlineCode') return ` ${(n.value ?? '').split(/\s+/).filter(Boolean).slice(0, 3).join(' ')} `;
    if (n.type === 'html') { facts.html.push(n.value ?? ''); return ''; }
    if (n.type === 'footnoteReference') { facts.footnotes++; return ''; }
    if (n.type === 'link' || n.type === 'definition') facts.links.push(n.url ?? '');
    if (n.type === 'break') return ' ';
    return (n.children ?? []).map(inline).join('');
  };
  const walk = (n: Node) => {
    switch (n.type) {
      case 'code': facts.code.push({ lang: n.lang ?? '', value: n.value ?? '' }); return;
      case 'html': facts.html.push(n.value ?? ''); return;
      case 'table': return;
      case 'footnoteDefinition': facts.footnotes++; return;
      case 'definition': facts.links.push(n.url ?? ''); return;
      case 'paragraph':
      case 'heading': blocks.push(inline(n)); return;
      default: for (const c of n.children ?? []) walk(c);
    }
  };
  for (const child of tree.children ?? []) {
    if (child.type === 'list') facts.listItems += (child.children ?? []).length;
    else if (child.type !== 'code') facts.nonListBlocks++;
    walk(child);
  }

  const seen = new Set<string>();
  for (const block of blocks) {
    for (const sentence of block.split(/(?<=[.!?])\s+/)) {
      const key = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!key) continue;
      // Short fragments ("Yes.", "Line 3.") legitimately repeat; padding repeats whole sentences.
      if (key.split(' ').length >= 5) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      facts.words += wordCount(sentence);
    }
  }
  return facts;
}

/**
 * Option text reduced to what the learner reads: Markdown emphasis and code marks, surrounding
 * quotes, trailing punctuation, case and spacing removed. Punctuation inside the text is kept
 * (`a.example` and `a@example` are different answers).
 */
export function plainKey(markdown: string): string {
  return markdown.toLowerCase().replace(/[`*~]|\b_+|_+\b/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^["'“”‘’(\[]+|["'“”‘’)\].!?;:,]+$/g, '').trim();
}
