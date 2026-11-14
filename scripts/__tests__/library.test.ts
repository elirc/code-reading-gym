// dedupe, coverage and the content pipeline entry point.
import { afterAll, describe, expect, test } from 'vitest';
import { main as contentMain } from '../content.ts';
import { coverage } from '../coverage.ts';
import {
  DOMAIN_POOL, KINDS, LENGTHS, LEVELS, LEVEL_SCALE, SCALED_TOTAL_SNIPPETS, SNIPPETS_PER_LANG, TOPICS, cellSize, maxIdNumber,
  scaledKindRange, scaledLengthCount, scaledMaxDomainPerCell, scaledMinTraps, scaledQuestionsCount, scaledTopicCount,
} from '../lib/catalog.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { compileAll } from '../compile.ts';
import { findDuplicates, jaccard, normalizedTokens, shingles } from '../dedupe.ts';
import { GOLD_MD, GOLD_SLOT, addMini, goldRoot, markVerified, removeRoot, sub, write } from './helpers.ts';

const inCodeNote = (md: string) => sub(md, '    if is_member:\n', '    if is_member:  # NOTE: members first\n');

const roots: string[] = [];
afterAll(() => roots.forEach(removeRoot));

const CODE_A = `export function totalWeight(items: Item[]): number {
  let total = 0;
  for (const item of items) {
    total += item.weightKg * item.qty;
  }
  return total;
}
export function shippingCost(items: Item[], express: boolean): number {
  const weight = totalWeight(items);
  return express ? 12 + weight * 1.5 : 5 + weight * 0.75;
}
`;
const CODE_B = `export async function loadSettings(client: HttpClient, userId: string): Promise<Settings> {
  const response = await client.get(\`/users/\${userId}/settings\`);
  if (!response.ok) {
    throw new SettingsError(response.status);
  }
  return parseSettings(await response.json());
}
export const DEFAULT_LOCALE = 'en-US';
export const DEFAULT_THEME = 'system';
export const RETRY_LIMIT = 3;
`;

describe('dedupe', () => {
  test('normalisation: comments dropped, strings and numbers collapsed, identifiers lower-cased', () => {
    expect(normalizedTokens('const Total = "abc" + 42; // note', 'typescript')).toEqual(['const', 'total', '=', '"s"', '+', '0', ';']);
    expect(normalizedTokens('x = 1  # c\n"""doc"""\ny = \'s\'', 'python')).toEqual(['x', '=', '0', 'y', '=', '"s"']);
  });

  test('jaccard on 5-token shingle sets', () => {
    const a = shingles(['a', 'b', 'c', 'd', 'e', 'f']); // abcde, bcdef
    const b = shingles(['a', 'b', 'c', 'd', 'e', 'g']); // abcde, bcdeg
    expect(a.size).toBe(2);
    expect(jaccard(a, b)).toBeCloseTo(1 / 3, 10);
    expect(jaccard(a, a)).toBe(1);
    expect(jaccard(a, new Set())).toBe(0);
  });

  test('flags near-identical code in the same language, even with renamed strings, numbers and comments', () => {
    const root = goldRoot();
    roots.push(root);
    addMini(root, { id: 'ts-junior-001', lang: 'typescript', kind: 'clean', fence: 'typescript', code: CODE_A }, {});
    addMini(root, { id: 'ts-mid-002', lang: 'typescript', level: 'mid', kind: 'clean', fence: 'typescript', code: `// A different header comment\n${CODE_A.replace('12 +', '14 +').replace('0.75', '0.9')}` }, {});
    addMini(root, { id: 'ts-junior-003', lang: 'typescript', kind: 'clean', fence: 'typescript', code: CODE_B }, {});
    // Same code in another language is not compared.
    addMini(root, { id: 'node-junior-001', lang: 'node', kind: 'clean', fence: 'typescript', code: CODE_A }, {});
    const { pairs, count } = findDuplicates({ root });
    expect(count).toBe(5);
    expect(pairs.map((p) => [p.a, p.b, p.rule, p.level])).toEqual([
      ['ts-junior-001', 'ts-mid-002', 'code-overlap', 'fail'],
      ['ts-junior-001', 'ts-mid-002', 'renamed-copy', 'fail'],
    ]);
  });

  test('finding 10: a copy with every identifier renamed and the functions reordered is caught by the identifier-blind pass', () => {
    const root = goldRoot();
    roots.push(root);
    const renamed = CODE_A
      .replace(/totalWeight/g, 'sumMass').replace(/shippingCost/g, 'deliveryFee').replace(/\bitems\b/g, 'lines').replace(/\bitem\b/g, 'line')
      .replace(/\btotal\b/g, 'acc').replace(/weightKg/g, 'massKg').replace(/\bqty\b/g, 'count').replace(/\bexpress\b/g, 'fast').replace(/\bweight\b/g, 'mass').replace(/Item/g, 'Line');
    addMini(root, { id: 'ts-junior-001', lang: 'typescript', kind: 'clean', fence: 'typescript', code: CODE_A }, {});
    addMini(root, { id: 'ts-junior-002', lang: 'typescript', kind: 'clean', fence: 'typescript', code: renamed }, {});
    expect(jaccard(shingles(normalizedTokens(CODE_A, 'typescript')), shingles(normalizedTokens(renamed, 'typescript')))).toBeLessThan(0.4);
    const { pairs } = findDuplicates({ root });
    expect(pairs.map((p) => [p.rule, p.level])).toEqual([['renamed-copy', 'fail']]);
  });

  test('finding 10: honest snippets on one framework skeleton are listed for review, not failed', () => {
    const root = goldRoot();
    roots.push(root);
    const router = (name: string, table: string, cols: string, extra: string) => `import { Router } from 'express';
import { db } from './db';
import { requireUser } from './auth';

export const ${name}Router = Router();

${name}Router.get('/', requireUser, async (req, res) => {
  const rows = await db.query('select ${cols} from ${table} where account_id = $1', [req.user.accountId]);
  res.json(rows);
});

${name}Router.get('/:id', requireUser, async (req, res) => {
  const row = await db.one('select ${cols} from ${table} where id = $1', [req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  res.json(row);
});
${extra}`;
    addMini(root, { id: 'node-junior-001', lang: 'node', kind: 'clean', fence: 'typescript', code: router('invoices', 'invoices', 'id, total', "\ninvoicesRouter.post('/:id/void', requireUser, async (req, res) => {\n  const voided = await db.one('update invoices set status = $2 where id = $1 returning id', [req.params.id, 'void']);\n  res.status(voided ? 200 : 409).json({ ok: Boolean(voided) });\n});\n") }, {});
    addMini(root, { id: 'node-junior-002', lang: 'node', kind: 'clean', fence: 'typescript', code: router('flags', 'feature_flags', 'key, enabled', "\nexport function isEnabled(flags: { key: string; enabled: boolean }[], key: string): boolean {\n  const match = flags.find((flag) => flag.key === key);\n  return match?.enabled ?? false;\n}\n") }, {});
    const { pairs } = findDuplicates({ root });
    expect(pairs.filter((p) => p.level === 'fail')).toEqual([]);
  });

  test('flags snippets that share domain, primary issue and track; other tracks are review items', () => {
    const root = goldRoot();
    roots.push(root);
    const mk = (id: string, level: 'junior' | 'mid', code: string) => addMini(root, { id, lang: 'typescript', level, kind: 'bug', fence: 'typescript', code, improved: `${code}// fixed\n` }, {});
    mk('ts-junior-001', 'junior', CODE_A);
    mk('ts-junior-002', 'junior', CODE_B); // same domain (shipping), bug_class (off-by-one), level
    mk('ts-mid-003', 'mid', 'export const x = 1;\n'); // other track: review only
    const { pairs } = findDuplicates({ root });
    expect(pairs.map((p) => [p.a, p.b, p.rule, p.level])).toEqual([
      ['ts-junior-001', 'ts-junior-002', 'same-scenario', 'fail'],
      ['ts-junior-001', 'ts-mid-003', 'same-scenario', 'review'],
      ['ts-junior-002', 'ts-mid-003', 'same-scenario', 'review'],
    ]);
  });

  test('a single snippet has no pairs', () => {
    const root = goldRoot();
    roots.push(root);
    expect(findDuplicates({ root }).pairs).toEqual([]);
  });
});

describe('scaled matrix (docs/amendments.md A1)', () => {
  test('800 snippets: 75 / 75 / 50 per language', () => {
    expect(LEVEL_SCALE).toEqual({ junior: 3, mid: 3, senior: 2 });
    expect(LEVELS.map(cellSize)).toEqual([75, 75, 50]);
    expect(LEVELS.map(maxIdNumber)).toEqual([75, 75, 50]);
    expect(SNIPPETS_PER_LANG).toBe(200);
    expect(SCALED_TOTAL_SNIPPETS).toBe(800);
  });

  test('every per-cell recipe adds up to the cell size', () => {
    for (const level of LEVELS) {
      expect(TOPICS.reduce((n, t) => n + scaledTopicCount(t, level), 0)).toBe(cellSize(level));
      expect(LENGTHS.reduce((n, b) => n + scaledLengthCount(b, level), 0)).toBe(cellSize(level));
      const min = KINDS.reduce((n, k) => n + scaledKindRange(k, level)[0], 0);
      const max = KINDS.reduce((n, k) => n + scaledKindRange(k, level)[1], 0);
      expect(min).toBeLessThanOrEqual(cellSize(level));
      expect(max).toBeGreaterThanOrEqual(cellSize(level));
    }
    expect(scaledTopicCount('refactoring', 'junior')).toBe(24);
    expect(scaledTopicCount('performance', 'senior')).toBe(6);
    expect(scaledKindRange('smell', 'mid')).toEqual([27, 30]);
    expect(scaledKindRange('clean', 'senior')).toEqual([12, 14]);
    expect(LEVELS.map((lv) => scaledLengthCount('long', lv))).toEqual([18, 18, 12]);
    expect(LEVELS.map(scaledQuestionsCount)).toEqual([45, 45, 30]);
    expect(LEVELS.map(scaledMinTraps)).toEqual([6, 6, 4]);
    expect(LEVELS.map(scaledMaxDomainPerCell)).toEqual([9, 9, 6]);
  });

  test('the domain pool is the plan\'s 20 slugs', () => {
    expect(DOMAIN_POOL).toHaveLength(20);
    expect(DOMAIN_POOL).toEqual(expect.arrayContaining(['billing-invoices', 'auth-sessions', 'scheduling-calendars', 'file-import-export', 'iot-telemetry']));
    expect(DOMAIN_POOL).not.toContain('billing-and-invoices');
  });
});

describe('coverage', () => {
  test('counts cells and compares with the plan', () => {
    const root = goldRoot(undefined, { plan: `${GOLD_SLOT}- id: py-mid-018\n  lang: python\n  level: mid\n  topic: logic\n  kind: bug\n  domain: chat\n  length: short\n  questions: false\n` });
    roots.push(root);
    const r = coverage({ root });
    expect(r.total).toBe(1);
    expect(r.expectedTotal).toBe(800);
    expect(r.counts['python/mid/questions']).toBe(1);
    expect(r.problems).toContain('python/mid: 1 snippets, expected 75');
    expect(r.counts['python/mid']).toBe(1);
    expect(r.counts['python/mid/refactoring']).toBe(1);
    expect(r.counts['python/mid/kind:smell']).toBe(1);
    expect(r.counts['python/mid/length:short']).toBe(1);
    expect(r.plan).toMatchObject({ slots: 2, present: 1, missing: ['py-mid-018'], mismatched: [], extra: [] });
    expect(r.problems.length).toBeGreaterThan(10); // strict mode would fail: 1 of 300
  });

  test('reports slot mismatches and snippets outside the plan', () => {
    const root = goldRoot(undefined, { plan: GOLD_SLOT.replace('domain: shipping', 'domain: chat').replace('length: short', 'length: long') });
    roots.push(root);
    write(root, 'content/python/mid/py-mid-099.md', sub(GOLD_MD, 'id: py-mid-017', 'id: py-mid-099'));
    const r = coverage({ root });
    expect(r.plan!.mismatched).toEqual([{ id: 'py-mid-017', fields: ['domain: shipping != chat', 'length: short != long'] }]);
    expect(r.plan!.extra).toEqual(['py-mid-099']);
  });

  test('checks the A9 recipe: slot format, smell band, topic tolerance and progress per wave, format and path', () => {
    const plan = GOLD_SLOT.replace('  brief:', '  format: diff\n  path: api-compatibility\n  wave: core\n  brief:');
    const root = goldRoot(undefined, { plan });
    roots.push(root);
    const r = coverage({ root });
    expect(r.plan!.mismatched).toEqual([{ id: 'py-mid-017', fields: ['format: file != diff'] }]);
    expect(r.plan!.progress['format:diff']).toEqual({ done: 1, planned: 1 });
    expect(r.plan!.progress['wave:core']).toEqual({ done: 1, planned: 1 });
    expect(r.plan!.progress['path:api-compatibility']).toEqual({ done: 1, planned: 1 });
    expect(r.plan!.progress['path:async']).toEqual({ done: 0, planned: 0 });
    expect(r.problems).toContain('1 smell snippets, expected 208-256 (A9 share band)');
    expect(r.problems.some((p) => p.startsWith('python/mid: topic refactoring 1, expected '))).toBe(true);
    expect(r.problems.join('\n')).not.toMatch(/at least 280/);
  });

  test('works without a plan file', () => {
    const root = goldRoot();
    roots.push(root);
    const r = coverage({ root });
    expect(r.plan).toBeNull();
    expect(r.problems).toContain('plan/slots.yaml not found or unreadable');
  });
});

describe('content pipeline and the publish gate (blocker 4, finding 9)', () => {
  const capture = async (fn: () => Promise<number>): Promise<{ code: number; out: string }> => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => { lines.push(args.join(' ')); };
    try {
      return { code: await fn(), out: lines.join('\n') };
    } finally {
      console.log = log;
    }
  };
  const BAD_TS = (md: string) => sub(sub(sub(md, 'answer: 28', 'answer: 400'), '- L31 | question', '- L99 | question'), '- [x] Nothing', '- [ ] Nothing');

  test('stops at validate when a snippet is invalid', async () => {
    const bad = goldRoot((md) => sub(md, 'answer: 28', 'answer: 99'));
    roots.push(bad);
    const r = await capture(() => contentMain(['--root', bad, '--skip-verify']));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAILED at validate/);
    expect(existsSync(join(bad, 'public/data/index.json'))).toBe(false);
  });

  test('--skip-verify cannot publish a snippet that has no passing verify result', async () => {
    const root = goldRoot();
    roots.push(root);
    const r = await capture(() => contentMain(['--root', root, '--skip-verify']));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAILED at compile/);
    expect(r.out).toMatch(/refused: 1 snippet has no passing verify result for the current content .*py-mid-017/);
    expect(existsSync(join(root, 'public/data/index.json'))).toBe(false);
    // once verify has passed for exactly this content, the same command publishes
    markVerified(root);
    const ok = await capture(() => contentMain(['--root', root, '--skip-verify']));
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/content: ok \(validate -> dedupe -> compile\)/);
    expect(existsSync(join(root, 'public/data/s/py-mid-017.json'))).toBe(true);
    // ... and any later edit to the snippet or its harness closes the gate again
    write(root, 'verify/python/py-mid-017/test_snippet.py', 'def test_placeholder():\n    assert 1 == 1\n');
    expect((await compileAll({ root })).errors.map((e) => e.file)).toEqual(['gate']);
  });

  test('--only never hides the rest of the library (attack F/only)', async () => {
    // The python gold plus a second snippet with a review range of L99, a line answer of 400, an mcq
    // with no correct option and no harness directory.
    const root = goldRoot();
    roots.push(root);
    write(root, 'content/python/mid/py-mid-018.md', BAD_TS(sub(GOLD_MD, 'id: py-mid-017', 'id: py-mid-018')));
    markVerified(root, ['py-mid-017']);
    const r = await capture(() => contentMain(['--root', root, '--only', 'py-mid-017', '--skip-verify']));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAILED at validate/);
    for (const rule of ['mcq/one-correct', 'line/range', 'review/range', 'harness/dir']) expect(r.out).toContain(rule);
    expect(existsSync(join(root, 'public/data'))).toBe(false);
    // compile on its own (what `npm run build` runs first) refuses for the same reason
    const direct = await compileAll({ root });
    expect(direct.errors[0]).toMatchObject({ file: 'gate' });
    expect(direct.errors[0]!.message).toMatch(/does not validate/);
    expect(existsSync(join(root, 'public/data'))).toBe(false);
  });

  test('warnings are printed by `content`, not hidden', async () => {
    const root = goldRoot(inCodeNote);
    roots.push(root);
    markVerified(root);
    const r = await capture(() => contentMain(['--root', root, '--skip-verify']));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/warn .*\[tell\/comment\]/);
    expect(r.out).toMatch(/warnings by rule: .*tell\/comment 1/);
  });

  test('coverage counts a duplicated id once (finding 18)', () => {
    const root = goldRoot();
    roots.push(root);
    write(root, 'content/python/senior/py-mid-017.md', GOLD_MD);
    const r = coverage({ root });
    expect(r.total).toBe(1);
    expect(r.counts['python/mid/refactoring']).toBe(1);
  });
});
