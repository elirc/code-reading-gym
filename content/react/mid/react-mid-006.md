---
id: react-mid-006
title: Place suggestions list
headline: A per-run ignore flag makes late responses harmless without aborting them
lang: react
level: mid
kind: clean
topic: logic
tags: [ignore-flag, effect-cleanup, stale-response, data-fetching, async-ordering]
smells: []
refactorings: []
bug_class: null
domain: geolocation
context: Dropdown under the address search box in a delivery app. The parent owns the input and passes its debounced value; `searchPlaces` calls the geocoding service.
est_minutes: 5
---

## Code

```tsx
import { useEffect, useState } from 'react';
import { searchPlaces, type Place } from './placesClient';

const MIN_QUERY_LENGTH = 2;

type Props = { debouncedQuery: string; onSelect: (place: Place) => void };

export function PlaceSuggestions({ debouncedQuery, onSelect }: Props) {
  const [places, setPlaces] = useState<Place[]>([]);
  const term = debouncedQuery.trim();
  const searchable = term.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!searchable) return;
    let ignore = false;
    searchPlaces(term)
      .then((results) => {
        if (!ignore) setPlaces(results);
      })
      .catch(() => {
        if (!ignore) setPlaces([]);
      });
    return () => {
      ignore = true;
    };
  }, [term, searchable]);
  const visible = searchable ? places : [];
  if (visible.length === 0) return null;
  return (
    <ul aria-label="Place suggestions">
      {visible.map((place) => (
        <li key={place.id}>
          <button type="button" onClick={() => onSelect(place)}>
            {place.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
```

## Questions

### Q1 mcq
Is there a bug here?
- [ ] Yes: a slow response for an earlier query can overwrite the results of a later one
- [ ] Yes: a response that arrives after unmount is written into the unmounted component's state
- [ ] Yes: the early return on line 14 registers no cleanup, so a request still in flight when the box is cleared can land later
- [x] No
> Every request gets its own `ignore` variable (line 15), and React runs the cleanup on lines 23 to 25 before the next effect run and on unmount. By the time a late response arrives, its own flag is already `true`, so lines 18 and 21 do nothing. The early return on line 14 changes none of this: the cleanup that matters belongs to the earlier run that started the request, and React still calls it. The request itself is not cancelled, which costs bandwidth but never writes outdated data.

### Q2 mcq
`debouncedQuery` goes from `"spr"` to `"spri"` while the first request is still pending. The `"spri"` response arrives first, then the `"spr"` response. What does the list show at the end?
- [ ] The `"spr"` results, because the last response to arrive wins
- [x] The `"spri"` results
- [ ] Nothing, because the cleanup invalidates both requests
- [ ] Both sets, the `"spr"` results after the `"spri"` ones
> When `term` changed, React ran the `"spr"` cleanup, which set that run's `ignore` to `true`. The `"spri"` run created a new `ignore` that is still `false`, so only its response reaches `setPlaces`. Arrival order does not matter: swap the two arrivals and the result is the same.

### Q3 short
A request for `"be"` is in flight when the user clears the box and then types `"spri"`. The run for the empty box returned on line 14 without a cleanup function. The `"be"` response now arrives, before the `"spri"` one. What is rendered at that moment, and why?
answer: Nothing. The cleanup that flips `ignore` belongs to the `"be"` run, and React called it before running the effect for the empty box, so the late response never reaches `setPlaces` and `places` is still empty.
> A cleanup is registered by the run that started the work, and it runs when that run is replaced. The run that replaces it does not need to return anything for that to happen. Line 14 returns no cleanup only because that run started nothing to clean up.

## Review

- L15-25 | praise | `ignore` is declared inside the effect, so each request closes over its own flag, and the cleanup flips exactly that one. At any moment at most one request can still write to state, and it is the one for the current `term`. This is what makes out-of-order responses and responses after unmount harmless here.
- L16 | question | The request is discarded but not cancelled, so an outdated lookup still runs to completion and counts against the geocoding quota. Does `searchPlaces` accept an `AbortSignal`? If it does, pass one and call `abort()` in the cleanup, keeping the flag. Not blocking: the prop arrives debounced, so overlap is rare, and no outdated response can be written either way.
- L20-22 | praise | The failure path checks the same flag as the success path. Without that, a late rejection from an abandoned request would wipe the suggestions that belong to the current term.
- L20-22 | question | A failed lookup looks the same as a lookup with no matches. That seems right for a suggestions list, since the user can keep typing the address by hand, but is the failure logged or counted inside `placesClient`? If not, this is the only place that sees it.
- L27 | praise | A too-short term hides the list by deriving `visible` during render. The effect on line 14 just returns, with no synchronous `setPlaces([])`, so clearing the box costs one render, not two.
- L16-19 | nit | Worth knowing when reading this: while a new term loads, the previous term's suggestions stay on screen and clickable until the next response, success or failure, lands. There is no timeout, so they stay as long as that request hangs, and they reappear briefly if the term goes short and then long again. That is the usual choice for autocomplete because it avoids flicker. If product wants the list cleared or dimmed while loading, store the term next to the results or add a `loading` state. The flag is not the place to change.
- L30-38 | question | Real buttons make the list reachable by Tab, which is a fair baseline. Nothing announces to a screen-reader user that suggestions appeared, though, and there is no arrow-key navigation from the input. Is the combobox wiring (`role="combobox"`, `aria-controls`, `aria-expanded`) planned on the parent's input, or should it be tracked as a follow-up?

## Write-up

### Verdict
This component fetches place suggestions for a search term and never cancels a request, which looks like the classic stale-response race. It is not one: every response is checked against a flag that belongs to its own effect run, so only the current term's response can reach state.

### What to notice
A fetch in an effect with no `AbortController` invites the comment "race condition". Trace one question first: between the response arriving and the state write, what knows that this request is outdated?

Here the answer is on lines 15, 18 and 24. Check three things about it.

First, where the flag lives. `ignore` is a `let` inside the effect body, so each run gets a fresh variable and each request's callbacks close over their own. A flag stored in a ref or at module level is shared by all runs, and that is where the real bugs are: it cannot tell an old request from the current one. The common `isMounted` ref has this shape. It guards against unmount but does nothing about two responses arriving in the wrong order.

Second, who flips it and when. The cleanup on lines 23 to 25 is returned on the only path that starts a request. React calls it before running the effect for the next `term` and once more on unmount, so the old flag is set before the new request even exists.

Third, whether every write is guarded. There are two `setPlaces` calls, one for success and one for failure, and both check the flag.

### Why it matters
Getting this wrong in either direction has a cost. If the guard were missing, a user who typed "spri" would see the right suggestions, and then the list would silently change to the results for "spr" when that slower response landed. Nothing corrects it until they type again.

Flagging correct code has a cost too. A blocking comment that says "race condition, use AbortController" sends the author off to fix something that is not broken, in a pattern the React documentation itself teaches.

Be exact about what the flag guarantees. A response that arrives after its request was superseded, or after unmount, is never written to state. That is all. It does not stop the request: the service still does the lookup, and the browser still downloads and parses the body. It also does not make the list match the box at every instant, because the previous term's results stay visible while the next ones load.

### What makes this good
The flag is the correctness mechanism, and it needs no cooperation from the API client. Aborting is a resource optimisation on top, still worth having when lookups are billed per call, when responses are large, or when users on slow connections can queue several requests behind the browser's HTTP/1.1 per-host connection limit. Abort on its own is the weaker guarantee: it only prevents a stale write if the client actually rejects when the signal fires, and a client that serves from a cache or ignores the signal will resolve anyway. So the mature version of this effect has both, and this one is a sound place to stop when the value arrives already debounced, as the prop name says.

The effect also writes state only from its callbacks. The too-short case is handled by deriving `visible` on line 27, which keeps a synchronous `setState` out of the effect body.

A query library such as TanStack Query does this bookkeeping for you by keying results on the term. This is the hand-written equivalent, done correctly.

### Takeaways
- Before calling a race, find what stands between the response and the state write. No guard is a bug; a per-run guard is a handled race.
- A guard must be scoped to one effect run. A flag shared across runs (a ref, a module variable) protects against unmount at best.
- Cancelling a request saves work. Ignoring its response protects the UI. They solve different problems and combine well.
- Check the failure path with the same care as the success path: a stale error can overwrite fresh data too.

### Go deeper
- React docs, "Synchronizing with Effects", the section "Fetching data".
- React docs, "You Might Not Need an Effect", the section "Fetching data".
- MDN Web Docs, "AbortController".
