// "How to read this": the reading moves for the exercise's level, above the code, before reveal.
// The list depends on the level only, never on the snippet, so it gives nothing away. Nothing is ticked
// or stored. It starts open for the learner's first exercises at a level, then folded (worked-example
// fading); the learner's setting can keep it always open or always folded.
import { checksForLevel } from '../lib/checks';
import { LEVEL_LABEL } from '../lib/labels';
import type { Level } from '../types';
import { CheckText } from './Recap';

/** Open by default while fewer than this many snippets of the level are revealed. */
export const CHECKS_OPEN_UNTIL = 3;

export type ChecksPref = 'auto' | 'always' | 'never';

/** prefs.checks may not exist yet (older prefs, or before the setting ships): anything unknown is 'auto'. */
export function readChecksPref(prefs: unknown): ChecksPref {
  const v = (prefs as { checks?: unknown } | null)?.checks;
  return v === 'always' || v === 'never' ? v : 'auto';
}

/**
 * `compact` (phone): Auto starts folded, because an open list above the code leaves almost no room to read on a
 * small screen; the summary line stays one tap away. An explicit "Open" setting is still honoured.
 */
export function ReadingChecks({ level, revealedAtLevel, pref, compact = false }: { level: Level; revealedAtLevel: number; pref: ChecksPref; compact?: boolean }) {
  const checks = checksForLevel(level);
  if (checks.length === 0) return null;
  const open = pref === 'always' || (pref === 'auto' && !compact && revealedAtLevel < CHECKS_OPEN_UNTIL);
  return (
    <details className="reading-checks" open={open}>
      <summary>How to read this</summary>
      <p className="reading-checks-lead">{LEVEL_LABEL[level]} checklist. Try each one before you make your call.</p>
      <ul>
        {checks.map((c) => (
          <li key={c.id}>
            <CheckText check={c} />
          </li>
        ))}
      </ul>
    </details>
  );
}
