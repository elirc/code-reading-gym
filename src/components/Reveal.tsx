// Everything that exists only after reveal: verdict, question results, annotated review copy, write-up, note.
// None of these components are mounted before the learner reveals, so no spoiler text reaches the DOM early.
import { useEffect, useId, useRef, useState } from 'react';
import { KIND_LABEL, KIND_TONE, TOPIC_LABEL } from '../lib/labels';
import { score } from '../lib/questions';
import type { SnippetProgress } from '../progress/types';
import type { Question, Snippet } from '../types';
import { AnnotatedCode } from './AnnotatedCode';
import { QuestionResults } from './Questions';
import { Pill, Tabs, tabPanelProps } from './ui';
import { Writeup } from './Writeup';

export type RevealTab = 'review' | 'writeup';

function Verdict({ snippet, progress, focusOnMount }: { snippet: Snippet; progress: SnippetProgress | undefined; focusOnMount: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);
  const s = score(progress);
  const answered = Object.keys(progress?.answers ?? {}).length;
  return (
    <section className="verdict" aria-label="Verdict">
      <div className="verdict-top">
        <Pill tone={KIND_TONE[snippet.kind]}>{KIND_LABEL[snippet.kind]}</Pill>
        <span className="verdict-topic">{TOPIC_LABEL[snippet.topic]}</span>
      </div>
      <h2 ref={ref} tabIndex={-1} className="verdict-headline">
        {snippet.headline}
      </h2>
      {snippet.tags.length > 0 && (
        <ul className="tags" aria-label="Tags">
          {snippet.tags.map((t) => (
            <li key={t} className="tag">
              {t}
            </li>
          ))}
        </ul>
      )}
      {(snippet.smells.length > 0 || snippet.refactorings.length > 0 || snippet.bugClass) && (
        <dl className="verdict-facts">
          {snippet.bugClass && (
            <>
              <dt>Bug class</dt>
              <dd>{snippet.bugClass}</dd>
            </>
          )}
          {snippet.smells.length > 0 && (
            <>
              <dt>Smells</dt>
              <dd>{snippet.smells.join(', ')}</dd>
            </>
          )}
          {snippet.refactorings.length > 0 && (
            <>
              <dt>Refactorings</dt>
              <dd>{snippet.refactorings.join(', ')}</dd>
            </>
          )}
        </dl>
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

function NoteField({ value, onSave }: { value: string; onSave: (note: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(false);
  return (
    <section className="note">
      <label htmlFor={id} className="section-label">
        Your note
      </label>
      <textarea
        id={id}
        rows={3}
        value={text}
        placeholder="What will you look for next time?"
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        onBlur={() => {
          if (text !== value) {
            onSave(text);
            setSaved(true);
          }
        }}
      />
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
  onNote: (note: string) => void;
  focusVerdict: boolean;
}

export function RevealPanel({ snippet, progress, tab, onTab, onGrade, onNote, focusVerdict }: RevealPanelProps) {
  const body = (
    <>
      {tab === 'review' ? (
        <>
          <QuestionResults questions={snippet.questions} answers={progress?.answers ?? {}} onGrade={onGrade} />
          <AnnotatedCode html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} review={snippet.review} />
        </>
      ) : (
        <Writeup snippet={snippet} />
      )}
    </>
  );
  return (
    <div className="reveal">
      <Verdict snippet={snippet} progress={progress} focusOnMount={focusVerdict} />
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
      <NoteField value={progress?.note ?? ''} onSave={onNote} />
    </div>
  );
}
