// Checks plan/slots.yaml against the curriculum recipe (docs/spec.md as scaled by docs/amendments.md
// A1 to 75 / 75 / 50 slots per language, and restructured by A9) and the spread rules, then prints a
// compact coverage report. Every 25-id window of a cell (001-025, 026-050, 051-075) stays close to its
// cell's mix (lengths and questions exactly, kinds and topics within WINDOW_TOLERANCE), so the mix is
// the same throughout a cell. A9 adds clean_style, format, path, wave, variant_of and mechanism.
// Only the gold slots (plan/gold.yaml) are frozen. Exits 1 with a precise list of violations.
//   npm run plan:check            full report
//   npm run plan:check -- --quiet violations and totals only
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  CELL_SIZE, GENERAL_SMELLS, ID_PREFIX, KINDS, LANGS, LENGTH_MIX, LENGTHS, LEVEL_SCALE, MAX_DOMAIN_PER_CELL,
  NODE_SMELLS, PYTHON_SMELLS, REACT_SMELLS, REFACTORINGS, SCALED_MAX_BUG_CLASS_PER_LANG,
  SCALED_MAX_PRIMARY_SMELL_PER_LANG, SCALED_TOTAL_SNIPPETS, SMELLS_BY_LANG,
  TOPICS, TYPESCRIPT_SMELLS, cellSize, normName, scaledLengthCount,
  scaledMaxDomainPerCell, scaledQuestionsCount,
} from './lib/catalog.ts';
import {
  BRIEF_OVERLAP_MAX, BRIEF_WORDS, BUG_CLASSES, CATALOG_COVERAGE, CELL_TOPIC_TOLERANCE, CLEAN_STYLES, CORE_KIND_TOLERANCE,
  CORE_PER_CELL, CORE_TOLERANCE, CROSS_LANG_OVERLAP_MAX, DIFF_BRIEF, DIFF_PER_CELL, FORMATS, GOLD_FILE, LEVEL_LIST,
  MAX_MECHANISM_PER_LANG, MAX_VARIANTS_PER_CORE, MECHANISM_PATTERNS, MIN_CORE_PER_PATH, MIN_CORE_TRAPS_PER_CELL,
  MIN_DOMAIN_USES_OVERALL, MIN_LONG_BUGS, MIN_NITS_PER_CELL, MIN_NON_SMELL_MULTI_FILE_PER_LANG, MIN_PATH_SLOTS,
  MIN_ROOMY_TRAPS, MIN_SHORT_PLAIN_CLEANS, MIN_TRAPS_PER_CELL, MIN_VARIANT_PAIRS, MULTI_FILE_SMELLS, NITS_RANGE,
  NODE_FLAVOR_MIX, OPEN_ENDED_RANGE, PATHS, PLAN_DOMAINS, PLAN_KIND_RANGE, PLAN_TOPIC_TOTALS, PYTHON_TYPED_RANGE,
  QUESTIONS_PER_CELL, SMELL_EXEMPT, SMELL_SHARE_HARD, SMELL_SHARE_TARGET, TOPIC_KINDS, WAVES, WINDOW_TOLERANCE,
  type CleanStyle, type Format, type SkillPath,
} from './plan-catalog.ts';
import type { Kind, Lang, Level, Topic } from '../src/types.ts';

const ROOT = resolve(process.env.CRG_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const FILE = join(ROOT, 'plan', 'slots.yaml');
const GOLD_PATH = join(ROOT, GOLD_FILE);
const QUIET = process.argv.includes('--quiet');

interface Slot {
  id: string; lang: Lang; level: Level; topic: Topic; kind: Kind;
  primary: string[]; refactorings?: string[]; domain: string;
  length: 'short' | 'medium' | 'long'; questions: boolean; brief: string;
  trap?: boolean; typed?: boolean; flavor?: 'ts' | 'js'; open_ended?: boolean; legacy_class?: boolean;
  // A9 overlay fields
  clean_style?: CleanStyle; format?: Format; path?: SkillPath; wave?: 'core' | 'later'; variant_of?: string; mechanism?: string;
}

const violations: string[] = [];
const warnings: string[] = [];
const bad = (where: string, msg: string) => violations.push(`${where}: ${msg}`);

if (!existsSync(FILE)) {
  console.error(`plan:check: ${FILE} not found`);
  process.exit(1);
}
let rawList: unknown;
try {
  const doc = parseYaml(readFileSync(FILE, 'utf8')) as unknown;
  rawList = Array.isArray(doc) ? doc : (doc as { slots?: unknown } | null)?.slots;
} catch (e) {
  console.error(`plan:check: cannot parse plan/slots.yaml: ${(e as Error).message}`);
  process.exit(1);
}
if (!Array.isArray(rawList)) {
  console.error('plan:check: plan/slots.yaml must be a list of slots');
  process.exit(1);
}

const goldList: Slot[] = existsSync(GOLD_PATH) ? ((parseYaml(readFileSync(GOLD_PATH, 'utf8')) as Slot[] | null) ?? []) : [];
const GOLD_IDS = new Set(goldList.map((g) => g.id));
/** A9 defaults: a missing wave is core only on gold; a missing format is a single file; clean_style follows trap on gold. */
const waveOf = (s: Slot) => s.wave ?? (GOLD_IDS.has(s.id) ? 'core' : undefined);
const formatOf = (s: Slot): Format => s.format ?? 'file';
const styleOf = (s: Slot): CleanStyle | undefined => (s.kind !== 'clean' ? undefined : s.clean_style ?? (GOLD_IDS.has(s.id) ? (s.trap ? 'trap' : 'showcase') : undefined));

// ---- 1. per-slot field validity -------------------------------------------------------------------

const KNOWN_FIELDS = new Set([
  'id', 'lang', 'level', 'topic', 'kind', 'primary', 'refactorings', 'domain', 'length', 'questions',
  'trap', 'typed', 'flavor', 'open_ended', 'legacy_class', 'brief',
  'clean_style', 'format', 'path', 'wave', 'variant_of', 'mechanism',
]);
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim() !== '');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

const slots: Slot[] = [];
const seenIds = new Set<string>();
rawList.forEach((raw, index) => {
  const r = (raw ?? {}) as Record<string, unknown>;
  const where = typeof r.id === 'string' ? r.id : `slot #${index + 1}`;
  let ok = true;
  const fail = (msg: string) => { bad(where, msg); ok = false; };

  for (const key of Object.keys(r)) if (!KNOWN_FIELDS.has(key)) fail(`unknown field \`${key}\``);
  if (typeof r.id !== 'string') fail('missing id');
  if (!LANGS.includes(r.lang as Lang)) fail(`lang \`${String(r.lang)}\` is not one of ${LANGS.join(' | ')}`);
  if (!LEVEL_LIST.includes(r.level as Level)) fail(`level \`${String(r.level)}\` is not one of ${LEVEL_LIST.join(' | ')}`);
  if (!TOPICS.includes(r.topic as Topic)) fail(`topic \`${String(r.topic)}\` is not valid`);
  if (!KINDS.includes(r.kind as Kind)) fail(`kind \`${String(r.kind)}\` is not valid`);
  if (!LENGTHS.includes(r.length as Slot['length'])) fail(`length \`${String(r.length)}\` is not short | medium | long`);
  if (typeof r.questions !== 'boolean') fail('questions must be true or false');
  if (!(PLAN_DOMAINS as readonly string[]).includes(r.domain as string)) fail(`domain \`${String(r.domain)}\` is not in the domain pool`);
  if (!isStrList(r.primary) || r.primary.length === 0) fail('primary must be a non-empty list of strings');
  if (typeof r.brief !== 'string' || !r.brief.trim()) fail('brief is missing');
  if (!ok) return;
  const s = r as unknown as Slot;

  // id shape and consistency
  const m = /^(py|ts|react|node)-(junior|mid|senior)-(\d{3})$/.exec(s.id);
  if (!m) bad(where, 'id is not <prefix>-<level>-NNN');
  else {
    if (m[1] !== ID_PREFIX[s.lang]) bad(where, `id prefix \`${m[1]}\` does not match lang \`${s.lang}\` (expected \`${ID_PREFIX[s.lang]}\`)`);
    if (m[2] !== s.level) bad(where, `id level \`${m[2]}\` does not match level \`${s.level}\``);
    const n = Number(m[3]);
    if (n < 1 || n > cellSize(s.level)) bad(where, `id number ${m[3]} is outside 001-${String(cellSize(s.level)).padStart(3, '0')} for ${s.level}`);
  }
  if (seenIds.has(s.id)) bad(where, 'duplicate id');
  seenIds.add(s.id);

  // topic x kind
  if (!TOPIC_KINDS[s.topic].includes(s.kind)) {
    bad(where, `kind \`${s.kind}\` is not allowed for topic \`${s.topic}\` (allowed: ${TOPIC_KINDS[s.topic].join(', ')})`);
  }

  // primary / refactorings by kind
  if (s.kind === 'smell') {
    if (s.primary.length > 2) bad(where, `smell slots name 1-2 primary smells, got ${s.primary.length}`);
    const allowed = SMELLS_BY_LANG[s.lang];
    for (const p of s.primary) {
      if (!allowed.includes(p)) {
        const near = allowed.find((a) => normName(a) === normName(p));
        bad(where, near ? `primary smell \`${p}\` must use the canonical spelling \`${near}\`` : `primary smell \`${p}\` is not in the ${s.lang} smell catalog`);
      }
    }
    if (new Set(s.primary).size !== s.primary.length) bad(where, 'primary repeats a smell');
    if (!isStrList(s.refactorings) || s.refactorings.length < 1 || s.refactorings.length > 3) {
      bad(where, 'smell slots need 1-3 refactorings');
    } else {
      for (const rf of s.refactorings) if (!REFACTORINGS.includes(rf)) bad(where, `refactoring \`${rf}\` is not a canonical refactoring name`);
      if (new Set(s.refactorings).size !== s.refactorings.length) bad(where, 'refactorings repeats a name');
    }
  } else {
    if (s.refactorings !== undefined && !(Array.isArray(s.refactorings) && s.refactorings.length === 0)) {
      bad(where, `refactorings is only for smell slots (kind is ${s.kind})`);
    }
    if (s.primary.length !== 1) bad(where, `${s.kind} slots name exactly one primary, got ${s.primary.length}`);
    const p = s.primary[0]!;
    if (!KEBAB.test(p)) bad(where, `primary \`${p}\` must be kebab-case`);
    if (s.kind === 'bug') {
      const cls = BUG_CLASSES[p];
      if (!cls) bad(where, `bug class \`${p}\` is not in the bug catalog`);
      else if (!cls.topics.includes(s.topic)) bad(where, `bug class \`${p}\` belongs to ${cls.topics.join('/')}, not topic \`${s.topic}\``);
    }
  }

  // conditional flags
  const boolIf = (field: 'trap' | 'typed' | 'open_ended' | 'legacy_class', applies: boolean, when: string) => {
    const v = s[field];
    if (applies) {
      if (typeof v !== 'boolean') bad(where, `${field} must be true or false (${when})`);
    } else if (v !== undefined && v !== false) {
      bad(where, `${field} only applies to ${when}`);
    }
  };
  boolIf('trap', s.kind === 'clean', 'clean slots');
  boolIf('typed', s.lang === 'python', 'python slots');
  boolIf('open_ended', s.level === 'senior', 'senior slots');
  boolIf('legacy_class', s.lang === 'react', 'react slots');
  if (s.lang === 'node') {
    if (s.flavor !== 'ts' && s.flavor !== 'js') bad(where, 'flavor must be ts or js (node slots)');
  } else if (s.flavor !== undefined) bad(where, 'flavor only applies to node slots');
  if (s.trap && !s.questions) bad(where, 'a trap slot must have questions: true (it asks "Is there a bug here?")');

  // A9 fields. Gold slots stay exactly as plan/gold.yaml has them, so they may omit all of these.
  const isGold = GOLD_IDS.has(s.id);
  if (s.kind === 'clean') {
    if (s.clean_style === undefined) { if (!isGold) bad(where, `clean_style must be one of ${CLEAN_STYLES.join(' | ')} (clean slots)`); }
    else if (!(CLEAN_STYLES as readonly string[]).includes(s.clean_style)) bad(where, `clean_style \`${String(s.clean_style)}\` is not one of ${CLEAN_STYLES.join(' | ')}`);
    else if ((s.clean_style === 'trap') !== (s.trap === true)) bad(where, `trap: ${String(s.trap)} disagrees with clean_style: ${s.clean_style} (trap is true exactly for the trap style)`);
  } else if (s.clean_style !== undefined) bad(where, 'clean_style only applies to clean slots');
  if (s.format !== undefined && !(FORMATS as readonly string[]).includes(s.format)) bad(where, `format \`${String(s.format)}\` is not one of ${FORMATS.join(' | ')}`);
  if (s.format === 'file') bad(where, 'format: file is the default; omit it');
  if (s.format === 'diff' && !DIFF_BRIEF.test(s.brief)) bad(where, 'a diff slot\'s brief states the PR\'s intent and names it ("PR ...")');
  if (s.format !== 'diff' && DIFF_BRIEF.test(s.brief)) bad(where, 'brief describes a PR but format is not diff');
  if (s.kind === 'smell' && !s.legacy_class && s.primary.some((p) => MULTI_FILE_SMELLS.includes(p)) && s.format !== 'multi-file') {
    bad(where, `${s.primary.filter((p) => MULTI_FILE_SMELLS.includes(p)).join(', ')} is a cross-module smell: format must be multi-file`);
  }
  if (s.format === 'multi-file' && s.length === 'short') bad(where, 'a multi-file slot cannot be short (2-4 files)');
  if (s.path !== undefined && !(PATHS as readonly string[]).includes(s.path)) bad(where, `path \`${String(s.path)}\` is not one of ${PATHS.join(' | ')}`);
  if (s.path === 'react-ui' && s.lang !== 'react') bad(where, 'path react-ui is for react slots');
  if (s.wave === undefined) { if (!isGold) bad(where, `wave must be ${WAVES.join(' | ')}`); }
  else if (!(WAVES as readonly string[]).includes(s.wave)) bad(where, `wave \`${String(s.wave)}\` is not one of ${WAVES.join(' | ')}`);
  if (s.mechanism !== undefined && (typeof s.mechanism !== 'string' || !KEBAB.test(s.mechanism))) bad(where, 'mechanism must be a kebab-case slug');
  if (s.variant_of !== undefined && typeof s.variant_of !== 'string') bad(where, 'variant_of must be a slot id');
  if (s.legacy_class && s.topic !== 'refactoring') bad(where, 'the legacy class exercise must be a refactoring-topic slot');

  // brief
  const w = words(s.brief);
  if (w.length < BRIEF_WORDS[0] || w.length > BRIEF_WORDS[1]) bad(where, `brief has ${w.length} words (need ${BRIEF_WORDS[0]}-${BRIEF_WORDS[1]})`);
  const nameWords = new Set(s.primary.flatMap((p) => p.toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean));
  const own = w.map((x) => x.toLowerCase().replace(/[^a-z0-9]/g, '')).filter((x) => x.length > 2 && !nameWords.has(x));
  if (new Set(own).size < 6) bad(where, 'brief merely restates the primary name; describe the concrete scenario');

  slots.push(s);
});

// ---- 2. global and per-cell counts ------------------------------------------------------------------

const count = <T>(xs: T[], key: (x: T) => string): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
};
const cellOf = (lang: Lang, level: Level) => slots.filter((s) => s.lang === lang && s.level === level);

if (rawList.length !== SCALED_TOTAL_SNIPPETS) bad('plan', `expected ${SCALED_TOTAL_SNIPPETS} slots, found ${rawList.length}`);

const briefSeen = new Map<string, string>();
for (const s of slots) {
  const key = s.brief.trim().toLowerCase().replace(/\s+/g, ' ');
  const prev = briefSeen.get(key);
  if (prev) bad(s.id, `brief is identical to ${prev}`);
  else briefSeen.set(key, s.id);
}

const num = (s: Slot) => Number(s.id.slice(-3));
const pad3 = (n: number) => String(n).padStart(3, '0');

for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    const cell = cellOf(lang, level);
    const where = `${lang}/${level}`;
    const scale = LEVEL_SCALE[level];
    const size = cellSize(level);
    if (cell.length !== size) bad(where, `expected ${size} slots, found ${cell.length}`);

    const nums = new Set(cell.map(num));
    for (let n = 1; n <= size; n++) if (!nums.has(n)) bad(where, `no slot numbered ${pad3(n)}`);

    // Whole-cell totals (A1 scale, A9 recipe). Topics: within CELL_TOPIC_TOLERANCE of a quarter of the level total.
    const topics = count(cell, (s) => s.topic);
    for (const t of TOPICS) {
      const want = PLAN_TOPIC_TOTALS[level][t] / LANGS.length; const got = topics.get(t) ?? 0;
      if (Math.abs(got - want) > CELL_TOPIC_TOLERANCE[level]) bad(where, `topic ${t}: ${got} slots, recipe says ${want} +/- ${CELL_TOPIC_TOLERANCE[level]}`);
    }
    const kinds = count(cell, (s) => s.kind);
    for (const k of KINDS) {
      const [lo, hi] = [PLAN_KIND_RANGE[k][0] * scale, PLAN_KIND_RANGE[k][1] * scale]; const got = kinds.get(k) ?? 0;
      if (got < lo || got > hi) bad(where, `kind ${k}: ${got} slots, need ${lo}-${hi}`);
    }
    const traps = cell.filter((s) => s.kind === 'clean' && s.trap).length;
    if (traps < MIN_TRAPS_PER_CELL * scale) bad(where, `only ${traps} clean trap slot(s), need at least ${MIN_TRAPS_PER_CELL * scale}`);
    const nits = cell.filter((s) => styleOf(s) === 'nits').length;
    if (nits < MIN_NITS_PER_CELL) bad(where, `${nits} approve-with-nits slot(s), need at least ${MIN_NITS_PER_CELL}`);
    const diffs = cell.filter((s) => formatOf(s) === 'diff').length;
    if (diffs !== DIFF_PER_CELL) bad(where, `${diffs} diff slot(s), the PR-diff pilot has exactly ${DIFF_PER_CELL} per cell`);
    const lengths = count(cell, (s) => s.length);
    for (const l of LENGTHS) {
      const got = lengths.get(l) ?? 0;
      if (got !== scaledLengthCount(l, level)) bad(where, `length ${l}: ${got} slots, need exactly ${scaledLengthCount(l, level)}`);
    }
    const q = cell.filter((s) => s.questions).length;
    if (q !== scaledQuestionsCount(level)) bad(where, `${q} slots have questions, need exactly ${scaledQuestionsCount(level)}`);
    for (const [d, n] of count(cell, (s) => s.domain)) {
      if (n > scaledMaxDomainPerCell(level)) bad(where, `domain ${d} used ${n} times (max ${scaledMaxDomainPerCell(level)} per cell)`);
    }
    if (lang === 'python') {
      const typed = cell.filter((s) => s.typed).length;
      const [lo, hi] = [PYTHON_TYPED_RANGE[0] * scale, PYTHON_TYPED_RANGE[1] * scale];
      if (typed < lo || typed > hi) bad(where, `${typed} typed slots, need ${lo}-${hi}`);
    }
    if (lang === 'node') {
      const ts = cell.filter((s) => s.flavor === 'ts').length; const js = cell.filter((s) => s.flavor === 'js').length;
      if (ts !== NODE_FLAVOR_MIX.ts * scale || js !== NODE_FLAVOR_MIX.js * scale) bad(where, `flavor mix is ${ts} ts / ${js} js, need ${NODE_FLAVOR_MIX.ts * scale} / ${NODE_FLAVOR_MIX.js * scale}`);
    }
    if (lang === 'react') {
      const legacy = cell.filter((s) => s.legacy_class).length;
      if (legacy !== scale) bad(where, `${legacy} legacy_class slots, need exactly ${scale} (one per 25)`);
    }
    if (level === 'senior') {
      const open = cell.filter((s) => s.open_ended).length;
      const [lo, hi] = [OPEN_ENDED_RANGE[0] * scale, OPEN_ENDED_RANGE[1] * scale];
      if (open < lo || open > hi) bad(where, `${open} open_ended slots, need ${lo}-${hi}`);
    }

    // Same mix throughout: every 25-id window follows the base recipe for lengths, questions and flags, and
    // stays within WINDOW_TOLERANCE of the cell's average for each topic and kind (A9).
    for (let b = 0; b < scale; b++) {
      const lo = b * CELL_SIZE + 1; const hi = lo + CELL_SIZE - 1;
      const win = cell.filter((s) => num(s) >= lo && num(s) <= hi);
      const w = `${where} ${pad3(lo)}-${pad3(hi)}`;
      const n = (f: (s: Slot) => boolean) => win.filter(f).length;
      for (const t of TOPICS) {
        const got = n((s) => s.topic === t); const avg = (topics.get(t) ?? 0) / scale;
        if (Math.abs(got - avg) > WINDOW_TOLERANCE) bad(w, `topic ${t}: ${got} slots, the cell averages ${avg.toFixed(1)} per 25 (max deviation ${WINDOW_TOLERANCE})`);
      }
      for (const k of KINDS) {
        const got = n((s) => s.kind === k); const avg = (kinds.get(k) ?? 0) / scale;
        if (Math.abs(got - avg) > WINDOW_TOLERANCE) bad(w, `kind ${k}: ${got} slots, the cell averages ${avg.toFixed(1)} per 25 (max deviation ${WINDOW_TOLERANCE})`);
      }
      for (const l of LENGTHS) if (n((s) => s.length === l) !== LENGTH_MIX[l]) bad(w, `length ${l}: ${n((s) => s.length === l)} slots, recipe says ${LENGTH_MIX[l]}`);
      if (n((s) => s.questions) !== QUESTIONS_PER_CELL) bad(w, `${n((s) => s.questions)} slots have questions, recipe says ${QUESTIONS_PER_CELL}`);
      if (n((s) => !!s.trap) < MIN_TRAPS_PER_CELL) bad(w, `only ${n((s) => !!s.trap)} trap slot(s), recipe says at least ${MIN_TRAPS_PER_CELL}`);
      for (const [d, c] of count(win, (s) => s.domain)) if (c > MAX_DOMAIN_PER_CELL) bad(w, `domain ${d} used ${c} times (max ${MAX_DOMAIN_PER_CELL} per 25 slots)`);
      if (lang === 'python' && (n((s) => !!s.typed) < PYTHON_TYPED_RANGE[0] || n((s) => !!s.typed) > PYTHON_TYPED_RANGE[1])) bad(w, `${n((s) => !!s.typed)} typed slots, recipe says ${PYTHON_TYPED_RANGE.join(' or ')}`);
      if (lang === 'node' && n((s) => s.flavor === 'js') !== NODE_FLAVOR_MIX.js) bad(w, `${n((s) => s.flavor === 'js')} js slots, recipe says ${NODE_FLAVOR_MIX.js}`);
      if (lang === 'react') {
        const legacy = win.filter((s) => s.legacy_class);
        if (legacy.length !== 1) bad(w, `${legacy.length} legacy_class slots, recipe says exactly 1`);
      }
      if (level === 'senior' && (n((s) => !!s.open_ended) < OPEN_ENDED_RANGE[0] || n((s) => !!s.open_ended) > OPEN_ENDED_RANGE[1])) bad(w, `${n((s) => !!s.open_ended)} open_ended slots, recipe says ${OPEN_ENDED_RANGE.join('-')}`);
    }

    // Interleaving over the whole id range: id order must not reveal kind or length.
    const ordered = cell.slice().sort((a, b) => a.id.localeCompare(b.id));
    for (const field of ['kind', 'length'] as const) {
      let run = 1;
      for (let i = 1; i < ordered.length; i++) {
        run = ordered[i]![field] === ordered[i - 1]![field] ? run + 1 : 1;
        if (run === 4) bad(where, `ids ${ordered[i - 3]!.id.slice(-3)}-${ordered[i]!.id.slice(-3)} are four consecutive ${ordered[i]![field]} slots; interleave them`);
      }
    }
  }
}

// The gold slots are frozen: their snippets are already written (plan/gold.yaml).
if (existsSync(GOLD_PATH)) {
  const gold = parseYaml(readFileSync(GOLD_PATH, 'utf8')) as Slot[];
  const now = new Map(slots.map((s) => [s.id, s]));
  if (!Array.isArray(gold) || gold.length === 0) bad('plan', `${GOLD_FILE} lists no gold slots`);
  for (const g of gold ?? []) {
    const cur = now.get(g.id);
    if (!cur) { bad(g.id, 'gold slot is missing from plan/slots.yaml'); continue; }
    const keys = new Set([...Object.keys(g), ...Object.keys(cur)]);
    for (const key of keys) {
      const want = (g as unknown as Record<string, unknown>)[key]; const got = (cur as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(want) !== JSON.stringify(got)) bad(g.id, `gold slot is frozen: ${key} must be ${JSON.stringify(want)}, found ${JSON.stringify(got)}`);
    }
  }
} else {
  bad('plan', `${GOLD_FILE} not found; the gold slots cannot be verified`);
}

// Length must not predict kind (council review 1): enough long bugs, a roomy trap, short plain cleans.
for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    const cell = cellOf(lang, level);
    const where = `${lang}/${level}`;
    const longBugs = cell.filter((s) => s.kind === 'bug' && s.length === 'long').length;
    if (longBugs < MIN_LONG_BUGS[level]) bad(where, `${longBugs} long bug slot(s), need at least ${MIN_LONG_BUGS[level]} (a bug buried in a larger module)`);
    const roomyTraps = cell.filter((s) => s.trap && s.length !== 'short').length;
    if (roomyTraps < MIN_ROOMY_TRAPS) bad(where, `${roomyTraps} medium-or-long trap slot(s), need at least ${MIN_ROOMY_TRAPS}`);
    const shortCleans = cell.filter((s) => s.kind === 'clean' && !s.trap && s.length === 'short').length;
    if (shortCleans < MIN_SHORT_PLAIN_CLEANS) bad(where, `${shortCleans} short non-trap clean slot(s), need at least ${MIN_SHORT_PLAIN_CLEANS}`);
  }
}

// Near-duplicate briefs: two briefs in one language that share most of their content words.
const STOP = new Set((
  'the and for with that this from into its their each every one two three four five six also only still then than but not ' +
  'are was has have had does did can will when where which while whose who what how all any both own per via out off over ' +
  'under after before between through without within inside onto upon about same just more most less some such other another ' +
  'being been were they them there here because instead although though looks like'
).split(' '));
const contentWords = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
for (const lang of LANGS) {
  const mine = slots.filter((s) => s.lang === lang).map((s) => ({ id: s.id, words: contentWords(s.brief) }));
  for (let i = 0; i < mine.length; i++) {
    for (let j = i + 1; j < mine.length; j++) {
      const a = mine[i]!; const b = mine[j]!;
      const small = Math.min(a.words.size, b.words.size);
      if (small < 5) continue;
      let shared = 0;
      for (const w of a.words) if (b.words.has(w)) shared++;
      if (shared / small > BRIEF_OVERLAP_MAX) bad(a.id, `brief shares ${Math.round((100 * shared) / small)}% of its content words with ${b.id}; make the scenarios clearly different`);
    }
  }
}
// Across languages: the same domain and primary with heavily overlapping wording is the same exercise twice.
{
  const all = slots.map((s) => ({ s, words: contentWords(s.brief) }));
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!; const b = all[j]!;
      if (a.s.lang === b.s.lang || a.s.domain !== b.s.domain || a.s.primary[0] !== b.s.primary[0]) continue;
      const small = Math.min(a.words.size, b.words.size);
      if (small < 5) continue;
      let shared = 0;
      for (const w of a.words) if (b.words.has(w)) shared++;
      if (shared / small > CROSS_LANG_OVERLAP_MAX) bad(a.s.id, `same domain and primary as ${b.s.id} (${a.s.domain}, ${a.s.primary[0]}) and ${Math.round((100 * shared) / small)}% shared content words; change the scenario or mechanism of one`);
    }
  }
}

const smellTotal = slots.filter((s) => s.kind === 'smell').length;
{
  const share = smellTotal / SCALED_TOTAL_SNIPPETS; const pct = (x: number) => `${Math.round(100 * x)}%`;
  if (share < SMELL_SHARE_HARD[0] || share > SMELL_SHARE_HARD[1]) bad('plan', `${smellTotal} smell-kind slots overall (${(100 * share).toFixed(1)}%), need ${pct(SMELL_SHARE_HARD[0])}-${pct(SMELL_SHARE_HARD[1])}`);
  else if (share < SMELL_SHARE_TARGET[0] || share > SMELL_SHARE_TARGET[1]) warnings.push(`${smellTotal} smell-kind slots overall (${(100 * share).toFixed(1)}%); the target is ${pct(SMELL_SHARE_TARGET[0])}-${pct(SMELL_SHARE_TARGET[1])}`);
}
// Topic totals per level are exact (A9); cells vary within CELL_TOPIC_TOLERANCE.
for (const level of LEVEL_LIST) {
  for (const t of TOPICS) {
    const got = slots.filter((s) => s.level === level && s.topic === t).length;
    if (got !== PLAN_TOPIC_TOTALS[level][t]) bad('plan', `${level} topic ${t}: ${got} slots across languages, recipe says ${PLAN_TOPIC_TOTALS[level][t]}`);
  }
}

const domainTotals = count(slots, (s) => s.domain);
for (const d of PLAN_DOMAINS) {
  const n = domainTotals.get(d) ?? 0;
  if (n < MIN_DOMAIN_USES_OVERALL) bad('plan', `domain ${d} used ${n} times overall, need at least ${MIN_DOMAIN_USES_OVERALL}`);
}

// ---- 3. smells, refactorings, bug classes --------------------------------------------------------------

const LANG_SPECIFIC: Record<Lang, string[]> = {
  python: PYTHON_SMELLS, typescript: TYPESCRIPT_SMELLS, react: REACT_SMELLS, node: NODE_SMELLS,
};
const smellHist: Record<string, Map<string, number>> = {};
const bugHist: Record<string, Map<string, number>> = {};
for (const lang of LANGS) {
  const mine = slots.filter((s) => s.lang === lang);
  const smells = count(mine.filter((s) => s.kind === 'smell').flatMap((s) => s.primary), (p) => p);
  smellHist[lang] = smells;
  for (const [name, n] of smells) {
    if (n > SCALED_MAX_PRIMARY_SMELL_PER_LANG) bad(lang, `smell \`${name}\` is primary ${n} times (max ${SCALED_MAX_PRIMARY_SMELL_PER_LANG} per language)`);
  }
  for (const g of GENERAL_SMELLS) {
    if (!smells.has(g) && !SMELL_EXEMPT[lang].includes(g)) bad(lang, `general smell \`${g}\` is never primary`);
  }
  for (const sp of LANG_SPECIFIC[lang]) if (!smells.has(sp)) bad(lang, `${lang}-specific smell \`${sp}\` is never primary`);

  const bugs = count(mine.filter((s) => s.kind === 'bug'), (s) => s.primary[0]!);
  bugHist[lang] = bugs;
  for (const [name, n] of bugs) {
    if (n > SCALED_MAX_BUG_CLASS_PER_LANG) bad(lang, `bug class \`${name}\` appears ${n} times (max ${SCALED_MAX_BUG_CLASS_PER_LANG} per language)`);
  }

  // scenario spread
  const byLevel = new Map<string, string>();
  const byPair = new Map<string, string[]>();
  for (const s of mine) {
    const p0 = s.primary[0]!;
    const k3 = `${s.domain} | ${p0} | ${s.level}`;
    const prev = byLevel.get(k3);
    if (prev) bad(s.id, `shares domain, primary and level with ${prev} (${s.domain}, ${p0})`);
    else byLevel.set(k3, s.id);
    const k2 = `${s.domain} | ${p0}`;
    byPair.set(k2, [...(byPair.get(k2) ?? []), s.id]);
  }
  for (const [k2, ids] of byPair) if (ids.length > 2) bad(lang, `(${k2}) is used by ${ids.length} slots: ${ids.join(', ')} (max 2)`);
}

const refactoringTotals = count(slots.flatMap((s) => (s.kind === 'smell' ? s.refactorings ?? [] : [])), (r) => r);
for (const r of REFACTORINGS) {
  const n = refactoringTotals.get(r) ?? 0;
  if (n < 2) bad('plan', `refactoring \`${r}\` appears ${n} time(s) overall, need at least 2`);
}

const bugTotals = count(slots.filter((s) => s.kind === 'bug'), (s) => s.primary[0]!);
for (const c of CATALOG_COVERAGE) {
  const byBug = c.classes.some((cls) => (bugTotals.get(cls) ?? 0) > 0);
  const bySmell = c.smellTopic ? slots.some((s) => s.kind === 'smell' && s.topic === c.smellTopic) : false;
  if (!byBug && !bySmell) bad('plan', `catalog item \`${c.item}\` is not covered by any slot`);
}

// ---- 4. A9 overlays: clean styles, formats, paths, waves, variants, mechanisms ---------------------------

const nitsTotal = slots.filter((s) => styleOf(s) === 'nits').length;
if (nitsTotal < NITS_RANGE[0] || nitsTotal > NITS_RANGE[1]) bad('plan', `${nitsTotal} approve-with-nits slots, need ${NITS_RANGE.join('-')}`);
{
  const nitsLengths = new Set(slots.filter((s) => styleOf(s) === 'nits').map((s) => s.length));
  if (nitsTotal && nitsLengths.size < 2) bad('plan', 'approve-with-nits slots all share one length bucket; length would predict the style');
}
for (const lang of LANGS) {
  const mf = slots.filter((s) => s.lang === lang && formatOf(s) === 'multi-file' && s.kind !== 'smell').length;
  if (mf < MIN_NON_SMELL_MULTI_FILE_PER_LANG) bad(lang, `${mf} multi-file bug or clean slot(s), need at least ${MIN_NON_SMELL_MULTI_FILE_PER_LANG} so format does not predict kind`);
}
{
  const diffKinds = new Set(slots.filter((s) => formatOf(s) === 'diff').map((s) => s.kind));
  if (diffKinds.size < KINDS.length) bad('plan', `the diff pilot covers only ${[...diffKinds].join(', ')}; it needs every kind`);
}

const pathTotals = count(slots.filter((s) => s.path), (s) => s.path!);
const corePathTotals = count(slots.filter((s) => s.path && waveOf(s) === 'core'), (s) => s.path!);
for (const p of PATHS) {
  const n = pathTotals.get(p) ?? 0;
  if (n < MIN_PATH_SLOTS) bad('plan', `path ${p} has ${n} slots, need at least ${MIN_PATH_SLOTS}`);
  const c = corePathTotals.get(p) ?? 0;
  if (c < MIN_CORE_PER_PATH) bad('plan', `path ${p} has ${c} core slots, need at least ${MIN_CORE_PER_PATH}`);
  for (const level of LEVEL_LIST) {
    const atLevel = slots.filter((s) => s.path === p && s.level === level);
    if (atLevel.length && !atLevel.some((s) => waveOf(s) === 'core')) bad('plan', `path ${p} has ${level} slots but none in the core wave`);
  }
}

const coreTotal = slots.filter((s) => waveOf(s) === 'core').length;
for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    const cell = cellOf(lang, level); const core = cell.filter((s) => waveOf(s) === 'core'); const where = `${lang}/${level}`;
    const want = CORE_PER_CELL[level];
    if (Math.abs(core.length - want) > CORE_TOLERANCE) bad(where, `${core.length} core slots, need ${want} +/- ${CORE_TOLERANCE}`);
    for (const k of KINDS) {
      const got = core.filter((s) => s.kind === k).length; const share = (cell.filter((s) => s.kind === k).length * core.length) / cell.length;
      if (Math.abs(got - share) > CORE_KIND_TOLERANCE) bad(where, `core has ${got} ${k} slots, its share of the cell is ${share.toFixed(1)} (max deviation ${CORE_KIND_TOLERANCE})`);
    }
    const coreTraps = core.filter((s) => s.trap).length;
    if (coreTraps < MIN_CORE_TRAPS_PER_CELL) bad(where, `core has ${coreTraps} trap(s), need at least ${MIN_CORE_TRAPS_PER_CELL}`);
    for (const s of cell) if (formatOf(s) === 'diff' && waveOf(s) !== 'core') bad(s.id, 'the diff pilot slots are core (they are built first)');
  }
}

const byIdAll = new Map(slots.map((s) => [s.id, s]));
const variantCount = new Map<string, number>();
let variantPairs = 0;
for (const s of slots) {
  if (s.variant_of === undefined) continue;
  const c = byIdAll.get(s.variant_of);
  if (waveOf(s) !== 'later') { bad(s.id, 'variant_of is only for later-wave slots'); continue; }
  if (!c) { bad(s.id, `variant_of \`${s.variant_of}\` is not a slot`); continue; }
  if (waveOf(c) !== 'core') bad(s.id, `variant_of ${c.id} is not a core slot`);
  if (c.kind !== s.kind) bad(s.id, `variant_of ${c.id} is a ${c.kind} slot; a sibling keeps the kind (${s.kind})`);
  const sameConcept = c.primary.some((p) => s.primary.includes(p)) || (!!s.mechanism && s.mechanism === c.mechanism);
  if (!sameConcept) bad(s.id, `variant_of ${c.id} shares no primary or mechanism; a sibling re-tests the same concept`);
  if (c.lang === s.lang && c.domain === s.domain) bad(s.id, `variant_of ${c.id} has the same language and domain; change one`);
  variantCount.set(c.id, (variantCount.get(c.id) ?? 0) + 1);
  variantPairs++;
}
for (const [id, n] of variantCount) if (n > MAX_VARIANTS_PER_CORE) bad(id, `${n} later slots are variant_of this core slot (max ${MAX_VARIANTS_PER_CORE})`);
if (variantPairs < MIN_VARIANT_PAIRS) bad('plan', `${variantPairs} variant_of pairs, need at least ${MIN_VARIANT_PAIRS}`);

// Template cap: a declared mechanism, or a known template the brief matches, at most MAX_MECHANISM_PER_LANG per language.
const mechanismOf = (s: Slot): string | undefined =>
  s.mechanism ?? MECHANISM_PATTERNS.find((m) => (!m.kinds || m.kinds.includes(s.kind)) && m.pattern.test(s.brief))?.mechanism;
for (const lang of LANGS) {
  const groups = new Map<string, string[]>();
  for (const s of slots.filter((x) => x.lang === lang)) {
    const m = mechanismOf(s); if (!m) continue;
    groups.set(m, [...(groups.get(m) ?? []), s.id]);
  }
  for (const [m, ids] of groups) if (ids.length > MAX_MECHANISM_PER_LANG) bad(lang, `mechanism ${m} is used by ${ids.length} slots: ${ids.join(', ')} (max ${MAX_MECHANISM_PER_LANG})`);
}

// ---- 5. report ------------------------------------------------------------------------------------------

const TOPIC_SHORT: Record<Topic, string> = {
  refactoring: 'ref', logic: 'log', errors: 'err', 'api-naming': 'api', security: 'sec',
  performance: 'perf', testing: 'test', fundamentals: 'fund',
};
const pad = (s: string | number, n: number) => String(s).padEnd(n);
const lines: string[] = [];
lines.push(`plan/slots.yaml: ${slots.length} slots`);
lines.push('');
lines.push(`${pad('cell', 18)}${pad('topics ' + TOPICS.map((t) => TOPIC_SHORT[t]).join('/'), 44)}${pad('smell/bug/clean(trap)', 23)}${pad('S/M/L', 9)}${pad('Q', 4)}extra`);
for (const lang of LANGS) {
  for (const level of LEVEL_LIST) {
    const cell = cellOf(lang, level);
    const n = (f: (s: Slot) => boolean) => cell.filter(f).length;
    const extra: string[] = [];
    if (lang === 'python') extra.push(`typed ${n((s) => !!s.typed)}`);
    if (lang === 'node') extra.push(`ts ${n((s) => s.flavor === 'ts')}/js ${n((s) => s.flavor === 'js')}`);
    if (lang === 'react') extra.push(`legacy ${cell.filter((s) => s.legacy_class).map((s) => s.id.slice(-3)).join(',') || '-'}`);
    if (level === 'senior') extra.push(`open ${n((s) => !!s.open_ended)}`);
    extra.push(`max domain ${Math.max(0, ...count(cell, (s) => s.domain).values())}`);
    extra.push(`long b/s/c ${n((s) => s.length === 'long' && s.kind === 'bug')}/${n((s) => s.length === 'long' && s.kind === 'smell')}/${n((s) => s.length === 'long' && s.kind === 'clean')}`);
    extra.push(`short plain cleans ${n((s) => s.length === 'short' && s.kind === 'clean' && !s.trap)}`);
    lines.push(
      pad(`${lang}/${level}`, 18) +
      pad(TOPICS.map((t) => n((s) => s.topic === t)).join('/'), 44) +
      pad(`${n((s) => s.kind === 'smell')}/${n((s) => s.kind === 'bug')}/${n((s) => s.kind === 'clean')}(${n((s) => !!s.trap)})`, 23) +
      pad(LENGTHS.map((l) => n((s) => s.length === l)).join('/'), 9) +
      pad(n((s) => s.questions), 4) +
      extra.join(', '),
    );
  }
}
const histLine = (m: Map<string, number>) =>
  [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`).join(', ');
if (!QUIET) {
  for (const lang of LANGS) {
    lines.push('');
    lines.push(`${lang} primary smells (${smellHist[lang]!.size} distinct): ${histLine(smellHist[lang]!)}`);
    lines.push(`${lang} bug classes (${bugHist[lang]!.size} distinct): ${histLine(bugHist[lang]!)}`);
  }
  lines.push('');
  lines.push(`refactorings overall: ${histLine(refactoringTotals)}`);
  lines.push(`domains overall: ${histLine(domainTotals)}`);
  lines.push(`topic x kind: ${TOPICS.map((t) => `${TOPIC_SHORT[t]} ${KINDS.map((k) => `${k[0]}${slots.filter((s) => s.topic === t && s.kind === k).length}`).join(' ')}`).join(' | ')}`);
}
lines.push('');
const tot = (f: (s: Slot) => boolean) => slots.filter(f).length;
lines.push(
  `totals: smell ${tot((s) => s.kind === 'smell')} (${((100 * smellTotal) / Math.max(1, slots.length)).toFixed(1)}%), ` +
  `bug ${tot((s) => s.kind === 'bug')}, clean ${tot((s) => s.kind === 'clean')} (traps ${tot((s) => !!s.trap)}); ` +
  `short ${tot((s) => s.length === 'short')}, medium ${tot((s) => s.length === 'medium')}, long ${tot((s) => s.length === 'long')}; ` +
  `questions ${tot((s) => s.questions)}; open-ended ${tot((s) => !!s.open_ended)}; ` +
  `bug classes used ${bugTotals.size}/${Object.keys(BUG_CLASSES).length}; catalog items covered ${CATALOG_COVERAGE.length - violations.filter((v) => v.includes('catalog item')).length}/${CATALOG_COVERAGE.length}`,
);
lines.push(
  `A9: clean styles ${CLEAN_STYLES.map((c) => `${c} ${tot((s) => styleOf(s) === c)}`).join(', ')}; ` +
  `formats ${FORMATS.map((f) => `${f} ${tot((s) => formatOf(s) === f)}`).join(', ')}; ` +
  `core ${coreTotal}; variant_of pairs ${variantPairs}`,
);
lines.push(`paths (all/core): ${PATHS.map((p) => `${p} ${pathTotals.get(p) ?? 0}/${corePathTotals.get(p) ?? 0}`).join(', ')}, none ${tot((s) => !s.path)}`);
console.log(lines.join('\n'));

for (const w of warnings) console.log(`warning: ${w}`);
if (violations.length) {
  console.error(`\nplan:check FAILED with ${violations.length} violation(s):`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}
console.log('\nplan:check OK');
