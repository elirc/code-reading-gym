// Questions before reveal (answer and lock in; no correctness shown) and results after reveal.
import { useEffect, useId, useRef } from 'react';
import { checkAnswer, formatLines, MAX_LINE_PICKS } from '../lib/questions';
import { isAnswered, type AnswerRecord } from '../progress/types';
import type { Question } from '../types';
import { MAX_SHORT_ANSWER } from '../progress/validate';
import { CharCounter, Html, Icon, Pill } from './ui';

export interface QuestionsPanelProps {
  questions: Question[];
  active: number;
  onActive: (i: number) => void;
  /** Locked-in answers from progress. */
  answers: Record<string, AnswerRecord>;
  draftOf: (q: Question) => unknown;
  onDraft: (q: Question, value: unknown) => void;
  onLock: (q: Question) => void;
  onUnlock: (q: Question) => void;
  canLock: (q: Question) => boolean;
  onClose: () => void;
  /** 'sheet' docks at the bottom on phones; 'side' is the desktop panel. */
  variant: 'sheet' | 'side';
}

export function QuestionsPanel(props: QuestionsPanelProps) {
  const { questions, active, onActive, answers, draftOf, onDraft, onLock, onUnlock, canLock, onClose, variant } = props;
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

  if (!q) return null;
  const locked = isAnswered(answers[q.id]);
  const draft = draftOf(q);
  const lockedCount = questions.filter((x) => isAnswered(answers[x.id])).length;

  return (
    <section className={`qpanel qpanel-${variant}`} role="dialog" aria-modal="false" aria-labelledby={`${uid}-title`}>
      <header className="qpanel-head">
        <h2 id={`${uid}-title`} ref={headingRef} tabIndex={-1}>
          Questions
        </h2>
        <span className="qpanel-count">
          {lockedCount} of {questions.length} locked in
        </span>
        <button type="button" className="icon-btn" aria-label="Close questions" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {questions.length > 1 && (
        <div className="qsteps" role="group" aria-label="Choose a question">
          {questions.map((x, i) => (
            <button key={x.id} type="button" className="qstep" aria-pressed={i === active} aria-label={`Question ${i + 1}${isAnswered(answers[x.id]) ? ', locked in' : ''}`} onClick={() => onActive(i)}>
              {i + 1}
              {isAnswered(answers[x.id]) && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
      <div className="qbody" key={q.id}>
        <p className="qprompt" id={`${uid}-prompt`}>
          <Html html={q.prompt} />
        </p>
        {(q.type === 'mcq' || q.type === 'multi') && (
          <fieldset className="qoptions" disabled={locked} aria-labelledby={`${uid}-prompt`}>
            {q.type === 'multi' && <p className="qhint">Select all that apply.</p>}
            {q.options.map((opt, i) => {
              const checked = q.type === 'mcq' ? draft === i : Array.isArray(draft) && draft.includes(i);
              const toggle = () => {
                if (q.type === 'mcq') return onDraft(q, i);
                const cur = Array.isArray(draft) ? (draft as number[]) : [];
                onDraft(q, cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]);
              };
              return (
                <label key={i} className="qoption">
                  <input type={q.type === 'mcq' ? 'radio' : 'checkbox'} name={`${uid}-${q.id}`} checked={checked} onChange={toggle} />
                  <Html html={opt} />
                </label>
              );
            })}
          </fieldset>
        )}
        {q.type === 'line' && (
          <div className="qline">
            <p className="qhint">{locked ? 'Your lines are marked in the code.' : `Tap lines in the code. Pick up to ${MAX_LINE_PICKS} lines; tap a line again to remove it.`}</p>
            <p className="qline-picked" aria-live="polite">
              {Array.isArray(draft) && draft.length > 0
                ? `Selected: line ${formatLines(draft as number[])}${draft.length >= MAX_LINE_PICKS ? ` (${MAX_LINE_PICKS} of ${MAX_LINE_PICKS}, the most you can pick)` : ''}`
                : 'No lines selected yet.'}
            </p>
            {!locked && Array.isArray(draft) && draft.length > 0 && (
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
            <textarea id={`${uid}-short`} rows={3} maxLength={MAX_SHORT_ANSWER} value={typeof draft === 'string' ? draft : ''} disabled={locked} onChange={(e) => onDraft(q, e.target.value)} />
            <CharCounter length={typeof draft === 'string' ? draft.length : 0} max={MAX_SHORT_ANSWER} />
          </div>
        )}
        <div className="qactions">
          {locked ? (
            <>
              <p className="qlocked" role="status">
                Answer locked in. Results appear after the reveal.
              </p>
              <button type="button" className="btn" onClick={() => onUnlock(q)}>
                Change answer
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" disabled={!canLock(q)} onClick={() => onLock(q)}>
              Lock in answer
            </button>
          )}
          {questions.length > 1 && active < questions.length - 1 && (
            <button type="button" className="btn" onClick={() => onActive(active + 1)}>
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
  if (q.type === 'line') return <>{q.accept[0] === q.accept[1] ? `Line ${q.accept[0]}` : `Any line from ${q.accept[0]} to ${q.accept[1]}`}</>;
  return <Html html={q.modelAnswer} />;
}

export function QuestionResults({ questions, answers, onGrade }: { questions: Question[]; answers: Record<string, AnswerRecord>; onGrade: (q: Question, correct: boolean) => void }) {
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
              {q.type === 'short' && a && (
                <div className="result-grade" role="group" aria-label={`Grade your answer to question ${i + 1}`}>
                  <button type="button" className="btn" aria-pressed={correct === true} onClick={() => onGrade(q, true)}>
                    I had it
                  </button>
                  <button type="button" className="btn" aria-pressed={correct === false} onClick={() => onGrade(q, false)}>
                    I missed it
                  </button>
                </div>
              )}
              <p className="result-explain">
                <Html html={q.explanation} />
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
