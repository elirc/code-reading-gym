import { describe, expect, it } from 'vitest';
import type { FlagRecord } from '../progress/types';
import type { ReviewComment, Severity } from '../types';
import { lineDistance, mainFinding, matchFlags, MATCH_SLACK, primaryFinding } from './review';

const c = (start: number, end: number, severity: Severity): ReviewComment => ({ start, end, severity, html: `<p>${severity} ${start}</p>` });
const f = (start: number, end: number, text = ''): FlagRecord => ({ start, end, severity: 'bug', text, at: '2026-11-01T00:00:00.000Z' });

describe('lineDistance', () => {
  it('is 0 on overlap and the gap otherwise, either way round', () => {
    expect(lineDistance({ start: 3, end: 5 }, { start: 5, end: 9 })).toBe(0);
    expect(lineDistance({ start: 1, end: 2 }, { start: 4, end: 4 })).toBe(2);
    expect(lineDistance({ start: 10, end: 12 }, { start: 4, end: 8 })).toBe(2);
  });
});

describe('matchFlags', () => {
  it('assigns each learner comment to one finding only', () => {
    // The round-1 bug: a comment on line 1 matched both line 1 and lines 2-4.
    const review = [c(1, 1, 'smell'), c(2, 4, 'design')];
    const m = matchFlags(review, [f(1, 1)]);
    expect([...m.keys()]).toEqual([0]);
    expect(m.get(0)).toHaveLength(1);
  });

  it('prefers the nearest finding by line distance', () => {
    const review = [c(1, 1, 'bug'), c(4, 6, 'nit')];
    // Line 3 is 2 lines from line 1 (out of slack) and 1 line from 4-6.
    expect([...matchFlags(review, [f(3, 3)]).keys()]).toEqual([1]);
    // Overlap (distance 0) beats a heavier finding one line away.
    const r2 = [c(5, 5, 'security'), c(6, 8, 'nit')];
    expect([...matchFlags(r2, [f(6, 6)]).keys()]).toEqual([1]);
  });

  it('breaks a distance tie by the heavier severity, then the narrower range, then the earlier comment', () => {
    expect([...matchFlags([c(22, 29, 'design'), c(23, 23, 'smell')], [f(23, 24)]).keys()]).toEqual([1]);
    expect([...matchFlags([c(10, 20, 'bug'), c(12, 13, 'bug')], [f(12, 12)]).keys()]).toEqual([1]);
    expect([...matchFlags([c(5, 5, 'bug'), c(5, 5, 'bug')], [f(5, 5)]).keys()]).toEqual([0]);
  });

  it(`counts MATCH_SLACK (${MATCH_SLACK}) lines either side as next to it, and no further`, () => {
    const review = [c(10, 12, 'bug')];
    expect(matchFlags(review, [f(9, 9)]).get(0)).toHaveLength(1);
    expect(matchFlags(review, [f(13, 13)]).get(0)).toHaveLength(1);
    expect(matchFlags(review, [f(8, 8)]).size).toBe(0);
    expect(matchFlags(review, [f(14, 15)]).size).toBe(0);
  });

  it('never matches praise, and gathers several comments on one finding', () => {
    const review = [c(1, 31, 'praise'), c(6, 20, 'smell')];
    const m = matchFlags(review, [f(1, 1), f(7, 7, 'a'), f(19, 21, 'b')]);
    expect(m.has(0)).toBe(false);
    expect(m.get(1)?.map((x) => x.text)).toEqual(['a', 'b']);
  });

  it('returns an empty map for no comments', () => {
    expect(matchFlags([c(1, 1, 'bug')], []).size).toBe(0);
  });
});

describe('primaryFinding and mainFinding', () => {
  it('picks the heaviest, then the narrowest finding, skipping praise', () => {
    expect(primaryFinding([c(1, 31, 'praise'), c(2, 9, 'smell'), c(4, 4, 'smell'), c(6, 6, 'nit')])).toBe(2);
    expect(primaryFinding([c(1, 31, 'praise')])).toBeNull();
  });

  it('uses the pipeline primary when it points at a real finding', () => {
    const review = [c(1, 1, 'nit'), c(3, 3, 'bug'), c(1, 9, 'praise')];
    expect(mainFinding(review, 0)).toBe(0);
    expect(mainFinding(review, undefined)).toBe(1);
    expect(mainFinding(review, null)).toBe(1);
    expect(mainFinding(review, 2)).toBe(1); // praise is never the main finding
    expect(mainFinding(review, 7)).toBe(1); // out of range
  });
});
