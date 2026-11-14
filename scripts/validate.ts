// npm run validate [-- --only <id|lang|lang/level>] [--json] [--quiet]
// Checks every snippet under content/ against docs/authoring.md and the spec's validator list.
// Reports every problem (not just the first) and exits non-zero on any error.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { Kind, Lang, Level } from '../src/types.ts';
import {
  DOMAIN_POOL, FENCE_EXT, FENCE_LANGS, ID_PREFIX, KINDS, LANGS, LEVELS, MAX_LINES, MIN_LINES, QUESTION_TYPES,
  SEVERITIES, TOPICS, WORD_RANGE, canonicalRefactoring, canonicalSmell, canonicalSmellAnyLang, lengthBucket, maxIdNumber,
  WRITEUP_FOURTH, writeupSections,
} from './lib/catalog.ts';
import { type FormatBlock, checkFormat } from './lib/format.ts';
import { isWaived, lintHarness, lintSource, loadLintWaivers, loadOverrideAllowlist } from './lib/harness.ts';
import {
  type Loaded, type Plan, formatIssues, improvedFence, improvedFiles, improvedSource, isMain, loadAll, loadPlan,
  looksTyped, matchesOnly, parseArgs,
} from './lib/load.ts';
import { type Fence, type Issue, type ParsedSnippet, parseLineAnswer, parseLineRanges } from './lib/parse.ts';
import { contentDir, rel, resolveRoot, verifyDir } from './lib/paths.ts';
import { mdFacts, plainKey } from './lib/prose.ts';
import { type Tok, familyOf, identParts, tokenize } from './lib/tokenize.ts';

const REQUIRED_FIELDS = [
  'id', 'title', 'headline', 'lang', 'level', 'kind', 'topic', 'tags', 'smells', 'refactorings', 'bug_class',
  'domain', 'context', 'est_minutes',
];
/** Optional fields (amendment A10): teaching aids and exercise formats. */
const OPTIONAL_FIELDS = ['notice_first', 'false_alarm', 'resembles', 'variant_of', 'path', 'format', 'questions_in_order', 'pr_description', 'clean_style'];
export const PATHS = ['async', 'security-reviewer', 'data-correctness', 'types-that-lie', 'api-compatibility', 'react-ui', 'operations', 'ai-generated-code'];
export const FORMATS = ['file', 'diff', 'multi-file'];
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^(py|ts|react|node)-(junior|mid|senior)-(\d{3})$/;

export const MAX_CODE_LINE = 100;
export const MAX_LINE_ANSWER_SPAN = 5;
export const MIN_EXPLANATION_WORDS = 8;
export const MIN_REVIEW_WORDS = 12;
export const MIN_SHORT_ANSWER_WORDS = 3;
export const MAX_CONTEXT_CHARS = 320;
/** Round 2 (A11): the first takeaway is the key idea the app shows on its own after reveal. */
export const MAX_KEY_IDEA_WORDS = 30;

const mdParser = unified().use(remarkParse).use(remarkGfm);
interface MdNode { type: string; children?: MdNode[]; position?: { start: { offset?: number }; end: { offset?: number } } }

/**
 * The Markdown of the first item of the first top-level list in `markdown` (the bullet marker
 * removed), or null when there is none. Used for `### Takeaways`: its first bullet is the key idea.
 * The compiler renders it with renderInline; the validator counts its words.
 */
export function firstListItem(markdown: string): string | null {
  const tree = mdParser.parse(markdown) as unknown as MdNode;
  const list = (tree.children ?? []).find((c) => c.type === 'list');
  const item = list?.children?.[0];
  const kids = item?.children ?? [];
  const start = kids[0]?.position?.start.offset;
  const end = kids[kids.length - 1]?.position?.end.offset;
  if (start === undefined || end === undefined) return null;
  // Continuation lines of a list item are indented; drop that indent so the slice reads as plain Markdown.
  const text = markdown.slice(start, end).split('\n').map((ln, i) => (i === 0 ? ln : ln.replace(/^ {1,4}/, ''))).join('\n').trim();
  return text || null;
}

// ---- "tell" lints -----------------------------------------------------------------------------
// Suppression comments: they name the defect to a linter, and so to the reader. Always an error.
const SUPPRESSION = /\bnoqa\b|\btype:\s*ignore\b|@ts-ignore|@ts-expect-error|@ts-nocheck|\beslint-disable\b|\bpylint:|\bpragma:|\bistanbul\b|\bprettier-ignore\b|\bc8 ignore\b|\bnosec\b/i;
// Comments (and Python docstrings): these always fail.
const COMMENT_FAIL: RegExp[] = [
  /\b(TODO|FIXME|HACK)\b/,
  /(^|[#/*\s])XXX\b(?![-\w])/,
  /\b(buggy|bugged|careful|carefully|fixme)\b/i,
  // "bug" as a remark about this code. "bug report", "bug tracker", "BUG-1234" are domain words.
  /\bbugs?\b(?!\s*[-_]?\s*(report|tracker|track|bounty|ticket|id|number|\d))/i,
];
const COMMENT_FAIL_EXEMPT = /\bBUG-\d+|\bbug (tracker|report|bounty|ticket)/i;
// Comments: these warn (sometimes legitimate prose; shown by `npm run content`).
const COMMENT_WARN = /\b(broken|wrong|hacky?|todo|note:|intentional\w*|workaround|off by|should be|race|vulnerab\w*|insecure|unsafe|oops|refactor\w*|smell\w*|defect\w*|fix(?:ed|es|ing)?\b|not thread[- ]safe|looks off|temporary|temp fix|for now|naive)|\?\?\?/i;
// Identifier parts (after splitting camelCase / snake_case).
const IDENT_FAIL = new Set(['buggy', 'bugged', 'fixme', 'hack', 'hacky']);
const IDENT_WARN = new Set(['broken', 'wrong', 'todo', 'bad', 'unsafe', 'leaky', 'vulnerable', 'naive', 'insecure', 'careful', 'racy', 'xxx']);
// Title words that give the game away regardless of metadata.
const TITLE_FAIL = new Set([
  'bug', 'buggy', 'bugged', 'broken', 'wrong', 'smell', 'smelly', 'flawed', 'flaw', 'vulnerable', 'vulnerability',
  'insecure', 'unsafe', 'leaky', 'racy', 'refactor', 'refactored', 'refactoring', 'fixme', 'todo', 'hack',
  'messy', 'tangled', 'cleanup', 'clean', 'works', 'correct', 'magic', 'naive', 'fixed', 'improved',
]);
const TITLE_WARN = new Set(['legacy', 'flags', 'simple', 'tricky', 'subtle', 'careful', 'safe', 'robust']);
// The context line is shown before reveal too. Narrower list: contexts are full sentences.
const CONTEXT_FAIL = new Set([
  'bug', 'buggy', 'bugged', 'broken', 'wrong', 'smell', 'smelly', 'flawed', 'flaw', 'vulnerable', 'vulnerability',
  'insecure', 'unsafe', 'leaky', 'racy', 'refactor', 'refactored', 'refactoring', 'fixme', 'todo', 'hack', 'messy', 'tangled',
]);
const CONTEXT_WARN = new Set(['legacy', 'cleanup', 'tricky', 'subtle', 'careful', 'incorrectly', 'mistake', 'defect']);
const STOPWORDS = new Set([
  'with', 'from', 'that', 'this', 'into', 'over', 'than', 'then', 'when', 'without', 'and', 'the', 'for', 'not',
  'instead', 'used', 'using', 'via', 'per',
]);

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const phrase = (s: string) => ` ${words(s).map(stem).join(' ')} `;

type Report = (line: number, rule: string, message: string, level?: 'error' | 'warn') => void;

/** Tells in one code block. `lineOf(n)` maps a code line to a file line; `label` names the block in messages. */
function codeTells(toks: Tok[], lineOf: (codeLine: number) => number, label: string, issue: Report, offset = 0): void {
  for (const raw of toks) {
    const at = lineOf(raw.line);
    // Messages name the line as the learner sees it (multi-file listings number across files).
    const tok = offset ? { ...raw, line: raw.line + offset } : raw;
    if (tok.type === 'comment') {
      const sup = SUPPRESSION.exec(tok.text);
      if (sup) { issue(at, 'tell/suppression', `${label} line ${tok.line}: suppression comment \`${sup[0]}\`; it tells the reader (and hides from the linter) exactly where the problem is`); continue; }
      const hard = COMMENT_FAIL_EXEMPT.test(tok.text) ? undefined : COMMENT_FAIL.map((re) => re.exec(tok.text)).find(Boolean);
      if (hard) issue(at, 'tell/comment', `${label} line ${tok.line}: comment contains a tell (\`${hard[0].trim()}\`)`);
      else {
        const soft = COMMENT_WARN.exec(tok.text);
        if (soft) issue(at, 'tell/comment', `${label} line ${tok.line}: comment contains a possible tell (\`${soft[0]}\`)`, 'warn');
      }
    } else if (tok.type === 'ident') {
      const parts = identParts(tok.text);
      // `bug` gives the game away as a whole name or as the last word (knownBug, the_bug); as a
      // leading word (bugReportId, BugTracker) it is a domain noun and only warns.
      const hard = parts.find((p) => IDENT_FAIL.has(p)) ?? (/^bugs?$/.test(parts[parts.length - 1] ?? '') ? parts[parts.length - 1] : undefined);
      if (hard) issue(at, 'tell/identifier', `${label} line ${tok.line}: identifier \`${tok.text}\` contains a tell (\`${hard}\`)`);
      else {
        const soft = parts.find((p) => IDENT_WARN.has(p) || /^bugs?$/.test(p));
        if (soft) issue(at, 'tell/identifier', `${label} line ${tok.line}: identifier \`${tok.text}\` contains a possible tell (\`${soft}\`)`, 'warn');
      }
    }
  }
}

/**
 * The fences of `## Code` with their place in the listing: one per file for multi-file (`offset`
 * is the number of listing lines before the file), the base and the new version for diff, else
 * the one block. `key` names the block for the formatter verdicts.
 */
export function codeParts(s: ParsedSnippet): { fence: Fence; offset: number; label: string; key: string }[] {
  if (!s.code) return [];
  if (s.front.format === 'multi-file' && s.files.length && s.files.length === s.codeFences.length) {
    return s.codeFences.map((fence, i) => ({ fence, offset: s.files[i]!.start - 1, label: `code (${s.files[i]!.name})`, key: `original:${s.files[i]!.name}` }));
  }
  const out = [{ fence: s.code, offset: 0, label: 'code', key: 'original' }];
  if (s.front.format === 'diff' && s.base) out.push({ fence: s.base, offset: 0, label: 'base code', key: 'base' });
  return out;
}

/** Every fence of the improved / fixed version: each file of a multi-file snippet, else the one block. */
export function improvedFences(s: ParsedSnippet): Fence[] {
  const files = improvedFiles(s);
  if (files.length) return files.flatMap((f) => (f.fence ? [f.fence] : []));
  const one = improvedFence(s);
  return one ? [one] : [];
}

export function tellLints(s: ParsedSnippet, issue: Report): void {
  const f = s.front;
  // Everything in `## Code` is shown before reveal: each file of a multi-file snippet, and the base
  // version of a diff. Line numbers in messages are the snippet's own (joined, for multi-file).
  for (const { fence, offset, label } of codeParts(s)) {
    codeTells(tokenize(fence.source, familyOf(fence.lang)), (n) => fence.line + n, label, issue, offset);
  }
  // The improved / fixed block is shown after reveal, so only suppression comments matter there.
  for (const fence of improvedFences(s)) {
    for (const tok of tokenize(fence.source, familyOf(fence.lang))) {
      const sup = tok.type === 'comment' ? SUPPRESSION.exec(tok.text) : null;
      if (sup) issue(fence.line + tok.line, 'tell/suppression', `improved code line ${tok.line}: suppression comment \`${sup[0]}\` is not allowed in published code`);
    }
  }

  const domainWords = new Set(typeof f.domain === 'string' ? words(f.domain).map(stem) : []);
  const spoilers = (field: 'title' | 'context', fail: Set<string>, warn: Set<string>) => {
    const value = f[field];
    if (typeof value !== 'string') return;
    const line = s.frontLines[field] ?? 1;
    // Inline code in the context names real identifiers; judge the prose around it.
    const text = field === 'context' ? value.replace(/`[^`]*`/g, ' ') : value;
    const hay = phrase(text);
    const what = field === 'title' ? 'Title' : 'Context';
    for (const w of new Set(words(text))) {
      if (fail.has(w)) issue(line, `tell/${field}`, `${what} contains the tell word \`${w}\`; it is shown before reveal and must be neutral`);
      else if (warn.has(w)) issue(line, `tell/${field}`, `${what} contains the word \`${w}\`; make sure it does not hint at the kind or the issue`, 'warn');
    }
    const hit = (kind: string, v: string) => issue(line, `tell/${field}`, `${what} contains the ${kind} \`${v}\`; it is shown before reveal and must not name the issue`);
    const partial = (kind: string, source: string) => {
      // The whole name, or two of its words, is a giveaway and fails. A single word (`cache` for
      // cache-invalidation) is usually just the subject of the code, so it only warns.
      const hits = [...new Set(words(source))].filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !domainWords.has(stem(w)) && hay.includes(` ${stem(w)} `));
      if (hay.includes(phrase(source))) hit(kind, source);
      else if (hits.length >= 2) hit(`${kind} words`, hits.join(', '));
      else if (hits.length === 1) issue(line, `tell/${field}`, `${what} contains \`${hits[0]}\`, a word of the ${kind} \`${source}\`; make sure it does not give the issue away`, 'warn');
    };
    if (Array.isArray(f.smells)) for (const smell of f.smells) if (typeof smell === 'string' && words(smell).length) partial('smell name', smell);
    if (Array.isArray(f.tags)) {
      for (const tag of f.tags) {
        if (typeof tag !== 'string' || !words(tag).length) continue;
        // A tag that only repeats the (non-spoiler) domain is not a tell.
        if (words(tag).map(stem).every((w) => domainWords.has(w))) continue;
        if (!hay.includes(phrase(tag))) continue;
        // A multi-word tag names the issue; a one-word tag is usually just the subject matter.
        if (words(tag).length >= 2) hit('tag', tag);
        else issue(line, `tell/${field}`, `${what} contains the tag \`${tag}\`; make sure it does not give the issue away`, 'warn');
      }
    }
    if (typeof f.bug_class === 'string' && words(f.bug_class).length) partial('bug class', f.bug_class);
  };
  spoilers('title', TITLE_FAIL, TITLE_WARN);
  spoilers('context', CONTEXT_FAIL, CONTEXT_WARN);
}

/**
 * Code lines a piece of prose points at: `line 28`, `lines 27-29`, `lines 27 to 29`, `lines 23 and
 * 28`, `lines 23, 28`, and the review notation `L28` / `L27-29`.
 */
export function mentionedLines(text: string): number[] {
  const out = new Set<number>();
  const span = (lo: number, hi: number) => { for (let n = lo; n <= Math.min(hi, lo + 300); n++) out.add(n); };
  const RANGE = String.raw`(\d+)(?:\s*(?:-|–|to)\s*L?(\d+))?`;
  for (const m of text.matchAll(new RegExp(String.raw`\blines?\s+${RANGE}((?:\s*(?:,|and|or|&)\s*L?\d+(?:\s*(?:-|–|to)\s*L?\d+)?)*)`, 'gi'))) {
    span(Number(m[1]), Number(m[2] ?? m[1]));
    for (const more of (m[3] ?? '').matchAll(/(\d+)(?:\s*(?:-|–|to)\s*L?(\d+))?/g)) span(Number(more[1]), Number(more[2] ?? more[1]));
  }
  for (const m of text.matchAll(/\bL(\d+)(?:\s*(?:-|–)\s*L?(\d+))?\b/g)) span(Number(m[1]), Number(m[2] ?? m[1]));
  return [...out].sort((a, b) => a - b);
}

// ---- per-snippet validation -------------------------------------------------------------------

export interface ValidateContext {
  root: string;
  plan: Plan | null;
  /** Every snippet id in the library (for `#/s/<id>` links). */
  ids?: Set<string>;
  allow?: Map<string, Record<string, unknown>>;
  waivers?: Map<string, string[]>;
  /** Formatter verdicts by `${relFile}:original|improved` (see checkFormat); absent = not checked. */
  format?: Map<string, string | null>;
}

// NBSP, soft hyphen, zero-width and other invisible characters, line/paragraph separators, BOM.
const INVISIBLE = new RegExp('[\\u00a0\\u00ad\\u1680\\u180e\\u2000-\\u200f\\u2028-\\u202f\\u205f-\\u2064\\u3000\\ufeff]');

export function formatBlocksOf(l: Loaded): FormatBlock[] {
  const out: FormatBlock[] = [];
  const s = l.snippet;
  // One block per file: a multi-file listing is several modules, not one, and each file is
  // formatted with its own fence language.
  for (const part of codeParts(s)) {
    if (part.fence.source.trim() !== '') out.push({ key: `${l.relFile}:${part.key}`, fenceLang: part.fence.lang, source: part.fence.source });
  }
  const files = improvedFiles(s);
  if (files.length) {
    for (const f of files) if (f.fence && f.source.trim() !== '') out.push({ key: `${l.relFile}:improved:${f.name}`, fenceLang: f.lang, source: f.source });
  } else {
    const improved = improvedFence(s);
    if (improved && improved.source.trim() !== '') out.push({ key: `${l.relFile}:improved`, fenceLang: improved.lang, source: improved.source });
  }
  return out.filter((b) => ['python', 'typescript', 'tsx', 'javascript'].includes(b.fenceLang));
}

export function validateSnippet(l: Loaded, ctx: ValidateContext): Issue[] {
  const s = l.snippet;
  const f = s.front;
  const issues: Issue[] = [...l.parseIssues];
  // An unterminated fence swallows the rest of the file: every later finding would be noise.
  if (issues.some((i) => i.rule === 'parse/fence')) return issues;
  const waivers = ctx.waivers?.get(l.id);
  const issue: Report = (line, rule, message, level = 'error') => {
    if (level === 'error' && rule.startsWith('tell/') && isWaived(waivers, rule, message)) {
      issues.push({ file: l.relFile, line, rule, message: `${message} (waived in plan/lint-waivers.yaml)`, level: 'warn' });
      return;
    }
    issues.push({ file: l.relFile, line, rule, message, level });
  };
  const fl = (key: string) => s.frontLines[key] ?? 1;

  // ---- front matter: presence, types, enums ----
  for (const key of REQUIRED_FIELDS) {
    if (!(key in f)) issue(1, 'front/required', `Missing front matter field \`${key}\``);
  }
  for (const key of Object.keys(f)) {
    if (!REQUIRED_FIELDS.includes(key) && !OPTIONAL_FIELDS.includes(key)) issue(fl(key), 'front/unknown-field', `Unknown front matter field \`${key}\``, 'warn');
  }
  const str = (key: string): string | null => {
    if (!(key in f)) return null;
    const v = f[key];
    if (typeof v !== 'string' || v.trim() === '') {
      issue(fl(key), 'front/type', `\`${key}\` must be a non-empty string`);
      return null;
    }
    return v;
  };
  const oneOf = <T extends string>(key: string, allowed: readonly T[]): T | null => {
    const v = str(key);
    if (v === null) return null;
    if (!allowed.includes(v as T)) {
      issue(fl(key), 'front/enum', `\`${key}: ${v}\` is not one of ${allowed.join(' | ')}`);
      return null;
    }
    return v as T;
  };
  const strList = (key: string): string[] | null => {
    if (!(key in f)) return null;
    const v = f[key];
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x.trim() === '')) {
      issue(fl(key), 'front/type', `\`${key}\` must be a list of non-empty strings (use [] for none)`);
      return null;
    }
    const seen = new Set<string>();
    for (const x of v as string[]) {
      if (seen.has(x.toLowerCase())) issue(fl(key), 'front/type', `\`${key}\` lists \`${x}\` twice`);
      seen.add(x.toLowerCase());
    }
    return v as string[];
  };

  const id = str('id');
  const title = str('title');
  const headline = str('headline');
  const context = str('context');
  const lang = oneOf<Lang>('lang', LANGS);
  const level = oneOf<Level>('level', LEVELS);
  const kind = oneOf<Kind>('kind', KINDS);
  const topic = oneOf('topic', TOPICS);
  const domain = str('domain');
  const tags = strList('tags');
  const smells = strList('smells');
  const refactorings = strList('refactorings');

  if (title && title.length > 70) issue(fl('title'), 'front/type', `Title is ${title.length} characters; keep it under 70`, 'warn');
  if (title && headline && plainKey(title) === plainKey(headline)) issue(fl('headline'), 'front/headline', 'The headline equals the title; the headline is the revealing line shown after reveal');
  if (context && context.length > MAX_CONTEXT_CHARS) issue(fl('context'), 'front/context', `Context is ${context.length} characters; one or two sentences, at most ${MAX_CONTEXT_CHARS}`);
  if (smells && smells.length > 3) issue(fl('smells'), 'front/type', `${smells.length} smells; a snippet names one or two primary smells (three at most)`, 'warn');
  if (tags) {
    if (tags.length < 1 || tags.length > 6) issue(fl('tags'), 'front/tags', `\`tags\` needs 1 to 6 entries, found ${tags.length}`);
    for (const t of tags) if (!KEBAB.test(t)) issue(fl('tags'), 'front/tags', `Tag \`${t}\` is not kebab-case`);
  }
  if (domain) {
    if (!KEBAB.test(domain)) issue(fl('domain'), 'front/domain', `\`domain: ${domain}\` is not kebab-case`);
    else if (!ctx.plan?.byId.has(id ?? '') && !DOMAIN_POOL.includes(domain)) {
      issue(fl('domain'), 'front/domain', `\`domain: ${domain}\` is not in the domain pool`, 'warn');
    }
  }
  if ('est_minutes' in f) {
    const m = f.est_minutes;
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 1 || m > 60) {
      issue(fl('est_minutes'), 'front/type', '`est_minutes` must be a whole number from 1 to 60');
    }
  }
  let bugClass: string | null = null;
  if ('bug_class' in f) {
    const b = f.bug_class;
    if (b === null) bugClass = null;
    else if (typeof b !== 'string' || !KEBAB.test(b)) issue(fl('bug_class'), 'front/type', '`bug_class` must be a kebab-case string or null');
    else bugClass = b;
  }
  // YAML reads ` #` as the start of a comment: `headline: Two flags #1 smell` silently loses its tail.
  if (existsSync(l.file)) {
    const raw = readFileSync(l.file, 'utf8').replace(/^﻿/, '').split(/\r\n?|\n/);
    for (const [key, value] of Object.entries(f)) {
      if (typeof value !== 'string') continue;
      const text = raw[fl(key) - 1] ?? '';
      if (/\s#/.test(text) && !value.includes('#') && !/^\s*[\w-]+:\s*["'>|]/.test(text)) {
        issue(fl(key), 'front/yaml-comment', `\`${key}\` contains \` #\`, which YAML treats as a comment: the value was cut to "${value}". Quote the value.`);
      }
    }
  }

  // ---- id <-> path, id <-> lang/level ----
  const pathParts = l.relFile.split('/'); // content/<lang>/<level>/<id>.md
  const fileId = basename(l.relFile, '.md');
  if (id) {
    const m = ID_RE.exec(id);
    if (!m) {
      issue(fl('id'), 'id/format', `\`id: ${id}\` must look like <py|ts|react|node>-<junior|mid|senior>-<NNN>`);
    } else {
      if (lang && m[1] !== ID_PREFIX[lang]) issue(fl('id'), 'id/lang-level', `id prefix \`${m[1]}\` does not match \`lang: ${lang}\` (expected \`${ID_PREFIX[lang]}\`)`);
      if (level && m[2] !== level) issue(fl('id'), 'id/lang-level', `id track \`${m[2]}\` does not match \`level: ${level}\``);
      const max = maxIdNumber(m[2] as Level);
      if (Number(m[3]) < 1 || Number(m[3]) > max) issue(fl('id'), 'id/range', `id number ${m[3]} is outside 001-${String(max).padStart(3, '0')} for the ${m[2]} track`);
    }
    if (fileId !== id) issue(fl('id'), 'id/path', `\`id: ${id}\` does not match the file name \`${fileId}.md\``);
  }
  if (pathParts.length !== 4 || pathParts[0] !== 'content') {
    issue(0, 'id/path', `Snippet must live at content/<lang>/<level>/<id>.md, found ${l.relFile}`);
  } else {
    if (lang && pathParts[1] !== lang) issue(fl('lang'), 'id/path', `File is under content/${pathParts[1]}/ but \`lang\` is ${lang}`);
    if (level && pathParts[2] !== level) issue(fl('level'), 'id/path', `File is under content/${pathParts[1]}/${pathParts[2]}/ but \`level\` is ${level}`);
  }

  // ---- code blocks ----
  const lines = s.codeLines.length;
  const isBlank = (n: number) => (s.codeLines[n - 1] ?? '').trim() === '';
  const improved = improvedFence(s);
  const codeBlock = (label: string, fence: Fence, key: string, offset = 0) => {
    const at = fence.line;
    if (fence.indent > 0) issue(at, 'code/fence-indent', `The ${label} fence is indented by ${fence.indent}; it must start at column 0 or every code line keeps the extra spaces`);
    fence.source.split('\n').forEach((text, j) => {
      const i = j + offset; // messages use the listing's numbering (multi-file numbers across files)
      const bad = INVISIBLE.exec(text);
      if (bad) issue(at + j + 1, 'code/invisible-char', `${label} line ${i + 1} contains an invisible or non-breaking character (U+${bad[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`);
      if (text.length > MAX_CODE_LINE) issue(at + j + 1, 'code/line-length', `${label} line ${i + 1} is ${text.length} characters; the limit is ${MAX_CODE_LINE} (the phone layout and the formatter both assume it)`);
      if (/[ \t]+$/.test(text)) issue(at + j + 1, 'code/trailing-space', `Trailing whitespace on ${label} line ${i + 1}`, text.trim() === '' ? 'error' : 'warn');
    });
    for (const h of lintSource(`${label}`, fence.source, fence.lang === 'python' ? 'python' : 'js')) {
      if (h.rule === 'harness/ambient') issue(at, 'code/ambient', h.message);
    }
    if (fence.lang !== 'python') {
      const toks = tokenize(fence.source, familyOf(fence.lang));
      toks.forEach((t, i) => {
        if (t.type === 'string' && /^["'`]\.\.[\\/]/.test(t.text) && (toks[i - 1]?.text === 'from' || toks[i - 1]?.text === 'import' || toks[i - 1]?.text === '(' && /^(import|require)$/.test(toks[i - 2]?.text ?? ''))) {
          issue(at + t.line, 'code/outside-import', `${label} line ${t.line + offset} imports ${t.text}, which leaves the harness directory; import siblings (\`./db\`) and stub them in the harness`);
        }
      });
    }
    const verdict = ctx.format?.get(`${l.relFile}:${key}`);
    if (verdict) issue(at, fence.lang === 'python' ? 'format/ruff' : 'format/prettier', `The ${label} block is ${verdict}`);
  };
  if (s.code) {
    const at = s.code.line;
    if (lines < MIN_LINES || lines > MAX_LINES) issue(at, 'code/line-count', `Code has ${lines} lines; snippets are ${MIN_LINES} to ${MAX_LINES} lines`);
    // Each fence on its own: every file of a multi-file listing, and the base of a diff.
    for (const part of codeParts(s)) {
      const { fence } = part;
      const fileName = part.key.startsWith('original:') ? part.key.slice('original:'.length) : null;
      // A React multi-file listing may hold plain `.ts` modules next to its components.
      const allowed = fileName && lang === 'react' ? [...FENCE_LANGS.react, 'typescript'] : lang ? FENCE_LANGS[lang] : [];
      const extOk = !fileName || !/\.[a-z]+$/.test(fileName) || (FENCE_EXT[fence.lang] === 'mjs' ? /\.(mjs|js)$/ : new RegExp(`\\.${FENCE_EXT[fence.lang] ?? '-'}$`)).test(fileName);
      if (lang && fileName && allowed.includes(fence.lang) && !extOk) {
        issue(fence.line, 'code/fence-lang', `File \`${fileName}\` is in a \`${fence.lang}\` fence; the extension and the fence language must agree`);
      }
      if (lang && !allowed.includes(fence.lang)) {
        issue(fence.line, 'code/fence-lang', `Fence language \`${fence.lang || '(none)'}\` is not allowed for ${lang} (use ${FENCE_LANGS[lang].join(' or ')})`);
      } else if (part.key === 'base' && fence.lang !== s.code.lang) {
        issue(fence.line, 'code/fence-lang', `The base fence is \`${fence.lang}\` but the new version is \`${s.code.lang}\`; they must match`);
      }
      const src = fence.source.split('\n');
      if (src[0]!.trim() === '' || src[src.length - 1]!.trim() === '') {
        issue(fence.line, 'code/blank-edge', `The ${part.label} block starts or ends with a blank line; line numbers must start at the first line of code`);
      }
      codeBlock(part.label, fence, part.key, part.offset);
    }
  }
  const impFiles = improvedFiles(s);
  const impLabel = kind === 'bug' ? 'fixed code' : 'improved code';
  if (impFiles.length) {
    for (const f of impFiles) if (f.fence) codeBlock(`${impLabel} (${f.name})`, f.fence, `improved:${f.name}`);
  } else if (improved) codeBlock(impLabel, improved, 'improved');

  // ---- id <-> slot plan ----
  if (id && ctx.plan) {
    const slot = ctx.plan.byId.get(id);
    if (!slot) {
      issue(fl('id'), 'plan/unknown-id', `\`${id}\` is not a slot in plan/slots.yaml`);
    } else {
      const cmp = (field: string, actual: unknown, line: number) => {
        const expected = slot[field];
        if (expected === undefined || expected === null || actual === null || actual === undefined) return;
        if (expected !== actual) issue(line, 'plan/mismatch', `\`${field}\` is \`${String(actual)}\` but slot ${id} says \`${String(expected)}\``);
      };
      cmp('lang', lang, fl('lang'));
      cmp('level', level, fl('level'));
      cmp('kind', kind, fl('kind'));
      cmp('topic', topic, fl('topic'));
      cmp('domain', domain, fl('domain'));
      if (s.code && lines >= 1) cmp('length', lengthBucket(lines), s.code.line);
      if (typeof slot.questions === 'boolean' && slot.questions !== s.hasQuestionsSection) {
        issue(s.sectionLines.Questions ?? 0, 'plan/mismatch', slot.questions
          ? `Slot ${id} requires a \`## Questions\` section`
          : `Slot ${id} says no questions, but the snippet has a \`## Questions\` section`);
      }
      if (lang === 'node' && s.code && (slot.flavor === 'ts' || slot.flavor === 'js')) {
        const want = slot.flavor === 'ts' ? 'typescript' : 'javascript';
        if (s.code.lang !== want) issue(s.code.line, 'plan/flavor', `Slot ${id} asks for flavor ${slot.flavor} (\`${want}\` fence), found \`${s.code.lang}\``, 'warn');
      }
      if (lang === 'python' && s.code && typeof slot.typed === 'boolean' && slot.typed !== looksTyped(s.code.source)) {
        issue(s.code.line, 'plan/typed', slot.typed
          ? `Slot ${id} asks for a typed snippet, but the code has no \`->\` return annotation`
          : `Slot ${id} asks for an untyped snippet, but the code has \`->\` return annotations`);
      }
      // A9/A10 slot fields the snippet must carry as written.
      for (const key of ['format', 'clean_style', 'path', 'variant_of'] as const) {
        // Slots written before A9 (the frozen golds) say only `trap: true`.
        const raw = (slot as Record<string, unknown>)[key];
        const want = key === 'clean_style' && raw === undefined && (slot as Record<string, unknown>).trap === true ? 'trap' : raw;
        const have = f[key];
        const wantNorm = key === 'format' && (want === undefined || want === 'file') ? undefined : want;
        const haveNorm = key === 'format' && (have === undefined || have === 'file') ? undefined : have;
        if (wantNorm !== haveNorm) issue(fl(key in f ? key : 'id'), 'plan/mismatch', `Slot ${id} has \`${key}: ${wantNorm ?? '(none)'}\`, but the snippet has \`${haveNorm ?? '(none)'}\``);
      }
      if (kind === 'bug' && bugClass && Array.isArray(slot.primary) && typeof slot.primary[0] === 'string' && KEBAB.test(slot.primary[0]) && slot.primary[0] !== bugClass) {
        issue(fl('bug_class'), 'plan/primary', `Slot ${id} names bug class \`${slot.primary[0]}\`, but \`bug_class\` is \`${bugClass}\``);
      }
      if (kind === 'smell' && refactorings && Array.isArray(slot.refactorings)) {
        const have = new Set(refactorings.map((x) => canonicalRefactoring(x) ?? x));
        for (const r of slot.refactorings as unknown[]) {
          const canon = typeof r === 'string' ? canonicalRefactoring(r) : null;
          if (canon && !have.has(canon)) issue(fl('refactorings'), 'plan/refactorings', `Slot ${id} names refactoring \`${canon}\`, which is not in \`refactorings\``, 'warn');
        }
      }
      if (kind === 'smell' && smells && Array.isArray(slot.primary)) {
        const have = smells.map((x) => canonicalSmellAnyLang(x) ?? x);
        const wanted = slot.primary.map((p) => (typeof p === 'string' ? canonicalSmellAnyLang(p) : null)).filter((p): p is string => p !== null);
        if (wanted[0] && have[0] !== wanted[0]) issue(fl('smells'), 'plan/primary', `Slot ${id} names primary smell \`${wanted[0]}\`; it must be the first entry of \`smells\` (found \`${have[0] ?? '(none)'}\`)`);
        for (const p of wanted.slice(1)) if (!have.includes(p)) issue(fl('smells'), 'plan/primary', `Slot ${id} names primary smell \`${p}\`, which is not in \`smells\``);
      }
    }
  }

  // ---- Markdown that the build cannot render as intended ----
  const mdChecks = (markdown: string, line: number, where: string): ReturnType<typeof mdFacts> => {
    const facts = mdFacts(markdown);
    if (facts.html.length) issue(line, 'md/raw-html', `${where} contains raw HTML (\`${facts.html[0]!.slice(0, 40)}\`); it would be shown to the learner as literal text. Use Markdown, or put code in backticks.`);
    if (facts.footnotes) issue(line, 'md/footnote', `${where} uses a footnote; footnotes are not supported (their links would leave the exercise)`);
    for (const url of facts.links) {
      if (!url.startsWith('#')) continue;
      const m = /^#\/s\/([a-z0-9-]+)$/.exec(url);
      if (!m) issue(line, 'md/hash-link', `${where} links to \`${url}\`; the only in-app link form is \`#/s/<id>\``);
      else if (ctx.ids && !ctx.ids.has(m[1]!) && !ctx.plan?.byId.has(m[1]!)) issue(line, 'md/hash-link', `${where} links to snippet \`${m[1]}\`, which does not exist`);
    }
    return facts;
  };

  // ---- questions ----
  if (s.hasQuestionsSection) {
    const qLine = s.sectionLines.Questions ?? 0;
    if (s.questions.length === 0) issue(qLine, 'questions/count', '`## Questions` is present but has no questions; delete the section or add 1 to 3');
    if (s.questions.length > 3) issue(qLine, 'questions/count', `${s.questions.length} questions; a snippet has 1 to 3`);
    s.questions.forEach((q, i) => {
      if (!Number.isNaN(q.n) && q.n !== i + 1) issue(q.line, 'questions/numbering', `Question ${i + 1} is numbered Q${q.n}; questions are numbered from 1 in order`);
      if (q.type === '') return; // header error already reported by the parser
      if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) {
        issue(q.line, 'questions/type', `Question type \`${q.type}\` is not one of ${QUESTION_TYPES.join(' | ')}`);
        return;
      }
      if (!q.prompt) issue(q.line, 'questions/prompt', `Q${q.n} has no prompt`);
      else mdChecks(q.prompt, q.line, `Q${q.n} prompt`);
      if (!q.explanation) issue(q.line, 'questions/explanation', `Q${q.n} has no \`>\` explanation`);
      else {
        const facts = mdChecks(q.explanation, q.line, `Q${q.n} explanation`);
        if (facts.words < MIN_EXPLANATION_WORDS) issue(q.line, 'questions/explanation-short', `Q${q.n}: the explanation has ${facts.words} word(s); explain why in at least ${MIN_EXPLANATION_WORDS}`);
      }
      if (q.type === 'mcq' || q.type === 'multi') {
        const correct = q.options.filter((o) => o.correct).length;
        if (q.answer !== null) issue(q.answerLine, 'questions/answer', `Q${q.n} is ${q.type}; mark the answer with \`- [x]\`, not \`answer:\``);
        if (q.options.some((o) => !plainKey(o.text))) issue(q.line, 'questions/options', `Q${q.n} has an empty option`);
        // Compared as the learner reads them: `Nothing` and `**Nothing**.` are the same choice.
        const keys = q.options.map((o) => plainKey(o.text));
        if (new Set(keys).size !== keys.length) issue(q.line, 'questions/options', `Q${q.n} repeats an option (options that differ only in Markdown or punctuation count as the same)`);
        for (const o of q.options) mdChecks(o.text, o.line, `Q${q.n} option`);
        if (q.type === 'mcq') {
          if (q.options.length < 3 || q.options.length > 5) issue(q.line, 'mcq/options-count', `Q${q.n} (mcq) has ${q.options.length} options; mcq needs 3 to 5`);
          if (correct !== 1) issue(q.line, 'mcq/one-correct', `Q${q.n} (mcq) has ${correct} options marked \`[x]\`; exactly one is required`);
        } else {
          if (q.options.length < 2) issue(q.line, 'multi/options-count', `Q${q.n} (multi) has ${q.options.length} options; multi needs at least 2`);
          if (correct < 1) issue(q.line, 'multi/correct', `Q${q.n} (multi) has no option marked \`[x]\`; at least one is required`);
          if (q.options.length >= 2 && correct === q.options.length) issue(q.line, 'multi/all-correct', `Q${q.n} (multi) marks every option \`[x]\`; at least one option must be wrong`);
        }
      } else {
        if (q.options.length) issue(q.options[0]!.line, 'questions/options', `Q${q.n} is ${q.type}; it takes \`answer:\`, not checkbox options`);
        if (q.answer === null || q.answer === '') {
          issue(q.line, 'questions/answer', `Q${q.n} (${q.type}) has no \`answer:\` line`);
        } else if (q.type === 'line') {
          const ranges = parseLineRanges(q.answer);
          if (!ranges) issue(q.answerLine, 'line/answer-format', `Q${q.n}: \`answer: ${q.answer}\` must be a line number or range like \`28\` or \`28-31\`, or several separated by commas`);
          else if (ranges.length > 3) issue(q.answerLine, 'line/answer-format', `Q${q.n}: a line answer names at most 3 places`);
          for (const range of ranges ?? []) {
            const inRange = range[0] >= 1 && range[1] <= lines;
            if (range[0] > range[1]) issue(q.answerLine, 'line/start-end', `Q${q.n}: answer range ${range[0]}-${range[1]} has start after end`);
            if (!inRange) issue(q.answerLine, 'line/range', `Q${q.n}: answer ${q.answer} is outside the code (1-${lines})`);
            if (range[1] - range[0] + 1 > MAX_LINE_ANSWER_SPAN) issue(q.answerLine, 'line/span', `Q${q.n}: answer ${q.answer} accepts ${range[1] - range[0] + 1} lines; a line answer spans at most ${MAX_LINE_ANSWER_SPAN}`);
            if (inRange && range[0] <= range[1] && (isBlank(range[0]) || isBlank(range[1]))) issue(q.answerLine, 'line/blank', `Q${q.n}: answer ${q.answer} starts or ends on a blank line of the code`);
          }
          if (ranges && ranges.reduce((n, r) => n + r[1] - r[0] + 1, 0) > 5) issue(q.answerLine, 'line/span', `Q${q.n}: the ranges together accept more than 5 lines, the most a learner can pick`);
        } else {
          const facts = mdChecks(q.answer, q.answerLine, `Q${q.n} model answer`);
          if (facts.words < MIN_SHORT_ANSWER_WORDS) issue(q.answerLine, 'questions/answer-short', `Q${q.n}: the model answer has ${facts.words} word(s); give at least ${MIN_SHORT_ANSWER_WORDS}`);
          // Key points (A10): the learner ticks the ones they covered, which grades better than "I had it".
          if (q.points.length === 0) issue(q.answerLine, 'short/points', `Q${q.n}: list 2 to 4 \`point:\` lines after \`answer:\`, the ideas a complete answer covers`, 'warn');
          else if (q.points.length < 2 || q.points.length > 4) issue(q.answerLine, 'short/points', `Q${q.n}: ${q.points.length} key point(s); give 2 to 4`);
          for (const pt of q.points) mdChecks(pt, q.answerLine, `Q${q.n} key point`);
        }
      }
      if (q.type !== 'short' && q.points.length > 0) issue(q.line, 'questions/points', `Q${q.n}: \`point:\` lines belong to short questions only`);
      if (q.type === 'mcq' || q.type === 'multi') {
        const withWhy = q.options.filter((o) => o.why !== undefined).length;
        if (withWhy > 0 && withWhy < q.options.length) issue(q.line, 'questions/why', `Q${q.n}: ${withWhy} of ${q.options.length} options have a \`why:\` line; give every option one or none`, 'warn');
        for (const o of q.options) if (o.why) mdChecks(o.why, o.line, `Q${q.n} option rationale`);
        // Option shape (A8): the key must not be the one option that stands out by length.
        const lens = q.options.map((o) => plainKey(o.text).length);
        const keyIdx = q.options.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
        // Short values (`0`, `6.5`) are one shape already; only prose options can stand out by length.
        if (q.type === 'mcq' && keyIdx.length === 1 && lens.length >= 3 && Math.max(...lens) >= 20) {
          const k = lens[keyIdx[0]!]!;
          const others = lens.filter((_, i) => i !== keyIdx[0]);
          const minO = Math.min(...others);
          const maxO = Math.max(...others);
          if (k < minO * 0.6 || k > maxO * 1.5) issue(q.line, 'questions/option-shape', `Q${q.n}: the correct option is ${k < minO ? 'much shorter' : 'much longer'} than every other option; give the options one shape so length is not the tell`, 'warn');
        }
      }
    });
    // A7: no prompt or option may name a line that answers another question.
    const answerLines = new Map<number, number>();
    s.questions.forEach((q) => {
      if (q.type !== 'line' || !q.answer) return;
      for (const [lo, hi] of parseLineRanges(q.answer) ?? []) for (let n = lo; n <= hi; n++) answerLines.set(n, q.n);
    });
    s.questions.forEach((q) => {
      const reported = new Set<number>();
      for (const t of [q.prompt, ...q.options.map((o) => o.text)]) {
        for (const n of mentionedLines(t)) {
          const owner = answerLines.get(n);
          if (owner === undefined || owner === q.n || reported.has(n)) continue;
          reported.add(n);
          issue(q.line, 'questions/leak', `Q${q.n} names line ${n}, which is the answer to Q${owner}; describe the place without the number`);
        }
      }
    });
    if (f.questions_in_order !== undefined && typeof f.questions_in_order !== 'boolean') issue(fl('questions_in_order'), 'front/type', '`questions_in_order` must be true or false');
    if (kind === 'bug' && s.questions.length > 0 && !s.questions.some((q) => q.type === 'line')) {
      issue(qLine, 'bug/line-question', 'A bug snippet with questions must include one `line` question that locates the bug');
    }
  }

  // ---- review ----
  if ('Review' in s.sectionLines) {
    const rLine = s.sectionLines.Review!;
    if (s.review.length < 3 || s.review.length > 8) issue(rLine, 'review/count', `${s.review.length} review comments; a snippet needs 3 to 8`);
    for (const r of s.review) {
      const ref = `L${r.start}${r.end !== r.start ? `-${r.end}` : ''}`;
      const inRange = r.start >= 1 && r.end <= lines;
      if (!(SEVERITIES as string[]).includes(r.severity)) issue(r.line, 'review/severity', `Severity \`${r.severity}\` is not one of ${SEVERITIES.join(' | ')}`);
      if (r.start > r.end) issue(r.line, 'review/start-end', `Range L${r.start}-${r.end} has start after end`);
      if (!inRange) issue(r.line, 'review/range', `Range ${ref} is outside the code (1-${lines})`);
      if (inRange && r.start <= r.end && (isBlank(r.start) || isBlank(r.end))) issue(r.line, 'review/blank', `Range ${ref} starts or ends on a blank line of the code; anchor it to the lines it talks about`);
      if (!r.comment) issue(r.line, 'review/empty', 'Review comment has no text');
      else {
        const facts = mdChecks(r.comment, r.line, `Review comment ${ref}`);
        if (facts.words < MIN_REVIEW_WORDS) issue(r.line, 'review/short', `Review comment ${ref} has ${facts.words} word(s); say what, why and what instead in at least ${MIN_REVIEW_WORDS}`);
      }
    }
    if (kind === 'clean') {
      if (!s.review.some((r) => r.severity === 'praise')) issue(rLine, 'kind/clean-praise', 'A clean snippet needs at least one `praise` review comment');
      for (const r of s.review) {
        if (r.severity === 'bug' || r.severity === 'security') issue(r.line, 'kind/clean-severity', `A clean snippet cannot carry a \`${r.severity}\` review comment: either the code is not clean or the severity is wrong`);
      }
    }
    if (kind === 'bug' && s.review.length > 0 && !s.review.some((r) => ['bug', 'security', 'perf'].includes(r.severity))) {
      issue(rLine, 'kind/bug-severity', 'A bug snippet needs at least one review comment with severity `bug`, `security` or `perf` on the defect');
    }
  }

  // ---- write-up ----
  if ('Write-up' in s.sectionLines && kind) {
    const wLine = s.sectionLines['Write-up']!;
    const expected = writeupSections(kind);
    const actual = s.writeup.map((w) => w.name);
    if (actual.length !== expected.length || actual.some((n, i) => n !== expected[i])) {
      issue(wLine, 'writeup/sections', `Write-up subsections for a ${kind} snippet must be, in order: ${expected.join(', ')}. Found: ${actual.join(', ') || '(none)'}`);
    }
    let total = 0;
    for (const w of s.writeup) {
      if (w.markdown.trim() === '') { issue(w.line, 'writeup/empty', `\`### ${w.name}\` is empty`); continue; }
      const facts = mdChecks(w.markdown, w.line, `\`### ${w.name}\``);
      total += facts.words;
      if (w.name === 'Takeaways' && (facts.listItems < 2 || facts.listItems > 5 || facts.nonListBlocks > 0)) {
        issue(w.line, 'writeup/takeaways', `\`### Takeaways\` must be a list of 2 to 5 bullets (found ${facts.listItems} bullet(s)${facts.nonListBlocks ? ' plus other text' : ''})`);
      }
      if (w.name === 'Takeaways') {
        // A11: the first bullet is the key idea, shown on its own after reveal. Advisory only.
        const key = firstListItem(w.markdown);
        const words = key ? mdFacts(key).words : 0;
        if (key && words > MAX_KEY_IDEA_WORDS) {
          issue(w.line, 'writeup/key-idea', `The first takeaway is the key idea the app shows on its own after reveal: keep it to one sentence of at most ${MAX_KEY_IDEA_WORDS} words that makes sense without the code (found ${words})`, 'warn');
        }
      }
      if (w.name === 'Go deeper' && (facts.listItems < 1 || facts.listItems > 3)) {
        issue(w.line, 'writeup/go-deeper', `\`### Go deeper\` lists 1 to 3 named references (found ${facts.listItems} bullet(s))`, 'warn');
      }
      // The compiler swaps the first code block remark sees for the Improved/Diff toggle; it must be
      // the same block the harness extracts.
      if ((kind === 'bug' || kind === 'smell') && w.name === WRITEUP_FOURTH[kind] && improved) {
        const first = facts.code[0];
        if (!first || first.value !== improved.source || first.lang !== improved.lang) {
          issue(improved.line, 'kind/improved-first-block', `The ${kind === 'bug' ? 'fixed' : 'improved'} file must be the first code block of \`### ${w.name}\` as Markdown reads it: no indented code before it and no wrapper around the fence`);
        }
      }
    }
    if (level) {
      // A10: ceilings only. A floor made writers pad (A2); say each point once and stop.
      const [, max] = WORD_RANGE[level];
      if (total > max) issue(wLine, 'writeup/words', `Write-up has ${total} words of prose (code, tables and repeated sentences not counted); ${level} allows at most ${max}`);
    }
  }

  // ---- teaching aids and formats (A10) ----
  if ('notice_first' in f) {
    const r = typeof f.notice_first === 'string' || typeof f.notice_first === 'number' ? parseLineAnswer(String(f.notice_first)) : null;
    if (!r || r[0] < 1 || r[1] > lines || r[0] > r[1]) issue(fl('notice_first'), 'front/notice-first', '`notice_first` must be a line or range inside the code, like `L25` or `L22-29`');
    else if (r[1] - r[0] + 1 > 8) issue(fl('notice_first'), 'front/notice-first', '`notice_first` spans more than 8 lines; point at where to start, not at everything');
  }
  if ('false_alarm' in f) {
    if (kind !== 'clean') issue(fl('false_alarm'), 'front/false-alarm', '`false_alarm` is for clean snippets: the wrong comment a reviewer is tempted to leave');
    if (typeof f.false_alarm !== 'string' || f.false_alarm.trim().split(/\s+/).length < 12) issue(fl('false_alarm'), 'front/false-alarm', '`false_alarm` needs the tempting comment and why it is wrong, in at least 12 words');
    else mdChecks(f.false_alarm, fl('false_alarm'), '`false_alarm`');
  } else if (kind === 'clean' && f.clean_style === 'trap') {
    issue(fl('kind'), 'front/false-alarm', 'A trap snippet should say in `false_alarm` which wrong comment it invites, and why it is wrong', 'warn');
  }
  if ('resembles' in f && (!Array.isArray(f.resembles) || f.resembles.some((x) => typeof x !== 'string' || !x.trim()))) issue(fl('resembles'), 'front/type', '`resembles` must be a list of smell names or bug classes');
  if ('variant_of' in f && (typeof f.variant_of !== 'string' || !ID_RE.test(f.variant_of))) issue(fl('variant_of'), 'front/type', '`variant_of` must be a snippet id like `py-mid-017`');
  if ('path' in f && !PATHS.includes(String(f.path))) issue(fl('path'), 'front/enum', `\`path\` must be one of ${PATHS.join(' | ')}`);
  if ('format' in f && !FORMATS.includes(String(f.format))) issue(fl('format'), 'front/enum', `\`format\` must be one of ${FORMATS.join(' | ')}`);
  if (f.format === 'diff' && (typeof f.pr_description !== 'string' || f.pr_description.trim().split(/\s+/).length < 8)) issue(fl('format'), 'format/pr', 'A diff exercise needs `pr_description`: the intent of the change, as its author wrote it');
  if (f.format === 'multi-file' && s.files.length < 2) issue(fl('format'), 'format/files', `A multi-file exercise needs at least 2 files in \`## Code\`, found ${s.files.length}`);
  if (f.format !== 'diff' && 'pr_description' in f) issue(fl('pr_description'), 'format/pr', '`pr_description` is only for `format: diff`');
  else if (typeof f.pr_description === 'string') mdChecks(f.pr_description, fl('pr_description'), '`pr_description`');
  if (f.format === 'diff' && s.base && s.code && s.base.source.trim() === s.code.source.trim()) {
    issue(s.base.line, 'format/diff', 'The base version is identical to the new version; a diff exercise reviews a change');
  }
  if (f.format === 'multi-file' && (kind === 'bug' || kind === 'smell') && improved && impFiles.length === 0) {
    issue(improved.line, 'format/files', `A multi-file ${kind === 'bug' ? 'fixed' : 'improved'} version names each file it changes with \`file=<path>\` on its fence`);
  }
  for (const f2 of impFiles) {
    if (f2.fence && !s.files.some((x) => x.name === f2.name)) issue(f2.fence.line, 'format/files', `The ${kind === 'bug' ? 'fixed' : 'improved'} version has \`file=${f2.name}\`, which is not a file of \`## Code\``, 'warn');
  }
  if ('clean_style' in f) {
    if (!['trap', 'showcase', 'nits'].includes(String(f.clean_style))) issue(fl('clean_style'), 'front/enum', '`clean_style` must be one of trap | showcase | nits');
    else if (kind && kind !== 'clean') issue(fl('clean_style'), 'front/clean-style', `\`clean_style\` is for clean snippets, not ${kind}`);
  }

  // ---- kind rules ----
  if (kind) {
    if (kind === 'smell') {
      if (smells && smells.length === 0) issue(fl('smells'), 'kind/smell-fields', 'A smell snippet must name at least one smell in `smells`');
      if (refactorings && refactorings.length === 0) issue(fl('refactorings'), 'kind/smell-fields', 'A smell snippet must name at least one refactoring in `refactorings`');
    } else if (smells && smells.length > 0) {
      issue(fl('smells'), 'kind/non-smell-smells', `\`smells\` must be [] for a ${kind} snippet`);
    }
    if (smells && lang) {
      for (const name of smells) {
        if (canonicalSmell(name, lang)) continue;
        const elsewhere = canonicalSmellAnyLang(name);
        issue(fl('smells'), 'kind/smell-catalog', elsewhere
          ? `Smell \`${name}\` belongs to another language's catalog, not ${lang}`
          : `Smell \`${name}\` is not a canonical name from the spec's smell catalog`);
      }
    }
    if (refactorings) {
      for (const name of refactorings) {
        if (!canonicalRefactoring(name)) issue(fl('refactorings'), 'kind/refactoring-catalog', `Refactoring \`${name}\` is not a canonical name from the spec's catalog`);
      }
    }
    if (kind === 'bug') {
      if ('bug_class' in f && f.bug_class === null) issue(fl('bug_class'), 'kind/bug-class', 'A bug snippet needs a `bug_class` (kebab-case, e.g. off-by-one)');
    } else if (bugClass !== null) {
      issue(fl('bug_class'), 'kind/bug-class', `\`bug_class\` must be null for a ${kind} snippet`);
    }
    if (kind === 'bug' || kind === 'smell') {
      const fourth = WRITEUP_FOURTH[kind];
      const sec = s.writeup.find((w) => w.name === fourth);
      const what = kind === 'bug' ? 'fixed' : 'improved';
      if (sec && !improved) {
        issue(sec.line, 'kind/improved-code', `\`### ${fourth}\` must contain the complete ${what} file as a fenced block`);
      } else if (improved && s.code) {
        if (improved.source.trim() === '') issue(improved.line, 'kind/improved-code', `The ${what} code block is empty`);
        // Multi-file: each file keeps its own fence language; otherwise the one block matches `## Code`.
        const pairs = impFiles.length
          ? impFiles.flatMap((x) => { const i = s.files.findIndex((y) => y.name === x.name); const o = s.codeFences[i]; return x.fence && o ? [{ fence: x.fence, want: o.lang }] : []; })
          : [{ fence: improved, want: s.code.lang }];
        for (const { fence, want } of pairs) {
          if (fence.lang !== want) issue(fence.line, 'kind/improved-lang', `The ${what} block is \`${fence.lang || '(none)'}\` but \`## Code\` is \`${want}\`; they must match`);
        }
        // Token comparison: a "fix" that only adds a comment or moves whitespace fixes nothing.
        const sig = (src: string, fenceLang: string) => tokenize(src, familyOf(fenceLang)).filter((t) => t.type !== 'comment').map((t) => t.text).join('\u0001');
        if (sig(improvedSource(s) ?? improved.source, improved.lang) === sig(s.code.source, s.code.lang)) {
          issue(improved.line, 'kind/improved-identical', `The ${what} version is identical to the original (comments and whitespace aside)`);
        }
      }
    }
  }

  // ---- harness (static rules shared with verify) ----
  if (id && lang) {
    for (const h of lintHarness({ root: ctx.root, lang, kind, id, allow: ctx.allow?.get(id) })) issue(0, h.rule, h.message);
  }

  tellLints(s, issue);
  return issues;
}

// ---- whole-library validation -----------------------------------------------------------------

export interface ValidateResult {
  issues: Issue[];
  checked: number;
  total: number;
}

/** Files and directories the pipeline would otherwise silently ignore. */
function strayIssues(root: string, all: Loaded[]): Issue[] {
  const out: Issue[] = [];
  const stray = (file: string, message: string) => out.push({ file, line: 0, rule: 'library/stray', message, level: 'error' });
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const r = rel(root, full);
      if (!/^content\/[a-z]+\/[a-z]+\/[a-z0-9-]+\.md$/.test(r)) stray(r, `${r} is not a snippet (content/<lang>/<level>/<id>.md, lower-case .md); the build would ignore it silently. Move or delete it.`);
    }
  };
  walk(contentDir(root));
  const ids = new Set(all.map((l) => `${String(l.snippet.front.lang)}/${l.id}`));
  for (const lang of LANGS) {
    const dir = join(verifyDir(root), lang);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (name === '__pycache__' || name.startsWith('.')) continue;
      if (!statSync(join(dir, name)).isDirectory()) continue;
      if (!ids.has(`${lang}/${name}`)) stray(`verify/${lang}/${name}`, `verify/${lang}/${name}/ is a harness with no snippet at content/${lang}/<level>/${name}.md; no stage would ever run it`);
    }
  }
  return out;
}

export function validateAll(opts: { root?: string; only?: string; format?: boolean } = {}): ValidateResult {
  const root = resolveRoot(opts.root);
  const issues: Issue[] = [];
  let plan: Plan | null = null;
  try {
    plan = loadPlan(root);
    if (!plan) issues.push({ file: 'plan/slots.yaml', line: 0, rule: 'plan/missing', message: 'plan/slots.yaml not found; slot checks skipped', level: 'warn' });
  } catch (e) {
    issues.push({ file: 'plan/slots.yaml', line: 0, rule: 'plan/unreadable', message: (e as Error).message, level: 'error' });
  }
  const all = loadAll(root);

  // Library-level errors, checked before --only filtering.
  const seen = new Map<string, string>();
  for (const l of all) {
    const prev = seen.get(l.id);
    if (prev) issues.push({ file: l.relFile, line: l.snippet.frontLines.id ?? 1, rule: 'id/duplicate', message: `id \`${l.id}\` is also used by ${prev}`, level: 'error' });
    else seen.set(l.id, l.relFile);
  }
  issues.push(...strayIssues(root, all));

  const selected = all.filter((l) => matchesOnly(opts.only, { id: l.id, lang: l.snippet.front.lang, level: l.snippet.front.level }));
  let format: Map<string, string | null> | undefined;
  if (opts.format !== false) {
    try {
      format = checkFormat(selected.flatMap(formatBlocksOf));
    } catch (e) {
      issues.push({ file: 'scripts/lib/format.ts', line: 0, rule: 'format/unavailable', message: (e as Error).message, level: 'error' });
    }
  }
  const ctx: ValidateContext = { root, plan, ids: new Set(all.map((l) => l.id)), allow: loadOverrideAllowlist(root), waivers: loadLintWaivers(root), format };
  for (const l of selected) issues.push(...validateSnippet(l, ctx));
  return { issues, checked: selected.length, total: all.length };
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['only', 'root']);
  const result = validateAll({ root: args.values.get('root'), only: args.values.get('only') });
  const errors = result.issues.filter((i) => i.level === 'error');
  const warns = result.issues.filter((i) => i.level === 'warn');
  if (args.flags.has('json')) {
    console.log(JSON.stringify({ ok: errors.length === 0, checked: result.checked, issues: result.issues }, null, 2));
    return errors.length ? 1 : 0;
  }
  const shown = args.flags.has('quiet') ? errors : result.issues;
  if (shown.length) console.log(formatIssues(shown));
  if (warns.length && !args.flags.has('quiet')) {
    const byRule = new Map<string, number>();
    for (const w of warns) byRule.set(w.rule, (byRule.get(w.rule) ?? 0) + 1);
    console.log(`warnings by rule: ${[...byRule].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(', ')}`);
  }
  const failing = new Set(errors.map((e) => e.file)).size;
  console.log(
    `validate: ${result.checked} snippet${result.checked === 1 ? '' : 's'} checked` +
    (result.checked !== result.total ? ` (of ${result.total})` : '') +
    `, ${errors.length} error${errors.length === 1 ? '' : 's'}${errors.length ? ` in ${failing} file${failing === 1 ? '' : 's'}` : ''}` +
    `, ${warns.length} warning${warns.length === 1 ? '' : 's'}`,
  );
  if (result.checked === 0 && args.values.has('only')) {
    console.log(`validate: nothing matches --only ${args.values.get('only')}`);
    return 1;
  }
  return errors.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
