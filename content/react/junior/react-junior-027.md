---
id: react-junior-027
title: Cycle count row
headline: Both `increment()` calls read the same `qty`, so +2 adds one
lang: react
level: junior
kind: bug
topic: logic
tags: [state-snapshot, updater-function, batched-updates, event-handler]
smells: []
refactorings: []
bug_class: stale-closure
domain: inventory
context: Warehouse staff recount a bin on a handheld and correct the system's on-hand figure. Some items are shelved in twin packs, so each row has a +2 button. `onSave` posts the counted quantity.
est_minutes: 4
path: react-ui
notice_first: L15-20
questions_in_order: true
---

## Code

```tsx
import { useState } from 'react';

type Props = {
  sku: string;
  label: string;
  onHand: number;
  binCapacity: number;
  onSave: (sku: string, counted: number) => void;
};

export function CycleCountRow({ sku, label, onHand, binCapacity, onSave }: Props) {
  const [qty, setQty] = useState(onHand);
  const variance = qty - onHand;

  const decrement = () => setQty(Math.max(0, qty - 1));
  const increment = () => setQty(Math.min(binCapacity, qty + 1));
  const addPair = () => {
    increment();
    increment();
  };

  return (
    <div role="group" aria-label={`Count for ${label}`}>
      <button type="button" aria-label="Remove one" onClick={decrement} disabled={qty === 0}>
        -1
      </button>
      <output aria-label="Counted">{qty}</output>
      <button type="button" aria-label="Add one" onClick={increment} disabled={qty >= binCapacity}>
        +1
      </button>
      <button type="button" aria-label="Add two" onClick={addPair} disabled={qty + 2 > binCapacity}>
        +2
      </button>
      <span>{variance > 0 ? `+${variance}` : variance} vs system</span>
      <button type="button" onClick={() => onSave(sku, qty)}>
        Save count
      </button>
    </div>
  );
}
```

## Questions

### Q1 mcq
A row mounts with `onHand` 4 and `binCapacity` 12. The counter taps +2, waits for the screen to update, and taps +2 again. What does the row show as counted?
- [ ] 8
  why: Reads each tap as two steps of one, which is what the handler seems to say.
- [x] 6
  why: Each tap adds one, because both calls inside a tap compute from the same `qty`.
- [ ] 5
  why: Assumes the second tap is lost as well, as if both taps shared one render.
- [ ] 4
  why: Assumes the two `setQty` calls in a tap cancel each other out.
> Inside one tap, `qty` is the number from the render that created the handler. Both calls to `increment` compute `qty + 1` from it, and the second `setQty` stores the same number as the first. The second tap runs after a re-render, with a new `qty`, so it adds one more: 4, then 5, then 6.

### Q2 line
Which lines decide how much one tap on +2 adds to the count?
answer: 16-19
> `addPair` on lines 17 to 20 calls `increment` twice, and `increment` on line 16 passes `setQty` a number computed from `qty`. Lines 31 to 33 only wire the button and its disabled state. The fix belongs on line 16, so that each call builds on the one before, or in `addPair`, by adding 2 in a single update.

### Q3 short
Tapping +1 twice adds two, but calling `increment()` twice inside one handler adds one. Why do the two cases differ?
answer: Two taps are two events, and the second runs the handler from a new render, whose `qty` already includes the first update. Two calls inside one handler share the `qty` of a single render, because `setQty` schedules a re-render and does not change the variable.
point: `qty` is a constant for one render; `setQty` schedules a new render and does not change it.
point: Both calls inside one handler compute from the same `qty`, so the second stores the same number.
point: A second tap runs a handler created by the next render, which sees the updated count.
> React batches the updates of one event and re-renders once afterwards. A handler can only see the state of the render that created it, which is why an updater function, `setQty((current) => current + 1)`, is the way to build on an update that has not been rendered yet.

## Review

- L16 | bug | `increment` computes from `qty`, the value of the render that created it. `addPair` calls it twice in one handler, both calls store `qty + 1`, and +2 adds one. Pass an updater, `setQty((current) => Math.min(binCapacity, current + 1))`, so each call starts from the result of the one before.
- L15 | design | `decrement` has the same shape. It works today only because nothing calls it twice in a row. Give it an updater too, so the next "-2" button does not repeat this.
- L12-13 | praise | `variance` is derived during render instead of being stored in a second state, so it can never drift out of step with the count.
- L31 | praise | Disabling +2 when it would pass the bin capacity is the right rule for a twin pack: a +2 that silently added one at the top of the bin would be its own surprise.
- L12 | question | `useState(onHand)` reads `onHand` only on the first render. If the parent refreshes `onHand` after a save without remounting the row, the row keeps the old count and an old variance. Does the parent give each row a `key` that changes after a save?

## Write-up

### What to notice
A state variable is not a live box. Each render of `CycleCountRow` gets its own `qty`, a plain constant, and every function created during that render, including `increment` and `addPair`, closes over that constant. `setQty` does not change `qty`; it asks React for a new render with a new value.

So read `addPair` with a number in hand. With `qty` at 4, the first `increment()` asks for 5. The second `increment()` still sees 4 and asks for 5 again. React applies both requests in order and renders 5.

Reusing `increment` looked like good practice, because it keeps the capacity clamp in one place. The reuse is what hides the problem: each line on its own is fine, and the defect only exists when the calls are combined.

### Why it matters
The count is the number that corrects inventory. Every +2 tap under-counts a twin pack by one item, the variance shows a shrinkage that did not happen, and the saved figure is wrong in the system that drives reordering. The screen shows a believable number, so the counter has no reason to look twice.

### Fixed version
`increment` and `decrement` pass updater functions, so each update starts from the one before it.

```tsx
import { useState } from 'react';

type Props = {
  sku: string;
  label: string;
  onHand: number;
  binCapacity: number;
  onSave: (sku: string, counted: number) => void;
};

export function CycleCountRow({ sku, label, onHand, binCapacity, onSave }: Props) {
  const [qty, setQty] = useState(onHand);
  const variance = qty - onHand;

  const decrement = () => setQty((current) => Math.max(0, current - 1));
  const increment = () => setQty((current) => Math.min(binCapacity, current + 1));
  const addPair = () => {
    increment();
    increment();
  };

  return (
    <div role="group" aria-label={`Count for ${label}`}>
      <button type="button" aria-label="Remove one" onClick={decrement} disabled={qty === 0}>
        -1
      </button>
      <output aria-label="Counted">{qty}</output>
      <button type="button" aria-label="Add one" onClick={increment} disabled={qty >= binCapacity}>
        +1
      </button>
      <button type="button" aria-label="Add two" onClick={addPair} disabled={qty + 2 > binCapacity}>
        +2
      </button>
      <span>{variance > 0 ? `+${variance}` : variance} vs system</span>
      <button type="button" onClick={() => onSave(sku, qty)}>
        Save count
      </button>
    </div>
  );
}
```

### Takeaways
- Within one event handler a state variable keeps the value of its render, so setting it twice from itself counts once; pass an updater to build on pending updates.
- When a helper that sets state is called more than once in a handler, check whether it reads the state variable or uses an updater.
- Test a combined action against its parts: one tap on +2 should equal two taps on +1.

### Go deeper
- React docs, "State as a Snapshot".
- React docs, "Queueing a Series of State Updates".
