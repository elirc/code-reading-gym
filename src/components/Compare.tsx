// The first thing after the recap: the learner's own review next to the expert's.
// Your call against the verdict, then the main finding with the expert's comment and yours side by side,
// and "did you catch it?". The other findings are optional and folded.
import { KIND_LABEL, SEVERITY_LABEL, SEVERITY_TONE } from '../lib/labels';
import { mainFinding, matchFlags, SEVERITY_WEIGHT } from '../lib/review';
import { liveFlags, type CheckMark, type FlagRecord, type SnippetProgress } from '../progress/types';
import type { ReviewComment, Snippet } from '../types';
import { CALL_LABEL, CONFIDENCE_LABEL } from './YourReview';
import { SecondOpinion } from './SecondOpinion';
import { Html, Pill } from './ui';

const MARK_LABEL: Record<CheckMark, string> = { caught: 'Caught it', partly: 'Partly', missed: 'Missed it' };
const where = (r: { start: number; end: number }) => (r.start === r.end ? `Line ${r.start}` : `Lines ${r.start}–${r.end}`);

interface FindingProps {
  c: ReviewComment;
  index: number;
  main: boolean;
  mine: FlagRecord[];
  anyFlags: boolean;
  mark: CheckMark | undefined;
  onCheck: (index: number, mark: CheckMark) => void;
}

function Finding({ c, index, main, mine, anyFlags, mark, onCheck }: FindingProps) {
  const at = where(c);
  return (
    <li className={`compare-finding${main ? ' is-main' : ''}`}>
      <div className="compare-finding-head">
        <Pill tone={SEVERITY_TONE[c.severity]}>{SEVERITY_LABEL[c.severity]}</Pill>
        <span className="compare-where">{at}</span>
        {main && <span className="compare-main">Main finding</span>}
      </div>
      <div className="compare-side">
        <div className="compare-said">
          <span className="compare-k">The expert</span>
          <Html as="div" className="prose-inline compare-text" html={c.html} />
        </div>
        <div className="compare-said is-mine">
          <span className="compare-k">You</span>
          {mine.length > 0 ? (
            <ul className="compare-mine">
              {mine.map((f, i) => (
                <li key={i}>
                  <span className="compare-mine-where">
                    {where(f)} · {SEVERITY_LABEL[f.severity]}
                  </span>
                  {f.text ? <span className="compare-text">{f.text}</span> : <span className="compare-none">A label, no text.</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="compare-none">{anyFlags ? 'You left no comment near these lines.' : 'You left no comments.'}</p>
          )}
        </div>
      </div>
      <p className="compare-hint">{mine.length > 0 ? 'Did your comment say the same thing?' : 'Did you notice this while reading?'}</p>
      <div className="segmented" role="group" aria-label={`Did you catch the ${main ? 'main finding' : `${SEVERITY_LABEL[c.severity].toLowerCase()} comment`} on ${at.toLowerCase()}?`}>
        {(['caught', 'partly', 'missed'] as const).map((m) => (
          <button key={m} type="button" className="segment" aria-pressed={mark === m} onClick={() => onCheck(index, m)}>
            {MARK_LABEL[m]}
          </button>
        ))}
      </div>
    </li>
  );
}

/** `mainOnly`: the short (triage) reveal, which asks about the main finding alone. */
export function Compare({ snippet, progress, onCheck, mainOnly = false }: { snippet: Snippet; progress: SnippetProgress | undefined; onCheck: (index: number, mark: CheckMark) => void; mainOnly?: boolean }) {
  const call = progress?.call;
  const flags = liveFlags(progress).map(([, f]) => f);
  const matches = matchFlags(snippet.review, flags);
  const primary = mainFinding(snippet.review, snippet.primary);
  const others = snippet.review
    .map((c, index) => ({ c, index }))
    .filter(({ c, index }) => c.severity !== 'praise' && index !== primary)
    .sort((a, b) => SEVERITY_WEIGHT[b.c.severity] - SEVERITY_WEIGHT[a.c.severity] || a.c.start - b.c.start);
  const called = call && call.kind !== 'skip' ? call.kind : null;
  const right = called !== null && called === snippet.kind;
  // A wrong call on a clean snippet is always a bug or smell call, so it is always a false alarm.
  const falseAlarm = snippet.kind === 'clean' && (called === 'bug' || called === 'smell');
  const markOf = (index: number) => progress?.checks?.[String(index)]?.mark;
  const finding = (c: ReviewComment, index: number) => (
    <Finding key={index} c={c} index={index} main={index === primary} mine={matches.get(index) ?? []} anyFlags={flags.length > 0} mark={markOf(index)} onCheck={onCheck} />
  );
  const othersMarked = others.filter(({ index }) => markOf(index) !== undefined).length;

  return (
    <section className="compare" aria-labelledby="compare-heading">
      <h3 id="compare-heading" className="section-label">
        Your review and the expert's
      </h3>
      <div className="compare-call">
        <div>
          <span className="compare-k">Your call</span>
          <span className="compare-v">
            {called ? CALL_LABEL[called] : 'None (skipped)'}
            {call?.confidence && <span className="compare-conf"> · {CONFIDENCE_LABEL[call.confidence]}</span>}
            {call?.seconds !== undefined && (
              <span className="compare-conf">
                {' '}
                · {Math.floor(call.seconds / 60)}:{String(Math.floor(call.seconds % 60)).padStart(2, '0')} (estimate {snippet.estMinutes} min)
              </span>
            )}
          </span>
        </div>
        <div>
          <span className="compare-k">Expert</span>
          <span className="compare-v">{snippet.kind === 'clean' ? 'Looks fine' : KIND_LABEL[snippet.kind]}</span>
        </div>
        {called && (
          <p className={`compare-result ${right ? 'is-right' : 'is-wrong'}`} role="status">
            {right
              ? call?.helped
                ? 'Right, with help from the questions.'
                : 'Right, on a cold read.'
              : falseAlarm
                ? 'A false alarm: this code is fine as it is.'
                : called === 'clean'
                  ? `Missed: there is a ${snippet.kind} here.`
                  : `Close: the expert calls it a ${snippet.kind}, not a ${called}.`}
            {!right && call?.confidence === 'sure' && ' You were sure, so this one is worth a second read.'}
          </p>
        )}
      </div>
      {falseAlarm && snippet.falseAlarm && (
        <div className="compare-alarm">
          <span className="compare-k">The tempting wrong comment here</span>
          <Html as="div" className="prose-inline" html={snippet.falseAlarm} />
        </div>
      )}
      {primary !== null && <ol className="compare-findings">{finding(snippet.review[primary]!, primary)}</ol>}
      {!mainOnly && others.length > 0 && (
        <details className="compare-others">
          <summary>
            Other findings ({others.length}){othersMarked > 0 ? `, ${othersMarked} marked` : ''}
          </summary>
          <p className="compare-hint">Optional. Only the main finding counts towards "findings caught".</p>
          <ol className="compare-findings">{others.map(({ c, index }) => finding(c, index))}</ol>
        </details>
      )}
      {!mainOnly && <SecondOpinion snippet={snippet} mine={flags} call={called} ready={(called !== null || flags.length > 0) && (primary === null || markOf(primary) !== undefined)} />}
    </section>
  );
}
