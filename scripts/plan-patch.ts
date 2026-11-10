// Applies a patch file to plan/slots.yaml and rewrites the plan in its canonical layout.
//
//   tsx scripts/plan-patch.ts plan/patches/<name>.yaml     apply overrides, then rewrite
//   tsx scripts/plan-patch.ts                              rewrite only (normalises layout)
//   tsx scripts/plan-patch.ts --list [id-prefix] [--brief] one compact line per slot, no write
//
// A patch is a YAML map from slot id to the fields to override, e.g.
//   py-mid-047: { length: medium, brief: "..." }
// Only existing ids can be patched; ids, lang and level never change. Field order, cell
// headers and conditional fields are normalised on every write, so plan/slots.yaml stays
// readable. Run `npm run plan:check` afterwards.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { ID_PREFIX, LANGS, cellSize } from './lib/catalog.ts';
import { LEVEL_LIST } from './plan-catalog.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'plan', 'slots.yaml');
type Slot = Record<string, unknown> & { id: string; lang: string; level: string; kind: string; primary: string[]; brief: string };

const slots = parseYaml(readFileSync(FILE, 'utf8')) as Slot[];
const byId = new Map(slots.map((s) => [s.id, s]));
const args = process.argv.slice(2);

if (args[0] === '--list') {
  const prefix = args.slice(1).find((a) => !a.startsWith('--'));
  for (const s of slots) {
    if (prefix && !s.id.startsWith(prefix)) continue;
    const flags = [s.trap ? 'T' : '', s.typed === false ? 'U' : '', s.flavor === 'js' ? 'J' : '', s.open_ended ? 'O' : '', s.legacy_class ? 'L' : '', s.questions ? 'q' : ''].join('');
    console.log(`${s.id} ${String(s.topic).slice(0, 4)} ${s.kind[0]} ${String(s.length)[0]} ${String(s.domain).slice(0, 6)} ${flags || '-'} [${s.primary.join('; ')}]${args.includes('--brief') ? ` :: ${s.brief}` : ''}`);
  }
  process.exit(0);
}

const ALLOWED = new Set(['topic', 'kind', 'primary', 'refactorings', 'domain', 'length', 'questions', 'trap', 'typed', 'flavor', 'open_ended', 'legacy_class', 'brief']);
let changed = 0;
if (args[0]) {
  const patch = parseYaml(readFileSync(resolve(args[0]), 'utf8')) as Record<string, Record<string, unknown>>;
  const errors: string[] = [];
  for (const [id, fields] of Object.entries(patch)) {
    const slot = byId.get(id);
    if (!slot) { errors.push(`${id}: no such slot`); continue; }
    for (const [k, v] of Object.entries(fields)) {
      if (!ALLOWED.has(k)) { errors.push(`${id}: field \`${k}\` cannot be patched`); continue; }
      slot[k] = v;
    }
    changed++;
  }
  if (errors.length) {
    console.error(`plan:patch failed, nothing written:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    process.exit(1);
  }
}

function flow(xs: string[]): string {
  return `[${xs.map((x) => (/^[A-Za-z0-9][A-Za-z0-9 .\-]*$/.test(x) ? x : JSON.stringify(x))).join(', ')}]`;
}
function briefScalar(s: string): string {
  const risky = /: |:$| #|^[-?!&*|>%@`'"\[\]{}]|^(true|false|null|yes|no|~)$/i.test(s);
  return risky ? JSON.stringify(s) : s;
}
function emit(s: Slot): string[] {
  const out = [`- id: ${s.id}`, `  lang: ${s.lang}`, `  level: ${s.level}`, `  topic: ${s.topic}`, `  kind: ${s.kind}`, `  primary: ${flow(s.primary)}`];
  if (s.kind === 'smell') out.push(`  refactorings: ${flow((s.refactorings as string[] | undefined) ?? [])}`);
  out.push(`  domain: ${s.domain}`, `  length: ${s.length}`, `  questions: ${s.questions === true}`);
  if (s.kind === 'clean') out.push(`  trap: ${s.trap === true}`);
  if (s.lang === 'python') out.push(`  typed: ${s.typed !== false}`);
  if (s.lang === 'node') out.push(`  flavor: ${s.flavor === 'js' ? 'js' : 'ts'}`);
  if (s.level === 'senior') out.push(`  open_ended: ${s.open_ended === true}`);
  if (s.lang === 'react') out.push(`  legacy_class: ${s.legacy_class === true}`);
  out.push(`  brief: ${briefScalar(String(s.brief).trim())}`, '');
  return out;
}

const out: string[] = [
  '# Code Reading Gym slot plan: 800 slots = 4 languages x (75 junior + 75 mid + 50 senior). See docs/amendments.md A1.',
  '# Single source of truth for what each snippet is. Checked by `npm run plan:check`.',
  '# Writers never change this file; an unworkable brief is reported in the slot\'s NOTES.md.',
  '# The four gold slots (plan/gold.yaml) are frozen because their snippets exist.',
  '# To change slots, edit this file or apply a patch with scripts/plan-patch.ts (see plan/patches/).',
  '#',
  '# Fields that apply to every slot: id, lang, level, topic, kind, primary, domain, length, questions, brief.',
  '# Conditional fields: refactorings (smell kind), trap (clean kind), typed (python),',
  '# flavor (node: ts | js), open_ended (senior), legacy_class (react).',
  '# primary holds canonical smell names (smell), one bug class (bug), or what the code exemplifies (clean).',
  '',
];
for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    const cell = `${ID_PREFIX[lang]}-${level}`;
    const mine = slots.filter((s) => s.id.startsWith(`${cell}-`)).sort((a, b) => a.id.localeCompare(b.id));
    out.push(`# ${'='.repeat(92)}`, `# ${lang} / ${level}  (${cell}-001 .. ${String(cellSize(level)).padStart(3, '0')})`, `# ${'='.repeat(92)}`, '');
    for (const s of mine) out.push(...emit(s));
  }
}
writeFileSync(FILE, out.join('\n'), 'utf8');
console.log(`plan/slots.yaml rewritten: ${slots.length} slots${args[0] ? `, ${changed} patched` : ''}`);
