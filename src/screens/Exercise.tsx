// The exercise screen: read, optionally answer, reveal.
//
// SPOILER RULE for this file: before reveal, only the neutral fields (title, lang, level, lines,
// estMinutes, context, code, question prompts/options) may be rendered. Kind, topic, tags, headline,
// smells, bug class, review comments and the write-up are rendered solely by <RevealPanel> and the
// reveal announcement, which exist only when progress says the snippet is revealed. Answer
// correctness is not computed, stored or exported before reveal either. The one opt-in exception is
// the "show kind before reading" setting.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CODE_REGION_ID, CodeView } from '../components/CodeView';
import { QuestionsPanel } from '../components/Questions';
import { RevealPanel, VERDICT_HEADING_ID, type RevealTab } from '../components/Reveal';
import { Html, Icon, MAIN_ID, Pill, SkipLink, Tabs, TopNav, tabPanelProps } from '../components/ui';
import { loadSnippet, prefetchSnippet } from '../lib/data';
import { useDocumentTitle, useIsDesktop, useMediaQuery, useShortcuts } from '../lib/hooks';
import { KIND_LABEL, KIND_TONE, LANG_LABEL, LEVEL_LABEL } from '../lib/labels';
import { filterSnippets, neighbours, pickNext } from '../lib/library';
import { PANE_MAX, PANE_MIN, setPrefs, usePrefs } from '../lib/prefs';
import { checkAnswer, formatLines, hasValue, MAX_LINE_PICKS, toDraft, toStoredValue } from '../lib/questions';
import { hrefFor, navigate } from '../lib/router';
import { setSearchQuery, useSearchQuery } from '../lib/session';
import { ensureOpened, gradeAnswers, lockAnswer, revealSnippet, setBookmark, setNote, unlockAnswer, useProgress } from '../progress/state';
import { isAnswered } from '../progress/types';
import type { Question, Snippet, SnippetMeta } from '../types';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; snippet: Snippet };
type PhoneTab = 'code' | RevealTab;
type ContextMode = 'auto' | 'open' | 'closed';

export function NotFound({ what }: { what: string }) {
  useDocumentTitle('Not found');
  return (
    <div className="page">
      <TopNav current="none" />
      <main className="page-main state-card" id={MAIN_ID} tabIndex={-1}>
        <h1>{what}</h1>
        <p>Nothing is wrong on your side. The link may be old, or the library may have changed since it was made.</p>
        <p className="state-actions">
          <a className="btn btn-primary" href={hrefFor.browse}>
            Browse the library
          </a>
          <a className="btn" href={hrefFor.home}>
            Go home
          </a>
        </p>
      </main>
    </div>
  );
}

export function Exercise({ id, index }: { id: string; index: SnippetMeta[] }) {
  const meta = useMemo(() => index.find((m) => m.id === id), [index, id]);
  if (!meta) return <NotFound what="That exercise does not exist" />;
  return <ExerciseView key={meta.id} meta={meta} index={index} />;
}

function ExerciseView({ meta, index }: { meta: SnippetMeta; index: SnippetMeta[] }) {
  const id = meta.id;
  const prefs = usePrefs();
  const progress = useProgress();
  const query = useSearchQuery();
  const isDesktop = useIsDesktop();
  // Short viewports scroll as a page (see app.css), so the question sheet sits below all the code.
  const shortViewport = useMediaQuery('(max-height: 520px)');
  const p = progress[id];
  const revealed = p?.status === 'revealed';

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [activeQ, setActiveQ] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [phoneTab, setPhoneTab] = useState<PhoneTab>('review');
  const [revealTab, setRevealTab] = useState<RevealTab>('review');
  const [justRevealed, setJustRevealed] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [contextMode, setContextMode] = useState<ContextMode>('auto');
  const questionsBtn = useRef<HTMLButtonElement>(null);
  const splitRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lastLine = useRef<number | null>(null);

  // Only the neutral title ever reaches document.title.
  useDocumentTitle(meta.title);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    loadSnippet(id).then(
      (snippet) => {
        if (!live) return;
        setLoad({ status: 'ready', snippet });
        ensureOpened(id); // first visit only; opening an existing record writes nothing
      },
      () => live && setLoad({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  const snippet = load.status === 'ready' ? load.snippet : null;
  const questions = useMemo(() => snippet?.questions ?? [], [snippet]);
  const answers = useMemo(() => p?.answers ?? {}, [p?.answers]);

  // Previous / next within the current filtered list. A search left over from Browse only applies
  // while this snippet is part of its results; otherwise it would silently disable the arrows.
  const { list, searchApplied } = useMemo(() => {
    const filtered = filterSnippets(index, progress, prefs.filters, prefs.practiceMode, query);
    if (query.trim() === '' || filtered.some((m) => m.id === id)) return { list: filtered, searchApplied: query.trim() !== '' };
    return { list: filterSnippets(index, progress, prefs.filters, prefs.practiceMode, ''), searchApplied: false };
  }, [index, progress, prefs.filters, prefs.practiceMode, query, id]);
  const { prev, next } = useMemo(() => neighbours(index, list, id), [index, list, id]);
  const nextPick = useMemo(() => pickNext(index, progress, prefs.filters, prefs.practiceMode, prefs.seed, id), [index, progress, prefs.filters, prefs.practiceMode, prefs.seed, id]);
  useEffect(() => {
    prefetchSnippet(next?.id);
    prefetchSnippet(nextPick?.id);
  }, [next?.id, nextPick?.id]);

  // Answers that reached a revealed record without a verdict (locked on another device, revealed
  // here or there) are checked now. Same change time, so every device converges on one record.
  useEffect(() => {
    if (!revealed || questions.length === 0) return;
    const grades: Record<string, boolean> = {};
    for (const q of questions) {
      const a = answers[q.id];
      if (!isAnswered(a) || a.correct !== undefined) continue;
      const verdict = checkAnswer(q, a.value);
      if (verdict !== undefined) grades[q.id] = verdict;
    }
    if (Object.keys(grades).length > 0) gradeAnswers(id, grades, false);
  }, [revealed, questions, answers, id]);

  const draftOf = useCallback((q: Question): unknown => (q.id in drafts ? drafts[q.id] : toDraft(q, answers[q.id])), [drafts, answers]);
  const onDraft = useCallback((q: Question, value: unknown) => setDrafts((d) => ({ ...d, [q.id]: value })), []);
  const canLock = useCallback((q: Question) => hasValue(q, draftOf(q)), [draftOf]);

  // Lock-in stores the value only. Whether it is right is worked out at reveal, not before.
  const onLock = (q: Question) => {
    if (revealed || !hasValue(q, draftOf(q))) return;
    lockAnswer(id, q.id, toStoredValue(q, draftOf(q)));
  };
  const onUnlock = (q: Question) => {
    if (revealed) return;
    setDrafts((d) => ({ ...d, [q.id]: toDraft(q, answers[q.id]) }));
    unlockAnswer(id, q.id);
  };
  const onGrade = (q: Question, correct: boolean) => gradeAnswers(id, { [q.id]: correct }, true);

  const closeQuestions = useCallback(() => {
    setQuestionsOpen(false);
    questionsBtn.current?.focus();
  }, []);
  const toggleQuestions = () => {
    if (!snippet || questions.length === 0) return;
    if (revealed) {
      setPhoneTab('review');
      setRevealTab('review');
      return;
    }
    if (questionsOpen) closeQuestions();
    else setQuestionsOpen(true);
  };

  const reveal = () => {
    if (!snippet || revealed) return;
    const final: Record<string, { value: unknown; correct?: boolean }> = {};
    for (const q of questions) {
      const locked = answers[q.id];
      let value: unknown;
      if (isAnswered(locked)) value = locked.value;
      // A complete draft counts even without "Lock in". A multi-select draft does not: there is no
      // telling a finished selection from a half-ticked one, so it stays "not answered".
      else if (q.type !== 'multi' && hasValue(q, draftOf(q))) value = toStoredValue(q, draftOf(q));
      else continue;
      final[q.id] = { value, correct: checkAnswer(q, value) };
    }
    revealSnippet(id, final);
    setQuestionsOpen(false);
    setPhoneTab('review');
    setRevealTab('review');
    setJustRevealed(true);
  };

  const go = (m: SnippetMeta | null) => m && navigate(hrefFor.exercise(m.id));
  useShortcuts({
    r: reveal,
    q: toggleQuestions,
    j: () => go(next),
    k: () => go(prev),
  });

  // Line questions: tapping lines in the original view builds the answer (at most MAX_LINE_PICKS).
  const q = questions[activeQ];
  const lineQuestionOpen = questionsOpen && !revealed && q?.type === 'line';
  const selecting = lineQuestionOpen && q !== undefined && !isAnswered(answers[q.id]);
  const selectedLines = useMemo(() => {
    if (!lineQuestionOpen || !q) return undefined;
    const d = draftOf(q);
    return Array.isArray(d) ? (d as number[]) : [];
  }, [lineQuestionOpen, q, draftOf]);
  const onToggleLine = (line: number, extend: boolean) => {
    if (!q || !selecting) return;
    const cur = new Set(Array.isArray(draftOf(q)) ? (draftOf(q) as number[]) : []);
    if (extend && lastLine.current !== null) {
      const step = lastLine.current <= line ? 1 : -1;
      for (let n = lastLine.current; n !== line + step && cur.size < MAX_LINE_PICKS; n += step) cur.add(n);
    } else if (cur.has(line)) cur.delete(line);
    else if (cur.size < MAX_LINE_PICKS) cur.add(line);
    lastLine.current = line;
    onDraft(q, [...cur].sort((a, b) => a - b));
  };

  // Desktop split: drag or arrow keys; the width is a device preference.
  const pane = dragWidth ?? prefs.paneWidth;
  const clampPane = (n: number) => Math.min(PANE_MAX, Math.max(PANE_MIN, Math.round(n)));
  const onSplitDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragWidth(prefs.paneWidth);
  };
  const onSplitMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragWidth === null || !splitRef.current) return;
    const rect = splitRef.current.getBoundingClientRect();
    if (rect.width > 0) setDragWidth(clampPane(((rect.right - e.clientX) / rect.width) * 100));
  };
  const onSplitUp = () => {
    if (dragWidth === null) return;
    setPrefs({ paneWidth: dragWidth });
    setDragWidth(null);
  };
  const onSplitKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const to = e.key === 'ArrowLeft' ? prefs.paneWidth + 2 : e.key === 'ArrowRight' ? prefs.paneWidth - 2 : e.key === 'Home' ? PANE_MAX : e.key === 'End' ? PANE_MIN : null;
    if (to === null) return;
    e.preventDefault();
    setPrefs({ paneWidth: clampPane(to) });
  };

  const bookmarked = p?.bookmarked === true;
  const tabbed = revealed && !isDesktop;
  const sheetOpen = questionsOpen && !revealed && !isDesktop;
  const contextCollapsed = contextMode === 'closed' || (contextMode === 'auto' && sheetOpen);
  const layout = !revealed ? 'ex-reading' : isDesktop ? 'ex-split' : 'ex-tabbed';
  const showQuestionsBtn = snippet !== null && questions.length > 0 && !revealed;

  const questionsButton = showQuestionsBtn && (
    <button ref={questionsBtn} type="button" className="btn" aria-expanded={questionsOpen} onClick={toggleQuestions}>
      Questions ({questions.length})
    </button>
  );
  // While the sheet is open on a phone, "Lock in answer" is the only filled button: Reveal sits
  // right under it and cannot be undone, so it drops to the outline style there.
  const revealButton = snippet !== null && !revealed && (
    <button type="button" className={`btn${sheetOpen ? ' btn-outline' : ' btn-primary'}`} onClick={reveal}>
      Reveal review
    </button>
  );
  const nextButton =
    revealed &&
    (nextPick ? (
      <button type="button" className="btn btn-primary" onClick={() => go(nextPick)}>
        Next exercise
      </button>
    ) : (
      <a className="btn" href={hrefFor.browse}>
        Back to browse
      </a>
    ));

  const changePhoneTab = (t: PhoneTab) => {
    setJustRevealed(false); // a tab switch must not pull focus back to the verdict
    setPhoneTab(t);
  };

  return (
    <div className={`ex ${layout}`}>
      <div className="skip-links">
        <SkipLink targetId={CODE_REGION_ID} before={() => tabbed && changePhoneTab('code')}>
          Skip to code
        </SkipLink>
        {revealed && snippet && (
          <SkipLink targetId={VERDICT_HEADING_ID} before={() => tabbed && phoneTab === 'code' && changePhoneTab('review')}>
            Skip to review
          </SkipLink>
        )}
      </div>
      <header className="ex-head">
        <a className="icon-btn" href={hrefFor.browse} aria-label="Back to browse">
          <Icon name="back" />
        </a>
        <div className="ex-title">
          <h1 ref={titleRef} tabIndex={-1}>
            {meta.title}
          </h1>
        </div>
        <div className="ex-actions">
          {isDesktop && (
            <>
              {questionsButton}
              {revealButton}
              {nextButton}
            </>
          )}
          <button type="button" className="icon-btn" aria-label="Previous in list" disabled={!prev} onClick={() => go(prev)}>
            <Icon name="prev" />
          </button>
          <button type="button" className="icon-btn" aria-label="Next in list" disabled={!next} onClick={() => go(next)}>
            <Icon name="next" />
          </button>
          <button type="button" className="icon-btn" aria-label="Bookmark" aria-pressed={bookmarked} onClick={() => setBookmark(id, !bookmarked)}>
            <Icon name="bookmark" filled={bookmarked} />
          </button>
        </div>
      </header>

      <div className={`ex-sub${contextCollapsed ? ' is-collapsed' : ''}`}>
        <div className="ex-sub-row">
          <p className="ex-meta">
            <span>{LANG_LABEL[meta.lang]}</span>
            <span>{LEVEL_LABEL[meta.level]}</span>
            <span>{meta.lines} lines</span>
            <span>about {meta.estMinutes} min</span>
            {prefs.showKind && !revealed && <Pill tone={KIND_TONE[meta.kind]}>{KIND_LABEL[meta.kind]}</Pill>}
          </p>
          {searchApplied && (
            <span className="search-chip">
              <span className="search-chip-text">
                Search: <q>{query.trim()}</q>
              </span>
              <button type="button" className="search-chip-clear" aria-label="Clear search" onClick={() => setSearchQuery('')}>
                <Icon name="close" />
              </button>
            </span>
          )}
          {snippet && !isDesktop && (
            <button type="button" className="ex-context-toggle" aria-expanded={!contextCollapsed} aria-controls="ex-context" onClick={() => setContextMode(contextCollapsed ? 'open' : 'closed')}>
              {contextCollapsed ? 'Show context' : 'Hide context'}
            </button>
          )}
        </div>
        {snippet && (
          <p className="ex-context" id="ex-context">
            {snippet.contextHtml ? <Html html={snippet.contextHtml} /> : snippet.context}
          </p>
        )}
      </div>

      {/* Exists before reveal (empty) so that the announcement is spoken when it fills. */}
      <p className="sr-only" role="status">
        {revealed && justRevealed && snippet ? `Review revealed: ${KIND_LABEL[snippet.kind]}. ${snippet.headline}` : ''}
      </p>

      {load.status === 'loading' && (
        <main className="ex-state" aria-busy="true">
          <p role="status">Loading the code…</p>
        </main>
      )}
      {load.status === 'error' && (
        <main className="ex-state state-card">
          <h2>This exercise did not load</h2>
          <p>The connection may have dropped, or the file for this exercise is damaged. Your progress is safe.</p>
          <p className="state-actions">
            <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
            <a className="btn" href={hrefFor.browse}>
              Back to browse
            </a>
          </p>
        </main>
      )}

      {snippet && tabbed && (
        <Tabs
          idBase="ex"
          label="Exercise views"
          tabs={[
            { id: 'code', label: 'Code' },
            { id: 'review', label: 'Review' },
            { id: 'writeup', label: 'Write-up' },
          ]}
          active={phoneTab}
          onChange={changePhoneTab}
        />
      )}

      {/*
        On a short viewport a line question would otherwise mean scrolling up to tap lines and back
        down to read the prompt and see what is picked. This bar stays at the top while scrolling.
      */}
      {snippet && shortViewport && lineQuestionOpen && q && (
        <div className="line-bar" role="status">
          <span className="line-bar-prompt">
            <Html html={q.prompt} />
          </span>
          <span className="line-bar-picked">
            {selectedLines && selectedLines.length > 0 ? `Picked: line ${formatLines(selectedLines)}` : isAnswered(answers[q.id]) ? 'Answer locked in' : `Tap lines to pick (up to ${MAX_LINE_PICKS})`}
          </span>
        </div>
      )}

      {snippet && (
        <main className={`ex-body${questionsOpen && !revealed ? ' has-questions' : ''}`} ref={splitRef} style={layout === 'ex-split' ? { ['--pane' as string]: `${pane}%` } : undefined} {...(tabbed ? tabPanelProps('ex', phoneTab) : {})}>
          {/*
            ONE original-code container for the whole life of the exercise. It is the first child in
            every layout, so reveal and tab switches never remount it: scroll position and highlighted
            lines survive. On the tabbed layout it is parked (kept in layout, invisible) while another
            tab shows.
          */}
          <div key="code" className="ex-code" hidden={tabbed && phoneTab !== 'code'}>
            <CodeView html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} title={snippet.title} selecting={selecting} selected={selectedLines} onToggleLine={onToggleLine} />
          </div>
          {!revealed && questionsOpen && (
            <QuestionsPanel
              key="questions"
              variant={isDesktop ? 'side' : 'sheet'}
              questions={questions}
              active={activeQ}
              onActive={setActiveQ}
              answers={answers}
              draftOf={draftOf}
              onDraft={onDraft}
              onLock={onLock}
              onUnlock={onUnlock}
              canLock={canLock}
              onClose={closeQuestions}
            />
          )}
          {revealed && isDesktop && (
            <div
              key="splitter"
              className={`splitter${dragWidth !== null ? ' is-dragging' : ''}`}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the review pane"
              aria-valuemin={PANE_MIN}
              aria-valuemax={PANE_MAX}
              aria-valuenow={pane}
              tabIndex={0}
              onPointerDown={onSplitDown}
              onPointerMove={onSplitMove}
              onPointerUp={onSplitUp}
              onPointerCancel={onSplitUp}
              onKeyDown={onSplitKey}
            />
          )}
          {revealed && (isDesktop || phoneTab !== 'code') && (
            <div key="reveal" className="ex-reveal">
              <RevealPanel
                snippet={snippet}
                progress={p}
                onGrade={onGrade}
                onNote={(note: string) => setNote(id, note)}
                focusVerdict={justRevealed}
                tab={isDesktop ? revealTab : phoneTab === 'writeup' ? 'writeup' : 'review'}
                onTab={isDesktop ? setRevealTab : undefined}
              />
            </div>
          )}
        </main>
      )}

      {!isDesktop && snippet && (
        <div className="ex-bar">
          {questionsButton}
          {revealButton}
          {nextButton}
        </div>
      )}
    </div>
  );
}
