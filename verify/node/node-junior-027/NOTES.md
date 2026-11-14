# node-junior-027 notes

No deviation from the slot brief. The callback has a block body (`async (job) => { await ... }`); it
behaves exactly like the brief's `forEach(async (item) => await save(item))`.

The test calls the exported `enqueueBatch` directly instead of starting a server. `post()` stands in for
Express 5: a rejected handler promise becomes a 500, which is what Express's default error handler does.
So both shapes of fix pass: a `try`/`catch` that answers 503 (the published fix), and a bare
`await Promise.all(...)` or `for...of` + `await` that lets Express answer 500. `post()` also waits a few
turns for a reply sent from a `.then()` after the handler returns.

The fake store finishes each save one `setImmediate` turn after it is called, and the fake response
records how many jobs were stored when the reply went out.

Wrong fixes the first two tests are meant to fail (checked by reading the test against each, not run): `await jobs.forEach(...)`, `jobs.map(async ...)` without awaiting
`Promise.all`, a `try`/`catch` inside the `forEach` callback (no unhandled rejection, but the reply is
still sent first and still says `done`), and `Promise.all(jobs.forEach(...))` (a TypeError on every batch).
