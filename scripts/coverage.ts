// npm run coverage [-- --strict] [--json]
// Compares content/ with the curriculum matrix (spec, scaled by docs/amendments.md A1 to 800
// snippets: 75 / 75 / 50 per language) and with plan/slots.yaml.
// Prints done/expected per cell. With --strict it exits non-zero unless all 800 snippets are
// present and match both the matrix and their slots. Read-only: never writes to plan/.
import type { Kind, Lang, LengthBucket, Level, Topic } from '../src/types.ts';
import {
  KINDS, LANGS, LENGTHS, LEVELS, SCALED_MIN_SMELL_SNIPPETS, SCALED_TOTAL_SNIPPETS, TOPICS, cellSize, lengthBucket,
  scaledKindRange, scaledLengthCount, scaledQuestionsCount, scaledTopicCount,
} from './lib/catalog.ts';
const TOTAL_SNIPPETS = SCALED_TOTAL_SNIPPETS;
const MIN_SMELL_SNIPPETS = SCALED_MIN_SMELL_SNIPPETS;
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
        const want = scaledTopicCount(topic, level);
        if (get(`${cell}/${topic}`) !== want) problems.push(`${cell}: topic ${topic} ${get(`${cell}/${topic}`)}/${want}`);
      }
      for (const kind of KINDS) {
        const [min, max] = scaledKindRange(kind, level);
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
  if (smellSnippets < MIN_SMELL_SNIPPETS) problems.push(`${smellSnippets} smell snippets, expected at least ${MIN_SMELL_SNIPPETS}`);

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
      if (fields.length) mismatched.push({ id: slot.id, fields });
    }
    const extra = rows.filter((r) => !plan.byId.has(r.id)).map((r) => r.id);
    planReport = { slots: plan.slots.length, present: plan.slots.length - missing.length, missing, mismatched, extra };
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
  out.push(`Coverage: ${r.total}/${r.expectedTotal} snippets, ${r.smellSnippets} smell (need >= ${MIN_SMELL_SNIPPETS})`);
  for (const lang of LANGS) {
    out.push('');
    out.push(`${col(lang)}${LEVELS.map((lv) => col(`${lv} ${get(`${lang}/${lv}`)}/${cellSize(lv)}`)).join('')}`);
    for (const topic of TOPICS) {
      out.push(`  ${col(topic)}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/${topic}`)}/${scaledTopicCount(topic, lv)}`)).join('')}`);
    }
    for (const kind of KINDS) {
      out.push(`  ${col(`kind ${kind}`)}${LEVELS.map((lv) => col(`${get(`${lang}/${lv}/kind:${kind}`)}/${scaledKindRange(kind, lv).join('-')}`)).join('')}`);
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
      if (!report.problems.length) console.log('\nStrict check passed: all 800 snippets present and matching.');
    }
  }
  return strict && report.problems.length ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
