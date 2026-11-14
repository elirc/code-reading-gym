import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { getPrefs, setPrefs } from './lib/prefs';
import { LOCAL_PROGRESS_KEY } from './progress/LocalStore';
import { ErrorBoundary } from './components/ui';
import { setFromList, setSearchQuery } from './lib/session';
import { getProgress, setCall } from './progress/state';
import { serializeProgress } from './progress/validate';
import type { ProgressMap } from './progress/types';
import { metas, snippet, stubFetch, type FetchStub } from './test/fixtures';
import { viewport } from './test/setup';
import { checksForLevel } from './lib/checks';

const GOLD = 'py-mid-017';
const gold = snippet(GOLD);
let fetchStub: FetchStub;

beforeEach(() => {
  fetchStub = stubFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function go(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function open(hash: string) {
  window.location.hash = hash;
  const utils = render(<App />);
  return { user: userEvent.setup(), ...utils };
}

async function openExercise(id = GOLD) {
  const r = await open(`#/s/${id}`);
  await screen.findByRole('region', { name: /^Code:/ });
  return r;
}

/** Reveal without a call ("Skip and reveal"), unless the test made one already. */
async function revealNow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('button', { name: 'Reveal review' })[0]!);
  const skip = screen.queryByRole('button', { name: 'Skip and reveal' });
  if (skip) await user.click(skip);
}

/** Everything a learner (or a screen reader, or devtools) could read from the page right now. */
function pageText(): string {
  return [document.documentElement.outerHTML, document.title, window.location.href].join('\n');
}

/** Spoiler strings for a snippet: headline, tags, kind and the opening words of each review comment. */
function spoilers(id: string): string[] {
  const s = snippet(id);
  const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return [s.headline, ...s.tags, ...s.smells, ...s.refactorings, ...(s.bugClass ? [s.bugClass] : []), ...s.review.map((c) => strip(c.html).slice(0, 30)), strip(s.writeup[0]!.html).slice(0, 40)];
}

/** What leaves the page by other routes: localStorage and the "Copy progress" text. */
function storedText(): string {
  const storage = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.getItem(window.localStorage.key(i)!) ?? '').join('\n');
  return [storage, serializeProgress(getProgress())].join('\n');
}

function expectNoSpoilers(id: string, opts: { kindWord?: boolean } = {}) {
  // Storage and the export text: no spoiler string, and no answer correctness before reveal.
  const kept = storedText().toLowerCase();
  for (const s of spoilers(id)) expect(kept, `spoiler "${s}" is in storage or the export`).not.toContain(s.toLowerCase());
  expect(kept).not.toContain('correct');
  const text = pageText().toLowerCase();
  for (const s of spoilers(id)) expect(text, `spoiler "${s}" is in the page`).not.toContain(s.toLowerCase());
  if (opts.kindWord !== false) expect(text).not.toMatch(new RegExp(`\\b${snippet(id).kind}\\b`));
}

describe('exercise flow: read → answer → reveal', () => {
  it('shows only neutral information while reading', async () => {
    await openExercise();
    expect(screen.getByRole('heading', { level: 1, name: gold.title })).toBeInTheDocument();
    expect(screen.getByText(gold.context)).toBeInTheDocument();
    expect(screen.getByText('31 lines')).toBeInTheDocument();
    const code = screen.getByRole('region', { name: /^Code: Shipping cost calculator, 31 lines$/ });
    expect(within(code).getAllByRole('button', { name: /^Line \d+$/ })).toHaveLength(31);
    expect(code.textContent).toContain('def calculate_shipping(order, express=False, is_member=False):');
    expect(document.title).toBe('Shipping cost calculator · Code Reading Gym');
    expect(screen.getByRole('button', { name: 'Reveal review' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Questions (3)' })).toBeInTheDocument();
    expect(getProgress()[GOLD]?.status).toBe('opened');
    expectNoSpoilers(GOLD);
  });

  it('keeps the pre-reveal DOM free of spoilers for every fixture, with questions open too', async () => {
    const { user } = await open('#/');
    for (const m of metas) {
      await go(`#/s/${m.id}`);
      await screen.findByRole('region', { name: `Code: ${m.title}, ${m.lines} lines` });
      // Question text may legitimately use words like "bug", so the kind word is only checked with questions closed.
      expectNoSpoilers(m.id);
      const q = screen.queryByRole('button', { name: /^Questions \(/ });
      expect(Boolean(q)).toBe(m.hasQuestions);
      if (q) {
        await user.click(q);
        await screen.findByRole('dialog', { name: 'Questions' });
        expectNoSpoilers(m.id, { kindWord: false });
        for (const question of snippet(m.id).questions) expect(pageText()).not.toContain(question.explanation);
      }
    }
  });

  it('saves answers as they change without showing correctness, asks for a call, then shows results', async () => {
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    const panel = await screen.findByRole('dialog', { name: 'Questions' });

    // Q1 (mcq): picking an option saves it; there is no lock-in step.
    expect(within(panel).queryByRole('button', { name: 'Lock in answer' })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole('radio', { name: 'The full standard US rate' }));
    expect(within(panel).getByText(/^Saved\./)).toBeInTheDocument();
    // Only the value is stored: correctness does not exist anywhere yet.
    expect(getProgress()[GOLD]?.answers?.q1).toMatchObject({ value: 2 });
    expect(getProgress()[GOLD]?.answers?.q1).not.toHaveProperty('correct');
    expect(storedText()).not.toContain('correct');
    // Nothing on the page says whether that was right.
    expect(document.body.textContent).not.toMatch(/\bCorrect\b|\bMissed\b|Correct answer/);
    expect(pageText()).not.toContain('zeroes the cost');

    // Q2 (line): tap lines in the code itself.
    await user.click(within(panel).getByRole('button', { name: 'Question 2' }));
    const code = screen.getByRole('region', { name: /^Code:/ });
    await user.click(within(code).getByRole('button', { name: 'Line 27' }));
    await user.click(within(code).getByRole('button', { name: 'Line 28' }));
    expect(within(code).getByRole('button', { name: 'Line 28' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByText('Selected: line 27–28')).toBeInTheDocument();
    await user.click(within(code).getByRole('button', { name: 'Line 27' }));
    expect(within(panel).getByText('Selected: line 28')).toBeInTheDocument();
    expect(getProgress()[GOLD]?.answers?.q2).toMatchObject({ value: [28] });
    expect(storedText()).not.toContain('correct');

    // Q3 (short): type and reveal straight away; reveal keeps the typed text even before it saves.
    await user.click(within(panel).getByRole('button', { name: 'Question 3' }));
    await user.type(within(panel).getByRole('textbox'), 'Use a rate table');
    expectNoSpoilers(GOLD);

    // Reveal asks for a call first, and the call never holds correctness.
    await user.click(screen.getByRole('button', { name: 'Reveal review' }));
    const yours = await screen.findByRole('dialog', { name: 'Your review' });
    expect(within(yours).getByText(/Make your call first/)).toBeInTheDocument();
    await user.click(within(yours).getByRole('radio', { name: /^Smell/ }));
    await user.click(within(yours).getByRole('button', { name: 'Sure' }));
    expect(getProgress()[GOLD]?.call).toMatchObject({ kind: 'smell', confidence: 'sure', helped: true });
    expect(storedText()).not.toContain('correct');
    expectNoSpoilers(GOLD, { kindWord: false });
    await user.click(within(yours).getByRole('button', { name: 'Reveal review' }));

    // Verdict
    const verdict = await screen.findByRole('region', { name: 'Verdict' });
    expect(within(verdict).getByRole('heading', { name: gold.headline })).toHaveFocus();
    expect(within(verdict).getByText('Smell')).toBeInTheDocument();
    // Your call against the expert's, first thing after the verdict.
    const compare = screen.getByRole('region', { name: "Your review and the expert's" });
    expect(within(compare).getByText(/Right, with help from the questions/)).toBeInTheDocument();
    expect(getProgress()[GOLD]?.call).toMatchObject({ kind: 'smell', final: true });
    expect(within(verdict).getByText(/Questions: 1 of 2 correct, 1 to self-grade/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Questions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reveal review' })).not.toBeInTheDocument();

    // Question results with correct answers and explanations
    const results = screen.getByRole('region', { name: 'Question results' });
    const items = within(results).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText('Missed')).toBeInTheDocument();
    expect(within(items[0]!).getByText('Nothing')).toBeInTheDocument();
    expect(within(items[0]!).getByText(/Line 23 zeroes the cost/)).toBeInTheDocument();
    expect(within(items[1]!).getByText('Correct')).toBeInTheDocument();
    expect(within(items[2]!).getByText('Grade yourself')).toBeInTheDocument();
    expect(within(items[2]!).getByText('Use a rate table')).toBeInTheDocument();

    // Self-grade the short answer.
    await user.click(within(items[2]!).getByRole('button', { name: 'I had it' }));
    expect(within(screen.getAllByRole('listitem').filter((li) => li.className === 'result')[2]!).getByText('Correct')).toBeInTheDocument();
    expect(within(verdict).getByText('Questions: 2 of 3 correct')).toBeInTheDocument();
    expect(getProgress()[GOLD]).toMatchObject({ status: 'revealed', answers: { q1: { value: 2, correct: false }, q2: { value: [28], correct: true }, q3: { correct: true, value: 'Use a rate table' } } });
  });

  it('renders review comments on a separate annotated copy, in line order, and leaves the original untouched', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    const original = screen.getByRole('region', { name: /^Code:/ });
    const before = original.querySelector('.code-body')!.innerHTML;

    await revealNow(user);
    const annotated = await screen.findByRole('region', { name: /Annotated copy/ });

    // Two panes on desktop: the original is still there, byte for byte, with no threads in it.
    const stillThere = screen.getByRole('region', { name: /^Code:/ });
    expect(stillThere.querySelector('.code-body')!.innerHTML).toBe(before);
    expect(within(stillThere).queryAllByRole('article')).toHaveLength(0);
    expect(stillThere.textContent).not.toContain('Two booleans in the signature');

    const threads = within(annotated).getAllByRole('article');
    expect(threads).toHaveLength(gold.review.length);
    expect(threads.map((t) => t.getAttribute('aria-label'))).toEqual([
      'Smell comment, line 1',
      'Design comment, lines 2–4',
      'Smell comment, lines 6–20',
      'Smell comment, line 23',
      'Design comment, lines 22–29',
      'Praise comment, whole file',
      'Question comment, line 31',
    ]);
    // Every pill has a text label.
    expect(within(threads[6]!).getByText('Question')).toHaveClass('pill', 'pill-grey');
    expect(within(threads[5]!).getByText('Praise')).toHaveClass('pill', 'pill-green');
    // The thread sits directly under its last referenced line.
    expect(threads[1]!.closest('.thread-slot')!.previousElementSibling!.textContent).toContain('total_weight += item');

    // The whole-file praise does not tint rows: line 21 is covered by nothing else.
    const row = (n: number) => [...annotated.querySelectorAll('.cl')].find((el) => el.querySelector('.ln')?.textContent === String(n))!;
    expect(row(21)).not.toHaveClass('is-tint');
    expect(row(23)).toHaveClass('is-tint', 'mark-amber');
    expect(within(threads[5]!).getByRole('button', { name: 'Whole file' })).toBeInTheDocument();
    expect(screen.getByText('Annotated copy')).toBeInTheDocument();
  });

  it('"Comments only" keeps commented ranges whole and lets each hidden stretch be opened', async () => {
    viewport.desktop = true;
    const { user } = await openExercise('node-senior-012');
    await revealNow(user);
    const annotated = await screen.findByRole('region', { name: /Annotated copy/ });
    expect(annotated.querySelectorAll('.cl')).toHaveLength(218);
    await user.click(screen.getByRole('switch', { name: 'Comments only' }));
    const lines = () => [...annotated.querySelectorAll('.cl > .ln')].map((el) => Number(el.textContent));
    expect(lines().length).toBeLessThan(218);
    expect(within(annotated).getAllByRole('article')).toHaveLength(7);
    // The 13-line range 46-58 is shown in full, with two lines of context on each side.
    for (let n = 44; n <= 60; n++) expect(lines()).toContain(n);
    // Hidden stretches are buttons that open them.
    const gap = within(annotated).getByRole('button', { name: /^Show lines 67–99/ });
    await user.click(gap);
    expect(lines()).toContain(80);
    expect(within(annotated).queryByRole('button', { name: /^Show lines 67–99/ })).not.toBeInTheDocument();
    expect(within(annotated).getAllByRole('button', { name: /^Show lines/ }).length).toBeGreaterThan(0);
  });

  it('shows the write-up with an Improved / Diff / Original toggle', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    await revealNow(user);
    await user.click(await screen.findByRole('tab', { name: 'Write-up' }));
    expect(screen.getByRole('heading', { level: 3, name: 'What to notice' })).toBeInTheDocument();
    // The recap and check line sit above the tabs; the write-up tab holds the write-up sections.
    expect(within(document.querySelector<HTMLElement>('.reveal-body')!).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(gold.writeup.filter((w) => w.section !== 'Verdict').map((w) => w.section));

    const group = screen.getByRole('group', { name: 'Code version' });
    expect(within(group).getByRole('button', { name: 'Improved' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Improved code' }).textContent).toContain('class Speed(Enum):');
    expect(document.querySelector('[data-crg-improved]')).toBeNull();

    await user.click(within(group).getByRole('button', { name: 'Diff' }));
    const diff = screen.getByRole('region', { name: /^Diff between/ });
    expect(diff.querySelectorAll('.diff-add').length).toBe(gold.diff!.filter((d) => d.t === '+').length);
    expect(diff.querySelectorAll('.diff-del').length).toBe(gold.diff!.filter((d) => d.t === '-').length);
    expect(within(diff).getAllByText('Added:').length).toBeGreaterThan(0);

    await user.click(within(group).getByRole('button', { name: 'Original' }));
    expect(screen.getByRole('region', { name: 'Original code' }).textContent).toContain('def calculate_shipping(order, express=False');
  });

  it('opens Review first on a phone, with Code and Write-up tabs', async () => {
    const { user } = await openExercise();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await revealNow(user);
    const tabs = await screen.findByRole('tablist', { name: 'Exercise views' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Code', 'Review', 'Write-up']);
    expect(within(tabs).getByRole('tab', { name: 'Review' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: /Annotated copy/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Code:/ })).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole('tab', { name: 'Code' }));
    expect(screen.getByRole('region', { name: /^Code:/ })).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole('tab', { name: 'Write-up' }));
    expect(screen.getByRole('heading', { level: 3, name: 'Takeaways' })).toBeInTheDocument();
  });

  it('has no Questions button on a snippet without questions, and no toggle on a clean snippet without improved code', async () => {
    const { user } = await openExercise('react-mid-008');
    expect(screen.queryByRole('button', { name: /^Questions/ })).not.toBeInTheDocument();
    await go('#/s/node-senior-012');
    await screen.findByRole('region', { name: /^Code: Webhook delivery worker/ });
    expect(screen.getByLabelText('Jump to line')).toBeInTheDocument();
    await revealNow(user);
    await user.click(await screen.findByRole('tab', { name: 'Write-up' }));
    expect(screen.getByRole('heading', { level: 3, name: 'What makes this good' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Code version' })).not.toBeInTheDocument();
  });

  it('restores a revealed exercise and its answers after a reload', async () => {
    const first = await openExercise();
    await first.user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    await first.user.click(screen.getByRole('radio', { name: 'Nothing' }));
        await revealNow(first.user);
    await screen.findByRole('region', { name: 'Verdict' });
    first.unmount();

    // A fresh app instance reads everything back from localStorage.
    const { resetProgressForTest } = await import('./progress/state');
    resetProgressForTest();
    const stored = JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}') as ProgressMap;
    expect(stored[GOLD]?.status).toBe('revealed');
    render(<App />);
    const verdict = await screen.findByRole('region', { name: 'Verdict' });
    expect(within(verdict).getByText(/Questions: 1 of 1 correct, 2 skipped/)).toBeInTheDocument();
  });
});

describe('spoiler safety outside the exercise', () => {
  const allSpoilers = () => metas.flatMap((m) => [m.headline, ...m.tags]);

  it('Home shows nothing revealing', async () => {
    await open('#/');
    await screen.findByRole('button', { name: 'Next exercise' });
    const text = pageText().toLowerCase();
    for (const s of allSpoilers()) expect(text).not.toContain(s.toLowerCase());
    expect(text).not.toMatch(/\b(bug|smell|clean)\b/);
  });

  it('Browse rows and search results show nothing revealing for unrevealed snippets', async () => {
    const { user } = await open('#/browse');
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('link')).toHaveLength(metas.length);
    const check = () => {
      const text = pageText().toLowerCase();
      for (const s of allSpoilers()) expect(text).not.toContain(s.toLowerCase());
      expect(text).not.toMatch(/\b(bug|smell|clean)\b/);
    };
    check();
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    check();
    expect(screen.queryByRole('group', { name: 'Kind' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Topic' })).not.toBeInTheDocument();

    // Searching for a headline or a tag finds nothing until that snippet is revealed.
    const search = screen.getByRole('searchbox', { name: 'Search snippets' });
    // (The list follows the search box a moment after the last keystroke.)
    await user.type(search, 'pricing rules');
    expect(await screen.findByText(/No snippets match/)).toBeInTheDocument();
    await user.clear(search);
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(metas.length));
    await user.type(search, 'flag-argument');
    expect(await screen.findByText(/No snippets match/)).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'shipping');
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(1));
    check();
  });

  it('search matches headline and tags once a snippet is revealed, and the row then shows its headline', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z' } }));
    const { user } = await open('#/browse');
    const search = await screen.findByRole('searchbox', { name: 'Search snippets' });
    await user.type(search, 'pricing rules');
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(1));
    const rows = within(screen.getByRole('list')).getAllByRole('link');
    expect(rows[0]).toHaveTextContent(gold.headline);
    // Other snippets are still protected.
    const other = metas.find((m) => m.id === 'ts-junior-003')!;
    expect(pageText()).not.toContain(other.headline);
  });

  it('practice mode adds topic and kind filters; "show kind" adds the kind before reading', async () => {
    const { user } = await open('#/browse');
    await user.click(await screen.findByRole('button', { name: /^Filters/ }));
    await user.click(screen.getByRole('switch', { name: 'Practice mode' }));
    await user.click(within(screen.getByRole('group', { name: 'Kind' })).getByRole('button', { name: 'Clean' }));
    expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(metas.filter((m) => m.kind === 'clean').length);
    expect(getPrefs().filters.kinds).toEqual(['clean']);

    // Practice mode also shows the kind before reading (it absorbed "show kind before reading").
    await go(`#/s/${GOLD}`);
    await screen.findByRole('region', { name: /^Code:/ });
    expect(screen.getByText('Smell')).toHaveClass('pill');
  });
});

describe('home and navigation', () => {
  it('starts the next new exercise that matches the filters and prefetches it', async () => {
    setPrefs({ filters: { ...getPrefs().filters, langs: ['typescript'] } });
    const { user } = await open('#/');
    const next = await screen.findByRole('button', { name: 'Next exercise' });
    expect(screen.getByText('1 new snippet matches your filters.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Current filters' })).getByText('TypeScript')).toBeInTheDocument();
    await waitFor(() => expect(fetchStub.calls.some((u) => u.endsWith('data/s/ts-junior-003.json'))).toBe(true));
    await user.click(next);
    await screen.findByRole('region', { name: /^Code: Paginated list helper/ });
    expect(window.location.hash).toBe('#/s/ts-junior-003');
    expect(fetchStub.calls.every((u) => u.startsWith('./data/'))).toBe(true);
  });

  it('offers Continue for an opened, unrevealed snippet and shows progress per track and language', async () => {
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({
        'node-mid-005': { status: 'opened', updatedAt: '2026-11-03T00:00:00.000Z' },
        [GOLD]: { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z', answers: { q1: { correct: true, value: 1 } } },
      }),
    );
    await open('#/');
    const section = await screen.findByRole('region', { name: 'Continue' });
    const card = within(section).getByRole('link');
    expect(card).toHaveTextContent('Avatar upload handler');
    expect(card).toHaveAttribute('href', '#/s/node-mid-005');
    expect(screen.getByRole('progressbar', { name: 'Python reviewed' })).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByRole('progressbar', { name: 'Mid reviewed' })).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByRole('progressbar', { name: 'Senior reviewed' })).toHaveAttribute('aria-valuenow', '0');
    // Accuracy by topic appears only because a revealed snippet has a graded answer.
    expect(within(screen.getByRole('table')).getByRole('row', { name: /Structure and refactoring 1 of 1 –/ })).toBeInTheDocument();
  });

  it('shows a calm not-found state for an unknown id or route, without fetching a snippet', async () => {
    await open('#/s/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'That exercise does not exist' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the library' })).toHaveAttribute('href', '#/browse');
    expect(fetchStub.calls.filter((u) => u.includes('/s/'))).toHaveLength(0);
    await go('#/somewhere/else');
    expect(await screen.findByRole('heading', { name: 'That page does not exist' })).toBeInTheDocument();
  });

  it('offers a retry when the library fails to load', async () => {
    fetchStub.failNext(1);
    const { user } = await open('#/');
    expect(await screen.findByRole('heading', { name: 'The library did not load' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Next exercise' })).toBeInTheDocument();
  });

  it('offers a retry when a snippet fails to load', async () => {
    const { user } = await open('#/browse');
    await screen.findByRole('list');
    fetchStub.failNext(1);
    await go(`#/s/${GOLD}`);
    expect(await screen.findByRole('heading', { name: 'This exercise did not load' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: /^Code:/ })).toBeInTheDocument();
  });
});

describe('keyboard shortcuts', () => {
  it('q opens questions, Escape closes them and returns focus, r reveals once a call is made', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    await user.keyboard('q');
    const panel = await screen.findByRole('dialog', { name: 'Questions' });
    expect(within(panel).getByRole('heading', { name: 'Questions' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Questions (3)' })).toHaveFocus();
    // Without a call, r opens "Your review" instead of revealing.
    await user.keyboard('r');
    const yours = await screen.findByRole('dialog', { name: 'Your review' });
    expect(getProgress()[GOLD]?.status).toBe('opened');
    await user.click(within(yours).getByRole('radio', { name: /^Bug/ }));
    await user.keyboard('{Escape}');
    await user.keyboard('r');
    expect(await screen.findByRole('region', { name: 'Verdict' })).toBeInTheDocument();
    expect(getProgress()[GOLD]?.status).toBe('revealed');
  });

  it('j and k move through the current filtered list', async () => {
    setPrefs({ filters: { ...getPrefs().filters, langs: ['python', 'node'] } });
    setFromList(true); // the arrows show only when the exercise was opened from a list
    const { user } = await openExercise('py-mid-017');
    await user.keyboard('j');
    await screen.findByRole('region', { name: /^Code: Avatar upload handler/ });
    expect(window.location.hash).toBe('#/s/node-mid-005');
    await user.keyboard('k');
    await screen.findByRole('region', { name: /^Code: Shipping cost calculator/ });
    await user.keyboard('k');
    await screen.findByRole('region', { name: /^Code: Retry delay schedule/ });
    expect(screen.getByRole('button', { name: 'Previous in list' })).toBeDisabled();
  });

  it('/ focuses search, navigating to Browse first when needed', async () => {
    const { user } = await openExercise();
    await user.keyboard('/');
    const search = await screen.findByRole('searchbox', { name: 'Search snippets' });
    await waitFor(() => expect(search).toHaveFocus());
    expect(search).toHaveValue('');
    expect(window.location.hash).toBe('#/browse');
  });

  it('never fires while typing in an input or textarea, or with a modifier held', async () => {
    const { user } = await open('#/browse');
    const search = await screen.findByRole('searchbox', { name: 'Search snippets' });
    await user.type(search, 'jqrk/');
    expect(search).toHaveValue('jqrk/');
    expect(window.location.hash).toBe('#/browse');

    await go(`#/s/${GOLD}`);
    await screen.findByRole('region', { name: /^Code:/ });
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    await user.click(screen.getByRole('button', { name: 'Question 3' }));
    await user.type(screen.getByRole('textbox'), 'refactor jk');
    expect(screen.getByRole('textbox')).toHaveValue('refactor jk');
    expect(getProgress()[GOLD]?.status).toBe('opened');
    expect(window.location.hash).toBe(`#/s/${GOLD}`);

    await user.click(screen.getByRole('heading', { level: 1 }));
    await user.keyboard('{Control>}r{/Control}');
    expect(getProgress()[GOLD]?.status).toBe('opened');
  });
});

describe('your review (improvement council phase 1)', () => {
  it('a comment of your own is written on lines before reveal, then compared with the expert and self-checked', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Your call' }));
    const yours = await screen.findByRole('dialog', { name: 'Your review' });
    await user.click(within(yours).getByRole('radio', { name: /^Smell/ }));
    await user.click(within(yours).getByRole('button', { name: 'Add a comment' }));
    const code = screen.getByRole('region', { name: /^Code:/ });
    await user.click(within(code).getByRole('button', { name: 'Line 23' }));
    await user.click(within(code).getByRole('button', { name: 'Line 24' }));
    expect(within(yours).getByText('On line 23–24')).toBeInTheDocument();
    await user.selectOptions(within(yours).getByRole('combobox', { name: 'Label' }), 'smell');
    await user.type(within(yours).getByRole('textbox', { name: 'Comment' }), 'US standard test written twice');
    await user.click(within(yours).getByRole('button', { name: 'Save comment' }));
    expect(within(yours).getByText('US standard test written twice')).toBeInTheDocument();
    const flags = Object.values(getProgress()[GOLD]?.flags ?? {});
    expect(flags).toMatchObject([{ start: 23, end: 24, severity: 'smell', text: 'US standard test written twice' }]);
    expectNoSpoilers(GOLD, { kindWord: false });

    // No confidence yet: the sheet asks for it, and offers to reveal without it.
    expect(within(yours).queryByRole('button', { name: 'Reveal review' })).not.toBeInTheDocument();
    await user.click(within(yours).getByRole('button', { name: 'Reveal without saying how sure' }));
    const compare = await screen.findByRole('region', { name: "Your review and the expert's" });
    expect(within(compare).getByText(/Right, on a cold read/)).toBeInTheDocument();
    // The comment on 23-24 touches line 23 (smell) and 22-29 (design): it is offered to the heavier one only.
    const others = compare.querySelector('details.compare-others')!;
    expect(within(compare).getByText(/^Other findings \(5\)/)).toBeInTheDocument();
    await user.click(within(compare).getByText(/^Other findings/));
    expect(others).toHaveAttribute('open');
    const line23 = within(others as HTMLElement).getByRole('group', { name: 'Did you catch the smell comment on line 23?' }).closest('li')!;
    expect(within(line23).getByText('US standard test written twice')).toBeInTheDocument();
    expect(within(line23).getByText(/US and standard shipping/)).toBeInTheDocument(); // the expert's comment text
    const design = within(others as HTMLElement).getByRole('group', { name: 'Did you catch the design comment on lines 22–29?' }).closest('li')!;
    expect(within(design).getByText('You left no comment near these lines.')).toBeInTheDocument();
    expect(within(compare).getAllByText('US standard test written twice')).toHaveLength(1);
    // The learner's comment sits on the annotated copy as a "You" thread.
    const annotated = screen.getByRole('region', { name: /Annotated copy/ });
    expect(within(annotated).getByRole('article', { name: /Your smell comment, lines 23–24/ })).toBeInTheDocument();
    // Self-check: the main finding is asked first.
    const group = within(compare).getAllByRole('group')[0]!;
    expect(group).toHaveAccessibleName('Did you catch the main finding on line 1?');
    await user.click(within(group).getByRole('button', { name: 'Caught it' }));
    expect(Object.values(getProgress()[GOLD]?.checks ?? {})).toMatchObject([{ mark: 'caught' }]);
    // Comments became part of the reveal.
    expect(Object.values(getProgress()[GOLD]?.flags ?? {})[0]).toMatchObject({ final: true });
  });

  it('Skip and reveal records a skipped call, which the stats leave out', async () => {
    const { user } = await openExercise();
    await revealNow(user);
    expect(getProgress()[GOLD]?.call).toMatchObject({ kind: 'skip', final: true });
    const compare = await screen.findByRole('region', { name: "Your review and the expert's" });
    expect(within(compare).getByText('None (skipped)')).toBeInTheDocument();
  });

  it('Home shows the first-run placement once, and your reviewing rates after calls', async () => {
    const { user } = await open('#/');
    const placement = await screen.findByRole('region', { name: 'Where do you want to start?' });
    await user.click(within(placement).getByRole('button', { name: 'Junior' }));
    await user.click(within(placement).getByRole('button', { name: 'Set my starting point' }));
    expect(getPrefs()).toMatchObject({ onboarded: true, filters: { levels: ['junior'] } });
    expect(screen.queryByRole('region', { name: 'Where do you want to start?' })).not.toBeInTheDocument();
  });

  it('the glossary explains a term and links only revealed examples', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z' } }));
    await open('#/glossary/Flag%20Argument');
    const entry = await screen.findByText('Flag Argument', { selector: 'dt' });
    expect(entry.parentElement).toHaveClass('is-focus');
    expect(within(entry.parentElement!).getByText(/Look for:/)).toBeInTheDocument();
    // The revealed gold (tagged flag-argument) is the only example linked.
    const seen = within(entry.parentElement!).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('#/s/'));
    expect(seen.map((a) => a.textContent)).toEqual([gold.title]);
  });

  it('a workout counts reveals and ends on a summary', async () => {
    setPrefs({ workout: { target: 3, done: [], startedAt: '2026-11-01T00:00:00.000Z' } });
    const { user } = await openExercise();
    expect(screen.getByText('Workout 1 of 3')).toBeInTheDocument();
    await revealNow(user);
    expect(getPrefs().workout?.done).toEqual([GOLD]);
    await go('#/workout');
    expect(await screen.findByRole('heading', { name: 'Workout summary' })).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 exercises so far/)).toBeInTheDocument();
  });

  it('a shared set lists its exercises without spoilers', async () => {
    await open(`#/set/${GOLD},ts-junior-003,not-a-snippet`);
    expect(await screen.findByRole('heading', { name: 'Shared set' })).toBeInTheDocument();
    expect(screen.getByText(/1 in the link is not in this library/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Shipping cost calculator|Paginated list helper/ })).toHaveLength(2);
    for (const s of spoilers(GOLD)) expect(document.body.textContent?.toLowerCase()).not.toContain(s.toLowerCase());
  });

  it('reset progress makes every exercise new again', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z', note: 'x', noteAt: '2026-11-01T00:00:00.000Z' } }));
    const { user } = await open('#/settings');
    await user.click(await screen.findByRole('button', { name: 'Reset progress…' }));
    await user.click(screen.getByRole('button', { name: 'Reset everything' }));
    expect(screen.getByText(/Reset 1 snippet/)).toBeInTheDocument();
    expect(getProgress()[GOLD]).toMatchObject({ reset: true, epoch: 1 });
    await go('#/');
    expect(await screen.findByText(/new snippets? match/)).toBeInTheDocument();
  });
});

describe('small fixes after the improvement council', () => {
  it('1-9 pick an answer option; ? lists the shortcuts and keeps other keys from acting behind it', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    await user.keyboard('q');
    await screen.findByRole('dialog', { name: 'Questions' });
    await user.keyboard('2');
    expect(screen.getAllByRole('radio')[1]).toBeChecked();
    await user.keyboard('3');
    expect(screen.getAllByRole('radio')[2]).toBeChecked();

    await user.keyboard('?');
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).getByRole('button', { name: 'Close shortcuts' })).toHaveFocus();
    await user.keyboard('r');
    expect(getProgress()[GOLD]?.status).toBe('opened');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();
    // Escape closed only the overlay, not the questions behind it.
    expect(screen.getByRole('dialog', { name: 'Questions' })).toBeInTheDocument();
  });

  it('n starts the next exercise from Home and from an exercise', async () => {
    setPrefs({ filters: { ...getPrefs().filters, langs: ['typescript'] } });
    const { user } = await open('#/');
    await screen.findByRole('button', { name: 'Next exercise' });
    await user.keyboard('n');
    await screen.findByRole('region', { name: /^Code: Paginated list helper/ });
    expect(window.location.hash).toBe('#/s/ts-junior-003');
  });

  it('after reveal, "What next" offers the next exercise, started snippets and missed questions', async () => {
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({
        'node-mid-005': { status: 'opened', updatedAt: '2026-11-03T00:00:00.000Z' },
        'ts-junior-003': { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z', answers: { q1: { correct: false, value: 0 } } },
      }),
    );
    viewport.desktop = true;
    const { user } = await openExercise();
    await revealNow(user);
    const next = await screen.findByRole('region', { name: 'What next' });
    expect(within(next).getByRole('button', { name: 'Next exercise' })).toBeInTheDocument();
    expect(within(next).getByRole('link', { name: /Avatar upload handler/ })).toHaveAttribute('href', '#/s/node-mid-005');
    await user.click(within(next).getByRole('button', { name: 'Revisit missed questions (1)' }));
    expect(window.location.hash).toBe('#/browse');
    // Browse opens on the missed snippets for this visit; the saved filters are not changed (W2).
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(1));
    expect(getPrefs().filters.statuses).toEqual([]);
  });

  it('the note comes after the review, shows on its Browse row and is found by search', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: '2026-11-01T00:00:00.000Z', note: 'zebra crossing\nsecond line' } }));
    viewport.desktop = true;
    const { user } = await open(`#/s/${GOLD}`);
    await screen.findByRole('region', { name: 'Verdict' });
    const note = screen.getByRole('textbox', { name: /^Your note/ });
    expect(note).toHaveValue('zebra crossing\nsecond line');
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(screen.getByRole('region', { name: /Annotated copy/ }), note)).toBe(true);
    expect(after(note, screen.getByRole('region', { name: 'What next' }))).toBe(true);

    await go('#/browse');
    const row = (await screen.findAllByRole('link', { name: /Shipping cost calculator/ }))[0]!;
    expect(row).toHaveTextContent('zebra crossing');
    expect(row).not.toHaveTextContent('second line');
    await user.type(screen.getByRole('searchbox', { name: 'Search snippets' }), 'zebra');
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(1));
  });
});

describe('code viewer preferences', () => {
  it('wraps by default on phone and not on desktop, and remembers the toggle', async () => {
    const { user, unmount } = await openExercise();
    const region = () => screen.getByRole('region', { name: /^Code:/ });
    expect(region()).toHaveClass('is-wrap');
    await user.click(screen.getByRole('button', { name: 'Wrap' }));
    expect(region()).not.toHaveClass('is-wrap');
    expect(getPrefs().wrap).toBe('off');
    unmount();

    setPrefs({ wrap: 'auto' });
    viewport.desktop = true;
    render(<App />);
    expect(await screen.findByRole('region', { name: /^Code:/ })).not.toHaveClass('is-wrap');
  });

  it('changes the code font size between 12 and 18 px and uses the right tab width', async () => {
    const { user } = await openExercise();
    const region = screen.getByRole('region', { name: /^Code:/ });
    expect(region.style.getPropertyValue('--code-fs')).toBe('13px'); // phone default
    expect(region.style.tabSize).toBe('4');
    const bigger = screen.getByRole('button', { name: 'Larger code text' });
    for (let i = 0; i < 6; i++) if (!bigger.hasAttribute('disabled')) await user.click(bigger);
    expect(region.style.getPropertyValue('--code-fs')).toBe('18px');
    expect(bigger).toBeDisabled();
    expect(getPrefs().fontSize).toBe(18);
    await go('#/s/ts-junior-003');
    expect((await screen.findByRole('region', { name: /^Code: Paginated/ })).style.tabSize).toBe('2');
  });

  it('highlights a line when its number is tapped and copies the code', async () => {
    const { user } = await openExercise();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const line = screen.getByRole('button', { name: 'Line 6' });
    await user.click(line);
    expect(line).toHaveAttribute('aria-pressed', 'true');
    expect(line.closest('.cl')).toHaveClass('is-tint');
    await user.click(line);
    expect(line).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith(gold.code.source);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });
});

describe('settings', () => {
  it('switches theme and persists device preferences separately from progress', async () => {
    const { user } = await open('#/settings');
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--code-bg')).toBe('#12161c');
    await user.click(screen.getByRole('switch', { name: 'Interview mode' }));
    const prefs = JSON.parse(window.localStorage.getItem('crg.prefs.v1') ?? '{}') as Record<string, unknown>;
    expect(prefs).toMatchObject({ theme: 'dark', interview: true });
    expect(window.localStorage.getItem(LOCAL_PROGRESS_KEY)).toBeNull();
  });

  it('follows the system theme by default', async () => {
    viewport.dark = true;
    await open('#/settings');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('copies progress as JSON and merges pasted progress after validating it', async () => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [GOLD]: { status: 'opened', updatedAt: '2026-11-01T00:00:00.000Z' } }));
    const { user } = await open('#/settings');
    await waitFor(() => expect(fetchStub.calls.some((u) => u.endsWith('index.json'))).toBe(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20)); // let the library index land: imports are checked against it
    });
    // user-event installs its own clipboard stub in setup(), so ours goes in afterwards.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await user.click(await screen.findByRole('button', { name: 'Copy progress' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    const exported = JSON.parse(writeText.mock.calls[0]![0] as string) as { app: string; progress: ProgressMap };
    expect(exported.app).toBe('code-reading-gym');
    expect(exported.progress[GOLD]?.status).toBe('opened');
    expect(screen.getByText(/Copied progress for 1 snippet/)).toBeInTheDocument();

    const box = screen.getByRole('textbox', { name: 'Paste progress' });
    const importBtn = screen.getByRole('button', { name: 'Import' });
    expect(importBtn).toBeDisabled();
    await user.click(box);
    await user.paste('{"oops"');
    await user.click(importBtn);
    expect(screen.getByText(/not valid JSON/)).toBeInTheDocument();
    expect(getProgress()[GOLD]?.status).toBe('opened');

    await user.clear(box);
    await user.paste(
      JSON.stringify({
        app: 'code-reading-gym',
        version: 1,
        progress: {
          [GOLD]: { status: 'revealed', updatedAt: '2026-11-05T00:00:00.000Z', bookmarked: true },
          'ts-junior-003': { status: 'opened', updatedAt: '2026-11-04T00:00:00.000Z' },
          broken: { status: 'weird' },
          'zz-not-in-library': { status: 'revealed', updatedAt: '2026-11-04T00:00:00.000Z' },
          constructor: { status: 'revealed', updatedAt: '2026-11-04T00:00:00.000Z' },
        },
      }),
    );
    await user.click(importBtn);
    expect(screen.getByText(/Read 2 records; 2 had something new and were merged\. 3 invalid or unknown entries were ignored/)).toBeInTheDocument();
    // Unknown ids never reach storage (council spec #12).
    expect(Object.keys(JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}') as object).sort()).toEqual([GOLD, 'ts-junior-003']);
    expect(screen.getByText('Local only')).toBeInTheDocument();
    expect(getProgress()[GOLD]).toMatchObject({ status: 'revealed', bookmarked: true });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}')).toHaveProperty('ts-junior-003');
  });

  it('falls back to a selectable text box when the clipboard is unavailable', async () => {
    const { user } = await open('#/settings');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await user.click(await screen.findByRole('button', { name: 'Copy progress' }));
    const box = await screen.findByRole('textbox', { name: 'Progress export text' });
    expect((box as HTMLTextAreaElement).value).toContain('"app": "code-reading-gym"');
    await user.click(screen.getByRole('button', { name: 'Paste from clipboard' }));
    expect(screen.getByText(/clipboard cannot be read here/)).toBeInTheDocument();
  });
});

describe('hosting constraints', () => {
  it('runs when localStorage access throws (sandboxed iframe)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const { resetPrefsForTest } = await import('./lib/prefs');
    resetPrefsForTest();
    const { user } = await openExercise();
    await revealNow(user);
    expect(await screen.findByRole('region', { name: 'Verdict' })).toBeInTheDocument();
    await go('#/settings');
    expect(await screen.findByText(/blocking storage/)).toBeInTheDocument();
  });

  it('never calls alert, confirm, prompt or window.open', async () => {
    const spies = [vi.spyOn(window, 'alert').mockImplementation(() => undefined), vi.spyOn(window, 'confirm').mockImplementation(() => true), vi.spyOn(window, 'prompt').mockImplementation(() => null), vi.spyOn(window, 'open').mockImplementation(() => null)];
    const { user } = await openExercise();
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    await go('#/settings');
    await user.click(await screen.findByRole('button', { name: 'Copy progress' }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('council regressions', () => {
  it('answers save as they change: a multi-select left half-ticked is the answer at reveal (A10, replaces spec #13)', async () => {
    const { user } = await openExercise('ts-junior-003');
    await user.click(screen.getByRole('button', { name: 'Questions (2)' }));
    await user.click(screen.getByRole('button', { name: 'Question 2' }));
    await user.click(screen.getAllByRole('checkbox')[0]!);
    expect(getProgress()['ts-junior-003']?.answers?.q2).toMatchObject({ value: [0] });
    expect(getProgress()['ts-junior-003']?.answers?.q2).not.toHaveProperty('correct');
    // Unticking everything clears the saved answer again.
    await user.click(screen.getAllByRole('checkbox')[0]!);
    expect(getProgress()['ts-junior-003']?.answers?.q2).toMatchObject({ cleared: true });
    await user.click(screen.getAllByRole('checkbox')[0]!);
    await user.keyboard('{Escape}');
    await revealNow(user);
    const verdict = await screen.findByRole('region', { name: 'Verdict' });
    expect(within(verdict).getByText(/Questions: 0 of 1 correct, 1 skipped/)).toBeInTheDocument();
  });

  it('a line question takes at most five lines (orchestrator decision 4)', async () => {
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    await user.click(screen.getByRole('button', { name: 'Question 2' }));
    expect(screen.getByText(/Pick only the lines you mean \(up to 5\)/)).toBeInTheDocument();
    for (const n of [1, 2, 3, 4, 5, 6, 7]) await user.click(screen.getByRole('button', { name: `Line ${n}` }));
    expect(screen.getByText(/^Selected: line 1–5 \(5 of 5/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Line 6' })).toHaveAttribute('aria-pressed', 'false');
    // Shift-click cannot exceed the cap either.
    await user.click(screen.getByRole('button', { name: 'Clear lines' }));
    await user.click(screen.getByRole('button', { name: 'Line 10' }));
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Line 31' }));
    await user.keyboard('{/Shift}');
    expect(document.querySelectorAll('.cl.is-picked')).toHaveLength(5);
  });

  it('Shift+R and Caps Lock still reveal (spec #15)', async () => {
    act(() => setCall(GOLD, 'smell', 'leaning'));
    act(() => setCall('ts-junior-003', 'bug', 'guess'));
    const { user } = await openExercise();
    await user.keyboard('{Shift>}R{/Shift}');
    expect(await screen.findByRole('region', { name: 'Verdict' })).toBeInTheDocument();
    await go('#/s/ts-junior-003');
    await screen.findByRole('region', { name: /^Code: Paginated/ });
    await user.keyboard('R'); // Caps Lock: upper-case key without Shift
    expect(getProgress()['ts-junior-003']?.status).toBe('revealed');
  });

  it('a stale search does not disable previous / next; an active one is shown and can be cleared (spec #14)', async () => {
    setSearchQuery('zzz nothing matches this');
    setFromList(true);
    const { user } = await openExercise();
    expect(screen.getByRole('button', { name: 'Next in list' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Previous in list' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
    await user.keyboard('j');
    await screen.findByRole('region', { name: /^Code: Paginated/ });

    // A search that does include this snippet narrows the list, and says so.
    act(() => setSearchQuery('paginated'));
    expect(screen.getByText(/Search:/)).toHaveTextContent('paginated');
    expect(screen.getByRole('button', { name: 'Next in list' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('button', { name: 'Next in list' })).toBeEnabled();
  });

  it('recheck m11: note and short-answer fields stop at the limits the validator keeps, with a counter near the limit', async () => {
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    await user.click(screen.getByRole('button', { name: 'Question 3' }));
    const answer = screen.getByRole('textbox');
    expect(answer).toHaveAttribute('maxlength', '5000');
    expect(document.querySelector('.char-counter')).toBeNull();
    fireEvent.change(answer, { target: { value: 'a'.repeat(4600) } });
    expect(screen.getByText('4,600 of 5,000 characters')).toBeInTheDocument();
    fireEvent.change(answer, { target: { value: 'a'.repeat(5000) } });
    expect(screen.getByText('5,000 of 5,000 characters (limit reached)')).toBeInTheDocument();
    await revealNow(user);
    const note = await screen.findByRole('textbox', { name: /^Your note/ });
    expect(note).toHaveAttribute('maxlength', '10000');
    fireEvent.change(note, { target: { value: 'n'.repeat(9500) } });
    expect(screen.getByText('9,500 of 10,000 characters')).toBeInTheDocument();
    fireEvent.blur(note);
    // What was typed is what is stored and what comes back: nothing is cut on the next read.
    expect(getProgress()[GOLD]?.note).toHaveLength(9500);
    const reread = JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}') as ProgressMap;
    expect(reread[GOLD]?.note).toHaveLength(9500);
    expect(reread[GOLD]?.answers?.q3?.value as string).toHaveLength(5000);
  });

  it('saves a note without a blur: after a pause, and when the field unmounts (spec #5)', async () => {
    const { user, unmount } = await openExercise();
    await revealNow(user);
    const note = await screen.findByRole('textbox', { name: /^Your note/ });
    await user.type(note, 'typed but never blurred');
    await waitFor(() => expect(getProgress()[GOLD]?.note).toBe('typed but never blurred'), { timeout: 2000 });
    expect(note).toHaveFocus();
    // Tab switch on a phone unmounts the panel: the pending text is flushed at once.
    await user.type(note, ' more');
    await user.click(screen.getByRole('tab', { name: 'Code' }));
    expect(getProgress()[GOLD]?.note).toBe('typed but never blurred more');
    await user.click(screen.getByRole('tab', { name: 'Review' }));
    expect(screen.getByRole('textbox', { name: /^Your note/ })).toHaveValue('typed but never blurred more');
    // pagehide flushes too.
    await user.type(screen.getByRole('textbox', { name: /^Your note/ }), '!');
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(getProgress()[GOLD]?.note).toBe('typed but never blurred more!');
    // Clearing the note is stored as a tombstone, not as "no note".
    await user.clear(screen.getByRole('textbox', { name: /^Your note/ }));
    unmount();
    expect(getProgress()[GOLD]?.note).toBe('');
  });

  it('a snippet file with the wrong shape shows the retry card and writes nothing (spec #7)', async () => {
    const { user } = await open('#/browse');
    await screen.findByRole('list');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'ts-junior-003' }), { status: 200 })));
    await go('#/s/ts-junior-003');
    expect(await screen.findByRole('heading', { name: 'This exercise did not load' })).toBeInTheDocument();
    expect(getProgress()['ts-junior-003']).toBeUndefined();
    fetchStub = stubFetch();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: /^Code:/ })).toBeInTheDocument();
  });

  it('a render error shows a way home instead of a blank page (spec #7)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Boom = (): never => {
      throw new Error('boom');
    };
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on this screen');
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '#/');
  });

  it('keeps one original code view through reveal and tab switches: highlights survive (spec #10)', async () => {
    const { user } = await openExercise();
    const before = screen.getByRole('region', { name: /^Code:/ });
    await user.click(within(before).getByRole('button', { name: 'Line 6' }));
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    // Phone: parked (hidden from the accessibility tree) but the same DOM node, never remounted.
    expect(document.getElementById('code-region')).toBe(before);
    expect(before.closest('.ex-code')).toHaveAttribute('hidden');
    await user.click(screen.getByRole('tab', { name: 'Code' }));
    expect(screen.getByRole('region', { name: /^Code:/ })).toBe(before);
    expect(screen.getByRole('button', { name: 'Line 6' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Write-up' }));
    await user.click(screen.getByRole('tab', { name: 'Code' }));
    expect(screen.getByRole('button', { name: 'Line 6' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('line numbers are one tab stop with arrow-key movement, and there are skip links (ux M4)', async () => {
    const { user } = await openExercise();
    const code = screen.getByRole('region', { name: /^Code:/ });
    const stops = () => within(code).getAllByRole('button', { name: /^Line \d+$/ }).filter((b) => b.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    expect(stops()[0]).toHaveAccessibleName('Line 1');
    stops()[0]!.focus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Line 3' })).toHaveFocus();
    expect(stops().map((b) => b.getAttribute('aria-label'))).toEqual(['Line 3']);
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Line 31' })).toHaveFocus();
    await user.keyboard('{Home}{ArrowUp}');
    expect(screen.getByRole('button', { name: 'Line 1' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Skip to code' }));
    await waitFor(() => expect(code).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Skip to review' })).not.toBeInTheDocument();
    // With no call yet, r opens Your review; skipping the call reveals.
    await user.keyboard('r');
    await user.click(await screen.findByRole('button', { name: 'Skip and reveal' }));
    await user.click(await screen.findByRole('button', { name: 'Skip to review' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: gold.headline })).toHaveFocus());
  });

  it('announces the reveal, kind included, in a live region (ux minor 10)', async () => {
    const { user } = await openExercise();
    const live = () => [...document.querySelectorAll('[role="status"]')].map((el) => el.textContent ?? '');
    expect(live().join('')).not.toContain('Review revealed');
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    expect(live()).toContain(`Review revealed: Smell. ${gold.headline}`);
  });

  it('Reveal is filled only once a call is made and no sheet is open (ux minor 11, A10)', async () => {
    const { user } = await openExercise();
    expect(screen.getByRole('button', { name: 'Your call' })).toHaveClass('btn-primary');
    expect(screen.getByRole('button', { name: 'Reveal review' })).toHaveClass('btn-outline');
    act(() => setCall(GOLD, 'bug', undefined));
    expect(screen.getByRole('button', { name: 'Reveal review' })).toHaveClass('btn-primary');
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    expect(screen.getByRole('button', { name: 'Reveal review' })).toHaveClass('btn-outline');
    expect(screen.getByRole('button', { name: 'Reveal review' })).not.toHaveClass('btn-primary');
    // The context line collapses while the sheet is open, and can be brought back.
    expect(document.querySelector('.ex-sub')).toHaveClass('is-collapsed');
    await user.click(screen.getByRole('button', { name: 'Show context' }));
    expect(document.querySelector('.ex-sub')).not.toHaveClass('is-collapsed');
  });

  it('renders the context line as inline HTML when the pipeline provides it (spec #16)', async () => {
    await openExercise('node-mid-005');
    const context = document.getElementById('ex-context')!;
    expect(context.querySelector('code')).toHaveTextContent('POST /me/avatar');
    expect(context.textContent).not.toContain('`');
    await go(`#/s/${GOLD}`);
    expect(await screen.findByText(gold.context)).toBeInTheDocument(); // plain text when there is no contextHtml
  });

  it('uses the tabbed layout below the desktop breakpoint and two panes above it (ux M2)', async () => {
    const { user, unmount } = await openExercise();
    await revealNow(user);
    expect(await screen.findByRole('tablist', { name: 'Exercise views' })).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    unmount();
    viewport.desktop = true;
    render(<App />);
    expect(await screen.findByRole('separator', { name: 'Resize the review pane' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Exercise views' })).not.toBeInTheDocument();
  });

  it('checks answers that reach a revealed record without a verdict (synced from another device)', async () => {
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: '2026-11-02T00:00:00.000Z', answers: { q1: { value: 1, at: '2026-11-01T00:00:00.000Z' }, q2: { value: [3], at: '2026-11-01T00:00:00.000Z' } } } }),
    );
    viewport.desktop = true; // two panes: the code region is visible beside the review
    await openExercise();
    const verdict = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(within(verdict).getByText('Questions: 1 of 2 correct, 1 skipped')).toBeInTheDocument());
    expect(getProgress()[GOLD]?.answers).toMatchObject({ q1: { value: 1, correct: true, at: '2026-11-01T00:00:00.000Z' }, q2: { correct: false } });
  });

  it('opening an exercise that already has a record writes nothing (spec #2)', async () => {
    const record = { status: 'revealed', updatedAt: '2026-11-02T00:00:00.000Z', note: 'keep me', noteAt: '2026-11-02T00:00:00.000Z', bookmarked: true, bookmarkedAt: '2026-11-02T00:00:00.000Z' };
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ 'react-mid-008': record }));
    viewport.desktop = true;
    await openExercise('react-mid-008');
    await screen.findByRole('region', { name: 'Verdict' });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_PROGRESS_KEY) ?? '{}')).toEqual({ 'react-mid-008': record });
  });

  it('Browse shows one page of rows and adds more on demand (spec #8)', async () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ ...metas[0]!, id: `py-junior-${String(i + 100)}`, title: `Generated snippet ${i + 1}` }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: 1, builtAt: 'x', snippets: many }), { status: 200 })));
    const { user } = await open('#/browse');
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('link')).toHaveLength(60);
    expect(screen.getByText('150 of 150 snippets')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show 60 more' }));
    expect(within(list).getAllByRole('link')).toHaveLength(120);
    await user.click(screen.getByRole('button', { name: 'Show 30 more' }));
    expect(within(list).getAllByRole('link')).toHaveLength(150);
    expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).not.toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search snippets' }), 'snippet 15');
    await waitFor(() => expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(3)); // 15, 115 and 150
  });
});

// ---------- round 2, workstream A: the exercise loop ----------

/** Serve the fixture library with changes: index entries patched or added, snippet files patched. */
function stubLibrary(opts: { index?: Record<string, Record<string, unknown>>; extra?: Record<string, unknown>[]; snippets?: Record<string, Record<string, unknown>> }) {
  const base = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const res = await base(input);
      if (url.endsWith('index.json') && res.ok) {
        const body = (await res.json()) as { snippets: { id: string }[] };
        const snippets = [...body.snippets.map((m) => ({ ...m, ...opts.index?.[m.id] })), ...(opts.extra ?? [])];
        return new Response(JSON.stringify({ ...body, snippets }), { status: 200 });
      }
      const m = /data\/s\/([a-z0-9-]+)\.json$/.exec(url);
      const patch = m ? opts.snippets?.[m[1]!] : undefined;
      if (patch && res.ok) return new Response(JSON.stringify({ ...((await res.json()) as object), ...patch }), { status: 200 });
      return res;
    }),
  );
}

const KEY_IDEA = 'A boolean parameter <code>express</code> hides two functions behind one name.';
const AT = '2026-11-01T00:00:00.000Z';
const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('round 2: the exercise loop', () => {
  it('keeps the key idea, kind, headline and check line out of the DOM before reveal, then shows the reveal in order', async () => {
    stubLibrary({ snippets: { [GOLD]: { keyIdea: KEY_IDEA } } });
    viewport.desktop = true;
    const { user } = await openExercise();
    const before = () => {
      const text = pageText();
      expect(text).not.toContain('hides two functions');
      expect(text).not.toContain(gold.headline);
      expect(text).not.toContain('One thing to remember');
      // The level's reading checks are on screen before reveal; only the one tied to this snippet's
      // concept ("The check that finds this") would give the topic away, so its block must be absent.
      expect(text).not.toContain('The check that finds this');
      expect(text).not.toContain('More names');
    };
    before();
    expect(pageText().toLowerCase()).not.toMatch(/\bsmell\b/);
    await user.click(screen.getByRole('button', { name: 'Your call' }));
    await screen.findByRole('dialog', { name: 'Your review' });
    before();

    await user.click(within(screen.getByRole('dialog', { name: 'Your review' })).getByRole('button', { name: 'Skip and reveal' }));
    const verdict = await screen.findByRole('region', { name: 'Verdict' });
    const recap = screen.getByRole('region', { name: 'One thing to remember' });
    expect(recap).toHaveTextContent('A boolean parameter express hides two functions behind one name.');
    expect(recap.querySelector('code')).toHaveTextContent('express');
    const check = screen.getByRole('region', { name: 'The check that finds this' });
    // The verdict names one concept; the rest is folded under "More names".
    expect(within(verdict).getByText('Smell:')).toBeInTheDocument();
    expect(within(verdict).getByRole('link', { name: 'Flag Argument' })).toBeInTheDocument();
    expect(within(verdict).getByText('More names').closest('details')).not.toHaveAttribute('open');
    const order = [
      verdict,
      recap,
      check,
      screen.getByRole('region', { name: "Your review and the expert's" }),
      screen.getByRole('region', { name: 'Question results' }),
      screen.getByRole('region', { name: /Annotated copy/ }),
      screen.getByRole('textbox', { name: /^Your note/ }),
      screen.getByRole('region', { name: 'What next' }),
    ];
    for (let i = 1; i < order.length; i++) expect(follows(order[i - 1]!, order[i]!), `block ${i} out of order`).toBe(true);
  });

  it('shows no recap block when the data has no key idea', async () => {
    stubLibrary({ snippets: { [GOLD]: { keyIdea: undefined } } });
    const { user } = await openExercise();
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    expect(screen.queryByRole('region', { name: 'One thing to remember' })).not.toBeInTheDocument();
  });

  it('Compare shows the expert comment and yours, offers each comment to one finding, and asks the main finding first', async () => {
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({
        [GOLD]: {
          status: 'revealed',
          updatedAt: AT,
          call: { kind: 'smell', confidence: 'leaning', at: AT, final: true },
          flags: { a: { start: 1, end: 1, severity: 'smell', text: 'Two flags change the price', at: AT, final: true } },
        },
      }),
    );
    viewport.desktop = true;
    await open(`#/s/${GOLD}`);
    const compare = await screen.findByRole('region', { name: "Your review and the expert's" });
    const groups = within(compare).getAllByRole('group');
    expect(groups[0]).toHaveAccessibleName('Did you catch the main finding on line 1?');
    const main = groups[0]!.closest('li')!;
    expect(within(main).getByText('Main finding')).toBeInTheDocument();
    expect(within(main).getByText(/Two booleans in the signature/)).toBeInTheDocument();
    expect(within(main).getByText('Two flags change the price')).toBeInTheDocument();
    expect(within(main).getByText('Did your comment say the same thing?')).toBeInTheDocument();
    // Line 1 is also one line from the design finding on 2-4: the comment is not offered there too.
    const details = compare.querySelector('details.compare-others')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(compare).getAllByText('Two flags change the price')).toHaveLength(1);
    const design = within(details as HTMLElement).getByText('Lines 2–4').closest('li')!;
    expect(within(design).getByText('You left no comment near these lines.')).toBeInTheDocument();
    expect(within(design).getByText(/Weight is a fact about the order/)).toBeInTheDocument();
    // "Not quite." is gone; the call result is still there.
    expect(within(compare).getByText('Right, on a cold read.')).toBeInTheDocument();
  });

  it.each([
    ['right', GOLD, { call: { kind: 'smell', confidence: 'guess', at: AT, final: true } }, 'What made you sure?'],
    ['missed the main finding', GOLD, { call: { kind: 'smell', at: AT, final: true }, checks: { '0': { mark: 'missed', at: AT } } }, 'What would you check next time to catch this?'],
    ['missed call', GOLD, { call: { kind: 'clean', confidence: 'leaning', at: AT, final: true } }, 'What would you check next time to catch this?'],
    ['false alarm', 'py-junior-004', { call: { kind: 'bug', confidence: 'guess', at: AT, final: true } }, 'What made correct code look wrong?'],
    ['sure and wrong', GOLD, { call: { kind: 'bug', confidence: 'sure', at: AT, final: true } }, 'You were sure. What misled you?'],
  ])('the reflection asks by outcome: %s', async (_name, id, record, prompt) => {
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify({ [id]: { status: 'revealed', updatedAt: AT, ...record } }));
    await open(`#/s/${id}`);
    expect(await screen.findByRole('textbox', { name: `Your note ${prompt}` })).toBeInTheDocument();
  });

  it('a new comment has no label until the learner picks one; Save needs a label and a line', async () => {
    viewport.desktop = true;
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Your call' }));
    const yours = await screen.findByRole('dialog', { name: 'Your review' });
    await user.click(within(yours).getByRole('button', { name: 'Add a comment' }));
    const label = within(yours).getByRole('combobox', { name: 'Label' });
    expect(label).toHaveValue('');
    const save = within(yours).getByRole('button', { name: 'Save comment' });
    expect(save).toBeDisabled();
    await user.click(within(screen.getByRole('region', { name: /^Code:/ })).getByRole('button', { name: 'Line 3' }));
    expect(save).toBeDisabled();
    expect(within(yours).getByText('Pick a label to save it.')).toBeInTheDocument();
    await user.selectOptions(label, 'nit');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(Object.values(getProgress()[GOLD]?.flags ?? {})).toMatchObject([{ start: 3, end: 3, severity: 'nit' }]);
  });

  it('after the call, confidence is the next step; reveal without it stays possible; questions say what answering first means', async () => {
    const { user } = await openExercise();
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    const questions = await screen.findByRole('dialog', { name: 'Questions' });
    expect(within(questions).getByText('Answering first counts your call as made with help.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Your call' }));
    const yours = await screen.findByRole('dialog', { name: 'Your review' });
    // No call: Reveal is not available in the sheet, Skip and reveal sits beside it.
    expect(within(yours).getByRole('button', { name: 'Reveal review' })).toBeDisabled();
    expect(within(yours).getByRole('button', { name: 'Skip and reveal' })).toBeInTheDocument();
    await user.click(within(yours).getByRole('radio', { name: /^Bug/ }));
    expect(within(yours).getByText(/^Next: say how sure you are/)).toBeInTheDocument();
    expect(within(yours).queryByRole('button', { name: 'Skip and reveal' })).not.toBeInTheDocument();
    await user.click(within(yours).getByRole('button', { name: 'Say how sure you are' }));
    expect(within(yours).getByRole('button', { name: 'Guess' })).toHaveFocus();
    await user.click(within(yours).getByRole('button', { name: 'Sure' }));
    expect(within(yours).queryByRole('button', { name: 'Reveal without saying how sure' })).not.toBeInTheDocument();
    expect(within(yours).queryByText(/^Next: say how sure/)).not.toBeInTheDocument();

    // With a call made, the questions no longer carry the warning.
    await user.click(screen.getByRole('button', { name: 'Questions (3)' }));
    expect(within(await screen.findByRole('dialog', { name: 'Questions' })).queryByText(/Answering first/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Your review' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Your review' })).getByRole('button', { name: 'Reveal review' }));
    await screen.findByRole('region', { name: 'Verdict' });
    expect(getProgress()[GOLD]?.call).toMatchObject({ kind: 'bug', confidence: 'sure', final: true });
  });

  it('"How to read this" starts folded on a phone, so the code keeps the screen', async () => {
    await openExercise();
    expect(screen.getByText('How to read this').closest('details')).not.toHaveAttribute('open');
  });

  it('"How to read this" lists the level checks, open for the first exercises at a level and folded later', async () => {
    viewport.desktop = true;
    const { unmount } = await openExercise();
    const summary = screen.getByText('How to read this');
    const details = summary.closest('details')!;
    expect(details).toHaveAttribute('open');
    expect(details.querySelectorAll('li').length).toBe(checksForLevel('mid').length);
    unmount();

    // Three mid snippets revealed: the checklist starts folded.
    const extra = [1, 2, 3].map((n) => ({ ...metas.find((m) => m.id === GOLD)!, id: `py-mid-90${n}`, title: `Extra mid ${n}` }));
    stubLibrary({ extra });
    window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(Object.fromEntries(extra.map((m) => [m.id, { status: 'revealed', updatedAt: AT }]))));
    const { resetProgressForTest } = await import('./progress/state');
    const { clearDataCacheForTest } = await import('./lib/data');
    resetProgressForTest();
    clearDataCacheForTest();
    const { user } = await openExercise();
    const folded = screen.getByText('How to read this').closest('details')!;
    expect(folded).not.toHaveAttribute('open');
    // It is generic per level, and gone after reveal.
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    expect(screen.queryByText('How to read this')).not.toBeInTheDocument();
  });

  it('a Triage workout reveals short: verdict, key idea and main finding, then "Full review"', async () => {
    setPrefs({ workout: { target: 10, done: [], startedAt: AT, triage: true } });
    stubLibrary({ snippets: { [GOLD]: { keyIdea: KEY_IDEA } } });
    viewport.desktop = true;
    const { user } = await openExercise();
    await revealNow(user);
    await screen.findByRole('region', { name: 'Verdict' });
    expect(screen.getByRole('region', { name: 'One thing to remember' })).toBeInTheDocument();
    const compare = screen.getByRole('region', { name: "Your review and the expert's" });
    expect(within(compare).getAllByRole('group')).toHaveLength(1);
    expect(within(compare).getByRole('group')).toHaveAccessibleName('Did you catch the main finding on line 1?');
    expect(compare.querySelector('details.compare-others')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Question results' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Annotated copy/ })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'What next' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Full review' }));
    expect(screen.getByRole('region', { name: 'Question results' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Annotated copy/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Your note/ })).toBeInTheDocument();
  });

  it('What next says when the concept comes back, names chips by glossary name, and leaves Next to the phone bar', async () => {
    stubLibrary({ index: { [GOLD]: { smells: ['Flag Argument'] }, 'react-mid-008': { smells: ['flag argument'] } } });
    window.localStorage.setItem(
      LOCAL_PROGRESS_KEY,
      JSON.stringify({ [GOLD]: { status: 'revealed', updatedAt: AT, revealedAt: AT, call: { kind: 'clean', confidence: 'guess', at: AT, final: true } } }),
    );
    await open(`#/s/${GOLD}`);
    const next = await screen.findByRole('region', { name: 'What next' });
    expect(next).toHaveTextContent('Flag Argument comes back in about 2 exercises.');
    expect(within(next).getByRole('button', { name: 'Flag Argument (1)' })).toBeInTheDocument();
    // Phone: the fixed bar shows Next exercise, so the block does not repeat it.
    expect(within(next).queryByRole('button', { name: 'Next exercise' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Next exercise' })).toHaveLength(1);
  });
});
