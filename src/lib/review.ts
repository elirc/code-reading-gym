// Pure helpers that compare the learner's own review with the expert's. Used only after reveal.
import type { FlagRecord } from '../progress/types';
import type { ReviewComment, Severity } from '../types';

/** How much a finding matters, for ordering and for choosing the main finding. */
export const SEVERITY_WEIGHT: Record<Severity, number> = { security: 7, bug: 6, perf: 5, smell: 4, design: 3, question: 2, nit: 1, praise: 0 };

/** Lines either side of an expert range that still count as "next to it". */
export const MATCH_SLACK = 1;

/** Lines between a learner's range and an expert's range: 0 when they overlap. */
export function lineDistance(a: { start: number; end: number }, b: { start: number; end: number }): number {
  if (a.end < b.start) return b.start - a.end;
  if (b.end < a.start) return a.start - b.end;
  return 0;
}

/**
 * For each expert comment (by index), the learner's flags matched to it. Each flag goes to ONE comment
 * only: the nearest by line distance, within MATCH_SLACK lines; a tie goes to the heavier severity, then
 * to the narrower range, then to the earlier comment. Praise is never matched.
 */
export function matchFlags(review: ReviewComment[], flags: FlagRecord[]): Map<number, FlagRecord[]> {
  const out = new Map<number, FlagRecord[]>();
  for (const f of flags) {
    let best: number | null = null;
    let bestDist = Infinity;
    review.forEach((c, i) => {
      if (c.severity === 'praise') return;
      const d = lineDistance(f, c);
      if (d > MATCH_SLACK) return;
      if (best === null || d < bestDist) {
        best = i;
        bestDist = d;
        return;
      }
      if (d > bestDist) return;
      const b = review[best]!;
      const w = SEVERITY_WEIGHT[c.severity] - SEVERITY_WEIGHT[b.severity];
      if (w > 0 || (w === 0 && c.end - c.start < b.end - b.start)) best = i;
    });
    if (best !== null) out.set(best, [...(out.get(best) ?? []), f]);
  }
  return out;
}

/**
 * The main finding: the pipeline's `primary` when it points at a real finding, else the heaviest one.
 * (Older data has no `primary`.)
 */
export function mainFinding(review: ReviewComment[], primary?: number | null): number | null {
  if (typeof primary === 'number' && review[primary] && review[primary]!.severity !== 'praise') return primary;
  return primaryFinding(review);
}

/** Index of the comment that carries the snippet's main point: the heaviest severity, then the narrowest range. */
export function primaryFinding(review: ReviewComment[]): number | null {
  let best: number | null = null;
  review.forEach((c, i) => {
    if (c.severity === 'praise') return;
    if (best === null) {
      best = i;
      return;
    }
    const b = review[best]!;
    const w = SEVERITY_WEIGHT[c.severity] - SEVERITY_WEIGHT[b.severity];
    if (w > 0 || (w === 0 && c.end - c.start < b.end - b.start)) best = i;
  });
  return best;
}
