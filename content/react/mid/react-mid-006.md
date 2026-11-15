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
clean_style: trap
resembles: [async-ordering]
notice_first: L14-17
false_alarm: A blocking comment that the effect races because responses can arrive out of order, asking for an `AbortController`. It is wrong here. Each run's own `ignore` flag already stops a late response from reaching state, so aborting would only save bandwidth, which the review raises as a non-blocking question.
---

## Code

```tsx
import { useEffect, useState } from 'react';
import { searchPlaces, type Place } from './placesClient';

const MIN_QUERY_LENGTH = 2;

type Props = { debouncedQuery: string; onSelect: (place: Place) => void };

export function PlaceSuggestions({ debouncedQuery, onSelect }: Props) {
  const [result, setResult] = useState<{ term: string; places: Place[] } | null>(null);
  const term = debouncedQuery.trim();

  useEffect(() => {
    if (term.length < MIN_QUERY_LENGTH) return;
    let ignore = false;
    searchPlaces(term)
      .then((places) => {
        if (!ignore) setResult({ term, places });
      })
      .catch(() => {
        if (!ignore) setResult(null);
      });
    return () => {
      ignore = true;
    };
  }, [term]);

  const visible = result?.term === term ? result.places : [];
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

### Q1 multi
Responses do not always arrive in the order they were requested, or while the component is still mounted. Select every case in which the component writes the arriving response to state.
- [ ] A slow response for an earlier term arrives after the response for a later term
  why: This is the classic stale-response race, which the per-run flag exists to stop.
- [ ] A response arrives after the component has unmounted
  why: State after unmount is the other classic worry, but React runs the cleanup on unmount too.
- [ ] A response arrives after the box was cleared and before anything new was typed
  why: The early return registers no cleanup, so the request looks unguarded; the earlier run's cleanup still ran.
- [x] The current term's response arrives after an earlier term's response
  why: Its own run's flag is still false, so its response is written whenever it arrives.
> Every request gets its own `ignore` variable (line 14), and React runs the cleanup on lines 22 to 24 before the next effect run and on unmount. By the time a late response for an old term arrives, its own flag is already `true`, so lines 17 and 20 do nothing; that covers the first three cases. Clearing the box is no exception: the run for the empty box returns early on line 13 and registers no cleanup, but the cleanup that matters belongs to the earlier run that started the request, and React still calls it. Only the request for the current term still has `ignore` set to `false`, so its response is written whenever it arrives. The abandoned requests are not cancelled, which costs bandwidth but never writes outdated data.

### Q2 mcq
The component mounts with `"spr"`, and `debouncedQuery` changes to `"spri"` while that request is still pending. The `"spri"` response arrives first, then the `"spr"` response. Both contain places. What does the list show at the end?
- [ ] The `"spr"` places
  why: Assumes the last response to arrive wins, which is what happens without a flag.
- [x] The `"spri"` places
  why: Only the current run's flag is still false when its response lands.
- [ ] Nothing
  why: Supposes the late `"spr"` response is stored and then hidden by the term check.
- [ ] The `"spri"` places, then the `"spr"` places
  why: Pictures both responses rendering in turn, as if nothing guarded the late one.
> When `term` changed, React ran the `"spr"` cleanup, which set that run's `ignore` to `true`. The `"spri"` run created a new `ignore` that is still `false`, so only its response reaches `setResult`. The late `"spr"` response is never stored, so it neither replaces the list nor blanks it through the term check on line 27. Arrival order does not matter: swap the two arrivals and the list ends up the same.

## Review

- L14-24 | praise | `ignore` is declared inside the effect, so each request closes over its own flag, and the cleanup flips exactly that one. At any moment at most one request can still write to state, and it is the one for the current `term`. This is what makes out-of-order responses and responses after unmount harmless here.
- L15 | question | The request is discarded but not cancelled, so an outdated lookup still runs to completion and counts against the geocoding quota. Does `searchPlaces` accept an `AbortSignal`? If it does, pass one and call `abort()` in the cleanup, keeping the flag. Not blocking: the prop arrives debounced, so overlap is rare, and no outdated response can be written either way.
- L19-21 | praise | The failure path checks the same flag as the success path. Without that, a late rejection from an abandoned request would wipe the suggestions that belong to the current term. A failed lookup then looks the same as no matches, which suits a suggestions list; just confirm the failure is logged inside `placesClient`, because otherwise nothing records it.
- L27 | praise | The result is stored with the term it was fetched for and shown only while that term is still the current one. Places for text the user has changed or cleared are never offered, and clearing the box needs no synchronous `setResult(null)` in the effect, so it costs one render, not two. The price is that the list goes blank while the next term loads instead of showing the previous term's places, which is the right trade for an address picker.
- L30-38 | question | Real buttons make the list reachable by Tab, which is a fair baseline. Nothing announces to a screen-reader user that suggestions appeared, though, and there is no arrow-key navigation from the input. Is the combobox wiring (`role="combobox"`, `aria-controls`, `aria-expanded`) planned on the parent's input, or should it be tracked as a follow-up?

## Write-up

### What to notice
A fetch in an effect with no `AbortController` invites the comment "race condition". Trace one question first: between the response arriving and the state write, what knows that this request is outdated?

Here the answer is on lines 14, 17 and 23. Check three things.

First, where the flag lives. `ignore` is a `let` inside the effect body, so each run gets a fresh variable and each request's callbacks close over their own. A flag stored in a ref or at module level is shared by all runs and cannot tell an old request from the current one. The common `isMounted` ref has this shape: it guards against unmount but does nothing about responses arriving in the wrong order.

Second, who flips it and when. The cleanup on lines 22 to 24 is returned on the only path that starts a request. React calls a run's cleanup before it runs the effect for the next `term`, and calls the last run's cleanup on unmount, so the old flag is set before the new request exists.

Third, whether every write is guarded. There are two `setResult` calls, one for success and one for failure, and both check the flag.

### Why it matters
If the guard were missing, a user who typed "spri" would see the right suggestions, and then the slower "spr" response would land and replace them in state. The list would vanish, and nothing would bring it back until they typed again.

Flagging correct code has a cost too. A blocking comment that says "race condition, use AbortController" sends the author off to fix something that is not broken, in a pattern the React documentation itself teaches.

Be exact about what the flag guarantees. A response that arrives after its request was superseded, or after unmount, is never written to state. It does not stop the request: the service still does the lookup and the browser still downloads the body. It does not decide what is shown either. That is the job of line 27, which renders a stored result only while its term is still the current one. Neither check replaces the other: without line 27 the previous term's places would stay on screen, clickable, under new text, and without the flag a late response would evict the current result.

### What makes this good
The flag is the correctness mechanism, and it needs no cooperation from the API client. Aborting is a resource optimisation on top, still worth having when lookups are billed per call or responses are large. Abort on its own is the weaker guarantee: it only prevents a stale write if the client actually rejects when the signal fires, and a client that serves from a cache or ignores the signal resolves anyway. The mature version of this effect has both. With a value that arrives debounced, this one is a sound place to stop.

Line 27 covers the too-short case as well: no stored result belongs to a term too short to search for, so the list hides without a synchronous `setState` in the effect.

A query library such as TanStack Query does this bookkeeping for you by keying results on the term. This is the hand-written equivalent.

### Takeaways
- Before calling a race, find what stands between the response and the state write. No guard is a bug; a per-run guard is a handled race.
- A guard must be scoped to one effect run. A flag shared across runs (a ref, a module variable) protects against unmount at best.
- Cancelling a request saves work. Ignoring its response protects the UI. They solve different problems.
- Check the failure path like the success path: a stale error can overwrite fresh data too.
- Store fetched data with the input it answers, and render it only while that input is current.

### Go deeper
- React docs, "Synchronizing with Effects", the section "Fetching data".
- React docs, "You Might Not Need an Effect", the section "Fetching data".
- MDN Web Docs, "AbortController".
