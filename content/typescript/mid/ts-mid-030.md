---
id: ts-mid-030
title: Sales report view-model
headline: Every filter change starts a load, and whichever load settles last writes the rows
lang: typescript
level: mid
kind: bug
topic: logic
tags: [async-ordering, stale-response, out-of-order-responses, request-sequencing]
smells: []
refactorings: []
bug_class: async-ordering
domain: reporting
context: Framework-free view-model behind the sales report screen of a back-office app. The date-range picker and the region menu call its setters directly, and the page re-renders from every state it publishes. A report for a long range can take several seconds to load.
est_minutes: 7
path: async
notice_first: L59-64
questions_in_order: true
---

## Code

```typescript
import type { ReportApi, ReportFilter, SalesRow } from './reportApi';

export interface ReportState {
  filter: ReportFilter;
  rows: SalesRow[];
  totals: { orders: number; revenue: number };
  loading: boolean;
  error: string | null;
}

type Listener = (state: ReportState) => void;

function summarize(rows: SalesRow[]): ReportState['totals'] {
  let orders = 0;
  let revenue = 0;
  for (const row of rows) {
    orders += row.orders;
    revenue += row.revenue;
  }
  return { orders, revenue };
}

export class SalesReportViewModel {
  private state: ReportState;
  private readonly listeners = new Set<Listener>();
  private inFlight = 0;

  constructor(
    private readonly api: ReportApi,
    filter: ReportFilter,
  ) {
    this.state = { filter, rows: [], totals: summarize([]), loading: false, error: null };
  }

  get current(): ReportState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setDateRange(from: string, to: string): Promise<void> {
    return this.load({ ...this.state.filter, from, to });
  }

  setRegion(region: string | null): Promise<void> {
    return this.load({ ...this.state.filter, region });
  }

  refresh(): Promise<void> {
    return this.load(this.state.filter);
  }

  private async load(filter: ReportFilter): Promise<void> {
    this.inFlight += 1;
    this.update({ filter, loading: true, error: null });
    try {
      const rows = await this.api.fetchSales(filter);
      this.update({ rows, totals: summarize(rows) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The report could not be loaded';
      this.update({ error: message });
    } finally {
      this.inFlight -= 1;
      this.update({ loading: this.inFlight > 0 });
    }
  }

  private update(patch: Partial<ReportState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
}
```

## Questions

### Q1 mcq
The report shows March. The user picks April and, while April is still loading, picks May. The May response arrives first, then the April response. Once both have settled, what does `current` hold?
- [x] The May filter with April's rows and totals
  why: The filter is written when each load starts, the rows when each load ends, and April ends last.
- [ ] The May filter with May's rows and totals
  why: This is what the screen should show, so it is the answer you get by reading intent.
- [ ] The April filter with April's rows and totals
  why: Assumes the late response brings its own filter back with it.
- [ ] The May filter with no rows and zero totals
  why: Assumes some check notices that the April response is outdated.
> `load` writes `filter` on line 61, before awaiting, and `rows` on line 64, after. The May call starts last, so the filter is May. April's response settles last, so its rows overwrite May's. The page now shows May in the date picker and April's numbers in the table.

### Q2 line
When two loads overlap, which lines decide whose rows end up in the state?
answer: 63-64
> Line 63 waits for this call's own response and line 64 writes it unconditionally. Nothing between them asks whether a newer load has started since, so the last response to settle wins, whichever filter it was for.

### Q3 short
Same start as Q1, but this time May's rows arrive and are shown, and then April's request fails with a timeout. What does the user see once both have settled, and is `loading` right?
answer: May's rows stay, but April's timeout message appears as the report's error, so the screen reports a failure for a range the user is no longer looking at. `loading` is right: it stays true until both loads have settled and then becomes false.
point: May's rows and totals stay on screen.
point: April's timeout is shown as the current report's error.
point: `loading` ends false, because the counter tracks every load in flight.
> The `catch` has the same gap as the success path: line 67 writes the error of whichever load fails, current or not. The counter on lines 60 and 69 is the one part that was written with overlapping loads in mind, and it shows the author knew they could overlap.

## Review

- L63-64 | bug | Each load writes its rows when it settles, whatever the current filter is by then. If the user changes the filter twice and the older load is slower, its rows replace the newer ones under the newer filter. Number each load and apply its rows only if it is still the latest.
- L67 | bug | The failure path has the same gap: a load the user has already abandoned can fail and put an error over the current, correct rows. Guard the error with the same latest-load check as the rows.
- L69-70 | praise | Counting loads in flight, instead of setting a boolean back to `false` in `finally`, keeps the spinner on while any load is still running. A boolean would be cleared by the first load to finish and hide the spinner too early.
- L63 | question | `fetchSales` takes no `AbortSignal`, so an abandoned load for a long range keeps the database busy until it finishes. Can the API accept one? Aborting the previous load in `load` would save that work, and the latest-load check stays the guarantee.
- L74-77 | nit | Every `update` notifies every listener, so one load publishes three states. The page renders an in-between state where the rows are new and the spinner still shows. Not wrong, but a load could publish its result and the loading flag in one update.

## Write-up

### What to notice
A view-model that starts work from a setter has to answer one question: when the work finishes, is it still wanted? Find the two halves of each load. Line 61 records the filter immediately, and line 64 records the rows after an `await`. Anything can happen between those two lines, including another call to `load`.

Then ask what links a response to the filter it was for. Here nothing does. `rows` is a local of one call, and line 64 writes it into shared state with no check. Two overlapping loads both reach line 64, in the order the server answers, not the order the user asked. The same holds for the error on line 67.

The counter on lines 60 and 69 is the instructive part. The author knew loads overlap and made `loading` correct for it, which is why the code reads as careful. The rows and the error got no such treatment.

### Why it matters
A report for a long range is slow, and the user narrows it because it is slow. So the common case is exactly the bad one: a wide, slow load is overtaken by a narrow, fast one, then lands on top of it. The date picker says May and the table shows April's totals, with nothing on screen to say so. Someone exports the figures or quotes them in a meeting.

Tests with an instant fake API never see it, because every load finishes before the next starts. The harness for this snippet holds each response in a promise it resolves by hand, in the wrong order.

### Fixed version
Each load takes a number when it starts, and only the latest load may write rows or an error. The counter and everything else stay as they were.

```typescript
import type { ReportApi, ReportFilter, SalesRow } from './reportApi';

export interface ReportState {
  filter: ReportFilter;
  rows: SalesRow[];
  totals: { orders: number; revenue: number };
  loading: boolean;
  error: string | null;
}

type Listener = (state: ReportState) => void;

function summarize(rows: SalesRow[]): ReportState['totals'] {
  let orders = 0;
  let revenue = 0;
  for (const row of rows) {
    orders += row.orders;
    revenue += row.revenue;
  }
  return { orders, revenue };
}

export class SalesReportViewModel {
  private state: ReportState;
  private readonly listeners = new Set<Listener>();
  private inFlight = 0;
  private latest = 0;

  constructor(
    private readonly api: ReportApi,
    filter: ReportFilter,
  ) {
    this.state = { filter, rows: [], totals: summarize([]), loading: false, error: null };
  }

  get current(): ReportState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setDateRange(from: string, to: string): Promise<void> {
    return this.load({ ...this.state.filter, from, to });
  }

  setRegion(region: string | null): Promise<void> {
    return this.load({ ...this.state.filter, region });
  }

  refresh(): Promise<void> {
    return this.load(this.state.filter);
  }

  private async load(filter: ReportFilter): Promise<void> {
    this.latest += 1;
    const request = this.latest;
    this.inFlight += 1;
    this.update({ filter, loading: true, error: null });
    try {
      const rows = await this.api.fetchSales(filter);
      if (request === this.latest) this.update({ rows, totals: summarize(rows) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The report could not be loaded';
      if (request === this.latest) this.update({ error: message });
    } finally {
      this.inFlight -= 1;
      this.update({ loading: this.inFlight > 0 });
    }
  }

  private update(patch: Partial<ReportState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
}
```

The spinner still waits for an abandoned load to settle, because the counter counts it. That is the safe side to err on; passing an `AbortSignal` to the API, as the review asks, would end those loads sooner. Comparing `this.state.filter === filter` would also work as the check, but a counter does not depend on every caller building a fresh filter object.

### Takeaways
- When requests can overlap, responses arrive in any order: before applying one, check that it still answers the latest request, or the slowest response wins.
- Read every `await` in a method that writes shared state as a gap where other calls can run.
- Guard the failure path as well as the success path: a stale error can be as misleading as stale data.
- Test async code with responses resolved by hand, out of order.

### Go deeper
- MDN Web Docs, "Using promises", the section on timing.
- MDN Web Docs, "AbortController".
- Jake Archibald, "JavaScript Promises: an introduction", web.dev.
