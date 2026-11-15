// Glossary as "Concepts" (round 2, G1-G4): collapsed rows, inline code, the reading check, state words,
// the "Mine" filter, and #/glossary/<term> opening and focusing its entry. Spoiler rule: only revealed
// snippets are named.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CHECKS } from '../lib/checks';
import { findEntry } from '../lib/glossaryIndex';
import { LocalStore, LOCAL_PROGRESS_KEY } from '../progress/LocalStore';
import { initProgress } from '../progress/state';
import type { SnippetProgress } from '../progress/types';
import type { SnippetMeta } from '../types';
import { Glossary } from './Glossary';

vi.mock('../lib/data', async (orig) => ({ ...(await orig<typeof import('../lib/data')>()), prefetchSnippet: () => undefined }));

const meta = (id: string, over: Partial<SnippetMeta> = {}): SnippetMeta => ({
  id, title: `Title ${id}`, lang: 'python', level: 'mid', lines: 30, lengthBucket: 'short', estMinutes: 5, hasQuestions: false, domain: 'shipping',
  kind: 'bug', topic: 'logic', tags: [], headline: `Headline ${id}`, ...over,
});
let minute = 0;
const revealed = (kind: 'bug' | 'smell' | 'clean'): SnippetProgress => {
  const t = new Date(Date.UTC(2026, 10, 1, 9) + ++minute * 60_000).toISOString();
  return { status: 'revealed', updatedAt: t, revealedAt: t, call: { kind, at: t, final: true } };
};

async function show(index: SnippetMeta[], progress: Record<string, SnippetProgress>, term?: string) {
  window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(progress));
  await initProgress({ local: new LocalStore(), remote: null });
  const user = userEvent.setup();
  render(<Glossary index={index} term={term} />);
  return { user };
}

const row = (name: string) => document.getElementById(`term-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)!;
const toggleOf = (name: string) => within(row(name)).getByRole('button', { name: new RegExp(`^${name}`) });

describe('Glossary: collapsed concept rows', () => {
  it('shows name and "Look for" cue per row, no definition text, and keeps heading and subtitle', async () => {
    await show([], {});
    expect(screen.getByRole('heading', { level: 1, name: 'Glossary' })).toBeInTheDocument();
    expect(screen.getByText('Concepts and what to look for')).toBeInTheDocument();
    const entry = findEntry('off-by-one')!;
    expect(within(row('off-by-one')).getByText(/Look for:/)).toBeInTheDocument();
    expect(toggleOf('off-by-one')).toHaveAttribute('aria-expanded', 'false');
    // With every row closed the page holds no definition and no check sentence.
    expect(document.body.textContent).not.toContain(entry.definition);
    expect(document.body.textContent).not.toContain(CHECKS.edges.text);
    expect(screen.queryByText(/How to find it/)).not.toBeInTheDocument();
  });

  it('renders backticked spans as <code>, never as literal backticks', async () => {
    const { user } = await show([], {});
    // lookFor of off-by-one: `i <= arr.length`
    const code = within(row('off-by-one')).getByText('i <= arr.length');
    expect(code.tagName).toBe('CODE');
    // definition of bare except: `except:` (shown once opened)
    await user.click(toggleOf('bare except'));
    const spans = within(row('bare except')).getAllByText('except:');
    expect(spans).toHaveLength(2); // the cue and the definition
    for (const s of spans) expect(s.tagName).toBe('CODE');
    expect(document.querySelector('main')!.textContent).not.toContain('`');
  });

  it('opening a row shows definition, "How to find it" with its check, and related terms; closing hides them', async () => {
    const { user } = await show([], {});
    const entry = findEntry('off-by-one')!;
    await user.click(toggleOf('off-by-one'));
    expect(toggleOf('off-by-one')).toHaveAttribute('aria-expanded', 'true');
    const r = row('off-by-one');
    expect(r.textContent).toContain(entry.definition);
    expect(within(r).getByText(/How to find it/).parentElement!.textContent).toContain(CHECKS.edges.text);
    expect(within(r).getByRole('link', { name: 'wrong-boundary' })).toHaveAttribute('href', '#/glossary/wrong-boundary');
    await user.click(toggleOf('off-by-one'));
    expect(toggleOf('off-by-one')).toHaveAttribute('aria-expanded', 'false');
    expect(document.body.textContent).not.toContain(entry.definition);
  });

  it('refactorings have no reading check', async () => {
    const { user } = await show([], {});
    await user.click(toggleOf('Rename'));
    expect(within(row('Rename')).queryByText(/How to find it/)).not.toBeInTheDocument();
  });

  it('#/glossary/<term> opens, marks and focuses that entry', async () => {
    await show([], {}, 'Flag Argument');
    expect(row('Flag Argument')).toHaveClass('is-focus');
    expect(toggleOf('Flag Argument')).toHaveAttribute('aria-expanded', 'true');
    expect(row('Flag Argument').textContent).toContain(findEntry('Flag Argument')!.definition);
    await waitFor(() => expect(toggleOf('Flag Argument')).toHaveFocus());
    // Other rows stay closed.
    expect(toggleOf('Mysterious Name')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('Glossary: states, Mine and spoilers', () => {
  const missed = meta('cart-1', { title: 'Cart totals', bugClass: 'off-by-one', keyIdea: 'Walk the <code>last</code> item by hand.' });
  const caught = meta('ship-1', { title: 'Shipping rules', kind: 'smell', bugClass: null, smells: ['Flag Argument'] });
  const hidden = meta('page-1', { title: 'Secret pager', bugClass: 'off-by-one', smells: ['Mysterious Name'] });
  const index = [missed, caught, hidden];
  const progress = { 'cart-1': revealed('clean'), 'ship-1': revealed('smell') };

  it('shows state words from the record: a miss is "In review", a catch is "Met", unmet concepts have none', async () => {
    await show(index, progress);
    expect(within(row('off-by-one')).getByText('In review')).toBeInTheDocument();
    expect(within(row('Flag Argument')).getByText('Met')).toBeInTheDocument();
    expect(toggleOf('off-by-one')).toHaveAccessibleName('off-by-one, In review');
    // Mysterious Name is carried only by an unrevealed snippet: no state.
    expect(row('Mysterious Name').querySelector('.concept-state')).toBeNull();
    // Words only: no percentages or scores anywhere.
    expect(document.body.textContent).not.toMatch(/\d+\s*%/);
  });

  it('"Mine" lists only concepts with a state', async () => {
    const { user } = await show(index, progress);
    await user.click(screen.getByRole('button', { name: 'Mine' }));
    const names = [...document.querySelectorAll('.concept-head')].map((d) => d.firstChild?.textContent);
    expect(names.sort()).toEqual(['Flag Argument', 'off-by-one']);
  });

  it('"Mine" with no record says so', async () => {
    const { user } = await show(index, {});
    await user.click(screen.getByRole('button', { name: 'Mine' }));
    expect(screen.getByText(/No concepts yet/)).toBeInTheDocument();
  });

  it('"Seen in" names revealed snippets only, each with its key idea', async () => {
    const { user } = await show(index, progress);
    await user.click(toggleOf('off-by-one'));
    const r = row('off-by-one');
    const links = within(r).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('#/s/'));
    expect(links.map((a) => a.textContent)).toEqual(['Cart totals']);
    expect(within(r).getByText('last').tagName).toBe('CODE');
    expect(r.textContent).toContain('Walk the last item by hand.');
    await user.click(toggleOf('Mysterious Name'));
    expect(document.body.textContent).not.toContain('Secret pager');
  });
});
