// Builds plan/slots.yaml = the frozen first plan + the amendment-A1 extension.
//
//   plan/src/base-300.yaml            slots 001-025 of every cell, copied VERBATIM (never regenerated)
//   plan/src/<lang>-<level>.ext.txt   hand-written slots 026+ (one 25-slot block per "== block" line)
//   plan/src/<lang>-<level>.txt       the hand-written input the base was first generated from (record only)
//
// This script only does the mechanical part for the extension blocks: it expands shorthand,
// interleaves each block so id order reveals nothing (also across the joint with the previous
// block), numbers the slots and spreads `questions: true` over 15 slots per block.
// It is safe to re-run: the base text is emitted byte for byte and the extension order is seeded.
// plan/slots.yaml stays the single source of truth; `npm run plan:check` verifies it, including
// that slots 001-025 still equal the base.
//
// Line format (fields separated by " | "):
//   topic | kind | primary[; primary] | refactorings[; ...] | domain | length | flags | brief
// Codes: see scripts/plan-catalog.ts. Flags (comma-separated, "-" for none):
//   T trap (clean)   U untyped (python)   J modern ESM JavaScript (node)   O open-ended (senior)
//   L legacy class (react)   Q force questions   N force no questions
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { ID_PREFIX, KIND_RANGE, LANGS, LENGTH_MIX, SMELLS_BY_LANG, TOPIC_MATRIX, TOPICS, canonicalSmell, normName } from './lib/catalog.ts';
import {
  DOMAIN_CODES, KIND_CODES, LENGTH_CODES, LEVEL_LIST, LEVEL_SCALE, QUESTIONS_PER_CELL, REFACTORING_CODES, TOPIC_CODES,
} from './plan-catalog.ts';
import type { Kind, Lang, Level, Topic } from '../src/types.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BLOCK = 25;

interface Draft {
  lang: Lang; level: Level; topic: Topic; kind: Kind;
  primary: string[]; refactorings: string[]; domain: string;
  length: 'short' | 'medium' | 'long'; flags: Set<string>; brief: string;
  questions?: boolean; where: string;
}
type Mix = { kind: string; topic: string; length: string };

const errors: string[] = [];

function resolveSmell(name: string, lang: Lang, where: string): string {
  const exact = canonicalSmell(name, lang);
  if (exact) return exact;
  const needle = normName(name);
  const hits = SMELLS_BY_LANG[lang].filter((s) => normName(s).includes(needle));
  if (hits.length === 1) return hits[0]!;
  errors.push(`${where}: smell "${name}" ${hits.length === 0 ? 'is not in the catalog' : `is ambiguous (${hits.join(', ')})`}`);
  return name;
}

/** Parses an extension file into its 25-slot blocks. */
function parseBlocks(lang: Lang, level: Level): Draft[][] {
  const rel = `plan/src/${lang}-${level}.ext.txt`;
  const file = join(ROOT, rel);
  if (!existsSync(file)) { errors.push(`${rel}: missing`); return []; }
  const blocks: Draft[][] = [];
  readFileSync(file, 'utf8').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.startsWith('==')) { blocks.push([]); return; }
    const where = `${rel}:${i + 1}`;
    if (blocks.length === 0) { errors.push(`${where}: slot line before the first "== block" line`); return; }
    const parts = line.split(' | ');
    if (parts.length < 8) { errors.push(`${where}: expected 8 fields, got ${parts.length}`); return; }
    const [t, k, prim, refs, dom, len, fl] = parts.map((p) => p.trim()) as [string, string, string, string, string, string, string];
    const brief = parts.slice(7).join(' | ').trim();
    const topic = TOPIC_CODES[t]; const kind = KIND_CODES[k]; const length = LENGTH_CODES[len]; const domain = DOMAIN_CODES[dom];
    if (!topic) errors.push(`${where}: unknown topic code "${t}"`);
    if (!kind) errors.push(`${where}: unknown kind code "${k}"`);
    if (!length) errors.push(`${where}: unknown length code "${len}"`);
    if (!domain) errors.push(`${where}: unknown domain code "${dom}"`);
    if (!topic || !kind || !length || !domain) return;
    const list = (s: string) => (s === '-' ? [] : s.split(';').map((x) => x.trim()).filter(Boolean));
    const primary = kind === 'smell' ? list(prim).map((p) => resolveSmell(p, lang, where)) : list(prim);
    const refactorings = list(refs).map((r) => {
      const full = REFACTORING_CODES[r];
      if (!full) errors.push(`${where}: unknown refactoring code "${r}"`);
      return full ?? r;
    });
    blocks[blocks.length - 1]!.push({ lang, level, topic, kind, primary, refactorings, domain, length, flags: new Set(list(fl.replace(/,/g, ';'))), brief, where });
  });
  return blocks;
}

/** Each block must itself follow the 25-slot recipe, so the mix is the same throughout a cell. */
function checkRecipe(block: Draft[], label: string, level: Level, lang: Lang): void {
  const n = (f: (d: Draft) => boolean) => block.filter(f).length;
  if (block.length !== BLOCK) errors.push(`${label}: ${block.length} slots, need ${BLOCK}`);
  for (const t of TOPICS) {
    const got = n((d) => d.topic === t);
    if (got !== TOPIC_MATRIX[t][level]) errors.push(`${label}: topic ${t} ${got}, recipe says ${TOPIC_MATRIX[t][level]}`);
  }
  for (const k of ['smell', 'bug', 'clean'] as Kind[]) {
    const got = n((d) => d.kind === k); const [lo, hi] = KIND_RANGE[k];
    if (got < lo || got > hi) errors.push(`${label}: kind ${k} ${got}, recipe says ${lo}-${hi}`);
  }
  for (const l of ['short', 'medium', 'long'] as const) {
    const got = n((d) => d.length === l);
    if (got !== LENGTH_MIX[l]) errors.push(`${label}: length ${l} ${got}, recipe says ${LENGTH_MIX[l]}`);
  }
  if (n((d) => d.flags.has('T')) < 2) errors.push(`${label}: fewer than 2 traps`);
  if (lang === 'python' && ![7, 8].includes(n((d) => d.flags.has('U')))) errors.push(`${label}: ${n((d) => d.flags.has('U'))} untyped, need 7 or 8`);
  if (lang === 'node' && n((d) => d.flags.has('J')) !== 10) errors.push(`${label}: ${n((d) => d.flags.has('J'))} js, need 10`);
  if (lang === 'react' && n((d) => d.flags.has('L')) !== 1) errors.push(`${label}: ${n((d) => d.flags.has('L'))} legacy, need 1`);
  if (level === 'senior' && (n((d) => d.flags.has('O')) < 2 || n((d) => d.flags.has('O')) > 4)) errors.push(`${label}: ${n((d) => d.flags.has('O'))} open-ended, need 2-4`);
  for (const d of new Set(block.map((x) => x.domain))) {
    if (n((x) => x.domain === d) > 3) errors.push(`${label}: domain ${d} used ${n((x) => x.domain === d)} times (max 3 per block)`);
  }
}

// ---- deterministic interleave ---------------------------------------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
function maxRun(xs: Mix[], key: (x: Mix) => string, only?: string): number {
  let best = 0; let run = 0; let prev = '';
  for (const x of xs) {
    const k = key(x);
    run = k === prev ? run + 1 : 1;
    prev = k;
    if (!only || k === only) best = Math.max(best, run);
  }
  return best;
}
/**
 * Kinds, topics and lengths interleaved: no run of 3 same kind or length, no two adjacent slots
 * of the same topic (refactoring: max 2). `tail` is the end of the previous block, so the rule
 * also holds across the joint.
 */
function wellMixed(block: Mix[], tail: Mix[]): boolean {
  const xs = [...tail, ...block];
  if (maxRun(xs, (x) => x.kind) > 2) return false;
  if (maxRun(xs, (x) => x.length) > 2) return false;
  if (maxRun(xs, (x) => x.topic, 'refactoring') > 2) return false;
  for (let i = 1; i < xs.length; i++) {
    if (xs[i]!.topic === xs[i - 1]!.topic && xs[i]!.topic !== 'refactoring') return false;
  }
  const head = block.slice(0, 5);
  return new Set(head.map((x) => x.kind)).size === 3 && new Set(head.map((x) => x.length)).size >= 2;
}
function interleave(block: Draft[], seed: number, tail: Mix[], label: string): Draft[] {
  for (let attempt = 0; attempt < 400000; attempt++) {
    const order = shuffle(block, rng(seed * 1000003 + attempt));
    if (wellMixed(order, tail)) return order;
  }
  errors.push(`${label}: no well-mixed order found`);
  return block;
}
function assignQuestions(block: Draft[], seed: number): void {
  const forced = (d: Draft) => d.flags.has('Q') || d.flags.has('T');
  for (const d of block) d.questions = forced(d);
  const cap: Record<Kind, number> = { smell: 6, bug: 6, clean: 5 };
  const count = (k: Kind) => block.filter((d) => d.kind === k && d.questions).length;
  const total = () => block.filter((d) => d.questions).length;
  for (const d of shuffle(block.filter((x) => !x.questions && !x.flags.has('N')), rng(7919 * (seed + 1)))) {
    if (total() >= QUESTIONS_PER_CELL) break;
    if (count(d.kind) < cap[d.kind]) d.questions = true;
  }
}

// ---- YAML -------------------------------------------------------------------------------------------

function flow(xs: string[]): string {
  return `[${xs.map((x) => (/^[A-Za-z0-9][A-Za-z0-9 .\-]*$/.test(x) ? x : JSON.stringify(x))).join(', ')}]`;
}
function briefScalar(s: string): string {
  const risky = /: |:$| #|^[-?!&*|>%@`'"\[\]{}]|^(true|false|null|yes|no|~)$/i.test(s);
  return risky ? JSON.stringify(s) : s;
}
function emit(d: Draft, id: string): string[] {
  const out = [`- id: ${id}`, `  lang: ${d.lang}`, `  level: ${d.level}`, `  topic: ${d.topic}`, `  kind: ${d.kind}`, `  primary: ${flow(d.primary)}`];
  if (d.kind === 'smell') out.push(`  refactorings: ${flow(d.refactorings)}`);
  out.push(`  domain: ${d.domain}`, `  length: ${d.length}`, `  questions: ${d.questions ? 'true' : 'false'}`);
  if (d.kind === 'clean') out.push(`  trap: ${d.flags.has('T')}`);
  if (d.lang === 'python') out.push(`  typed: ${!d.flags.has('U')}`);
  if (d.lang === 'node') out.push(`  flavor: ${d.flags.has('J') ? 'js' : 'ts'}`);
  if (d.level === 'senior') out.push(`  open_ended: ${d.flags.has('O')}`);
  if (d.lang === 'react') out.push(`  legacy_class: ${d.flags.has('L')}`);
  out.push(`  brief: ${briefScalar(d.brief)}`, '');
  return out;
}

// ---- base: verbatim text per slot ---------------------------------------------------------------------

const baseText = readFileSync(join(ROOT, 'plan', 'src', 'base-300.yaml'), 'utf8').replace(/\r\n/g, '\n');
const baseChunks = new Map<string, string[]>(); // cell -> verbatim slot texts in id order
for (const chunk of baseText.split(/^(?=- id: )/m).slice(1)) {
  const text = chunk.replace(/\n# =+\n# .*\n# =+\n+$/, '\n').replace(/\n+$/, '\n');
  const id = /^- id: (\S+)/.exec(text)![1]!;
  const cell = id.replace(/-\d{3}$/, '');
  baseChunks.set(cell, [...(baseChunks.get(cell) ?? []), text]);
}
const baseSlots = parseYaml(baseText) as (Mix & { id: string })[];

const out: string[] = [
  '# Code Reading Gym slot plan: 800 slots = 4 languages x (75 junior + 75 mid + 50 senior). See docs/amendments.md A1.',
  '# Single source of truth for what each snippet is. Checked by `npm run plan:check`.',
  '# Writers never change this file; an unworkable brief is reported in the slot\'s NOTES.md.',
  '# Slots 001-025 of every cell are the first plan, unchanged (frozen copy: plan/src/base-300.yaml).',
  '#',
  '# Fields that apply to every slot: id, lang, level, topic, kind, primary, domain, length, questions, brief.',
  '# Conditional fields: refactorings (smell kind), trap (clean kind), typed (python),',
  '# flavor (node: ts | js), open_ended (senior), legacy_class (react).',
  '# primary holds canonical smell names (smell), one bug class (bug), or what the code exemplifies (clean).',
  '',
];

let cellIndex = 0;
let total = 0;
for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    cellIndex++;
    const cell = `${ID_PREFIX[lang]}-${level}`;
    const size = BLOCK * LEVEL_SCALE[level];
    const base = baseChunks.get(cell) ?? [];
    if (base.length !== BLOCK) errors.push(`${cell}: base has ${base.length} slots, expected ${BLOCK}`);
    const blocks = parseBlocks(lang, level);
    if (blocks.length !== LEVEL_SCALE[level] - 1) errors.push(`${cell}: ${blocks.length} extension block(s), need ${LEVEL_SCALE[level] - 1}`);

    out.push(`# ${'='.repeat(92)}`, `# ${lang} / ${level}  (${cell}-001 .. ${String(size).padStart(3, '0')})`, `# ${'='.repeat(92)}`, '');
    for (const text of base) { out.push(text); total++; }

    let tail: Mix[] = baseSlots.filter((s) => s.id.startsWith(`${cell}-`)).slice(-2);
    blocks.forEach((block, b) => {
      const first = BLOCK * (b + 1) + 1;
      const label = `${cell} block ${String(first).padStart(3, '0')}-${String(first + BLOCK - 1).padStart(3, '0')}`;
      checkRecipe(block, label, level, lang);
      const seed = cellIndex * 100 + b + 1;
      const ordered = interleave(block, seed, tail, label);
      assignQuestions(ordered, seed);
      ordered.forEach((d, i) => { out.push(...emit(d, `${cell}-${String(first + i).padStart(3, '0')}`)); total++; });
      tail = ordered.slice(-2);
    });
  }
}

if (errors.length) {
  console.error(`plan:build failed with ${errors.length} error(s); plan/slots.yaml was NOT written:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
writeFileSync(join(ROOT, 'plan', 'slots.yaml'), out.join('\n'), 'utf8');
console.log(`plan/slots.yaml written: ${total} slots in ${cellIndex} cells`);
