// After reveal, right under the verdict: the one sentence to keep, and the reading move that finds this.
// Both read spoiler fields (keyIdea, the snippet's concepts) and are mounted only inside the reveal panel.
import { checkFor, CHECKS, type Check } from '../lib/checks';
import type { Snippet } from '../types';
import { hrefFor } from '../lib/router';
import { Html } from './ui';

/** "One thing to remember": the snippet's key idea. Nothing at all when the data has none. */
export function Recap({ keyIdea }: { keyIdea: string | undefined }) {
  if (!keyIdea) return null;
  return (
    <section className="recap" aria-labelledby="recap-heading">
      <h3 id="recap-heading" className="section-label">
        One thing to remember
      </h3>
      <Html as="div" className="recap-text prose-inline" html={keyIdea} />
    </section>
  );
}

/**
 * The check that finds this snippet's main point. A clean snippet's lesson is to find the line that
 * already handles the worry before objecting, so it gets "approve"; otherwise the check of its concept.
 */
export function checkForSnippet(snippet: Pick<Snippet, 'kind'>, concept: string | undefined): Check | undefined {
  if (snippet.kind === 'clean') return CHECKS.approve;
  return concept ? checkFor(concept) : undefined;
}

/** "Your note from last time": the learner's own words from an earlier snippet with the same concept. */
export function PastNote({ past }: { past: { meta: { id: string; title: string }; note: string; conceptName: string } | null | undefined }) {
  if (!past) return null;
  return (
    <section className="past-note" aria-labelledby="past-note-heading">
      <h3 id="past-note-heading" className="section-label">
        Your note from last time
      </h3>
      <blockquote className="past-note-text">{past.note}</blockquote>
      <p className="past-note-src">
        On <a href={hrefFor.exercise(past.meta.id)}>{past.meta.title}</a>, also about {past.conceptName}. Does it still hold?
      </p>
    </section>
  );
}

/** A check as one line: its title in bold, unless the sentence already starts with it. */
export function CheckText({ check }: { check: Check }) {
  if (check.text.toLowerCase().startsWith(check.title.toLowerCase())) return <>{check.text}</>;
  return (
    <>
      <strong className="check-title">{check.title}.</strong> {check.text}
    </>
  );
}

export function CheckLine({ check }: { check: Check | undefined }) {
  if (!check) return null;
  return (
    <section className="check-line" aria-labelledby="check-line-heading">
      <h3 id="check-line-heading" className="section-label">
        The check that finds this
      </h3>
      <p>
        <CheckText check={check} />
      </p>
    </section>
  );
}
