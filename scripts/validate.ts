// npm run validate [-- --only <id|lang|lang/level>] [--json] [--quiet]
// Checks every snippet under content/ against docs/authoring.md and the spec's validator list.
// Reports every problem (not just the first) and exits non-zero on any error.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Kind, Lang, Level } from '../src/types.ts';
import {
  DOMAIN_POOL, FENCE_LANGS, ID_PREFIX, KINDS, LANGS, LEVELS, MAX_LINES, MIN_LINES, QUESTION_TYPES,
  SEVERITIES, TOPICS, WORD_RANGE, canonicalRefactoring, canonicalSmell, canonicalSmellAnyLang, lengthBucket, maxIdNumber,
  writeupSections,
} from './lib/catalog.ts';
import { type FormatBlock, checkFormat } from './lib/format.ts';
import { isWaived, lintHarness, lintSource, loadLintWaivers, loadOverrideAllowlist } from './lib/harness.ts';
import {
  type Loaded, type Plan, formatIssues, improvedFence, isMain, loadAll, loadPlan, looksTyped, matchesOnly,
  parseArgs,
} from './lib/load.ts';
import { type Issue, type ParsedSnippet, parseLineAnswer } from './lib/parse.ts';
import { contentDir, rel, resolveRoot, verifyDir } from './lib/paths.ts';
import { mdFacts, plainKey } from './lib/prose.ts';
import { type Tok, familyOf, identParts, tokenize } from './lib/tokenize.ts';

const REQUIRED_FIELDS = [
  'id', 'title', 'headline', 'lang', 'level', 'kind', 'topic', 'tags', 'smells', 'refactorings', 'bug_class',
  'domain', 'context', 'est_minutes',
];
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^(py|ts|react|node)-(junior|mid|senior)-(\d{3})$/;

export const MAX_CODE_LINE = 100;
export const MAX_LINE_ANSWER_SPAN = 5;
export const MIN_EXPLANATION_WORDS = 8;
export const MIN_REVIEW_WORDS = 12;
export const MIN_SHORT_ANSWER_WORDS = 3;
export const MAX_CONTEXT_CHARS = 320;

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
function codeTells(toks: Tok[], lineOf: (codeLine: number) => number, label: string, issue: Report): void {
  for (const tok of toks) {
    const at = lineOf(tok.line);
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

export function tellLints(s: ParsedSnippet, issue: Report): void {
  const f = s.front;
  if (s.code) {
    const base = s.code.line; // code line n sits on file line base + n
    codeTells(tokenize(s.code.source, familyOf(s.code.lang)), (n) => base + n, 'code', issue);
  }
  // The improved / fixed block is shown after reveal, so only suppression comments matter there.
  const improved = improvedFence(s);
  if (improved) {
    for (const tok of tokenize(improved.source, familyOf(improved.lang))) {
      const sup = tok.type === 'comment' ? SUPPRESSION.exec(tok.text) : null;
      if (sup) issue(improved.line + tok.line, 'tell/suppression', `improved code line ${tok.line}: suppression comment \`${sup[0]}\` is not allowed in published code`);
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
  if (s.code && s.code.source.trim() !== '') out.push({ key: `${l.relFile}:original`, fenceLang: s.code.lang, source: s.code.source });
  const improved = improvedFence(s);
  if (improved && improved.source.trim() !== '') out.push({ key: `${l.relFile}:improved`, fenceLang: improved.lang, source: improved.source });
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
    if (!REQUIRED_FIELDS.includes(key)) issue(fl(key), 'front/unknown-field', `Unknown front matter field \`${key}\``, 'warn');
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
  const codeBlock = (label: string, fence: NonNullable<ParsedSnippet['code']>, key: 'original' | 'improved') => {
    const at = fence.line;
    if (fence.indent > 0) issue(at, 'code/fence-indent', `The ${label} fence is indented by ${fence.indent}; it must start at column 0 or every code line keeps the extra spaces`);
    fence.source.split('\n').forEach((text, i) => {
      const bad = INVISIBLE.exec(text);
      if (bad) issue(at + i + 1, 'code/invisible-char', `${label} line ${i + 1} contains an invisible or non-breaking character (U+${bad[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`);
      if (text.length > MAX_CODE_LINE) issue(at + i + 1, 'code/line-length', `${label} line ${i + 1} is ${text.length} characters; the limit is ${MAX_CODE_LINE} (the phone layout and the formatter both assume it)`);
      if (/[ \t]+$/.test(text)) issue(at + i + 1, 'code/trailing-space', `Trailing whitespace on ${label} line ${i + 1}`, text.trim() === '' ? 'error' : 'warn');
    });
    for (const h of lintSource(`${label}`, fence.source, fence.lang === 'python' ? 'python' : 'js')) {
      if (h.rule === 'harness/ambient') issue(at, 'code/ambient', h.message);
    }
    if (fence.lang !== 'python') {
      const toks = tokenize(fence.source, familyOf(fence.lang));
      toks.forEach((t, i) => {
        if (t.type === 'string' && /^["'`]\.\.[\\/]/.test(t.text) && (toks[i - 1]?.text === 'from' || toks[i - 1]?.text === 'import' || toks[i - 1]?.text === '(' && /^(import|require)$/.test(toks[i - 2]?.text ?? ''))) {
          issue(at + t.line, 'code/outside-import', `${label} line ${t.line} imports ${t.text}, which leaves the harness directory; import siblings (\`./db\`) and stub them in the harness`);
        }
      });
    }
    const verdict = ctx.format?.get(`${l.relFile}:${key}`);
    if (verdict) issue(at, fence.lang === 'python' ? 'format/ruff' : 'format/prettier', `The ${label} block is ${verdict}`);
  };
  if (s.code) {
    const at = s.code.line;
    if (lang && !FENCE_LANGS[lang].includes(s.code.lang)) {
      issue(at, 'code/fence-lang', `Fence language \`${s.code.lang || '(none)'}\` is not allowed for ${lang} (use ${FENCE_LANGS[lang].join(' or ')})`);
    }
    if (lines < MIN_LINES || lines > MAX_LINES) issue(at, 'code/line-count', `Code has ${lines} lines; snippets are ${MIN_LINES} to ${MAX_LINES} lines`);
    if (lines > 0 && (s.codeLines[0]!.trim() === '' || s.codeLines[lines - 1]!.trim() === '')) {
      issue(at, 'code/blank-edge', 'Code block starts or ends with a blank line; line numbers must start at the first line of code');
    }
    codeBlock('code', s.code, 'original');
  }
  if (improved) codeBlock(kind === 'bug' ? 'fixed code' : 'improved code', improved, 'improved');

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
          const range = parseLineAnswer(q.answer);
          if (!range) issue(q.answerLine, 'line/answer-format', `Q${q.n}: \`answer: ${q.answer}\` must be a line number or range like \`28\` or \`28-31\``);
          else {
            const inRange = range[0] >= 1 && range[1] <= lines;
            if (range[0] > range[1]) issue(q.answerLine, 'line/start-end', `Q${q.n}: answer range ${range[0]}-${range[1]} has start after end`);
            if (!inRange) issue(q.answerLine, 'line/range', `Q${q.n}: answer ${q.answer} is outside the code (1-${lines})`);
            if (range[1] - range[0] + 1 > MAX_LINE_ANSWER_SPAN) issue(q.answerLine, 'line/span', `Q${q.n}: answer ${q.answer} accepts ${range[1] - range[0] + 1} lines; a line answer spans at most ${MAX_LINE_ANSWER_SPAN}`);
            if (inRange && range[0] <= range[1] && (isBlank(range[0]) || isBlank(range[1]))) issue(q.answerLine, 'line/blank', `Q${q.n}: answer ${q.answer} starts or ends on a blank line of the code`);
          }
        } else {
          const facts = mdChecks(q.answer, q.answerLine, `Q${q.n} model answer`);
          if (facts.words < MIN_SHORT_ANSWER_WORDS) issue(q.answerLine, 'questions/answer-short', `Q${q.n}: the model answer has ${facts.words} word(s); give at least ${MIN_SHORT_ANSWER_WORDS}`);
        }
      }
    });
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
      if (w.name === 'Go deeper' && (facts.listItems < 1 || facts.listItems > 3)) {
        issue(w.line, 'writeup/go-deeper', `\`### Go deeper\` lists 1 to 3 named references (found ${facts.listItems} bullet(s))`, 'warn');
      }
      // The compiler swaps the first code block remark sees for the Improved/Diff toggle; it must be
      // the same block the harness extracts.
      if ((kind === 'bug' || kind === 'smell') && w.name === expected[3] && improved) {
        const first = facts.code[0];
        if (!first || first.value !== improved.source || first.lang !== improved.lang) {
          issue(improved.line, 'kind/improved-first-block', `The ${kind === 'bug' ? 'fixed' : 'improved'} file must be the first code block of \`### ${w.name}\` as Markdown reads it: no indented code before it and no wrapper around the fence`);
        }
      }
    }
    if (level) {
      const [min, max] = WORD_RANGE[level];
      if (total < min || total > max) issue(wLine, 'writeup/words', `Write-up has ${total} words of prose (code, tables and repeated sentences not counted); ${level} needs ${min} to ${max}`);
    }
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
      const fourth = writeupSections(kind)[3]!;
      const sec = s.writeup.find((w) => w.name === fourth);
      const what = kind === 'bug' ? 'fixed' : 'improved';
      if (sec && !improved) {
        issue(sec.line, 'kind/improved-code', `\`### ${fourth}\` must contain the complete ${what} file as a fenced block`);
      } else if (improved && s.code) {
        if (improved.source.trim() === '') issue(improved.line, 'kind/improved-code', `The ${what} code block is empty`);
        if (improved.lang !== s.code.lang) issue(improved.line, 'kind/improved-lang', `The ${what} block is \`${improved.lang || '(none)'}\` but \`## Code\` is \`${s.code.lang}\`; they must match`);
        // Token comparison: a "fix" that only adds a comment or moves whitespace fixes nothing.
        const sig = (src: string, fenceLang: string) => tokenize(src, familyOf(fenceLang)).filter((t) => t.type !== 'comment').map((t) => t.text).join('\u0001');
        if (sig(improved.source, improved.lang) === sig(s.code.source, s.code.lang)) {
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
