---
id: react-senior-045
title: Live sensor readings panel
headline: The effect subscribes the first render's handler and never swaps it, so the prefix stays empty
lang: react
level: senior
kind: bug
topic: logic
tags: [effect-dependencies, use-callback, subscription, live-updates]
smells: []
refactorings: []
bug_class: stale-closure
domain: iot-telemetry
context: Operations dashboard for a water utility. `feed` wraps the telemetry websocket, which pushes several readings a second from every pump and valve; operators narrow the list by typing the start of a device id.
est_minutes: 6
path: react-ui
notice_first: L12-18
questions_in_order: true
---

## Code

```tsx
import { useCallback, useEffect, useState } from 'react';
import type { Reading, TelemetryFeed } from './telemetryFeed';

const MAX_ROWS = 50;

export function LiveReadings({ feed }: { feed: TelemetryFeed }) {
  const [devicePrefix, setDevicePrefix] = useState('');
  const [rows, setRows] = useState<Reading[]>([]);

  const handleReading = useCallback(
    (reading: Reading) => {
      if (!reading.deviceId.startsWith(devicePrefix)) return;
      setRows((current) => [reading, ...current].slice(0, MAX_ROWS));
    },
    [devicePrefix],
  );

  useEffect(() => feed.subscribe(handleReading), [feed]);

  return (
    <section aria-label="Live readings">
      <input
        aria-label="Device prefix"
        placeholder="e.g. pump-"
        value={devicePrefix}
        onChange={(event) => {
          setDevicePrefix(event.target.value);
          setRows([]);
        }}
      />
      <ul>
        {rows.map((r) => (
          <li key={`${r.deviceId}-${r.seq}`}>
            {r.deviceId}: {r.value.toFixed(1)} {r.unit}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

## Questions

### Q1 mcq
The panel mounts with an empty prefix. The operator types `pump-`, and then the feed delivers one reading from `pump-03` and one from `fan-11`. What does the list show?
- [x] Both readings, `fan-11` first
  why: The subscribed handler is the first render's, and every id starts with the empty prefix it closed over.
- [ ] Only the `pump-03` reading
  why: This is what the `useCallback` dependency on `devicePrefix` appears to promise.
- [ ] Nothing at all
  why: Supposes the clear on typing also cut the subscription, or that the old handler rejects everything.
- [ ] Both readings now, and only matching ones from the next render on
  why: Expects the effect to pick up the new callback once the component renders again.
> Typing re-renders the panel and creates a new `handleReading` with `"pump-"` in its closure, but nothing hands it to the feed. The function the feed calls is the one from the first render, and `"fan-11".startsWith("")` is true. The list was cleared by the typing, then both readings are added, newest first. It stays that way for every later reading: the panel never filters again until it remounts.

### Q2 line
Which line decides which version of `handleReading` the feed calls?
answer: 18
> The effect on line 18 runs after the first render and again only when `feed` changes. Its subscription holds the function it was given then. Lines 10 to 16 create a correct new callback on every prefix change, but a new value matters only to code that reads it again, and line 18 never does.

### Q3 short
A teammate proposes adding `handleReading` to the effect's dependency list. What happens each time the prefix changes, and can a reading be missed or shown twice while it happens?
answer: Each prefix change makes React run the effect's cleanup, which unsubscribes the old handler, and then subscribe the new one. Both happen back to back in the same commit, with no chance for the socket to deliver a message in between, so no reading is missed or delivered twice, provided `subscribe` only registers a local listener.
point: The old handler is unsubscribed and the new one subscribed on every prefix change.
point: Cleanup and resubscription run synchronously in one commit, so no reading falls between them or reaches both.
point: This relies on `subscribe` being a local listener; if it sent a frame to the server, resubscribing per keystroke would cost a round trip and could lose readings.
> Socket messages are dispatched as separate tasks, and React runs a cleanup and the next effect body in one go, so the swap is atomic from the feed's point of view. If resubscribing were expensive, a ref that always holds the latest handler, or `useEffectEvent` where available, keeps one subscription for the panel's lifetime.

## Review

- L18 | bug | The effect subscribes the first render's `handleReading` and lists only `feed` as a dependency, so it never re-runs when the prefix changes. The subscribed function keeps the empty prefix it closed over and lets every device through after the operator narrows the view. Add `handleReading` to the dependencies so the cleanup swaps the subscription on each change.
- L10-16 | design | The `useCallback` dependencies are right, which makes the code look handled. Consider not filtering in the handler at all: keep the latest readings unfiltered and filter during render. The subscription then depends on nothing that changes, and a new prefix can show the matching buffered readings at once instead of an empty list.
- L13 | praise | The updater form means the handler never reads `rows`, so the prefix is the only value it can hold stale, and the slice keeps memory bounded on a feed that pushes several readings a second.
- L26-29 | praise | Clearing the rows when the prefix changes keeps the list from mixing readings that were filtered by two different prefixes.
- L33 | question | Is `seq` unique per device for the panel's lifetime? If it restarts when a device reboots, two rows can share a key and React may reuse the wrong list item. Including the reading's timestamp in the key would rule that out.

## Write-up

### What to notice
Look for every place where a function is handed to something outside React: a socket, a timer, an event emitter, a third-party widget. That receiver keeps the exact function object it was given. Then ask when it is given a new one.

Here `handleReading` is rebuilt correctly. `useCallback` lists `devicePrefix`, so each prefix change produces a new function that filters by the new prefix. That is the part a reviewer checks and approves. The receiver is the feed, and the only code that talks to the feed is the effect on line 18, whose dependencies are `[feed]`. It subscribes after the first render, when the prefix is the empty string, and never again. Every later `handleReading` is created, memoized and thrown away.

The symptom is easy to miss in a demo. The list clears when the operator types, so the screen reacts. Then readings from every device fill it again, which can look like the feed is busy rather than like the filter is ignored. With a prefix that matches most devices, it looks almost right.

The `react-hooks/exhaustive-deps` lint rule reports exactly this line. Its absence, or a suppression on an effect, is worth a look on its own.

### Why it matters
An operator narrowing the panel to one pump station is watching for a specific failure. If readings from other devices keep arriving, an alarming value can be attributed to the wrong device, and the one they care about scrolls out of the 50 rows within seconds. Nothing errors and nothing logs: the code does exactly what the first render told it to.

This is the same mistake as a `setInterval` in a mount-only effect that reads state, in a less familiar shape. Memoization makes it harder to spot, because `useCallback` with the right dependencies reads as proof that the closure is fresh.

### Fixed version
The effect lists `handleReading`, so each prefix change unsubscribes the old handler and subscribes the new one.

```tsx
import { useCallback, useEffect, useState } from 'react';
import type { Reading, TelemetryFeed } from './telemetryFeed';

const MAX_ROWS = 50;

export function LiveReadings({ feed }: { feed: TelemetryFeed }) {
  const [devicePrefix, setDevicePrefix] = useState('');
  const [rows, setRows] = useState<Reading[]>([]);

  const handleReading = useCallback(
    (reading: Reading) => {
      if (!reading.deviceId.startsWith(devicePrefix)) return;
      setRows((current) => [reading, ...current].slice(0, MAX_ROWS));
    },
    [devicePrefix],
  );

  useEffect(() => feed.subscribe(handleReading), [feed, handleReading]);

  return (
    <section aria-label="Live readings">
      <input
        aria-label="Device prefix"
        placeholder="e.g. pump-"
        value={devicePrefix}
        onChange={(event) => {
          setDevicePrefix(event.target.value);
          setRows([]);
        }}
      />
      <ul>
        {rows.map((r) => (
          <li key={`${r.deviceId}-${r.seq}`}>
            {r.deviceId}: {r.value.toFixed(1)} {r.unit}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

Resubscribing on each keystroke is cheap here because `subscribe` registers a local listener. Where subscribing is expensive, keep one subscription and read the prefix through a ref that is updated after each render, or move the filter out of the handler and into render, as the review suggests.

### Takeaways
- A subscription made in an effect keeps the callback it was given; list that callback in the effect's dependencies, or read changing values through a ref.
- `useCallback` with correct dependencies proves nothing by itself: a fresh function only matters to code that reads it again.
- Test a live view after changing each input, not only on first render: stale closures look right until the first change.

### Go deeper
- React docs, "Removing Effect Dependencies".
- React docs, "Separating Events from Effects".
- React docs, "Synchronizing with Effects", the section "Subscribing to events".
