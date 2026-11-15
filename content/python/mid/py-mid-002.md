---
id: py-mid-002
title: Analytics event flush
headline: "`-(-total // limit)` is ceiling division, and an empty buffer sends nothing"
lang: python
level: mid
kind: clean
topic: logic
tags: [ceiling-division, floor-division, batching, integer-arithmetic]
smells: []
refactorings: []
bug_class: null
domain: analytics-events
context: The mobile SDK buffers analytics events and calls `flush` every 30 seconds. The ingestion API takes at most 500 events per request, reads `X-Batch` (`2/3`) to know when a flush is complete, and drops duplicate event ids.
est_minutes: 4
clean_style: trap
resembles: [off-by-one]
path: data-correctness
notice_first: L20-23
questions_in_order: true
false_alarm: A blocking comment that `-(-total // limit)` is a typo for `total // limit`, or should be `total // limit + 1` to round up. Both are wrong. Floor division of the negated count rounds toward minus infinity, so negating it back rounds up, which is exactly the batch count, and gives 0 for an empty buffer.
---

## Code

```python
from collections.abc import Callable, Sequence
from dataclasses import dataclass

Event = dict[str, object]

MAX_EVENTS_PER_REQUEST = 500


@dataclass(frozen=True)
class Batch:
    number: int
    of: int
    events: Sequence[Event]

    @property
    def header(self) -> str:
        return f"{self.number}/{self.of}"


def batch_count(total: int, limit: int = MAX_EVENTS_PER_REQUEST) -> int:
    if limit < 1:
        raise ValueError(f"limit must be at least 1, got {limit}")
    return -(-total // limit)


def plan_batches(events: Sequence[Event], limit: int = MAX_EVENTS_PER_REQUEST) -> list[Batch]:
    count = batch_count(len(events), limit)
    return [
        Batch(number=n + 1, of=count, events=events[n * limit : (n + 1) * limit])
        for n in range(count)
    ]


def flush(buffer: list[Event], send: Callable[[Sequence[Event], str], None]) -> int:
    batches = plan_batches(buffer)
    for batch in batches:
        send(batch.events, batch.header)
    sent = sum(len(batch.events) for batch in batches)
    del buffer[:sent]
    return len(batches)
```

## Questions

### Q1 mcq
The buffer holds 1,001 events when `flush` runs. Which requests does it send?
- [x] Three requests headed `1/3`, `2/3` and `3/3`, the last with 1 event
  why: `-1001 // 500` is -3, because floor division rounds toward minus infinity, and negating gives 3.
- [ ] Two requests headed `1/2` and `2/2`, with 1 event left in the buffer
  why: Reads the two minus signs as cancelling out, which leaves plain floor division.
- [ ] Two requests headed `1/2` and `2/2`, the second with 501 events
  why: Assumes the remainder is folded into the last slice instead of getting its own.
- [ ] Three requests headed `1/3`, `2/3` and `3/3`, the last with no events
  why: Expects the rounding to add a batch whatever the remainder is, as `total // limit + 1` would.
> Python's `//` rounds toward minus infinity, so `-1001 // 500` is -3, not -2, and the outer minus turns it into 3. The slices on line 29 are 0 to 500, 500 to 1000 and 1000 to 1500; the last is cut short at the end of the list and holds the one remaining event.

### Q2 short
A teammate proposes replacing `-(-total // limit)` with the "more readable" `total // limit + 1`. For which buffer sizes would `flush` then behave differently, and what would the ingestion API receive?
answer: Only when the buffer size is an exact multiple of 500, zero included. The new formula counts one batch too many, so the last request carries no events and every header announces one batch more than holds data; an empty buffer would send one empty request headed `1/1` instead of nothing.
point: Only exact multiples of the limit change, including an empty buffer.
point: One extra request with no events is sent.
point: Every header's total is one too high, so `1000` events go out as `1/3`, `2/3` and an empty `3/3`.
> `total // limit + 1` agrees with the ceiling whenever there is a remainder and is one too high when there is none. An empty buffer is the multiple every client hits most often: each quiet 30-second tick would send an empty request. `(total + limit - 1) // limit` is the other integer spelling that gets it right.

## Review

- L23 | praise | `-(-total // limit)` is ceiling division in integers: floor division of the negated count rounds toward minus infinity, so negating it back rounds up. 1,001 events give 3 batches, 1,000 give 2, and an empty buffer gives 0, with no float conversion.
- L23 | nit | The idiom is right but makes most readers stop. A short comment such as `# ceiling division` would save the next reviewer the double take, which is cheaper than another round of review.
- L21-22 | praise | Rejecting limits below 1 matters here: a limit of 0 would raise `ZeroDivisionError`, and a negative one would give a negative count, so `range` would be empty and the flush would silently send nothing.
- L29 | praise | Slice ends are exclusive and a slice past the end of a list is cut short, so `n * limit` to `(n + 1) * limit` covers every event exactly once, and `n + 1` makes the header count from 1 as the API expects.
- L38-39 | question | Removing the events that were planned, rather than calling `buffer.clear()`, keeps anything appended while the requests were in flight. If `send` raises halfway, nothing is removed and the next flush sends the first batches again. The ingestion API drops duplicate ids, so that is acceptable; is it the intended contract?

## Write-up

### What to notice
Python's `//` is floor division: it rounds toward minus infinity, not toward zero. `1001 // 500` is 2, and `-1001 // 500` is -3. Negating the dividend, dividing and negating the result therefore rounds up. It is the integer ceiling, `math.ceil(total / limit)` without the float.

So the expression that looks like a typo on line 23 is the one rule this module depends on. Check it the way you would check any count that might be off by one: at zero, at an exact multiple and one past it. 0 events give `-(0 // 500)`, which is 0. 500 give 1. 501 give 2. Then check that the rest of the module agrees with that count. Line 29 slices from `n * limit` up to, not including, `(n + 1) * limit`, for `n` from 0 to `count - 1`, so each event lands in exactly one batch and the last slice is simply shorter. A count of 0 makes the list empty, and `flush` sends nothing.

### Why it matters
The tempting fix is the bug. `total // limit + 1` reads as "round up", and it is one too high every time the count is an exact multiple. An empty buffer is that case, and it is the most common one: each quiet tick on every device would post an empty request, and a flush of exactly 1,000 events would end with an empty `3/3`. Across a fleet of phones that is a steady stream of requests that carry nothing and still cost a connection, a battery wake-up and a line in the ingestion logs.

A blocking comment on correct code also costs the author a round trip and teaches the team to distrust an idiom that is standard in Python.

### What makes this good
The count is computed once, by a function that validates its input, and the slicing is derived from it, so the header totals and the requests cannot disagree. Every edge falls out of the arithmetic: no special case for an empty buffer and none for a short last batch.

`flush` also trims the buffer by what it planned rather than clearing it, which keeps events that arrive during the requests and makes a failed send safe to repeat.

### Takeaways
- Before calling a rounding expression off by one, evaluate it at zero, at an exact multiple and one past it; in Python, `-(-a // b)` rounds up.
- `total // limit + 1` is not ceiling division: it is one too high whenever the division is exact, zero included.
- Check that every place using a count agrees with it: here the slices and the header totals are both derived from one number.

### Go deeper
- Python documentation, "The Python Language Reference", section "Binary arithmetic operations" (floor division).
- Python documentation, "Programming FAQ", the entry "Why does -22 // 10 return -3?".
