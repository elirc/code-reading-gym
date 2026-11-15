// Home (round 2): Due for review with a working action per item, three sentences on your reviewing,
// concepts and paths from revealed snippets only, and folded library coverage.
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setPrefs } from '../lib/prefs';
import { LocalStore, LOCAL_PROGRESS_KEY } from '../progress/LocalStore';
import { initProgress } from '../progress/state';
import type { SnippetProgress } from '../progress/types';
import type { SnippetMeta } from '../types';
import { Home } from './Home';

vi.mock('../lib/data', async (orig) => ({ ...(await orig<typeof import('../lib/data')>()), prefetchSnippet: () => undefined }));

const meta = (id: string, over: Partial<SnippetMeta> = {}): SnippetMeta => ({
  id, title: `Title ${id}`, lang: 'python', level: 'mid', lines: 30, lengthBucket: 'short', estMinutes: 5, hasQuestions: false, domain: 'shipping',
  kind: 'bug', topic: 'logic', tags: [], headline: `Headline ${id}`, ...over,
});
let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 1, 9) + ++minute * 60_000).toISOString();
const revealedWith = (kind: 'bug' | 'smell' | 'clean', confidence?: 'sure' | 'guess'): SnippetProgress => {
  const t = at();
  return { status: 'revealed', updatedAt: t, revealedAt: t, call: { kind, at: t, final: true, ...(confidence ? { confidence } : {}) } };
};

async function show(index: SnippetMeta[], progress: Record<string, SnippetProgress>) {
  window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(progress));
  setPrefs({ onboarded: true });
  await initProgress({ local: new LocalStore(), remote: null });
  render(<Home index={index} />);
}

const missedOn = meta('cart-1', { title: 'Cart totals', bugClass: 'off-by-one', path: 'data-correctness' });
const plain = (id: string) => meta(id);

describe('Home: Due for review', () => {
  it('offers a sibling as "A re-test is ready" without naming the concept or the sibling path', async () => {
    const sibling = meta('sib-1', { title: 'Sibling', bugClass: 'off-by-one', path: 'async' });
    await show([missedOn, plain('x-0'), plain('x-1'), sibling], { 'cart-1': revealedWith('clean'), 'x-0': revealedWith('bug'), 'x-1': revealedWith('bug') });
    const due = screen.getByRole('region', { name: 'Due for review' });
    const link = within(due).getByRole('link', { name: 'A re-test is ready' });
    expect(link).toHaveAttribute('href', '#/s/sib-1');
    expect(due.textContent?.toLowerCase()).not.toContain('off-by-one');
    // Nothing on the page names the unrevealed sibling's path; the revealed one's path is shown.
    expect(document.body.textContent).not.toContain('Async and ordering');
    expect(screen.getByRole('list', { name: 'Skill paths' }).textContent).toContain('Data correctness');
    expect(screen.getByRole('list', { name: 'Skill paths' }).textContent).toContain('caught 0 of 1');
    // The next exercise carries the missed concept, so the workout card has no warm-up.
    expect(within(screen.getByRole('region', { name: 'Workout' })).queryByText(/Warm-up/)).not.toBeInTheDocument();
  });

  it('with no sibling in the library, offers a second pass of the snippet where it was missed', async () => {
    await show([missedOn, plain('x-0'), plain('x-1'), plain('new-1')], { 'cart-1': revealedWith('clean'), 'x-0': revealedWith('bug'), 'x-1': revealedWith('bug') });
    const due = screen.getByRole('region', { name: 'Due for review' });
    expect(within(due).getByRole('link', { name: 'Second pass: Cart totals' })).toHaveAttribute('href', '#/again/cart-1');
    expect(within(due).getByRole('link', { name: 'off-by-one' })).toHaveAttribute('href', '#/glossary/off-by-one');
    // Every item has an action: every list item holds a link.
    for (const li of within(due).getAllByRole('listitem')) expect(within(li).getAllByRole('link').length).toBeGreaterThan(0);
    // The next exercise does not carry it, so the workout card warms up with its cue.
    const workout = screen.getByRole('region', { name: 'Workout' });
    expect(within(workout).getByText(/Warm-up:/)).toBeInTheDocument();
    expect(workout.textContent).toContain('Look for:');
  });

  it('a concept not yet due shows no item, only when it comes back', async () => {
    await show([missedOn, meta('sib-1', { bugClass: 'off-by-one' })], { 'cart-1': revealedWith('clean') });
    const due = screen.getByRole('region', { name: 'Due for review' });
    expect(within(due).queryAllByRole('link')).toHaveLength(0);
    expect(due.textContent).toContain('1 missed concept comes back after a few more exercises');
  });

  it('offers a "sure and wrong" snippet as a second pass once five more exercises are revealed', async () => {
    const sure = meta('sure-1', { title: 'Retry loop' });
    const xs = Array.from({ length: 5 }, (_, i) => plain(`x-${i}`));
    const progress: Record<string, SnippetProgress> = { 'sure-1': revealedWith('clean', 'sure') };
    for (const m of xs.slice(0, 4)) progress[m.id] = revealedWith('bug');
    await show([sure, ...xs], progress);
    expect(screen.queryByRole('link', { name: 'Second pass: Retry loop' })).not.toBeInTheDocument();
  });

  it('...and shows it after the fifth', async () => {
    const sure = meta('sure-1', { title: 'Retry loop' });
    const xs = Array.from({ length: 5 }, (_, i) => plain(`x-${i}`));
    const progress: Record<string, SnippetProgress> = { 'sure-1': revealedWith('clean', 'sure') };
    for (const m of xs) progress[m.id] = revealedWith('bug');
    await show([sure, ...xs], progress);
    expect(screen.getByRole('link', { name: 'Second pass: Retry loop' })).toHaveAttribute('href', '#/again/sure-1');
  });
});

describe('Home: your reviewing, concepts and coverage', () => {
  it('no percentage under three samples; false alarms as a count of clean snippets flagged', async () => {
    await show([plain('b-1'), meta('c-1', { kind: 'clean' })], { 'b-1': revealedWith('smell'), 'c-1': revealedWith('bug') });
    const skills = screen.getByRole('region', { name: 'Your reviewing' });
    expect(skills.textContent).not.toContain('%');
    expect(skills.textContent).toContain('Your strongest and weakest show once a rate has 3 calls behind it.');
    expect(within(skills).getByRole('row', { name: /Bugs called as bugs 0 of 1/, hidden: true })).toBeInTheDocument();
    expect(within(skills).getByRole('row', { name: /False alarms \(lower is better\) 1 of 1 clean snippets flagged/, hidden: true })).toBeInTheDocument();
    expect(within(skills).getByText('All numbers').closest('details')).not.toHaveAttribute('open');
  });

  it('three sentences: strongest, weakest and calibration, with percentages from three calls', async () => {
    const ids = ['b-1', 'b-2', 'b-3', 'c-1', 'c-2', 'c-3'];
    const index = ids.map((id) => meta(id, { kind: id.startsWith('c') ? 'clean' : 'bug' }));
    await show(index, {
      'b-1': revealedWith('bug', 'sure'),
      'b-2': revealedWith('bug', 'sure'),
      'b-3': revealedWith('bug', 'guess'),
      'c-1': revealedWith('bug', 'sure'),
      'c-2': revealedWith('clean', 'guess'),
      'c-3': revealedWith('bug', 'guess'),
    });
    const lines = within(screen.getByRole('region', { name: 'Your reviewing' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(lines).toEqual(['Strongest: spotting bugs, 3 of 3 (100%).', 'Weakest: approving clean code, 1 of 3 (33%).', 'When you said Sure, you were right 2 of 3 (67%); when you said Guess, 2 of 3 (67%).']);
  });

  it('concept states as words linking to the glossary; coverage folded; sections in order', async () => {
    const index = [missedOn, meta('ok-1', { bugClass: 'falsy-zero' }), meta('ok-2', { bugClass: 'falsy-zero' }), plain('x-0')];
    await show(index, { 'cart-1': revealedWith('clean'), 'ok-1': revealedWith('bug'), 'ok-2': revealedWith('bug') });
    const concepts = screen.getByRole('region', { name: 'Concepts' });
    expect(within(concepts).getByRole('link', { name: '1 solid · 1 in review · 0 met' })).toHaveAttribute('href', '#/glossary');
    const coverage = screen.getByText('Library coverage').closest('details')!;
    expect(coverage).not.toHaveAttribute('open');
    expect(within(coverage).getByRole('progressbar', { name: 'Python reviewed', hidden: true })).toHaveAttribute('aria-valuenow', '3');
    const order = ['Next exercise', 'Due for review', 'Workout', 'Your reviewing', 'Concepts'].map((name) => screen.getByRole('region', { name }));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[order.length - 1]!.compareDocumentPosition(coverage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a first visit shows the placement with a line per track, and nothing about reviewing', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, '{}');
    await initProgress({ local: new LocalStore(), remote: null });
    render(<Home index={[plain('x-0')]} />);
    const placement = screen.getByRole('region', { name: 'Where do you want to start?' });
    expect(placement.textContent).toContain('A mix of all three tracks');
    expect(screen.queryByRole('region', { name: 'Your reviewing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Due for review' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Concepts' })).not.toBeInTheDocument();
  });
});
