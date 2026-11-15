// The annotated copy shown on the Review tab after reveal: the same code, rendered a second time,
// with GitHub-style thread cards under the last line each comment references.
import { useMemo, useState } from 'react';
import { SEVERITY_LABEL, SEVERITY_TONE, TAB_SIZE } from '../lib/labels';
import { usePrefs } from '../lib/prefs';
import type { FlagRecord } from '../progress/types';
import type { Lang, ReviewComment } from '../types';
import { copySourceLines, LineContent, useWrap } from './CodeView';
import { Html, Pill, Switch } from './ui';

const CONTEXT = 2;
/** A hidden stretch shorter than this is not worth a "hidden" row: the lines are simply shown. */
const MIN_GAP = 3;

export type ReviewItem =
  | { type: 'line'; n: number }
  | { type: 'gap'; from: number; to: number }
  | { type: 'thread'; comment: ReviewComment; index: number }
  | { type: 'mine'; flag: FlagRecord; index: number };

/** Comments in reading order: by last referenced line, then by first. */
export function sortComments(review: ReviewComment[]): ReviewComment[] {
  return [...review].sort((a, b) => a.end - b.end || a.start - b.start);
}

export const isWholeFile = (c: ReviewComment, total: number) => c.start <= 1 && c.end >= total;

/**
 * A comment about the whole file, or about more than half of it, says nothing about *where* to
 * look. Such ranges are not tinted and do not count as "commented lines" for the Comments only
 * view; the thread card is still shown, anchored under its last line.
 */
export const isBroad = (c: ReviewComment, total: number) => isWholeFile(c, total) || c.end - c.start + 1 > total / 2;

export function rangeLabel(c: ReviewComment, total: number): string {
  if (isWholeFile(c, total)) return 'Whole file';
  return c.start === c.end ? `Line ${c.start}` : `Lines ${c.start}–${c.end}`;
}

/** Lines kept by "Comments only": every commented range in full, plus two lines of context. */
export function visibleLines(review: ReviewComment[], total: number): Set<number> {
  const keep = new Set<number>();
  const add = (from: number, to: number) => {
    for (let n = Math.max(1, from); n <= Math.min(total, to); n++) keep.add(n);
  };
  for (const c of review) {
    if (isBroad(c, total)) add(c.end - CONTEXT, c.end + CONTEXT); // just the anchor for the card
    else add(c.start - CONTEXT, c.end + CONTEXT);
  }
  // Never collapse a stretch shorter than MIN_GAP lines.
  let gapStart = 0;
  for (let n = 1; n <= total + 1; n++) {
    const hidden = n <= total && !keep.has(n);
    if (hidden && !gapStart) gapStart = n;
    if (!hidden && gapStart) {
      if (n - gapStart < MIN_GAP) add(gapStart, n - 1);
      gapStart = 0;
    }
  }
  return keep;
}

/**
 * Interleaves code lines, collapsed gaps and thread cards (each directly under its last line).
 * `expanded` holds the first line of every gap the learner has opened.
 */
export function buildReviewItems(review: ReviewComment[], total: number, commentsOnly: boolean, expanded: ReadonlySet<number> = new Set(), mine: FlagRecord[] = []): ReviewItem[] {
  const sorted = sortComments(review);
  // The learner's own comments keep their lines visible too, so "Comments only" shows both reviews.
  const mineAsComments: ReviewComment[] = mine.map((f) => ({ start: f.start, end: f.end, severity: 'nit', html: '' }));
  const keep = commentsOnly ? visibleLines([...sorted, ...mineAsComments], total) : null;
  const gapOf = new Map<number, number>(); // line → first line of the gap it belongs to
  if (keep) {
    let start = 0;
    for (let n = 1; n <= total; n++) {
      if (keep.has(n)) start = 0;
      else {
        if (!start) start = n;
        gapOf.set(n, start);
      }
    }
  }
  const items: ReviewItem[] = [];
  let gapStart = 0;
  const closeGap = (before: number) => {
    if (gapStart) items.push({ type: 'gap', from: gapStart, to: before });
    gapStart = 0;
  };
  for (let n = 1; n <= total; n++) {
    const gap = gapOf.get(n);
    if (gap !== undefined && !expanded.has(gap)) {
      if (!gapStart) gapStart = n;
      continue;
    }
    closeGap(n - 1);
    items.push({ type: 'line', n });
    sorted.forEach((comment, index) => {
      if (Math.min(comment.end, total) === n) items.push({ type: 'thread', comment, index });
    });
    mine.forEach((flag, index) => {
      if (Math.min(flag.end, total) === n) items.push({ type: 'mine', flag, index });
    });
  }
  closeGap(total);
  return items;
}

/** For each line, the index of the narrowest focused (not broad) comment covering it. */
export function narrowestCover(sorted: ReviewComment[], total: number): (number | undefined)[] {
  const cover: (number | undefined)[] = new Array<number | undefined>(total + 1).fill(undefined);
  sorted.forEach((c, i) => {
    if (isBroad(c, total)) return;
    for (let n = Math.max(1, c.start); n <= Math.min(total, c.end); n++) {
      const cur = cover[n];
      const curSpan = cur === undefined ? Infinity : sorted[cur]!.end - sorted[cur]!.start;
      if (c.end - c.start < curSpan) cover[n] = i;
    }
  });
  return cover;
}

export function AnnotatedCode({
  html,
  source,
  lang,
  review,
  mine = [],
  noticeFirst,
  files,
}: {
  html: string[];
  source: string;
  lang: Lang;
  review: ReviewComment[];
  /** The learner's own comments, shown as "You" threads next to the expert's. */
  mine?: FlagRecord[];
  /** Lines the expert reads first: marked "Start here". */
  noticeFirst?: [number, number];
  /** Multi-file exercises: a header row before each file's first line. */
  files?: { name: string; start: number; end: number }[];
}) {
  const sourceLines = useMemo(() => source.split('\n'), [source]);
  const prefs = usePrefs();
  const wrap = useWrap();
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
  const [active, setActive] = useState<number | null>(null);
  const tabSize = TAB_SIZE[lang];
  const total = html.length;
  const sorted = useMemo(() => sortComments(review), [review]);
  const items = useMemo(() => buildReviewItems(sorted, total, commentsOnly, expanded, mine), [sorted, total, commentsOnly, expanded, mine]);
  const fileAt = useMemo(() => new Map((files ?? []).map((f) => [f.start, f.name])), [files]);
  const cover = useMemo(() => narrowestCover(sorted, total), [sorted, total]);
  const activeComment = active === null ? undefined : sorted[active];

  return (
    <div className="review">
      <div className="review-bar">
        <p className="review-count">
          <span className="review-caption">Annotated copy</span>
          {sorted.length} review {sorted.length === 1 ? 'comment' : 'comments'}
          {mine.length > 0 && `, ${mine.length} of yours`}
        </p>
        <Switch
          checked={commentsOnly}
          onChange={(v) => {
            setCommentsOnly(v);
            setExpanded(new Set());
          }}
          label="Comments only"
        />
      </div>
      <div
        className={`code-scroll code-annotated${wrap ? ' is-wrap' : ''}`}
        style={{ ['--code-fs' as string]: `${prefs.fontSize}px`, tabSize }}
        role="region"
        aria-label="Annotated copy of the code with review comments"
        tabIndex={0}
      >
        <div className="code-body" onCopy={(e) => copySourceLines(e, sourceLines)}>
          {items.map((item) => {
            if (item.type === 'gap') {
              const count = item.to - item.from + 1;
              return (
                <div key={`gap-${item.from}`} className="code-gap">
                  <button type="button" className="code-gap-btn" onClick={() => setExpanded((prev) => new Set(prev).add(item.from))}>
                    Show lines {item.from}–{item.to} <span className="code-gap-count">({count} hidden)</span>
                  </button>
                </div>
              );
            }
            if (item.type === 'mine') {
              const { flag, index } = item;
              const where = flag.start === flag.end ? `Line ${flag.start}` : `Lines ${flag.start}–${flag.end}`;
              return (
                <div key={`m-${index}`} className="thread-slot">
                  <article className="thread thread-mine" aria-label={`Your ${SEVERITY_LABEL[flag.severity].toLowerCase()} comment, ${where.toLowerCase()}`}>
                    <header className="thread-head">
                      <Pill tone="blue">You</Pill>
                      <Pill tone={SEVERITY_TONE[flag.severity]}>{SEVERITY_LABEL[flag.severity]}</Pill>
                      <span className="thread-range-static">{where}</span>
                    </header>
                    <div className="thread-body">{flag.text || <em>No text, just the flag.</em>}</div>
                  </article>
                </div>
              );
            }
            if (item.type === 'line') {
              const idx = cover[item.n];
              const c = idx === undefined ? undefined : sorted[idx];
              const inActive = activeComment !== undefined && item.n >= activeComment.start && item.n <= activeComment.end;
              const tone = inActive && activeComment ? SEVERITY_TONE[activeComment.severity] : c ? SEVERITY_TONE[c.severity] : null;
              const start = noticeFirst !== undefined && item.n >= noticeFirst[0] && item.n <= noticeFirst[1];
              const file = fileAt.get(item.n);
              return (
                <div key={`l-${item.n}`} className="cl-wrap">
                  {file && (
                    <div className="code-file" role="presentation">
                      {file}
                    </div>
                  )}
                  {start && item.n === noticeFirst![0] && (
                    <div className="code-start" role="note">
                      Start here: the expert reads {noticeFirst![0] === noticeFirst![1] ? `line ${noticeFirst![0]}` : `lines ${noticeFirst![0]}–${noticeFirst![1]}`} first.
                    </div>
                  )}
                  <div className={`cl${tone ? ` is-tint mark-${tone}` : ''}${inActive ? ' is-active' : ''}${start ? ' is-start' : ''}`} data-line={item.n}>
                    <span className="ln">{item.n}</span>
                    <LineContent html={html[item.n - 1] ?? ''} tabSize={tabSize} />
                  </div>
                </div>
              );
            }
            const { comment, index } = item;
            const tone = SEVERITY_TONE[comment.severity];
            const where = rangeLabel(comment, total);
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
