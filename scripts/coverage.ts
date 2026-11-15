// npm run coverage [-- --strict] [--json]
// Compares content/ with the plan recipe (docs/amendments.md A1: 800 snippets, 75 / 75 / 50 per
// language; A9: topic totals with per-cell tolerance, kind ranges, smell share band, clean styles,
// formats, skill paths and waves) and with plan/slots.yaml.
// Prints done/expected per cell. With --strict it exits non-zero unless all 800 snippets are
// present and match both the recipe and their slots. Read-only: never writes to plan/.
import type { Kind, Lang, LengthBucket, Level, Topic } from '../src/types.ts';
import {
  KINDS, LANGS, LENGTHS, LEVELS, LEVEL_SCALE, SCALED_TOTAL_SNIPPETS, TOPICS, cellSize, lengthBucket,
  scaledLengthCount, scaledQuestionsCount,
} from './lib/catalog.ts';
import {
  CELL_TOPIC_TOLERANCE, FORMATS, PATHS, PLAN_KIND_RANGE, PLAN_TOPIC_TOTALS, SMELL_SHARE_HARD,
} from './plan-catalog.ts';
const TOTAL_SNIPPETS = SCALED_TOTAL_SNIPPETS;
/** A9 recipe for one cell: topic target (a quarter of the level total) with tolerance, and the kind range. */
export function cellTopicTarget(topic: Topic, level: Level): { want: number; tolerance: number } {
  return { want: PLAN_TOPIC_TOTALS[level][topic] / LANGS.length, tolerance: CELL_TOPIC_TOLERANCE[level] };
}
export function cellKindRange(kind: Kind, level: Level): [number, number] {
  return [PLAN_KIND_RANGE[kind][0] * LEVEL_SCALE[level], PLAN_KIND_RANGE[kind][1] * LEVEL_SCALE[level]];
}
/** Smell share band for the whole library (A9 replaces A1's 35% floor). */
export const SMELL_SNIPPETS_RANGE: [number, number] = [
  Math.ceil(SMELL_SHARE_HARD[0] * TOTAL_SNIPPETS), Math.floor(SMELL_SHARE_HARD[1] * TOTAL_SNIPPETS),
];
const fmtTopic = (topic: Topic, level: Level) => {
  const { want, tolerance } = cellTopicTarget(topic, level);
  return `${Number.isInteger(want) ? want : want.toFixed(2)}+/-${tolerance}`;
};
import { type Plan, frontEnums, isMain, loadAll, loadPlan, parseArgs } from './lib/load.ts';
import { resolveRoot } from './lib/paths.ts';

interface Row {
  id: string;
  lang: Lang;
  level: Level;
  kind: Kind;
  topic: Topic;
  length: LengthBucket;
  domain: string;
  questions: boolean;
  /** A9: front-matter format (missing = file) and clean_style (missing on a clean snippet = unknown). */
  format: string;
  cleanStyle: string | null;
}

export interface CoverageReport {
  total: number;
  expectedTotal: number;
  /** done counts keyed `${lang}/${level}/${topic}`, `${lang}/${level}/kind:${kind}`, `${lang}/${level}/length:${bucket}`. */
  counts: Record<string, number>;
  smellSnippets: number;
  plan: null | {
    slots: number;
    present: number;
    /** A9 progress: snippets written per wave, format and path (`done`) against the plan (`planned`). */
    progress: Record<string, { done: number; planned: number }>;
    missing: string[];
    mismatched: { id: string; fields: string[] }[];
    extra: string[];
  };
  /** Everything that keeps --strict from passing. */
  problems: string[];
  unreadable: string[];
}

export function coverage(opts: { root?: string } = {}): CoverageReport {
  const root = resolveRoot(opts.root);
  const rows: Row[] = [];
  const unreadable: string[] = [];
  const counted = new Set<string>();
  for (const l of loadAll(root)) {
    // A duplicated id is a validate error; count the slot once so the progress table stays honest.
    if (counted.has(l.id)) { unreadable.push(`${l.relFile} (duplicate id ${l.id})`); continue; }
    counted.add(l.id);
    const { lang, level, kind } = frontEnums(l.snippet);
    const topic = l.snippet.front.topic as Topic;
    if (!lang || !level || !kind || !TOPICS.includes(topic) || !l.snippet.code) { unreadable.push(l.relFile); continue; }
    rows.push({
      id: l.id, lang, level, kind, topic,
      length: lengthBucket(l.snippet.codeLines.length),
      domain: String(l.snippet.front.domain ?? ''),
      questions: l.snippet.hasQuestionsSection,
      format: typeof l.snippet.front.format === 'string' ? l.snippet.front.format : 'file',
      cleanStyle: typeof l.snippet.front.clean_style === 'string' ? l.snippet.front.clean_style : null,
    });
  }

  const counts: Record<string, number> = {};
  const bump = (key: string) => { counts[key] = (counts[key] ?? 0) + 1; };
  for (const r of rows) {
    bump(`${r.lang}/${r.level}`);
    bump(`${r.lang}/${r.level}/${r.topic}`);
    bump(`${r.lang}/${r.level}/kind:${r.kind}`);
    bump(`${r.lang}/${r.level}/length:${r.length}`);
    if (r.questions) bump(`${r.lang}/${r.level}/questions`);
  }
  const get = (key: string) => counts[key] ?? 0;

  const problems: string[] = [];
  for (const f of unreadable) problems.push(`${f}: front matter or code block unreadable (run npm run validate)`);
  if (rows.length !== TOTAL_SNIPPETS) problems.push(`${rows.length} snippets, expected ${TOTAL_SNIPPETS}`);
  for (const lang of LANGS) {
    for (const level of LEVELS) {
      const cell = `${lang}/${level}`;
      if (get(cell) !== cellSize(level)) problems.push(`${cell}: ${get(cell)} snippets, expected ${cellSize(level)}`);
      for (const topic of TOPICS) {
        const { want, tolerance } = cellTopicTarget(topic, level); const n = get(`${cell}/${topic}`);
        if (Math.abs(n - want) > tolerance) problems.push(`${cell}: topic ${topic} ${n}, expected ${fmtTopic(topic, level)}`);
      }
      for (const kind of KINDS) {
        const [min, max] = cellKindRange(kind, level);
        const n = get(`${cell}/kind:${kind}`);
        if (n < min || n > max) problems.push(`${cell}: kind ${kind} ${n}, expected ${min}-${max}`);
      }
      for (const bucket of LENGTHS) {
        const n = get(`${cell}/length:${bucket}`);
        if (n !== scaledLengthCount(bucket, level)) problems.push(`${cell}: length ${bucket} ${n}/${scaledLengthCount(bucket, level)}`);
      }
      const q = get(`${cell}/questions`);
      if (q !== scaledQuestionsCount(level)) problems.push(`${cell}: ${q} snippets with questions, expected ${scaledQuestionsCount(level)}`);
    }
  }
  const smellSnippets = rows.filter((r) => r.kind === 'smell').length;
  if (smellSnippets < SMELL_SNIPPETS_RANGE[0] || smellSnippets > SMELL_SNIPPETS_RANGE[1]) {
    problems.push(`${smellSnippets} smell snippets, expected ${SMELL_SNIPPETS_RANGE.join('-')} (A9 share band)`);
  }
  for (const level of LEVELS) {
    for (const topic of TOPICS) {
      const n = rows.filter((r) => r.level === level && r.topic === topic).length;
      if (n !== PLAN_TOPIC_TOTALS[level][topic]) problems.push(`${level}: topic ${topic} ${n} across languages, expected ${PLAN_TOPIC_TOTALS[level][topic]}`);
    }
  }

  let plan: Plan | null = null;
  let planReport: CoverageReport['plan'] = null;
  try {
    plan = loadPlan(root);
  } catch (e) {
    problems.push((e as Error).message);
  }
  if (!plan) {
    problems.push('plan/slots.yaml not found or unreadable');
  } else {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missing: string[] = [];
    const mismatched: { id: string; fields: string[] }[] = [];
    for (const slot of plan.slots) {
      const r = byId.get(slot.id);
      if (!r) { missing.push(slot.id); continue; }
      const fields: string[] = [];
      const cmp = (name: string, expected: unknown, actual: unknown) => {
        if (expected !== undefined && expected !== null && expected !== actual) fields.push(`${name}: ${String(actual)} != ${String(expected)}`);
      };
      cmp('lang', slot.lang, r.lang);
      cmp('level', slot.level, r.level);
      cmp('kind', slot.kind, r.kind);
      cmp('topic', slot.topic, r.topic);
      cmp('domain', slot.domain, r.domain);
      cmp('length', slot.length, r.length);
      if (typeof slot.questions === 'boolean') cmp('questions', slot.questions, r.questions);
      // A9: a slot's format (missing = file) is what the snippet must be; clean_style when both carry it
      // (gold slots omit clean_style in the plan, so it falls back to the trap flag).
      cmp('format', typeof slot.format === 'string' ? slot.format : 'file', r.format);
      if (r.kind === 'clean' && r.cleanStyle !== null) {
        const want = typeof slot.clean_style === 'string' ? slot.clean_style : typeof slot.trap === 'boolean' ? (slot.trap ? 'trap' : 'showcase') : undefined;
        cmp('clean_style', want, r.cleanStyle);
      }
      if (fields.length) mismatched.push({ id: slot.id, fields });
    }
    const extra = rows.filter((r) => !plan.byId.has(r.id)).map((r) => r.id);
    const progress: Record<string, { done: number; planned: number }> = {};
    const tally = (key: string, done: boolean) => {
      const p = (progress[key] ??= { done: 0, planned: 0 }); p.planned++; if (done) p.done++;
    };
    for (const slot of plan.slots) {
      const done = byId.has(slot.id);
      tally(`wave:${typeof slot.wave === 'string' ? slot.wave : 'core'}`, done); // gold slots carry no wave: core
      tally(`format:${typeof slot.format === 'string' ? slot.format : 'file'}`, done);
      if (typeof slot.path === 'string') tally(`path:${slot.path}`, done);
    }
    for (const f of FORMATS) progress[`format:${f}`] ??= { done: 0, planned: 0 };
    for (const p of PATHS) progress[`path:${p}`] ??= { done: 0, planned: 0 };
    planReport = { slots: plan.slots.length, present: plan.slots.length - missing.length, progress, missing, mismatched, extra };
    if (plan.slots.length !== TOTAL_SNIPPETS) problems.push(`plan has ${plan.slots.length} slots, expected ${TOTAL_SNIPPETS}`);
    if (missing.length) problems.push(`${missing.length} slot(s) have no snippet yet`);
    for (const m of mismatched) problems.push(`${m.id} does not match its slot (${m.fields.join('; ')})`);
    for (const id of extra) problems.push(`${id} is not a slot in the plan`);
  }

  return { total: rows.length, expectedTotal: TOTAL_SNIPPETS, counts, smellSnippets, plan: planReport, problems, unreadable };
}

export function formatCoverage(r: CoverageReport, plan: Plan | null): string {
  const out: string[] = [];
  const get = (key: string) => r.counts[key] ?? 0;
  const col = (s: string) => s.padEnd(13);
  out.push(`Coverage: ${r.total}/${r.expectedTotal} snippets, ${r.smellSnippets} smell (need ${SMELL_SNIPPETS_RANGE.join('-')} of 800, A9)`);
  for (const lang of LANGS) {
    out.push('');
    out.push(`${col(lang)}${LEVELS.map((lv) => col(`${lv} ${get(`${lang}/${lv}`)}/${cellSize(lv)}`)).join('')}`);
    for (const topic of TOPICS) {
      out.push(`  ${col(topic)}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/${topic}`)}/${fmtTopic(topic, lv)}`)).join('')}`);
    }
    for (const kind of KINDS) {
      out.push(`  ${col(`kind ${kind}`)}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/kind:${kind}`)}/${cellKindRange(kind, lv).join('-')}`)).join('')}`);
    }
    for (const bucket of LENGTHS) {
      out.push(`  ${col(`len ${bucket}`)}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/length:${bucket}`)}/${scaledLengthCount(bucket, lv)}`)).join('')}`);
    }
    out.push(`  ${col('questions')}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/questions`)}/${scaledQuestionsCount(lv)}`)).join('')}`);
  }
  out.push('');
  if (!r.plan) {
    out.push('Plan: plan/slots.yaml not found or unreadable');
  } else {
    out.push(`Plan: ${r.plan.present}/${r.plan.slots} slots have a snippet, ${r.plan.mismatched.length} mismatched, ${r.plan.extra.length} not in the plan`);
    const prog = (prefix: string) => Object.entries(r.plan!.progress).filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => `${k.slice(prefix.length)} ${v.done}/${v.planned}`).join(', ');
    out.push(`  waves: ${prog('wave:')}`);
    out.push(`  formats: ${prog('format:')}`);
    out.push(`  paths: ${prog('path:')}`);
    if (plan && r.plan.missing.length) {
      const perCell = new Map<string, number>();
      for (const id of r.plan.missing) {
        const slot = plan.byId.get(id);
        const cell = `${slot?.lang}/${slot?.level}`;
        perCell.set(cell, (perCell.get(cell) ?? 0) + 1);
      }
      out.push(`  missing per cell: ${[...perCell].map(([c, n]) => `${c} ${n}`).join(', ')}`);
    }
    for (const m of r.plan.mismatched) out.push(`  mismatch  ${m.id}  ${m.fields.join('; ')}`);
    for (const id of r.plan.extra) out.push(`  not in plan  ${id}`);
  }
  for (const f of r.unreadable) out.push(`  unreadable  ${f}`);
  return out.join('\n');
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv, ['root']);
  const root = resolveRoot(args.values.get('root'));
  const report = coverage({ root });
  const strict = args.flags.has('strict');
  if (args.flags.has('json')) {
    console.log(JSON.stringify({ ok: report.problems.length === 0, ...report }, null, 2));
  } else {
    let plan: Plan | null = null;
    try { plan = loadPlan(root); } catch { /* reported in problems */ }
    console.log(formatCoverage(report, plan));
    if (strict) {
      const shown = report.problems.slice(0, 40);
      if (shown.length) console.log(`\nStrict check failed (${report.problems.length} problem${report.problems.length === 1 ? '' : 's'}):`);
      for (const p of shown) console.log(`  ${p}`);
      if (report.problems.length > shown.length) console.log(`  … and ${report.problems.length - shown.length} more (use --json for all)`);
      if (!report.problems.length) console.log('\nStrict check passed: all 800 snippets present, matching their slots (format and clean style included) and the A9 recipe.');
    }
  }
  return strict && report.problems.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
