// Workout summary (round 2): key idea per row, "Which one will you use this week?", time on task, triage restart.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { getPrefs, setPrefs } from '../lib/prefs';
import { LocalStore, LOCAL_PROGRESS_KEY } from '../progress/LocalStore';
import { getProgress, initProgress } from '../progress/state';
import type { SnippetProgress } from '../progress/types';
import type { SnippetMeta } from '../types';
import { keepNote, WorkoutSummary } from './Workout';

const meta = (id: string, over: Partial<SnippetMeta> & { keyIdea?: string } = {}): SnippetMeta => ({
  id, title: `Title ${id}`, lang: 'python', level: 'mid', lines: 30, lengthBucket: 'short', estMinutes: 5, hasQuestions: false, domain: 'shipping',
  kind: 'bug', topic: 'logic', tags: [], headline: `Headline ${id}`, ...over,
}) as SnippetMeta;
const T0 = Date.UTC(2026, 10, 1, 9);
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const rev = (min: number, kind: 'bug' | 'clean', extra: Partial<SnippetProgress> = {}): SnippetProgress => ({ status: 'revealed', updatedAt: iso(min), revealedAt: iso(min), call: { kind, at: iso(min), final: true }, ...extra });

const index = [
  meta('a-1', { keyIdea: 'Walk the <code>last</code> page by hand.' }),
  meta('b-1', { keyIdea: 'A default of zero hides a missing value.' }),
  meta('c-1'),
];

async function show(progress: Record<string, SnippetProgress>) {
  window.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(progress));
  setPrefs({ onboarded: true, workout: { target: 3, done: ['a-1', 'b-1', 'c-1'], startedAt: iso(0), finishedAt: iso(80) } });
  await initProgress({ local: new LocalStore(), remote: null });
  render(<WorkoutSummary index={index} />);
  return userEvent.setup();
}

describe('Workout summary', () => {
  it('lists each key idea under its headline, and counts reading time from capped gaps between reveals', async () => {
    await show({ 'a-1': rev(4, 'bug'), 'b-1': rev(10, 'clean'), 'c-1': rev(80, 'bug') });
    const rows = screen.getAllByRole('listitem').filter((li) => li.classList.contains('workout-row'));
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText('Headline a-1')).toBeInTheDocument();
    expect(rows[0]!.querySelector('.workout-keyidea code')?.textContent).toBe('last');
    expect(within(rows[1]!).getByText('Missed')).toBeInTheDocument();
    expect(rows[2]!.querySelector('.workout-keyidea')).toBeNull();
    // 4 + 6 + 15 (70 capped) = 25, not the 80 minutes of wall clock.
    expect(screen.getByText(/3 of 3 exercises, about 25 min of reading\. You got the main point of 2 of 3\./)).toBeInTheDocument();
  });

  it('keeps the chosen idea as a note only where the note is empty', async () => {
    const user = await show({ 'a-1': rev(4, 'bug'), 'b-1': rev(10, 'clean', { note: 'mine', noteAt: iso(11) }), 'c-1': rev(20, 'bug') });
    const pick = screen.getByRole('group', { name: 'Which one will you use this week?' });
    const keep = within(pick).getByRole('button', { name: 'Keep it as my note' });
    expect(keep).toBeDisabled();
    await user.click(within(pick).getByRole('radio', { name: 'Title b-1' }));
    await user.click(keep);
    expect(getProgress()['b-1']?.note).toBe('mine');
    expect(within(pick).getByRole('status')).toHaveTextContent('Title b-1 already has a note, so it was left as it is.');
    await user.click(within(pick).getByRole('radio', { name: 'Title a-1' }));
    await user.click(keep);
    expect(getProgress()['a-1']?.note).toBe('To use this week: Walk the last page by hand.');
    expect(within(pick).getByRole('status')).toHaveTextContent('Saved as your note on Title a-1.');
    expect(keepNote(index[2]!)).toBe('To use this week: Headline c-1');
  });

  it('can start a new Triage of 10 from the summary', async () => {
    const user = await show({ 'a-1': rev(4, 'bug'), 'b-1': rev(10, 'clean'), 'c-1': rev(20, 'bug') });
    await user.click(screen.getByRole('button', { name: 'New triage of 10' }));
    expect(getPrefs().workout).toMatchObject({ target: 10, triage: true, done: [] });
    expect(window.location.hash).toBe('#/');
  });
});
