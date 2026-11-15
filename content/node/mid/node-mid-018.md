---
id: node-mid-018
title: Analytics event enricher
headline: Promise.all keeps input order, so zipping its results by index is safe
lang: node
level: mid
kind: clean
topic: logic
tags: [promise-all, input-order, index-zip, batch-lookup]
smells: []
refactorings: []
bug_class: null
domain: analytics-events
context: Step in the analytics ingestion worker that runs before events are written to the warehouse. It adds the account's plan and country and the campaign name to each raw event; `lookupAccount` and `lookupCampaign` call internal services over HTTP and answer in whatever order they finish.
est_minutes: 5
clean_style: trap
resembles: [async-ordering]
path: async
notice_first: L11-17
questions_in_order: true
false_alarm: A blocking comment that the lookups race, so `accounts[i]` can hold another id's account when the services answer out of order, asking for every lookup to return its own id. It is wrong because `Promise.all` fulfils with its results in the order of its input array, not the order they settle in.
---

## Code

```javascript
import { lookupAccount } from './accounts.js';
import { lookupCampaign } from './campaigns.js';

const MAX_BATCH = 500;

export async function enrichEvents(events) {
  if (events.length > MAX_BATCH) {
    throw new RangeError(`a batch holds at most ${MAX_BATCH} events`);
  }

  const accountIds = [...new Set(events.map((event) => event.accountId))];
  const accounts = await Promise.all(accountIds.map((id) => lookupAccount(id)));
  const accountById = new Map(accountIds.map((id, i) => [id, accounts[i]]));

  const campaigns = await Promise.all(
    events.map((event) => (event.campaignId ? lookupCampaign(event.campaignId) : null)),
  );

  return events.map((event, i) => {
    const account = accountById.get(event.accountId);
    return {
      ...event,
      plan: account?.plan ?? 'unknown',
      country: account?.country ?? null,
      campaign: campaigns[i]?.name ?? null,
    };
  });
}
```

## Questions

### Q1 mcq
The batch is three events with `accountId` `'acc-1'`, `'acc-2'` and `'acc-1'`, and no campaigns. `acc-1` is on the `'team'` plan and `acc-2` on `'free'`. The account service answers for `acc-2` first and for `acc-1` a second later. What plan does the third event get?
- [x] `'team'`
  why: `accounts[0]` is the answer for `accountIds[0]`, which is `acc-1`, however late it arrived.
- [ ] `'free'`
  why: Assumes the first answer to arrive lands at index 0, the slot for `acc-1`.
- [ ] `'unknown'`
  why: Assumes the repeated id was dropped by the `Set` and its event finds nothing in the map.
- [ ] `'team'` or `'free'`, depending on which answer arrives first
  why: Treats the results array as filled in arrival order, which is how a hand-written collector behaves.
> `accountIds` is `['acc-1', 'acc-2']`. `Promise.all` puts each result at the index of the promise that produced it, so `accounts` is `[acc-1's account, acc-2's account]` whatever order the service answers in. The map pairs them by the same index, and the third event looks up `acc-1` in the map. Arrival order never reaches the result.

### Q2 multi
Select every change that would let an event receive another event's account or campaign.
- [x] Building the map from `accounts.filter(Boolean)` so that lookups that found nothing are dropped
  why: Filtering shortens the array, so every account after a gap shifts to the previous id.
- [x] Collecting accounts with `lookupAccount(id).then((a) => found.push(a))` and zipping `found` by index
  why: `push` appends in settle order, which is exactly the order `Promise.all` protects you from.
- [ ] Making the account service much slower for some ids than for others
  why: Uneven latency is what makes the code look racy, but only settle order changes, not result order.
- [ ] Passing `Promise.resolve(null)` instead of `null` for events without a campaign
  why: `Promise.all` treats a plain value as already fulfilled, so both keep the slot in place.
> The index zip is safe exactly as long as each result array has one entry per input, in input order. `Promise.all` guarantees that, including for plain values in its input. Filtering or collecting by arrival breaks the pairing; slower answers and wrapped values do not.

## Review

- L12-13 | praise | Each id's lookup sits at the same index as the id, and `Promise.all` keeps that order, so pairing by index is correct. Building a `Map` once also makes the per-event read on line 20 a lookup instead of a search.
- L11 | praise | De-duplicating account ids first means a batch of 500 events from a handful of accounts makes a handful of calls, not 500.
- L15-17 | nit | Campaigns are looked up once per event, not once per id, so a batch where every event comes from one campaign calls the service hundreds of times for one answer. The same `Set` and `Map` treatment as accounts would fix it. Not blocking.
- L12 | question | `Promise.all` rejects as soon as one lookup fails, so one account the service cannot find fails the whole batch. Does `lookupAccount` resolve `undefined` for an unknown id, as the `?.` on line 23 suggests, or reject? If it rejects, the worker should know that one bad event holds up the batch.
- L7-9 | question | The cap keeps one batch to at most 500 campaign lookups at once. Does the campaign service tolerate that many concurrent requests from each worker, or should lookups run through a small concurrency limit?

## Write-up

### What to notice
Two `Promise.all` calls followed by reads by index look like the textbook race: requests go out together, answers come back in any order, and the code assumes position means identity. Before calling it a race, find where order could be lost. There are only two places: how the results array is filled, and whether anything changes its length afterwards.

The first is settled by the contract. `Promise.all` returns an array whose entry `i` is the result of input `i`, whatever order the promises settle in. Arrival order affects only when the whole array is ready.

The second needs reading. `accountIds` and `accounts` have the same length, because nothing filters or reorders either before line 13 pairs them. `campaigns` has one entry per event, because events without a campaign put `null` in their slot instead of being skipped. So `campaigns[i]` belongs to `events[i]`.

### Why it matters
A blocking comment here sends the author to make every lookup return its own id and match on it, which adds code and a new way to get the matching wrong, to fix nothing. Worse, it teaches the team that `Promise.all` results cannot be trusted by position, which is exactly the property that makes the pattern safe.

The real risk is a later edit, such as filtering out failed lookups before pairing or replacing `Promise.all` with a hand-rolled collector that pushes results as they arrive. A reviewer who knows why this version is safe will spot those.

### What makes this good
The code uses the guarantee of the API instead of re-implementing it. The array keeps one slot per input, including the `null` for events without a campaign, so the pairing needs no bookkeeping, and the account lookups are de-duplicated before they go out. The remaining comments are about efficiency and failure policy, not correctness.

### Takeaways
- `Promise.all` returns results in input order, whatever order they settle in; zipping by index is safe while nothing filters or reorders either array.
- Before calling a race, find where order could actually be lost: a collector that pushes on arrival, or a filter between the lookups and the pairing.
- Keep one slot per input, with a placeholder for skipped items, so that results stay aligned with what produced them.

### Go deeper
- MDN Web Docs, "Promise.all()", on the order of the fulfilment value.
- ECMAScript Language Specification, "Promise.all", the `PerformPromiseAll` steps.
