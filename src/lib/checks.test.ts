import { describe, expect, it } from 'vitest';
import { CHECKS, type CheckId, checkFor, checksForLevel } from './checks';
import { GLOSSARY } from './glossary';

const IDS = Object.keys(CHECKS) as CheckId[];

describe('reading checks catalog', () => {
  it('has the ten checks, each keyed by its own id, with a short title and one sentence', () => {
    expect(IDS.sort()).toEqual(['approve', 'change', 'contract', 'edges', 'failure', 'names', 'order', 'state', 'trace', 'trust']);
    for (const id of IDS) {
      const c = CHECKS[id];
      expect(c.id).toBe(id);
      expect(c.title.split(/\s+/).length).toBeGreaterThanOrEqual(1);
      expect(c.title.split(/\s+/).length).toBeLessThanOrEqual(3);
      expect(c.text).toMatch(/^[A-Z].*\.$/);
    }
    expect(CHECKS.edges.text).toBe('Walk the first, the last and the empty case through every loop, slice and index.');
    expect(CHECKS.approve.text).toBe('Before objecting, find the line that already handles your worry.');
  });

  it('level checklists: junior 4, mid adds 3, senior adds 3', () => {
    expect(checksForLevel('junior').map((c) => c.id)).toEqual(['trace', 'edges', 'names', 'approve']);
    expect(checksForLevel('mid').map((c) => c.id)).toEqual(['trace', 'edges', 'names', 'approve', 'contract', 'failure', 'order']);
    expect(checksForLevel('senior').map((c) => c.id)).toEqual(['trace', 'edges', 'names', 'approve', 'contract', 'failure', 'order', 'trust', 'state', 'change']);
  });
});

describe('checkFor', () => {
  it('finds the check through the glossary, in any casing or separator style', () => {
    expect(checkFor('off-by-one')).toBe(CHECKS.edges);
    expect(checkFor('Off By One')).toBe(CHECKS.edges);
    expect(checkFor('flag argument')).toBe(CHECKS.names);
    expect(checkFor('Repeated Switches')).toBe(CHECKS.change);
    expect(checkFor('async-ordering')).toBe(CHECKS.order);
    expect(checkFor('stale_closure')).toBe(CHECKS.order);
    expect(checkFor('open-redirect')).toBe(CHECKS.trust);
    expect(checkFor('library-contract-misuse')).toBe(CHECKS.contract);
    expect(checkFor('catching-too-broadly')).toBe(CHECKS.failure);
  });

  it('is undefined for refactorings and unknown names', () => {
    expect(checkFor('Rename')).toBeUndefined();
    expect(checkFor('not a concept')).toBeUndefined();
    expect(checkFor('')).toBeUndefined();
  });
});

describe('glossary checks', () => {
  it('every smell and bug class names a valid check; refactorings name none; approve is never stored', () => {
    for (const e of GLOSSARY) {
      if (e.kind === 'refactoring') expect(e.check, e.name).toBeUndefined();
      else {
        expect(e.check, e.name).toBeDefined();
        expect(IDS, e.name).toContain(e.check);
        expect(e.check, e.name).not.toBe('approve');
      }
    }
  });

  it('every check except approve finds at least one concept', () => {
    const used = new Set(GLOSSARY.map((e) => e.check).filter(Boolean));
    for (const id of IDS.filter((x) => x !== 'approve')) expect(used.has(id), id).toBe(true);
  });
});
