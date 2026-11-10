import type { ProgressMap, SnippetProgress } from './types';

function time(p: SnippetProgress): number {
  const t = Date.parse(p.updatedAt);
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Pure last-write-wins merge, per snippet, by `updatedAt`.
 * The newer record wins whole (no field-level merging). On an exact tie the record from `a` wins,
 * except that a revealed record beats an opened one so a tie can never un-reveal a snippet.
 */
export function mergeProgress(a: ProgressMap, b: ProgressMap): ProgressMap {
  const out: ProgressMap = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const pa = a[id];
    const pb = b[id];
    if (pa && pb) {
      const ta = time(pa);
      const tb = time(pb);
      if (ta === tb) out[id] = pa.status === 'opened' && pb.status === 'revealed' ? pb : pa;
      else out[id] = ta > tb ? pa : pb;
    } else {
      const only = pa ?? pb;
      if (only) out[id] = only;
    }
  }
  return out;
}

/** Ids whose record in `next` differs from `prev` (used to write back after a merge). */
export function changedIds(prev: ProgressMap, next: ProgressMap): string[] {
  return Object.keys(next).filter((id) => JSON.stringify(prev[id]) !== JSON.stringify(next[id]));
}
