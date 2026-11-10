// The original code view. It renders the snippet and nothing else: no hints, no annotations,
// no kind. Review comments live on a separate annotated copy (AnnotatedCode), never here.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { copyText } from '../lib/clipboard';
import { useIsDesktop } from '../lib/hooks';
import { TAB_SIZE } from '../lib/labels';
import { FONT_MAX, FONT_MIN, setPrefs, usePrefs } from '../lib/prefs';
import type { Lang } from '../types';

const LONG_LINES = 60;
const MAX_HANG = 24;

/** Leading whitespace of each line in columns, used for the hanging indent when wrapping. */
export function indentColumns(source: string, tabSize: number): number[] {
  return source.split('\n').map((line) => {
    let cols = 0;
    for (const ch of line) {
      if (ch === ' ') cols += 1;
      else if (ch === '\t') cols += tabSize;
      else break;
    }
    return Math.min(cols, MAX_HANG);
  });
}

/** Same measure for a pre-highlighted line, where only the HTML is at hand (diff rows). */
export function indentOfHtml(html: string, tabSize: number): number {
  return indentColumns(html.replace(/<[^>]*>/g, ''), tabSize)[0] ?? 0;
}

export function useWrap(): boolean {
  const prefs = usePrefs();
  const desktop = useIsDesktop();
  return prefs.wrap === 'auto' ? !desktop : prefs.wrap === 'on';
}

interface LineProps {
  n: number;
  html: string;
  indent: number;
  pressed: boolean;
  tint: boolean;
  picked: boolean;
}

const Line = memo(function Line({ n, html, indent, pressed, tint, picked }: LineProps) {
  return (
    <div className={`cl${tint ? ' is-tint' : ''}${picked ? ' is-picked' : ''}`} data-line={n}>
      <button type="button" className="ln" aria-label={`Line ${n}`} aria-pressed={pressed}>
        {n}
      </button>
      <span className="lc" style={{ ['--ind' as string]: indent }} dangerouslySetInnerHTML={{ __html: html }} />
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

export function CodeView({ html, source, lang, title, selecting = false, selected, onToggleLine }: CodeViewProps) {
  const prefs = usePrefs();
  const wrap = useWrap();
  const [highlighted, setHighlighted] = useState<ReadonlySet<number>>(() => new Set());
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const [jump, setJump] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const tabSize = TAB_SIZE[lang];
  const indents = useMemo(() => indentColumns(source, tabSize), [source, tabSize]);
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
          className={`code-scroll code-fill tok${wrap ? ' is-wrap' : ''}${selecting ? ' is-selecting' : ''}`}
          style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize }}
          role="region"
          aria-label={`Code: ${title}, ${html.length} lines`}
          tabIndex={0}
          onScroll={long ? syncThumb : undefined}
        >
          <div className="code-body" onClick={onBodyClick}>
            {html.map((line, i) => {
              const n = i + 1;
              const isPicked = picked.has(n);
              const isHl = highlighted.has(n);
              return <Line key={n} n={n} html={line} indent={indents[i] ?? 0} tint={isHl || isPicked} picked={isPicked} pressed={selecting ? isPicked : isHl} />;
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
