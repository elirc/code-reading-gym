// Smell harness (characterization). The lookup table must render every job exactly as the
// original's switches do: same row class, icon, tooltip, status text and buttons. Expected output
// is taken from the original itself over every status, with and without an error message, and a
// few rows are also pinned literally. The buttons must call back with the job's id.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { loadTarget } from '../../_lib/target';
import type { Job, JobStatus } from './jobs';

type Module = typeof import('./original');
const { JobTable } = await loadTarget<Module>(import.meta.url);
const original = await loadTarget<Module>(import.meta.url, 'original');

const STATUSES: JobStatus[] = ['queued', 'running', 'failed', 'succeeded', 'cancelled'];

const job = (id: string, status: JobStatus, extra: Partial<Job> = {}): Job => ({
  id,
  name: `Job ${id}`,
  queue: 'emails',
  status,
  attempt: 2,
  maxAttempts: 5,
  lastError: null,
  ...extra,
});

const GRID: Job[] = STATUSES.flatMap((status, i) => [
  job(`a${i}`, status),
  job(`b${i}`, status, { lastError: 'SMTP 421: try again later', queue: 'reports', attempt: 5 }),
]);

const noop = () => {};

function html(Table: Module['JobTable'], jobs: Job[]) {
  const { container, unmount } = render(<Table jobs={jobs} onRetry={noop} onCancel={noop} />);
  const markup = container.innerHTML;
  unmount();
  return markup;
}

function rowFor(name: string) {
  const row = screen.getByText(name).closest('tr');
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

describe('renders exactly what the original renders', () => {
  it('for every status, with and without an error message', () => {
    for (const j of GRID) {
      expect(html(JobTable, [j]), `${j.id} ${j.status}`).toBe(html(original.JobTable, [j]));
    }
  });

  it('for a mixed table in its given order, and for an empty one', () => {
    const mixed = [...GRID].reverse();
    expect(html(JobTable, mixed)).toBe(html(original.JobTable, mixed));
    expect(html(JobTable, [])).toBe(html(original.JobTable, []));
  });
});

describe('pinned rows', () => {
  it('shows each status with its class, icon, tooltip and actions', () => {
    render(
      <JobTable
        jobs={[
          job('q', 'queued'),
          job('r', 'running'),
          job('f', 'failed', { lastError: 'Timed out after 30 s' }),
          job('s', 'succeeded'),
          job('c', 'cancelled'),
          job('n', 'failed'),
        ]}
        onRetry={noop}
        onCancel={noop}
      />,
    );
    const summary = (name: string) => {
      const row = rowFor(name);
      const cells = row.querySelectorAll('td');
      return {
        className: row.className,
        icon: cells[1]?.querySelector('span')?.className,
        title: cells[1]?.getAttribute('title'),
        status: cells[1]?.textContent,
        buttons: within(row)
          .queryAllByRole('button')
          .map((b) => b.textContent),
      };
    };
    expect(summary('Job q')).toEqual({
      className: 'job-row job-row--muted',
      icon: 'icon icon-clock',
      title: 'Waiting on emails',
      status: 'queued',
      buttons: ['Cancel'],
    });
    expect(summary('Job r')).toEqual({
      className: 'job-row job-row--active',
      icon: 'icon icon-spinner',
      title: 'Attempt 2 of 5',
      status: 'running',
      buttons: ['Cancel'],
    });
    expect(summary('Job f')).toEqual({
      className: 'job-row job-row--danger',
      icon: 'icon icon-alert',
      title: 'Timed out after 30 s',
      status: 'failed',
      buttons: ['Retry'],
    });
    expect(summary('Job n').title).toBe('Failed without an error message');
    expect(summary('Job s')).toEqual({
      className: 'job-row',
      icon: 'icon icon-check',
      title: 'Finished',
      status: 'succeeded',
      buttons: [],
    });
    expect(summary('Job c')).toEqual({
      className: 'job-row job-row--muted',
      icon: 'icon icon-slash',
      title: 'Cancelled by an operator',
      status: 'cancelled',
      buttons: ['Retry'],
    });
  });

  it('calls back with the id of the row whose button was pressed', async () => {
    const onRetry = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(
      <JobTable
        jobs={[job('j1', 'running'), job('j2', 'failed'), job('j3', 'cancelled')]}
        onRetry={onRetry}
        onCancel={onCancel}
      />,
    );
    await user.click(within(rowFor('Job j1')).getByRole('button', { name: 'Cancel' }));
    await user.click(within(rowFor('Job j3')).getByRole('button', { name: 'Retry' }));
    await user.click(within(rowFor('Job j2')).getByRole('button', { name: 'Retry' }));
    expect(onCancel.mock.calls).toEqual([['j1']]);
    expect(onRetry.mock.calls).toEqual([['j3'], ['j2']]);
  });

  it('labels the table and keeps the icons out of the accessible name', () => {
    render(<JobTable jobs={[job('x', 'queued')]} onRetry={noop} onCancel={noop} />);
    const table = screen.getByRole('table', { name: 'Jobs' });
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Job',
      'Status',
      'Actions',
    ]);
    expect(table.querySelector('span.icon')?.getAttribute('aria-hidden')).toBe('true');
  });
});
