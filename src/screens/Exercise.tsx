// The exercise screen: read, optionally answer, reveal.
//
// SPOILER RULE for this file: before reveal, only the neutral fields (title, lang, level, lines,
// estMinutes, context, code, question prompts/options) may be rendered. Kind, topic, tags, headline,
// smells, bug class, review comments and the write-up are rendered solely by <RevealPanel>, which is
// mounted only when progress says the snippet is revealed. The one opt-in exception is the
// "show kind before reading" setting.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CodeView } from '../components/CodeView';
import { QuestionsPanel } from '../components/Questions';
import { RevealPanel, type RevealTab } from '../components/Reveal';
import { Icon, Pill, Tabs, TopNav, tabPanelProps } from '../components/ui';
import { loadSnippet, prefetchSnippet } from '../lib/data';
import { useDocumentTitle, useIsDesktop, useShortcuts } from '../lib/hooks';
import { KIND_LABEL, KIND_TONE, LANG_LABEL, LEVEL_LABEL } from '../lib/labels';
import { filterSnippets, neighbours, pickNext } from '../lib/library';
import { PANE_MAX, PANE_MIN, setPrefs, usePrefs } from '../lib/prefs';
import { hasValue, isShortValue, toAnswerRecord, toDraft } from '../lib/questions';
import { hrefFor, navigate } from '../lib/router';
import { useSearchQuery } from '../lib/session';
import { updateProgress, useProgress } from '../progress/state';
import type { Question, Snippet, SnippetMeta } from '../types';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; snippet: Snippet };
type PhoneTab = 'code' | RevealTab;

export function NotFound({ what }: { what: string }) {
  useDocumentTitle('Not found');
  return (
    <div className="page">
      <TopNav current="none" />
      <main className="page-main state-card">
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
  const questionsBtn = useRef<HTMLButtonElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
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
        updateProgress(id, {}); // creates the "opened" record, or refreshes the last-visit time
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

  // Previous / next within the current filtered list, and the next unread pick.
  const list = useMemo(() => filterSnippets(index, progress, prefs.filters, prefs.practiceMode, query), [index, progress, prefs.filters, prefs.practiceMode, query]);
  const { prev, next } = useMemo(() => neighbours(index, list, id), [index, list, id]);
  const nextPick = useMemo(() => pickNext(index, progress, prefs.filters, prefs.practiceMode, prefs.seed, id), [index, progress, prefs.filters, prefs.practiceMode, prefs.seed, id]);
  useEffect(() => {
    prefetchSnippet(next?.id);
    prefetchSnippet(nextPick?.id);
  }, [next?.id, nextPick?.id]);

  const draftOf = useCallback((q: Question): unknown => (q.id in drafts ? drafts[q.id] : toDraft(q, answers[q.id])), [drafts, answers]);
  const onDraft = useCallback((q: Question, value: unknown) => setDrafts((d) => ({ ...d, [q.id]: value })), []);
  const canLock = useCallback((q: Question) => hasValue(q, draftOf(q)), [draftOf]);

  const onLock = (q: Question) => {
    if (!hasValue(q, draftOf(q))) return;
    updateProgress(id, (prevP) => ({ answers: { ...prevP?.answers, [q.id]: toAnswerRecord(q, draftOf(q)) } }));
  };
  const onUnlock = (q: Question) => {
    setDrafts((d) => ({ ...d, [q.id]: toDraft(q, answers[q.id]) }));
    updateProgress(id, (prevP) => {
      const rest = { ...prevP?.answers };
      delete rest[q.id];
      return { answers: rest };
    });
  };
  const onGrade = (q: Question, correct: boolean) => {
    updateProgress(id, (prevP) => {
      const cur = prevP?.answers?.[q.id];
      const text = cur && isShortValue(cur.value) ? cur.value.text : '';
      return { answers: { ...prevP?.answers, [q.id]: { correct, value: { text, graded: true } } } };
    });
  };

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
    // Complete drafts count as answers even if the learner did not press "Lock in".
    const all = { ...answers };
    for (const q of questions) {
      const d = draftOf(q);
      if (!all[q.id] && hasValue(q, d)) all[q.id] = toAnswerRecord(q, d);
    }
    updateProgress(id, { status: 'revealed', ...(Object.keys(all).length > 0 ? { answers: all } : {}) });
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

  // Line questions: tapping lines in the original view builds the answer.
  const q = questions[activeQ];
  const lineQuestionOpen = questionsOpen && !revealed && q?.type === 'line';
  const selecting = lineQuestionOpen && q !== undefined && answers[q.id] === undefined;
  const selectedLines = useMemo(() => {
    if (!lineQuestionOpen || !q) return undefined;
    const d = draftOf(q);
    return Array.isArray(d) ? (d as number[]) : [];
  }, [lineQuestionOpen, q, draftOf]);
  const onToggleLine = (line: number, extend: boolean) => {
    if (!q || !selecting) return;
    const cur = new Set(Array.isArray(draftOf(q)) ? (draftOf(q) as number[]) : []);
    if (extend && lastLine.current !== null) {
      for (let n = Math.min(lastLine.current, line); n <= Math.max(lastLine.current, line); n++) cur.add(n);
    } else if (cur.has(line)) cur.delete(line);
    else cur.add(line);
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
    const step = e.key === 'ArrowLeft' ? 2 : e.key === 'ArrowRight' ? -2 : 0;
    if (!step) return;
    e.preventDefault();
    setPrefs({ paneWidth: clampPane(prefs.paneWidth + step) });
  };

  const bookmarked = p?.bookmarked === true;
  const questionsLabel = `Questions (${questions.length})`;
  const showQuestionsBtn = snippet !== null && questions.length > 0 && !revealed;

  const questionsButton = showQuestionsBtn && (
    <button ref={questionsBtn} type="button" className="btn" aria-expanded={questionsOpen} onClick={toggleQuestions}>
      {questionsLabel}
    </button>
  );
  const revealButton = snippet !== null && !revealed && (
    <button type="button" className="btn btn-primary" onClick={reveal}>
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

  const code = snippet && (
    <CodeView html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} title={snippet.title} selecting={selecting} selected={selectedLines} onToggleLine={onToggleLine} />
  );
  const revealProps = snippet && {
    snippet,
    progress: p,
    onGrade,
    onNote: (note: string) => updateProgress(id, { note }),
    focusVerdict: justRevealed,
  };

  return (
    <div className={`ex${revealed ? ' is-revealed' : ''}`}>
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
          <button type="button" className="icon-btn" aria-label="Bookmark" aria-pressed={bookmarked} onClick={() => updateProgress(id, { bookmarked: !bookmarked })}>
            <Icon name="bookmark" filled={bookmarked} />
          </button>
        </div>
      </header>

      <div className="ex-sub">
        <p className="ex-meta">
          <span>{LANG_LABEL[meta.lang]}</span>
          <span>{LEVEL_LABEL[meta.level]}</span>
          <span>{meta.lines} lines</span>
          <span>about {meta.estMinutes} min</span>
          {prefs.showKind && !revealed && <Pill tone={KIND_TONE[meta.kind]}>{KIND_LABEL[meta.kind]}</Pill>}
        </p>
        {snippet && <p className="ex-context">{snippet.context}</p>}
      </div>

      {load.status === 'loading' && (
        <main className="ex-state" aria-busy="true">
          <p role="status">Loading the code…</p>
        </main>
      )}
      {load.status === 'error' && (
        <main className="ex-state state-card">
          <h2>This exercise did not load</h2>
          <p>The connection may have dropped. Your progress is safe.</p>
          <p className="state-actions">
            <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </p>
        </main>
      )}

      {snippet && revealProps && !revealed && (
        <main className={`ex-body ex-reading${questionsOpen ? ' has-questions' : ''}`}>
          <div className="ex-code">{code}</div>
          {questionsOpen && (
            <QuestionsPanel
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
        </main>
      )}

      {snippet && revealProps && revealed && isDesktop && (
        <main className="ex-body ex-split" ref={splitRef} style={{ ['--pane' as string]: `${pane}%` }}>
          <div className="ex-code">{code}</div>
          <div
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
          <div className="ex-reveal">
            <RevealPanel {...revealProps} tab={revealTab} onTab={setRevealTab} />
          </div>
        </main>
      )}

      {snippet && revealProps && revealed && !isDesktop && (
        <>
          <Tabs
            idBase="ex"
            label="Exercise views"
            tabs={[
              { id: 'code', label: 'Code' },
              { id: 'review', label: 'Review' },
              { id: 'writeup', label: 'Write-up' },
            ]}
            active={phoneTab}
            onChange={(t) => {
              setJustRevealed(false); // a tab switch must not pull focus back to the verdict
              setPhoneTab(t);
            }}
          />
          <main className="ex-body ex-tabbed" {...tabPanelProps('ex', phoneTab)}>
            {phoneTab === 'code' ? <div className="ex-code">{code}</div> : <div className="ex-reveal">{<RevealPanel {...revealProps} tab={phoneTab} />}</div>}
          </main>
        </>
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
