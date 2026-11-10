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

function DiffCode({ diff, lang }: { diff: DiffLine[]; lang: Lang }) {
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
      <div className={`code-scroll code-embedded code-diff${wrap ? ' is-wrap' : ''}`} style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize: TAB_SIZE[lang] }} role="region" aria-label="Diff between the original and the improved code" tabIndex={0}>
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
  const [mode, setMode] = useState<Mode>('improved');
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

export function Writeup({ snippet }: { snippet: Snippet }) {
  const noun = snippet.kind === 'bug' ? 'Fixed' : 'Improved';
  let mounted = false;
  const sections = snippet.writeup.map((s, i) => {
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
    </article>
  );
}
