// Everything that exists only after reveal: verdict, recap, comparison, question results, annotated
// review copy, write-up, reflection note. None of these components are mounted before the learner
// reveals, so no spoiler text reaches the DOM early.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { KIND_LABEL, KIND_TONE, TOPIC_LABEL } from '../lib/labels';
import { conceptName, primaryConcept } from '../lib/learning';
import { score } from '../lib/questions';
import { mainFinding } from '../lib/review';
import { liveFlags, type CheckMark, type SnippetProgress } from '../progress/types';
import { Compare } from './Compare';
import { GlossaryLink } from './GlossaryLink';
import type { Question, Snippet } from '../types';
import { AnnotatedCode } from './AnnotatedCode';
import { QuestionResults } from './Questions';
import { MAX_NOTE } from '../progress/validate';
import { CheckLine, checkForSnippet, Recap, PastNote } from './Recap';
import { CharCounter, Pill, Tabs, tabPanelProps } from './ui';
import { Writeup } from './Writeup';
import '../styles/r2-loop.css';

export type RevealTab = 'review' | 'writeup';
export const VERDICT_HEADING_ID = 'verdict-heading';

function NameList({ names }: { names: string[] }) {
  return (
    <>
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ', '}
          <GlossaryLink name={n} />
        </span>
      ))}
    </>
  );
}

function Verdict({ snippet, progress, focusOnMount, concept }: { snippet: Snippet; progress: SnippetProgress | undefined; focusOnMount: boolean; concept: string | undefined }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);
  const s = score(progress);
  const answered = s.answered;
  // `concept` is a lower-cased key (learning.primaryConcept); names keep their catalog spelling.
  const same = (n: string) => n.toLowerCase() === concept;
  const conceptLabel = snippet.kind === 'clean' ? 'Resembles' : snippet.bugClass && same(snippet.bugClass) ? 'Bug class' : 'Smell';
  // Everything else the snippet is filed under, folded so the card says one thing.
  const otherSmells = snippet.smells.filter((n) => !same(n));
  const otherBug = snippet.bugClass && !same(snippet.bugClass) ? snippet.bugClass : null;
  const more = otherSmells.length > 0 || snippet.refactorings.length > 0 || otherBug !== null;
  return (
    <section className="verdict" aria-label="Verdict">
      <div className="verdict-top">
        <Pill tone={KIND_TONE[snippet.kind]}>{KIND_LABEL[snippet.kind]}</Pill>
        <span className="verdict-topic">{TOPIC_LABEL[snippet.topic]}</span>
      </div>
      <h2 ref={ref} id={VERDICT_HEADING_ID} tabIndex={-1} className="verdict-headline">
        {snippet.headline}
      </h2>
      {concept && (
        <p className="verdict-concept">
          <span className="verdict-concept-k">{conceptLabel}:</span> <GlossaryLink name={conceptName(concept)} />
        </p>
      )}
      {more && (
        <details className="verdict-more">
          <summary>More names</summary>
          <dl className="verdict-facts">
            {otherBug && (
              <>
                <dt>Bug class</dt>
                <dd>
                  <GlossaryLink name={otherBug} />
                </dd>
              </>
            )}
            {otherSmells.length > 0 && (
              <>
                <dt>{snippet.smells.some(same) ? 'Other smells' : 'Smells'}</dt>
                <dd>
                  <NameList names={otherSmells} />
                </dd>
              </>
            )}
            {snippet.refactorings.length > 0 && (
              <>
                <dt>Refactorings</dt>
                <dd>
                  <NameList names={snippet.refactorings} />
                </dd>
              </>
            )}
          </dl>
        </details>
      )}
      {snippet.questions.length > 0 && (
        <p className="verdict-score">
          {answered === 0
            ? `Questions: none answered (${snippet.questions.length} available)`
            : `Questions: ${s.correct} of ${s.graded} correct${answered > s.graded ? `, ${answered - s.graded} to self-grade` : ''}${
                snippet.questions.length > answered ? `, ${snippet.questions.length - answered} skipped` : ''
              }`}
        </p>
      )}
    </section>
  );
}

const NOTE_DEBOUNCE_MS = 400;

/** The reflection prompt, by how the exercise went. */
export const NOTE_PROMPT = {
  right: 'What made you sure?',
  falseAlarm: 'What made correct code look wrong?',
  missed: 'What would you check next time to catch this?',
  sureWrong: 'You were sure. What misled you?',
  none: 'What will you look for next time?',
} as const;

export function notePrompt(snippet: Pick<Snippet, 'kind' | 'review' | 'primary'>, progress: SnippetProgress | undefined): string {
  const call = progress?.call;
  const called = call && call.kind !== 'skip' ? call.kind : null;
  const main = mainFinding(snippet.review, snippet.primary);
  const missedMain = main !== null && progress?.checks?.[String(main)]?.mark === 'missed';
  if (called !== null && called !== snippet.kind) {
    if (call?.confidence === 'sure') return NOTE_PROMPT.sureWrong;
    return snippet.kind === 'clean' ? NOTE_PROMPT.falseAlarm : NOTE_PROMPT.missed;
  }
  if (missedMain) return NOTE_PROMPT.missed;
  return called !== null ? NOTE_PROMPT.right : NOTE_PROMPT.none;
}

/**
 * Free-text note. Saved on change (debounced), and flushed when the field unmounts, loses focus, or
 * the page is hidden or closed, so a note is never lost to a reload or a tab switch.
 */
export function NoteField({ value, onSave, prompt = NOTE_PROMPT.none }: { value: string; onSave: (note: string) => void; prompt?: string }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(false);
  const latest = useRef({ text: value, stored: value, onSave });
  latest.current.onSave = onSave;
  latest.current.stored = value;
  const timer = useRef<number | null>(null);

  // A newer note arriving from another tab or device replaces the field unless the learner is mid-edit.
  useEffect(() => {
    if (timer.current === null && value !== latest.current.text) {
      latest.current.text = value;
      setText(value);
    }
  }, [value]);

  const flush = useRef(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const { text: t, stored, onSave: save } = latest.current;
    if (t !== stored) {
      save(t);
      setSaved(true);
    }
  }).current;

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      flush(); // unmount: tab switch, navigation
    };
  }, [flush]);

  return (
    <section className="note">
      <label htmlFor={id} className="note-label">
        <span className="section-label">Your note</span> <span className="note-prompt">{prompt}</span>
      </label>
      <textarea
        id={id}
        rows={3}
        value={text}
        maxLength={MAX_NOTE}
        onChange={(e) => {
          latest.current.text = e.target.value;
          setText(e.target.value);
          setSaved(false);
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(flush, NOTE_DEBOUNCE_MS);
        }}
        onBlur={flush}
      />
      <CharCounter length={text.length} max={MAX_NOTE} />
      <p className="note-status" role="status">
        {saved ? 'Note saved.' : ''}
      </p>
    </section>
  );
}

export interface RevealPanelProps {
  snippet: Snippet;
  progress: SnippetProgress | undefined;
  tab: RevealTab;
  /** Desktop shows its own Review / Write-up tabs; on phone the screen-level tabs drive `tab`. */
  onTab?: (t: RevealTab) => void;
  onGrade: (q: Question, correct: boolean) => void;
  onGradePoints?: (q: Question, points: number[], total: number) => void;
  onCheck?: (index: number, mark: CheckMark) => void;
  onNote: (note: string) => void;
  focusVerdict: boolean;
  /** Rendered after the review or write-up: where to go from here. */
  after?: ReactNode;
  /** The snippet's primary concept key. Defaults to learning.primaryConcept: bug class, first smell, or what it resembles. */
  concept?: string;
  /**
   * The short reveal of a Triage workout: verdict, key idea and the main finding, with "Full review" to
   * open the rest. Absent means the full review.
   */
  onFullReview?: () => void;
  /** The learner's note from an earlier revealed snippet that shares a concept. */
  pastNote?: { meta: { id: string; title: string }; note: string; conceptName: string } | null;
}

export function RevealPanel({ snippet, progress, tab, onTab, onGrade, onGradePoints, onCheck, onNote, focusVerdict, after, concept = primaryConcept(snippet), onFullReview, pastNote }: RevealPanelProps) {
  if (onFullReview) {
    return (
      <div className="reveal reveal-short">
        <Verdict snippet={snippet} progress={progress} focusOnMount={focusVerdict} concept={concept} />
        <Recap keyIdea={snippet.keyIdea} />
        <Compare snippet={snippet} progress={progress} onCheck={onCheck ?? (() => undefined)} mainOnly />
        <p className="reveal-full">
          <button type="button" className="btn btn-quiet" onClick={onFullReview}>
            Full review
          </button>
        </p>
        {after}
      </div>
    );
  }
  const mine = liveFlags(progress).map(([, f]) => f);
  const body = (
    <>
      {tab === 'review' ? (
        <>
          {/* Staged: your review against the expert's, then the questions, then the annotated copy. */}
          <Compare snippet={snippet} progress={progress} onCheck={onCheck ?? (() => undefined)} />
          <QuestionResults questions={snippet.questions} answers={progress?.answers ?? {}} onGrade={onGrade} onGradePoints={onGradePoints} />
          <AnnotatedCode html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} review={snippet.review} mine={mine} noticeFirst={snippet.noticeFirst} files={snippet.files} />
        </>
      ) : (
        <Writeup snippet={snippet} />
      )}
    </>
  );
  return (
    <div className="reveal">
      <Verdict snippet={snippet} progress={progress} focusOnMount={focusVerdict} concept={concept} />
      <Recap keyIdea={snippet.keyIdea} />
      <CheckLine check={checkForSnippet(snippet, concept)} />
      <PastNote past={pastNote} />
      {onTab ? (
        <>
          <Tabs
            idBase="reveal"
            label="Review and write-up"
            tabs={[
              { id: 'review', label: 'Review' },
              { id: 'writeup', label: 'Write-up' },
            ]}
            active={tab}
            onChange={onTab}
          />
          <div className="reveal-body" {...tabPanelProps('reveal', tab)}>
            {body}
          </div>
        </>
      ) : (
        <div className="reveal-body">{body}</div>
      )}
      {/* The reflection comes after the review, once the learner has seen what they missed. */}
      <NoteField value={progress?.note ?? ''} onSave={onNote} prompt={notePrompt(snippet, progress)} />
      {after}
    </div>
  );
}
