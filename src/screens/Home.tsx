// Home: start the next exercise in one tap.
// SPOILER RULE: rows and cards here show neutral fields only. Topic names appear only in the
// accuracy table, which is built from revealed snippets, and in filter chips the learner set in practice mode.
import { useEffect, useMemo } from 'react';
import { MAIN_ID, TopNav } from '../components/ui';
import { prefetchSnippet } from '../lib/data';
import { useDocumentTitle } from '../lib/hooks';
import { KIND_LABEL, LANG_LABEL, LENGTH_LABEL, LEVEL_LABEL, STATUS_LABEL, TOPIC_LABEL } from '../lib/labels';
import { accuracyByTopic, matchesBaseFilters, pickContinue, pickNext, progressByGroup, type Tally } from '../lib/library';
import { usePrefs, type Filters } from '../lib/prefs';
import { hrefFor, navigate } from '../lib/router';
import { useProgress } from '../progress/state';
import { LANGS, LEVELS, type SnippetMeta } from '../types';

function filterChips(f: Filters, practiceMode: boolean): string[] {
  return [
    ...f.langs.map((v) => LANG_LABEL[v]),
    ...f.levels.map((v) => LEVEL_LABEL[v]),
    ...f.lengths.map((v) => LENGTH_LABEL[v]),
    ...(practiceMode ? [...f.topics.map((v) => TOPIC_LABEL[v]), ...f.kinds.map((v) => KIND_LABEL[v])] : []),
  ];
}

function Meter({ label, tally }: { label: string; tally: Tally }) {
  const pct = tally.total === 0 ? 0 : Math.round((tally.revealed / tally.total) * 100);
  return (
    <li className="meter">
      <div className="meter-row">
        <span className="meter-label">{label}</span>
        <span className="meter-value">
          {tally.revealed} of {tally.total}
        </span>
      </div>
      <div className="meter-track" role="progressbar" aria-label={`${label} reviewed`} aria-valuemin={0} aria-valuemax={tally.total} aria-valuenow={tally.revealed}>
        <div className="meter-fill" style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

export function Home({ index }: { index: SnippetMeta[] }) {
  useDocumentTitle('');
  const prefs = usePrefs();
  const progress = useProgress();
  const next = useMemo(() => pickNext(index, progress, prefs.filters, prefs.practiceMode, prefs.seed), [index, progress, prefs.filters, prefs.practiceMode, prefs.seed]);
  const resume = useMemo(() => pickContinue(index, progress), [index, progress]);
  const groups = useMemo(() => progressByGroup(index, progress), [index, progress]);
  const accuracy = useMemo(() => accuracyByTopic(index, progress), [index, progress]);
  const chips = filterChips(prefs.filters, prefs.practiceMode);
  const matching = useMemo(() => index.filter((m) => matchesBaseFilters(m, prefs.filters, prefs.practiceMode)), [index, prefs.filters, prefs.practiceMode]);
  const unread = matching.filter((m) => !progress[m.id]).length;
  const ignoredStatus = prefs.filters.statuses.map((s) => STATUS_LABEL[s]);

  // The snippet behind the big button is fetched ahead of the tap.
  useEffect(() => prefetchSnippet(next?.id), [next?.id]);

  return (
    <div className="page">
      <TopNav current="home" />
      <main className="page-main home" id={MAIN_ID} tabIndex={-1}>
        <h1>Home</h1>
        <section className="next-card" aria-label="Next exercise">
          <p className="eyebrow">Read first. Judge second.</p>
          <button type="button" className="btn btn-primary btn-xl" disabled={!next} onClick={() => next && navigate(hrefFor.exercise(next.id))}>
            Next exercise
          </button>
          <p className="next-sub">
            {index.length === 0
              ? 'The library is empty.'
              : next
                ? `${unread} unread ${unread === 1 ? 'snippet matches' : 'snippets match'} your filters.`
                : matching.length === 0
                  ? 'No snippets match your filters.'
                  : 'You have opened every snippet that matches your filters.'}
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
          {ignoredStatus.length > 0 && <p className="next-note">Next exercise always picks an unread snippet, so the status filter is not applied here.</p>}
        </section>

        {resume && (
          <a className="continue-card" href={hrefFor.exercise(resume.id)}>
            <span className="eyebrow">Continue</span>
            <span className="continue-title">{resume.title}</span>
            <span className="continue-meta">
              {LANG_LABEL[resume.lang]} · {LEVEL_LABEL[resume.level]} · {resume.lines} lines · opened, not revealed
            </span>
          </a>
        )}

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
            <p className="section-hint">Counts answers on snippets you have revealed.</p>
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
                    <td>{Math.round((row.correct / row.graded) * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </div>
  );
}
