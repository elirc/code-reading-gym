// Second pass (#/again/<id>): a cold re-read of a revealed snippet, recorded as `recall`.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../progress/LocalStore';
import { getProgress, initProgress, revealSnippet } from '../progress/state';
import { metas, snippet } from '../test/fixtures';
import { recallHit, SecondPass } from './SecondPass';

const KEY_IDEA = 'Check the <code>end</code> of every slice.';
vi.mock('../lib/data', async (orig) => {
  const actual = await orig<typeof import('../lib/data')>();
  const { snippet: load } = await import('../test/fixtures');
  return { ...actual, loadSnippet: (id: string) => Promise.resolve({ ...load(id), keyIdea: KEY_IDEA }), prefetchSnippet: () => undefined };
});

const BUG = 'ts-junior-003'; // main finding: line 15
const CLEAN = 'py-junior-004';

async function setup(revealed: string[]) {
  await initProgress({ local: new LocalStore(), remote: null });
  for (const id of revealed) revealSnippet(id, {});
  const user = userEvent.setup();
  return { user };
}

const line = (n: number) => screen.getByRole('button', { name: `Line ${n}` });

describe('recallHit', () => {
  const bug = snippet(BUG);
  it('a pick within one line of the main finding, at most five lines; clean wants "Nothing to flag"', () => {
    expect(recallHit(bug, { nothing: false, lines: [15] })).toBe(true);
    expect(recallHit(bug, { nothing: false, lines: [14] })).toBe(true);
    expect(recallHit(bug, { nothing: false, lines: [16, 30] })).toBe(true);
    expect(recallHit(bug, { nothing: false, lines: [13] })).toBe(false);
    expect(recallHit(bug, { nothing: false, lines: [1, 2, 3, 4, 5, 15] })).toBe(false);
    expect(recallHit(bug, { nothing: true })).toBe(false);
    const clean = snippet(CLEAN);
    expect(recallHit(clean, { nothing: true })).toBe(true);
    expect(recallHit(clean, { nothing: false, lines: [14] })).toBe(false);
  });
});

describe('SecondPass screen', () => {
  it('an unrevealed snippet goes to its exercise instead', async () => {
    await setup([]);
    window.location.hash = `#/again/${BUG}`;
    render(<SecondPass id={BUG} index={metas} />);
    await waitFor(() => expect(window.location.hash).toBe(`#/s/${BUG}`));
    expect(document.body.textContent).not.toContain(snippet(BUG).headline);
    expect(document.body.textContent).not.toContain('Where is the main finding');
  });

  it('a hit: lines on the main finding, then the key idea, the expert comment and the links', async () => {
    const { user } = await setup([BUG]);
    render(<SecondPass id={BUG} index={metas} />);
    expect(await screen.findByRole('heading', { name: /Where is the main finding\? Tap the line or lines, or choose Nothing to flag\./ })).toBeInTheDocument();
    // Before answering: no key idea, no comment, no headline.
    expect(document.body.textContent).not.toContain('end of every slice');
    expect(document.body.textContent).not.toContain(snippet(BUG).headline);
    const check = screen.getByRole('button', { name: 'Check my lines' });
    expect(check).toBeDisabled();
    await user.click(line(16));
    await user.click(check);
    const result = await screen.findByRole('region', { name: /You found it/ });
    expect(within(result).getByText(/Check the/)).toBeInTheDocument();
    expect(within(result).getByRole('heading', { name: /main comment · Line 15/ })).toBeInTheDocument();
    expect(within(result).getByRole('link', { name: 'Open the full review' })).toHaveAttribute('href', `#/s/${BUG}`);
    expect(within(result).getByRole('link', { name: 'Next exercise' }).getAttribute('href')).toMatch(/^#\/s\//);
    expect(getProgress()[BUG]?.recall).toMatchObject({ hit: true, n: 1 });
  });

  it('a miss: "Nothing to flag" on a bug says where the finding was and records a miss', async () => {
    const { user } = await setup([BUG]);
    render(<SecondPass id={BUG} index={metas} />);
    await user.click(await screen.findByRole('button', { name: 'Nothing to flag' }));
    expect(await screen.findByRole('heading', { name: 'There is something here: the main finding is on line 15.' })).toBeInTheDocument();
    expect(getProgress()[BUG]?.recall).toMatchObject({ hit: false, n: 1 });
    // The question is answered once: no buttons to answer again.
    expect(screen.queryByRole('button', { name: 'Nothing to flag' })).not.toBeInTheDocument();
  });

  it('picks are capped at five lines', async () => {
    const { user } = await setup([BUG]);
    render(<SecondPass id={BUG} index={metas} />);
    await screen.findByRole('button', { name: 'Check my lines' });
    for (const n of [1, 2, 3, 4, 5, 6]) await user.click(line(n));
    expect(screen.getByText(/Picked: lines 1–5 \(the most you can pick\)/)).toBeInTheDocument();
    expect(line(6)).toHaveAttribute('aria-pressed', 'false');
  });

  it('a clean snippet: "Nothing to flag" is the hit', async () => {
    const { user } = await setup([CLEAN]);
    render(<SecondPass id={CLEAN} index={metas} />);
    await user.click(await screen.findByRole('button', { name: 'Nothing to flag' }));
    expect(await screen.findByRole('heading', { name: 'Right: there is nothing to flag here.' })).toBeInTheDocument();
    expect(getProgress()[CLEAN]?.recall).toMatchObject({ hit: true, n: 1 });
  });
});
