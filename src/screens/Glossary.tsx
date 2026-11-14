// Glossary ("Concepts"): what each smell, bug class and refactoring means, what to look for in code,
// the reading check that finds it, and where the learner stands with it.
// Each entry is a collapsed row (name, state word, "Look for" cue); opening it shows the rest.
// SPOILER RULE: examples, key ideas and states come from snippets the learner has already revealed.
import { useEffect, useMemo, useState } from 'react';
import { Html, MAIN_ID, Segmented, TopNav } from '../components/ui';
import { checkFor } from '../lib/checks';
import type { GlossaryKind } from '../lib/glossary';
import { findEntry, KIND_TITLE, searchGlossary } from '../lib/glossaryIndex';
import { useDocumentTitle } from '../lib/hooks';
import { type ConceptLevel, conceptStates, keyIdeaOf } from '../lib/learning';
import { hrefFor } from '../lib/router';
import { useProgress } from '../progress/state';
import type { SnippetMeta } from '../types';
import '../styles/r2-concepts.css';

/**
 * Renders `code` spans in glossary text as <code>; everything else stays plain text.
 * Safe by construction: the string is split, never parsed as HTML.
 */
export function withCode(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) => (part.length > 2 && part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part));
}

const slug = (name: string) => `term-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** Concept states as words: no scores, no percentages. */
export const STATE_WORD: Record<ConceptLevel, string> = { review: 'In review', solid: 'Solid', met: 'Met' };

/** Revealed snippets that carry a catalog name as a smell, bug class, tag or "resembles". */
function examplesFor(name: string, index: SnippetMeta[], revealed: (id: string) => boolean): SnippetMeta[] {
  const n = name.toLowerCase();
  const kebab = n.replace(/\s+/g, '-');
  return index.filter(
    (m) => revealed(m.id) && ((m.smells ?? []).some((s) => s.toLowerCase() === n) || m.bugClass === kebab || m.bugClass === n || m.tags.includes(kebab) || (m.resembles ?? []).some((r) => r.toLowerCase() === n || r === kebab)),
  );
}

type Filter = GlossaryKind | 'all' | 'mine';

export function Glossary({ index, term }: { index: SnippetMeta[]; term?: string }) {
  useDocumentTitle('Glossary');
  const progress = useProgress();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const focus = term ? findEntry(term) : undefined;
  const [open, setOpen] = useState<Set<string>>(() => new Set(focus ? [focus.name] : []));
  const revealed = (id: string) => {
    const p = progress[id];
    return p?.status === 'revealed' && !p.reset;
  };

  // One state per glossary entry. conceptStates lists "In review" first, so it wins a tie.
  const states = useMemo(() => {
    const out = new Map<string, ConceptLevel>();
    for (const s of conceptStates(index, progress)) {
      const name = findEntry(s.concept)?.name;
      if (name && !out.has(name)) out.set(name, s.level);
    }
    return out;
  }, [index, progress]);

  const list = useMemo(() => {
    const found = searchGlossary(query, filter === 'all' || filter === 'mine' ? undefined : filter);
    return filter === 'mine' ? found.filter((e) => states.has(e.name)) : found;
  }, [query, filter, states]);

  useEffect(() => {
    if (!focus) return;
    // The linked entry is shown even when a search or filter would hide it.
    setQuery('');
    setFilter('all');
    setOpen((prev) => (prev.has(focus.name) ? prev : new Set(prev).add(focus.name)));
    const id = slug(focus.name);
    const t = window.setTimeout(() => {
      const el = document.getElementById(id);
      el?.scrollIntoView?.({ block: 'start' });
      (el?.querySelector<HTMLElement>('.concept-toggle') ?? el)?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [focus]);

  const toggle = (name: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const groups = (['smell', 'bug-class', 'refactoring'] as const).map((k) => ({ k, items: list.filter((e) => e.kind === k) })).filter((g) => g.items.length > 0);

  return (
    <div className="page">
      <TopNav current="glossary" />
      <main className="page-main glossary" id={MAIN_ID} tabIndex={-1}>
        <div className="glossary-head">
          <h1>Glossary</h1>
          <p className="glossary-sub">Concepts and what to look for</p>
        </div>
        <p className="section-hint">Open a concept for its meaning and the reading check that finds it. Examples link only to exercises you have revealed.</p>
        <div className="search">
          <label htmlFor="glossary-search" className="sr-only">
            Search the glossary
          </label>
          <input id="glossary-search" type="search" value={query} placeholder="Search terms" autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Segmented
          label="Show"
          value={filter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'smell', label: 'Smells' },
            { value: 'bug-class', label: 'Bug classes' },
            { value: 'refactoring', label: 'Refactorings' },
            { value: 'mine', label: 'Mine' },
          ]}
          onChange={setFilter}
        />
        {groups.length === 0 && (
          <p className="state-card">
            {filter === 'mine' && !query ? 'No concepts yet. The concepts of exercises you reveal are listed here.' : 'No term matches. Try a shorter search.'}
          </p>
        )}
        {groups.map(({ k, items }) => (
          <section key={k} aria-labelledby={`g-${k}`}>
            <h2 id={`g-${k}`} className="section-label">
              {KIND_TITLE[k]} ({items.length})
            </h2>
            <dl className="glossary-list">
              {items.map((e) => {
                const isOpen = open.has(e.name);
                const level = states.get(e.name);
                const word = level ? STATE_WORD[level] : undefined;
                const panelId = `${slug(e.name)}-more`;
                return (
                  <div key={e.name} id={slug(e.name)} tabIndex={-1} className={`glossary-entry concept-row${isOpen ? ' is-open' : ''}${focus?.name === e.name ? ' is-focus' : ''}`}>
                    <dt className="concept-head">
                      {e.name}
                      {word && (
                        <span className="concept-state" data-level={level}>
                          {word}
                        </span>
                      )}
                      <button
                        type="button"
                        className="concept-toggle"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        aria-label={word ? `${e.name}, ${word}` : e.name}
                        onClick={() => toggle(e.name)}
                      >
                        <span className="concept-chevron" aria-hidden="true" />
                      </button>
                    </dt>
                    <dd className="concept-body">
                      <p className="glossary-look">
                        <span className="glossary-look-k">Look for:</span> {withCode(e.lookFor)}
                      </p>
                      <div id={panelId} className="concept-panel" hidden={!isOpen}>
                        {isOpen && <ConceptDetails name={e.name} definition={e.definition} related={e.related} examples={examplesFor(e.name, index, revealed)} />}
                      </div>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </main>
    </div>
  );
}

function ConceptDetails({ name, definition, related, examples }: { name: string; definition: string; related?: string[]; examples: SnippetMeta[] }) {
  const check = checkFor(name);
  return (
    <>
      <p className="concept-def">{withCode(definition)}</p>
      {check && (
        <p className="concept-check">
          <span className="glossary-look-k">How to find it:</span> {check.text}
        </p>
      )}
      {related && related.length > 0 && (
        <p className="glossary-related">
          Related:{' '}
          {related.map((r, i) => (
            <span key={r}>
              {i > 0 && ', '}
              <a href={hrefFor.term(r)}>{r}</a>
            </span>
          ))}
        </p>
      )}
      {examples.length > 0 && (
        <div className="glossary-examples">
          <p className="glossary-look-k">Seen in:</p>
          <ul className="concept-seen">
            {examples.map((m) => {
              const key = keyIdeaOf(m);
              return (
                <li key={m.id}>
                  <a href={hrefFor.exercise(m.id)}>{m.title}</a>
                  {key && <Html as="span" className="concept-key" html={key} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
