// The annotated copy shown on the Review tab after reveal: the same code, rendered a second time,
// with GitHub-style thread cards under the last line each comment references.
import { useMemo, useState } from 'react';
import { lineRange, SEVERITY_LABEL, SEVERITY_TONE, TAB_SIZE } from '../lib/labels';
import { usePrefs } from '../lib/prefs';
import type { Lang, ReviewComment } from '../types';
import { indentColumns, useWrap } from './CodeView';
import { Html, Pill, Switch } from './ui';

const CONTEXT = 2;
/** In "Comments only", a range longer than this shows its first and last lines with the middle elided. */
const LONG_RANGE = 12;

export type ReviewItem =
  | { type: 'line'; n: number }
  | { type: 'gap'; from: number; to: number }
  | { type: 'thread'; comment: ReviewComment; index: number };

/** Comments in reading order: by last referenced line, then by first. */
export function sortComments(review: ReviewComment[]): ReviewComment[] {
  return [...review].sort((a, b) => a.end - b.end || a.start - b.start);
}

export function visibleLines(review: ReviewComment[], total: number): Set<number> {
  const keep = new Set<number>();
  const add = (from: number, to: number) => {
    for (let n = Math.max(1, from); n <= Math.min(total, to); n++) keep.add(n);
  };
  for (const c of review) {
    if (c.end - c.start + 1 <= LONG_RANGE) add(c.start - CONTEXT, c.end + CONTEXT);
    else {
      add(c.start - CONTEXT, c.start + CONTEXT);
      add(c.end - CONTEXT, c.end + CONTEXT);
    }
  }
  return keep;
}

/** Interleaves code lines, elided gaps and thread cards (each directly under its last line). */
export function buildReviewItems(review: ReviewComment[], total: number, commentsOnly: boolean): ReviewItem[] {
  const sorted = sortComments(review);
  const keep = commentsOnly ? visibleLines(sorted, total) : null;
  const items: ReviewItem[] = [];
  let gapStart = 0;
  const closeGap = (before: number) => {
    if (gapStart) items.push({ type: 'gap', from: gapStart, to: before });
    gapStart = 0;
  };
  for (let n = 1; n <= total; n++) {
    if (keep && !keep.has(n)) {
      if (!gapStart) gapStart = n;
      continue;
    }
    closeGap(n - 1);
    items.push({ type: 'line', n });
    sorted.forEach((comment, index) => {
      if (Math.min(comment.end, total) === n) items.push({ type: 'thread', comment, index });
    });
  }
  closeGap(total);
  return items;
}

/** For each line, the index of the narrowest comment covering it (drives the gutter marker tone). */
function narrowestCover(sorted: ReviewComment[], total: number): (number | undefined)[] {
  const cover: (number | undefined)[] = new Array<number | undefined>(total + 1).fill(undefined);
  sorted.forEach((c, i) => {
    for (let n = Math.max(1, c.start); n <= Math.min(total, c.end); n++) {
      const cur = cover[n];
      const curSpan = cur === undefined ? Infinity : sorted[cur]!.end - sorted[cur]!.start;
      if (c.end - c.start < curSpan) cover[n] = i;
    }
  });
  return cover;
}

export function AnnotatedCode({ html, source, lang, review }: { html: string[]; source: string; lang: Lang; review: ReviewComment[] }) {
  const prefs = usePrefs();
  const wrap = useWrap();
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const tabSize = TAB_SIZE[lang];
  const total = html.length;
  const sorted = useMemo(() => sortComments(review), [review]);
  const items = useMemo(() => buildReviewItems(sorted, total, commentsOnly), [sorted, total, commentsOnly]);
  const cover = useMemo(() => narrowestCover(sorted, total), [sorted, total]);
  const indents = useMemo(() => indentColumns(source, tabSize), [source, tabSize]);
  const activeComment = active === null ? undefined : sorted[active];

  return (
    <div className="review">
      <div className="review-bar">
        <p className="review-count">
          {sorted.length} review {sorted.length === 1 ? 'comment' : 'comments'}
        </p>
        <Switch checked={commentsOnly} onChange={setCommentsOnly} label="Comments only" />
      </div>
      <div
        className={`code-scroll code-annotated tok${wrap ? ' is-wrap' : ''}`}
        style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize }}
        role="region"
        aria-label="Annotated copy of the code with review comments"
        tabIndex={0}
      >
        <div className="code-body">
          {items.map((item) => {
            if (item.type === 'gap') {
              const count = item.to - item.from + 1;
              return (
                <div key={`gap-${item.from}`} className="code-gap">
                  <span className="code-gap-text">
                    {count === 1 ? `Line ${item.from} hidden` : `Lines ${item.from}–${item.to} hidden`}
                  </span>
                </div>
              );
            }
            if (item.type === 'line') {
              const idx = cover[item.n];
              const c = idx === undefined ? undefined : sorted[idx];
              const inActive = activeComment !== undefined && item.n >= activeComment.start && item.n <= activeComment.end;
              const tone = inActive && activeComment ? SEVERITY_TONE[activeComment.severity] : c ? SEVERITY_TONE[c.severity] : null;
              return (
                <div key={`l-${item.n}`} className={`cl${tone ? ` is-tint mark-${tone}` : ''}${inActive ? ' is-active' : ''}`}>
                  <span className="ln">{item.n}</span>
                  <span className="lc" style={{ ['--ind' as string]: indents[item.n - 1] ?? 0 }} dangerouslySetInnerHTML={{ __html: html[item.n - 1] ?? '' }} />
                </div>
              );
            }
            const { comment, index } = item;
            const tone = SEVERITY_TONE[comment.severity];
            const where = lineRange(comment.start, comment.end);
            return (
              <div key={`t-${index}`} className="thread-slot">
                <article className={`thread thread-${tone}`} aria-label={`${SEVERITY_LABEL[comment.severity]} comment, ${where.toLowerCase()}`}>
                  <header className="thread-head">
                    <Pill tone={tone}>{SEVERITY_LABEL[comment.severity]}</Pill>
                    <button
                      type="button"
                      className="thread-range"
                      aria-pressed={active === index}
                      title="Emphasize these lines"
                      onClick={() => setActive(active === index ? null : index)}
                    >
                      {where}
                    </button>
                  </header>
                  <Html as="div" className="thread-body prose-inline" html={comment.html} />
                </article>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
