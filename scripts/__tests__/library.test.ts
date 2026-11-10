// dedupe, coverage and the content pipeline entry point.
import { afterAll, describe, expect, test } from 'vitest';
import { main as contentMain } from '../content.ts';
import { coverage } from '../coverage.ts';
import {
  DOMAIN_POOL, KINDS, LENGTHS, LEVELS, LEVEL_SCALE, SCALED_TOTAL_SNIPPETS, SNIPPETS_PER_LANG, TOPICS, cellSize, maxIdNumber,
  scaledKindRange, scaledLengthCount, scaledMaxDomainPerCell, scaledMinTraps, scaledQuestionsCount, scaledTopicCount,
} from '../lib/catalog.ts';
import { findDuplicates, jaccard, normalizedTokens, shingles } from '../dedupe.ts';
import { GOLD_MD, GOLD_SLOT, addMini, goldRoot, removeRoot, sub, write } from './helpers.ts';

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
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ a: 'ts-junior-001', b: 'ts-mid-002', rule: 'code-overlap' });
  });

  test('flags snippets that share domain, primary issue and track', () => {
    const root = goldRoot();
    roots.push(root);
    const mk = (id: string, level: 'junior' | 'mid', code: string) => addMini(root, { id, lang: 'typescript', level, kind: 'bug', fence: 'typescript', code, improved: `${code}// fixed\n` }, {});
    mk('ts-junior-001', 'junior', CODE_A);
    mk('ts-junior-002', 'junior', CODE_B); // same domain (shipping), bug_class (off-by-one), level
    mk('ts-mid-003', 'mid', 'export const x = 1;\n'); // other track: fine
    const { pairs } = findDuplicates({ root });
    expect(pairs).toEqual([expect.objectContaining({ a: 'ts-junior-001', b: 'ts-junior-002', rule: 'same-scenario' })]);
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

  test('works without a plan file', () => {
    const root = goldRoot();
    roots.push(root);
    const r = coverage({ root });
    expect(r.plan).toBeNull();
    expect(r.problems).toContain('plan/slots.yaml not found or unreadable');
  });
});

describe('content pipeline', () => {
  test('stops at validate when a snippet is invalid; --skip-verify runs validate -> dedupe -> compile', async () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => { lines.push(args.join(' ')); };
    try {
      const bad = goldRoot((md) => sub(md, 'answer: 28', 'answer: 99'));
      const good = goldRoot();
      roots.push(bad, good);
      expect(await contentMain(['--root', bad, '--skip-verify'])).toBe(1);
      expect(lines.join('\n')).toMatch(/FAILED at validate/);
      lines.length = 0;
      expect(await contentMain(['--root', good, '--skip-verify'])).toBe(0);
      expect(lines.join('\n')).toMatch(/content: ok \(validate -> dedupe -> compile\)/);
    } finally {
      console.log = log;
    }
  });
});
