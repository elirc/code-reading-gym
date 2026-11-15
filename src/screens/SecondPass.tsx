// Second pass (#/again/<id>): a cold re-read of a snippet the learner has already revealed.
// The code is shown without annotations; the learner taps the line or lines of the main finding, or
// says there is nothing to flag, and only then sees the key idea and the expert's main comment.
// A hit or a miss is one more event for the snippet's concepts in the re-test schedule.
// SPOILER RULE: only a revealed snippet gets here; an unrevealed one is sent to its exercise.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeView } from '../components/CodeView';
import { Html, MAIN_ID, TopNav } from '../components/ui';
import { loadSnippet } from '../lib/data';
import { useDocumentTitle } from '../lib/hooks';
import { lineRange } from '../lib/labels';
import { checkFor } from '../lib/checks';
import { keyIdeaOf, primaryConcept } from '../lib/learning';
import { pickNext } from '../lib/library';
import { effectiveFilters, usePrefs } from '../lib/prefs';
import { formatLines, MAX_LINE_PICKS } from '../lib/questions';
import { mainFinding } from '../lib/review';
import { hrefFor, navigate } from '../lib/router';
import { recordRecall, useProgress } from '../progress/state';
import type { Snippet, SnippetMeta } from '../types';
import { NotFound } from './Exercise';

/** Lines of slack around the main finding's range that still count as finding it. */
export const RECALL_SLACK = 1;

export type RecallAnswer = { nothing: true } | { nothing: false; lines: number[] };

/**
 * Bug or smell: a hit is at most MAX_LINE_PICKS lines with at least one within RECALL_SLACK of the
 * main finding's range. Clean: a hit is "Nothing to flag".
 */
export function recallHit(snippet: Pick<Snippet, 'kind' | 'review' | 'primary'>, answer: RecallAnswer): boolean {
  if (snippet.kind === 'clean') return answer.nothing;
  if (answer.nothing || answer.lines.length === 0 || answer.lines.length > MAX_LINE_PICKS) return false;
  const i = mainFinding(snippet.review, snippet.primary);
  const c = i === null ? undefined : snippet.review[i];
  if (!c) return false;
  return answer.lines.some((n) => n >= c.start - RECALL_SLACK && n <= c.end + RECALL_SLACK);
}

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; snippet: Snippet };

export function SecondPass({ id, index }: { id: string; index: SnippetMeta[] }) {
  const meta = useMemo(() => index.find((m) => m.id === id), [index, id]);
  if (!meta) return <NotFound what="That exercise does not exist" />;
  return <SecondPassView key={meta.id} meta={meta} index={index} />;
}

function SecondPassView({ meta, index }: { meta: SnippetMeta; index: SnippetMeta[] }) {
  useDocumentTitle(`Second pass: ${meta.title}`);
  const progress = useProgress();
  const prefs = usePrefs();
  const p = progress[meta.id];
  const isRevealed = p?.status === 'revealed';
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [answer, setAnswer] = useState<RecallAnswer | null>(null);
  const [hit, setHit] = useState<boolean | null>(null);
  const lastLine = useRef<number | null>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);

  // Not revealed yet: a second pass makes no sense, so this is the exercise itself.
  useEffect(() => {
    if (!isRevealed) navigate(hrefFor.exercise(meta.id));
  }, [isRevealed, meta.id]);

  useEffect(() => {
    if (!isRevealed) return;
    let live = true;
    setLoad({ status: 'loading' });
    loadSnippet(meta.id).then(
      (snippet) => live && setLoad({ status: 'ready', snippet }),
      () => live && setLoad({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [meta.id, attempt, isRevealed]);

  useEffect(() => {
    if (answer) resultRef.current?.focus();
  }, [answer]);

  const next = useMemo(() => pickNext(index, progress, effectiveFilters(prefs), prefs.practiceMode, prefs.seed, meta.id, { focus: prefs.focus }), [index, progress, prefs, meta.id]);

  if (!isRevealed) {
    return (
      <div className="page">
        <TopNav current="none" />
        <main className="page-main" id={MAIN_ID} tabIndex={-1}>
          <p role="status">Opening the exercise…</p>
        </main>
      </div>
    );
  }

  const snippet = load.status === 'ready' ? load.snippet : null;
  const done = answer !== null;

  const onToggleLine = (line: number, extend: boolean) => {
    if (done) return;
    setPicked((prev) => {
      const cur = new Set(prev);
      if (extend && lastLine.current !== null) {
        const step = lastLine.current <= line ? 1 : -1;
        for (let n = lastLine.current; n !== line + step && cur.size < MAX_LINE_PICKS; n += step) cur.add(n);
      } else if (cur.has(line)) cur.delete(line);
      else if (cur.size < MAX_LINE_PICKS) cur.add(line);
      return [...cur].sort((a, b) => a - b);
    });
    lastLine.current = line;
  };

  const submit = (a: RecallAnswer) => {
    if (!snippet || done) return;
    const h = recallHit(snippet, a);
    setAnswer(a);
    setHit(h);
    recordRecall(meta.id, h);
  };

  const mainIndex = snippet ? mainFinding(snippet.review, snippet.primary) : null;
  const main = snippet && mainIndex !== null ? snippet.review[mainIndex] : undefined;
  const keyIdea = keyIdeaOf(snippet ?? meta);
  const concept = primaryConcept(meta);
  const check = done && concept ? checkFor(concept) : undefined;

  return (
    <div className="page">
      <TopNav current="none" />
      <main className="page-main again" id={MAIN_ID} tabIndex={-1}>
        <p className="eyebrow">Second pass</p>
        <h1>{meta.title}</h1>
        {load.status === 'loading' && <p role="status">Loading the code…</p>}
        {load.status === 'error' && (
          <div className="state-card">
            <p>This exercise did not load. The connection may have dropped. Your progress is safe.</p>
            <p className="state-actions">
              <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            </p>
          </div>
        )}
        {snippet && (
          <>
            <p className="again-context">{snippet.contextHtml ? <Html html={snippet.contextHtml} /> : snippet.context}</p>
            <section className="again-ask" aria-labelledby="again-ask">
              <h2 id="again-ask" className="again-question">
                Where is the main finding? Tap the line or lines, or choose Nothing to flag.
              </h2>
              {!done && (
                <>
                  <p className="section-hint" role="status">
                    {picked.length === 0 ? `Up to ${MAX_LINE_PICKS} lines.` : `Picked: ${picked.length === 1 ? 'line' : 'lines'} ${formatLines(picked)}${picked.length >= MAX_LINE_PICKS ? ` (the most you can pick)` : ''}.`}
                  </p>
                  <div className="field-actions">
                    <button type="button" className="btn btn-primary" disabled={picked.length === 0} onClick={() => submit({ nothing: false, lines: picked })}>
                      Check my lines
                    </button>
                    <button type="button" className="btn" onClick={() => submit({ nothing: true })}>
                      Nothing to flag
                    </button>
                    {picked.length > 0 && (
                      <button type="button" className="btn btn-quiet" onClick={() => setPicked([])}>
                        Clear lines
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
            {done && hit !== null && (
              <section className="again-result" aria-labelledby="again-result">
                <h2 id="again-result" ref={resultRef} tabIndex={-1} className={hit ? 'again-hit' : 'again-miss'}>
                  {resultWords(snippet, answer, hit, main)}
                </h2>
                {keyIdea && (
                  <div className="again-block">
                    <h3 className="section-label">One thing to remember</h3>
                    <Html html={keyIdea} as="div" className="again-keyidea" />
                  </div>
                )}
                {check && (
                  <div className="again-block">
                    <h3 className="section-label">The check that finds this</h3>
                    <p className="again-check">
                      <strong>{check.title}:</strong> {check.text}
                    </p>
                  </div>
                )}
                {snippet.kind === 'clean' ? (
                  snippet.falseAlarm && (
                    <div className="again-block">
                      <h3 className="section-label">The tempting comment, and why it is wrong</h3>
                      <Html html={snippet.falseAlarm} as="div" />
                    </div>
                  )
                ) : (
                  main && (
                    <div className="again-block">
                      <h3 className="section-label">The expert&rsquo;s main comment · {lineRange(main.start, main.end)}</h3>
                      <Html html={main.html} as="div" />
                    </div>
                  )
                )}
                <div className="field-actions">
                  <a className="btn" href={hrefFor.exercise(meta.id)}>
                    Open the full review
                  </a>
                  {next ? (
                    <a className="btn btn-primary" href={hrefFor.exercise(next.id)}>
                      Next exercise
                    </a>
                  ) : (
                    <a className="btn btn-primary" href={hrefFor.home}>
                      Home
                    </a>
                  )}
                </div>
              </section>
            )}
            <div className="again-code">
              <CodeView html={snippet.code.html} source={snippet.code.source} lang={snippet.lang} title={snippet.title} selecting={!done} selected={answer && !answer.nothing ? answer.lines : picked} onToggleLine={onToggleLine} files={snippet.files} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function resultWords(snippet: Snippet, answer: RecallAnswer, hit: boolean, main: Snippet['review'][number] | undefined): string {
  const where = main ? `${lineRange(main.start, main.end).toLowerCase()}` : 'elsewhere';
  if (snippet.kind === 'clean') return hit ? 'Right: there is nothing to flag here.' : 'This one is clean. The lines you picked look suspicious, but they are fine.';
  if (answer.nothing) return `There is something here: the main finding is on ${where}.`;
  return hit ? `You found it: your lines touch the main finding (${where}).` : `Not this time: the main finding is on ${where}, and you picked ${answer.lines.length === 1 ? 'line' : 'lines'} ${formatLines(answer.lines)}.`;
}
