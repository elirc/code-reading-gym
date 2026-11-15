// Workout summary: the exercises of the last workout, what each one taught, and one to keep.
// Only revealed snippets are listed, so kinds, headlines and key ideas here are no spoiler.
import { useState } from 'react';
import { GlossaryLink } from '../components/GlossaryLink';
import { Html, MAIN_ID, Pill, TopNav } from '../components/ui';
import { CALL_LABEL } from '../components/YourReview';
import { useDocumentTitle } from '../lib/hooks';
import { KIND_LABEL, KIND_TONE } from '../lib/labels';
import { conceptName, conceptsOf, countedCall, keyIdeaOf, outcome, workoutMinutes } from '../lib/learning';
import { startWorkout, usePrefs, WORKOUT_SIZES } from '../lib/prefs';
import { hrefFor, navigate } from '../lib/router';
import { setNote, useProgress } from '../progress/state';
import type { SnippetMeta } from '../types';

/** Plain text of inline HTML (for a note). */
function textOf(html: string): string {
  try {
    return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
  } catch {
    return html.replace(/<[^>]*>/g, '').trim();
  }
}

/** The note written when the learner picks a snippet to use this week. */
export function keepNote(m: SnippetMeta): string {
  const idea = keyIdeaOf(m);
  return `To use this week: ${idea ? textOf(idea) : m.headline}`;
}

export function WorkoutSummary({ index }: { index: SnippetMeta[] }) {
  useDocumentTitle('Workout');
  const prefs = usePrefs();
  const progress = useProgress();
  const [choice, setChoice] = useState<string | null>(null);
  const [kept, setKept] = useState<{ id: string; saved: boolean } | null>(null);
  const w = prefs.workout;
  const byId = new Map(index.map((m) => [m.id, m]));
  const done = (w?.done ?? []).map((id) => byId.get(id)).filter((m): m is SnippetMeta => m !== undefined && progress[m.id]?.status === 'revealed');
  const rows = done.map((m) => {
    const p = progress[m.id]!;
    const call = countedCall(p);
    const checks = Object.values(p.checks ?? {});
    return { m, p, call, o: outcome(m, p), caught: checks.filter((c) => c.mark !== 'missed').length, checked: checks.length };
  });
  const hits = rows.filter((r) => r.o === 'hit').length;
  const missedConcepts = [...new Set(rows.filter((r) => r.o === 'miss').flatMap((r) => conceptsOf(r.m)))];
  const minutes = w ? workoutMinutes(w.startedAt, done.map((m) => progress[m.id]!.revealedAt ?? progress[m.id]!.updatedAt)) : 0;

  const keep = () => {
    const m = choice ? byId.get(choice) : undefined;
    if (!m) return;
    const empty = (progress[m.id]?.note ?? '').trim() === '';
    if (empty) setNote(m.id, keepNote(m));
    setKept({ id: m.id, saved: empty });
  };
  const keptTitle = kept ? byId.get(kept.id)?.title : undefined;

  return (
    <div className="page">
      <TopNav current="none" />
      <main className="page-main workout" id={MAIN_ID} tabIndex={-1}>
        <h1>Workout summary</h1>
        {!w || rows.length === 0 ? (
          <p className="state-card">No workout yet. Start one from Home: a few exercises in a row, then this summary.</p>
        ) : (
          <>
            <p className="workout-lede">
              {rows.length} of {w.target} exercises{w.finishedAt ? '' : ' so far'}, about {minutes} min of reading. You got the main point of {hits} of {rows.length}.
            </p>
            <ol className="workout-rows">
              {rows.map(({ m, p, call, o, caught, checked }) => {
                const idea = keyIdeaOf(m);
                return (
                  <li key={m.id} className="workout-row">
                    <a href={hrefFor.exercise(m.id)} className="workout-title">
                      {m.title}
                    </a>
                    <span className="workout-facts">
                      <Pill tone={KIND_TONE[m.kind]}>{KIND_LABEL[m.kind]}</Pill>
                      <span>Your call: {call ? CALL_LABEL[call.kind] : p.call?.kind === 'skip' ? 'skipped' : 'not counted'}</span>
                      {checked > 0 && (
                        <span>
                          Findings caught: {caught} of {checked}
                        </span>
                      )}
                      <span className={o === 'hit' ? 'workout-hit' : o === 'miss' ? 'workout-miss' : ''}>{o === 'hit' ? 'Got it' : o === 'miss' ? 'Missed' : 'No call'}</span>
                    </span>
                    <span className="workout-headline">{m.headline}</span>
                    {idea && <Html html={idea} as="div" className="workout-keyidea" />}
                  </li>
                );
              })}
            </ol>
            {missedConcepts.length > 0 && (
              <section aria-labelledby="w-missed">
                <h2 id="w-missed" className="section-label">
                  Coming back for a re-test
                </h2>
                <p className="section-hint">
                  {missedConcepts.map((c, i) => (
                    <span key={c}>
                      {i > 0 && ', '}
                      <GlossaryLink name={conceptName(c)} />
                    </span>
                  ))}
                  . Each returns on a different snippet after a few exercises, or as a second pass from Home.
                </p>
              </section>
            )}
            <section className="workout-pick" aria-labelledby="w-pick">
              <fieldset>
                <legend id="w-pick">Which one will you use this week?</legend>
                <p className="section-hint">Pick one. It is saved as that exercise&rsquo;s note, unless you already wrote one there.</p>
                <div className="workout-choices">
                  {rows.map(({ m }) => (
                    <label key={m.id} className="workout-choice">
                      <input type="radio" name="workout-keep" value={m.id} checked={choice === m.id} onChange={() => setChoice(m.id)} />
                      <span>{m.title}</span>
                    </label>
                  ))}
                </div>
                <div className="field-actions">
                  <button type="button" className="btn" disabled={!choice} onClick={keep}>
                    Keep it as my note
                  </button>
                </div>
                <p className="notice" role="status">
                  {kept && keptTitle ? (kept.saved ? `Saved as your note on ${keptTitle}.` : `${keptTitle} already has a note, so it was left as it is.`) : ''}
                </p>
              </fieldset>
            </section>
          </>
        )}
        <div className="field-actions" role="group" aria-label="Start another workout">
          {WORKOUT_SIZES.map((n) => (
            <button
              key={n}
              type="button"
              className="btn"
              onClick={() => {
                startWorkout(n);
                navigate(hrefFor.home);
              }}
            >
              New workout of {n}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => {
              startWorkout(10, true);
              navigate(hrefFor.home);
            }}
          >
            New triage of 10
          </button>
          <a className="btn btn-quiet" href={hrefFor.home}>
            Home
          </a>
        </div>
      </main>
    </div>
  );
}
