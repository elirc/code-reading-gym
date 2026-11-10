// Browse: find a specific snippet.
// SPOILER RULE: a row shows title, language, track, lines and status. The headline is added only for
// snippets the learner has revealed. Kind appears only when "show kind before reading" is on.
// Topic and kind filters are rendered only while practice mode is on.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Chip, Icon, MAIN_ID, Pill, Switch, TopNav } from '../components/ui';
import { useDocumentTitle, useIsDesktop } from '../lib/hooks';
import { KIND_LABEL, KIND_TONE, LANG_LABEL, LENGTH_LABEL, LEVEL_LABEL, STATUS_LABEL, TOPIC_LABEL } from '../lib/labels';
import { filterSnippets, statusOf } from '../lib/library';
import { EMPTY_FILTERS, LENGTHS, STATUS_FILTERS, setFilters, setPrefs, usePrefs, type Filters } from '../lib/prefs';
import { hrefFor } from '../lib/router';
import { setSearchQuery, takeSearchFocusRequest, useSearchQuery } from '../lib/session';
import { useProgress } from '../progress/state';
import type { ProgressMap } from '../progress/types';
import { KINDS, LANGS, LEVELS, TOPICS, type SnippetMeta } from '../types';

export const SEARCH_INPUT_ID = 'library-search';
/** Rows rendered at first and added per "Show more": the full library is 800 rows, too many for a slow phone at once. */
export const PAGE_SIZE = 60;
const SEARCH_DELAY_MS = 60;

function Group<K extends keyof Filters>({ name, field, values, labels, filters }: { name: string; field: K; values: Filters[K]; labels: Record<string, string>; filters: Filters }) {
  const selected = filters[field] as string[];
  const toggle = (v: string) => setFilters({ [field]: selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v] } as Partial<Filters>);
  return (
    <div className="filter-group" role="group" aria-label={name}>
      <span className="filter-name">{name}</span>
      <div className="filter-chips">
        {(values as string[]).map((v) => (
          <Chip key={v} pressed={selected.includes(v)} onClick={() => toggle(v)}>
            {labels[v]}
          </Chip>
        ))}
      </div>
    </div>
  );
}

const STATUS_TEXT = { new: 'New', read: 'Read', revealed: 'Revealed' } as const;

/**
 * The visible page of rows. Memoised so that a keystroke in the search box (which re-renders the
 * screen at once, before the deferred list catches up) does not touch the rows at all.
 * SPOILER RULE: see the note at the top of this file.
 */
const Rows = memo(function Rows({ shown, progress, showKind, practiceMode }: { shown: SnippetMeta[]; progress: ProgressMap; showKind: boolean; practiceMode: boolean }) {
  return (
    <ul className="rows">
      {shown.map((m) => {
        const p = progress[m.id];
        const status = statusOf(p);
        return (
          <li key={m.id}>
            <a className="row" href={hrefFor.exercise(m.id)}>
              <span className={`row-status status-${status}`}>
                <Icon name={status === 'revealed' ? 'check' : status === 'read' ? 'dot' : 'ring'} filled={status === 'read'} />
                <span className="sr-only">{STATUS_TEXT[status]}</span>
              </span>
              <span className="row-main">
                <span className="row-title">{m.title}</span>
                {status === 'revealed' && <span className="row-headline">{m.headline}</span>}
                <span className="row-meta">
                  {LANG_LABEL[m.lang]} · {LEVEL_LABEL[m.level]} · {m.lines} lines
                  <span aria-hidden="true"> · {STATUS_TEXT[status]}</span>
                </span>
              </span>
              {(showKind || (practiceMode && status === 'revealed')) && <Pill tone={KIND_TONE[m.kind]}>{KIND_LABEL[m.kind]}</Pill>}
              {p?.bookmarked && (
                <span className="row-bookmark">
                  <Icon name="bookmark" filled />
                  <span className="sr-only">Bookmarked</span>
                </span>
              )}
            </a>
          </li>
        );
      })}
    </ul>
  );
});


export function Browse({ index }: { index: SnippetMeta[] }) {
  useDocumentTitle('Browse');
  const prefs = usePrefs();
  const progress = useProgress();
  const query = useSearchQuery();
  const isDesktop = useIsDesktop();
  const searchRef = useRef<HTMLInputElement>(null);
  const f = prefs.filters;
  const activeCount = f.langs.length + f.levels.length + f.lengths.length + f.statuses.length + (prefs.practiceMode ? f.topics.length + f.kinds.length : 0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const showFilters = isDesktop || filtersOpen;

  useEffect(() => {
    if (takeSearchFocusRequest()) searchRef.current?.focus();
  }, []);

  // Typing stays instant: the input updates at once, the list follows a moment after the last
  // keystroke, and only one page of rows is in the DOM. (A plain short debounce rather than
  // useDeferredValue: under a throttled CPU the deferred render was starved for seconds.)
  const [deferredQuery, setDeferredQuery] = useState(query);
  useEffect(() => {
    if (query === deferredQuery) return;
    const timer = window.setTimeout(() => setDeferredQuery(query), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, deferredQuery]);
  const list = useMemo(() => filterSnippets(index, progress, f, prefs.practiceMode, deferredQuery), [index, progress, f, prefs.practiceMode, deferredQuery]);
  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [deferredQuery, f, prefs.practiceMode]);
  const shown = useMemo(() => list.slice(0, pages * PAGE_SIZE), [list, pages]);
  const remaining = list.length - shown.length;

  return (
    <div className="page">
      <TopNav current="browse" />
      <main className="page-main browse" id={MAIN_ID} tabIndex={-1}>
        <h1>Browse</h1>
        <div className="search">
          <Icon name="search" />
          <label htmlFor={SEARCH_INPUT_ID} className="sr-only">
            Search snippets
          </label>
          <input
            ref={searchRef}
            id={SEARCH_INPUT_ID}
            type="search"
            value={query}
            placeholder="Search titles"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="search-hint"
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <p id="search-hint" className="section-hint">
          Searches titles. Headlines and tags are searched only for snippets you have revealed.
        </p>

        <section className="filters" aria-label="Filters">
          {!isDesktop && (
            <button type="button" className="btn filters-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              Filters{activeCount > 0 ? ` (${activeCount} on)` : ''}
            </button>
          )}
          {showFilters && (
            <div className="filter-groups">
              <Group name="Language" field="langs" values={LANGS} labels={LANG_LABEL} filters={f} />
              <Group name="Track" field="levels" values={LEVELS} labels={LEVEL_LABEL} filters={f} />
              <Group name="Length" field="lengths" values={LENGTHS} labels={LENGTH_LABEL} filters={f} />
              <Group name="Status" field="statuses" values={STATUS_FILTERS} labels={STATUS_LABEL} filters={f} />
              <Switch checked={prefs.practiceMode} onChange={(v) => setPrefs({ practiceMode: v })} label="Practice mode" hint="Adds filters that give away what each exercise is about." />
              {prefs.practiceMode && (
                <>
                  <Group name="Topic" field="topics" values={TOPICS} labels={TOPIC_LABEL} filters={f} />
                  <Group name="Kind" field="kinds" values={KINDS} labels={KIND_LABEL} filters={f} />
                </>
              )}
              {activeCount > 0 && (
                <button type="button" className="btn btn-quiet" onClick={() => setFilters({ ...EMPTY_FILTERS })}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </section>

        <p className="result-count" role="status">
          {list.length} of {index.length} {index.length === 1 ? 'snippet' : 'snippets'}
        </p>

        {list.length === 0 ? (
          <div className="state-card">
            <p>No snippets match. Try fewer filters or a shorter search.</p>
          </div>
        ) : (
          <Rows shown={shown} progress={progress} showKind={prefs.showKind} practiceMode={prefs.practiceMode} />
        )}
        {remaining > 0 && (
          <p className="show-more">
            <button type="button" className="btn" onClick={() => setPages((n) => n + 1)}>
              Show {Math.min(PAGE_SIZE, remaining)} more
            </button>
            <span className="section-hint">
              Showing {shown.length} of {list.length}
            </span>
          </p>
        )}
      </main>
    </div>
  );
}
