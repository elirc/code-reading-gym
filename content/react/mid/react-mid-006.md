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
context: Dropdown under the address search box in a delivery app. The parent owns the input and passes its debounced value as `query`; `searchPlaces` calls the geocoding service.
est_minutes: 5
---

## Code

```tsx
import { useEffect, useState } from 'react';
import { searchPlaces, type Place } from './placesClient';

const MIN_QUERY_LENGTH = 2;

type Props = { query: string; onSelect: (place: Place) => void };

export function PlaceSuggestions({ query, onSelect }: Props) {
  const [places, setPlaces] = useState<Place[]>([]);
  const term = query.trim();

  useEffect(() => {
    if (term.length < MIN_QUERY_LENGTH) {
      setPlaces([]);
      return;
    }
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
  }, [term]);

  if (places.length === 0) return null;
  return (
    <ul aria-label="Place suggestions">
      {places.map((place) => (
        <li key={place.id}>
          <button type="button" onClick={() => onSelect(place)}>{place.label}</button>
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
- [ ] Yes: the early return on line 15 registers no cleanup, so a request still in flight when the box is cleared can land later
- [x] No
> Every request gets its own `ignore` variable (line 17), and React runs the cleanup on lines 25 to 27 before the next effect run and on unmount. By the time a late response arrives, its own flag is already `true`, so lines 20 and 23 do nothing. The request itself is not cancelled, which costs bandwidth but never shows wrong data.

### Q2 mcq
`query` goes from `"spr"` to `"spri"` while the first request is still pending. The `"spri"` response arrives first, then the `"spr"` response. What does the list show at the end?
- [ ] The `"spr"` results, because the last response to arrive wins
- [x] The `"spri"` results
- [ ] Nothing, because the cleanup invalidates both requests
- [ ] Both sets, the `"spr"` results after the `"spri"` ones
> When `term` changed, React ran the `"spr"` cleanup, which set that run's `ignore` to `true`. The `"spri"` run created a new `ignore` that is still `false`, so only its response reaches `setPlaces`. Arrival order does not matter: swap the two arrivals and the result is the same.

### Q3 short
A request for `"be"` is in flight when the user clears the box, so `query` becomes `""`. This effect run returns on line 15 without returning a cleanup function. When the `"be"` response arrives, what is rendered, and why?
answer: Nothing. The cleanup that flips `ignore` belongs to the `"be"` run, and React calls it before running the effect for `""`, so the late response is discarded and the list stays empty.
> A cleanup is registered by the run that started the work, and it runs when that run is replaced. The run that replaces it does not need to return anything for that to happen. Line 15 skips a cleanup only because that run started nothing to clean up.

## Review

- L17-27 | praise | `ignore` is declared inside the effect, so each request closes over its own flag, and the cleanup flips exactly that one. At any moment at most one request can still write to state, and it is the one for the current `term`. This is what makes out-of-order responses and responses after unmount harmless here.
- L18 | question | The request is discarded but not cancelled, so an outdated lookup still runs to completion and counts against the geocoding quota. Does `searchPlaces` accept an `AbortSignal`? If it does, pass one and call `abort()` in the cleanup, keeping the flag. Not blocking: the parent debounces, so overlap is rare, and nothing wrong can be rendered either way.
- L22-24 | praise | The failure path checks the same flag as the success path. Without that, a late rejection from an abandoned request would wipe the suggestions that belong to the current term.
- L22-24 | question | A failed lookup looks the same as a lookup with no matches. That seems right for a suggestions list, since the user can keep typing the address by hand, but is the failure logged or counted inside `placesClient`? If not, this is the only place that sees it.
- L10 | praise | Trimming before the value is used as the dependency means `"main st"` and `"main st "` are the same `term`, so a trailing space neither refetches nor invalidates the request already in flight.
- L13-16 | nit | Worth knowing when reading this: while a new term loads, the previous term's suggestions stay on screen until the response lands, and only a short or failed query clears them. That is the usual choice for autocomplete because it avoids flicker. If product wants the list cleared or dimmed while loading, that needs a `loading` state, not a change to the flag.

## Write-up

### Verdict
This component fetches place suggestions for a search term and never cancels a request, which looks like the classic stale-response race. It is not one: every response is checked against a flag that belongs to its own effect run, so only the current term's response can reach state.

### What to notice
The reflex on seeing a fetch in an effect with no `AbortController` is to write "race condition". Hold that and trace one question instead: between the response arriving and the state write, what knows that this request is outdated?

Here the answer is on lines 17, 20 and 26. Check three things about it.

First, where the flag lives. `ignore` is a `let` inside the effect body, so each run gets a fresh variable and each request's callbacks close over their own. A flag stored in a ref or at module level is shared by all runs, and that is where the real bugs are: it cannot tell an old request from the current one. The common `isMounted` ref has this shape. It guards against unmount but does nothing about two responses arriving in the wrong order.

Second, who flips it and when. The cleanup on lines 25 to 27 is returned on the only path that starts a request. React calls it before running the effect for the next `term` and once more on unmount, so the old flag is set before the new request even exists.

Third, whether every write is guarded. Both `setPlaces` calls inside the callbacks check the flag, the failure path included. The unguarded call on line 14 is synchronous, so it cannot be late.

### Why it matters
Getting this wrong in either direction has a cost. If the guard were missing, a user typing "spri" could end up looking at results for "spr" because that response was slower, then pick an address that does not match what they typed. In a delivery app that is a parcel sent to the wrong place.

Flagging correct code has a cost too. A blocking comment that says "race condition, use AbortController" sends the author off to fix something that is not broken, in a pattern the React documentation itself teaches.

Be exact about what the flag guarantees. It guarantees that the list never shows a response from a superseded request and that nothing is written after unmount. It does not stop the request: the service still does the lookup, and the browser still downloads and parses the body. It also does not promise that the list matches the box at every instant, because the previous results stay visible while the next ones load.

### What makes this good
The flag is the correctness mechanism, and it needs no cooperation from the API client. Aborting is a resource optimisation layered on top, and it is still worth having when lookups are billed per call, when responses are large, or when users on slow connections can queue several requests behind the browser's HTTP/1.1 per-host connection limit. Abort on its own is the weaker guarantee: it only prevents a stale write if the client actually rejects when the signal fires, and a client that serves from a cache or ignores the signal will resolve anyway. So the mature version of this effect has both, and the version here is a sound place to stop when the parent already debounces.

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
