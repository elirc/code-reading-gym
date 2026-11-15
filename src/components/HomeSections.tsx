// Home sections: first-run placement, workouts, "Due for review", the learner's reviewing, concepts
// and paths, and library coverage.
// SPOILER RULE: every concept, kind, path and topic named here comes from snippets the learner has
// revealed. A link that opens an UNREVEALED snippet (a re-test) never names the concept it re-tests.
import { useState } from 'react';
import { LANG_LABEL, LEVEL_LABEL, pathLabel, TOPIC_LABEL } from '../lib/labels';
import { computeSkills, conceptName, conceptStates, pathProgress, secondPassOffers, workoutWarmup, type Rate, type Skills } from '../lib/learning';
import { accuracyByTopic, progressByGroup, retestPick, type Tally } from '../lib/library';
import { effectiveFilters, endWorkout, setFilters, setPrefs, startWorkout, WORKOUT_SIZES, type Prefs } from '../lib/prefs';
import { hrefFor } from '../lib/router';
import type { ProgressMap } from '../progress/types';
import { LANGS, LEVELS, type Lang, type Level, type SnippetMeta } from '../types';
import { GlossaryLink } from './GlossaryLink';
import { Chip } from './ui';
import '../styles/r2-practice.css';

/** A rate needs this many samples before it is shown as a percentage. */
export const MIN_FOR_PERCENT = 3;
const pct = (r: Rate) => Math.round((r.hits / r.total) * 100);
/** "3 of 4 (75%)", or just "1 of 2" below MIN_FOR_PERCENT. */
export function rateText(r: Rate): string {
  if (r.total === 0) return 'none yet';
  const hits = Number.isInteger(r.hits) ? r.hits : r.hits.toFixed(1);
  return r.total < MIN_FOR_PERCENT ? `${hits} of ${r.total}` : `${hits} of ${r.total} (${pct(r)}%)`;
}

/** Inline `code` in plain glossary text. */
function Cue({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : <span key={i}>{part}</span>))}
    </>
  );
}

const TRACK_HINT: Record<Level | 'mixed', string> = {
  junior: 'Junior: one file and one concern. Read every line, find the one thing that is off.',
  mid: 'Mid: trace state across a small module, and weigh a call that could go either way.',
  senior: 'Senior: weigh boundaries, failure modes and what the next change will touch.',
  mixed: 'A mix of all three tracks, junior to senior.',
};

/** Asked once: where to start. Sets the level and language filters; can be skipped. */
export function Placement() {
  const [level, setLevel] = useState<Level | 'mixed'>('mixed');
  const [langs, setLangs] = useState<Lang[]>([]);
  const toggle = (l: Lang) => setLangs((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const start = () => {
    setFilters({ levels: level === 'mixed' ? [] : [level], langs });
    setPrefs({ onboarded: true });
  };
  return (
    <section className="placement" aria-labelledby="placement-heading">
      <h2 id="placement-heading">Where do you want to start?</h2>
      <p className="section-hint">This sets your filters. Change them any time in Browse.</p>
      <div className="filter-group" role="group" aria-label="Track">
        <span className="filter-name">Track</span>
        <div className="filter-chips">
          {[...LEVELS, 'mixed' as const].map((l) => (
            <Chip key={l} pressed={level === l} onClick={() => setLevel(l)}>
              {l === 'mixed' ? 'Mix of all' : LEVEL_LABEL[l]}
            </Chip>
          ))}
        </div>
        <p className="placement-track" aria-live="polite">
          {TRACK_HINT[level]}
        </p>
      </div>
      <div className="filter-group" role="group" aria-label="Languages">
        <span className="filter-name">Languages (none = all)</span>
        <div className="filter-chips">
          {LANGS.map((l) => (
            <Chip key={l} pressed={langs.includes(l)} onClick={() => toggle(l)}>
              {LANG_LABEL[l]}
            </Chip>
          ))}
        </div>
      </div>
      <div className="field-actions">
        <button type="button" className="btn btn-primary" onClick={start}>
          Set my starting point
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => setPrefs({ onboarded: true })}>
          Skip
        </button>
      </div>
    </section>
  );
}

/** "Last time you missed X. Look for: ..." Only when the next exercise does not carry X. */
function WarmUp({ index, progress, nextId }: { index: SnippetMeta[]; progress: ProgressMap; nextId: string | null }) {
  const w = workoutWarmup(index, progress, nextId);
  if (!w) return null;
  return (
    <p className="warmup">
      <strong>Warm-up:</strong> last time you missed <GlossaryLink name={conceptName(w.concept)} />. Look for: <Cue text={w.lookFor} />
    </p>
  );
}

/** Start a workout of N, or follow the one in progress. */
export function WorkoutCard({ prefs, onStart, index, progress, nextId }: { prefs: Prefs; onStart: () => void; index: SnippetMeta[]; progress: ProgressMap; nextId: string | null }) {
  const w = prefs.workout;
  if (w && !w.finishedAt) {
    return (
      <section className="workout-card" aria-label="Workout">
        <p>
          <strong>{w.triage ? 'Triage' : 'Workout'}:</strong> {w.done.length} of {w.target} done.{w.triage ? ' Short snippets only: make the call, flag the line, reveal, move on.' : ''}
        </p>
        <WarmUp index={index} progress={progress} nextId={nextId} />
        <div className="field-actions">
          <button type="button" className="btn" onClick={onStart}>
            Continue workout
          </button>
          <button type="button" className="btn btn-quiet" onClick={endWorkout}>
            End it
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="workout-card" aria-label="Workout">
      <p>
        <strong>Workout:</strong> a few exercises in a row, then a summary of what you caught and missed.
        {w?.finishedAt && (
          <>
            {' '}
            <a href={hrefFor.workout}>See your last summary</a>.
          </>
        )}
      </p>
      <WarmUp index={index} progress={progress} nextId={nextId} />
      <div className="field-actions" role="group" aria-label="Start a workout">
        {WORKOUT_SIZES.map((n) => (
          <button
            key={n}
            type="button"
            className="btn"
            onClick={() => {
              startWorkout(n);
              onStart();
            }}
          >
            {n} exercises
          </button>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() => {
            startWorkout(10, true);
            onStart();
          }}
        >
          Triage 10 (short snippets)
        </button>
      </div>
    </section>
  );
}

export interface DueItem {
  key: string;
  href: string;
  /** Link text. For a re-test (an unrevealed snippet) this never names the concept. */
  label: string;
  /** One quiet line under the link. */
  meta: string;
  /** For a second pass: the concepts it brings back (revealed, so they may be named). */
  concepts?: string[];
}

export const DUE_MAX = 3;

/**
 * At most three things to review today, each with an action that works now: a sibling exercise
 * when the library has one for a due concept, else a second pass of the snippet where it was missed;
 * then "sure and wrong" snippets once enough exercises have passed since.
 */
export function dueItems(index: SnippetMeta[], progress: ProgressMap, prefs: Prefs): { items: DueItem[]; later: number } {
  const states = conceptStates(index, progress).filter((c) => c.level === 'review');
  const items: DueItem[] = [];
  const byKey = new Map<string, DueItem>();
  const add = (item: DueItem) => {
    const had = byKey.get(item.key);
    if (had) {
      if (item.concepts) had.concepts = [...new Set([...(had.concepts ?? []), ...item.concepts])];
      return;
    }
    byKey.set(item.key, item);
    items.push(item);
  };
  for (const c of states.filter((s) => s.due)) {
    const sibling = retestPick(index, progress, effectiveFilters(prefs), prefs.practiceMode, prefs.seed, c.concept);
    if (sibling) add({ key: `s:${sibling.id}`, href: hrefFor.exercise(sibling.id), label: 'A re-test is ready', meta: 'A new exercise, picked from what you missed.' });
    else if (c.missedOn) add({ key: `a:${c.missedOn.id}`, href: hrefFor.again(c.missedOn.id), label: `Second pass: ${c.missedOn.title}`, meta: 'No other exercise carries it yet, so re-read this one cold.', concepts: [c.concept] });
  }
  for (const m of secondPassOffers(index, progress)) {
    add({ key: `a:${m.id}`, href: hrefFor.again(m.id), label: `Second pass: ${m.title}`, meta: 'You were sure and wrong here. Worth a cold re-read.' });
  }
  return { items: items.slice(0, DUE_MAX), later: states.filter((s) => !s.due).length };
}

/** "Due for review": never an item without an action. */
export function DueForReview({ index, progress, prefs }: { index: SnippetMeta[]; progress: ProgressMap; prefs: Prefs }) {
  const { items, later } = dueItems(index, progress, prefs);
  if (items.length === 0 && later === 0) return null;
  return (
    <section className="retest due" aria-labelledby="due-heading">
      <h2 id="due-heading" className="section-label">
        Due for review
      </h2>
      {items.length > 0 && (
        <ul className="due-list">
          {items.map((it) => (
            <li key={it.key}>
              <a className="due-link" href={it.href}>
                {it.label}
              </a>
              <span className="due-meta">
                {it.concepts && it.concepts.length > 0 && (
                  <>
                    {it.concepts.map((c, i) => (
                      <span key={c}>
                        {i > 0 && ', '}
                        <GlossaryLink name={conceptName(c)} />
                      </span>
                    ))}
                    {' · '}
                  </>
                )}
                {it.meta}
              </span>
            </li>
          ))}
        </ul>
      )}
      {later > 0 && (
        <p className="section-hint">
          {later} missed {later === 1 ? 'concept comes' : 'concepts come'} back after a few more exercises. Next exercise brings {later === 1 ? 'it' : 'each'} back without saying which one is the re-test.
        </p>
      )}
    </section>
  );
}

interface NamedRate {
  /** Row label in "All numbers". */
  row: string;
  /** Phrase for a sentence: "Strongest: <phrase>, ..." */
  phrase: string;
  rate: Rate;
}

function namedRates(s: Skills): NamedRate[] {
  return [
    { row: 'Bugs called as bugs', phrase: 'spotting bugs', rate: s.byKind.bug },
    { row: 'Smells called as smells', phrase: 'naming smells', rate: s.byKind.smell },
    { row: 'Clean code approved', phrase: 'approving clean code', rate: s.byKind.clean },
    { row: 'Right before any question', phrase: 'calling it before any question', rate: s.unaided },
    { row: 'Main findings caught', phrase: 'catching the main finding', rate: { hits: s.findings.caught + s.findings.partly / 2, total: s.findings.total } },
  ];
}

/** The three sentences: strongest rate, weakest rate, calibration. */
export function reviewingSentences(s: Skills): string[] {
  const eligible = namedRates(s).filter((r) => r.rate.total >= MIN_FOR_PERCENT);
  const ratio = (r: NamedRate) => r.rate.hits / r.rate.total;
  const out: string[] = [];
  if (eligible.length === 0) {
    out.push(`Your strongest and weakest show once a rate has ${MIN_FOR_PERCENT} calls behind it.`);
  } else {
    const sorted = [...eligible].sort((a, b) => ratio(b) - ratio(a) || b.rate.total - a.rate.total);
    const best = sorted[0]!;
    out.push(`Strongest: ${best.phrase}, ${rateText(best.rate)}.`);
    const worst = sorted[sorted.length - 1]!;
    if (sorted.length > 1 && ratio(worst) < ratio(best)) out.push(`Weakest: ${worst.phrase}, ${rateText(worst.rate)}.`);
    else if (sorted.length > 1) out.push('No rate stands out as weakest yet.');
    else out.push(`Too few calls yet to name a weakest rate.`);
  }
  const sure = s.calibration.sure;
  const guess = s.calibration.guess;
  if (sure.total === 0) out.push('Say how sure you are with each call to see how well your confidence matches.');
  else {
    let text = `When you said Sure, you were right ${rateText(sure)}`;
    if (guess.total > 0) text += `; when you said Guess, ${rateText(guess)}`;
    out.push(`${text}.`);
  }
  return out;
}

/** Detection rates in place of points: three sentences, with the full table folded. */
export function SkillPanel({ index, progress }: { index: SnippetMeta[]; progress: ProgressMap }) {
  const s = computeSkills(index, progress);
  const calls = s.byKind.bug.total + s.byKind.smell.total + s.byKind.clean.total;
  if (calls === 0 && s.findings.total === 0) return null;
  const sentences = reviewingSentences(s);
  return (
    <section className="skills" aria-labelledby="skills-heading">
      <h2 id="skills-heading" className="section-label">
        Your reviewing
      </h2>
      <ul className="reviewing-lines">
        {sentences.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <details className="fold">
        <summary>All numbers</summary>
        <p className="section-hint">From your calls before each reveal{s.uncounted > 0 ? `. ${s.uncounted} skipped or practice-mode ${s.uncounted === 1 ? 'call is' : 'calls are'} left out` : ''}. Percentages show from {MIN_FOR_PERCENT} calls up.</p>
        <table className="accuracy-table skills-table">
          <tbody>
            {namedRates(s).map((r) => (
              <tr key={r.row}>
                <th scope="row">{r.row}</th>
                <td>{rateText(r.rate)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">False alarms (lower is better)</th>
              <td>{s.falseAlarms.total === 0 ? 'none yet' : `${s.falseAlarms.hits} of ${s.falseAlarms.total} clean snippets flagged`}</td>
            </tr>
            {(['sure', 'leaning', 'guess'] as const)
              .filter((c) => s.calibration[c].total > 0)
              .map((c) => (
                <tr key={c}>
                  <th scope="row">Right when you said {c === 'sure' ? 'Sure' : c === 'leaning' ? 'Leaning' : 'Guess'}</th>
                  <td>{rateText(s.calibration[c])}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

/** Concept states as words (never a score), and caught / met per skill path. */
export function ConceptsPanel({ index, progress }: { index: SnippetMeta[]; progress: ProgressMap }) {
  const states = conceptStates(index, progress);
  if (states.length === 0) return null;
  const count = (l: 'solid' | 'review' | 'met') => states.filter((s) => s.level === l).length;
  const paths = pathProgress(index, progress);
  return (
    <section className="skills concepts" aria-labelledby="concepts-heading">
      <h2 id="concepts-heading" className="section-label">
        Concepts
      </h2>
      <p className="concepts-line">
        <a href={hrefFor.glossary}>
          {count('solid')} solid · {count('review')} in review · {count('met')} met
        </a>
      </p>
      {paths.length > 0 && (
        <ul className="path-rows" aria-label="Skill paths">
          {paths.map((p) => (
            <li key={p.path}>
              <span className="path-name">{pathLabel(p.path)}</span>
              <span className="path-value">
                caught {p.caught} of {p.met}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Meter({ label, tally }: { label: string; tally: Tally }) {
  const share = tally.total === 0 ? 0 : Math.round((tally.revealed / tally.total) * 100);
  return (
    <li className="meter">
      <div className="meter-row">
        <span className="meter-label">{label}</span>
        <span className="meter-value">
          {tally.revealed} of {tally.total}
        </span>
      </div>
      <div className="meter-track" role="progressbar" aria-label={`${label} reviewed`} aria-valuemin={0} aria-valuemax={tally.total} aria-valuenow={tally.revealed}>
        <div className="meter-fill" style={{ width: `${share}%` }} />
      </div>
    </li>
  );
}

/** How much of the library has been revealed, and question accuracy by topic (revealed only). Folded. */
export function LibraryCoverage({ index, progress }: { index: SnippetMeta[]; progress: ProgressMap }) {
  const groups = progressByGroup(index, progress);
  const accuracy = accuracyByTopic(index, progress);
  return (
    <details className="fold coverage">
      <summary>Library coverage</summary>
      <div className="progress-grid">
        <section aria-labelledby="by-track">
          <h2 id="by-track" className="section-label">
            Progress by track
          </h2>
          <ul className="meters">
            {LEVELS.map((l) => (
              <Meter key={l} label={LEVEL_LABEL[l]} tally={groups.levels[l]} />
            ))}
          </ul>
        </section>
        <section aria-labelledby="by-lang">
          <h2 id="by-lang" className="section-label">
            Progress by language
          </h2>
          <ul className="meters">
            {LANGS.map((l) => (
              <Meter key={l} label={LANG_LABEL[l]} tally={groups.langs[l]} />
            ))}
          </ul>
        </section>
      </div>
      {accuracy.length > 0 && (
        <section aria-labelledby="by-topic" className="accuracy">
          <h2 id="by-topic" className="section-label">
            Question accuracy by topic
          </h2>
          <p className="section-hint">Counts answers on snippets you have revealed. Your calls say more about your reviewing than these do.</p>
          <table className="accuracy-table">
            <thead>
              <tr>
                <th scope="col">Topic</th>
                <th scope="col">Correct</th>
                <th scope="col">Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {accuracy.map((row) => (
                <tr key={row.topic}>
                  <th scope="row">{TOPIC_LABEL[row.topic]}</th>
                  <td>
                    {row.correct} of {row.graded}
                  </td>
                  <td>{row.graded < MIN_FOR_PERCENT ? '–' : `${Math.round((row.correct / row.graded) * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </details>
  );
}

/** "Today": how many exercises were revealed since midnight on this device. */
export function todayCount(progress: ProgressMap, now = new Date()): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  return Object.values(progress).filter((p) => p.status === 'revealed' && !p.reset && (p.revealedAt ?? '') >= start).length;
}
