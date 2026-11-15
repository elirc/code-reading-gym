// The exercise screen: read, make a call (and optionally comment and answer), reveal.
//
// SPOILER RULE for this file: before reveal, only the neutral fields (title, lang, level, lines,
// estMinutes, context, code, question prompts/options) and the level's generic reading checks may be
// rendered. Kind, topic, tags, headline, smells, bug class, key idea, review comments and the write-up
// are rendered solely by <RevealPanel> and the reveal announcement, which exist only when progress says
// the snippet is revealed. Answer correctness is not computed, stored or exported before reveal either.
// The one opt-in exception is practice mode, which shows the kind before reading.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { CODE_REGION_ID, CodeView } from '../components/CodeView';
import { QuestionsPanel } from '../components/Questions';
import { PrPanel } from '../components/PrPanel';
import { draftReady, YourReview, type FlagDraft } from '../components/YourReview';
import { RevealPanel, VERDICT_HEADING_ID, type RevealTab } from '../components/Reveal';
import { ReadingChecks, readChecksPref } from '../components/ReadingChecks';
import { Html, Icon, MAIN_ID, Pill, SkipLink, Tabs, TopNav, tabPanelProps } from '../components/ui';
import { loadSnippet, prefetchSnippet } from '../lib/data';
import { useDocumentTitle, useIsDesktop, useMediaQuery, useShortcuts } from '../lib/hooks';
import { KIND_LABEL, KIND_TONE, LANG_LABEL, LEVEL_LABEL } from '../lib/labels';
import { countCarrying, filterSnippets, matchesBaseFilters, neighbours, pickContinueList, pickNext } from '../lib/library';
import { conceptName, conceptsOf, conceptStates, history, pastNoteFor, primaryConcept, retestQueue } from '../lib/learning';
import { copyText } from '../lib/clipboard';
import { GlossaryLink } from '../components/GlossaryLink';
import { countWorkoutReveal, effectiveFilters, effectiveReveal, PANE_MAX, PANE_MIN, setPrefs, usePrefs } from '../lib/prefs';
import { checkAnswer, formatLines, hasMissedQuestion, hasValue, MAX_LINE_PICKS, toDraft, toStoredValue } from '../lib/questions';
import { hrefFor, navigate } from '../lib/router';
import { browseFilters, isFromList, setFromList, setSearchQuery, setSessionStatus, useSearchQuery, useSessionStatus } from '../lib/session';
import { ensureOpened, gradeAnswers, gradeShort, lockAnswer, moveFlagUp, removeFlag, revealSnippet, saveFlag, setBookmark, setCall, setCheck, setNote, unlockAnswer, useProgress } from '../progress/state';
import { isAnswered, liveFlags, type Confidence } from '../progress/types';
import type { ProgressMap } from '../progress/types';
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

/** The end of a revealed exercise: the next pick, snippets left half-done, and missed questions to revisit. */
interface WhatNextProps {
  meta: SnippetMeta;
  index: SnippetMeta[];
  nextPick: SnippetMeta | null;
  resume: SnippetMeta[];
  missed: number;
  onNext: () => void;
  workoutDone: boolean;
  /** False on a phone, where the fixed bar already shows Next exercise. */
  showNext: boolean;
}

/**
 * One sentence on when this snippet's primary concept comes back, from the re-test schedule.
 * Only rendered after reveal, so naming the concept gives nothing away.
 */
function ReturnLine({ meta, index, progress }: { meta: SnippetMeta; index: SnippetMeta[]; progress: ProgressMap }) {
  const concept = primaryConcept(meta);
  if (!concept) return null;
  const st = conceptStates(index, progress).find((c) => c.concept === concept);
  if (!st) return null;
  const name = <GlossaryLink name={conceptName(concept)} />;
  if (st.level === 'solid') return <p className="what-next-return">{name} is solid now. It comes back only if you miss it later.</p>;
  if (st.level === 'met') return <p className="what-next-return">{name} comes back only if you miss it later.</p>;
  // In review. With no unrevealed snippet carrying it, the re-test is a second pass on one already seen.
  const pass = countCarrying(index, progress, concept) === 0 ? ', as a second pass, since no other exercise carries it yet' : '';
  if (st.due) return <p className="what-next-return">{name} is due for a re-test now{pass}.</p>;
  const n = st.exercisesUntilDue;
  return (
    <p className="what-next-return">
      {name} comes back in about {n} {n === 1 ? 'exercise' : 'exercises'}
      {pass}.
    </p>
  );
}

function WhatNext({ meta, index, nextPick, resume, missed, onNext, workoutDone, showNext }: WhatNextProps) {
  const progress = useProgress();
  const prefs = usePrefs();
  const [copied, setCopied] = useState('');
  // "More like this": the concepts this snippet carries, with how many unrevealed snippets share each.
  const like = conceptsOf(meta)
    .map((c) => ({ c, n: countCarrying(index, progress, c) }))
    .filter((x) => x.n > 0);
  // Was this a re-test? A concept of this snippet that the learner had missed on an earlier one.
  const hist = history(index, progress);
  const at = hist.findIndex((m) => m.id === meta.id);
  const retested = at > 0 ? retestQueue(hist.slice(0, at), progress).find((c) => conceptsOf(meta).includes(c.concept)) : undefined;
  const share = async () => {
    const url = `${window.location.href.split('#')[0]}${hrefFor.exercise(meta.id)}`;
    setCopied((await copyText(url)) ? 'Link copied. It opens the exercise unrevealed.' : `Copy this link: ${url}`);
  };
  const reviewMissed = () => {
    // A filter for this visit only: the saved Browse filters are left as the learner set them.
    setSessionStatus(['missed']);
    navigate(hrefFor.browse);
  };
  return (
    <section className="what-next" aria-labelledby="what-next-heading">
      <h2 id="what-next-heading" className="section-label">
        What next
      </h2>
      <ReturnLine meta={meta} index={index} progress={progress} />
      {retested && (
        <p className="what-next-hint">
          This was a re-test of <GlossaryLink name={conceptName(retested.concept)} />, which you missed on <a href={hrefFor.exercise(retested.missedOn.id)}>{retested.missedOn.title}</a>.
        </p>
      )}
      {workoutDone && (
        <p className="what-next-hint">
          That finishes your workout. <a href={hrefFor.workout}>See the summary</a>.
        </p>
      )}
      <div className="what-next-actions">
        {nextPick ? (
          showNext && (
            <button type="button" className="btn btn-primary" onClick={onNext}>
              Next exercise
            </button>
          )
        ) : (
          <p className="what-next-hint">You have revealed every snippet that matches your filters.</p>
        )}
        {missed > 0 && (
          <button type="button" className="btn" onClick={reviewMissed}>
            Revisit missed questions ({missed})
          </button>
        )}
        <a className="btn" href={hrefFor.browse}>
          Browse the library
        </a>
        <button type="button" className="btn btn-quiet" onClick={() => void share()}>
          Copy link
        </button>
      </div>
      <p className="note-status" role="status">
        {copied}
      </p>
      {like.length > 0 && (
        <div className="more-like">
          <p className="what-next-hint">More like this. It picks from snippets you have not revealed, so it tells you their topic.</p>
          <div className="filter-chips">
            {like.map(({ c, n }) => (
              <button key={c} type="button" className="chip" aria-pressed={prefs.focus === c} onClick={() => setPrefs({ focus: prefs.focus === c ? null : c })}>
                {conceptName(c)} ({n})
              </button>
            ))}
          </div>
        </div>
      )}
      {resume.length > 0 && (
        <>
          <p className="what-next-hint">Started, not revealed:</p>
          <ul className="continue-list">
            {resume.map((m) => (
              <li key={m.id}>
                <a className="continue-card" href={hrefFor.exercise(m.id)}>
                  <span className="continue-title">{m.title}</span>
                  <span className="continue-meta">
                    {LANG_LABEL[m.lang]} · {LEVEL_LABEL[m.level]} · {m.lines} lines
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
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
  const [reviewOpen, setReviewOpen] = useState(false);
  const [needCall, setNeedCall] = useState(false);
  const [flagDraft, setFlagDraft] = useState<FlagDraft | null>(null);
  const reviewBtn = useRef<HTMLButtonElement>(null);
  const shortTimers = useRef<Record<string, number>>({});
  const [activeQ, setActiveQ] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [phoneTab, setPhoneTab] = useState<PhoneTab>('review');
  const [revealTab, setRevealTab] = useState<RevealTab>('review');
  const [justRevealed, setJustRevealed] = useState(false);
  // Triage workouts reveal short (verdict, key idea, main finding). Decided when the exercise opens, so
  // the reveal that finishes the workout stays short too; "Full review" opens the rest.
  const [shortReveal, setShortReveal] = useState(() => effectiveReveal(prefs) === 'short');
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
  // The list Browse shows: saved filters plus any status set for this visit ("Revisit missed").
  const sessionStatus = useSessionStatus();
  const listFilters = useMemo(() => browseFilters(prefs, sessionStatus), [prefs, sessionStatus]);
  const { list, searchApplied } = useMemo(() => {
    const filtered = filterSnippets(index, progress, listFilters, prefs.practiceMode, query);
    if (query.trim() === '' || filtered.some((m) => m.id === id)) return { list: filtered, searchApplied: query.trim() !== '' };
    return { list: filterSnippets(index, progress, listFilters, prefs.practiceMode, ''), searchApplied: false };
  }, [index, progress, listFilters, prefs.practiceMode, query, id]);
  const { prev, next } = useMemo(() => neighbours(index, list, id), [index, list, id]);
  const nextPick = useMemo(() => pickNext(index, progress, effectiveFilters(prefs), prefs.practiceMode, prefs.seed, id, { focus: prefs.focus }), [index, progress, prefs, prefs.practiceMode, prefs.seed, id, prefs.focus]);
  const fromList = useMemo(() => isFromList(), []);
  const [workoutDone, setWorkoutDone] = useState(false);
  const openedAt = useRef(Date.now());
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!prefs.interview || revealed) return;
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - openedAt.current) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [prefs.interview, revealed]);
  // "How to read this" starts open for the first few exercises at a level (generic per level: no spoiler).
  const revealedAtLevel = useMemo(() => index.filter((m) => m.level === meta.level && progress[m.id]?.status === 'revealed').length, [index, progress, meta.level]);
  const resume = useMemo(() => (revealed ? pickContinueList(index, progress, 2, id) : []), [revealed, index, progress, id]);
  const missed = useMemo(
    () => (revealed ? index.filter((m) => hasMissedQuestion(progress[m.id]) && matchesBaseFilters(m, prefs.filters, prefs.practiceMode)).length : 0),
    [revealed, index, progress, prefs.filters, prefs.practiceMode],
  );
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

  // Answers save as they change (no "Lock in"). Only the value is stored: whether it is right is
  // worked out at reveal, not before. Typed answers save after a pause, and on reveal.
  const persistAnswer = useCallback(
    (q: Question, value: unknown) => {
      if (hasValue(q, value)) lockAnswer(id, q.id, toStoredValue(q, value));
      else unlockAnswer(id, q.id);
    },
    [id],
  );
  const onDraft = useCallback(
    (q: Question, value: unknown) => {
      if (revealed) return;
      setDrafts((d) => ({ ...d, [q.id]: value }));
      window.clearTimeout(shortTimers.current[q.id]);
      if (q.type === 'short') shortTimers.current[q.id] = window.setTimeout(() => persistAnswer(q, value), 400);
      else persistAnswer(q, value);
    },
    [revealed, persistAnswer],
  );
  useEffect(() => {
    const timers = shortTimers.current;
    return () => Object.values(timers).forEach((t) => window.clearTimeout(t));
  }, []);
  const onGrade = (q: Question, correct: boolean) => gradeAnswers(id, { [q.id]: correct }, true);
  const onGradePoints = (q: Question, points: number[], total: number) => gradeShort(id, q.id, points, total);

  // ---- your review: the call and the learner's own comments ----
  const call = p?.call;
  const flags = useMemo(() => liveFlags(p), [p]);
  // In practice mode the kind is on screen, so the call is not a cold read.
  const primed = prefs.practiceMode;
  const onCall = (kind: 'bug' | 'smell' | 'clean', confidence: Confidence | undefined) => {
    const helped = questions.some((x) => isAnswered(answers[x.id]));
    setCall(id, kind, confidence, { helped, primed, ...(prefs.interview ? { seconds: (Date.now() - openedAt.current) / 1000 } : {}) });
    setNeedCall(false);
  };
  const saveDraft = () => {
    if (!draftReady(flagDraft)) return;
    saveFlag(id, flagDraft.key, { start: Math.min(...flagDraft.lines), end: Math.max(...flagDraft.lines), severity: flagDraft.severity, text: flagDraft.text.trim() });
    setFlagDraft(null);
  };
  const closeReview = useCallback(() => {
    setReviewOpen(false);
    setFlagDraft(null);
    reviewBtn.current?.focus();
  }, []);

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
    else {
      setReviewOpen(false);
      setFlagDraft(null);
      setQuestionsOpen(true);
    }
  };
  const openReview = () => {
    if (!snippet || revealed) return;
    setQuestionsOpen(false);
    setReviewOpen(true);
  };

  /** Reveal asks for a call first: without one it opens "Your review" instead. */
  const reveal = () => {
    if (!snippet || revealed) return;
    if (!call) {
      setNeedCall(true);
      openReview();
      return;
    }
    doReveal();
  };
  const skipAndReveal = () => {
    if (!snippet || revealed) return;
    setCall(id, 'skip', undefined, {});
    doReveal();
  };
  const doReveal = () => {
    if (!snippet || revealed) return;
    for (const t of Object.values(shortTimers.current)) window.clearTimeout(t);
    const final: Record<string, { value: unknown; correct?: boolean }> = {};
    for (const q of questions) {
      const locked = answers[q.id];
      let value: unknown;
      if (isAnswered(locked)) value = locked.value;
      // Answers save as they change; a typed answer still waiting for its pause counts too (A10: a
      // half-ticked multi-select is the answer if the learner reveals with it).
      else if (hasValue(q, draftOf(q))) value = toStoredValue(q, draftOf(q));
      else continue;
      final[q.id] = { value, correct: checkAnswer(q, value) };
    }
    revealSnippet(id, final);
    setWorkoutDone(countWorkoutReveal(id));
    setQuestionsOpen(false);
    setReviewOpen(false);
    setFlagDraft(null);
    setPhoneTab('review');
    setRevealTab('review');
    setJustRevealed(true);
  };

  const go = (m: SnippetMeta | null) => m && navigate(hrefFor.exercise(m.id));
  /** Next exercise is a fresh pick, not a step through a list. */
  const goNextPick = () => {
    setFromList(false);
    go(nextPick);
  };
  useShortcuts({
    r: reveal,
    c: () => (reviewOpen ? closeReview() : openReview()),
    q: toggleQuestions,
    n: goNextPick,
    // Previous / next only mean something when the exercise was opened from a list.
    j: () => fromList && go(next),
    k: () => fromList && go(prev),
  });

  // Line questions: tapping lines in the original view builds the answer (at most MAX_LINE_PICKS).
  const q = questions[activeQ];
  const lineQuestionOpen = questionsOpen && !revealed && q?.type === 'line';
  const flagPicking = reviewOpen && !revealed && flagDraft !== null;
  const selecting = lineQuestionOpen || flagPicking;
  const selectedLines = useMemo(() => {
    if (flagPicking) return flagDraft!.lines;
    if (!lineQuestionOpen || !q) return undefined;
    const d = draftOf(q);
    return Array.isArray(d) ? (d as number[]) : [];
  }, [flagPicking, flagDraft, lineQuestionOpen, q, draftOf]);
  const onToggleLine = (line: number, extend: boolean) => {
    if (flagPicking && flagDraft) {
      // A comment covers one contiguous range: a tap stretches it to the tapped line; tapping a
      // line already in it starts the range over from that line (or clears a one-line range).
      const cur = flagDraft.lines;
      let picked: number[];
      if (cur.length === 0) picked = [line];
      else if (cur.includes(line) && !extend) picked = cur.length === 1 ? [] : [line];
      else {
        const lo = Math.min(cur[0]!, line);
        const hi = Math.max(cur[cur.length - 1]!, line);
        picked = hi - lo + 1 > 20 ? [line] : Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
      }
      setFlagDraft({ ...flagDraft, lines: picked });
      return;
    }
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
  const sheetOpen = (questionsOpen || reviewOpen) && !revealed && !isDesktop;
  // After reveal the context has done its job: on a phone it folds away to give the review the room.
  const contextCollapsed = contextMode === 'closed' || (contextMode === 'auto' && (sheetOpen || (revealed && !isDesktop)));
  const layout = !revealed ? 'ex-reading' : isDesktop ? 'ex-split' : 'ex-tabbed';
  const showQuestionsBtn = snippet !== null && questions.length > 0 && !revealed;
  const yourReviewButton = snippet !== null && !revealed && (
    <button ref={reviewBtn} type="button" className={`btn${call ? '' : ' btn-primary'}`} aria-expanded={reviewOpen} onClick={() => (reviewOpen ? closeReview() : openReview())}>
      {call ? 'Your review' : 'Your call'}
    </button>
  );

  const questionsButton = showQuestionsBtn && (
    <button ref={questionsBtn} type="button" className="btn" aria-expanded={questionsOpen} onClick={toggleQuestions}>
      Questions ({questions.length})
    </button>
  );
  // Reveal cannot be undone. It is the filled button only once a call exists and no sheet is open.
  const revealButton = snippet !== null && !revealed && (
    <button type="button" className={`btn${sheetOpen || !call ? ' btn-outline' : ' btn-primary'}`} onClick={reveal}>
      Reveal review
    </button>
  );
  const nextButton =
    revealed &&
    (nextPick ? (
      <button type="button" className="btn btn-primary" onClick={goNextPick}>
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
              {yourReviewButton}
              {questionsButton}
              {revealButton}
              {nextButton}
            </>
          )}
          {fromList && (
            <>
              <button type="button" className="icon-btn" aria-label="Previous in list" disabled={!prev} onClick={() => go(prev)}>
                <Icon name="prev" />
              </button>
              <button type="button" className="icon-btn" aria-label="Next in list" disabled={!next} onClick={() => go(next)}>
                <Icon name="next" />
              </button>
            </>
          )}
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
            {prefs.interview && !revealed && (
              <span className="ex-timer" role="timer" aria-label={`Time spent: ${Math.floor(elapsed / 60)} minutes ${elapsed % 60} seconds`}>
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
              </span>
            )}
            {prefs.workout && !prefs.workout.finishedAt && (
              <span className="ex-workout">
                Workout {Math.min(prefs.workout.done.length + (prefs.workout.done.includes(id) ? 0 : 1), prefs.workout.target)} of {prefs.workout.target}
              </span>
            )}
            {prefs.practiceMode && !revealed && <Pill tone={KIND_TONE[meta.kind]}>{KIND_LABEL[meta.kind]}</Pill>}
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
          <div className="ex-context" id="ex-context">
            <p>{snippet.contextHtml ? <Html html={snippet.contextHtml} /> : snippet.context}</p>
            {snippet.pr && <PrPanel snippet={snippet} />}
          </div>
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
        <main className={`ex-body${(questionsOpen || reviewOpen) && !revealed ? ' has-questions' : ''}`} ref={splitRef} style={layout === 'ex-split' ? { ['--pane' as string]: `${pane}%` } : undefined} {...(tabbed ? tabPanelProps('ex', phoneTab) : {})}>
          {/*
            ONE original-code container for the whole life of the exercise. It is the first child in
            every layout, so reveal and tab switches never remount it: scroll position and highlighted
            lines survive. On the tabbed layout it is parked (kept in layout, invisible) while another
            tab shows.
          */}
          <div key="code" className="ex-code" hidden={tabbed && phoneTab !== 'code'}>
            {/* On a phone the list steps aside while a sheet is open, so the code stays readable above it. */}
            {!revealed && (isDesktop || !(questionsOpen || reviewOpen)) && <ReadingChecks level={meta.level} revealedAtLevel={revealedAtLevel} pref={readChecksPref(prefs)} compact={!isDesktop} />}
            <CodeView html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} title={snippet.title} selecting={selecting} selected={selectedLines} onToggleLine={onToggleLine} files={snippet.files} />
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
              onClose={closeQuestions}
              inOrder={snippet.questionsInOrder === true}
              noCall={!call}
            />
          )}
          {!revealed && reviewOpen && (
            <YourReview
              key="your-review"
              variant={isDesktop ? 'side' : 'sheet'}
              call={call}
              onCall={onCall}
              flags={flags}
              draft={flagDraft}
              onDraft={setFlagDraft}
              onSaveDraft={saveDraft}
              onRemoveFlag={(key) => removeFlag(id, key)}
              ranked={prefs.interview}
              onMoveUp={(key) => moveFlagUp(id, key)}
              onEditFlag={(key, f) => setFlagDraft({ key, lines: Array.from({ length: f.end - f.start + 1 }, (_, i) => f.start + i), severity: f.severity, text: f.text })}
              needCall={needCall}
              onReveal={reveal}
              onSkip={skipAndReveal}
              onClose={closeReview}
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
                onGradePoints={onGradePoints}
                onCheck={(index, mark) => setCheck(id, index, mark)}
                onNote={(note: string) => setNote(id, note)}
                focusVerdict={justRevealed}
                tab={isDesktop ? revealTab : phoneTab === 'writeup' ? 'writeup' : 'review'}
                onFullReview={shortReveal ? () => setShortReveal(false) : undefined}
                pastNote={(() => {
                  const past = pastNoteFor(meta, index, progress);
                  return past ? { meta: past.meta, note: past.note, conceptName: conceptName(past.concept) } : null;
                })()}
                onTab={isDesktop ? setRevealTab : undefined}
                after={<WhatNext meta={meta} index={index} nextPick={nextPick} resume={resume} missed={missed} onNext={goNextPick} showNext={isDesktop} workoutDone={workoutDone || (prefs.workout?.finishedAt !== undefined && prefs.workout.done[prefs.workout.done.length - 1] === id)} />}
              />
            </div>
          )}
        </main>
      )}

      {!isDesktop && snippet && (
        <div className="ex-bar">
          {yourReviewButton}
          {questionsButton}
          {revealButton}
          {nextButton}
        </div>
      )}
    </div>
  );
}
