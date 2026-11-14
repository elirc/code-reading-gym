// Questions before reveal (answers save as they change; no correctness shown) and results after reveal.
import { useEffect, useId, useRef } from 'react';
import { useShortcuts, type Shortcuts } from '../lib/hooks';
import { checkAnswer, formatLines, lineRanges, MAX_LINE_PICKS } from '../lib/questions';
import { isAnswered, type AnswerRecord } from '../progress/types';
import type { Question } from '../types';
import { MAX_SHORT_ANSWER } from '../progress/validate';
import { CharCounter, Html, Icon, Pill } from './ui';

export interface QuestionsPanelProps {
  questions: Question[];
  active: number;
  onActive: (i: number) => void;
  /** Saved answers from progress. */
  answers: Record<string, AnswerRecord>;
  draftOf: (q: Question) => unknown;
  /** Saves as it changes: there is no separate lock-in step. */
  onDraft: (q: Question, value: unknown) => void;
  onClose: () => void;
  /** Questions open one at a time: a later one is locked until the one before it is answered. */
  inOrder?: boolean;
  /** No call made yet: answering now marks the call as made with help, and the panel says so. */
  noCall?: boolean;
  /** 'sheet' docks at the bottom on phones; 'side' is the desktop panel. */
  variant: 'sheet' | 'side';
}

export function QuestionsPanel(props: QuestionsPanelProps) {
  const { questions, active, onActive, answers, draftOf, onDraft, onClose, variant, inOrder = false, noCall = false } = props;
  // In order: the first unanswered question is as far as the learner can go.
  const firstOpen = questions.findIndex((x) => !isAnswered(answers[x.id]));
  const reachable = (i: number) => !inOrder || firstOpen === -1 || i <= firstOpen;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const uid = useId();
  const q = questions[active] ?? questions[0];

  // Sheets and panels manage focus: move it in on open, hand it back on close (done by the opener).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const saved = q ? isAnswered(answers[q.id]) : false;
  const draft = q ? draftOf(q) : undefined;
  const toggleOption = (i: number) => {
    if (!q || (q.type !== 'mcq' && q.type !== 'multi')) return;
    if (q.type === 'mcq') return onDraft(q, i);
    const cur = Array.isArray(draft) ? (draft as number[]) : [];
    onDraft(q, cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]);
  };
  // 1-9 pick (or toggle) an option of the question on screen.
  const optionKeys: Shortcuts = {};
  if (q && (q.type === 'mcq' || q.type === 'multi')) q.options.slice(0, 9).forEach((_, i) => (optionKeys[String(i + 1)] = () => toggleOption(i)));
  useShortcuts(optionKeys);

  if (!q) return null;
  const answeredCount = questions.filter((x) => isAnswered(answers[x.id])).length;

  return (
    <section className={`qpanel qpanel-${variant}`} role="dialog" aria-modal="false" aria-labelledby={`${uid}-title`}>
      <header className="qpanel-head">
        <h2 id={`${uid}-title`} ref={headingRef} tabIndex={-1}>
          Questions
        </h2>
        <span className="qpanel-count">
          {answeredCount} of {questions.length} answered
        </span>
        <button type="button" className="icon-btn" aria-label="Close questions" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {questions.length > 1 && (
        <div className="qsteps" role="group" aria-label="Choose a question">
          {questions.map((x, i) => (
            <button key={x.id} type="button" className="qstep" disabled={!reachable(i)} title={reachable(i) ? undefined : 'Answer the questions before this one first'} aria-pressed={i === active} aria-label={`Question ${i + 1}${isAnswered(answers[x.id]) ? ', answered' : ''}`} onClick={() => onActive(i)}>
              {i + 1}
              {isAnswered(answers[x.id]) && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
      <div className="qbody" key={q.id}>
        {noCall && <p className="qhint q-nocall">Answering first counts your call as made with help.</p>}
        <p className="qprompt" id={`${uid}-prompt`}>
          <Html html={q.prompt} />
        </p>
        {(q.type === 'mcq' || q.type === 'multi') && (
          <fieldset className="qoptions" aria-labelledby={`${uid}-prompt`}>
            {q.type === 'multi' && <p className="qhint">Select all that apply.</p>}
            {q.options.map((opt, i) => {
              const checked = q.type === 'mcq' ? draft === i : Array.isArray(draft) && draft.includes(i);
              return (
                <label key={i} className="qoption">
                  <input type={q.type === 'mcq' ? 'radio' : 'checkbox'} name={`${uid}-${q.id}`} checked={checked} onChange={() => toggleOption(i)} />
                  <Html html={opt} />
                </label>
              );
            })}
          </fieldset>
        )}
        {q.type === 'line' && (
          <div className="qline">
            <p className="qhint">{`Tap lines in the code. Pick only the lines you mean (up to ${MAX_LINE_PICKS}): every line you pick has to be part of the answer. Tap a line again to remove it.`}</p>
            <p className="qline-picked" aria-live="polite">
              {Array.isArray(draft) && draft.length > 0
                ? `Selected: line ${formatLines(draft as number[])}${draft.length >= MAX_LINE_PICKS ? ` (${MAX_LINE_PICKS} of ${MAX_LINE_PICKS}, the most you can pick)` : ''}`
                : 'No lines selected yet.'}
            </p>
            {Array.isArray(draft) && draft.length > 0 && (
              <button type="button" className="btn btn-quiet" onClick={() => onDraft(q, [])}>
                Clear lines
              </button>
            )}
          </div>
        )}
        {q.type === 'short' && (
          <div className="qshort">
            <label htmlFor={`${uid}-short`} className="qhint">
              Your answer. You will compare it with a model answer after the reveal.
            </label>
            <textarea id={`${uid}-short`} rows={3} maxLength={MAX_SHORT_ANSWER} value={typeof draft === 'string' ? draft : ''} onChange={(e) => onDraft(q, e.target.value)} />
            <CharCounter length={typeof draft === 'string' ? draft.length : 0} max={MAX_SHORT_ANSWER} />
          </div>
        )}
        <div className="qactions">
          <p className="qlocked" role="status">
            {saved ? 'Saved. You can change it until you reveal; results appear after the reveal.' : 'Not answered yet.'}
          </p>
          {questions.length > 1 && active < questions.length - 1 && (
            <button type="button" className="btn" disabled={!reachable(active + 1)} onClick={() => onActive(active + 1)}>
              Next question
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------- results (after reveal) ----------

function describeAnswer(q: Question, a: AnswerRecord | undefined) {
  if (!isAnswered(a)) return null;
  if (q.type === 'mcq') {
    const opt = typeof a.value === 'number' ? q.options[a.value] : undefined;
    return opt ? <Html html={opt} /> : null;
  }
  if (q.type === 'multi') {
    const picked = Array.isArray(a.value) ? (a.value as number[]) : [];
    return (
      <>
        {picked.map((i, n) => (
          <span key={i}>
            {n > 0 && '; '}
            <Html html={q.options[i] ?? ''} />
          </span>
        ))}
      </>
    );
  }
  if (q.type === 'line') return <>Line {formatLines(Array.isArray(a.value) ? (a.value as number[]) : [])}</>;
  return <>{typeof a.value === 'string' ? a.value : ''}</>;
}

function correctAnswer(q: Question) {
  if ('options' in q) {
    return (
      <>
        {q.correct.map((i, n) => (
          <span key={i}>
            {n > 0 && '; '}
            <Html html={q.options[i] ?? ''} />
          </span>
        ))}
      </>
    );
  }
  if (q.type === 'line') {
    const ranges = lineRanges(q);
    const one = ([lo, hi]: [number, number]) => (lo === hi ? `line ${lo}` : `lines ${lo}–${hi}`);
    if (ranges.length === 1) return <>{ranges[0]![0] === ranges[0]![1] ? `Line ${ranges[0]![0]}` : `Lines ${ranges[0]![0]}–${ranges[0]![1]}, or any of them`}</>;
    return <>Each of {ranges.map(one).join(' and ')}</>;
  }
  return <Html html={q.modelAnswer} />;
}

/** "Why people pick this": every option with its rationale, the learner's picks and the key marked. */
function OptionReview({ q, picked }: { q: Extract<Question, { type: 'mcq' | 'multi' }>; picked: number[] }) {
  if (!q.why || q.why.every((w) => !w)) return null;
  return (
    <details className="option-review">
      <summary>Why each option is tempting</summary>
      <ul>
        {q.options.map((opt, i) => {
          const right = q.correct.includes(i);
          const mine = picked.includes(i);
          return (
            <li key={i} className={right ? 'is-right' : mine ? 'is-wrong' : ''}>
              <span className="option-review-opt">
                <Html html={opt} />
                {right && <Pill tone="green">Correct</Pill>}
                {mine && <Pill tone={right ? 'green' : 'red'}>Your pick</Pill>}
              </span>
              {q.why![i] && <Html as="span" className="option-review-why" html={q.why![i]!} />}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Short answers with key points: the learner ticks what their answer covered; all ticked counts as correct. */
function PointCheck({ q, a, index, onGradePoints }: { q: Extract<Question, { type: 'short' }>; a: AnswerRecord; index: number; onGradePoints: (q: Question, points: number[], total: number) => void }) {
  const points = q.points ?? [];
  const ticked = a.points ?? [];
  const toggle = (i: number) => onGradePoints(q, ticked.includes(i) ? ticked.filter((x) => x !== i) : [...ticked, i], points.length);
  return (
    <fieldset className="point-check" aria-label={`Key points your answer to question ${index + 1} covered`}>
      <legend className="qhint">Tick each key point your answer covered. Be strict: a point you only hinted at does not count.</legend>
      {points.map((pt, i) => (
        <label key={i} className="point">
          <input type="checkbox" checked={ticked.includes(i)} onChange={() => toggle(i)} />
          <Html html={pt} />
        </label>
      ))}
      {a.points !== undefined && (
        <p className="point-sum" role="status">
          {ticked.length} of {points.length} key points{ticked.length === points.length ? ': counted as correct.' : '.'}
        </p>
      )}
    </fieldset>
  );
}

export function QuestionResults({
  questions,
  answers,
  onGrade,
  onGradePoints,
}: {
  questions: Question[];
  answers: Record<string, AnswerRecord>;
  onGrade: (q: Question, correct: boolean) => void;
  onGradePoints?: (q: Question, points: number[], total: number) => void;
}) {
  if (questions.length === 0) return null;
  return (
    <section className="results" aria-label="Question results">
      <h3 className="section-label">Question results</h3>
      <ol className="results-list">
        {questions.map((q, i) => {
          const stored = answers[q.id];
          const a = isAnswered(stored) ? stored : undefined;
          // Verdicts are stored at reveal; an answer synced in from another device may not have one yet.
          const correct = a ? (a.correct ?? checkAnswer(q, a.value)) : undefined;
          const ungradedShort = a !== undefined && correct === undefined;
          const picked = a && Array.isArray(a.value) ? (a.value as number[]) : a && typeof a.value === 'number' ? [a.value] : [];
          return (
            <li key={q.id} className="result">
              <div className="result-head">
                <span className="result-n">Q{i + 1}</span>
                {!a ? <Pill tone="grey">Skipped</Pill> : ungradedShort ? <Pill tone="blue">Grade yourself</Pill> : correct ? <Pill tone="green">Correct</Pill> : <Pill tone="red">Missed</Pill>}
              </div>
              <p className="result-prompt">
                <Html html={q.prompt} />
              </p>
              <dl className="result-answers">
                {a && (
                  <>
                    <dt>Your answer</dt>
                    <dd>{describeAnswer(q, a)}</dd>
                  </>
                )}
                <dt>{q.type === 'short' ? 'Model answer' : 'Correct answer'}</dt>
                <dd>{correctAnswer(q)}</dd>
              </dl>
              {q.type === 'short' && a && (q.points?.length && onGradePoints ? (
                <PointCheck q={q} a={a} index={i} onGradePoints={onGradePoints} />
              ) : (
                <div className="result-grade" role="group" aria-label={`Grade your answer to question ${i + 1}`}>
                  <button type="button" className="btn" aria-pressed={correct === true} onClick={() => onGrade(q, true)}>
                    I had it
                  </button>
                  <button type="button" className="btn" aria-pressed={correct === false} onClick={() => onGrade(q, false)}>
                    I missed it
                  </button>
                </div>
              ))}
              <p className="result-explain">
                <Html html={q.explanation} />
              </p>
              {(q.type === 'mcq' || q.type === 'multi') && <OptionReview q={q} picked={picked} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
