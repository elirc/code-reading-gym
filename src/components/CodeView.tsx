// The original code view. It renders the snippet and nothing else: no hints, no annotations,
// no kind. Review comments live on a separate annotated copy (AnnotatedCode), never here.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { copyText } from '../lib/clipboard';
import { useIsNarrow } from '../lib/hooks';
import { TAB_SIZE } from '../lib/labels';
import { FONT_MAX, FONT_MIN, setPrefs, usePrefs } from '../lib/prefs';
import type { Lang } from '../types';

const LONG_LINES = 60;

/**
 * Splits a highlighted line into its leading whitespace and the rest of the HTML.
 *
 * The indentation is rendered in its own non-wrapping box (LineContent), outside the wrappable
 * text. That is what keeps a wrapped line honest: the first token always starts on the row beside
 * the line number, and continuation rows hang under it. (With the indentation inside the wrappable
 * flow, a long first token made the browser break after the whitespace and show a blank first row.)
 */
export function splitIndent(html: string): { indent: string; rest: string } {
  let indent = '';
  let rest = '';
  let i = 0;
  while (i < html.length) {
    const ch = html[i]!;
    if (ch === '<') {
      const close = html.indexOf('>', i);
      if (close === -1) break;
      rest += html.slice(i, close + 1);
      i = close + 1;
    } else if (ch === ' ' || ch === '\t') {
      indent += ch;
      i += 1;
    } else break;
  }
  return { indent, rest: rest + html.slice(i) };
}

/** One line of code: indentation box + text. Used by every code surface in the app. */
export const LineContent = memo(function LineContent({ html }: { html: string }) {
  const { indent, rest } = useMemo(() => splitIndent(html), [html]);
  return (
    <span className="lc">
      <span className="li">{indent}</span>
      <span className="lt" dangerouslySetInnerHTML={{ __html: rest }} />
    </span>
  );
});

/** Wrap: the learner's choice, else on for phone widths and off for anything wider. */
export function useWrap(): boolean {
  const prefs = usePrefs();
  const narrow = useIsNarrow();
  return prefs.wrap === 'auto' ? narrow : prefs.wrap === 'on';
}

interface LineProps {
  n: number;
  html: string;
  pressed: boolean;
  tint: boolean;
  picked: boolean;
  /** Roving tabindex: exactly one line number is in the tab order. */
  tabStop: boolean;
}

const Line = memo(function Line({ n, html, pressed, tint, picked, tabStop }: LineProps) {
  return (
    <div className={`cl${tint ? ' is-tint' : ''}${picked ? ' is-picked' : ''}`} data-line={n}>
      <button type="button" className="ln" aria-label={`Line ${n}`} aria-pressed={pressed} tabIndex={tabStop ? 0 : -1}>
        {n}
      </button>
      <LineContent html={html} />
    </div>
  );
});

export interface CodeViewProps {
  html: string[];
  source: string;
  lang: Lang;
  /** Neutral title, used for the accessible name of the code region. */
  title: string;
  /** True while a line question is collecting an answer: tapping a line selects it. */
  selecting?: boolean;
  /** Lines chosen for the active line question. */
  selected?: number[];
  onToggleLine?: (line: number, extendRange: boolean) => void;
}

export const CODE_REGION_ID = 'code-region';

export function CodeView({ html, source, lang, title, selecting = false, selected, onToggleLine }: CodeViewProps) {
  const prefs = usePrefs();
  const wrap = useWrap();
  const [highlighted, setHighlighted] = useState<ReadonlySet<number>>(() => new Set());
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const [jump, setJump] = useState('');
  const [tabLine, setTabLine] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const tabSize = TAB_SIZE[lang];
  const picked = useMemo(() => new Set(selected ?? []), [selected]);
  const long = html.length > LONG_LINES;

  const toggleHighlight = useCallback((n: number) => {
    setHighlighted((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  }, []);

  // One delegated handler for all lines keeps long snippets cheap to render.
  const onBodyClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-line]');
    if (!row) return;
    const n = Number(row.dataset.line);
    const onNumber = target.closest('.ln') !== null;
    if (selecting) {
      // Dragging to select text should not count as a tap on the line.
      if (!onNumber && (window.getSelection?.()?.toString() ?? '') !== '') return;
      onToggleLine?.(n, e.shiftKey);
    } else if (onNumber) {
      toggleHighlight(n);
    }
  };

  // Roving tabindex: Tab reaches one line number; arrows, Home/End and Page keys move between them.
  const lineButton = (n: number) => scrollRef.current?.querySelector<HTMLElement>(`[data-line="${n}"] > .ln`);
  const onBodyKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-line]');
    if (!row || !(e.target as HTMLElement).classList.contains('ln')) return;
    const n = Number(row.dataset.line);
    const moves: Record<string, number> = { ArrowDown: n + 1, ArrowUp: n - 1, Home: 1, End: html.length, PageDown: n + 10, PageUp: n - 10 };
    const to = moves[e.key];
    if (to === undefined) return;
    e.preventDefault();
    lineButton(Math.min(html.length, Math.max(1, to)))?.focus();
  };
  const onBodyFocus = (e: FocusEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-line]');
    if (row && (e.target as HTMLElement).classList.contains('ln')) setTabLine(Number(row.dataset.line));
  };

  // Slim scroll indicator: position is written straight to the DOM, so scrolling never re-renders the code.
  const syncThumb = useCallback(() => {
    const el = scrollRef.current;
    const thumb = thumbRef.current;
    if (!el || !thumb) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 1) {
      thumb.style.display = 'none';
      return;
    }
    thumb.style.display = 'block';
    thumb.style.height = `${Math.max(8, (clientHeight / scrollHeight) * 100)}%`;
    thumb.style.top = `${(scrollTop / scrollHeight) * 100}%`;
  }, []);

  useEffect(() => {
    if (!long) return;
    syncThumb();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncThumb);
    ro.observe(el);
    return () => ro.disconnect();
  }, [long, syncThumb, wrap, prefs.fontSize]);

  const onJump = (e: FormEvent) => {
    e.preventDefault();
    const n = Math.min(html.length, Math.max(1, Math.round(Number(jump))));
    if (!Number.isFinite(n)) return;
    setHighlighted((prev) => new Set(prev).add(n));
    setTabLine(n);
    const row = scrollRef.current?.querySelector<HTMLElement>(`[data-line="${n}"]`);
    row?.scrollIntoView?.({ block: 'center' });
    setJump(String(n));
  };

  const onCopy = async () => {
    const ok = await copyText(source);
    setCopied(ok ? 'ok' : 'failed');
    window.setTimeout(() => setCopied('idle'), 2000);
  };

  const setFont = (delta: number) => setPrefs({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, prefs.fontSize + delta)) });

  return (
    <div className="code">
      <div className="code-bar" role="toolbar" aria-label="Code view options">
        <button type="button" className="btn btn-quiet" aria-pressed={wrap} onClick={() => setPrefs({ wrap: wrap ? 'off' : 'on' })}>
          Wrap
        </button>
        <div className="btn-pair">
          <button type="button" className="btn btn-quiet" aria-label="Smaller code text" disabled={prefs.fontSize <= FONT_MIN} onClick={() => setFont(-1)}>
            A−
          </button>
          <button type="button" className="btn btn-quiet" aria-label="Larger code text" disabled={prefs.fontSize >= FONT_MAX} onClick={() => setFont(1)}>
            A+
          </button>
        </div>
        {long && (
          <form className="jump" onSubmit={onJump}>
            <label htmlFor="jump-line" className="narrow-sr">
              Jump to line
            </label>
            <input id="jump-line" type="text" placeholder="Line" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            <button type="submit" className="btn btn-quiet" disabled={jump === ''}>
              Go
            </button>
          </form>
        )}
        <button type="button" className="btn btn-quiet code-copy" aria-label={copied === 'idle' ? 'Copy code' : undefined} onClick={onCopy}>
          {copied === 'ok' ? (
            'Copied'
          ) : copied === 'failed' ? (
            'Copy failed'
          ) : (
            <span>
              Copy<span className="wide-only"> code</span>
            </span>
          )}
        </button>
        <span className="sr-only" role="status">
          {copied === 'ok' ? 'Code copied to clipboard' : copied === 'failed' ? 'Could not copy the code' : ''}
        </span>
      </div>
      <div className="code-frame">
        <div
          ref={scrollRef}
          id={CODE_REGION_ID}
          className={`code-scroll code-fill${wrap ? ' is-wrap' : ''}${selecting ? ' is-selecting' : ''}`}
          style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize }}
          role="region"
          aria-label={`Code: ${title}, ${html.length} lines`}
          tabIndex={0}
          onScroll={long ? syncThumb : undefined}
        >
          <div className="code-body" onClick={onBodyClick} onKeyDown={onBodyKeyDown} onFocus={onBodyFocus}>
            {html.map((line, i) => {
              const n = i + 1;
              const isPicked = picked.has(n);
              const isHl = highlighted.has(n);
              return <Line key={n} n={n} html={line} tint={isHl || isPicked} picked={isPicked} pressed={selecting ? isPicked : isHl} tabStop={n === tabLine} />;
            })}
          </div>
        </div>
        {long && (
          <div className="scroll-ind" aria-hidden="true">
            <div className="scroll-thumb" ref={thumbRef} />
          </div>
        )}
      </div>
    </div>
  );
}
