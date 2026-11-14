// Pull-request exercises: the author's description of the change, and the change itself on demand.
// Shown before reveal, so it holds only what a reviewer would see on a real PR: no verdict, no review.
import type { Snippet } from '../types';
import { Html } from './ui';
import { DiffCode } from './Writeup';

export function PrPanel({ snippet }: { snippet: Snippet }) {
  const pr = snippet.pr;
  if (!pr) return null;
  const added = pr.diff.filter((d) => d.t === '+').length;
  const removed = pr.diff.filter((d) => d.t === '-').length;
  return (
    <div className="pr-panel">
      <p className="pr-kicker">Pull request</p>
      <Html as="div" className="prose pr-desc" html={pr.descriptionHtml} />
      <details className="pr-diff">
        <summary>
          Show the changes (+{added} −{removed}). The code below is the new version; line numbers refer to it.
        </summary>
        <DiffCode diff={pr.diff} lang={snippet.lang} label="Changes in this pull request" />
      </details>
    </div>
  );
}
