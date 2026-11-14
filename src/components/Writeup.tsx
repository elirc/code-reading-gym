// The write-up tab: article typography, with the Improved / Diff / Original toggle mounted where the
// compiled HTML carries its marker.
import { useMemo, useState } from 'react';
import { TAB_SIZE } from '../lib/labels';
import { usePrefs } from '../lib/prefs';
import type { DiffLine, Lang, Snippet } from '../types';
import { copySourceLines, LineContent, useWrap } from './CodeView';
import { Html, Segmented } from './ui';

const MARKER = /<div[^>]*\bdata-crg-improved\b[^>]*>\s*<\/div>/i;
const LEADING_HEADING = /^\s*<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>\s*/i;

type Mode = 'improved' | 'diff' | 'original';

function PlainCode({ lines, source, label, lang }: { lines: string[]; source: string; label: string; lang: Lang }) {
  const prefs = usePrefs();
  const wrap = useWrap();
  const sourceLines = useMemo(() => source.split('\n'), [source]);
  return (
    <div className={`code-scroll code-embedded${wrap ? ' is-wrap' : ''}`} style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize: TAB_SIZE[lang] }} role="region" aria-label={label} tabIndex={0}>
      <div className="code-body" onCopy={(e) => copySourceLines(e, sourceLines)}>
        {lines.map((html, i) => (
          <div key={i} className="cl" data-line={i + 1}>
            <span className="ln">{i + 1}</span>
            <LineContent html={html} tabSize={TAB_SIZE[lang]} />
          </div>
        ))}
      </div>
    </div>
  );
}

const SIGN_LABEL: Record<DiffLine['t'], string> = { ' ': '', '+': 'Added: ', '-': 'Removed: ' };

export interface NumberedDiffLine extends DiffLine {
  /** Line number in the original, absent on added rows. */
  oldNo?: number;
  /** Line number in the improved version, absent on removed rows. */
  newNo?: number;
}

export function numberDiff(diff: DiffLine[]): NumberedDiffLine[] {
  let o = 0;
  let n = 0;
  return diff.map((d) => (d.t === '+' ? { ...d, newNo: ++n } : d.t === '-' ? { ...d, oldNo: ++o } : { ...d, oldNo: ++o, newNo: ++n }));
}

export function DiffCode({ diff, lang, label = 'Diff between the original and the improved code' }: { diff: DiffLine[]; lang: Lang; label?: string }) {
  const prefs = usePrefs();
  const wrap = useWrap();
  const rows = useMemo(() => numberDiff(diff), [diff]);
  const added = diff.filter((d) => d.t === '+').length;
  const removed = diff.filter((d) => d.t === '-').length;
  return (
    <>
      <p className="diff-summary">
        <span className="diff-add-text">+{added} added</span> <span className="diff-del-text">−{removed} removed</span>
      </p>
      <div className={`code-scroll code-embedded code-diff${wrap ? ' is-wrap' : ''}`} style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize: TAB_SIZE[lang] }} role="region" aria-label={label} tabIndex={0}>
        <div className="code-body">
          {rows.map((d, i) => (
            <div key={i} className={`cl${d.t === '+' ? ' diff-add' : d.t === '-' ? ' diff-del' : ''}`}>
              <span className="ln diff-ln">
                <span className="diff-no" aria-hidden="true">
                  {d.oldNo ?? ''}
                </span>
                <span className="diff-no" aria-hidden="true">
                  {d.newNo ?? ''}
                </span>
                <span className="diff-sign" aria-hidden="true">
                  {d.t === ' ' ? '' : d.t === '-' ? '−' : '+'}
                </span>
                <span className="sr-only">{SIGN_LABEL[d.t]}</span>
              </span>
              <LineContent html={d.html} tabSize={TAB_SIZE[lang]} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function ImprovedToggle({ snippet, noun }: { snippet: Snippet; noun: string }) {
  // A bug fix is a few changed lines: the diff says it best. A smell rewrite moves most of the file,
  // so its diff is mostly noise and the improved file reads better.
  const [mode, setMode] = useState<Mode>(snippet.kind === 'bug' && snippet.diff ? 'diff' : 'improved');
  if (!snippet.improved) return null;
  const options: { value: Mode; label: string }[] = [
    { value: 'improved', label: noun },
    ...(snippet.diff ? [{ value: 'diff' as const, label: 'Diff' }] : []),
    { value: 'original', label: 'Original' },
  ];
  return (
    <div className="improved">
      <Segmented label="Code version" value={mode} options={options} onChange={setMode} />
      {mode === 'improved' && <PlainCode lines={snippet.improved.html} source={snippet.improved.source} label={`${noun} code`} lang={snippet.lang} />}
      {mode === 'diff' && snippet.diff && <DiffCode diff={snippet.diff} lang={snippet.lang} />}
      {mode === 'original' && <PlainCode lines={snippet.code.html} source={snippet.code.source} label="Original code" lang={snippet.lang} />}
    </div>
  );
}

/** How the finding was proven: the harness test and what the build recorded when it ran. */
function ProofSection({ snippet }: { snippet: Snippet }) {
  const proof = snippet.proof;
  if (!proof) return null;
  const NAME: Record<string, string> = { original: 'On the original', improved: snippet.kind === 'bug' ? 'On the fix' : 'On the improved version', sabotage: 'With the code removed' };
  const label = (name: string) => NAME[name.split(':').pop() ?? name] ?? name;
  return (
    <section className="writeup-section proof">
      <h3>How this was proven</h3>
      <p className="prose">
        Every exercise ships with a test that the build runs before publishing.{' '}
        {snippet.kind === 'bug'
          ? 'For a bug, the test must fail on the original and pass on the fix.'
          : snippet.kind === 'smell'
            ? 'For a smell, the test pins what the original does, and the improved version must give the same results.'
            : 'For clean code, the test pins the behaviour the review praises, and must fail if the code is removed.'}
      </p>
      <ul className="proof-checks">
        {proof.checks.map((c) => (
          <li key={c.name}>
            <strong>{label(c.name)}:</strong> {c.detail}
          </li>
        ))}
      </ul>
      <details className="proof-test">
        <summary>Show the test ({proof.file})</summary>
        <PlainCode lines={proof.testHtml} source={proof.test} label={`Test file ${proof.file}`} lang={proof.language === 'python' ? 'python' : snippet.lang === 'python' ? 'typescript' : snippet.lang} />
      </details>
    </section>
  );
}

export function Writeup({ snippet }: { snippet: Snippet }) {
  const noun = snippet.kind === 'bug' ? 'Fixed' : 'Improved';
  let mounted = false;
  // Older data still carries a Verdict subsection; the verdict card already says it.
  const sections = snippet.writeup.filter((s) => s.section !== 'Verdict').map((s, i) => {
    // The heading is rendered here; drop a duplicate if the compiled HTML also starts with one.
    const html = s.html.replace(LEADING_HEADING, '');
    const parts = snippet.improved && !mounted ? html.split(MARKER) : [html];
    const hasMarker = parts.length > 1;
    if (hasMarker) mounted = true;
    return (
      <section key={i} className="writeup-section">
        <h3>{s.section}</h3>
        <Html as="div" className="prose" html={parts[0] ?? ''} />
        {hasMarker && (
          <>
            <ImprovedToggle snippet={snippet} noun={noun} />
            {parts.slice(1).join('').trim() !== '' && <Html as="div" className="prose" html={parts.slice(1).join('')} />}
          </>
        )}
      </section>
    );
  });
  return (
    <article className="writeup">
      {sections}
      {snippet.improved && !mounted && (
        // The marker was missing from the compiled HTML: still offer the toggle rather than lose it.
        <section className="writeup-section">
          <h3>{noun} version</h3>
          <ImprovedToggle snippet={snippet} noun={noun} />
        </section>
      )}
      <ProofSection snippet={snippet} />
    </article>
  );
}
