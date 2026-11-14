// Optional AI second opinion on the learner's OWN review, after they have judged it themselves.
// Never a grade: nothing it says is stored, scored or counted. It exists only when the app runs as a
// claude.ai artifact that declares `sample` and the viewer allows it (claude.use("sample") resolves
// null everywhere else, and the button never appears). The call spends the viewer's own usage.
import { useEffect, useRef, useState } from 'react';
import { SEVERITY_LABEL } from '../lib/labels';
import type { FlagRecord } from '../progress/types';
import type { Snippet } from '../types';

type SampleFn = (input: string, opts?: { onText?: (u: { text: string }) => void; signal?: AbortSignal; modelTier?: 'quick' | 'default' | 'complex' }) => Promise<{ text: string; truncated: boolean }>;
type Runtime = { use: (name: string) => Promise<unknown> };

const HIDE = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);
const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The prompt: code, the expert review, the learner's review. Instruction first, format last. */
export function secondOpinionPrompt(snippet: Snippet, mine: FlagRecord[], call: string | null): string {
  const code = snippet.code.source.split('\n').map((l, i) => `${String(i + 1).padStart(3)}  ${l}`).join('\n').slice(0, 20_000);
  const expert = snippet.review.map((c) => `- L${c.start}${c.end !== c.start ? `-${c.end}` : ''} [${c.severity}] ${strip(c.html)}`).join('\n');
  const learner = mine.length > 0 ? mine.map((f) => `- L${f.start}${f.end !== f.start ? `-${f.end}` : ''} [${f.severity}] ${f.text || '(flag only, no text)'}`).join('\n') : '(no comments)';
  return [
    'You are a senior engineer coaching someone who is practising code review. They reviewed the code below before seeing the expert review, and have already compared the two themselves.',
    'Give them a short second opinion on THEIR review: which of their comments a teammate would find most useful and why, any comment that is wrong or would mislead the author, and the one thing in the expert review they should practise spotting next. Be specific to line numbers. Do not give a score or grade, do not repeat the expert review back, and stay under 150 words in plain sentences.',
    '',
    `Exercise: ${snippet.title} (${snippet.lang}). Expert verdict: ${snippet.kind}. Learner's call: ${call ?? 'none'}.`,
    '',
    'Code:',
    code,
    '',
    'Expert review:',
    expert,
    '',
    "Learner's review:",
    learner,
  ].join('\n');
}

export function SecondOpinion({ snippet, mine, call, ready }: { snippet: Snippet; mine: FlagRecord[]; call: string | null; ready: boolean }) {
  const [sample, setSample] = useState<SampleFn | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'thinking' | 'done' | 'error'>('idle');
  const [note, setNote] = useState('');
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    const rt = (globalThis as { claude?: Runtime }).claude;
    if (!rt || typeof rt.use !== 'function') return;
    rt.use('sample').then(
      (fn) => live && typeof fn === 'function' && setSample(() => fn as SampleFn),
      () => undefined,
    );
    return () => {
      live = false;
      ctl.current?.abort();
    };
  }, []);

  if (!sample) return null;

  const ask = async () => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setState('thinking');
    setText('');
    setNote('');
    try {
      const r = await sample(secondOpinionPrompt(snippet, mine, call), { signal: c.signal, onText: ({ text: t }) => setText(t) });
      setText(r.text);
      setState('done');
      if (r.truncated) setNote('The answer was cut short.');
    } catch (e) {
      const err = e as { code?: string; text?: string };
      if (err.code && HIDE.has(err.code)) {
        setSample(null);
        return;
      }
      setText(err.text ?? '');
      setState(err.code === 'cancelled' ? 'idle' : 'error');
      if (err.code === 'rate_limited') setNote('Too many requests right now. Try again later.');
      else if (err.code !== 'cancelled') setNote('The second opinion did not come through. You can try again.');
    }
  };

  return (
    <div className="second-opinion">
      <span className="compare-k">Second opinion (optional)</span>
      <p className="compare-hint">
        {ready
          ? 'Claude reads your comments next to the expert review and says what was useful and what to practise. It is not a grade, and nothing it says is saved.'
          : 'Mark the main finding as caught, partly or missed first: your own judgment comes before anyone else’s.'}
      </p>
      <div className="field-actions">
        <button type="button" className="btn" disabled={!ready || state === 'thinking'} onClick={() => void ask()}>
          {state === 'done' ? 'Ask again' : 'Ask for a second opinion'}
        </button>
        {state === 'thinking' && (
          <button type="button" className="btn btn-quiet" onClick={() => ctl.current?.abort()}>
            Stop
          </button>
        )}
      </div>
      {(state === 'thinking' || text) && (
        <div className="second-opinion-text" aria-live="polite">
          {text || 'Thinking…'}
        </div>
      )}
      {note && <p className="note-status">{note}</p>}
      {mine.length > 0 && <p className="sr-only">Your comments: {mine.map((f) => `${SEVERITY_LABEL[f.severity]} on line ${f.start}`).join(', ')}</p>}
    </div>
  );
}
