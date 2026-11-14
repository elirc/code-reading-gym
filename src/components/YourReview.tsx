// "Your review": the learner's own judgment, made before the expert review is revealed.
// A verdict (bug, smell or looks fine), then how sure they are, plus optional line comments of their own.
// Nothing here knows the answer: correctness is worked out only after reveal (Compare.tsx).
import { useEffect, useId, useRef } from 'react';
import { SEVERITY_LABEL } from '../lib/labels';
import { formatLines } from '../lib/questions';
import { MAX_FLAG_TEXT, MAX_FLAGS } from '../progress/validate';
import { FLAG_SEVERITIES, type CallRecord, type CallKind, type Confidence, type FlagRecord, type FlagSeverity } from '../progress/types';
import { CharCounter, Icon } from './ui';

export const CALL_LABEL: Record<CallKind, string> = { bug: 'Bug', smell: 'Smell', clean: 'Looks fine', skip: 'Skipped' };
export const CALL_HINT: Record<Exclude<CallKind, 'skip'>, string> = {
  bug: 'Something here gives a wrong result, fails or is unsafe.',
  smell: 'It works, but the design will cost the next change.',
  clean: 'You would approve it as it is.',
};
export const CONFIDENCE_LABEL: Record<Confidence, string> = { guess: 'Guess', leaning: 'Leaning', sure: 'Sure' };

export interface FlagDraft {
  key: string;
  lines: number[];
  /** '' until the learner picks a label: a new comment has no default, so the label is their own choice. */
  severity: FlagSeverity | '';
  text: string;
}

export interface YourReviewProps {
  call: CallRecord | undefined;
  onCall: (kind: Exclude<CallKind, 'skip'>, confidence: Confidence | undefined) => void;
  flags: [string, FlagRecord][];
  draft: FlagDraft | null;
  onDraft: (d: FlagDraft | null) => void;
  onSaveDraft: () => void;
  onRemoveFlag: (key: string) => void;
  onEditFlag: (key: string, f: FlagRecord) => void;
  /** Interview mode: comments are ranked, most important first. */
  ranked?: boolean;
  onMoveUp?: (key: string) => void;
  /** Shown when the learner pressed Reveal before making a call. */
  needCall: boolean;
  onReveal: () => void;
  onSkip: () => void;
  onClose: () => void;
  variant: 'sheet' | 'side';
}

const newKey = () => Math.random().toString(36).slice(2, 10);

/** A draft can be saved once it has a label and at least one line. */
export const draftReady = (d: FlagDraft | null): d is FlagDraft & { severity: FlagSeverity } => d !== null && d.severity !== '' && d.lines.length > 0;

export function YourReview(props: YourReviewProps) {
  const { call, onCall, flags, draft, onDraft, onSaveDraft, onRemoveFlag, onEditFlag, needCall, onReveal, onSkip, onClose, variant, ranked = false, onMoveUp } = props;
  const uid = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (draft) onDraft(null);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, onDraft, draft]);

  const kind = call && call.kind !== 'skip' ? call.kind : undefined;
  const confidence = kind ? call?.confidence : undefined;
  // After the call, saying how sure is the next step: calibration and "sure and wrong" depend on it.
  const confNext = kind !== undefined && confidence === undefined;
  const canAdd = flags.length < MAX_FLAGS;
  const focusConfidence = () => confRef.current?.querySelector<HTMLButtonElement>('button')?.focus();

  return (
    <section className={`qpanel qpanel-${variant} yr`} role="dialog" aria-modal="false" aria-labelledby={`${uid}-title`}>
      <header className="qpanel-head">
        <h2 id={`${uid}-title`} ref={headingRef} tabIndex={-1}>
          Your review
        </h2>
        <span className="qpanel-count">{kind ? `Your call: ${CALL_LABEL[kind]}` : 'No call yet'}</span>
        <button type="button" className="icon-btn" aria-label="Close your review" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="qbody">
        {needCall && !kind && (
          <p className="yr-need" role="status">
            Make your call first. Committing to an answer before you see the expert's is what makes the reveal teach you something.
          </p>
        )}
        <fieldset className="yr-call">
          <legend className="section-label">Your call</legend>
          <div className="yr-choices">
            {(['bug', 'smell', 'clean'] as const).map((k) => (
              <label key={k} className={`yr-choice${kind === k ? ' is-on' : ''}`}>
                <input type="radio" name={`${uid}-call`} checked={kind === k} onChange={() => onCall(k, call?.confidence)} />
                <span className="yr-choice-label">{CALL_LABEL[k]}</span>
                <span className="yr-choice-hint">{CALL_HINT[k]}</span>
              </label>
            ))}
          </div>
          {/* Phones show the options as one compact row, and the hint of the chosen one here. */}
          {kind && (
            <p className="yr-call-hint" aria-hidden="true">
              {CALL_HINT[kind]}
            </p>
          )}
        </fieldset>
        <fieldset className={`yr-conf${confNext ? ' is-next' : ''}`} disabled={!kind}>
          <legend className="section-label">How sure are you?</legend>
          {confNext && <p className="yr-next">Next: say how sure you are. It is how you learn when to trust your first read.</p>}
          <div ref={confRef} className="segmented" role="group" aria-label="How sure are you?">
            {(['guess', 'leaning', 'sure'] as const).map((c) => (
              <button key={c} type="button" className="segment" aria-pressed={confidence === c} disabled={!kind} onClick={() => kind && onCall(kind, c)}>
                {CONFIDENCE_LABEL[c]}
              </button>
            ))}
          </div>
        </fieldset>

        <section className="yr-flags" aria-labelledby={`${uid}-flags`}>
          <h3 id={`${uid}-flags`} className="section-label">
            {ranked ? 'Your top findings, most important first' : 'Your comments'} <span className="yr-optional">(optional)</span>
          </h3>
          {flags.length === 0 && !draft && <p className="qhint">Leave the comments you would leave on a pull request. After the reveal you will see them next to the expert's.</p>}
          {flags.length > 0 && (
            <ul className="yr-flag-list">
              {flags.map(([key, f], i) => (
                <li key={key} className="yr-flag">
                  <span className="yr-flag-where">
                    {ranked && `${i + 1}. `}
                    {f.start === f.end ? `Line ${f.start}` : `Lines ${f.start}–${f.end}`} · {SEVERITY_LABEL[f.severity]}
                  </span>
                  {f.text && <span className="yr-flag-text">{f.text}</span>}
                  <span className="yr-flag-actions">
                    {ranked && i > 0 && onMoveUp && (
                      <button type="button" className="btn btn-quiet" onClick={() => onMoveUp(key)} aria-label={`Rank the comment on line ${f.start} higher`}>
                        Move up
                      </button>
                    )}
                    <button type="button" className="btn btn-quiet" onClick={() => onEditFlag(key, f)} aria-label={`Edit comment on ${f.start === f.end ? `line ${f.start}` : `lines ${f.start} to ${f.end}`}`}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-quiet" onClick={() => onRemoveFlag(key)} aria-label={`Delete comment on ${f.start === f.end ? `line ${f.start}` : `lines ${f.start} to ${f.end}`}`}>
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {draft ? (
            <div className="yr-draft">
              <p className="qline-picked" aria-live="polite">
                {draft.lines.length > 0 ? `On line ${formatLines(draft.lines)}` : 'Tap the line or lines this comment is about.'}
              </p>
              <label className="field-label" htmlFor={`${uid}-sev`}>
                Label
              </label>
              <select id={`${uid}-sev`} className="select" value={draft.severity} onChange={(e) => onDraft({ ...draft, severity: e.target.value as FlagSeverity })}>
                <option value="" disabled>
                  Choose a label
                </option>
                {FLAG_SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_LABEL[s]}
                  </option>
                ))}
              </select>
              <label className="field-label" htmlFor={`${uid}-text`}>
                Comment
              </label>
              <textarea id={`${uid}-text`} rows={3} maxLength={MAX_FLAG_TEXT} value={draft.text} placeholder="What would you say to the author?" onChange={(e) => onDraft({ ...draft, text: e.target.value })} />
              <CharCounter length={draft.text.length} max={MAX_FLAG_TEXT} />
              {!draftReady(draft) && (
                <p className="qhint" id={`${uid}-need`}>
                  {draft.severity === '' && draft.lines.length === 0 ? 'Pick a label and a line to save it.' : draft.severity === '' ? 'Pick a label to save it.' : 'Pick a line to save it.'}
                </p>
              )}
              <div className="qactions">
                <button type="button" className="btn btn-primary" disabled={!draftReady(draft)} aria-describedby={draftReady(draft) ? undefined : `${uid}-need`} onClick={onSaveDraft}>
                  Save comment
                </button>
                <button type="button" className="btn" onClick={() => onDraft(null)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            canAdd && (
              <button type="button" className="btn" onClick={() => onDraft({ key: newKey(), lines: [], severity: '', text: '' })}>
                Add a comment
              </button>
            )
          )}
        </section>
      </div>
      {/* Sticky at the bottom of the sheet, so the way out is reachable without scrolling past the comments. */}
      <div className="qactions yr-actions">
        {!kind ? (
          <>
            <button type="button" className="btn btn-primary" disabled onClick={onReveal}>
              Reveal review
            </button>
            <button type="button" className="btn btn-quiet" onClick={onSkip}>
              Skip and reveal
            </button>
          </>
        ) : confNext ? (
          <>
            <button type="button" className="btn btn-primary" onClick={focusConfidence}>
              Say how sure you are
            </button>
            <button type="button" className="btn btn-quiet" onClick={onReveal}>
              Reveal without saying how sure
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onReveal}>
            Reveal review
          </button>
        )}
      </div>
    </section>
  );
}
