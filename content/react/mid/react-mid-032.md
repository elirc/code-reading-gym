---
id: react-mid-032
title: Job queue status table
headline: Four rules about job status live in four places, written four different ways
lang: react
level: mid
kind: smell
topic: refactoring
tags: [status-mapping, lookup-table, exhaustiveness, table-rendering]
smells: [Repeated Switches]
refactorings: [Replace Conditional with Lookup Table]
bug_class: null
domain: job-queues
context: Admin page of the background job service. Operators watch the queues here and retry or cancel jobs; `onRetry` and `onCancel` call the job API, and `JobStatus` is the union the API client exports.
est_minutes: 6
path: react-ui
notice_first: L58-65
questions_in_order: true
---

## Code

```tsx
import type { Job, JobStatus } from './jobs';

type Props = {
  jobs: Job[];
  onRetry: (jobId: string) => void;
  onCancel: (jobId: string) => void;
};

const STATUS_ICON: Record<JobStatus, string> = {
  queued: 'clock',
  running: 'spinner',
  failed: 'alert',
  succeeded: 'check',
  cancelled: 'slash',
};

function rowClassName(status: JobStatus): string {
  switch (status) {
    case 'running':
      return 'job-row job-row--active';
    case 'failed':
      return 'job-row job-row--danger';
    case 'queued':
    case 'cancelled':
      return 'job-row job-row--muted';
    case 'succeeded':
      return 'job-row';
  }
}

function statusTooltip(job: Job): string {
  if (job.status === 'queued') return `Waiting on ${job.queue}`;
  if (job.status === 'running') return `Attempt ${job.attempt} of ${job.maxAttempts}`;
  if (job.status === 'failed') return job.lastError ?? 'Failed without an error message';
  if (job.status === 'cancelled') return 'Cancelled by an operator';
  return 'Finished';
}

export function JobTable({ jobs, onRetry, onCancel }: Props) {
  return (
    <table aria-label="Jobs">
      <thead>
        <tr>
          <th>Job</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => (
          <tr key={job.id} className={rowClassName(job.status)}>
            <td>{job.name}</td>
            <td title={statusTooltip(job)}>
              <span className={`icon icon-${STATUS_ICON[job.status]}`} aria-hidden="true" />
              {job.status}
            </td>
            <td>
              {(job.status === 'failed' || job.status === 'cancelled') && (
                <button type="button" onClick={() => onRetry(job.id)}>
                  Retry
                </button>
              )}
              {job.status !== 'succeeded' &&
                job.status !== 'failed' &&
                job.status !== 'cancelled' && (
                  <button type="button" onClick={() => onCancel(job.id)}>
                    Cancel
                  </button>
                )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

## Questions

### Q1 multi
The API adds a `paused` value to the `JobStatus` union, and nothing in this file is changed yet. Which of these does `tsc --strict` report as an error?
- [x] The icon map has no entry for `paused`
  why: A `Record<JobStatus, string>` must have a key for every member of the union.
- [x] `rowClassName` can reach its end without returning a string
  why: The switch was exhaustive only for five members; with a sixth, the declared `string` return type is no longer met.
- [ ] `statusTooltip` has no branch for `paused`
  why: Looks like the switch, but its final `return 'Finished'` covers every status it does not name.
- [ ] The Retry condition does not mention `paused`
  why: A comparison with fewer members than the union is valid code; it is simply false for the rest.
- [ ] The Cancel condition does not mention `paused`
  why: A chain of `!==` tests compiles for any union; a new member simply passes all three.
> The compiler checks completeness only where the code is shaped to ask for it: a `Record` over the union, and a switch whose function promises a return value. The `if` chain ends in a catch-all, and the two JSX conditions are plain boolean expressions, so `paused` compiles there without a word and lands on whatever each one does by default.

### Q2 mcq
Suppose someone adds `paused` to the union, then fixes exactly the errors the compiler reports: a `paused` icon and a `case 'paused'` in `rowClassName`. What does a paused job's row offer?
- [x] A Cancel button, with the tooltip "Finished"
  why: The Cancel rule is "none of three statuses", so `paused` passes it, and the tooltip chain falls through.
- [ ] No buttons, with the tooltip "Finished"
  why: Reads both action rules as lists of allowed statuses, which only the Retry rule is.
- [ ] A Retry button, with the tooltip "Finished"
  why: Treats a paused job like a stopped one, which is how a person would decide, not how the code does.
- [ ] A Cancel button, with no tooltip
  why: Expects a status without its own branch to give no title, but the chain ends in a default.
> The two action rules are written in opposite directions. Retry lists the statuses that get it, so a new status gets no Retry. Cancel lists the statuses that do not get it, so a new status does get Cancel. The tooltip says "Finished" for a job that is not finished. None of it is reported, and each answer may or may not be what product wanted: nobody was asked, because nothing pointed at these lines.

## Review

- L17-37 | smell | Status decides four things here, each in its own shape: a lookup for the icon, a switch for the row class, an `if` chain for the tooltip and two boolean expressions for the actions. Adding a status means finding all of them. Put every per-status decision in one `Record<JobStatus, StatusView>` so a status is described in one place.
- L63-65 | smell | The Cancel rule is a deny-list, so any status added later gets a Cancel button by default, while the Retry rule on line 58 is an allow-list. A new status lands on two opposite defaults. A `canCancel` flag per status in the table makes each choice explicit.
- L36 | design | The final `return 'Finished'` is not the succeeded case: it is the answer for every status the chain does not name. With a table there is no fallback, and a missing entry is a compile error instead of a wrong tooltip.
- L9-15 | praise | The icon map is already the right shape. `Record<JobStatus, string>` makes the compiler demand an entry for every status. The improvement extends that guarantee to the row class, the tooltip and the actions.
- L54 | nit | `aria-hidden` on the icon is right, since the status text follows it, but the tooltip on the cell is mouse-only. If the attempt count matters to operators, show it as text in the row as well.

## Write-up

### What to notice
Pick one status, say `failed`, and find everything this file decides about it. The icon is on line 12, the row class on line 22, the tooltip on line 34 and the Retry button on line 58. The Cancel button is decided on lines 63 to 65, where `failed` is mentioned in order to be excluded. That is five places in four shapes for one fact about one status.

That is Repeated Switches: the same value is examined in several places, and each place has its own copy of part of the truth. It costs nothing until a status is added, and then the shapes matter. Only two of them make the compiler help. The other three accept a new status silently and give it a default: no Retry, a Cancel button, and a tooltip that says "Finished".

### Why it matters
A job status union grows: `paused`, `scheduled` and `dead-lettered` are all common additions. Each one turns this file into a search, and the search has no end condition: the author fixes the compile errors and the rest looks fine. An operator then sees Cancel on a paused job and "Finished" when hovering over it, and nobody decided either.

The tooltip and the action rules also drift apart over time. Someone changes the Retry rule for cancelled jobs in the JSX and does not notice that the tooltip, twenty lines up, still describes the old behaviour.

### Improved version
One table describes each status completely, and the row reads from it.

```tsx
import type { Job, JobStatus } from './jobs';

type Props = {
  jobs: Job[];
  onRetry: (jobId: string) => void;
  onCancel: (jobId: string) => void;
};

type StatusView = {
  rowClassName: string;
  icon: string;
  tooltip: (job: Job) => string;
  canRetry: boolean;
  canCancel: boolean;
};

const STATUS_VIEW: Record<JobStatus, StatusView> = {
  queued: {
    rowClassName: 'job-row job-row--muted',
    icon: 'clock',
    tooltip: (job) => `Waiting on ${job.queue}`,
    canRetry: false,
    canCancel: true,
  },
  running: {
    rowClassName: 'job-row job-row--active',
    icon: 'spinner',
    tooltip: (job) => `Attempt ${job.attempt} of ${job.maxAttempts}`,
    canRetry: false,
    canCancel: true,
  },
  failed: {
    rowClassName: 'job-row job-row--danger',
    icon: 'alert',
    tooltip: (job) => job.lastError ?? 'Failed without an error message',
    canRetry: true,
    canCancel: false,
  },
  succeeded: {
    rowClassName: 'job-row',
    icon: 'check',
    tooltip: () => 'Finished',
    canRetry: false,
    canCancel: false,
  },
  cancelled: {
    rowClassName: 'job-row job-row--muted',
    icon: 'slash',
    tooltip: () => 'Cancelled by an operator',
    canRetry: true,
    canCancel: false,
  },
};

export function JobTable({ jobs, onRetry, onCancel }: Props) {
  return (
    <table aria-label="Jobs">
      <thead>
        <tr>
          <th>Job</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => {
          const view = STATUS_VIEW[job.status];
          return (
            <tr key={job.id} className={view.rowClassName}>
              <td>{job.name}</td>
              <td title={view.tooltip(job)}>
                <span className={`icon icon-${view.icon}`} aria-hidden="true" />
                {job.status}
              </td>
              <td>
                {view.canRetry && (
                  <button type="button" onClick={() => onRetry(job.id)}>
                    Retry
                  </button>
                )}
                {view.canCancel && (
                  <button type="button" onClick={() => onCancel(job.id)}>
                    Cancel
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
```

`Record<JobStatus, StatusView>` is the important part. A new status fails to compile until its entry exists, and the entry asks every question at once: class, icon, tooltip, and both actions. The JSX no longer mentions any status by name. The table is longer than the switches it replaces, but each line answers one question about one status, so a reviewer can check a status by reading a single entry.

### Takeaways
- When one value is switched on in several places, put every per-value decision in one typed lookup table, so adding a value is one edit the compiler checks.
- A catch-all branch or a deny-list gives every future value a default nobody chose; prefer shapes the compiler checks for completeness.
- To find this smell, pick one value and list every place that decides something about it.

### Go deeper
- Martin Fowler, "Refactoring" (2nd edition), "Repeated Switches" and "Replace Conditional with Polymorphism".
- TypeScript Handbook, "Narrowing", the section "Exhaustiveness checking".
- TypeScript Handbook, "Utility Types", `Record<Keys, Type>`.
