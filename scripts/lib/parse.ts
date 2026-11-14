// Parse a snippet .md (docs/authoring.md) into a typed structure.
// The parser is lenient: it always returns a structure and reports every structural problem it
// finds as an Issue with file + line. Semantic rules live in scripts/validate.ts.
import { readFileSync } from 'node:fs';
import { LineCounter, isMap, isScalar, parseDocument } from 'yaml';

export interface Issue {
  file: string;
  /** 1-based line in the .md file; 0 when the issue is about the file as a whole. */
  line: number;
  rule: string;
  message: string;
  level: 'error' | 'warn';
}

export interface Fence {
  lang: string;
  /** The rest of the info string after the language, e.g. `file=src/a.ts` or `base`. */
  info?: string;
  /** Content between the fences, no trailing newline. */
  source: string;
  /** Line of the opening fence. */
  line: number;
  /** Line of the closing fence (or the last line of the file when unclosed). */
  endLine: number;
  /** Columns of whitespace before the opening fence (0 for a well-formed block). */
  indent: number;
}

export interface ParsedOption {
  text: string;
  correct: boolean;
  line: number;
  /** Indented `why:` line under the option: why a reader is tempted to pick it. */
  why?: string;
}
export interface ParsedQuestion {
  /** Number from the header, `### Q<n> <type>`. */
  n: number;
  type: string;
  line: number;
  prompt: string;
  options: ParsedOption[];
  /** Raw text after `answer:`; null when absent. */
  answer: string | null;
  answerLine: number;
  /** Text of the trailing `>` blockquote; null when absent. */
  explanation: string | null;
  /** Short answers: `point:` lines after `answer:`, the key points a complete answer covers. */
  points: string[];
}
export interface ParsedReview {
  start: number;
  end: number;
  severity: string;
  comment: string;
  line: number;
}
export interface WriteupSection {
  name: string;
  line: number;
  /** Body Markdown, heading excluded. */
  markdown: string;
  fences: Fence[];
  /** Words in the body, fenced code excluded. */
  words: number;
}
export interface ParsedSnippet {
  file: string;
  front: Record<string, unknown>;
  /** Line of each front-matter key. */
  frontLines: Record<string, number>;
  /** The `## Code` block; null when missing. */
  code: Fence | null;
  codeLines: string[];
  /** True when a `## Questions` section exists. */
  hasQuestionsSection: boolean;
  questions: ParsedQuestion[];
  review: ParsedReview[];
  writeup: WriteupSection[];
  /** Line of each `##` section heading. */
  sectionLines: Record<string, number>;
  /** format: multi-file. Each file's name and its 1-based line range in the joined `code`. */
  files: { name: string; start: number; end: number; line: number }[];
  /** format: diff. The version before the change (the `base` fence); `code` is the version after. */
  base: Fence | null;
  /** Every fence of `## Code`, in order (one per file for multi-file; base and new for diff). */
  codeFences: Fence[];
}

export const BODY_SECTIONS = ['Code', 'Questions', 'Review', 'Write-up'] as const;

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)([^`]*)$/;

interface Line {
  text: string;
  /** 1-based line number in the file. */
  no: number;
  /** True for fence delimiter lines and lines inside a fence. */
  fenced: boolean;
}

/** Mark fenced lines and collect fences for a run of lines. */
function scanFences(lines: { text: string; no: number }[]): { marked: Line[]; fences: Fence[]; unclosed: Fence | null } {
  const marked: Line[] = [];
  const fences: Fence[] = [];
  let open: { char: string; len: number; lang: string; info: string; line: number; body: string[]; indent: number } | null = null;
  for (const l of lines) {
    if (open) {
      const close = new RegExp(`^\\s*${open.char === '`' ? '`' : '~'}{${open.len},}\\s*$`);
      marked.push({ ...l, fenced: true });
      if (close.test(l.text)) {
        fences.push({ lang: open.lang, ...(open.info ? { info: open.info } : {}), source: open.body.join('\n'), line: open.line, endLine: l.no, indent: open.indent });
        open = null;
      } else {
        open.body.push(l.text);
      }
      continue;
    }
    const m = FENCE_OPEN.exec(l.text);
    if (m) {
      open = { char: m[2]![0]!, len: m[2]!.length, lang: m[3] ?? '', info: (m[4] ?? '').trim(), line: l.no, body: [], indent: m[1]!.length };
      marked.push({ ...l, fenced: true });
      continue;
    }
    marked.push({ ...l, fenced: false });
  }
  let unclosed: Fence | null = null;
  if (open) {
    unclosed = { lang: open.lang, source: open.body.join('\n'), line: open.line, endLine: lines[lines.length - 1]?.no ?? open.line, indent: open.indent };
    fences.push(unclosed);
  }
  return { marked, fences, unclosed };
}

/** Words outside fenced code. A word is a whitespace-separated token with at least one letter or digit. */
export function countWords(markdown: string): number {
  const { marked } = scanFences(markdown.split('\n').map((text, i) => ({ text, no: i + 1 })));
  let words = 0;
  for (const l of marked) {
    if (l.fenced) continue;
    for (const tok of l.text.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(tok)) words++;
  }
  return words;
}

export function parseSnippet(text: string, file: string): { snippet: ParsedSnippet; issues: Issue[] } {
  const issues: Issue[] = [];
  const err = (line: number, rule: string, message: string) => issues.push({ file, line, rule, message, level: 'error' });

  const snippet: ParsedSnippet = {
    file, front: {}, frontLines: {}, code: null, codeLines: [], hasQuestionsSection: false,
    questions: [], review: [], writeup: [], sectionLines: {}, files: [], base: null, codeFences: [],
  };

  const raw = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const all = raw.split('\n');

  // ---- front matter -------------------------------------------------------------------------
  let bodyStart = 0;
  if (all[0]?.trim() !== '---') {
    err(1, 'parse/front-matter', 'File must start with a `---` front matter block');
  } else {
    let close = -1;
    for (let i = 1; i < all.length; i++) {
      if (all[i]!.trim() === '---') { close = i; break; }
    }
    if (close === -1) {
      err(1, 'parse/front-matter', 'Front matter block is not closed with `---`');
      bodyStart = all.length;
    } else {
      bodyStart = close + 1;
      const yamlText = all.slice(1, close).join('\n');
      const lineCounter = new LineCounter();
      const doc = parseDocument(yamlText, { lineCounter, prettyErrors: true });
      for (const e of doc.errors) {
        err((e.linePos?.[0]?.line ?? 1) + 1, 'parse/yaml', `YAML: ${e.message.split('\n')[0]}`);
      }
      if (!isMap(doc.contents)) {
        if (doc.errors.length === 0) err(2, 'parse/front-matter', 'Front matter must be a YAML mapping');
      } else {
        for (const pair of doc.contents.items) {
          const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
          const offset = (pair.key as { range?: [number, number, number] | null }).range?.[0] ?? 0;
          const line = lineCounter.linePos(offset).line + 1;
          if (key in snippet.frontLines) err(line, 'parse/yaml', `Duplicate front matter key \`${key}\``);
          snippet.frontLines[key] = line;
        }
        try {
          snippet.front = (doc.toJS() ?? {}) as Record<string, unknown>;
        } catch (e) {
          err(2, 'parse/yaml', `YAML: ${(e as Error).message}`);
        }
      }
    }
  }

  // ---- split the body into ## sections ------------------------------------------------------
  const body = all.slice(bodyStart).map((t, i) => ({ text: t, no: bodyStart + i + 1 }));
  const { marked, unclosed } = scanFences(body);
  if (unclosed) err(unclosed.line, 'parse/fence', 'Code fence is never closed');

  interface Section { name: string; line: number; lines: Line[] }
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const l of marked) {
    const h2 = !l.fenced ? /^##\s+(.+?)(?:\s+#+)?\s*$/.exec(l.text) : null;
    if (h2 && !l.text.startsWith('###')) {
      current = { name: h2[1]!, line: l.no, lines: [] };
      sections.push(current);
      continue;
    }
    if (!l.fenced && /^#\s+\S/.test(l.text)) {
      err(l.no, 'parse/heading', 'Top-level `#` headings are not part of the format');
      continue;
    }
    if (current) current.lines.push(l);
    else if (l.text.trim() !== '') err(l.no, 'parse/stray-text', 'Text before the first `##` section');
  }

  const known = BODY_SECTIONS as readonly string[];
  let lastIndex = -1;
  const byName = new Map<string, Section>();
  for (const s of sections) {
    const idx = known.indexOf(s.name);
    if (idx === -1) {
      err(s.line, 'parse/section', `Unknown section \`## ${s.name}\` (expected ${known.map((k) => `\`## ${k}\``).join(', ')})`);
      continue;
    }
    if (byName.has(s.name)) {
      err(s.line, 'parse/section', `Duplicate section \`## ${s.name}\``);
      continue;
    }
    if (idx < lastIndex) err(s.line, 'parse/section-order', `\`## ${s.name}\` is out of order (order: Code, Questions, Review, Write-up)`);
    lastIndex = Math.max(lastIndex, idx);
    byName.set(s.name, s);
    snippet.sectionLines[s.name] = s.line;
  }
  for (const required of ['Code', 'Review', 'Write-up']) {
    if (!byName.has(required)) err(0, 'parse/section-missing', `Missing required section \`## ${required}\``);
  }

  // ---- ## Code ------------------------------------------------------------------------------
  const codeSec = byName.get('Code');
  if (codeSec) {
    const { fences } = scanFences(codeSec.lines);
    const format = snippet.front.format;
    const many = format === 'multi-file' || format === 'diff';
    snippet.codeFences = fences;
    if (fences.length === 0) err(codeSec.line, 'parse/code-block', '`## Code` needs exactly one fenced block, found none');
    else if (fences.length > 1 && !many) err(fences[1]!.line, 'parse/code-block', `\`## Code\` needs exactly one fenced block, found ${fences.length}`);
    for (const l of codeSec.lines) {
      if (!l.fenced && l.text.trim() !== '') {
        err(l.no, 'parse/code-block', '`## Code` may only contain the fenced block (context goes in front matter)');
        break;
      }
    }
    if (format === 'multi-file' && fences.length > 0) {
      // One fence per file, each named in its info string (`file=path`). Line numbers run on across
      // files, so review comments and line answers address the joined listing.
      let next = 1;
      const parts: string[] = [];
      for (const fz of fences) {
        const name = /(?:^|\s)file=(\S+)/.exec(fz.info ?? '')?.[1];
        if (!name) err(fz.line, 'parse/code-block', 'Each fence in a multi-file `## Code` needs `file=<path>` after the language');
        else if (snippet.files.some((x) => x.name === name)) err(fz.line, 'parse/code-block', `File \`${name}\` appears twice in the multi-file \`## Code\``);
        const n = fz.source.split('\n').length;
        snippet.files.push({ name: name ?? '?', start: next, end: next + n - 1, line: fz.line });
        next += n;
        parts.push(fz.source);
      }
      const first = fences[0]!;
      snippet.code = { ...first, source: parts.join('\n'), endLine: fences[fences.length - 1]!.endLine };
      snippet.codeLines = snippet.code.source.split('\n');
    } else if (format === 'diff') {
      // Two fences: the version before the change (info string `base`), then the version after.
      if (fences.length !== 2) err(codeSec.line, 'parse/code-block', `A diff \`## Code\` needs exactly two fenced blocks (base, then the new version), found ${fences.length}`);
      const base = fences.find((fz) => /(?:^|\s)base(?:\s|$)/.test(fz.info ?? ''));
      const after = fences.find((fz) => fz !== base);
      if (!base) err(codeSec.line, 'parse/code-block', 'A diff `## Code` needs one fence marked `base` (e.g. ```typescript base)');
      snippet.base = base ?? null;
      if (after) {
        snippet.code = after;
        snippet.codeLines = after.source.split('\n');
      }
    } else if (fences[0]) {
      snippet.code = fences[0];
      snippet.codeLines = fences[0].source.split('\n');
    }
  }

  // ---- ## Questions -------------------------------------------------------------------------
  const qSec = byName.get('Questions');
  if (qSec) {
    snippet.hasQuestionsSection = true;
    let q: (ParsedQuestion & { stage: 'prompt' | 'options' | 'answer' | 'explanation'; promptLines: string[]; explLines: string[] }) | null = null;
    const finish = () => {
      if (!q) return;
      const { stage: _s, promptLines, explLines, ...rest } = q;
      rest.prompt = promptLines.join('\n').trim();
      rest.explanation = explLines.length ? explLines.join('\n').trim() : null;
      snippet.questions.push(rest);
      q = null;
    };
    for (const l of qSec.lines) {
      if (!l.fenced && /^###/.test(l.text)) {
        finish();
        const m = /^###\s+Q(\d+)\s+(\S+)\s*$/.exec(l.text);
        if (!m) {
          err(l.no, 'parse/question-header', `Question header must look like \`### Q1 mcq\`, got \`${l.text.trim()}\``);
          // keep parsing the body so later errors still have a home
          q = { n: NaN, type: '', line: l.no, prompt: '', options: [], answer: null, answerLine: 0, explanation: null, points: [], stage: 'prompt', promptLines: [], explLines: [] };
        } else {
          q = { n: Number(m[1]), type: m[2]!, line: l.no, prompt: '', options: [], answer: null, answerLine: 0, explanation: null, points: [], stage: 'prompt', promptLines: [], explLines: [] };
        }
        continue;
      }
      if (!q) {
        if (l.text.trim() !== '') err(l.no, 'parse/stray-text', 'Text in `## Questions` before the first `### Q<n> <type>` header');
        continue;
      }
      if (l.fenced) {
        if (q.stage === 'prompt') q.promptLines.push(l.text);
        else if (q.stage === 'explanation') err(l.no, 'parse/question-body', 'Code fence after the `>` explanation; the explanation must be the last thing in a question');
        else err(l.no, 'parse/question-body', 'Code fences belong in the prompt, before options or `answer:`');
        continue;
      }
      const t = l.text;
      if (t.trim() === '') {
        if (q.stage === 'prompt' && q.promptLines.length) q.promptLines.push('');
        continue;
      }
      const expl = /^>\s?(.*)$/.exec(t);
      if (expl) {
        q.stage = 'explanation';
        q.explLines.push(expl[1]!);
        continue;
      }
      if (q.stage === 'explanation') {
        err(l.no, 'parse/question-body', 'Text after the `>` explanation; the explanation must be the last thing in a question');
        continue;
      }
      const opt = /^[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(t);
      if (opt) {
        if (q.stage === 'answer') err(l.no, 'parse/question-body', 'Options after `answer:`');
        q.stage = 'options';
        q.options.push({ text: opt[2]!.trim(), correct: opt[1] !== ' ', line: l.no });
        continue;
      }
      if (/^[-*]\s+\[.?\]/.test(t)) {
        err(l.no, 'parse/question-body', 'Malformed option; use `- [ ] text` or `- [x] text`');
        continue;
      }
      const ans = /^answer:\s*(.*)$/i.exec(t);
      if (ans && q.stage !== 'answer') {
        if (q.answer !== null) err(l.no, 'parse/question-body', 'More than one `answer:` line');
        q.stage = 'answer';
        q.answer = ans[1]!.trim();
        q.answerLine = l.no;
        continue;
      }
      if (q.stage === 'prompt') { q.promptLines.push(t); continue; }
      const why = /^\s+why:\s*(.*)$/i.exec(t);
      if (q.stage === 'options' && why && q.options.length) {
        const last = q.options[q.options.length - 1]!;
        if (last.why !== undefined) err(l.no, 'parse/question-body', 'More than one `why:` line for one option');
        last.why = why[1]!.trim();
        continue;
      }
      const point = /^point:\s*(.*)$/i.exec(t);
      if (q.stage === 'answer' && point) {
        q.points.push(point[1]!.trim());
        continue;
      }
      if (q.stage === 'options' && /^\s+\S/.test(t) && q.options.length) {
        // Once an option has its `why:`, further indented lines continue the rationale: the
        // option text the learner picks from must not grow a tail of explanation.
        const last = q.options[q.options.length - 1]!;
        if (last.why !== undefined) last.why += ' ' + t.trim();
        else last.text += ' ' + t.trim();
        continue;
      }
      if (q.stage === 'answer' && q.answer !== null) {
        if (q.points.length > 0) {
          q.points[q.points.length - 1] += ' ' + t.trim();
          continue;
        }
        q.answer += ' ' + t.trim();
        continue;
      }
      err(l.no, 'parse/question-body', 'Unexpected text between the options and the `>` explanation');
    }
    finish();
  }

  // ---- ## Review ----------------------------------------------------------------------------
  const rSec = byName.get('Review');
  if (rSec) {
    let last: ParsedReview | null = null;
    for (const l of rSec.lines) {
      const t = l.text;
      if (t.trim() === '') continue;
      if (/^[-*]\s/.test(t)) {
        const m = /^[-*]\s+L(\d+)(?:\s*-\s*L?(\d+))?\s*\|\s*([^|\s]+)\s*\|\s*(.*)$/.exec(t);
        if (!m) {
          err(l.no, 'parse/review-line', 'Review comment must look like `- L12-14 | severity | comment`');
          last = null;
          continue;
        }
        last = { start: Number(m[1]), end: Number(m[2] ?? m[1]), severity: m[3]!, comment: m[4]!.trim(), line: l.no };
        snippet.review.push(last);
        continue;
      }
      if (/^\s+\S/.test(t) && last) {
        last.comment += '\n' + t.trim();
        continue;
      }
      err(l.no, 'parse/review-line', '`## Review` may only contain `- L<start>[-<end>] | <severity> | <comment>` items');
    }
  }

  // ---- ## Write-up --------------------------------------------------------------------------
  const wSec = byName.get('Write-up');
  if (wSec) {
    let sub: { name: string; line: number; lines: Line[] } | null = null;
    const finish = () => {
      if (!sub) return;
      const { fences } = scanFences(sub.lines);
      const markdown = sub.lines.map((l) => l.text).join('\n').replace(/^\n+|\n+$/g, '');
      let words = 0;
      for (const l of sub.lines) {
        if (l.fenced) continue;
        for (const tok of l.text.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(tok)) words++;
      }
      snippet.writeup.push({ name: sub.name, line: sub.line, markdown, fences, words });
      sub = null;
    };
    for (const l of wSec.lines) {
      const h3 = !l.fenced ? /^###\s+(.+?)(?:\s+#+)?\s*$/.exec(l.text) : null;
      if (h3 && !l.text.startsWith('####')) {
        finish();
        sub = { name: h3[1]!, line: l.no, lines: [] };
        continue;
      }
      if (sub) sub.lines.push(l);
      else if (l.text.trim() !== '') err(l.no, 'parse/stray-text', 'Text in `## Write-up` before the first `###` subsection');
    }
    finish();
  }

  return { snippet, issues };
}

export function parseSnippetFile(file: string): { snippet: ParsedSnippet; issues: Issue[] } {
  return parseSnippet(readFileSync(file, 'utf8'), file);
}

/** `25, 29-30` -> [[25, 25], [29, 30]]; null when any part is malformed. */
export function parseLineRanges(answer: string): [number, number][] | null {
  const parts = answer.split(/\s*[,;]\s*|\s+and\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const out: [number, number][] = [];
  for (const p of parts) {
    const r = parseLineAnswer(p);
    if (!r) return null;
    out.push(r);
  }
  return out;
}

/** `28` or `28-31` -> [28, 28] / [28, 31]; null when malformed. */
export function parseLineAnswer(answer: string): [number, number] | null {
  const m = /^L?(\d+)(?:\s*-\s*L?(\d+))?$/.exec(answer.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? m[1])];
}
