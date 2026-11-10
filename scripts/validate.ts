// npm run validate [-- --only <id|lang|lang/level>] [--json] [--quiet]
// Checks every snippet under content/ against docs/authoring.md and the spec's validator list.
// Reports every problem (not just the first) and exits non-zero on any error.
import { existsSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import type { Kind, Lang, Level } from '../src/types.ts';
import {
  DOMAIN_POOL, FENCE_LANGS, ID_PREFIX, KINDS, LANGS, LEVELS, MAX_LINES, MIN_LINES, QUESTION_TYPES,
  SEVERITIES, TOPICS, WORD_RANGE, canonicalRefactoring, canonicalSmell, canonicalSmellAnyLang, lengthBucket, maxIdNumber,
  writeupSections,
} from './lib/catalog.ts';
import {
  type Loaded, type Plan, formatIssues, improvedFence, isMain, loadAll, loadHarnessConfig, loadPlan, looksTyped, matchesOnly,
  parseArgs,
} from './lib/load.ts';
import { type Issue, type ParsedSnippet, parseLineAnswer } from './lib/parse.ts';
import { harnessDir, resolveRoot } from './lib/paths.ts';
import { familyOf, identParts, tokenize } from './lib/tokenize.ts';

const REQUIRED_FIELDS = [
  'id', 'title', 'headline', 'lang', 'level', 'kind', 'topic', 'tags', 'smells', 'refactorings', 'bug_class',
  'domain', 'context', 'est_minutes',
];
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_RE = /^(py|ts|react|node)-(junior|mid|senior)-(\d{3})$/;

// ---- "tell" lints -----------------------------------------------------------------------------
// Comments: these always fail.
const COMMENT_FAIL: RegExp[] = [/\b(TODO|FIXME|XXX|HACK)\b/, /\b(bug|bugs|buggy|bugged|careful|fixme)\b/i];
// Comments: these warn (they are sometimes legitimate prose, e.g. "reject when the signature is wrong").
const COMMENT_WARN = /\b(broken|wrong|hack|hacky|todo)\b/i;
// Identifier parts (after splitting camelCase / snake_case): these always fail.
const IDENT_FAIL = new Set(['bug', 'bugs', 'buggy', 'bugged', 'fixme', 'hack', 'hacky', 'careful', 'xxx']);
const IDENT_WARN = new Set(['broken', 'wrong', 'todo']);
// Title words that give the game away regardless of metadata.
const TITLE_FAIL = new Set([
  'bug', 'buggy', 'bugged', 'broken', 'wrong', 'smell', 'smelly', 'flawed', 'flaw', 'vulnerable', 'vulnerability',
  'insecure', 'unsafe', 'leaky', 'racy', 'refactor', 'refactored', 'fixme', 'todo', 'hack',
]);
const STOPWORDS = new Set([
  'with', 'from', 'that', 'this', 'into', 'over', 'than', 'then', 'when', 'without', 'and', 'the', 'for', 'not',
  'instead', 'used', 'using', 'via', 'per',
]);

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const phrase = (s: string) => ` ${words(s).map(stem).join(' ')} `;

export function tellLints(s: ParsedSnippet, issue: (line: number, rule: string, message: string, level?: 'error' | 'warn') => void): void {
  const f = s.front;
  if (s.code) {
    const base = s.code.line; // code line n sits on file line base + n
    for (const tok of tokenize(s.code.source, familyOf(s.code.lang))) {
      const at = base + tok.line;
      if (tok.type === 'comment') {
        const hard = COMMENT_FAIL.map((re) => re.exec(tok.text)).find(Boolean);
        if (hard) issue(at, 'tell/comment', `Comment contains a tell (\`${hard[0]}\`) on code line ${tok.line}`);
        else {
          const soft = COMMENT_WARN.exec(tok.text);
          if (soft) issue(at, 'tell/comment', `Comment contains a possible tell (\`${soft[0]}\`) on code line ${tok.line}`, 'warn');
        }
      } else if (tok.type === 'ident') {
        const parts = identParts(tok.text);
        const hard = parts.find((p) => IDENT_FAIL.has(p));
        if (hard) issue(at, 'tell/identifier', `Identifier \`${tok.text}\` contains a tell (\`${hard}\`) on code line ${tok.line}`);
        else {
          const soft = parts.find((p) => IDENT_WARN.has(p));
          if (soft) issue(at, 'tell/identifier', `Identifier \`${tok.text}\` contains a possible tell (\`${soft}\`) on code line ${tok.line}`, 'warn');
        }
      }
    }
  }

  if (typeof f.title === 'string') {
    const line = s.frontLines.title ?? 1;
    const title = phrase(f.title);
    const titleWords = new Set(words(f.title));
    for (const w of titleWords) {
      if (TITLE_FAIL.has(w)) issue(line, 'tell/title', `Title contains the tell word \`${w}\`; titles must be neutral`);
    }
    const domainWords = new Set(typeof f.domain === 'string' ? words(f.domain).map(stem) : []);
    const hit = (what: string, value: string) => issue(line, 'tell/title', `Title contains the ${what} \`${value}\`; titles must not name the issue`);
    if (Array.isArray(f.smells)) {
      for (const smell of f.smells) if (typeof smell === 'string' && words(smell).length && title.includes(phrase(smell))) hit('smell name', smell);
    }
    if (Array.isArray(f.tags)) {
      for (const tag of f.tags) {
        if (typeof tag !== 'string' || !words(tag).length) continue;
        // A tag that only repeats the (non-spoiler) domain is not a tell.
        if (words(tag).map(stem).every((w) => domainWords.has(w))) continue;
        if (title.includes(phrase(tag))) hit('tag', tag);
      }
    }
    if (typeof f.bug_class === 'string' && words(f.bug_class).length) {
      // The whole class, or two of its words, in the title is a giveaway and fails. A single word
      // (`cache` for cache-invalidation, `test` for flaky-time-dependent-test) is usually just the
      // subject of the code, so it only warns.
      const hits = [...new Set(words(f.bug_class))].filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !domainWords.has(stem(w)) && title.includes(` ${stem(w)} `));
      if (title.includes(phrase(f.bug_class))) hit('bug class', f.bug_class);
      else if (hits.length >= 2) hit('bug_class words', hits.join(', '));
      else if (hits.length === 1) issue(line, 'tell/title', `Title contains the bug_class word \`${hits[0]}\`; make sure it does not give the issue away`, 'warn');
    }
  }
}

// ---- per-snippet validation -------------------------------------------------------------------

export interface ValidateContext {
  root: string;
  plan: Plan | null;
}

export function validateSnippet(l: Loaded, ctx: ValidateContext): Issue[] {
  const s = l.snippet;
  const f = s.front;
  const issues: Issue[] = [...l.parseIssues];
  const issue = (line: number, rule: string, message: string, level: 'error' | 'warn' = 'error') =>
    issues.push({ file: l.relFile, line, rule, message, level });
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
  str('headline');
  str('context');
  const lang = oneOf<Lang>('lang', LANGS);
  const level = oneOf<Level>('level', LEVELS);
  const kind = oneOf<Kind>('kind', KINDS);
  const topic = oneOf('topic', TOPICS);
  const domain = str('domain');
  const tags = strList('tags');
  const smells = strList('smells');
  const refactorings = strList('refactorings');

  if (title && title.length > 70) issue(fl('title'), 'front/type', `Title is ${title.length} characters; keep it under 70`, 'warn');
  if (tags) {
    if (tags.length < 1 || tags.length > 6) issue(fl('tags'), 'front/tags', `\`tags\` needs 1 to 6 entries, found ${tags.length}`);
    for (const t of tags) if (!KEBAB.test(t)) issue(fl('tags'), 'front/tags', `Tag \`${t}\` is not kebab-case`);
  }
  if (domain) {
    if (!KEBAB.test(domain)) issue(fl('domain'), 'front/domain', `\`domain: ${domain}\` is not kebab-case`);
    else if (!ctx.plan?.byId.has(id ?? '') && !DOMAIN_POOL.includes(domain)) {
      issue(fl('domain'), 'front/domain', `\`domain: ${domain}\` is not in the spec's domain pool`, 'warn');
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

  // ---- code block ----
  const lines = s.codeLines.length;
  if (s.code) {
    const at = s.code.line;
    if (lang && !FENCE_LANGS[lang].includes(s.code.lang)) {
      issue(at, 'code/fence-lang', `Fence language \`${s.code.lang || '(none)'}\` is not allowed for ${lang} (use ${FENCE_LANGS[lang].join(' or ')})`);
    }
    if (lines < MIN_LINES || lines > MAX_LINES) issue(at, 'code/line-count', `Code has ${lines} lines; snippets are ${MIN_LINES} to ${MAX_LINES} lines`);
    if (lines > 0 && (s.codeLines[0]!.trim() === '' || s.codeLines[lines - 1]!.trim() === '')) {
      issue(at, 'code/blank-edge', 'Code block starts or ends with a blank line; line numbers must start at the first line of code');
    }
    s.codeLines.forEach((text, i) => {
      if (/[ \t]+$/.test(text) && text.trim() !== '') issue(at + i + 1, 'code/trailing-space', `Trailing whitespace on code line ${i + 1}`, 'warn');
    });
  }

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
      // Optional slot fields: advisory only.
      if (lang === 'node' && s.code && (slot.flavor === 'ts' || slot.flavor === 'js')) {
        const want = slot.flavor === 'ts' ? 'typescript' : 'javascript';
        if (s.code.lang !== want) issue(s.code.line, 'plan/flavor', `Slot ${id} asks for flavor ${slot.flavor} (\`${want}\` fence), found \`${s.code.lang}\``, 'warn');
      }
      if (lang === 'python' && s.code && typeof slot.typed === 'boolean' && slot.typed !== looksTyped(s.code.source)) {
        issue(s.code.line, 'plan/typed', slot.typed
          ? `Slot ${id} asks for a typed snippet, but the code has no \`->\` return annotation (mypy will not run)`
          : `Slot ${id} asks for an untyped snippet, but the code has \`->\` return annotations (mypy will run)`, 'warn');
      }
      if (kind === 'bug' && bugClass && Array.isArray(slot.primary) && typeof slot.primary[0] === 'string' && KEBAB.test(slot.primary[0]) && slot.primary[0] !== bugClass) {
        issue(fl('bug_class'), 'plan/primary', `Slot ${id} names bug class \`${slot.primary[0]}\`, but \`bug_class\` is \`${bugClass}\``, 'warn');
      }
      if (kind === 'smell' && refactorings && Array.isArray(slot.refactorings)) {
        const have = new Set(refactorings.map((x) => canonicalRefactoring(x) ?? x));
        for (const r of slot.refactorings as unknown[]) {
          const canon = typeof r === 'string' ? canonicalRefactoring(r) : null;
          if (canon && !have.has(canon)) issue(fl('refactorings'), 'plan/primary', `Slot ${id} names refactoring \`${canon}\`, which is not in \`refactorings\``, 'warn');
        }
      }
      if (kind === 'smell' && smells && Array.isArray(slot.primary)) {
        const have = new Set(smells.map((x) => canonicalSmellAnyLang(x) ?? x));
        for (const p of slot.primary) {
          const canon = typeof p === 'string' ? canonicalSmellAnyLang(p) : null;
          if (canon && !have.has(canon)) issue(fl('smells'), 'plan/primary', `Slot ${id} names primary smell \`${canon}\`, which is not in \`smells\``, 'warn');
        }
      }
    }
  }

  // ---- questions ----
  if (s.hasQuestionsSection) {
    const qLine = s.sectionLines.Questions ?? 0;
    if (s.questions.length === 0) issue(qLine, 'questions/count', '`## Questions` is present but has no questions; delete the section or add 1 to 3');
    if (s.questions.length > 3) issue(qLine, 'questions/count', `${s.questions.length} questions; the spec asks for 1 to 3`, 'warn');
    s.questions.forEach((q, i) => {
      if (!Number.isNaN(q.n) && q.n !== i + 1) issue(q.line, 'questions/numbering', `Question ${i + 1} is numbered Q${q.n}; questions are numbered from 1 in order`);
      if (q.type === '') return; // header error already reported by the parser
      if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) {
        issue(q.line, 'questions/type', `Question type \`${q.type}\` is not one of ${QUESTION_TYPES.join(' | ')}`);
        return;
      }
      if (!q.prompt) issue(q.line, 'questions/prompt', `Q${q.n} has no prompt`);
      if (!q.explanation) issue(q.line, 'questions/explanation', `Q${q.n} has no \`>\` explanation`);
      if (q.type === 'mcq' || q.type === 'multi') {
        const correct = q.options.filter((o) => o.correct).length;
        if (q.answer !== null) issue(q.answerLine, 'questions/answer', `Q${q.n} is ${q.type}; mark the answer with \`- [x]\`, not \`answer:\``);
        if (q.options.some((o) => !o.text)) issue(q.line, 'questions/options', `Q${q.n} has an empty option`);
        const texts = q.options.map((o) => o.text.toLowerCase());
        if (new Set(texts).size !== texts.length) issue(q.line, 'questions/options', `Q${q.n} repeats an option`);
        if (q.type === 'mcq') {
          if (q.options.length < 3 || q.options.length > 5) issue(q.line, 'mcq/options-count', `Q${q.n} (mcq) has ${q.options.length} options; mcq needs 3 to 5`);
          if (correct !== 1) issue(q.line, 'mcq/one-correct', `Q${q.n} (mcq) has ${correct} options marked \`[x]\`; exactly one is required`);
        } else {
          if (q.options.length < 2) issue(q.line, 'multi/options-count', `Q${q.n} (multi) has ${q.options.length} options; multi needs at least 2`);
          if (correct < 1) issue(q.line, 'multi/correct', `Q${q.n} (multi) has no option marked \`[x]\`; at least one is required`);
        }
      } else {
        if (q.options.length) issue(q.options[0]!.line, 'questions/options', `Q${q.n} is ${q.type}; it takes \`answer:\`, not checkbox options`);
        if (q.answer === null || q.answer === '') {
          issue(q.line, 'questions/answer', `Q${q.n} (${q.type}) has no \`answer:\` line`);
        } else if (q.type === 'line') {
          const range = parseLineAnswer(q.answer);
          if (!range) issue(q.answerLine, 'line/answer-format', `Q${q.n}: \`answer: ${q.answer}\` must be a line number or range like \`28\` or \`28-31\``);
          else {
            if (range[0] > range[1]) issue(q.answerLine, 'line/start-end', `Q${q.n}: answer range ${range[0]}-${range[1]} has start after end`);
            if (range[0] < 1 || range[1] > lines) issue(q.answerLine, 'line/range', `Q${q.n}: answer ${q.answer} is outside the code (1-${lines})`);
          }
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
      if (!(SEVERITIES as string[]).includes(r.severity)) issue(r.line, 'review/severity', `Severity \`${r.severity}\` is not one of ${SEVERITIES.join(' | ')}`);
      if (r.start > r.end) issue(r.line, 'review/start-end', `Range L${r.start}-${r.end} has start after end`);
      if (r.start < 1 || r.end > lines) issue(r.line, 'review/range', `Range L${r.start}${r.end !== r.start ? `-${r.end}` : ''} is outside the code (1-${lines})`);
      if (!r.comment) issue(r.line, 'review/empty', 'Review comment has no text');
    }
    if (kind === 'clean' && !s.review.some((r) => r.severity === 'praise')) {
      issue(rLine, 'kind/clean-praise', 'A clean snippet needs at least one `praise` review comment');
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
    for (const w of s.writeup) {
      if (w.markdown.trim() === '') issue(w.line, 'writeup/empty', `\`### ${w.name}\` is empty`);
    }
    if (level) {
      const total = s.writeup.reduce((n, w) => n + w.words, 0);
      const [min, max] = WORD_RANGE[level];
      if (total < min || total > max) issue(wLine, 'writeup/words', `Write-up has ${total} words outside code; ${level} needs ${min} to ${max}`);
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
      if ('bug_class' in f && bugClass === null && f.bug_class === null) issue(fl('bug_class'), 'kind/bug-class', 'A bug snippet needs a `bug_class` (kebab-case, e.g. off-by-one)');
    } else if (bugClass !== null) {
      issue(fl('bug_class'), 'kind/bug-class', `\`bug_class\` must be null for a ${kind} snippet`);
    }
    if (kind === 'bug' || kind === 'smell') {
      const fourth = writeupSections(kind)[3]!;
      const sec = s.writeup.find((w) => w.name === fourth);
      const fence = improvedFence(s);
      if (sec && !fence) {
        issue(sec.line, 'kind/improved-code', `\`### ${fourth}\` must contain the complete ${kind === 'bug' ? 'fixed' : 'improved'} file as a fenced block`);
      } else if (fence && s.code) {
        if (fence.source.trim() === '') issue(fence.line, 'kind/improved-code', `The ${kind === 'bug' ? 'fixed' : 'improved'} code block is empty`);
        if (fence.lang !== s.code.lang) issue(fence.line, 'kind/improved-lang', `The ${kind === 'bug' ? 'fixed' : 'improved'} block is \`${fence.lang || '(none)'}\` but \`## Code\` is \`${s.code.lang}\`; they must match`);
        if (fence.source.trim() === s.code.source.trim()) issue(fence.line, 'kind/improved-identical', `The ${kind === 'bug' ? 'fixed' : 'improved'} version is identical to the original`);
      }
    }
  }

  // ---- harness ----
  if (id && lang) {
    const dir = harnessDir(ctx.root, lang, id);
    if (!existsSync(dir)) {
      issue(0, 'harness/dir', `Harness directory verify/${lang}/${id}/ does not exist`);
    } else {
      const { config, error, exists } = loadHarnessConfig(ctx.root, lang, id);
      const where = `verify/${lang}/${id}/harness.json`;
      if (error) issue(0, 'harness/json', `${where}: ${error}`);
      if (exists && !error) {
        for (const key of Object.keys(config)) {
          if (!['mypy', 'tsc', 'testless', 'note'].includes(key)) issue(0, 'harness/json', `${where}: unknown key \`${key}\``, 'warn');
        }
        for (const key of ['mypy', 'tsc', 'testless'] as const) {
          if (key in config && typeof config[key] !== 'boolean') issue(0, 'harness/json', `${where}: \`${key}\` must be true or false`);
        }
        const overrides = (['mypy', 'tsc', 'testless'] as const).filter((k) => k in config);
        if (overrides.length && (typeof config.note !== 'string' || config.note.trim() === '')) {
          issue(0, 'harness/json', `${where}: overriding ${overrides.join(', ')} needs a \`note\` explaining why`);
        }
        if (config.testless === true && lang !== 'react') issue(0, 'harness/json', `${where}: \`testless\` is only allowed for react snippets`);
        if ('mypy' in config && lang !== 'python') issue(0, 'harness/json', `${where}: \`mypy\` only applies to python snippets`);
        if ('tsc' in config && lang === 'python') issue(0, 'harness/json', `${where}: \`tsc\` does not apply to python snippets`);
      }
      const files = readdirSync(dir);
      const hasTest = lang === 'python'
        ? files.some((n) => /^test_.*\.py$/.test(n))
        : files.some((n) => /\.test\.(ts|tsx)$/.test(n));
      const testless = config.testless === true && lang === 'react';
      if (!hasTest && !testless) {
        issue(0, 'harness/test-file', lang === 'python'
          ? `verify/${lang}/${id}/ has no test_snippet.py`
          : `verify/${lang}/${id}/ has no snippet.test.ts(x)${lang === 'react' ? ' (or set "testless": true with a note in harness.json)' : ''}`);
      }
      if (hasTest && testless) issue(0, 'harness/json', `${where}: \`testless\` is true but a test file exists`, 'warn');
    }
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

export function validateAll(opts: { root?: string; only?: string } = {}): ValidateResult {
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

  // Duplicate ids are a library-level error, checked before --only filtering.
  const seen = new Map<string, string>();
  for (const l of all) {
    const prev = seen.get(l.id);
    if (prev) issues.push({ file: l.relFile, line: l.snippet.frontLines.id ?? 1, rule: 'id/duplicate', message: `id \`${l.id}\` is also used by ${prev}`, level: 'error' });
    else seen.set(l.id, l.relFile);
  }

  const selected = all.filter((l) => matchesOnly(opts.only, { id: l.id, lang: l.snippet.front.lang, level: l.snippet.front.level }));
  for (const l of selected) issues.push(...validateSnippet(l, { root, plan }));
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


