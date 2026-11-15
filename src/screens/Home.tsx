// Home: start the next exercise in one tap, then what is due, then a short picture of your reviewing.
// Order: placement (first run) -> Next exercise -> Continue -> Due for review -> Workout -> Your
// reviewing -> Concepts and paths -> Library coverage (folded).
// SPOILER RULE: rows and cards here show neutral fields only. Concepts, paths and topics come from
// revealed snippets (see HomeSections.tsx); filter chips show what the learner set in practice mode.
import { useEffect, useMemo } from 'react';
import { ConceptsPanel, DueForReview, LibraryCoverage, Placement, SkillPanel, todayCount, WorkoutCard } from '../components/HomeSections';
import { GlossaryLink } from '../components/GlossaryLink';
import { MAIN_ID, TopNav } from '../components/ui';
import { prefetchSnippet } from '../lib/data';
import { useDocumentTitle, useShortcuts } from '../lib/hooks';
import { KIND_LABEL, LANG_LABEL, LENGTH_LABEL, LEVEL_LABEL, pathLabel, STATUS_LABEL, TOPIC_LABEL } from '../lib/labels';
import { matchesBaseFilters, pickContinueList, pickNext } from '../lib/library';
import { effectiveFilters, getPrefs, setPrefs, usePrefs, type Filters } from '../lib/prefs';
import { hrefFor, navigate } from '../lib/router';
import { useProgress } from '../progress/state';
import type { SnippetMeta } from '../types';

function filterChips(f: Filters, practiceMode: boolean): string[] {
  return [
    ...f.langs.map((v) => LANG_LABEL[v]),
    ...f.levels.map((v) => LEVEL_LABEL[v]),
    ...f.lengths.map((v) => LENGTH_LABEL[v]),
    ...(practiceMode ? [...f.topics.map((v) => TOPIC_LABEL[v]), ...f.kinds.map((v) => KIND_LABEL[v]), ...f.paths.map(pathLabel)] : []),
  ];
}

export function Home({ index }: { index: SnippetMeta[] }) {
  useDocumentTitle('');
  const prefs = usePrefs();
  const progress = useProgress();
  const next = useMemo(() => pickNext(index, progress, effectiveFilters(prefs), prefs.practiceMode, prefs.seed, undefined, { focus: prefs.focus }), [index, progress, prefs]);
  const today = todayCount(progress);
  const go = () => next && navigate(hrefFor.exercise(next.id));
  // After starting a workout the filters may have changed (Triage is short snippets only): pick afresh.
  const startNext = () => {
    const p = getPrefs();
    const pick = pickNext(index, progress, effectiveFilters(p), p.practiceMode, p.seed, undefined, { focus: p.focus });
    if (pick) navigate(hrefFor.exercise(pick.id));
  };
  const resume = useMemo(() => pickContinueList(index, progress, 3), [index, progress]);
  const chips = filterChips(prefs.filters, prefs.practiceMode);
  const matching = useMemo(() => index.filter((m) => matchesBaseFilters(m, prefs.filters, prefs.practiceMode)), [index, prefs.filters, prefs.practiceMode]);
  const fresh = matching.filter((m) => !progress[m.id]).length;
  const started = matching.filter((m) => progress[m.id]?.status === 'opened').length;
  const ignoredStatus = prefs.filters.statuses.map((s) => STATUS_LABEL[s]);

  useShortcuts({ n: go });

  // The snippet behind the big button is fetched ahead of the tap.
  useEffect(() => prefetchSnippet(next?.id), [next?.id]);

  return (
    <div className="page">
      <TopNav current="home" />
      <main className="page-main home" id={MAIN_ID} tabIndex={-1}>
        <h1>Home</h1>
        {!prefs.onboarded && index.length > 0 && <Placement />}
        <section className="next-card" aria-label="Next exercise">
          <p className="eyebrow">Read first. Judge second.</p>
          <button type="button" className="btn btn-primary btn-xl" disabled={!next} onClick={go}>
            Next exercise
          </button>
          <p className="next-sub">
            {index.length === 0
              ? 'The library is empty.'
              : matching.length === 0
                ? 'No snippets match your filters.'
                : fresh > 0
                  ? `${fresh} new ${fresh === 1 ? 'snippet matches' : 'snippets match'} your filters.`
                  : next
                    ? `No new snippets match your filters. Next exercise returns to the ${started === 1 ? 'one' : started} you started but did not reveal.`
                    : 'You have revealed every snippet that matches your filters.'}
          </p>
          <div className="filter-summary">
            <span className="filter-summary-label">Filters</span>
            {chips.length === 0 ? (
              <span className="chip-static">Whole library</span>
            ) : (
              <ul className="chip-list" aria-label="Current filters">
                {chips.map((c) => (
                  <li key={c} className="chip-static">
                    {c}
                  </li>
                ))}
              </ul>
            )}
            <a className="text-link" href={hrefFor.browse}>
              Change
            </a>
          </div>
          {prefs.focus && (
            <p className="next-note">
              More like this: <GlossaryLink name={prefs.focus} />. Next exercise prefers snippets with it.{' '}
              <button type="button" className="text-link" onClick={() => setPrefs({ focus: null })}>
                Stop
              </button>
            </p>
          )}
          {today > 0 && <p className="next-note">Today: {today} reviewed.</p>}
          {ignoredStatus.length > 0 && <p className="next-note">Next exercise picks snippets you have not revealed, new ones first, so the status filter is not applied here.</p>}
        </section>

        {resume.length > 0 && (
          <section className="continue" aria-labelledby="continue-heading">
            <h2 id="continue-heading" className="section-label">
              Continue
            </h2>
            <ul className="continue-list">
              {resume.map((m) => (
                <li key={m.id}>
                  <a className="continue-card" href={hrefFor.exercise(m.id)}>
                    <span className="continue-title">{m.title}</span>
                    <span className="continue-meta">
                      {LANG_LABEL[m.lang]} · {LEVEL_LABEL[m.level]} · {m.lines} lines · started, not revealed
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <DueForReview index={index} progress={progress} prefs={prefs} />
        <WorkoutCard prefs={prefs} onStart={startNext} index={index} progress={progress} nextId={next?.id ?? null} />
        <SkillPanel index={index} progress={progress} />
        <ConceptsPanel index={index} progress={progress} />
        <LibraryCoverage index={index} progress={progress} />
      </main>
    </div>
  );
}
