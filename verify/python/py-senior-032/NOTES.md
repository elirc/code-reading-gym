# py-senior-032 notes

No deviation from the slot brief. The `except BaseException` sits in `_deliver`, one call below the loop,
so the reader has to connect `stop()`'s cancel to the send that is in flight when it lands.

Verified on Python 3.13: when `stop()` cancels during a send, the original logs "failed on attempt 1:
CancelledError()", sends the command again, and `stop()` never returns. Cancelled while idle (waiting on
`queue.get()`), it stops at once, which is why the hang is intermittent.

The shutdown test waits by yielding to the loop 50 times, not on the wall clock. Its assertions, and the
wrong fixes each one is there to fail:

| Assertion | Fails |
| --- | --- |
| `stop()` has returned | the original; a sentinel-based stop with a blocked send; `asyncio.wait(..., timeout=5)` in `stop()` |
| the worker task ended **cancelled** | `break` out of the loop when the delivery error is a `CancelledError` (the task ends normally and the cancel is swallowed) |
| the command was sent once | any fix that still treats the cancel as a failed attempt |
| `undelivered` is empty | a fix that parks the interrupted command as a delivery failure |

Fixes that pass: `except Exception`, and `except asyncio.CancelledError: raise` in front of the broad clause.

The other tests pin retries and give-up (identical in both versions) and that one failing device does not
stop delivery to others. Every test cancels whatever the worker left running (`tear_down`), because the
original swallows a cancel that lands mid-send.
