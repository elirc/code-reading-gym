// Markdown -> sanitized HTML at build time (unified + remark-gfm + rehype).
// - Raw HTML in the Markdown source is never rendered: it is turned into literal text and escaped.
// - The resulting tree is filtered through a tag/attribute allowlist.
// - Fenced code goes through Shiki (same CSS-variable scheme as the code viewer).
import type { Element, ElementContent, Properties, Root, RootContent } from 'hast';
import type { Root as MdRoot } from 'mdast';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import type { CodeHighlighter } from './highlight.ts';

export const IMPROVED_MARKER = '<div data-crg-improved></div>';

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'em', 'strong', 'del', 'code', 'pre', 'a', 'ul', 'ol', 'li', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub', 'input',
]);
const DROP_WITH_CHILDREN = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript']);
// In-app links may only target a snippet route; any other `#` href would change the hash route
// and drop the learner out of the exercise.
const SAFE_HREF = /^(https?:|mailto:|#\/s\/[a-z0-9-]+$)/i;

const parser = unified().use(remarkParse).use(remarkGfm);
const toHast = unified().use(remarkRehype, {
  handlers: {
    // Placeholder the app swaps for its Improved / Diff / Original toggle.
    crgImproved: () => ({ type: 'element', tagName: 'div', properties: { dataCrgImproved: true }, children: [] }),
  } as never,
});
const stringifier = unified().use(rehypeStringify, { allowDangerousHtml: true });

interface AnyNode { type: string; value?: string; children?: AnyNode[]; [k: string]: unknown }

const PHRASING_PARENTS = new Set(['paragraph', 'heading', 'emphasis', 'strong', 'delete', 'link', 'linkReference', 'tableCell']);

/** Raw HTML nodes become literal text, so `<div>` in prose shows up as the characters "<div>". */
function neutralizeHtml(node: AnyNode): void {
  if (!node.children) return;
  node.children = node.children.map((child) => {
    if (child.type === 'html') {
      const text: AnyNode = { type: 'text', value: child.value ?? '' };
      return PHRASING_PARENTS.has(node.type) ? text : { type: 'paragraph', children: [text] };
    }
    neutralizeHtml(child);
    return child;
  });
}

function replaceFirstCode(node: AnyNode): boolean {
  if (!node.children) return false;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i]!;
    if (child.type === 'code') {
      node.children[i] = { type: 'crgImproved' };
      return true;
    }
    if (replaceFirstCode(child)) return true;
  }
  return false;
}

function textOf(node: ElementContent | RootContent): string {
  if (node.type === 'text') return node.value;
  if (node.type === 'element') return node.children.map(textOf).join('');
  return '';
}

function sanitizeChildren(children: (ElementContent | RootContent)[], hl: CodeHighlighter): ElementContent[] {
  const out: ElementContent[] = [];
  for (const child of children) {
    if (child.type === 'text') { out.push(child); continue; }
    if (child.type !== 'element') continue; // comments, doctypes, raw: dropped
    const tag = child.tagName;
    if (DROP_WITH_CHILDREN.has(tag)) continue;

    if (tag === 'div' && child.properties?.dataCrgImproved === true) {
      out.push({ type: 'element', tagName: 'div', properties: { dataCrgImproved: true }, children: [] });
      continue;
    }
    if (tag === 'img') {
      const alt = typeof child.properties?.alt === 'string' ? child.properties.alt : '';
      if (alt) out.push({ type: 'text', value: alt });
      continue;
    }
    if (tag === 'pre') {
      const code = child.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
      if (code) {
        const classes = Array.isArray(code.properties?.className) ? code.properties.className.map(String) : [];
        const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length) ?? '';
        const source = textOf(code).replace(/\n$/, '');
        // The only raw node in the tree: generated here, from text we escape ourselves.
        out.push({ type: 'raw', value: hl.block(source, lang) } as unknown as ElementContent);
        continue;
      }
    }
    if (!ALLOWED_TAGS.has(tag)) {
      out.push(...sanitizeChildren(child.children, hl)); // unwrap unknown elements, keep their text
      continue;
    }

    const props: Properties = {};
    const p = child.properties ?? {};
    if (tag === 'a') {
      const href = typeof p.href === 'string' ? p.href : '';
      if (!SAFE_HREF.test(href)) {
        out.push(...sanitizeChildren(child.children, hl)); // unsafe or relative link: keep the text only
        continue;
      }
      props.href = href;
      if (!href.startsWith('#')) props.rel = ['noopener', 'noreferrer'];
    } else if (tag === 'th' || tag === 'td') {
      if (typeof p.align === 'string' && ['left', 'right', 'center'].includes(p.align)) props.align = p.align;
    } else if (tag === 'ol') {
      if (typeof p.start === 'number') props.start = p.start;
    } else if (tag === 'ul' || tag === 'li') {
      const classes = Array.isArray(p.className) ? p.className.map(String).filter((c) => c === 'contains-task-list' || c === 'task-list-item') : [];
      if (classes.length) props.className = classes;
    } else if (tag === 'input') {
      if (p.type !== 'checkbox') continue;
      props.type = 'checkbox';
      props.disabled = true;
      if (p.checked === true) props.checked = true;
    }
    out.push({ type: 'element', tagName: tag, properties: props, children: sanitizeChildren(child.children, hl) });
  }
  return out;
}

/** Multi-file improved versions: the toggle shows every file, so their other `file=` fences go. */
function dropFileFences(root: AnyNode): void {
  root.children = (root.children ?? []).filter((c) => !(c.type === 'code' && /(?:^|\s)file=\S/.test(String(c.meta ?? ''))));
}

function toSanitizedHast(markdown: string, hl: CodeHighlighter, improvedMarker: boolean, dropFiles = false): Root {
  const mdast = parser.parse(markdown) as MdRoot;
  neutralizeHtml(mdast as unknown as AnyNode);
  if (improvedMarker) replaceFirstCode(mdast as unknown as AnyNode);
  if (improvedMarker && dropFiles) dropFileFences(mdast as unknown as AnyNode);
  const hast = toHast.runSync(mdast) as Root;
  return { type: 'root', children: sanitizeChildren(hast.children, hl) };
}

function stringify(tree: Root): string {
  return stringifier.stringify(tree).trim();
}

/** Block Markdown (write-up sections, review comments). */
export function renderBlock(markdown: string, hl: CodeHighlighter, opts: { improvedMarker?: boolean; dropFileFences?: boolean } = {}): string {
  return stringify(toSanitizedHast(markdown, hl, opts.improvedMarker ?? false, opts.dropFileFences ?? false));
}

/**
 * Inline Markdown (question prompts, options, explanations, model answers): paragraphs are unwrapped
 * and joined with <br>. Block content such as a fenced code sample in a prompt is kept as is.
 */
export function renderInline(markdown: string, hl: CodeHighlighter): string {
  const tree = toSanitizedHast(markdown, hl, false);
  const out: RootContent[] = [];
  let prevWasParagraph = false;
  for (const child of tree.children) {
    if (child.type === 'text' && child.value.trim() === '') continue;
    if (child.type === 'element' && child.tagName === 'p') {
      if (prevWasParagraph) out.push({ type: 'element', tagName: 'br', properties: {}, children: [] });
      out.push(...child.children);
      prevWasParagraph = true;
    } else {
      out.push(child);
      prevWasParagraph = false;
    }
  }
  return stringify({ type: 'root', children: out });
}
